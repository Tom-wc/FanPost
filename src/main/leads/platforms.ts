import type { Platform } from "../../shared/types";

export interface CommentPageConfig {
  label: string;
  /** 评论分散在多个页签/路径的平台（如知乎的回答/视频/文章/想法），抓取时逐个打开合并 */
  listUrls?: string[];
  /** 按评论所属内容决定打开哪一页（知乎按页签分），优先于 itemUrl */
  pageUrl?: (item: { itemId: string; itemTitle: string; content: string }) => string;
  /** 打开页面后、定位评论前要执行的脚本（知乎要先点作品卡片把评论区刷出来） */
  prepare?: (item: { itemId: string; itemTitle: string; content: string }) => string;
  /** 回复时定位评论用的抓取脚本，不给就用 extract */
  locate?: string;
  /** 该平台的后台评论管理页 */
  listUrl: string;
  /** 没有独立评论页、必须先进某个作品详情的平台（如抖音） */
  itemUrl?: (itemId: string) => string;
  /** 配合 itemUrl：先在列表页跑这个脚本拿到有评论的作品清单（[{id,title,comments}]），再逐个进详情页 */
  works?: string;
  /** 回复字数上限（平台限制，超了会被截断或拒收） */
  replyMax?: number;
  /** 平台专用抓取脚本（页面不是常规评论列表时用，比如小红书走的是通知中心） */
  extract?: string;
  /** 平台专用的「定位并填入/发送」脚本（页面在 shadow root 里、回复按钮是图标等通用脚本够不着时用） */
  fill?: (index: number, body: string, send: boolean, replySel?: string) => string;
  /** 「回复」按钮选择器，给了就按它定位，比按文本猜更稳 */
  replySel?: string;
  /** 页面内容渲染慢的，多等一会儿再抓 */
  waitMs?: number;
}

/**
 * 小红书没有「评论管理」页，评论落在前台通知中心（/notification → 评论和@）。
 * 结构：.notification-page > .tabs-content-container > .container > .main > .info
 *       .info 里有 .user-info a（作者）、.interaction-content（正文）、.actions .action-reply（回复）
 */
const XHS_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll(".main")].filter((el) => el.offsetParent && el.querySelector(".action-reply"));
  const items = [];
  for (const row of rows) {
    const author = clean((row.querySelector(".user-info a") || {}).innerText || "");
    const content = clean((row.querySelector(".interaction-content") || {}).innerText || "");
    const time = clean((row.querySelector(".interaction-time") || {}).innerText || "");
    if (!content || /该评论已删除|评论已删除/.test(content)) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

const DOUYIN_WORK_PAGES = 4;
const DOUYIN_WORK_LIST =
  "https://creator.douyin.com/janus/douyin/creator/pc/work_list?status=0&count=12&scene=star_atlas&device_platform=android&aid=1128&max_cursor=";

/** 抖音作品管理页：翻几页作品列表，返回每条作品的评论数，供 Node 侧挑出有评论的作品 */
const DOUYIN_WORKS = `(async () => {
  const items = [];
  let cursor = 0;
  for (let page = 0; page < ${DOUYIN_WORK_PAGES}; page++) {
    const r = await fetch(${JSON.stringify(DOUYIN_WORK_LIST)} + cursor, { credentials: "include" });
    const j = await r.json();
    for (const a of (j.aweme_list || [])) {
      const comments = a.statistics && typeof a.statistics.comment_count === "number" ? a.statistics.comment_count : 0;
      items.push({ id: String(a.aweme_id || ""), title: String(a.desc || "").replace(/\\s+/g, " ").trim().slice(0, 80), comments });
    }
    if (!j.has_more || !j.max_cursor) break;
    cursor = j.max_cursor;
  }
  return JSON.stringify({ ok: true, items });
})()`;

/**
 * 抖音作品详情页的评论管理（work-detail/<id>?tabKey=commentManagement）。
 * 结构：.comment-item-* > .comment-main-* > .username-* / .time-* / .text-* / .comment-operation-wrap-*（里面有「回复」按钮）
 */
const DOUYIN_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll("[class*=comment-item-]")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const main = row.querySelector("[class*=comment-main-]") || row;
    const author = clean((main.querySelector("[class*=username-]") || {}).innerText || "");
    const time = clean((main.querySelector("[class*=time-]") || {}).innerText || "");
    const textEl = main.querySelector("[class*=text-]");
    const content = clean(textEl ? textEl.innerText : "").slice(0, 500);
    if (!content) continue;
    items.push({ author: author.replace(/^@/, "").slice(0, 40), content, itemTitle: "", time });
    if (items.length >= 60) break;
  }
  const replyButtons = rows.filter((row) => [...row.querySelectorAll("button, span, div")].some((b) => clean(b.textContent) === "回复")).length;
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons, items });
})()`;

export interface WorkRef {
  id: string;
  title: string;
}

/** 从抖音作品列表脚本的输出里挑出有评论的作品，最多 max 条（列表页是最新在前） */
export function pickWorks(raw: string | undefined, max: number): WorkRef[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw || "");
  } catch {
    return [];
  }
  const list = parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown }).items) ? ((parsed as { items: unknown[] }).items) : [];
  const out: WorkRef[] = [];
  for (const it of list) {
    if (!it || typeof it !== "object") continue;
    const w = it as { id?: unknown; title?: unknown; comments?: unknown };
    if (typeof w.id !== "string" || !w.id) continue;
    if (!(typeof w.comments === "number" && w.comments > 0)) continue;
    out.push({ id: w.id, title: typeof w.title === "string" ? w.title.slice(0, 80) : "" });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * 已实测能打开的后台评论页（2026-11-11 用开发版 18 个登录账号逐个验证；视频号 2026-12-24 补上）。
 * 公众号走另一套接口，见 README/教程说明。
 */
export const PROBE_SCRIPT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const vis = (el) => !!el.offsetParent;
  const btns = [...document.querySelectorAll("button, [role=button], a, span, div")]
    .filter((el) => vis(el) && el.children.length === 0 && clean(el.textContent).length > 0 && clean(el.textContent).length <= 10)
    .map((el) => clean(el.textContent));
  const counts = {};
  for (const t of btns) counts[t] = (counts[t] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([t, n]) => t + " ×" + n);
  const replyLike = [...document.querySelectorAll("*")].filter((el) => vis(el) && /^(回复|reply)$/i.test(clean(el.textContent))).length;
  const anchors = [...document.querySelectorAll("a[href]")]
    .filter((a) => vis(a) && a.getAttribute("href") && !a.getAttribute("href").startsWith("javascript"))
    .slice(0, 15)
    .map((a) => clean(a.textContent).slice(0, 24) + " -> " + a.getAttribute("href").slice(0, 60));
  const rows = [...document.querySelectorAll("li, article, [class*=comment], [class*=list-item], [class*=item]")].filter(vis).length;
  return JSON.stringify({
    url: location.href,
    title: document.title,
    replyLike,
    rows,
    top,
    anchors,
    text: clean(document.body ? document.body.innerText : "").slice(0, 700),
  });
})()`;

