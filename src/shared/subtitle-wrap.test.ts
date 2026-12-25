import test from "node:test";
import assert from "node:assert/strict";
import { clauseWrap, cueTexts, textUnits, wordsOf, wrapText } from "./subtitle-wrap.ts";

test("chinese counts as one unit and latin as about half", () => {
  assert.equal(textUnits("你好"), 2);
  assert.ok(textUnits("abcd") < 3);
});

test("word segmentation keeps chinese words together", () => {
  assert.ok(wordsOf("定了个规矩").includes("规矩"));
});

test("wrapText never splits a chinese word across lines", () => {
  const lines = wrapText("他给自己定了个规矩每天早上六点起床跑步", 9);
  assert.ok(lines.length >= 2);
  assert.ok(!lines.some((l, i) => i > 0 && lines[i - 1].endsWith("规") && l.startsWith("矩")));
  assert.ok(lines.every((l) => textUnits(l) <= 9));
});

test("wrapText balances two lines instead of a long line and a stub", () => {
  const lines = wrapText("今天我们来聊一聊怎么把短视频做得更好看", 16);
  assert.equal(lines.length, 2);
  assert.ok(Math.abs(textUnits(lines[0]) - textUnits(lines[1])) <= 3);
});

test("wrapText never starts a line with closing punctuation", () => {
  const lines = wrapText("第一点很重要，第二点也很重要，第三点最重要。", 6);
  assert.ok(lines.every((l) => !/^[，。！？、]/u.test(l)));
});

test("wrapText keeps short text on one line", () => {
  assert.deepEqual(wrapText("一句话", 10), ["一句话"]);
  assert.deepEqual(wrapText("  ", 10), []);
});

test("cueTexts keeps a short sentence whole", () => {
  assert.deepEqual(cueTexts("早上好，今天天气不错", 12), ["早上好，今天天气不错"]);
});

test("cueTexts splits long sentences at commas first", () => {
  const cues = cueTexts("如果你每天都在加班，回家只想躺着刷手机，那这条视频你一定要看完，因为接下来说的三个习惯能改变你", 8);
  assert.ok(cues.length >= 2);
  assert.ok(cues.every((c) => textUnits(c) <= 16));
  assert.equal(cues.join(""), "如果你每天都在加班，回家只想躺着刷手机，那这条视频你一定要看完，因为接下来说的三个习惯能改变你");
});

test("cueTexts splits a long clause into even pieces without breaking words", () => {
  const cues = cueTexts("坚持每天早上六点起床跑步五公里然后冲个冷水澡再吃一顿丰盛的早餐", 8, 1);
  assert.ok(cues.every((c) => textUnits(c) <= 8));
  assert.ok(cues.every((c) => textUnits(c) >= 3));
});

test("数字和后面的量词粘在一起，零散单字两两成词，换行不拆「鸡汤」「30天」", () => {
  const words = wordsOf("效率翻倍不是鸡汤，是我这30天最直观的体验");
  assert.ok(words.includes("鸡汤"));
  assert.ok(words.includes("翻倍"));
  assert.ok(words.includes("30天"));
  assert.equal(words.join(""), "效率翻倍不是鸡汤，是我这30天最直观的体验");
});

test("大字卡片优先在标点处换行，分句太长才按词换", () => {
  assert.deepEqual(clauseWrap("这30天我给自己定了个规矩：晚上不刷手机，到点睡；", 14), ["这30天我给自己定了个规矩：", "晚上不刷手机，到点睡；"]);
  const long = clauseWrap("如果你也想试别一上来就逼自己五点起床", 8);
  assert.equal(long.join(""), "如果你也想试别一上来就逼自己五点起床");
  assert.ok(long.every((l) => textUnits(l) <= 8));
});
