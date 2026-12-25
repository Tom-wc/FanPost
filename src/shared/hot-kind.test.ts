import { test } from "node:test";
import assert from "node:assert/strict";
import { accountsForKind, fitsKind, kindPlatformNames } from "./hot-kind.ts";

const acc = (id: string, platform: string) => ({ id, platform }) as { id: string; platform: "bilibili" | "xiaohongshu" | "zhihu" | "douyin" };

test("bilibili is left out when the content type is image text", () => {
  const list = [acc("a", "bilibili"), acc("b", "xiaohongshu"), acc("c", "zhihu")];
  assert.deepEqual(accountsForKind(list, "image_text").map((a) => a.id), ["b", "c"]);
});

test("video keeps bilibili and drops image-only platforms", () => {
  const list = [acc("a", "bilibili"), acc("c", "zhihu"), acc("d", "douyin")];
  assert.deepEqual(accountsForKind(list, "video").map((a) => a.id), ["a", "d"]);
});

test("both keeps any platform that takes one of the two types", () => {
  assert.equal(fitsKind("bilibili", "both"), true);
  assert.equal(fitsKind("zhihu", "both"), true);
});

test("names the platforms that take a content type for the empty hint", () => {
  const names = kindPlatformNames("image_text");
  assert.ok(names.includes("小红书"));
  assert.ok(!names.includes("哔哩哔哩"));
});
