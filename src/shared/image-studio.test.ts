import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_IMAGE_SIZE,
  IMAGE_SLOT_MAX,
  blankSlot,
  exportImageSettings,
  importImageSettings,
  normalizeSlots,
  parseImageSize,
  validateSlots,
} from "./image-studio.ts";

test("尺寸只接受 宽x高 且范围 256–4096", () => {
  assert.equal(parseImageSize("1024x1024"), "1024x1024");
  assert.equal(parseImageSize("1024X1536"), "1024x1536");
  assert.equal(parseImageSize(" 900x383 "), "900x383");
  assert.equal(parseImageSize("100x100"), "");
  assert.equal(parseImageSize("9999x9999"), "");
  assert.equal(parseImageSize("1024*1024"), "");
  assert.equal(parseImageSize(""), "");
  assert.equal(parseImageSize(undefined), "");
});

test("张数不填提示词时指出第几张缺", () => {
  const slots = [blankSlot(), { prompt: "一只猫", size: "1024x1024" }, blankSlot()];
  assert.equal(validateSlots(slots), "第 1 张还没有提示词");
  assert.equal(validateSlots([{ prompt: "猫", size: "1024x1024" }, { prompt: "狗", size: "big" }]), "第 2 张的尺寸不对，要写成 宽x高（256–4096），比如 1024x1024");
  assert.equal(validateSlots([{ prompt: "猫", size: "1024x1024" }]), undefined);
});

test("一次最多九张", () => {
  const many = Array.from({ length: IMAGE_SLOT_MAX + 1 }, (_, i) => ({ prompt: "图" + i, size: "1024x1024" }));
  assert.ok(validateSlots(many)?.includes("最多"));
  assert.equal(normalizeSlots(many).length, IMAGE_SLOT_MAX);
  assert.equal(normalizeSlots(undefined).length, 1);
  assert.equal(normalizeSlots([{ prompt: "猫" }])[0].size, DEFAULT_IMAGE_SIZE);
});

test("一键导入 JSON 设定，缺尺寸用默认", () => {
  const r = importImageSettings('[{"prompt":"雨夜霓虹街道","size":"1024x1536"},{"prompt":"咖啡馆一角"}]');
  assert.equal(r.error, undefined);
  assert.deepEqual(r.slots, [
    { prompt: "雨夜霓虹街道", size: "1024x1536" },
    { prompt: "咖啡馆一角", size: DEFAULT_IMAGE_SIZE },
  ]);
  const wrapped = importImageSettings('{"slots":[{"prompt":"封面","size":"900x383"}]}');
  assert.deepEqual(wrapped.slots, [{ prompt: "封面", size: "900x383" }]);
});

test("一键导入多行文本，支持 提示词|尺寸 和 尺寸|提示词", () => {
  const r = importImageSettings("1. 雨夜霓虹街道 | 1024x1536\n\n2. 900x383 | 城市天际线\n3、咖啡馆一角");
  assert.equal(r.error, undefined);
  assert.deepEqual(r.slots, [
    { prompt: "雨夜霓虹街道", size: "1024x1536" },
    { prompt: "城市天际线", size: "900x383" },
    { prompt: "咖啡馆一角", size: DEFAULT_IMAGE_SIZE },
  ]);
});

test("导入设定出错时给出人能看懂的原因", () => {
  assert.equal(importImageSettings("").error, "先粘贴或导入设定内容");
  assert.ok(importImageSettings("[{bad").error?.includes("JSON"));
  assert.ok(importImageSettings('[{"size":"1024x1024"}]').error?.includes("第 1 条没有 prompt"));
  assert.ok(importImageSettings('[{"prompt":"猫","size":"10x10"}]').error?.includes("尺寸不对"));
  assert.ok(importImageSettings("1024x1024").error?.includes("只有尺寸"));
  assert.ok(importImageSettings(Array.from({ length: 10 }, (_, i) => "图" + i).join("\n")).error?.includes("最多"));
});

test("导出的设定能原样再导入", () => {
  const slots = [{ prompt: "雨夜霓虹街道", size: "1024x1536" }, { prompt: "咖啡馆一角", size: "900x383" }];
  const back = importImageSettings(exportImageSettings(slots));
  assert.equal(back.error, undefined);
  assert.deepEqual(back.slots, slots);
});
