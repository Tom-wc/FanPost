import assert from "node:assert/strict";
import test from "node:test";
import { backendTitleCandidates, publishUploadTimeout, stillUploading, weiboProfileUrl } from "./publish-verification.ts";

test("weibo verification URL points at the account profile when a numeric uid is known", () => {
  assert.equal(weiboProfileUrl("3270014270"), "https://weibo.com/u/3270014270");
  assert.equal(weiboProfileUrl(" 12345 "), "https://weibo.com/u/12345");
  assert.equal(weiboProfileUrl(""), undefined);
  assert.equal(weiboProfileUrl("abc"), undefined);
  assert.equal(weiboProfileUrl("12/../u/1"), undefined);
});

test("Bilibili and Weixin cannot verify another video with a shared title prefix", () => {
  const title = "今日开源热点趋势项目推荐：supabase｜围绕 Postgres 的开发平台";
  const other = "今日开源热点趋势项目推荐：colibri｜纯 C 磁盘流式运行超大模型";
  for (const platform of ["bilibili", "weixin"]) {
    const candidates = backendTitleCandidates(platform, title);
    assert.deepEqual(candidates, [title]);
    assert.equal(candidates.some((candidate) => other.includes(candidate)), false);
    assert.equal(candidates.some((candidate) => title.includes(candidate)), true);
  }
});

test("Weixin leaves time for processing after a three-minute upload", () => {
  assert.ok(publishUploadTimeout("weixin") > 180000 + 8000);
  assert.equal(publishUploadTimeout("bilibili"), 180000);
});

test("stillUploading recognises upload progress and ignores finished pages", () => {
  assert.equal(stillUploading("视频上传中 37%"), true);
  assert.equal(stillUploading("正在上传 1.2MB/s"), true);
  assert.equal(stillUploading("视频处理中，请稍候"), true);
  assert.equal(stillUploading("上传成功 100%"), false);
  assert.equal(stillUploading("发布 定时发布 暂存离开"), false);
});
