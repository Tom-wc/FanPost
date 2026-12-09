import assert from "node:assert/strict";
import test from "node:test";
import { canRetryNow, classifyFailure, failureMessage, friendlyFailure, isRetryable } from "./failure.ts";

test("失败原因归到具体类别", () => {
  assert.equal(classifyFailure(["抖音登录已失效，请在账号管理重新扫码登录"]).bucket, "login");
  assert.equal(classifyFailure(["自动发布未完成：需要拖动滑块完成安全验证"]).bucket, "captcha");
  assert.equal(classifyFailure(["超过 12 分钟没完成（停在：正在上传视频）"]).bucket, "timeout");
  assert.equal(classifyFailure(["页面已打开，但未定位到编辑器"]).bucket, "not_found");
  assert.equal(classifyFailure(["已自动点击发布，平台后台暂未查到"]).bucket, "unconfirmed");
  assert.equal(classifyFailure(["QUOTA:当前是基础版，每个平台最多 1 个账号"]).bucket, "quota");
  assert.equal(classifyFailure(["net::ERR_CONNECTION_RESET"]).bucket, "network");
  assert.equal(classifyFailure(["小红书图文需要至少一张图片，当前草稿无图片。"]).bucket, "input");
  assert.equal(classifyFailure(["自动发布任务异常：unknown"]).bucket, "other");
});

test("每条只自动重试一次，放弃的不再重试", () => {
  const base = { status: "failed" as const, message: "" };
  assert.equal(isRetryable({ ...base, failure: { bucket: "timeout", reason: "", detail: "", at: "", retried: 0 } }), true);
  assert.equal(isRetryable({ ...base, failure: { bucket: "timeout", reason: "", detail: "", at: "", retried: 1 } }), false);
  assert.equal(isRetryable({ ...base, failure: { bucket: "timeout", reason: "", detail: "", at: "", retried: 0, gaveUp: true } }), false);
  assert.equal(isRetryable({ ...base, status: "success", failure: { bucket: "timeout", reason: "", detail: "", at: "", retried: 0 } }), false);
  assert.equal(isRetryable({ ...base, failure: { bucket: "input", reason: "", detail: "", at: "", retried: 0 } }), false);
});

test("浏览器代理和网络报错改成用户看得懂的话，不再说发布页停在账号里", () => {
  const raw = "Error: ERR_SOCKS_CONNECTION_FAILED (-120) loading 'https://weibo.com/'。发布页还停在这个账号里，点「打开发布页」看现场，可以手动接着完成。";
  const text = failureMessage(raw);
  assert.match(text, /代理连不上/);
  assert.doesNotMatch(text, /ERR_SOCKS|停在这个账号里/);
  assert.equal(classifyFailure([raw]).bucket, "network");
  assert.match(friendlyFailure("net::ERR_INTERNET_DISCONNECTED"), /网络/);
  assert.match(friendlyFailure("ERR_CONNECTION_REFUSED (-102)", true), /代理连不上/);
  assert.equal(friendlyFailure("视频已选择，但未进入平台编辑页面"), "视频已选择，但未进入平台编辑页面");
});

test("手动重新发布不受自动重试次数限制，内容不完整的仍不重发", () => {
  const f = (retried: number, bucket: "network" | "input" = "network") => ({ bucket, reason: "", detail: "", at: "", retried });
  assert.equal(canRetryNow({ status: "failed", failure: f(1) }), true);
  assert.equal(canRetryNow({ status: "failed" }), true);
  assert.equal(canRetryNow({ status: "failed", failure: f(0, "input") }), false);
  assert.equal(canRetryNow({ status: "success" }), false);
});
