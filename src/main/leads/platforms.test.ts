import test from "node:test";
import assert from "node:assert/strict";
import { COMMENT_PAGES, pickWorks } from "./platforms.ts";

test("pickWorks returns empty list on missing or invalid json", () => {
  assert.deepEqual(pickWorks(undefined, 5), []);
  assert.deepEqual(pickWorks("", 5), []);
  assert.deepEqual(pickWorks("not json", 5), []);
  assert.deepEqual(pickWorks("{}", 5), []);
  assert.deepEqual(pickWorks('{"items":"oops"}', 5), []);
});

test("pickWorks keeps only works that have comments", () => {
  const raw = JSON.stringify({
    items: [
      { id: "1", title: "有评论", comments: 3 },
      { id: "2", title: "没评论", comments: 0 },
      { id: "3", title: "缺评论数" },
      { id: "4", title: "评论数不是数字", comments: "5" },
      { id: "", title: "没 id", comments: 2 },
      null,
      { id: "5", title: "也有一条", comments: 1 },
    ],
  });
  assert.deepEqual(pickWorks(raw, 10), [
    { id: "1", title: "有评论" },
    { id: "5", title: "也有一条" },
  ]);
});

test("pickWorks caps the count and truncates titles", () => {
  const items = Array.from({ length: 8 }, (_, i) => ({ id: String(i), title: "标".repeat(200), comments: 1 }));
  const out = pickWorks(JSON.stringify({ items }), 3);
  assert.equal(out.length, 3);
  assert.equal(out[0].id, "0");
  assert.equal(out[2].id, "2");
  assert.equal(out[0].title.length, 80);
});

test("pickWorks falls back to empty title when title is missing", () => {
  assert.deepEqual(pickWorks(JSON.stringify({ items: [{ id: "9", comments: 2 }] }), 5), [{ id: "9", title: "" }]);
});

test("zhihu config covers all four content tabs and picks the tab per comment", () => {
  const cfg = COMMENT_PAGES.zhihu;
  assert.ok(cfg);
  assert.equal(cfg.listUrls?.length, 4);
  assert.ok(cfg.pageUrl);
  const pageUrl = cfg.pageUrl as (i: { itemId: string; itemTitle: string; content: string }) => string;
  assert.equal(pageUrl({ itemId: "zvideo", itemTitle: "", content: "" }), "https://www.zhihu.com/creator/manage/comment/zvideo");
  assert.equal(pageUrl({ itemId: "", itemTitle: "", content: "" }), "https://www.zhihu.com/creator/manage/comment/answer");
  assert.equal(pageUrl({ itemId: "evil/../x", itemTitle: "", content: "" }), "https://www.zhihu.com/creator/manage/comment/answer");
  assert.ok(cfg.prepare);
  const prep = cfg.prepare as (i: { itemTitle: string; content: string }) => string;
  assert.ok(prep({ itemTitle: "奔驰GT，你见过吗！", content: "" }).includes("奔驰GT，你见过吗！"));
});

test("generic scripts strip zero-width characters so buttons like zhihu's reply match", async () => {
  const { EXTRACT_SCRIPT, fillScript } = await import("./platforms.ts");
  assert.ok(EXTRACT_SCRIPT.includes("\\u200b-\\u200d\\ufeff"));
  assert.ok(fillScript(0, "x", false).includes("\\u200b-\\u200d\\ufeff"));
});

test("weixin config reads comments inside the wujie shadow root and replies with the comment button", () => {
  const cfg = COMMENT_PAGES.weixin;
  assert.ok(cfg);
  assert.equal(cfg.listUrl, "https://channels.weixin.qq.com/platform/interaction/comment");
  const extract = cfg.extract || "";
  assert.ok(extract.includes("wujie-app"));
  assert.ok(extract.includes("shadowRoot"));
  assert.ok(extract.includes("comment-feed-wrap"));
  assert.ok(extract.includes("comment-item"));
  assert.ok(extract.includes("__MAX_WORKS__"));
  assert.ok((cfg.locate || "").includes("shadowRoot"));
  assert.ok(cfg.prepare);
  const prep = cfg.prepare as (i: { itemId?: string; itemTitle?: string; content?: string }) => string;
  assert.ok(prep({ itemId: "vid|标题", itemTitle: "标题" }).includes("视频"));
  assert.ok(prep({ itemId: "img|标题", itemTitle: "标题" }).includes("图文"));
  assert.ok(prep({ itemId: "vid|标题", itemTitle: "标题" }).includes("feedsAt"), "作品列表没出来时要等一会儿再点");
  assert.ok(cfg.fill);
  const filled = cfg.fill as (index: number, body: string, send: boolean) => string;
  const script = filled(1, "你好", true);
  assert.ok(script.includes("shadowRoot"));
  assert.ok(script.includes("weui-icon-outlined-comment"));
  assert.ok(script.includes("create-input") || script.includes("textarea"));
  assert.ok(script.includes('"你好"'));
  assert.ok(filled(0, "草稿", false).includes("const SEND = false") || !filled(0, "草稿", false).match(/const SEND = true/));
});

test("weixin fill trusts a posted reply over a leftover platform tip", () => {
  const fill = COMMENT_PAGES.weixin?.fill?.(0, "感谢支持", true) || "";
  const posted = fill.indexOf("comment-content");
  const dialog = fill.indexOf("phone-check-dialog");
  assert.ok(posted > 0, "要读评论内容");
  assert.ok(dialog > posted, "先认新回复，再认弹窗");
  assert.ok(fill.includes("length > 4"), "空弹窗不算被拒");
});

test("scannable platform list includes weixin", async () => {
  const { SCANNABLE } = await import("./platforms.ts");
  assert.ok(SCANNABLE.includes("weixin"));
});

test("douyin config scrapes works then detail pages", () => {
  const cfg = COMMENT_PAGES.douyin;
  assert.ok(cfg);
  const works = cfg.works || "";
  assert.ok(works.length > 0);
  assert.equal(typeof cfg.itemUrl, "function");
  assert.ok((cfg.itemUrl as (id: string) => string)("7140533666517699870").includes("work-detail/7140533666517699870"));
  assert.ok((cfg.extract || "").length > 0);
});