/**
 * 通用抓取函数：找「回复」按钮，取它所在评论块里的作者、正文和时间，不依赖各平台 class 名。
 * 单独抽出来是为了让知乎那种「先点作品卡片、评论区才刷出来」的脚本也能复用同一套逻辑。
 */
const EXTRACT_FN = `() => {
  const REPLY = /^(回复|reply|回复ta|回复ta$|回复\\s*ta)$/i;
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const norm = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, "").toLowerCase();
  // 平台上的时间文本：5天前 / 3小时前 / 昨天 10:20 / 2024-10-02 / 11-10 10:34 / 10:34
  const RE_TIME = /^(刚刚|刚才|just now|now|\\d{1,4}\\s*(秒|秒钟|分钟|分|小时|钟头|天|日|周|星期|个?月|年)\\s*(前|以前)|\\d{1,4}\\s*(s|m|h|d|w)\\s+ago|(今天|今日|昨天|昨日|前天)\\s*\\d{0,2}:?\\d{0,2}|\\d{1,2}:\\d{2}(:\\d{2})?|\\d{4}\\s*[-/.年]\\s*\\d{1,2}\\s*[-/.月]\\s*\\d{1,2}\\s*日?(\\s+\\d{1,2}:\\d{2}(:\\d{2})?)?|\\d{1,2}\\s*[-/.月]\\s*\\d{1,2}\\s*日?(\\s+\\d{1,2}:\\d{2})?)$/i;
  const looksTime = (s) => {
    const v = clean(s).replace(/\\s*来自\\s*.*$/, "");
    return v && v.length <= 24 && RE_TIME.test(v) ? v : "";
  };
  // 评论块里的时间：先认 time 标签 / datetime / data-* / class 带 time 的节点，再退回逐行文本
  const pickTime = (box) => {
    const nodes = [...box.querySelectorAll("time, [datetime], [data-time], [data-timestamp], [data-created-at], [class*=time], [class*=Time], [class*=date], [class*=Date], [title]")];
    for (const el of nodes) {
      for (const attr of ["datetime", "data-time", "data-timestamp", "data-created-at", "title"]) {
        const hit = looksTime(el.getAttribute(attr));
        if (hit) return hit;
      }
      const hit = looksTime(el.textContent);
      if (hit) return hit;
    }
    const lines = (box.innerText || "").split("\\n").map(clean).filter(Boolean);
    for (const l of lines) {
      const hit = looksTime(l);
      if (hit) return hit;
    }
    return "";
  };
  const all = [...document.querySelectorAll("button, a, span, div, p")];
  const hits = all.filter((el) => {
    if (!el.offsetParent) return false;
    const t = norm(el.textContent);
    return t.length > 0 && t.length <= 8 && REPLY.test(t);
  });
  const anchors = hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
  const seen = new Set();
  const items = [];
  for (const btn of anchors) {
    let box = btn;
    for (let i = 0; i < 8 && box.parentElement; i++) {
      box = box.parentElement;
      if (clean(box.innerText).length >= 12) break;
    }
    if (!box || seen.has(box)) continue;
    seen.add(box);
    const lines = (box.innerText || "").split("\\n").map(clean).filter(Boolean);
    const body = lines.filter((l) => {
      const n = norm(l);
      if (!n || REPLY.test(n)) return false;
      if (looksTime(l)) return false;
      if (/^(赞|点赞|回复|删除|置顶|展开|收起|举报|分享|收藏|转发)$/.test(n)) return false;
      if (/^\\d+([万亿])?$/.test(n)) return false;
      return true;
    });
    if (!body.length) continue;
    const author = body.find((l) => l.length <= 20 && !/[，。！？；：,.!?;:]/.test(l)) || "";
    const rest = body.filter((l) => l !== author);
    const content = (rest.sort((a, b) => b.length - a.length)[0] || "").slice(0, 500);
    if (!content) continue;
    const links = [...box.querySelectorAll("a")]
      .map((a) => clean(a.innerText))
      .filter((t) => t.length >= 4 && t.length <= 60 && t !== author && t !== content)
      .filter((t) => !/^\\d{2,4}[-/年]\\d{1,2}([-/月]\\d{1,2})?/.test(t))
      .filter((t) => !/^(网页链接|查看详情|展开|全文|回复)$/.test(t));
    items.push({ author: author.slice(0, 40), content, itemTitle: (links[0] || "").slice(0, 80), time: pickTime(box) });
    if (items.length >= 60) break;
  }
  return { items, replyButtons: anchors.length };
}`;

