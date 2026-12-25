import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_IMAGE_CONFIG,
  IMAGE_CLOUD_TIMEOUT_MS,
  IMAGE_LOCAL_TIMEOUT_MS,
  activeImageProvider,
  buildImageBody,
  candidateImageUrls,
  extractImages,
  imageBaseOf,
  imageEndpoint,
  imageErrorHint,
  imageProviderReady,
  imageTimeoutOf,
  parseImageConfig,
  toImageConfigView,
} from "./ai-image.ts";

test("生图配置单独解析：多个模型、无效项丢掉、重名只留一个", () => {
  const cfg = parseImageConfig({
    active: "b",
    providers: [
      { id: "a", name: "本地", baseUrl: "http://127.0.0.1:18080/v1/", apiKey: "", model: "qwen-image-2.1", size: "1024x1024" },
      { id: "a", name: "dup", baseUrl: "https://dup.example.com/v1", model: "m" },
      { id: "bad", baseUrl: "ftp://x", model: "m" },
      { id: "nomodel", baseUrl: "https://x.com/v1", model: "  " },
      { id: "b", name: "云端", baseUrl: "https://api.example.com/v1/", apiKey: "k", model: "img-1" },
    ],
  });
  assert.deepEqual(cfg.providers.map((p) => p.id), ["a", "b"]);
  assert.equal(cfg.providers[0].baseUrl, "http://127.0.0.1:18080/v1");
  assert.equal(cfg.providers[0].size, "1024x1024");
  assert.equal(cfg.active, "b");
  assert.equal(activeImageProvider(cfg)?.model, "img-1");
});

test("生图配置垃圾输入回空配置", () => {
  for (const raw of [null, undefined, 42, "not json", { providers: "no" }, { baseUrl: "http://x.com", model: "m" }]) {
    assert.deepEqual(parseImageConfig(raw), EMPTY_IMAGE_CONFIG);
  }
});

test("active 指向不存在的模型时退回第一个", () => {
  const cfg = parseImageConfig({ active: "missing", providers: [{ id: "x", baseUrl: "https://a.com/v1", model: "m" }] });
  assert.equal(cfg.active, "x");
});

test("生图地址拼一次，少了 /v1 也能补候选", () => {
  assert.equal(imageEndpoint("https://x.com/v1"), "https://x.com/v1/images/generations");
  assert.equal(imageEndpoint("https://x.com/v1/"), "https://x.com/v1/images/generations");
  assert.equal(imageEndpoint("https://x.com/v1/images/generations"), "https://x.com/v1/images/generations");
  assert.deepEqual(candidateImageUrls("https://x.com/v1"), ["https://x.com/v1/images/generations"]);
  assert.deepEqual(candidateImageUrls("http://127.0.0.1:18080"), ["http://127.0.0.1:18080/images/generations", "http://127.0.0.1:18080/v1/images/generations"]);
  assert.equal(imageBaseOf("http://127.0.0.1:18080/v1/images/generations"), "http://127.0.0.1:18080/v1");
});

test("生图请求体带上模型和提示词，尺寸按需带，张数收在 1–4", () => {
  const base = { model: "qwen-image-2.1" };
  const plain = buildImageBody(base, "一只橘猫") as Record<string, unknown>;
  assert.deepEqual(plain, { model: "qwen-image-2.1", prompt: "一只橘猫", n: 1 });
  const sized = buildImageBody({ model: "qwen-image-2.1", size: "1024x1024" }, "一只橘猫", { n: 2 }) as Record<string, unknown>;
  assert.equal(sized.size, "1024x1024");
  assert.equal(sized.n, 2);
  assert.equal((buildImageBody({ model: "m", size: "" }, "x", { n: 9 }) as Record<string, unknown>).n, 4);
  assert.equal((buildImageBody(base, "x", { n: 0 }) as Record<string, unknown>).n, 1);
});

test("生图响应认 b64_json、url 和纯字符串", () => {
  assert.deepEqual(extractImages(JSON.stringify({ data: [{ b64_json: "QUJD" }] })), ["data:image/png;base64,QUJD"]);
  assert.deepEqual(extractImages(JSON.stringify({ data: [{ url: "https://cdn.example.com/a.png" }] })), ["https://cdn.example.com/a.png"]);
  assert.deepEqual(extractImages(JSON.stringify({ images: ["data:image/png;base64,QQ=="] })), ["data:image/png;base64,QQ=="]);
  assert.deepEqual(extractImages(JSON.stringify({ data: [{ b64_json: "data:image/jpeg;base64,QQ==" }] })), ["data:image/jpeg;base64,QQ=="]);
  assert.deepEqual(extractImages("not json"), []);
  assert.deepEqual(extractImages(JSON.stringify({ data: [] })), []);
});

test("生图模型就绪：本地免 Key，云端必须带 Key 和模型", () => {
  const mk = (raw: unknown) => parseImageConfig({ providers: [raw] }).providers[0];
  assert.equal(imageProviderReady(mk({ baseUrl: "http://127.0.0.1:18080/v1", model: "qwen-image-2.1" })), true);
  assert.equal(imageProviderReady(mk({ baseUrl: "https://api.example.com/v1", model: "img" })), false);
  assert.equal(imageProviderReady(mk({ baseUrl: "https://api.example.com/v1", model: "img", apiKey: "k" })), true);
  assert.equal(imageProviderReady(mk({ baseUrl: "http://127.0.0.1:18080/v1", apiKey: "k" })), false);
  assert.equal(imageProviderReady(undefined), false);
});

test("生图配置视图只给掩码，不吐明文 Key", () => {
  const view = toImageConfigView(
    parseImageConfig({
      active: "p1",
      providers: [{ id: "p1", name: "本地", baseUrl: "http://127.0.0.1:18080/v1", apiKey: "sk-1234567890", model: "m", size: "512x512" }],
    }),
  );
  assert.equal(view.active, "p1");
  assert.equal(view.providers[0].hasKey, true);
  assert.equal(view.providers[0].keyMask, "sk-••••7890");
  assert.equal(JSON.stringify(view).includes("1234567890"), false);
  assert.equal(view.providers[0].size, "512x512");
});

test("本地生图超时比云端长；没图时的提示说清不是配置问题", () => {
  assert.ok(IMAGE_LOCAL_TIMEOUT_MS > IMAGE_CLOUD_TIMEOUT_MS);
  assert.equal(imageTimeoutOf("http://127.0.0.1:18080/v1"), IMAGE_LOCAL_TIMEOUT_MS);
  assert.equal(imageTimeoutOf("https://api.example.com/v1"), IMAGE_CLOUD_TIMEOUT_MS);
  assert.match(imageErrorHint(200, JSON.stringify({ data: [] })), /没返回图片/);
  assert.match(imageErrorHint(401, JSON.stringify({ error: { message: "invalid api key" } })), /Key 不对/);
});
