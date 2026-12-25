import test from "node:test";
import assert from "node:assert/strict";
import { healthNotice, type MpHealthView } from "./mp-health.ts";

const view = (state: MpHealthView["state"]): MpHealthView => ({ state, appId: "wx1", checkedAt: "2026-11-04T00:00:00Z", message: "AppSecret 不对（40001）" });

test("接口失效只在第一次发现时提醒，恢复后再提醒一次", () => {
  assert.equal(healthNotice(undefined, view("failed"))?.level, "error");
  assert.match(healthNotice("ok", view("failed"))!.message, /40001/);
  assert.equal(healthNotice("failed", view("failed")), undefined);
  assert.equal(healthNotice("failed", view("ok"))?.level, "success");
  assert.equal(healthNotice(undefined, view("ok")), undefined);
  assert.equal(healthNotice("ok", view("ok")), undefined);
});

test("网络不通和没设置都不算失效，不提醒", () => {
  assert.equal(healthNotice("ok", view("offline")), undefined);
  assert.equal(healthNotice(undefined, view("unset")), undefined);
});

test("mp status only says connected after a passing interface check", async () => {
  const { mpStatus } = await import("./mp-health.ts");
  const now = Date.parse("2026-11-04T00:10:00Z");
  assert.equal(mpStatus("", null, now).tone, "none");
  assert.deepEqual(mpStatus("wx1", view("ok"), now), { tone: "ok", label: "接口正常 wx1", stale: false });
  assert.equal(mpStatus("wx1", view("failed"), now).tone, "bad");
  assert.equal(mpStatus("wx1", view("offline"), now).tone, "warn");
  assert.equal(mpStatus("wx1", null, now).tone, "warn");
  assert.equal(mpStatus("wx1", null, now).stale, true);
});

test("an old passing check is rechecked when the mp page opens", async () => {
  const { mpStatus } = await import("./mp-health.ts");
  assert.equal(mpStatus("wx1", view("ok"), Date.parse("2026-11-04T02:00:00Z")).stale, true);
});