export const EXTRACT_SCRIPT = `(() => {
  const run = ${EXTRACT_FN};
  const r = run();
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: r.replyButtons, items: r.items });
})()`;

const ZHIHU_TABS = ["answer", "zvideo", "article", "pin"];

const ZHIHU_TAB_URLS = ZHIHU_TABS.map((t) => "https://www.zhihu.com/creator/manage/comment/" + t);

/**
 * 知乎评论管理按内容类型分四个页签（回答/视频/文章/想法），列表里只显示「N 评论」，
 * 点开有评论的作品卡片才会在下方刷出评论和「回复」按钮，所以要逐个卡片点开再抓。
 * 说明：知乎的「回复」按钮文字带零宽空格，通用脚本已统一去掉零宽字符。
 */
const ZHIHU_READ_FN = `() => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const norm = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, "").toLowerCase();
  const isTime = (t) => t && t.length <= 24 && /^(\\d{4}[-/年]\\d{1,2}[-/月]\\d{1,2}日?|\\d{1,2}[-/月]\\d{1,2}日?|\\d+\\s*(秒|分钟|小时|天|周|个月|年)前|昨天|今天|刚刚)(\\s*\\d{1,2}:\\d{2}(:\\d{2})?)?$/.test(t);
  const findTime = (box) => {
    for (const el of box.querySelectorAll("div, span")) {
      if (el.children.length) continue;
      const t = clean(el.textContent);
      if (isTime(t)) return t;
    }
    return "";
  };
  const hits = [...document.querySelectorAll("button, a, span, div, p")].filter((el) => el.offsetParent && /^(回复|reply)$/i.test(norm(el.textContent)) && norm(el.textContent).length <= 8);
  const anchors = hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
  const items = [];
  for (const btn of anchors) {
    let box = btn;
    let rich = null;
    let richBox = null;
    for (let i = 0; i < 10 && box.parentElement; i++) {
      box = box.parentElement;
      if (!rich) {
        const r = box.querySelector(".CommentRichText, [id=content]");
        if (r) { rich = r; richBox = box; }
      }
      if (rich && findTime(box)) break;
    }
    if (!rich) continue;
    const content = clean(rich.innerText).slice(0, 500);
    if (!content) continue;
    let author = "";
    for (const a of box.querySelectorAll("a")) {
      const t = clean(a.innerText);
      if (t && t.length <= 40 && !/^\\d/.test(t)) { author = t; break; }
    }
    items.push({ author: author.slice(0, 40), content, itemTitle: "", time: findTime(box) });
    if (items.length >= 60) break;
  }
  return { items, replyButtons: anchors.length };
}`;

const ZHIHU_LOCATE = `(() => {
  const run = ${ZHIHU_READ_FN};
  const r = run();
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: r.replyButtons, items: r.items });
})()`;

/**
 * 知乎评论管理按内容类型分四个页签（回答/视频/文章/想法），列表里只显示「N 评论」，
 * 点开有评论的作品卡片才会在下方刷出评论和「回复」按钮，所以要逐个卡片点开再抓。
 * 说明：知乎的「回复」按钮文字带零宽空格，统一去掉零宽字符再匹配。
 */
