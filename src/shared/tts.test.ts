import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_VOICE_CONFIG,
  VOICE_ERRORS,
  activeVoice,
  buildSpeechRequest,
  clampSpeed,
  kindMeta,
  parseSpeechResponse,
  parseVoiceConfig,
  speechEndpoint,
  toVoiceView,
  voiceErrorText,
  voicePresets,
  voiceReady,
  type VoiceProvider,
} from "./tts.ts";

const provider = (patch: Partial<VoiceProvider>): VoiceProvider => ({
  id: "v1",
  name: "测试",
  kind: "openai",
  baseUrl: "https://api.siliconflow.cn/v1",
  apiKey: "sk-test-1234567890",
  voice: "FunAudioLLM/CosyVoice2-0.5B:alex",
  model: "FunAudioLLM/CosyVoice2-0.5B",
  speed: 1,
  ...patch,
});

test("openai 兼容的地址补上 /audio/speech", () => {
  assert.equal(speechEndpoint(provider({})), "https://api.siliconflow.cn/v1/audio/speech");
  assert.equal(speechEndpoint(provider({ baseUrl: "https://x.com/v1/audio/speech/" })), "https://x.com/v1/audio/speech");
});

test("minimax 拼 t2a_v2，带 GroupId 时放查询串", () => {
  assert.equal(speechEndpoint(provider({ kind: "minimax", baseUrl: "https://api.minimax.chat" })), "https://api.minimax.chat/v1/t2a_v2");
  assert.equal(
    speechEndpoint(provider({ kind: "minimax", baseUrl: "https://api.minimax.chat", groupId: "19abc" })),
    "https://api.minimax.chat/v1/t2a_v2?GroupId=19abc",
  );
});

test("火山地址原样用", () => {
  assert.equal(speechEndpoint(provider({ kind: "volc", baseUrl: "https://openspeech.bytedance.com/api/v1/tts" })), "https://openspeech.bytedance.com/api/v1/tts");
});

test("openai 请求体带 model/input/voice/速度，Key 放 Bearer", () => {
  const r = buildSpeechRequest(provider({ speed: 1.25 }), "  你好，世界  ");
  assert.equal(r.headers.Authorization, "Bearer sk-test-1234567890");
  const body = JSON.parse(r.body) as Record<string, unknown>;
  assert.equal(body.model, "FunAudioLLM/CosyVoice2-0.5B");
  assert.equal(body.input, "你好，世界");
  assert.equal(body.voice, "FunAudioLLM/CosyVoice2-0.5B:alex");
  assert.equal(body.speed, 1.25);
  assert.equal(body.response_format, "mp3");
});

test("minimax 请求体分 voice_setting 和 audio_setting", () => {
  const body = JSON.parse(buildSpeechRequest(provider({ kind: "minimax", speed: 0.9 }), "你好").body) as Record<string, unknown>;
  assert.equal(body.stream, false);
  assert.equal(body.text, "你好");
  assert.deepEqual(body.voice_setting, { voice_id: "FunAudioLLM/CosyVoice2-0.5B:alex", speed: 0.9, vol: 1, pitch: 0 });
  assert.deepEqual(body.audio_setting, { sample_rate: 32000, bitrate: 128000, format: "mp3", channel: 1 });
});

test("火山请求体带 app/token/cluster 和 reqid", () => {
  const r = buildSpeechRequest(provider({ kind: "volc", appId: "123456", apiKey: "tok", voice: "zh_female_shuangkuaisisi_moon_bigtts" }), "你好", "abc");
  assert.equal(r.headers.Authorization, "Bearer;tok");
  const body = JSON.parse(r.body) as Record<string, any>;
  assert.deepEqual(body.app, { appid: "123456", token: "tok", cluster: "volcano_tts" });
  assert.equal(body.audio.voice_type, "zh_female_shuangkuaisisi_moon_bigtts");
  assert.equal(body.request.reqid, "abc");
  assert.equal(body.request.text, "你好");
});

test("空文本直接报错", () => {
  assert.throws(() => buildSpeechRequest(provider({}), "   "), /没有可配音的文本/);
});

test("文本超长按上限截断", () => {
  const body = JSON.parse(buildSpeechRequest(provider({}), "啊".repeat(5000)).body) as Record<string, unknown>;
  assert.equal(String(body.input).length, 4000);
});

test("openai 返回二进制音频直接用", () => {
  const bytes = new Uint8Array([1, 2, 3]);
  assert.deepEqual(parseSpeechResponse(provider({}), 200, "audio/mpeg", bytes), bytes);
});

test("minimax 从 data.audio 解十六进制", () => {
  const raw = JSON.stringify({ data: { audio: "ffd8ff" }, base_resp: { status_code: 0, status_msg: "success" } });
  assert.deepEqual([...parseSpeechResponse(provider({ kind: "minimax" }), 200, "application/json", Buffer.from(raw))], [255, 216, 255]);
});

test("minimax 出错读 base_resp", () => {
  const raw = JSON.stringify({ base_resp: { status_code: 1004, status_msg: "invalid api key" } });
  assert.throws(() => parseSpeechResponse(provider({ kind: "minimax" }), 200, "application/json", Buffer.from(raw)), /MiniMax 返回错误（1004）/);
});

test("火山从 data 解 base64", () => {
  const raw = JSON.stringify({ code: 3000, message: "Success", data: Buffer.from([9, 8, 7]).toString("base64") });
  assert.deepEqual([...parseSpeechResponse(provider({ kind: "volc" }), 200, "application/json", Buffer.from(raw))], [9, 8, 7]);
});

