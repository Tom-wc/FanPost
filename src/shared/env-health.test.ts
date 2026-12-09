import assert from "node:assert/strict";
import test from "node:test";
import { HEALTH_KEEP, alertChange, alertNotice, currentAlert, healthStats, ipSinceLastPublish, normalizeAlert, normalizeSamples, publicIpNotice, pushSample } from "./env-health.ts";

const at = (i: number) => "2026-12-03T00:" + String(i).padStart(2, "0") + ":00Z";

test("pushSample keeps only the most recent samples", () => {
  let list = pushSample(undefined, { at: at(0), ok: true });
  for (let i = 1; i < HEALTH_KEEP + 5; i++) list = pushSample(list, { at: at(i % 60), ok: true });
  assert.equal(list.length, HEALTH_KEEP);
});

test("healthStats reports success rate, average latency and the current failure streak", () => {
  const stats = healthStats([
    { at: at(1), ok: true, ms: 200 },
    { at: at(2), ok: true, ms: 400 },
    { at: at(3), ok: false, error: "x" },
    { at: at(4), ok: false, error: "y" },
  ]);
  assert.equal(stats.total, 4);
  assert.equal(stats.okRate, 0.5);
  assert.equal(stats.avgMs, 300);
  assert.equal(stats.failStreak, 2);
  assert.equal(stats.lastAt, at(4));
});

test("healthStats is empty-safe", () => {
  assert.deepEqual(healthStats(undefined), { total: 0, okRate: 0, failStreak: 0 });
});

test("normalizeSamples drops malformed entries from disk", () => {
  const list = normalizeSamples([{ at: at(1), ok: true, ms: 12.6 }, { ok: true }, null, "x", { at: at(2), ok: "yes", ms: Number.NaN }]);
  assert.deepEqual(list, [{ at: at(1), ok: true, ms: 13 }, { at: at(2), ok: false }]);
});

test("alertChange raises a new or different problem once", () => {
  const down = { kind: "error" as const, key: "error" };
  assert.deepEqual(alertChange(undefined, down), { raise: down });
  assert.deepEqual(alertChange(down, down), {});
  const shared = { kind: "shared" as const, key: "shared|9.9.9.9" };
  assert.deepEqual(alertChange(down, shared), { raise: shared });
});

test("alertChange announces recovery only for broken proxies", () => {
  assert.deepEqual(alertChange({ kind: "error", key: "error" }, undefined), { recovered: { kind: "error", key: "error" } });
  assert.deepEqual(alertChange({ kind: "moved", key: "moved|1.1.1.1" }, undefined), {});
});

test("currentAlert ranks a broken proxy above shared and moved IPs", () => {
  assert.deepEqual(currentAlert({ error: "x", sharedIp: "9.9.9.9" }), { kind: "error", key: "error" });
  assert.deepEqual(currentAlert({ ip: "1.1.1.1", sharedIp: "1.1.1.1", previousIp: "2.2.2.2" }), { kind: "shared", key: "shared|1.1.1.1" });
  assert.deepEqual(currentAlert({ ip: "1.1.1.1", previousIp: "2.2.2.2" }), { kind: "moved", key: "moved|1.1.1.1" });
  assert.equal(currentAlert({ ip: "1.1.1.1", previousIp: "1.1.1.1" }), undefined);
});

test("normalizeAlert drops unknown kinds from disk", () => {
  assert.deepEqual(normalizeAlert({ kind: "error", key: "error" }), { kind: "error", key: "error" });
  assert.equal(normalizeAlert({ kind: "boom", key: "x" }), undefined);
  assert.equal(normalizeAlert(null), undefined);
});

test("alertNotice tells the user what broke and where to fix it", () => {
  const down = alertNotice("小红书·A", { raise: { kind: "error", key: "error" } }, { error: "连不上代理（超时）" });
  assert.equal(down?.level, "error");
  assert.match(down?.message || "", /超时.*账号环境/);
  assert.equal(alertNotice("小红书·A", { recovered: { kind: "error", key: "error" } }, { ip: "1.1.1.1" })?.level, "success");
  assert.match(alertNotice("A", { raise: { kind: "shared", key: "shared|9.9.9.9" } }, { sharedIp: "9.9.9.9" })?.message || "", /9\.9\.9\.9/);
  assert.equal(alertNotice("A", {}, {}), undefined);
});

test("publicIpNotice fires only when a known local ip changes", () => {
  assert.equal(publicIpNotice(undefined, "1.1.1.1"), undefined);
  assert.equal(publicIpNotice("1.1.1.1", "1.1.1.1"), undefined);
  assert.match(publicIpNotice("1.1.1.1", "2.2.2.2")?.message || "", /白名单/);
});

test("上次发布成功后出口 IP 变了才提醒，没变或没记录不提醒", () => {
  const health = [
    { at: "2026-12-08T10:00:00Z", ok: true, ip: "203.0.113.5" },
    { at: "2026-12-08T12:00:00Z", ok: false },
    { at: "2026-12-09T06:00:00Z", ok: true, ip: "203.0.113.9" },
  ];
  assert.deepEqual(ipSinceLastPublish(health, "2026-12-08T11:00:00Z", "203.0.113.9"), { from: "203.0.113.5", to: "203.0.113.9" });
  assert.equal(ipSinceLastPublish(health, "2026-12-09T07:00:00Z", "203.0.113.9"), undefined);
  assert.equal(ipSinceLastPublish(health, undefined, "203.0.113.9"), undefined);
  assert.equal(ipSinceLastPublish([], "2026-12-08T11:00:00Z", "203.0.113.9"), undefined);
});