const ZHIHU_EXTRACT = `(async () => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = ${ZHIHU_READ_FN};
  const tab = location.pathname.split("/").filter(Boolean).pop() || "answer";
  const cards = [...document.querySelectorAll("[class*=CommentManage-CreationCard]")].filter((c) => c.offsetParent);
  const items = [];
  let replyButtons = 0;
  for (const card of cards) {
    const lines = (card.innerText || "").split("\\n").map(clean).filter(Boolean);
    const stat = lines.find((t) => /^\\d+\\s*评论$/.test(t));
    if (!stat || !(parseInt(stat, 10) > 0)) continue;
    const title = lines.find((t) => !/^\\d+\\s*评论$/.test(t) && !/^\\d{4}-\\d{2}-\\d{2}$/.test(t) && !/^\\d{1,2}:\\d{2}$/.test(t) && t.length > 1) || "";
    card.click();
    await sleep(4000);
    const r = run();
    replyButtons += r.replyButtons;
    for (const it of r.items) items.push({ ...it, itemId: tab, itemTitle: it.itemTitle || title.slice(0, 80) });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons, items });
})()`;

const KUAISHOU_READ_FN = `() => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll(".comment-item")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const content = clean((row.querySelector(".comment-content__detail") || {}).innerText || "");
    if (!content) continue;
    const author = clean((row.querySelector(".comment-content__username") || {}).innerText || "");
    const time = clean((row.querySelector(".comment-content__date") || {}).innerText || "");
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return { items, replyButtons: rows.length };
}`;

const KUAISHOU_LOCATE = `(() => {
  const run = ${KUAISHOU_READ_FN};
  const r = run();
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: r.replyButtons, items: r.items });
})()`;

const KUAISHOU_OPEN_LIST = `async () => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const sel = [...document.querySelectorAll("div, span, button, input, a")].filter((e) => e.offsetParent && clean(e.textContent).includes("选择视频"));
  if (!sel.length) return false;
  sel[sel.length - 1].click();
  await new Promise((r) => setTimeout(r, 2000));
  return true;
}`;

/** 快手评论按作品分开存：默认只显示最新一条作品的评论，其它作品的评论要先在「选择视频」列表里点过去 */
const KUAISHOU_EXTRACT = `(async () => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = ${KUAISHOU_READ_FN};
  const openList = ${KUAISHOU_OPEN_LIST};
  const countOf = (row) => {
    for (const d of row.querySelectorAll(".video-info__content__detail > div")) {
      const img = d.querySelector("img");
      if (img && /comment/i.test(img.getAttribute("src") || "")) return parseInt(clean(d.textContent).replace(/[^0-9]/g, ""), 10) || 0;
    }
    return 0;
  };
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (ms) => {
    const d = new Date(ms);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  };
  const keyOf = (a, c) => JSON.stringify([clean(a), clean(c)]);
  let latest = new Map();
  const record = (url, text) => {
    if (!/comment\\/commentList/.test(String(url))) return;
    try {
      const j = JSON.parse(text);
      const list = j && j.data && j.data.list;
      if (!Array.isArray(list)) return;
      const next = new Map();
      for (const c of list) {
        if (!c || !c.timestamp) continue;
        const k = keyOf(c.authorName, c.content);
        if (!next.has(k)) next.set(k, []);
        next.get(k).push(Number(c.timestamp));
      }
      latest = next;
    } catch (e) {}
  };
  const oOpen = XMLHttpRequest.prototype.open;
  const oSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__ksUrl = String(url);
    return oOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (body) {
    this.addEventListener("load", () => {
      let text = "";
      try {
        text = typeof this.responseText === "string" ? this.responseText : JSON.stringify(this.response);
      } catch (e) {
        return;
      }
      record(this.__ksUrl, text);
    });
    return oSend.call(this, body);
  };
  const titleOf = (row) => clean((row.querySelector(".video-info__content__title") || {}).innerText || "").split("\\n")[0].slice(0, 80);
  const visibleRows = () => [...document.querySelectorAll(".video-item")].filter((r) => r.offsetParent);
  await openList();
  const targets = visibleRows()
    .map((r, i) => ({ i, title: titleOf(r), count: countOf(r) }))
    .filter((t) => t.count > 0)
    .slice(0, __MAX_WORKS__);
  const items = [];
  let replyButtons = 0;
  for (const t of targets) {
    if (!visibleRows().length) await openList();
    const rows = visibleRows();
    const row = (rows[t.i] && titleOf(rows[t.i]) === t.title ? rows[t.i] : rows.find((r) => titleOf(r) === t.title)) || rows[t.i];
    if (!row) continue;
    const realTitle = titleOf(row);
    latest = new Map();
    row.click();
    await sleep(4000);
    const r = run();
    replyButtons += r.replyButtons;
    for (const it of r.items) {
      const q = latest.get(keyOf(it.author, it.content));
      const ts = q && q.length ? q.shift() : undefined;
      items.push({ ...it, time: ts ? fmt(ts) : it.time, itemTitle: it.itemTitle || realTitle });
    }
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons, items });
})()`;

