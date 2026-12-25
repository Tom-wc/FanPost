import assert from "node:assert/strict";
import test from "node:test";
import { draftMedia } from "./draft-media.ts";

test("把封面并进配图，放在第一张", () => {
  const r = draftMedia(["a.png", "b.png"], "cover.png");
  assert.deepEqual(r.mediaPaths, ["cover.png", "a.png", "b.png"]);
  assert.equal(r.coverPath, "cover.png");
});

test("没有封面时只用配图，封面取第一张", () => {
  const r = draftMedia(["a.png", "b.png"], undefined);
  assert.deepEqual(r.mediaPaths, ["a.png", "b.png"]);
  assert.equal(r.coverPath, "a.png");
});

test("只有封面也能存成一条图文", () => {
  const r = draftMedia([], "cover.png");
  assert.deepEqual(r.mediaPaths, ["cover.png"]);
  assert.equal(r.coverPath, "cover.png");
});

test("封面已经在配图里时不重复", () => {
  const r = draftMedia(["a.png", "cover.png", "b.png"], "cover.png");
  assert.deepEqual(r.mediaPaths, ["cover.png", "a.png", "b.png"]);
  assert.equal(r.coverPath, "cover.png");
});

test("去掉空路径和重复配图", () => {
  const r = draftMedia(["a.png", "", "a.png", "b.png"], "");
  assert.deepEqual(r.mediaPaths, ["a.png", "b.png"]);
  assert.equal(r.coverPath, "a.png");
});

test("全空时没有图和封面", () => {
  const r = draftMedia([], undefined);
  assert.deepEqual(r.mediaPaths, []);
  assert.equal(r.coverPath, undefined);
});

test("有多少张就存多少张", () => {
  const files = ["1.png", "2.png", "3.png", "4.png", "5.png"];
  assert.equal(draftMedia(files, "cover.png").mediaPaths.length, files.length + 1);
});
