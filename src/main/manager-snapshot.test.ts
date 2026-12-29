import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { MANAGER_SNAPSHOT } from "./browser/manager-snapshot.ts";

const run = (doc: unknown, href = "https://channels.weixin.qq.com/platform/post/list") =>
  vm.runInNewContext(MANAGER_SNAPSHOT, { document: doc, location: { href, pathname: new URL(href).pathname } }) as { url: string; text: string; login: boolean };

test("manager snapshot includes text rendered inside same-origin iframes", () => {
  const inner = { body: { innerText: "视频管理 视频 (12) 05-自动生成用款申请单" }, querySelectorAll: () => [] };
  const iframe = { tagName: "IFRAME", querySelectorAll: () => [], contentDocument: inner };
  const doc = { body: { innerText: "视频号 · 助手 1" }, querySelectorAll: () => [iframe] };
  const snap = run(doc);
  assert.ok(snap.text.includes("视频号 · 助手 1"));
  assert.ok(snap.text.includes("05-自动生成用款申请单"));
  assert.equal(snap.login, false);
});

test("manager snapshot flags a login prompt rendered inside an iframe", () => {
  const inner = { body: { innerText: "请使用微信扫码登录" }, querySelectorAll: () => [] };
  const iframe = { tagName: "IFRAME", querySelectorAll: () => [], contentDocument: inner };
  const doc = { body: { innerText: "视频号 · 助手" }, querySelectorAll: () => [iframe] };
  assert.equal(run(doc).login, true);
});

test("manager snapshot survives cross-origin iframes and keeps shadow root text", () => {
  const cross = { tagName: "IFRAME", querySelectorAll: () => [], get contentDocument(): never { throw new Error("blocked"); } };
  const shadow = { innerText: "shadow title", querySelectorAll: () => [] };
  const host = { tagName: "DIV", querySelectorAll: () => [], shadowRoot: shadow };
  const doc = { body: { innerText: "main title" }, querySelectorAll: () => [cross, host] };
  const snap = run(doc);
  assert.ok(snap.text.includes("main title"));
  assert.ok(snap.text.includes("shadow title"));
  assert.equal(snap.login, false);
});