/** 快手回复前先在「选择视频」里切到评论所属作品 */
function kuaishouPrepare(item: { itemTitle?: string }): string {
  const target = String(item.itemTitle || "").slice(0, 30);
  return `(async () => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const openList = ${KUAISHOU_OPEN_LIST};
  const target = ${JSON.stringify(target)};
  const countOf = (row) => {
    for (const d of row.querySelectorAll(".video-info__content__detail > div")) {
      const img = d.querySelector("img");
      if (img && /comment/i.test(img.getAttribute("src") || "")) return parseInt(clean(d.textContent).replace(/[^0-9]/g, ""), 10) || 0;
    }
    return 0;
  };
  await openList();
  const rows = [...document.querySelectorAll(".video-item")].filter((r) => r.offsetParent);
  const titleOf = (r) => clean((r.querySelector(".video-info__content__title") || {}).innerText || "");
  const row = (target && rows.find((r) => titleOf(r).includes(target))) || rows.find((r) => countOf(r) > 0);
  if (!row) return JSON.stringify({ ok: false, error: "no work" });
  row.click();
  await new Promise((r) => setTimeout(r, 4000));
  return JSON.stringify({ ok: true });
})()`;
}

function zhihuTab(item: { itemId?: string }): string {
  return item.itemId && ZHIHU_TABS.includes(item.itemId) ? item.itemId : "answer";
}

/** 知乎回复前先点开对应作品卡片，把评论区和回复按钮刷出来 */
function zhihuPrepare(item: { itemTitle?: string; content?: string }): string {
  const target = String(item.itemTitle || "").slice(0, 40);
  return `(async () => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const target = ${JSON.stringify(target)};
  const countOf = (c) => {
    const line = (c.innerText || "").split("\\n").map(clean).find((t) => /^\\d+\\s*评论$/.test(t)) || "";
    return parseInt(line, 10) || 0;
  };
  const cards = [...document.querySelectorAll("[class*=CommentManage-CreationCard]")].filter((c) => c.offsetParent && countOf(c) > 0);
  const card = (target && cards.find((c) => clean(c.innerText).includes(target))) || cards[0];
  if (!card) return JSON.stringify({ ok: false, error: "no card" });
  card.click();
  await sleep(4000);
  return JSON.stringify({ ok: true });
})()`;
}

const WEIXIN_COMMENT_URL = "https://channels.weixin.qq.com/platform/interaction/comment";

/**
 * 视频号助手评论管理页整个渲染在 wujie 微前端的 shadow root 里，普通 document 查询看不到。
 * 左侧 .comment-feed-wrap 列出作品和评论数，点开有评论的作品右侧才出评论；
 * 评论项 .comment-item > .comment-item-main（.comment-user-name / .comment-time / .comment-content），
 * 回复按钮是 .comment-actions 里的 .weui-icon-outlined-comment 图标，输入框 textarea.create-input，发送键写「评论」。
 */
const WEIXIN_ROOT = `const app = document.querySelector("wujie-app"); const root = app && app.shadowRoot ? app.shadowRoot : document;`;

const WEIXIN_TAB_FN = `(root, name) => {
  const leaf = [...root.querySelectorAll("div, span, a, button, li")].find((el) => el.children.length === 0 && el.offsetParent && (el.textContent || "").trim() === name);
  if (!leaf) return false;
  leaf.click();
  return true;
}`;

const WEIXIN_ROWS_FN = `(root) => {
  const list = root.querySelector(".feed-comment__wrp") || root;
  return [...list.querySelectorAll(".comment-item")].filter((el) => {
    if (!el.offsetParent) return false;
    if (el.parentElement && el.parentElement.closest(".comment-reply-list")) return false;
    const bandage = el.querySelector(".comment-author-bandage");
    if (bandage && !bandage.closest(".comment-reply-list")) return false;
    return true;
  });
}`;

const WEIXIN_READ_FN = `(root) => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const rows = (${WEIXIN_ROWS_FN})(root);
  const items = [];
  for (const row of rows) {
    const main = row.querySelector(".comment-item-main") || row;
    const author = clean((main.querySelector(".comment-user-name") || {}).innerText || "");
    const content = clean((main.querySelector(".comment-content") || {}).innerText || "");
    const time = clean((main.querySelector(".comment-time") || {}).innerText || "");
    if (!content) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return { items, replyButtons: rows.length };
}`;

const WEIXIN_FEED_FN = `(feed) => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const count = parseInt(clean((feed.querySelector(".feed-comment-total") || {}).textContent || "").replace(/[^0-9]/g, ""), 10) || 0;
  const title = clean((feed.querySelector(".feed-title") || {}).innerText || "");
  return { count, title };
}`;

