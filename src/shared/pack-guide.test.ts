import test from "node:test";
import assert from "node:assert/strict";
import { packGuide, packAiPrompt, packSpecText } from "./pack-guide.ts";
import { platformRule } from "./platform-rules.ts";
import { copyFromText } from "./content-pack.ts";

test("生成规范的字数上限直接取自平台规则，平台规则改了规范跟着变", () => {
  const rows = packGuide();
  const douyinVideo = rows.find((r) => r.platform === "douyin" && r.type === "video");
  assert.equal(douyinVideo?.titleMax, platformRule("douyin", "video").titleMax);
  const xhsImage = rows.find((r) => r.platform === "xiaohongshu" && r.type === "image_text");
  assert.equal(xhsImage?.imageMax, platformRule("xiaohongshu", "image_text").imageMax);
  assert.ok(!rows.some((r) => r.platform === "zhihu" && r.type === "video"));
});

test("AI 提示词写清文件命名、分段写法和各平台限制", () => {
  const text = packAiPrompt("电子发票一键打印");
  assert.match(text, /电子发票一键打印/);
  assert.match(text, /【标题】/);
  assert.match(text, /抖音\.txt/);
  assert.match(text, /小红书_p1\.jpg/);
  assert.match(text, /视频号.*6-16 字/);
  assert.match(text, /快手.*标题会并到正文第一行/);
  assert.match(text, /哔哩哔哩.*标题 ≤80 字/);
});

test("按规范写出的文案导入时，配图建议不会混进正文或话题", () => {
  const got = copyFromText(["文件名：抖音.txt", "【标题】发票一键打印", "【正文】三步搞定", "【话题】发票 报销", "【配图建议】封面写大字"].join("\n"));
  assert.deepEqual(got, { title: "发票一键打印", text: "三步搞定", topics: ["发票", "报销"] });
});

test("规范全文不含选题，可以直接复制给人或 AI 用", () => {
  const text = packSpecText();
  assert.match(text, /【文案格式】/);
  assert.match(text, /抖音\.txt/);
  assert.match(text, /视频号.*6-16 字/);
  assert.doesNotMatch(text, /在这里写选题/);
});
