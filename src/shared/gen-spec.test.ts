import test from "node:test";
import assert from "node:assert/strict";
import { GEN_SPEC, genSpec, fitTitle, textLimit } from "./gen-spec.ts";
import { platforms } from "./platforms.ts";
import { platformRule } from "./platform-rules.ts";
import { MP_RULES } from "./mp-rules.ts";

test("每个发布平台都有生成规格，尺寸为非零偶数", () => {
  for (const p of platforms) {
    const spec = genSpec(p.id);
    assert.ok(spec.name.length > 0, p.id);
    assert.ok(spec.cover.width > 0 && spec.cover.height > 0, p.id + " cover");
    for (const m of [spec.image, spec.cover, spec.square]) {
      if (!m) continue;
      assert.equal(m.width % 2, 0, p.id + " width even");
      assert.equal(m.height % 2, 0, p.id + " height even");
    }
  }
  assert.equal(genSpec("mp").name, "公众号");
});

test("文本上限直接沿用平台规则，不另抄一份", () => {
  assert.equal(textLimit("douyin", "image_text").titleMax, 20);
  assert.equal(textLimit("douyin", "image_text").topicMax, 5);
  assert.equal(textLimit("xiaohongshu", "image_text").bodyMax, 1000);
  assert.equal(textLimit("bilibili", "video").titleMax, 80);
  assert.equal(textLimit("weixin", "video").titleMin, 6);
  assert.equal(textLimit("weixin", "video").titleMax, 16);
  assert.equal(textLimit("kuaishou", "video").bodyMax, platformRule("kuaishou", "video").bodyMax);
  assert.equal(textLimit("mp", "image_text").titleMax, MP_RULES.titleMax);
  assert.equal(textLimit("mp", "image_text").digestMax, MP_RULES.digestMax);
});

test("合并标题的平台在规格里标出来", () => {
  assert.equal(genSpec("kuaishou").mergeTitleIntoBody, true);
  assert.equal(genSpec("weibo").mergeTitleIntoBody, true);
  assert.equal(genSpec("toutiao").mergeTitleIntoBody, false);
  assert.equal(genSpec("mp").mergeTitleIntoBody, false);
});

test("标题按字符截断，emoji 和中文都算一个", () => {
  assert.equal(fitTitle("早起三十天打卡", 4), "早起三十");
  assert.equal(fitTitle("😀早起", 2), "😀早");
  assert.equal(fitTitle("短", undefined), "短");
  assert.equal(fitTitle("", 10), "");
});

test("封面比例贴平台实际要求", () => {
  assert.deepEqual([genSpec("bilibili").cover.width, genSpec("bilibili").cover.height], [1280, 720]);
  assert.deepEqual([genSpec("xiaohongshu").cover.width, genSpec("xiaohongshu").cover.height], [864, 1536]);
  const mp = genSpec("mp");
  assert.deepEqual([mp.cover.width, mp.cover.height], [1152, 480]);
  assert.ok(mp.square);
  assert.deepEqual([mp.square.width, mp.square.height], [1024, 1024]);
});

test("未知目标抛错而不是返回空规格", () => {
  assert.throws(() => genSpec("nope" as never));
  assert.ok(GEN_SPEC.douyin);
});
