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

interface FakeWork {
  title: string;
  comments: { author: string; content: string; time: string; ts: number }[];
}

function kuaishouPage(works: FakeWork[]) {
  let isListOpen = false;
  let generation = 0;
  let current = 0;
  let rows: FakeRow[] = [];
  class FakeXHR {
    status = 0;
    responseText = "";
    private listeners: Record<string, (() => void)[]> = {};
    addEventListener(type: string, fn: () => void) {
      this.listeners[type] = [...(this.listeners[type] || []), fn];
    }
    open(_method?: string, _url?: string) {}
    send(_body?: string) {
      setImmediate(() => {
        this.status = 200;
        this.responseText = JSON.stringify({
          result: 1,
          data: { list: works[current].comments.map((c) => ({ authorName: c.author, content: c.content, timestamp: c.ts })) },
        });
        for (const fn of this.listeners.load || []) fn();
      });
    }
  }
  const makeRow = (work: FakeWork, index: number, gen: number): FakeRow => ({
    index,
    gen,
    get offsetParent() {
      return isListOpen && gen === generation ? {} : null;
    },
    querySelector(sel: string) {
      return sel === ".video-info__content__title" ? { innerText: work.title } : null;
    },
    querySelectorAll() {
      return [
        { textContent: "100", querySelector: () => ({ getAttribute: () => "icon_play.svg" }) },
        { textContent: String(work.comments.length), querySelector: () => ({ getAttribute: () => "icon_comment.svg" }) },
      ];
    },
    click() {
      if (isListOpen && gen === generation) {
        isListOpen = false;
        current = index;
        const xhr = new FakeXHR();
        xhr.open("POST", "/rest/cp/creator/comment/commentList?__NS_sig3=abc");
        xhr.send("{}");
      }
    },
  });
  const openBtn = {
    offsetParent: {},
    textContent: "选择视频",
    click() {
      isListOpen = true;
      generation += 1;
      rows = works.map((w, i) => makeRow(w, i, generation));
    },
  };
  const commentRows = () =>
    works[current].comments.map((c) => ({
      offsetParent: {},
      querySelector(sel: string) {
        if (sel === ".comment-content__detail") return { innerText: c.content };
        if (sel === ".comment-content__username") return { innerText: c.author };
        if (sel === ".comment-content__date") return { innerText: c.time };
        return null;
      },
    }));
  const document = {
    title: "快手创作者服务平台",
    querySelectorAll(sel: string) {
      if (sel === ".video-item") return isListOpen ? rows : [];
      if (sel === "div, span, button, input, a") return [openBtn];
      if (sel === ".comment-item") return commentRows();
      return [];
    },
  };
  return {
    document,
    location: { href: "https://cp.kuaishou.com/article/comment" },
    setTimeout: (fn: () => void) => setImmediate(fn),
    XMLHttpRequest: FakeXHR,
    current: () => current,
  };
}

interface FakeRow {
  index: number;
  gen: number;
  offsetParent: object | null;
  querySelector(sel: string): { innerText: string } | null;
  querySelectorAll(sel: string): unknown[];
  click(): void;
}

async function runKuaishouScript(script: string, works: FakeWork[]) {
  const page = kuaishouPage(works);
  const fn = new Function("document", "location", "setTimeout", "XMLHttpRequest", `return ${script}`);
  const raw = await fn(page.document, page.location, page.setTimeout, page.XMLHttpRequest);
  return { out: JSON.parse(String(raw)), current: page.current() };
}

const fullTime = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const TS_A = new Date(2026, 11, 29, 11, 20, 30).getTime();
const TS_B = new Date(2026, 11, 28, 8, 5, 9).getTime();

const KUAISHOU_WORKS: FakeWork[] = [
  { title: "05-自动生成用款申请单 #效率提升 #发票打印", comments: [] },
  { title: "04-自动生成报销单 #效率提升 #高效工作 #发票打印", comments: [{ author: "黄昏破晓", content: "太方便了", time: "3小时前", ts: TS_A }] },
  { title: "02-版面切换 #发票打印 #办公技巧 #办公效率工具 #职场日常", comments: [{ author: "小准", content: "界面好看", time: "1天前", ts: TS_B }] },
];

test("kuaishou extract reads each work's own comments after the video list re-renders", async () => {
  const script = (COMMENT_PAGES.kuaishou?.extract || "").replace(/__MAX_WORKS__/g, "5");
  const { out, current } = await runKuaishouScript(script, KUAISHOU_WORKS);
  assert.deepEqual(
    out.items.map((i: { itemTitle: string; author: string; content: string; time: string }) => [i.itemTitle, i.author, i.content, i.time]),
    [
      ["04-自动生成报销单 #效率提升 #高效工作 #发票打印", "黄昏破晓", "太方便了", fullTime(TS_A)],
      ["02-版面切换 #发票打印 #办公技巧 #办公效率工具 #职场日常", "小准", "界面好看", fullTime(TS_B)],
    ],
  );
  assert.equal(out.replyButtons, 2);
  assert.equal(current, 2);
});

