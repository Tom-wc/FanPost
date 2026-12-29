import assert from "node:assert/strict";
import test from "node:test";
import { EXIT_SOURCES, runExitProbe, type ExitSource } from "./exit-sources.ts";

const parse = (url: RegExp, text: string) => {
  const s = EXIT_SOURCES.find((x) => url.test(x.url));
  assert.ok(s, "missing source " + url);
  return s.parse(text);
};

test("parses zxinc json into chinese region and isp", () => {
  const body = '{"code":0,"data":{"myip":"203.0.113.10","ip":{"query":"203.0.113.10"},"location":"中国–浙江–杭州 电信","country":"中国–浙江–杭州","local":"电信"}}';
  assert.deepEqual(parse(/zxinc/, body), { ip: "203.0.113.10", region: "中国 浙江 杭州", isp: "电信" });
});

test("parses ipip json into chinese region and isp", () => {
  const body = '{"ret":"ok","data":{"ip":"203.0.113.10","location":["中国","浙江","杭州","","电信"]}}';
  assert.deepEqual(parse(/ipip/, body), { ip: "203.0.113.10", region: "中国 浙江 杭州", isp: "电信" });
});

test("parses cloudflare trace and plain text ip sources", () => {
  assert.deepEqual(parse(/cdn-cgi\/trace/, "fl=1\nh=x\nip=203.0.113.10\nts=1\nloc=CN\n"), { ip: "203.0.113.10", region: "中国" });
  assert.deepEqual(parse(/ifconfig\.me/, "203.0.113.10\n"), { ip: "203.0.113.10" });
  assert.deepEqual(parse(/3322\.net/, "203.0.113.10\n"), { ip: "203.0.113.10" });
});

test("parses ipinfo json with country mapping", () => {
  const body = '{"ip":"203.0.113.10","city":"Hangzhou","region":"Zhejiang","country":"CN","org":"AS4134 CHINANET BACKBONE"}';
  assert.deepEqual(parse(/ipinfo\.io/, body), { ip: "203.0.113.10", region: "中国", isp: "CHINANET BACKBONE" });
});

test("rejects empty, html and junk bodies", () => {
  for (const url of [/zxinc/, /ipip/, /ipinfo/]) {
    assert.equal(parse(url, ""), undefined);
    assert.equal(parse(url, "<html>blocked</html>"), undefined);
  }
  assert.equal(parse(/ifconfig\.me/, "<html>blocked</html>"), undefined);
  assert.equal(parse(/3322\.net/, ""), undefined);
  assert.equal(parse(/cdn-cgi\/trace/, "fl=1\nh=x\n"), undefined);
});

test("no exit source depends on api.ipify.org", () => {
  assert.equal(EXIT_SOURCES.some((s) => /ipify/.test(s.url)), false);
});

test("probe falls through a source that answers HTTP 400 with an empty body", async () => {
  const tried: string[] = [];
  const sources: ExitSource[] = EXIT_SOURCES;
  const r = await runExitProbe({
    sources,
    timeoutMs: 1000,
    fetchText: async (url) => {
      tried.push(url);
      if (/ipip/.test(url)) return { ok: false, status: 400, text: "" };
      if (/zxinc/.test(url)) return { ok: false, status: 503, text: "busy" };
      if (/cdn-cgi/.test(url)) return { ok: true, text: "ip=203.0.113.10\n" };
      return { ok: false, status: 500, text: "" };
    },
  });
  assert.deepEqual(r.probe, { ip: "203.0.113.10" });
  assert.equal(r.failures.length, 2);
  assert.equal(tried.length, 3);
});

test("probe falls through a source whose fetch throws a connection error", async () => {
  const r = await runExitProbe({
    sources: EXIT_SOURCES,
    timeoutMs: 1000,
    fetchText: async (url) => {
      if (/zxinc/.test(url)) throw new Error("net::ERR_CONNECTION_CLOSED");
      if (/ipip/.test(url)) throw new Error("net::ERR_CONNECTION_RESET");
      return { ok: true, text: "ip=203.0.113.10\n" };
    },
  });
  assert.deepEqual(r.probe, { ip: "203.0.113.10" });
  assert.equal(r.failures.length, 2);
  assert.match(r.failures[0], /ERR_CONNECTION_CLOSED/);
});

test("probe reports every failure when no source answers", async () => {
  const r = await runExitProbe({
    sources: EXIT_SOURCES,
    timeoutMs: 1000,
    fetchText: async () => {
      throw new Error("boom");
    },
  });
  assert.equal(r.probe, undefined);
  assert.equal(r.failures.length, EXIT_SOURCES.length);
});
