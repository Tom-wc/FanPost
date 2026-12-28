import assert from "node:assert/strict";
import test from "node:test";
import { isOffPublishPage } from "./browser/publish-page.ts";

test("bilibili view parked on the video manager page is off the publish page", () => {
  assert.equal(isOffPublishPage("bilibili", "https://member.bilibili.com/platform/upload-manager/article"), true);
  assert.equal(isOffPublishPage("bilibili", "https://member.bilibili.com/platform/home"), true);
});

test("bilibili upload pages keep their content", () => {
  assert.equal(isOffPublishPage("bilibili", "https://member.bilibili.com/platform/upload/video/frame"), false);
  assert.equal(isOffPublishPage("bilibili", "https://member.bilibili.com/platform/upload/video/frame?tid=17"), false);
});

test("blank or foreign URLs are left to the normal show path", () => {
  assert.equal(isOffPublishPage("bilibili", ""), false);
  assert.equal(isOffPublishPage("bilibili", "https://passport.bilibili.com/login"), false);
  assert.equal(isOffPublishPage("bilibili", "not a url"), false);
});

test("other platforms are untouched", () => {
  assert.equal(isOffPublishPage("douyin", "https://creator.douyin.com/creator-micro/content/manage"), false);
});
