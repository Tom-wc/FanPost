import test from "node:test";
import assert from "node:assert/strict";
import {
  HOT_AI_STYLES,
  HOT_IMAGE_MAX,
  aiImageError,
  aiStyleText,
  buildHotImagePromptMessages,
  hotCardImagePrompts,
  parseHotImagePrompts,
  pickAiImages,
} from "./hot-ai-image.ts";

test("热点 AI 配图：兜底提示词封面用标题、要点页各自一条，带所选风格且不带引号原句", () => {
  const flat = aiStyleText("flat");
  const prompts = hotCardImagePrompts("下班后的两小时", ["下班后的两小时", "先放下手机", "做一件小事"], flat);
  assert.equal(prompts.length, 3);
  assert.ok(prompts[0].startsWith("下班后的两小时"));
  assert.ok(prompts[1].startsWith("先放下手机"));
  assert.ok(prompts[2].startsWith("做一件小事"));
  for (const p of prompts) {
    assert.ok(p.includes("扁平插画"));
    assert.ok(p.endsWith("画面简洁干净"));
    assert.ok(!/[「」""]/.test(p));
  }
});

test("热点 AI 配图：标题为空不出提示词，没有要点页时只出封面", () => {
  assert.deepEqual(hotCardImagePrompts("  ", ["a"]), []);
  assert.equal(hotCardImagePrompts("标题", []).length, 1);
});

test("热点 AI 配图：页面过多时截到卡片上限，长文本压成一行并截断", () => {
  const pages = Array.from({ length: 10 }, (_, i) => "要点" + i);
  assert.equal(hotCardImagePrompts("主题", pages).length, HOT_IMAGE_MAX);
  const long = hotCardImagePrompts("主题", ["主题", "很长的\n  要点  ".repeat(60)]);
  assert.equal(long.length, 2);
  assert.ok(!long[1].includes("\n"));
  assert.ok(long[1].length < 180);
});

test("热点 AI 配图：风格自定义可覆盖预设，空白或未知风格回落默认写实照片", () => {
  assert.equal(aiStyleText("custom", "  水墨国风，\n留白构图  "), "水墨国风， 留白构图");
  assert.equal(aiStyleText("custom", "   "), aiStyleText("photo"));
  assert.equal(aiStyleText("not-a-style"), aiStyleText("photo"));
  assert.equal(aiStyleText(undefined), aiStyleText("photo"));
  assert.equal(aiStyleText("custom", "风".repeat(200)).length, 60);
  assert.ok(HOT_AI_STYLES.some((s) => s.id === "custom"));
  assert.ok(hotCardImagePrompts("主题", ["主题"], aiStyleText("custom", "赛博朋克霓虹夜景"))[0].includes("赛博朋克霓虹夜景"));
});

test("热点 AI 配图：给文本模型的消息带主题、每页内容和统一风格", () => {
  const style = aiStyleText("watercolor");
  const msgs = buildHotImagePromptMessages("下班后的两小时", ["下班后的两小时", "先放下手机"], style);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.ok(msgs[0].content.includes('{"pages"'));
  assert.ok(msgs[0].content.includes("统一用这个风格：" + style));
  assert.equal(msgs[1].role, "user");
  assert.ok(msgs[1].content.includes("主题：下班后的两小时"));
  assert.ok(msgs[1].content.includes("第 1 页（封面）：下班后的两小时"));
  assert.ok(msgs[1].content.includes("第 2 页：先放下手机"));
});

test("热点 AI 配图：解析文本模型返回，缺页留空，坏 JSON 全部留空，超长截断", () => {
  const ok = parseHotImagePrompts('好的：{"pages":["温暖的客厅","  手机关机  ","' + "长".repeat(300) + '"]}', 3);
  assert.equal(ok[0], "温暖的客厅");
  assert.equal(ok[1], "手机关机");
  assert.ok(ok[2].length <= 140);
  assert.deepEqual(parseHotImagePrompts("不是 JSON", 2), ["", ""]);
  assert.deepEqual(parseHotImagePrompts('{"pages":["只有一条"]}', 2), ["只有一条", ""]);
  assert.deepEqual(parseHotImagePrompts('{"pages":[1, null, "第三"]}', 3), ["", "", "第三"]);
});

test("热点 AI 配图：结果只取每页第一张，失败页留空，错误取第一条", () => {
  assert.deepEqual(pickAiImages([{ ok: true, images: ["a", "b"] }, { ok: false, images: [], error: "超时" }, { ok: true, images: [] }]), ["a", "", ""]);
  assert.equal(aiImageError([{ ok: true, images: ["a"] }, { ok: false, images: [], error: "超时" }], "兜底"), "超时");
  assert.equal(aiImageError([{ ok: true, images: ["a"] }], "兜底"), "兜底");
  assert.equal(aiImageError([], undefined), "");
});
