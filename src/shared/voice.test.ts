import test from "node:test";
import assert from "node:assert/strict";
import { composeArgs, narrationText, srtText, subtitleCues } from "./voice.ts";

test("短句按标点切成分条字幕，时间轴首尾对齐", () => {
  const cues = subtitleCues("第一句话。第二句话！第三句话？", 6);
  assert.equal(cues.length, 3);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[2].end, 6);
  assert.deepEqual(cues.map((c) => c.text), ["第一句话。", "第二句话！", "第三句话？"]);
  assert.ok(cues[1].start >= cues[0].end);
});

test("长句超过单行上限时继续切开", () => {
  const long = "这是一个特别长特别长的句子，需要被拆成好几条字幕来显示，否则一屏放不下。";
  const cues = subtitleCues(long, 8, 10);
  assert.ok(cues.length > 3);
  for (const cue of cues) assert.ok(Array.from(cue.text).length <= 10, cue.text);
});

test("空文本或零时长返回空数组", () => {
  assert.deepEqual(subtitleCues("   \n ", 5), []);
  assert.deepEqual(subtitleCues("有内容", 0), []);
  assert.deepEqual(subtitleCues("有内容", -1), []);
});

test("时长按字数分配，总和等于总时长", () => {
  const cues = subtitleCues("短句。这是一条长很多很多很多很多的话。", 10);
  const sum = cues.reduce((n, c) => n + (c.end - c.start), 0);
  assert.ok(Math.abs(sum - 10) < 0.05, String(sum));
  assert.ok(cues[1].end - cues[1].start > cues[0].end - cues[0].start);
});

test("总时长不够分时仍然铺满，不会超出", () => {
  const cues = subtitleCues("一句。两句。三句。四句。", 1);
  assert.equal(cues.length, 4);
  assert.equal(cues[0].start, 0);
  assert.equal(cues[3].end, 1);
  for (const cue of cues) assert.ok(cue.end >= cue.start);
});

test("SRT 时间格式和序号正确", () => {
  const text = srtText([
    { text: "第一句", start: 0, end: 1.5 },
    { text: "第二句", start: 1.5, end: 65.25 },
  ]);
  assert.equal(text, "1\n00:00:00,000 --> 00:00:01,500\n第一句\n\n2\n00:00:01,500 --> 00:01:05,250\n第二句\n");
});

test("口播稿去掉列表符号和多余空行", () => {
  assert.equal(narrationText("1. 第一点\n- 第二点\n\n  第三点  "), "第一点。第二点。第三点");
  assert.equal(narrationText(""), "");
});

test("合成参数挂上配音和字幕，路径里的冒号被转义", () => {
  const args = composeArgs({ video: "C:/v/a.mp4", audio: "C:/a/b.wav", srt: "C:/s/c.srt", output: "C:/o/d.mp4", width: 1080, height: 1920 });
  const filter = args[args.indexOf("-vf") + 1];
  assert.ok(filter.includes("subtitles="));
  assert.ok(filter.includes("C\\:/s/c.srt"));
  assert.ok(filter.includes("FontSize="));
  assert.ok(args.includes("-shortest"));
  assert.equal(args[args.indexOf("-map") + 1], "0:v");
  assert.ok(args.includes("libx264"));
  assert.equal(args[args.length - 1], "C:/o/d.mp4");
});
