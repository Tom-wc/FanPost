import { test } from "node:test";
import assert from "node:assert/strict";
import { clipLengths, filmArgs, filmGraph, motionFilter, TRANSITIONS, xfadeOffsets, type FilmPlan } from "./film.ts";

test("转场重叠：除最后一镜外每镜多出转场时长，拼完总长不变", () => {
  const nominal = [4, 3, 5];
  assert.deepEqual(clipLengths(nominal, "fade", 0.5), [4.5, 3.5, 5]);
  assert.deepEqual(xfadeOffsets(nominal, 0.5), [4, 7]);
  assert.deepEqual(clipLengths(nominal, "none", 0.5), nominal);
});

test("转场太长时压到最短镜头的一半以内", () => {
  assert.deepEqual(clipLengths([1.2, 3], "fade", 1), [1.8, 3]);
});

test("运镜：推近放大、拉远缩小、平移改坐标、静止不动，帧数按时长", () => {
  const push = motionFilter("push-in", 4, 1080, 1920, 25);
  assert.match(push, /zoompan=z='1\+0\.12\*on\/100'/);
  assert.match(push, /d=100/);
  assert.match(push, /s=1080x1920/);
  assert.match(motionFilter("pull-out", 2, 1080, 1920, 25), /z='1\.12-0\.12\*on\/50'/);
  assert.match(motionFilter("pan-left", 2, 1080, 1920, 25), /x='\(iw-iw\/zoom\)\*\(1-on\/50\)'/);
  assert.match(motionFilter("pan-down", 2, 1080, 1920, 25), /y='\(ih-ih\/zoom\)\*on\/50'/);
  assert.match(motionFilter("still", 2, 1080, 1920, 25), /z='1'/);
});

const plan: FilmPlan = {
  segments: [
    { source: { kind: "image", file: "C:\\a\\1.png" }, seconds: 4, motion: "push-in" },
    { source: { kind: "video", file: "C:\\a\\clip.mp4" }, seconds: 3, motion: "still" },
    { source: { kind: "card", colors: ["0x1f2a44", "0x6b4e9b"] }, seconds: 5, motion: "still" },
  ],
  transition: "slideleft",
  transitionSeconds: 0.5,
  width: 1080,
  height: 1920,
  fps: 25,
  voice: "C:\\a\\voice.mp3",
  ass: "C:\\a\\sub.ass",
  output: "C:\\a\\out.mp4",
};

test("图片单帧进 zoompan，视频循环裁到时长，文字卡片用渐变底", () => {
  const args = filmArgs(plan, "C:\\a\\graph.txt");
  const iImage = args.indexOf("C:\\a\\1.png");
  assert.notEqual(args[iImage - 2], "-loop");
  const iClip = args.indexOf("C:\\a\\clip.mp4");
  assert.deepEqual(args.slice(iClip - 5, iClip - 1), ["-stream_loop", "-1", "-t", "3.500"]);
  assert.ok(args.some((a) => a.startsWith("gradients=s=1080x1920")));
  assert.ok(args.includes("-filter_complex_script"));
  assert.equal(args[args.indexOf("-t", args.indexOf("-filter_complex_script")) + 1], "12.000");
  assert.equal(args[args.length - 1], "C:\\a\\out.mp4");
});

test("滤镜图：转场链两次、偏移正确、最后烧 ASS 字幕，无背景音乐时只用配音", () => {
  const g = filmGraph(plan);
  assert.equal((g.match(/xfade=transition=slideleft/g) ?? []).length, 2);
  assert.match(g, /offset=4\.000/);
  assert.match(g, /offset=7\.000/);
  assert.match(g, /ass=filename='C\\:\/a\/sub\.ass'\[vout\]/);
  assert.ok(!g.includes("sidechaincompress"));
  assert.match(g, /\[3:a\].*loudnorm=I=-16.*\[aout\]/);
});

test("有背景音乐时人声说话自动压低音乐，结尾淡出", () => {
  const g = filmGraph({ ...plan, bgm: "C:\\a\\bgm.mp3", bgmVolume: 0.3 });
  assert.match(g, /\[4:a\]loudnorm=I=-25.*volume=1\.20/);
  assert.match(g, /\[3:a\].*loudnorm=I=-16/);
  assert.match(g, /sidechaincompress/);
  assert.match(g, /amix=inputs=2:duration=first/);
  assert.match(g, /afade=t=out:st=10\.500:d=1\.500/);
  const args = filmArgs({ ...plan, bgm: "C:\\a\\bgm.mp3" }, "g.txt");
  const iBgm = args.indexOf("C:\\a\\bgm.mp3");
  assert.deepEqual(args.slice(iBgm - 3, iBgm - 1), ["-stream_loop", "-1"]);
});

test("不要转场时用 concat 直接拼", () => {
  const g = filmGraph({ ...plan, transition: "none" });
  assert.ok(!g.includes("xfade"));
  assert.match(g, /concat=n=3:v=1:a=0/);
});

test("转场列表包含 auto、none 与 ffmpeg xfade 认识的名字", () => {
  for (const t of TRANSITIONS) assert.match(t.id, /^(auto|none|fade|dissolve|slideleft|slideup|wipeleft|circleopen|smoothleft)$/);
});

test("auto 智能转场：大多数硬切 concat，仅在 jump 标记或段落节点放 1~2 处 dissolve 叠化且总长精确对齐", () => {
  const autoPlan: FilmPlan = {
    ...plan,
    transition: "auto",
    grade: true,
    segments: [
      { source: { kind: "image", file: "C:\\a\\1.png" }, seconds: 3, motion: "push-in" },
      { source: { kind: "image", file: "C:\\a\\2.png" }, seconds: 4, motion: "still", jump: true },
      { source: { kind: "image", file: "C:\\a\\3.png" }, seconds: 3, motion: "pull-out" },
      { source: { kind: "image", file: "C:\\a\\4.png" }, seconds: 5, motion: "still" },
    ],
  };
  const g = filmGraph(autoPlan);
  assert.equal((g.match(/xfade=transition=dissolve/g) ?? []).length, 1);
  assert.match(g, /\[s0\]\[s1\]concat=n=2:v=1:a=0\[g0\]/);
  assert.match(g, /\[s2\]\[s3\]concat=n=2:v=1:a=0\[g1\]/);
  assert.match(g, /\[g0\]\[g1\]xfade=transition=dissolve:duration=0\.500:offset=7\.000\[vcat\]/);
  assert.match(g, /colorbalance=/);
  assert.match(g, /highpass=f=85,acompressor=/);
});
