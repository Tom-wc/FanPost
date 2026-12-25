import test from "node:test";
import assert from "node:assert/strict";
import { CARD_PALETTES, filmSegments, hotFilmSpec, isVideoFile } from "./film-plan.ts";
import type { Shot } from "./storyboard.ts";

const shots: Shot[] = [
  { line: "第一句台词", visual: "城市夜景", motion: "push-in", emphasis: "第一句" },
  { line: "第二句台词", visual: "咖啡特写", motion: "pan-left" },
  { line: "第三句台词", visual: "窗外下雨", motion: "still" },
];
const spans = [
  { start: 0, end: 3 },
  { start: 3, end: 5.5 },
  { start: 5.5, end: 9 },
];

test("按扩展名识别视频素材", () => {
  assert.equal(isVideoFile("C:/a/b.MP4"), true);
  assert.equal(isVideoFile("/x/y.mov"), true);
  assert.equal(isVideoFile("/x/y.png"), false);
});

test("我的素材循环使用，图片和视频混排", () => {
  const segs = filmSegments(shots, spans, { mode: "material", materials: ["a.jpg", "b.mp4"] });
  assert.deepEqual(segs.map((s) => s.source), [
    { kind: "image", file: "a.jpg" },
    { kind: "video", file: "b.mp4" },
    { kind: "image", file: "a.jpg" },
  ]);
});

test("没选素材时报错", () => {
  assert.throws(() => filmSegments(shots, spans, { mode: "material", materials: [] }), /素材/);
});

test("热点视频按正文分镜，卡片图按顺序当素材，竖屏平台沿用自己的尺寸", () => {
  const spec = hotFilmSpec({ title: "早起三十天", body: ["1. 第一点很重要。", "2. 第二点也要做。"].join(String.fromCharCode(10)), frames: ["cover.png", "p1.png", "p2.png"], platform: "douyin" });
  assert.equal(spec.mode, "material");
  assert.deepEqual(spec.materials, ["cover.png", "p1.png", "p2.png"]);
  assert.equal(spec.target, "douyin");
  assert.equal(spec.storyboard.title, "早起三十天");
  assert.equal(spec.showTitle, false);
});

test("热点视频一张卡一个镜头：封面念标题，每张要点卡念它自己那段，配音和卡片对得上", () => {
  const body = ["以前晚上刷手机。第二天起不来。", "早上先做最难的事。", "坚持三十天看看。"].join(String.fromCharCode(10) + String.fromCharCode(10));
  const spec = hotFilmSpec({ title: "早起三十天", body, frames: ["c.png", "1.png", "2.png", "3.png"], platform: "douyin" });
  assert.deepEqual(spec.storyboard.shots.map((s) => s.line), ["早起三十天", "以前晚上刷手机。第二天起不来", "早上先做最难的事", "坚持三十天看看"]);
});

test("横屏平台的热点视频仍按竖版卡片出，不裁掉卡片上的字", () => {
  const spec = hotFilmSpec({ title: "标题", body: "一句话。", frames: ["a.png"], platform: "bilibili" });
  assert.equal(spec.target, "douyin");
});

test("热点视频正文为空时用标题配音", () => {
  const spec = hotFilmSpec({ title: "只有标题", body: "  ", frames: ["a.png"], platform: "douyin" });
  assert.equal(spec.storyboard.shots[0].line, "只有标题");
});

test("热点卡片视频不再叠底部字幕，卡片上就是配音原文；镜头只推拉不平移", () => {
  const spec = hotFilmSpec({ title: "标题", body: "1. 第一点很重要。" + String.fromCharCode(10) + "2. 第二点也要做到", frames: ["c.png", "1.png", "2.png"], platform: "douyin" });
  assert.equal(spec.subtitles, false);
  assert.ok(spec.storyboard.shots.every((s) => s.motion === "push-in" || s.motion === "pull-out"));
});

test("文字卡片轮换配色", () => {
  const segs = filmSegments(shots, spans, { mode: "card" });
  assert.deepEqual(segs[0].source, { kind: "card", colors: CARD_PALETTES[0] });
  assert.deepEqual(segs[1].source, { kind: "card", colors: CARD_PALETTES[1] });
});

test("热点视频只用自己的卡片当画面，不再去外国图库找素材", () => {
  const spec = hotFilmSpec({ title: "标题", body: "第一句。第二句。", frames: ["c.png", "1.png"], platform: "douyin" });
  assert.equal(spec.mode, "material");
  assert.equal("stock" in spec, false);
});
