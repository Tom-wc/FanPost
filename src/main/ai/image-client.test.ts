import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { generateImage } from "./image-client.ts";
import type { ImageProvider } from "../../shared/ai-image.ts";

const config = (port: number, basePath = "/v1"): ImageProvider => ({
  id: "img1",
  name: "本地生图",
  baseUrl: "http://127.0.0.1:" + port + basePath,
  apiKey: "img-key",
  model: "qwen-image-2.1",
});

function serve(handler: http.RequestListener) {
  const server = http.createServer(handler);
  return new Promise<{ port: number; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      resolve({ port, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

test("生图请求走独立的 images/generations，带独立 Key 和模型", async () => {
  let seenPath = "";
  let seenAuth = "";
  let seenBody = "";
  const s = await serve((req, res) => {
    seenPath = String(req.url || "");
    seenAuth = String(req.headers.authorization || "");
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      seenBody = raw;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ b64_json: "QUJD" }] }));
    });
  });
  const r = await generateImage(config(s.port), "一只橘猫", { size: "1024x1024" });
  await s.close();
  assert.equal(r.ok, true);
  assert.deepEqual(r.images, ["data:image/png;base64,QUJD"]);
  assert.equal(seenPath, "/v1/images/generations");
  assert.equal(seenAuth, "Bearer img-key");
  const body = JSON.parse(seenBody) as Record<string, unknown>;
  assert.equal(body.model, "qwen-image-2.1");
  assert.equal(body.prompt, "一只橘猫");
  assert.equal(body.size, "1024x1024");
  assert.equal(r.baseUrl, "http://127.0.0.1:" + s.port + "/v1");
});

test("地址少了 /v1 时自动补上再试", async () => {
  const s = await serve((req, res) => {
    if (req.url === "/v1/images/generations") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ url: "https://cdn.example.com/a.png" }] }));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end('{"error":{"message":"not found"}}');
  });
  const r = await generateImage(config(s.port, ""), "猫");
  await s.close();
  assert.equal(r.ok, true);
  assert.deepEqual(r.images, ["https://cdn.example.com/a.png"]);
  assert.equal(r.baseUrl, "http://127.0.0.1:" + s.port + "/v1");
});

test("返回图片地址时在后台取成 data URL，取不到就保留原地址", async () => {
  const png = Buffer.from([137, 80, 78, 71]);
  let port = 0;
  const s = await serve((req, res) => {
    if (req.url === "/v1/images/generations") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ url: "http://127.0.0.1:" + port + "/a.png" }, { url: "http://127.0.0.1:" + port + "/missing.png" }] }));
      return;
    }
    if (req.url === "/a.png") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(png);
      return;
    }
    res.writeHead(404);
    res.end("");
  });
  port = s.port;
  const r = await generateImage(config(s.port), "猫");
  await s.close();
  assert.equal(r.ok, true);
  assert.equal(r.images[0], "data:image/png;base64," + png.toString("base64"));
  assert.match(r.images[1], /\/missing\.png$/);
});

test("生图报错翻成人话：Key 不对、没返回图片", async () => {
  const s1 = await serve((_req, res) => {
    res.writeHead(401, { "content-type": "application/json" });
    res.end('{"error":{"message":"invalid api key"}}');
  });
  const bad = await generateImage(config(s1.port), "猫");
  await s1.close();
  assert.equal(bad.ok, false);
  assert.match(String(bad.error), /Key 不对/);

  const s2 = await serve((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: [] }));
  });
  const empty = await generateImage(config(s2.port), "猫");
  await s2.close();
  assert.equal(empty.ok, false);
  assert.match(String(empty.error), /没返回图片/);
});

test("生图超时会给出明确提示", async () => {
  const s = await serve((_req, _res) => undefined);
  const r = await generateImage(config(s.port), "猫", { timeoutMs: 60 });
  await s.close().catch(() => undefined);
  assert.equal(r.ok, false);
  assert.match(String(r.error), /还没出图|超时/);
});
