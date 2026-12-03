import assert from "node:assert/strict";
import test from "node:test";
import { auditReasonFrom } from "./publish-audit.ts";

test("auditReasonFrom pulls the problem, location and outcome out of the xhs audit dialog", () => {
  const dialog = "笔记审核详情\n处置结果\n限制推荐和搜索\n处置时间 2026-12-03 10:00\n存在问题\n站外引流\n1. 笔记中含有站外平台信息\n违规内容\n图片\n第 2 张\n可能存在的问题\n平台建议\n删除相关信息";
  assert.equal(auditReasonFrom(dialog), "问题：站外引流；违规位置：图片 第 2 张；限制推荐和搜索");
});

test("auditReasonFrom returns empty when the dialog has none of the sections", () => {
  assert.equal(auditReasonFrom("加载中"), "");
});