test("kuaishou extract keeps the page's relative time when the comment list response has no timestamp", async () => {
  const script = (COMMENT_PAGES.kuaishou?.extract || "").replace(/__MAX_WORKS__/g, "1");
  const works: FakeWork[] = [{ title: "04-自动生成报销单 #效率提升 #高效工作 #发票打印", comments: [{ author: "黄昏破晓", content: "太方便了", time: "3小时前", ts: 0 }] }];
  const { out } = await runKuaishouScript(script, works);
  assert.equal(out.items[0].time, "3小时前");
});

function draftEditorPage() {
  const state = { text: "", lit: false, clicked: 0, typed: [] as string[] };
  const replyBtn = { offsetParent: {}, textContent: "回复", contains: () => false, click: () => undefined };
  const sendBtn = {
    offsetParent: {},
    textContent: "发布",
    className: "CommentEditorV2-singleButton",
    get disabled() {
      return !state.lit;
    },
    getAttribute: () => null,
    contains: () => false,
    querySelector: () => null,
    click: () => {
      state.clicked += 1;
      state.text = "";
      state.lit = false;
    },
  };
  const wrap = { parentElement: null, querySelectorAll: (sel: string) => (sel === "button, span, div, a" ? [sendBtn] : []) };
  const box = {
    offsetParent: {},
    tagName: "DIV",
    parentElement: wrap,
    getAttribute: () => null,
    focus: () => undefined,
    get innerText() {
      return state.text;
    },
    set innerText(v: string) {
      state.text = v;
    },
    dispatchEvent: () => true,
  };
  const selection = { removeAllRanges: () => undefined, addRange: () => undefined };
  class FakeXHR {
    open() {}
    send() {}
  }
  let req: { kind?: string; text?: string; taken?: boolean; done?: boolean } | null = null;
  const win: Record<string, unknown> = {
    getSelection: () => selection,
    fetch: async () => ({}),
    XMLHttpRequest: FakeXHR,
  };
  Object.defineProperty(win, "__fpInputReq", {
    get: () => req,
    set: (v: typeof req) => {
      req = v;
      if (!v || v.kind !== "text" || v.taken) return;
      v.taken = true;
      setImmediate(() => {
        state.typed.push(String(v.text || ""));
        state.text = String(v.text || "");
        state.lit = true;
        v.done = true;
      });
    },
  });
  const document = {
    querySelectorAll: (sel: string) => {
      if (sel === "textarea, [contenteditable=true]") return [box];
      if (sel === "button, a, span, div, p") return [replyBtn];
      return [];
    },
    createRange: () => ({ selectNodeContents: () => undefined }),
    execCommand: (cmd: string, _ui?: boolean, value?: string) => {
      if (cmd === "insertText") {
        state.text = String(value || "");
        return true;
      }
      if (cmd === "delete") {
        state.text = "";
        return true;
      }
      return false;
    },
  };
  return { document, win, state };
}

async function runDraftFill(script: string) {
  const page = draftEditorPage();
  const fn = new Function("document", "window", "InputEvent", "XMLHttpRequest", "setTimeout", `return ${script}`);
  const raw = await fn(page.document, page.win, class {}, class {}, (cb: () => void) => setImmediate(cb));
  return { out: JSON.parse(String(raw)), state: page.state };
}

test("zhihu draft editor gets trusted input so the greyed publish button lights up", async () => {
  const { fillScript } = await import("./platforms.ts");
  const { out, state } = await runDraftFill(fillScript(0, "感谢关注", false));
  assert.deepEqual(state.typed, ["感谢关注"]);
  assert.equal(state.text, "感谢关注");
  assert.equal(out.ok, true);
  assert.equal(out.sent, false);
  assert.equal(out.sendButton, "发布");
  assert.equal(state.clicked, 0);
});

test("auto send clicks publish only after trusted input enabled it", async () => {
  const { fillScript } = await import("./platforms.ts");
  const { out, state } = await runDraftFill(fillScript(0, "感谢关注", true));
  assert.equal(state.clicked, 1);
  assert.equal(out.ok, true);
  assert.equal(out.sent, true);
  assert.equal(out.sendButton, "发布");
});

test("kuaishou prepare switches to the work the comment belongs to", async () => {
  const prep = COMMENT_PAGES.kuaishou?.prepare as (i: { itemTitle?: string }) => string;
  const { out, current } = await runKuaishouScript(prep({ itemTitle: KUAISHOU_WORKS[2].title }), KUAISHOU_WORKS);
  assert.equal(out.ok, true);
  assert.equal(current, 2);
});
