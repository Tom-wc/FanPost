import test from "node:test";
import assert from "node:assert/strict";
import { articleHeadings, miaobiImageSlots, MIAOBI_COVER_SIZE, MIAOBI_INLINE_SIZE } from "./miaobi-images.ts";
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
