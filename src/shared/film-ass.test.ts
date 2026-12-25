import { test } from "node:test";
import assert from "node:assert/strict";
import { assText, cardChars, cueChars, safeBottom, shotCues, SUBTITLE_STYLES } from "./film-ass.ts";

const shots = [
  { line: "做自媒体第一个坑，什么都想做。", visual: "a", motion: "still" as const, emphasis: "第一个坑" },
  { line: "第二个坑，不看数据。", visual: "b", motion: "still" as const },
];
const spans = [
  { start: 0, end: 4 },
  { start: 4, end: 7 },
];

test("四种字幕样式都有名字", () => {
  assert.deepEqual(Object.keys(SUBTITLE_STYLES).sort(), ["bold", "box", "clean", "highlight"]);
});

test("每行字数按字号和画面宽度算，竖屏比横屏少", () => {
  const portrait = cueChars("bold", 1080, 1920);
  const landscape = cueChars("bold", 1920, 1080);
  assert.ok(portrait >= 8 && portrait < landscape);
});

test("字幕按镜头切，时间落在各自镜头里，重点词跟着带上", () => {
  const cues = shotCues(shots, spans, 10);
  assert.ok(cues.length >= 2);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[cues.length - 1].end, 7);
  for (const c of cues) assert.ok(c.end > c.start);
  const firstShot = cues.filter((c) => c.end <= 4);
  assert.ok(firstShot.some((c) => c.emphasis === "第一个坑"));
});

test("ASS 文件：分辨率按成片、重点词高亮、开头标题、文字卡片大字、特殊字符转义", () => {
  const text = assText({
    width: 1080,
    height: 1920,
    style: "highlight",
    font: "Microsoft YaHei",
    cues: [
      { text: "做自媒体第一个坑，", start: 0, end: 2, emphasis: "第一个坑" },
      { text: "别{乱}来\\真的", start: 2, end: 4 },
    ],
    title: { text: "新手别踩的5个坑", end: 2.5 },
    cards: [{ text: "不看数据", start: 4, end: 7 }],
  });
  assert.match(text, /PlayResX: 1080/);
  assert.match(text, /PlayResY: 1920/);
  assert.match(text, /Style: Sub,Microsoft YaHei/);
  assert.match(text, /\{\\c&H[0-9A-F]{8}&\}第一个坑\{\\c\}/i);
  assert.match(text, /Dialogue: 1,0:00:00\.00,0:00:02\.50,Title,/);
  assert.match(text, /Dialogue: 1,0:00:04\.00,0:00:07\.00,Card,,0,0,0,,.*不看数据/);
  assert.ok(!text.includes("{乱}"));
  assert.match(text, /0:00:02\.00,0:00:04\.00,Sub/);
});

test("非高亮样式不加颜色标签", () => {
  const text = assText({ width: 1920, height: 1080, style: "clean", font: "PingFang SC", cues: [{ text: "一句话", start: 0, end: 1, emphasis: "一句" }] });
  assert.ok(!/\\c&H/.test(text));
  assert.match(text, /Style: Sub,PingFang SC/);
});

test("卡片长句按宽度换行，不再一行冲出画面", () => {
  const long = "如果你每天都在加班回家只想躺着刷手机那这条视频一定要看完";
  const text = assText({ width: 1080, height: 1920, style: "bold", font: "Microsoft YaHei", cues: [], cards: [{ text: long, start: 0, end: 3 }] });
  const line = text.split("\n").find((l) => l.includes(",Card,"))!;
  const parts = line.split("}").slice(1).join("}").split("\N");
  assert.ok(parts.length >= 3);
  assert.ok(parts.every((p) => Array.from(p).length <= cardChars(1080, 1920)));
});

test("字幕长句不在词中间断开，最多两行，竖屏字幕在平台按钮区之上", () => {
  const cues = shotCues([{ line: "他给自己定了个规矩，每天早上六点起床跑步五公里，坚持了整整三年。" }], [{ start: 0, end: 8 }], 9);
  for (const c of cues) {
    const lines = c.text.split("\n");
    assert.ok(lines.length <= 2);
    assert.ok(!c.text.includes("规\n矩"));
  }
  const text = assText({ width: 1080, height: 1920, style: "bold", font: "F", cues });
  const sub = text.split("\n").find((l) => l.startsWith("Style: Sub"))!;
  assert.ok(Number(sub.split(",").slice(-2)[0]) >= safeBottom(1080, 1920));
  assert.ok(safeBottom(1080, 1920) > safeBottom(1920, 1080));
});

test("片头标题太长时按画面宽度折行，不会出画", () => {
  const ass = assText({ width: 1080, height: 1920, style: "bold", font: "F", cues: [], title: { text: "存款利率会重走1999年老路吗？普通人这样管现金流", end: 3 } });
  const line = ass.split("\n").find((l) => l.includes(",Title,")) ?? "";
  const text = (line.split(",,").pop() ?? "").trim();
  const parts = text.replace(/\{[^}]*\}/g, "").split(String.fromCharCode(92) + "N");
  assert.ok(parts.length >= 2);
  assert.ok(Math.max(...parts.map((s) => Array.from(s).length)) <= Math.floor((1080 * 0.8) / (0.085 * 1080)));
});
