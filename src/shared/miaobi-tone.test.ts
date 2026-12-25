import test from "node:test";
import assert from "node:assert/strict";
import { machineTone } from "./miaobi-tone.ts";

test("套话多的文章机器味高，并列出命中的词和次数", () => {
  const r = machineTone("在当今社会，值得注意的是，时间管理非常重要。总而言之，我们需要不断提升自我。综上所述，让我们一起努力。总而言之，加油。");
  assert.equal(r.level, "high");
  const top = r.hits[0];
  assert.equal(top.phrase, "总而言之");
  assert.equal(top.count, 2);
  assert.ok(r.hits.some((h) => h.phrase === "值得注意的是"));
});

test("口语化的文章机器味低", () => {
  const r = machineTone("我上个月试了早睡，头三天真难受，到第二周反而白天不困了。你也可以先从提前半小时开始。");
  assert.equal(r.level, "low");
  assert.equal(r.hits.length, 0);
});

test("按每千字命中数分档，短文不因一个词就判高", () => {
  const filler = "我今天去菜市场买了点青菜，回来煮了碗面。".repeat(20);
  assert.equal(machineTone(filler + "总而言之").level, "low");
  assert.equal(machineTone("").level, "low");
});