test("火山非 3000 报错带原因", () => {
  const raw = JSON.stringify({ code: 3001, message: "invalid voice type" });
  assert.throws(() => parseSpeechResponse(provider({ kind: "volc" }), 200, "application/json", Buffer.from(raw)), /火山返回错误（3001）：invalid voice type/);
});

test("HTTP 错误码翻成人话", () => {
  assert.match(voiceErrorText(401, '{"error":{"message":"invalid token"}}'), /Key 不对/);
  assert.match(voiceErrorText(429, ""), /限流/);
  assert.match(voiceErrorText(404, ""), /地址不存在/);
  assert.match(voiceErrorText(500, "boom"), /服务端出错/);
});

test("返回网页时提示地址不对", () => {
  assert.throws(
    () => parseSpeechResponse(provider({}), 200, "text/html", Buffer.from("<!doctype html><html>")),
    /返回的是网页/,
  );
});

test("返回下载地址时说清楚不支持", () => {
  const raw = JSON.stringify({ data: { url: "https://cdn.example.com/a.mp3" } });
  assert.throws(() => parseSpeechResponse(provider({}), 200, "application/json", Buffer.from(raw)), /音频下载地址/);
});

test("配置解析：坏数据回落到空配置", () => {
  assert.deepEqual(parseVoiceConfig("不是 JSON"), { engine: "system", active: "", providers: [] });
  assert.deepEqual(parseVoiceConfig({ providers: [{ kind: "nope" }] }), { engine: "system", active: "", providers: [] });
});

test("配置解析：保留合法项，engine=cloud 需要至少一家", () => {
  const raw = {
    engine: "cloud",
    active: "v2",
    providers: [
      { kind: "minimax", id: "v2", baseUrl: "https://api.minimax.chat/", apiKey: "k", voice: "male-qingse", speed: 3 },
      { kind: "nope", id: "v3" },
    ],
  };
  const cfg = parseVoiceConfig(raw);
  assert.equal(cfg.engine, "cloud");
  assert.equal(cfg.active, "v2");
  assert.equal(cfg.providers.length, 1);
  assert.equal(cfg.providers[0].baseUrl, "https://api.minimax.chat");
  assert.equal(cfg.providers[0].speed, 2);
  assert.equal(cfg.providers[0].model, "speech-02-hd");

  const onlyBad = parseVoiceConfig({ engine: "cloud", providers: [] });
  assert.equal(onlyBad.engine, "system");
  assert.equal(onlyBad.active, "");
});

test("active 指向不存在时用第一家", () => {
  const cfg = parseVoiceConfig({ active: "zzz", providers: [{ kind: "openai", id: "a", baseUrl: "https://x.com/v1", apiKey: "k", voice: "v" }] });
  assert.equal(cfg.active, "a");
  assert.equal(activeVoice(cfg)?.id, "a");
});

test("就绪判断：火山必须填 App ID", () => {
  assert.equal(voiceReady(provider({})), true);
  assert.equal(voiceReady(provider({ apiKey: "" })), false);
  assert.equal(voiceReady(provider({ kind: "volc" })), false);
  assert.equal(voiceReady(provider({ kind: "volc", appId: "1" })), true);
});

test("视图里 Key 打码，不出现明文", () => {
  const view = toVoiceView(parseVoiceConfig({ engine: "cloud", providers: [{ kind: "openai", id: "a", baseUrl: "https://x.com/v1", apiKey: "sk-1234567890", voice: "v" }] }));
  assert.equal(view.providers[0].keyMask, "sk-••••7890");
  assert.equal(view.providers[0].hasKey, true);
  assert.equal(view.ready, true);
  assert.equal(JSON.stringify(view).includes("sk-1234567890"), false);
});

test("速度夹在 0.5 到 2 之间", () => {
  assert.equal(clampSpeed(0.1), 0.5);
  assert.equal(clampSpeed(9), 2);
  assert.equal(clampSpeed("abc"), 1);
  assert.equal(clampSpeed(1.234), 1.23);
});

test("空配置的默认引擎是系统语音", () => {
  assert.equal(EMPTY_VOICE_CONFIG.engine, "system");
  assert.equal(kindMeta("volc").needsAppId, true);
  assert.match(VOICE_ERRORS.missing, /设置 → 配音/);
});

test("音色预设每项都有值和名字，三种服务都不为空", () => {
  for (const kind of ["openai", "minimax", "volc"] as const) {
    const list = voicePresets(kind);
    assert.ok(list.length >= 4, kind + " 预设太少");
    for (const item of list) {
      assert.ok(item.value.trim(), kind + " 有空音色值");
      assert.ok(item.label.trim(), kind + " 有空音色名");
    }
    assert.equal(new Set(list.map((i) => i.value)).size, list.length, kind + " 音色值重复");
  }
});

test("自定义音色放到预设最前面，已在预设里就不重复加", () => {
  const custom = voicePresets("openai", "my-own-voice");
  assert.equal(custom[0].value, "my-own-voice");
  assert.match(custom[0].label, /当前/);
  const known = voicePresets("minimax")[0].value;
  const same = voicePresets("minimax", known);
  assert.equal(same.filter((i) => i.value === known).length, 1);
  assert.equal(voicePresets("volc", "   ").length, voicePresets("volc").length);
});