const WEIXIN_EXTRACT = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  ${WEIXIN_ROOT}
  const clickTab = ${WEIXIN_TAB_FN};
  const read = ${WEIXIN_READ_FN};
  const feedInfo = ${WEIXIN_FEED_FN};
  const items = [];
  let replyButtons = 0;
  let works = 0;
  for (const [tabName, tab] of [["vid", "视频"], ["img", "图文"]]) {
    if (!clickTab(root, tab) && tabName !== "vid") continue;
    await sleep(2000);
    const feeds = [...root.querySelectorAll(".comment-feed-wrap")].filter((f) => f.offsetParent);
    for (const feed of feeds) {
      const info = feedInfo(feed);
      if (info.count <= 0) continue;
      if (works >= __MAX_WORKS__) break;
      works++;
      const title = info.title.slice(0, 80);
      feed.click();
      await sleep(4000);
      const r = read(root);
      replyButtons += r.replyButtons;
      for (const it of r.items) items.push({ ...it, itemTitle: title, itemId: tabName + "|" + title.slice(0, 40) });
      if (items.length >= 60) break;
    }
    if (items.length >= 60 || works >= __MAX_WORKS__) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons, items });
})()`;

const WEIXIN_LOCATE = `(() => {
  ${WEIXIN_ROOT}
  const r = (${WEIXIN_READ_FN})(root);
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: r.replyButtons, items: r.items });
})()`;

function weixinPrepare(item: { itemId?: string; itemTitle?: string }): string {
  const target = String(item.itemTitle || "").slice(0, 30);
  const tab = String(item.itemId || "").startsWith("img|") ? "图文" : "视频";
  return `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  ${WEIXIN_ROOT}
  const clickTab = ${WEIXIN_TAB_FN};
  const feedInfo = ${WEIXIN_FEED_FN};
  const target = ${JSON.stringify(target)};
  clickTab(root, ${JSON.stringify(tab)});
  await sleep(1500);
  const feedsAt = () => [...root.querySelectorAll(".comment-feed-wrap")].filter((f) => f.offsetParent);
  let feeds = feedsAt();
  for (let i = 0; i < 12 && !feeds.length; i += 1) {
    await sleep(500);
    feeds = feedsAt();
  }
  const feed = (target && feeds.find((f) => feedInfo(f).title.includes(target))) || feeds.find((f) => feedInfo(f).count > 0);
  if (!feed) return JSON.stringify({ ok: false, error: "作品列表还没出来" });
  feed.click();
  await sleep(4000);
  return JSON.stringify({ ok: true });
})()`;
}

const weixinFill = (index: number, body: string, send: boolean) => `(async () => {
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const TEXT = ${JSON.stringify(body)};
  const NEEDLE = clean(TEXT).slice(0, 30);
  const SEND = ${send};
  ${WEIXIN_ROOT}
  const rows = (${WEIXIN_ROWS_FN})(root);
  const row = rows[${index}];
  if (!row) return JSON.stringify({ ok: false, error: "没找到第 ${index + 1} 条评论，页面可能已刷新" });
  const btn = [...row.querySelectorAll(".comment-actions .action-item")].find((el) => el.querySelector(".weui-icon-outlined-comment"));
  if (!btn) return JSON.stringify({ ok: false, error: "这条评论下面没有回复按钮" });
  if (btn.classList.contains("disabled")) return JSON.stringify({ ok: false, error: "这条评论不能回复，作者可能关闭了评论" });
  btn.click();
  await sleep(1000);
  const pickBox = (scope) => [...scope.querySelectorAll("textarea")].find((el) => el.offsetParent);
  const box = pickBox(row) || pickBox(root);
  if (!box) return JSON.stringify({ ok: false, error: "点了回复但没找到输入框" });
  const wrap = box.closest(".comment-create-wrap") || box.parentElement;
  box.focus();
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
  setter.call(box, TEXT);
  box.dispatchEvent(new Event("input", { bubbles: true }));
  await sleep(500);
  const filled = (box.value || "").trim();
  if (!filled) return JSON.stringify({ ok: false, error: "输入框没吃进内容，平台可能限制了脚本填入" });
  const cands = [...wrap.querySelectorAll("button, div, span, a")].filter((el) => {
    if (!el.offsetParent) return false;
    if (clean(el.textContent) !== "评论") return false;
    if (el.contains(box)) return false;
    return true;
  });
  const flat = cands.filter((el) => !cands.some((o) => o !== el && el.contains(o)));
  const isDisabled = (el) => el.disabled === true || el.getAttribute("aria-disabled") === "true" || /(^|[-_ ])disabled([-_ ]|$)/i.test(String(el.className || ""));
  const sendBtn = flat.find((el) => !isDisabled(el)) || null;
  const label = flat.length ? clean(flat[flat.length - 1].textContent) : "";
  if (!SEND) return JSON.stringify({ ok: true, sent: false, sendButton: label, chars: filled.length });
  if (!sendBtn) return JSON.stringify({ ok: true, sent: false, sendButton: "", error: flat.length ? "「评论」按钮还是灰的，内容可能没填进去" : "内容已填好，但没认出「评论」按钮，请手动点一下" });
  const list = root.querySelector(".feed-comment__wrp") || root;
  const posted = () => NEEDLE && [...list.querySelectorAll(".comment-content")].some((el) => clean(el.textContent || "").includes(NEEDLE));
  sendBtn.click();
  let dialogText = "";
  for (let i = 0; i < 24; i++) {
    await sleep(500);
    if (posted()) return JSON.stringify({ ok: true, sent: true, verify: "dom", sendButton: label });
    const stillOpen = [...root.querySelectorAll(".comment-create-wrap")].some((el) => el.offsetParent);
    if (!stillOpen && i >= 3) return JSON.stringify({ ok: true, sent: true, verify: "dom", sendButton: label });
    const dialog = [...root.querySelectorAll(".phone-check-dialog, .weui-dialog")].find((el) => el.offsetParent && clean(el.textContent || "").length > 4);
    if (dialog && !dialogText) dialogText = clean(dialog.textContent || "").slice(0, 80);
  }
  return JSON.stringify(dialogText
    ? { ok: true, sent: false, verify: "dom", sendButton: label, message: dialogText }
    : { ok: true, sent: false, verify: "dom", sendButton: label });
})()`;

/**
 * 把一条回复填进第 index 个评论的输入框。
 * send=true 时点「发送」，并用「输入框是否被清空」反推是否真的提交成功，不盲猜。
 */
export const fillScript = (index: number, body: string, send: boolean, replySel?: string) => `(async () => {
  const REPLY = /^(回复|reply)$/i;
  const TEXT = ${JSON.stringify(body)};
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const norm = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, "").toLowerCase();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const INPUT_WAIT_MS = 8000;
  const askTrustedInput = async () => {
    window.__fpInputReq = { kind: "text", text: TEXT };
    const t0 = Date.now();
    while (Date.now() - t0 < INPUT_WAIT_MS) {
      if (window.__fpInputReq && window.__fpInputReq.done) {
        const ok = window.__fpInputReq.ok !== false;
        window.__fpInputReq = null;
        return ok;
      }
      await sleep(50);
    }
    window.__fpInputReq = null;
    return false;
  };
  const SEL = ${JSON.stringify(replySel || "")};
  let anchors;
  if (SEL) {
    anchors = [...document.querySelectorAll(SEL)].filter((el) => el.offsetParent);
  } else {
    const all = [...document.querySelectorAll("button, a, span, div, p")];
    const hits = all.filter((el) => {
      if (!el.offsetParent) return false;
      const t = norm(el.textContent);
      return t.length > 0 && t.length <= 8 && REPLY.test(t);
    });
    anchors = hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
  }
  const btn = anchors[${index}];
  if (!btn) return JSON.stringify({ ok: false, error: "没找到第 ${index + 1} 个回复按钮，页面可能已刷新" });
  btn.click();
  await sleep(SEL ? 1200 : 700);
  const boxes = [...document.querySelectorAll("textarea, [contenteditable=true]")].filter((el) => el.offsetParent);
  const isReplyBox = (el) => /^\\s*(回复|reply)/i.test(String(el.getAttribute("data-placeholder") || el.getAttribute("placeholder") || ""));
  const box = boxes.find(isReplyBox) || boxes[boxes.length - 1];
  if (!box) return JSON.stringify({ ok: false, error: "点了回复但没找到输入框" });
  box.focus();
  if (box.tagName === "TEXTAREA") {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    setter.call(box, TEXT);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(box);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}
    const typed = await askTrustedInput();
    if (!typed || !(box.innerText || "").trim()) {
      let inserted = false;
      try { inserted = document.execCommand("insertText", false, TEXT); } catch (e) {}
      if (!inserted || !(box.innerText || "").trim()) {
        box.innerText = TEXT;
        box.dispatchEvent(new InputEvent("input", { bubbles: true, data: TEXT }));
      }
    }
  }
  await sleep(400);
  const filled = (box.value || box.innerText || "").trim();
  if (!filled) return JSON.stringify({ ok: false, error: "输入框没吃进内容，平台可能限制了脚本填入" });

  // 发送按钮必须和输入框在同一个容器里找：全页扫描会命中列表里每条评论的「回复」小按钮
  const pickSend = (re) => {
    let scope = box;
    for (let i = 0; i < 10 && scope.parentElement; i++) {
      scope = scope.parentElement;
      const cands = [...scope.querySelectorAll("button, span, div, a")].filter((el) => {
        if (!el.offsetParent) return false;
        const n = norm(el.textContent);
        if (!n || !re.test(n)) return false;
        if (el.contains(box)) return false;
        if (el.querySelector("textarea, [contenteditable=true]")) return false;
        if (el.disabled === true || el.getAttribute("aria-disabled") === "true") return false;
        // 「回复」小按钮和它里面的文字不能当成发送键
        if (/action-reply|action-text|reply-btn/i.test(String(el.className || ""))) return false;
        return true;
      });
      const flat = cands.filter((el) => !cands.some((o) => o !== el && el.contains(o)));
      if (flat.length) return flat[flat.length - 1];
    }
    return null;
  };
  // 先认「发送/发布/提交」，都没有才退回「回复」（有些平台发送键就叫回复）
  const sendBtn = pickSend(/^(发送|发布|提交|评论|发表|确认)$/) || pickSend(/^回复$/);
  const label = sendBtn ? clean(sendBtn.textContent) : "";
  if (!${send}) return JSON.stringify({ ok: true, sent: false, sendButton: label, chars: filled.length });
  if (!sendBtn) return JSON.stringify({ ok: true, sent: false, sendButton: "", error: "内容已填好，但没认出「发送」按钮，请手动点一下" });

  // 发送结果以平台接口返回为准：输入框被清空并不代表发出去了（可能被内容风控挡掉）
  if (!window.__fpReplyLog) {
    window.__fpReplyLog = [];
    const keep = (m, u, s, b) => {
      if (!/post/i.test(String(m || ""))) return;
      if (!/comment|reply|publish|create/i.test(String(u || ""))) return;
      window.__fpReplyLog.push({ u: String(u).slice(0, 140), s, b: String(b || "").slice(0, 300) });
    };
    const of = window.fetch;
    window.fetch = async function (...a) {
      const init = a[1] || {};
      const r = await of.apply(this, a);
      try { keep(init.method || "GET", r.url, r.status, await r.clone().text()); } catch (e) {}
      return r;
    };
    const oo = window.XMLHttpRequest.prototype.open;
    const os = window.XMLHttpRequest.prototype.send;
    window.XMLHttpRequest.prototype.open = function (m, u, ...rest) { this.__fpM = m; this.__fpU = u; return oo.call(this, m, u, ...rest); };
    window.XMLHttpRequest.prototype.send = function (...a) {
      this.addEventListener("load", () => keep(this.__fpM, this.__fpU || this.responseURL, this.status, this.responseText));
      return os.apply(this, a);
    };
  }
  const mark = (window.__fpReplyLog || []).length;
  sendBtn.click();
  let hit = null;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    const list = (window.__fpReplyLog || []).slice(mark);
    if (list.length) { hit = list[list.length - 1]; break; }
  }
  if (hit) {
    const okApi = hit.s >= 200 && hit.s < 300 && !/"ok"\\s*:\\s*0/.test(hit.b);
    let msg = "";
    try { msg = JSON.parse(hit.b).message || ""; } catch (e) {}
    return JSON.stringify({ ok: true, sent: okApi, verify: "api", status: hit.s, message: msg, sendButton: label });
  }
  const left = [...document.querySelectorAll("textarea, [contenteditable=true]")]
    .filter((el) => el.offsetParent)
    .some((el) => (el.value || el.innerText || "").trim() === filled);
  return JSON.stringify({ ok: true, sent: !left, verify: "dom", sendButton: label });
})()`;

export const COMMENT_PAGES: Partial<Record<Platform, CommentPageConfig>> = {
  toutiao: { label: "头条号", listUrl: "https://mp.toutiao.com/profile_v4/manage/comment/all" },
  qqmedia: { label: "企鹅号", listUrl: "https://om.qq.com/main/interactive/comment" },
  kuaishou: {
    label: "快手",
    listUrl: "https://cp.kuaishou.com/article/comment",
    extract: KUAISHOU_EXTRACT,
    locate: KUAISHOU_LOCATE,
    prepare: kuaishouPrepare,
    waitMs: 6000,
  },
  baijiahao: { label: "百家号", listUrl: "https://baijiahao.baidu.com/builder/rc/commentmanage/comment/all" },
  zhihu: {
    label: "知乎",
    listUrl: ZHIHU_TAB_URLS[0],
    listUrls: ZHIHU_TAB_URLS,
    extract: ZHIHU_EXTRACT,
    locate: ZHIHU_LOCATE,
    pageUrl: (item) => "https://www.zhihu.com/creator/manage/comment/" + zhihuTab(item),
    prepare: zhihuPrepare,
    waitMs: 6000,
  },
  weibo: { label: "微博", listUrl: "https://weibo.com/comment/inbox" },
  bilibili: {
    label: "哔哩哔哩",
    listUrl: "https://member.bilibili.com/platform/comment/article",
    listUrls: [
      "https://member.bilibili.com/platform/comment/article",
      "https://member.bilibili.com/platform/comment/text?type=12&is_hidden=0",
      "https://member.bilibili.com/platform/comment/song?type=14&is_hidden=0",
    ],
  },
  xiaohongshu: {
    label: "小红书",
    listUrl: "https://www.xiaohongshu.com/notification",
    replyMax: 300,
    replySel: ".main .action-reply",
    extract: XHS_EXTRACT,
    waitMs: 8000,
  },
  douyin: {
    label: "抖音",
    listUrl: "https://creator.douyin.com/creator-micro/content/manage",
    itemUrl: (itemId) => "https://creator.douyin.com/creator-micro/work-management/work-detail/" + itemId + "?tabKey=commentManagement",
    works: DOUYIN_WORKS,
    extract: DOUYIN_EXTRACT,
    replyMax: 100,
    waitMs: 6000,
  },
  weixin: {
    label: "视频号",
    listUrl: WEIXIN_COMMENT_URL,
    extract: WEIXIN_EXTRACT,
    locate: WEIXIN_LOCATE,
    prepare: weixinPrepare,
    fill: weixinFill,
    waitMs: 6000,
  },
};

export const SCANNABLE: Platform[] = Object.keys(COMMENT_PAGES) as Platform[];

/** 平台改版自检：把评论页的按钮、链接、疑似评论行都摊开，用来定位适配点（只在开发版可用）。 */
