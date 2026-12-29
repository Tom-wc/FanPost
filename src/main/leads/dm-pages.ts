import type { Platform } from "../../shared/types";

export interface DmPageConfig {
  label: string;
  listUrl: string;
  extract: string;
  listSel: string;
  inputSel: string;
  sendSel?: string;
  sendKey?: "enter";
  shadowHost?: string;
  replyMax?: number;
  waitMs?: number;
}

const SYSTEM_DM_NAMES = [
  "服务通知",
  "系统通知",
  "活动通知",
  "话题邀请",
  "新浪新闻",
  "创作者小助手",
  "创作助手",
  "作者成长助手",
  "社区中心",
  "哔哩哔哩智能机",
  "微博小秘书",
  "抖音小助手",
  "抖音客服",
  "官方客服",
  "消息助手",
  "留言板",
  "超话社区",
  "粉丝红包",
  "薯队长",
];

const SYSTEM_DM_PREFIXES = [
  "微博",
  "新浪",
  "知乎",
  "哔哩哔哩",
  "bilibili",
  "抖音",
  "小红书",
  "快手",
  "今日头条",
  "头条",
  "百家号",
  "视频号",
  "微信",
  "西瓜视频",
  "懂车帝",
];

const SYSTEM_DM_SUFFIXES = ["通知", "小助手", "客服", "管理员", "小管家", "安全中心"];

const DEFAULT_USER_RE = /^(微博|新浪|知乎|哔哩哔哩|bilibili|抖音|小红书|快手|今日头条|头条|百家号|视频号|微信|西瓜视频|懂车帝)\s*用户\s*[\d_]*$/i;

export function isSystemDm(author: string): boolean {
  const name = (author || "").trim();
  if (!name) return true;
  if (DEFAULT_USER_RE.test(name)) return false;
  if (SYSTEM_DM_NAMES.some((n) => name === n || name.startsWith(n + " "))) return true;
  if (SYSTEM_DM_PREFIXES.some((p) => name.startsWith(p))) return true;
  return SYSTEM_DM_SUFFIXES.some((s) => name.endsWith(s));
}

const DOUYIN_DM_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll("[data-e2e='conversation-item']")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const author = clean((row.querySelector(".conversationConversationItemtitle") || {}).innerText || "");
    const hint = row.querySelector(".ConversationItemHinttextBox");
    const time = clean((row.querySelector(".ConversationItemTagNextToTitletimeStr") || {}).innerText || "");
    let content = clean(hint ? hint.innerText : "");
    const desc = row.querySelector(".ConversationItemDescleft");
    if (!content && desc) content = clean(desc.innerText);
    if (time && content.startsWith(time)) content = content.slice(time.length).trim();
    if (!author) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

const ZHIHU_DM_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll(".ChatUserListItem")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const nameEl = row.querySelector(".ChatUserListItem-Name .userName-nameArea") || row.querySelector(".ChatUserListItem-Name");
    const author = clean(nameEl ? nameEl.innerText : "");
    const content = clean((row.querySelector(".ChatUserListItem-Snippet") || {}).innerText || "");
    const t = row.querySelector("time");
    const time = t ? clean(t.getAttribute("datetime") || t.innerText || "") : "";
    if (!author) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

const BILIBILI_DM_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const all = [...document.querySelectorAll("[class*='SessionItem_t']")].filter((el) => el.offsetParent && el.querySelector("[class*='SessionItem__Name_']"));
  const rows = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  const items = [];
  for (const row of rows) {
    const author = clean((row.querySelector("[class*='SessionItem__Name_']") || {}).innerText || "");
    const prev = row.querySelector("[class*='SessionItem__Message_']") || row.querySelector("[class*='SessionItem__Info_']");
    const content = clean(prev ? prev.innerText : "");
    if (!author) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time: "" });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

