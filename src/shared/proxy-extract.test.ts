import assert from "node:assert/strict";
import test from "node:test";
import { checkExtractUrl, explainProxyError, parseExtractReply } from "./proxy-extract.ts";

test("parseExtractReply reads plain text lines from a vendor extraction link", () => {
  const r = parseExtractReply("1.2.3.4:8000\r\n5.6.7.8:9000\r\n");
  assert.equal(r.proxies.length, 2);
  assert.deepEqual(r.lines, ["1.2.3.4:8000", "5.6.7.8:9000"]);
});

test("parseExtractReply reads json replies with ip/port or server fields", () => {
  assert.deepEqual(parseExtractReply(JSON.stringify({ code: 0, data: [{ ip: "1.2.3.4", port: 8000 }] })).lines, ["1.2.3.4:8000"]);
  assert.deepEqual(parseExtractReply(JSON.stringify({ data: { list: [{ server: "tunnel.example.net:1234" }] } })).lines, ["tunnel.example.net:1234"]);
  assert.deepEqual(parseExtractReply(JSON.stringify([{ host: "1.2.3.4", port: "80", user: "u", pass: "p" }])).proxies[0], { scheme: "http", host: "1.2.3.4", port: 80, username: "u", password: "p" });
});

test("parseExtractReply surfaces the vendor's own error message", () => {
  const r = parseExtractReply(JSON.stringify({ code: "NO_AVAILABLE_CHANNEL", message: "Key不存在或已过期" }));
  assert.equal(r.proxies.length, 0);
  assert.equal(r.error, "Key不存在或已过期");
  assert.match(parseExtractReply("余额不足").error || "", /余额不足/);
  assert.match(parseExtractReply("没有可用的空闲通道(code:NO_AVAILABLE_CHANNEL)").error || "", /已经提取过/);
});

test("checkExtractUrl only accepts http(s) links", () => {
  assert.match(checkExtractUrl(" https://example.com/get?key=x "), /^https:\/\/example\.com\/get/);
  assert.throws(() => checkExtractUrl("file:///c:/a.txt"));
  assert.throws(() => checkExtractUrl("not a url"));
});

test("explainProxyError points 407-style failures at the whitelist", () => {
  assert.match(explainProxyError("代理账号或密码不对"), /白名单/);
  assert.match(explainProxyError("net::ERR_TUNNEL_CONNECTION_FAILED"), /白名单/);
  assert.equal(explainProxyError("超时"), "超时");
});
