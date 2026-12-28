import test from "node:test";
import assert from "node:assert/strict";
import {
  applyMiaobiPrompts,
  articleHeadings,
  buildMiaobiImageMessages,
  miaobiImageSlots,
  MIAOBI_COVER_SIZE,
  MIAOBI_INLINE_SIZE,
  parseMiaobiImagePrompts,
} from "./miaobi-images.ts";
import { aiStyleText } from "./hot-ai-image.ts";
import { parseImageSize } from "./image-studio.ts";

test("妙笔配图：封面用公众号封面尺寸，小标题各一张配图", () => {
  const slots = miaobiImageSlots({ title: "下班后的两小时", body: "## 先放下手机\n正文\n## 做一件小事\n正文\n## 早点睡\n正文" });
  assert.equal(slots.length, 4);
  assert.equal(slots[0].size, MIAOBI_COVER_SIZE);
  assert.ok(slots[0].prompt.includes("下班后的两小时"));
  assert.ok(slots[1].prompt.includes("先放下手机"));
  assert.equal(slots[1].size, MIAOBI_INLINE_SIZE);
  for (const s of slots) assert.ok(parseImageSize(s.size));
});

test("妙笔配图：没有小标题时只出封面，主题会补进封面提示词", () => {
  const slots = miaobiImageSlots({ title: "标题", body: "只有正文", topic: "周末去哪儿" });
  assert.equal(slots.length, 1);
  assert.ok(slots[0].prompt.includes("周末去哪儿"));
});

test("妙笔配图：小标题去重且最多三张，标题为空不出图", () => {
  const body = "## A\n## A\n## B\n## C\n## D";
  assert.deepEqual(articleHeadings(body), ["A", "B", "C"]);
  assert.equal(miaobiImageSlots({ title: "", body }).length, 0);
});

test("妙笔配图：兜底提示词带上所选风格，全部要求不出文字", () => {
  const style = aiStyleText("watercolor");
  const slots = miaobiImageSlots({ title: "周末去哪儿", body: "## 早起\n## 散步", style });
  assert.equal(slots.length, 3);
  for (const s of slots) {
    assert.ok(s.prompt.includes(style));
    assert.ok(s.prompt.includes("不要出现文字"));
  }
});

test("妙笔配图：给文本模型的消息带标题、小标题顺序和统一风格，标题为空不出消息", () => {
  const style = aiStyleText("flat");
  const msgs = buildMiaobiImageMessages({ title: "下班后的两小时", body: "## 先放下手机\n## 做一件小事" }, style);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.ok(msgs[0].content.includes('{"pages"'));
  assert.ok(msgs[0].content.includes("统一用这个风格：" + style));
  assert.equal(msgs[1].role, "user");
  assert.ok(msgs[1].content.includes("标题：下班后的两小时"));
  assert.ok(msgs[1].content.includes("第 1 张（封面）：下班后的两小时"));
  assert.ok(msgs[1].content.includes("第 2 张（小标题「先放下手机」）"));
  assert.ok(msgs[1].content.includes("第 3 张（小标题「做一件小事」）"));
  assert.deepEqual(buildMiaobiImageMessages({ title: " ", body: "## A" }, style), []);
});

test("妙笔配图：解析文本模型返回并写回对应槽位，缺失的保留兜底提示词和尺寸", () => {
  const slots = miaobiImageSlots({ title: "下班后的两小时", body: "## 先放下手机\n## 做一件小事", style: aiStyleText("flat") });
  const written = parseMiaobiImagePrompts('{"pages":["傍晚窗边的沙发，暖灯，一位年轻人在看书", ""]}', slots.length);
  const next = applyMiaobiPrompts(slots, written);
  assert.equal(next[0].prompt, "傍晚窗边的沙发，暖灯，一位年轻人在看书");
  assert.equal(next[0].size, MIAOBI_COVER_SIZE);
  assert.equal(next[1].prompt, slots[1].prompt);
  assert.equal(next[2].prompt, slots[2].prompt);
  assert.equal(next[2].size, MIAOBI_INLINE_SIZE);
});