const XHS_DM_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll(".xhs-im-conv-item")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const kind = String(row.getAttribute("data-conv-kind") || "");
    if (kind && kind !== "c2c") continue;
    const author = clean((row.querySelector(".xhs-im-conv-item__name") || {}).innerText || "");
    const time = clean((row.querySelector(".xhs-im-conv-item__time") || {}).innerText || "");
    const bottom = row.querySelector(".xhs-im-conv-item__bottom");
    let content = clean(bottom ? bottom.innerText : "");
    if (time && content.endsWith(time)) content = content.slice(0, content.length - time.length).trim();
    if (time && content.startsWith(time)) content = content.slice(time.length).trim();
    if (!author) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

const WEIBO_DM_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll("li.sessionlist")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const author = clean((row.querySelector(".username") || {}).innerText || "");
    const content = clean((row.querySelector(".lastmsg") || {}).innerText || "");
    const time = clean((row.querySelector(".time") || {}).innerText || "");
    if (!author) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

const TOUTIAO_DM_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll(".notify-im-user-item")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const author = clean((row.querySelector(".name") || {}).innerText || "");
    const content = clean((row.querySelector(".recent-msg") || {}).innerText || "");
    const time = clean((row.querySelector(".time") || {}).innerText || "");
    if (!author) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

