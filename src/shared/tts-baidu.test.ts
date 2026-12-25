import assert from "node:assert/strict";
import test from "node:test";
import { baiduSpeechBody, baiduSpeechError, baiduSpeed, baiduTokenUrl, gbkBytes, parseBaiduToken, splitBaiduText, BAIDU_DEFAULT_VOICE } from "./tts-baidu.ts";

test("令牌地址带上两把 Key", () => {
  const url = baiduTokenUrl(" ak ", "s&k");
  assert.match(url, /client_id=ak&client_secret=s%26k$/);
});

test("令牌提前一天过期，Key 错时给出能看懂的提示", () => {
  const t = parseBaiduToken({ access_token: "tok", expires_in: 2592000 }, 1000);
  assert.equal(t.token, "tok");
  assert.equal(t.expiresAt, 1000 + 2592000 * 1000 - 86400000);
  assert.throws(() => parseBaiduToken({ error: "invalid_client", error_description: "unknown client id" }, 0), /Key 不对/);
});

test("语速 1 倍对应百度 5，越界截断", () => {
  assert.equal(baiduSpeed(1), 5);
  assert.equal(baiduSpeed(1.2), 6);
  assert.equal(baiduSpeed(9), 15);
  assert.equal(baiduSpeed(0), 5);
});

test("中文按两个字节算，长文按句切成不超过上限的段", () => {
  assert.equal(gbkBytes("ab中"), 4);
  const text = "第一句话。".repeat(60);
  const chunks = splitBaiduText(text, 100);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => gbkBytes(c) <= 100));
  assert.equal(chunks.join(""), text);
});

test("没有标点的超长句也会硬切开", () => {
  const chunks = splitBaiduText("字".repeat(120), 100);
  assert.deepEqual(chunks.map((c) => gbkBytes(c)), [100, 100, 40]);
});

test("合成请求文本两次编码，音色不是数字时用默认", () => {
  const body = new URLSearchParams(baiduSpeechBody("你好", "tok", "abc", 1, "fanpost"));
  assert.equal(body.get("tex"), encodeURIComponent("你好"));
  assert.equal(body.get("per"), BAIDU_DEFAULT_VOICE);
  assert.equal(body.get("aue"), "3");
  assert.equal(new URLSearchParams(baiduSpeechBody("x", "t", "5003", 1, "c")).get("per"), "5003");
});

test("错误码翻成中文", () => {
  assert.match(baiduSpeechError(JSON.stringify({ err_no: 3302, err_msg: "x" })), /鉴权失败/);
  assert.match(baiduSpeechError(JSON.stringify({ err_no: 9, err_msg: "boom" })), /9.*boom/);
  assert.match(baiduSpeechError("<html>"), /看不懂/);
});