const BAIJIAHAO_DM_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const rows = [...document.querySelectorAll(".list-item-wraper")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const author = clean((row.querySelector(".username") || {}).innerText || "");
    const content = clean((row.querySelector(".msg-content-main") || {}).innerText || "");
    const time = clean((row.querySelector(".msg-content-time") || {}).innerText || "");
    if (!author) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

const WEIXIN_DM_EXTRACT = `(() => {
  const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const host = document.querySelector("wujie-app");
  const root = (host && host.shadowRoot) || document;
  const rows = [...root.querySelectorAll(".session-wrap")].filter((el) => el.offsetParent);
  const items = [];
  for (const row of rows) {
    const author = clean((row.querySelector(".title .name") || row.querySelector(".name") || {}).innerText || "");
    const content = clean((row.querySelector(".feed-info") || {}).innerText || "");
    const time = clean((row.querySelector(".date") || {}).innerText || "");
    if (!author) continue;
    items.push({ author: author.slice(0, 40), content: content.slice(0, 500), itemTitle: "", time });
    if (items.length >= 60) break;
  }
  return JSON.stringify({ ok: true, url: location.href, title: document.title, replyButtons: rows.length, items });
})()`;

export function dmFillScript(cfg: DmPageConfig, index: number, author: string, body: string, send: boolean): string {
  const LIST = JSON.stringify(cfg.listSel);
  const INPUT = JSON.stringify(cfg.inputSel);
  const SEND = JSON.stringify(cfg.sendSel || "");
  const SHADOW = JSON.stringify(cfg.shadowHost || "");
  const TEXT = JSON.stringify(body);
  const AUTHOR = JSON.stringify(author || "");
  return `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || "").replace(/[\\u200b-\\u200d\\ufeff]/g, "").replace(/\\s+/g, " ").trim();
  const TEXT = ${TEXT};
  const AUTHOR = ${AUTHOR};
  const SHADOW = ${SHADOW};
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
  const hostEl = SHADOW ? document.querySelector(SHADOW) : null;
  const scope = (hostEl && hostEl.shadowRoot) || document;
  const all = [...scope.querySelectorAll(${LIST})].filter((el) => el.offsetParent);
  const rows = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  let row = AUTHOR ? rows.find((r) => clean(r.innerText).includes(AUTHOR)) || null : null;
  if (!row) row = rows[${index}] || null;
  if (!row) return JSON.stringify({ ok: false, error: "没找到这个私信会话，列表可能已刷新，重新抓取一次" });
  row.click();
  await sleep(1200);
  if (![...scope.querySelectorAll(${INPUT})].some((el) => el.offsetParent)) {
    const opts = { bubbles: true, cancelable: true, view: window };
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      row.dispatchEvent(type.startsWith("pointer") ? new PointerEvent(type, opts) : new MouseEvent(type, opts));
    }
    await sleep(1200);
  }
  const findBox = () => {
    const list = [...scope.querySelectorAll(${INPUT})].filter((el) => {
      if (!el.offsetParent) return false;
      if (el.disabled === true || el.getAttribute("readonly") !== null) return false;
      if (el.getAttribute("contenteditable") === "false") return false;
      return true;
    });
    return list[list.length - 1] || null;
  };
  let box = null;
  for (let i = 0; i < 12; i++) {
    box = findBox();
    if (box) break;
    await sleep(500);
  }
  if (!box) return JSON.stringify({ ok: false, error: "这个会话没有输入框，不能回复（一般是系统通知或对方未开放私信）" });
  box.focus();
  const isArea = box.tagName === "TEXTAREA" || box.tagName === "INPUT";
  if (isArea) {
    const proto = box.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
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
  await sleep(500);
  const filled = (isArea ? box.value : box.innerText || "").trim();
  if (!filled) return JSON.stringify({ ok: false, error: "输入框没吃进内容，平台可能限制了脚本填入" });
  const SEND_SEL = ${SEND};
  const isDisabled = (el) => el.disabled === true || el.getAttribute("aria-disabled") === "true" || /disabled/i.test(String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || ""));
  const isVisible = (el) => Boolean(el.offsetParent) || (typeof el.getClientRects === "function" && el.getClientRects().length > 0);
  const findSend = () => {
    if (SEND_SEL) {
      const direct = [...scope.querySelectorAll(SEND_SEL)].filter((el) => isVisible(el) && !el.contains(box) && !isDisabled(el));
      if (direct.length) return direct[direct.length - 1];
    }
    let up = box;
    for (let i = 0; i < 14 && up.parentElement; i++) {
      up = up.parentElement;
      const cands = [...up.querySelectorAll("button, [role=button], div, span, a")].filter((el) => {
        if (!el.offsetParent || el.contains(box)) return false;
        const t = clean(el.textContent).toLowerCase();
        if (!/^(发送|send)$/.test(t)) return false;
        if (el.querySelector(${INPUT})) return false;
        if (isDisabled(el)) return false;
        return true;
      });
      const flat = cands.filter((el) => !cands.some((o) => o !== el && el.contains(o)));
      if (flat.length) return flat[flat.length - 1];
    }
    const byCls = [...scope.querySelectorAll("[class*='send' i]")].filter((el) => el.offsetParent && !el.contains(box) && el !== box && !isDisabled(el) && !el.querySelector(${INPUT}));
    return byCls.length ? byCls[byCls.length - 1] : null;
  };
  let sendBtn = null;
  for (let i = 0; i < 8; i++) {
    sendBtn = findSend();
    if (sendBtn) break;
    await sleep(400);
  }
  const label = sendBtn ? clean(sendBtn.textContent) || "发送" : "";
  const SEND_KEY = ${JSON.stringify(cfg.sendKey || "")};
  if (!${send}) return JSON.stringify({ ok: true, sent: false, sendButton: label || (SEND_KEY ? "回车" : ""), chars: filled.length });
  if (!sendBtn && !SEND_KEY) return JSON.stringify({ ok: true, sent: false, sendButton: "", error: "内容已填好，但没认出「发送」按钮，请手动点一下" });
  if (!window.__fpReplyLog) {
    window.__fpReplyLog = [];
    const keep = (m, u, s, b) => {
      if (!/post/i.test(String(m || ""))) return;
      if (!/send|message|msg|chat|whisper|\\/im\\//i.test(String(u || ""))) return;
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
  if (sendBtn) {
    sendBtn.click();
  } else {
    box.focus();
    const opts = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    box.dispatchEvent(new KeyboardEvent("keydown", opts));
    box.dispatchEvent(new KeyboardEvent("keypress", opts));
    box.dispatchEvent(new KeyboardEvent("keyup", opts));
  }
  let hit = null;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    const list = (window.__fpReplyLog || []).slice(mark);
    if (list.length) { hit = list[list.length - 1]; break; }
  }
  if (hit) {
    let okApi = hit.s >= 200 && hit.s < 300;
    let msg = "";
    try {
      const j = JSON.parse(hit.b);
      if (j && typeof j === "object") {
        if (j.code !== undefined && Number(j.code) !== 0) okApi = false;
        if (j.success === false || j.ok === false || j.ok === 0) okApi = false;
        msg = String(j.message || j.msg || j.error || "");
      }
    } catch (e) {}
    return JSON.stringify({ ok: true, sent: okApi, verify: "api", status: hit.s, message: msg, sendButton: label });
  }
  const left = (box.isConnected ? (isArea ? box.value : box.innerText) || "" : "").trim().length > 0;
  return JSON.stringify({ ok: true, sent: !left, verify: "dom", sendButton: label });
})()`;
}

export const DM_PAGES: Partial<Record<Platform, DmPageConfig>> = {
  zhihu: {
    label: "知乎",
    listUrl: "https://www.zhihu.com/messages",
    extract: ZHIHU_DM_EXTRACT,
    listSel: ".ChatUserListItem",
    inputSel: "textarea, [contenteditable=true]",
    waitMs: 7000,
  },
  bilibili: {
    label: "哔哩哔哩",
    listUrl: "https://message.bilibili.com/#/whisper",
    extract: BILIBILI_DM_EXTRACT,
    listSel: "[class*='SessionItem_t']",
    inputSel: ".brt-editor[contenteditable=true], .brt-editor",
    sendSel: "[class*='MessageSendBox__SendBtn']",
    waitMs: 7000,
  },
  xiaohongshu: {
    label: "小红书",
    listUrl: "https://www.xiaohongshu.com/chat?channel_id=&channel_type=message_pc_page",
    extract: XHS_DM_EXTRACT,
    listSel: ".xhs-im-conv-item",
    inputSel: ".xhs-im-input-bar-editor",
    sendKey: "enter",
    replyMax: 500,
    waitMs: 8000,
  },
  douyin: {
    label: "抖音",
    listUrl: "https://creator.douyin.com/creator-micro/data/following/chat",
    extract: DOUYIN_DM_EXTRACT,
    listSel: "[data-e2e='conversation-item']",
    inputSel: ".messageEditorinputArea, [contenteditable=true][data-placeholder='发送消息']",
    sendSel: ".e2e-send-msg-btn",
    replyMax: 500,
    waitMs: 8000,
  },
  weibo: {
    label: "微博",
    listUrl: "https://weibo.com/chat",
    extract: WEIBO_DM_EXTRACT,
    listSel: "li.sessionlist",
    inputSel: "textarea, [contenteditable=true]",
    waitMs: 8000,
  },
  toutiao: {
    label: "今日头条",
    listUrl: "https://mp.toutiao.com/profile_v4/personal/message",
    extract: TOUTIAO_DM_EXTRACT,
    listSel: ".notify-im-user-item",
    inputSel: "textarea.editor",
    sendSel: ".message-box-btn",
    replyMax: 300,
    waitMs: 8000,
  },
  baijiahao: {
    label: "百家号",
    listUrl: "https://baijiahao.baidu.com/builder/rc/fans",
    extract: BAIJIAHAO_DM_EXTRACT,
    listSel: ".list-item-wraper .list-item",
    inputSel: "[class*='editorInput']",
    sendSel: "[class*='sendBtn']",
    waitMs: 8000,
  },
  weixin: {
    label: "视频号",
    listUrl: "https://channels.weixin.qq.com/platform/private_msg",
    extract: WEIXIN_DM_EXTRACT,
    listSel: ".session-wrap",
    inputSel: "textarea.edit_area",
    sendSel: "mp-button.btn",
    shadowHost: "wujie-app",
    waitMs: 9000,
  },
};

export const DM_SCANNABLE: Platform[] = Object.keys(DM_PAGES) as Platform[];
