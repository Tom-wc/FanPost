import { app, ipcMain, type BrowserWindow, type WebContents } from "electron";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Account, Platform } from "../../shared/types";
import {
  accountDisplayName,
  applyScanWindow,
  backfillPostedAt,
  classifyIntent,
  commentKey,
  withAccountNames,
  groupByAccount,
  leadsStats,
  mergeComments,
  normalizeLeadsSettings,
  parseCommentTime,
  renderReply,
  firstRuleFor,
  itemKind,
  pickReply,
  replyBlockedReason,
  replyGapSec,
  ruleBudgetKey,
  sortQueue,
  DEFAULT_LEADS_SETTINGS,
  type CommentItem,
  type Intent,
  type LeadKind,
  type LeadsSettings,
} from "../../shared/leads";
import type { BrowserManager } from "../browser-manager";
import { cdp } from "../browser/cdp";
import { withInputLock } from "../input-lock";
import { EXTRACT_SCRIPT, fillScript, COMMENT_PAGES, PROBE_SCRIPT, pickWorks, SCANNABLE, type CommentPageConfig } from "./platforms";
import { DM_PAGES, DM_SCANNABLE, dmFillScript, isSystemDm, type DmPageConfig } from "./dm-pages";

const FILE = () => path.join(app.getPath("userData"), "leads.json");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const COMMENT_LOCATE_ATTEMPTS = 5;
const DM_LOCATE_ATTEMPTS = 4;
const DM_LIST_RELOAD_AT = 1;
const DM_LIST_WAIT_MS = 5000;
const DM_LOCATE_RETRY_MS = 2000;
const PREPARE_MIN_WAIT_MS = 5000;
const PREPARE_FALLBACK_WAIT_MS = 2500;
const PREPARE_SETTLE_MS = 1500;
const LOCATE_RETRY_MS = 2500;
const LOCATE_NEEDLE_LEN = 40;
const isLoginUrl = (url: string) => /\/(login|passport|sso)\b|login\./i.test(url);

interface Budget {
  date: string;
  replies: number;
  lastReplyAt: number;
}

interface RuleBudget {
  date: string;
  replies: number;
}

interface LeadsFile {
  settings: LeadsSettings;
  comments: CommentItem[];
  /** 按账号记：总回复数 + 最后一次时间（节流用） */
  budgets: Record<string, Budget>;
  /** 按「账号@规则」记：这条规则今天在这个号上用掉多少额度 */
  ruleBudgets: Record<string, RuleBudget>;
  scanAt: number;
}

let cache: LeadsFile | undefined;

const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
};

async function load(): Promise<LeadsFile> {
  if (cache) return cache;
  const raw = await fs.readFile(FILE(), "utf8").catch(() => "");
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(raw) : undefined;
  } catch {
    parsed = undefined;
  }
  const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
  const now = Date.now();
  cache = {
    settings: normalizeLeadsSettings(obj.settings),
    comments: Array.isArray(obj.comments)
      ? (obj.comments as CommentItem[])
          .filter((c) => c && c.id)
          .map((c) => backfillPostedAt({ ...c, kind: itemKind(c) }, now))
          .filter((c) => !(itemKind(c) === "dm" && isSystemDm(c.author || "")))
      : [],
    budgets: (obj.budgets && typeof obj.budgets === "object" ? obj.budgets : {}) as Record<string, Budget>,
    // 老数据没有这个字段，读出来是空表，配额从今天重新记，不会误挡
    ruleBudgets: (obj.ruleBudgets && typeof obj.ruleBudgets === "object" ? obj.ruleBudgets : {}) as Record<string, RuleBudget>,
    scanAt: typeof obj.scanAt === "number" ? obj.scanAt : 0,
  };
  return cache;
}

async function save(next: LeadsFile) {
  cache = next;
  await fs.mkdir(path.dirname(FILE()), { recursive: true });
  await fs.writeFile(FILE(), JSON.stringify(next), "utf8");
}

function hash(input: string) {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

interface RawItem {
  author: string;
  content: string;
  itemTitle: string;
  /** 评论所属作品 id（抖音要进作品详情页才看得到评论） */
  itemId?: string;
  /** 平台上显示的时间文本，比如「5天前」「2024-10-02」 */
  time?: string;
}

function toItems(account: Account, raw: RawItem[], now = Date.now(), kind: LeadKind = "comment"): CommentItem[] {
  const out: CommentItem[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const content = (r.content || "").trim();
    const author = (r.author || "").trim();
    if (kind === "dm") {
      if (!author || isSystemDm(author)) continue;
    } else {
      if (!content) continue;
      // 转发链（//@xxx: ...）不是评论，回过去等于在别人的转发下留言，直接跳过
      if (/^\/\/@/.test(content)) continue;
    }
    const itemId = (r.itemId || "").trim();
    // 私信按会话（对方）归并，同一个人换了新消息还是同一条会话记录
    const commentId = kind === "dm" ? hash("dm|" + author) : hash(author + "|" + content + (itemId ? "|" + itemId : ""));
    const id = commentKey(account.platform, account.id, commentId);
    if (seen.has(id)) continue;
    seen.add(id);
    const timeText = (r.time || "").replace(/\s+/g, " ").trim().slice(0, 24);
    const postedAt = timeText ? parseCommentTime(timeText, now) : undefined;
    out.push({
      id,
      platform: account.platform,
      accountId: account.id,
      accountName: accountDisplayName(account),
      itemId: kind === "dm" ? "" : itemId,
      itemTitle: kind === "dm" ? "" : r.itemTitle || "",
      commentId,
      author: author || "（未识别）",
      content: content || "（对方发来一条消息）",
      // 拿不到平台时间就退回抓取时间，界面上会标成「时间未知」
      createdAt: postedAt ?? now,
      postedAt,
      timeText: timeText || undefined,
      timeUnknown: postedAt === undefined,
      kind,
      intent: classifyIntent(content) as Intent,
      status: "pending",
    });
  }
  return out;
}

export interface ScanSummary {
  scanned: number;
  accounts: number;
  added: number;
  /** 按时间范围挡掉的条数 */
  skipped: number;
  /** 平台页面没给出时间、只能收下的条数 */
  unknownTime: number;
  /** 平台一条时间都识别不到，这次没按时间过滤 */
  unfiltered: string[];
  window: LeadsSettings["scanWindow"];
  platforms: Array<{
    platform: Platform;
    account: string;
    ok: boolean;
    found: number;
    kept?: number;
    skipped?: number;
    unknownTime?: number;
    buttons?: number;
    url?: string;
    error?: string;
  }>;
}

let scanning = false;
let replying = false;
const replyingAccounts = new Set<string>();

interface ExtractedResult {
  items?: RawItem[];
  replyButtons?: number;
  url?: string;
}

function parseExtracted(json: unknown): ExtractedResult {
  if (typeof json !== "string" || !json) return { items: [] };
  try {
    const parsed = JSON.parse(json) as ExtractedResult;
    return parsed && typeof parsed === "object" ? parsed : { items: [] };
  } catch {
    return { items: [] };
  }
}

type ListPageCfg = Pick<CommentPageConfig, "listUrl" | "listUrls" | "extract" | "waitMs">;

async function extractList(browsers: BrowserManager, account: Account, cfg: ListPageCfg, maxWorks: number): Promise<ExtractedResult> {
  const script = (cfg.extract || EXTRACT_SCRIPT).replace(/__MAX_WORKS__/g, String(Math.max(1, maxWorks)));
  const urls = cfg.listUrls && cfg.listUrls.length ? cfg.listUrls : [cfg.listUrl];
  return browsers.withHiddenPage(account, async (wc) => {
    const items: RawItem[] = [];
    let replyButtons = 0;
    let url = "";
    for (const target of urls) {
      await wc.loadURL(target).catch(() => undefined);
      await wait(cfg.waitMs || 4000);
      const parsed = parseExtracted(await wc.executeJavaScript(script, true).catch(() => ""));
      url = String(parsed.url || wc.getURL() || url);
      if (/\/(login|passport|sso)\b|login\./i.test(url)) return { items: [], replyButtons: 0, url };
      replyButtons += parsed.replyButtons || 0;
      for (const it of parsed.items || []) items.push(it);
    }
    return { items, replyButtons, url };
  });
}

/** 列表页没有评论可抓的平台（抖音）：先查有评论的作品，再逐个开详情页抓评论 */
async function extractByWorks(
  browsers: BrowserManager,
  account: Account,
  cfg: CommentPageConfig,
  maxWorks: number,
): Promise<ExtractedResult> {
  if (!cfg.works || !cfg.itemUrl || !cfg.extract) return { items: [] };
  const buildUrl = cfg.itemUrl;
  return browsers.withHiddenPage(account, async (wc) => {
    await wc.loadURL(cfg.listUrl).catch(() => undefined);
    await wait(cfg.waitMs || 4000);
    const landed = String(wc.getURL());
    if (/\/(login|passport|sso)\b|login\./i.test(landed)) return { items: [], url: landed };
    const rawWorks = (await wc.executeJavaScript(cfg.works as string, true).catch(() => "")) as string;
    const works = pickWorks(rawWorks, Math.max(1, maxWorks));
    const items: RawItem[] = [];
    let replyButtons = 0;
    for (const w of works) {
      await wc.loadURL(buildUrl(w.id)).catch(() => undefined);
      await wait(cfg.waitMs || 4000);
      const parsed = parseExtracted(await wc.executeJavaScript(cfg.extract as string, true).catch(() => ""));
      replyButtons += parsed.replyButtons || 0;
      for (const it of parsed.items || []) items.push({ ...it, itemId: w.id, itemTitle: it.itemTitle || w.title });
    }
    return { items, replyButtons, url: works.length ? String(wc.getURL()) : landed };
  });
}

export interface ReplyFillResult {
  ok?: boolean;
  sent?: boolean;
  error?: string;
  sendButton?: string;
  verify?: string;
  status?: number;
  message?: string;
}

function parseFill(raw: unknown): ReplyFillResult {
  try {
    const parsed = JSON.parse(String(raw || "{}")) as ReplyFillResult;
    return parsed && typeof parsed === "object" ? parsed : { ok: false, error: "页面脚本没有返回结果" };
  } catch {
    return { ok: false, error: "页面脚本没有返回结果" };
  }
}

const FILL_POLL_MS = 80;
const TRUSTED_INPUT_SETTLE_MS = 400;
const FILL_TAKE_INPUT = "(()=>{const r=window.__fpInputReq;if(!r||r.taken||r.done)return null;r.taken=true;return{text:String(r.text||\"\")}})()";
const fillInputDone = (ok: boolean) => "(()=>{if(window.__fpInputReq){window.__fpInputReq.ok=" + (ok ? "true" : "false") + ";window.__fpInputReq.done=true}return 1})()";

async function typeTrusted(wc: WebContents, text: string): Promise<boolean> {
  if (wc.isDestroyed() || !text) return false;
  try {
    await withInputLock(async () => {
      if (wc.isDestroyed()) return;
      await cdp(wc, "Input.insertText", { text });
      await wait(TRUSTED_INPUT_SETTLE_MS);
    });
    return true;
  } catch {
    return false;
  }
}

async function runFill(wc: WebContents, script: string): Promise<string> {
  let finished = false;
  const pending = wc.executeJavaScript(script, true).finally(() => {
    finished = true;
  });
  pending.catch(() => undefined);
  while (!finished) {
    await wait(FILL_POLL_MS);
    if (finished) break;
    const req = (await wc.executeJavaScript(FILL_TAKE_INPUT, true).catch(() => null)) as { text?: unknown } | null;
    if (!req) continue;
    const ok = await typeTrusted(wc, String(req.text || ""));
    await wc.executeJavaScript(fillInputDone(ok), true).catch(() => undefined);
  }
  return pending;
}

async function replyCommentPage(
  browsers: BrowserManager,
  account: Account,
  cfg: CommentPageConfig,
  item: CommentItem,
  body: string,
  send: boolean,
): Promise<ReplyFillResult> {
  const itemRef = { itemId: item.itemId || "", itemTitle: item.itemTitle || "", content: item.content };
  const targetUrl = cfg.pageUrl ? cfg.pageUrl(itemRef) : cfg.itemUrl && item.itemId ? cfg.itemUrl(item.itemId) : cfg.listUrl;
  const targetPath = targetUrl.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
  const locateScript = cfg.locate || cfg.extract || EXTRACT_SCRIPT;
  const fill = cfg.fill || fillScript;
  return browsers.withHiddenPage(
    account,
    async (wc) => {
      let prepared = false;
      let located: { index: number; url: string; count: number } = { index: -1, url: "", count: 0 };
      for (let attempt = 0; attempt < COMMENT_LOCATE_ATTEMPTS; attempt++) {
        if (attempt > 0 || !String(wc.getURL()).includes(targetPath)) {
          await wc.loadURL(targetUrl).catch(() => undefined);
          await wait(cfg.prepare ? Math.max(cfg.waitMs || 0, PREPARE_MIN_WAIT_MS) : PREPARE_FALLBACK_WAIT_MS);
          prepared = false;
        }
        const landed = String(wc.getURL());
        if (isLoginUrl(landed)) return { ok: false, error: "跳到了登录页，这个账号可能掉线了" };
        if (!prepared && cfg.prepare) {
          const prep = await wc.executeJavaScript(cfg.prepare(itemRef), true).catch(() => "");
          prepared = !String(prep || "").includes('"ok":false');
          await wait(PREPARE_SETTLE_MS);
        }
        const parsed = parseExtracted(await wc.executeJavaScript(locateScript, true).catch(() => ""));
        const list = parsed.items || [];
        const needle = item.content.slice(0, LOCATE_NEEDLE_LEN);
        located = { index: list.findIndex((r) => (r.content || "").includes(needle)), url: String(parsed.url || landed), count: list.length };
        if (located.index >= 0) break;
        await wait(LOCATE_RETRY_MS);
      }
      if (located.index < 0) {
        return {
          ok: false,
          error:
            "页面里没定位到这条评论（当前页 " + located.url.replace(/^https?:\/\/[^/]+/, "") + "，抓到 " + located.count + " 条），可能已刷新或需要翻页",
        };
      }
      return parseFill(await runFill(wc, fill(located.index, body, send, cfg.replySel)));
    },
  );
}

async function replyDmPage(
  browsers: BrowserManager,
  account: Account,
  cfg: DmPageConfig,
  item: CommentItem,
  body: string,
  send: boolean,
): Promise<ReplyFillResult> {
  return browsers.withHiddenPage(
    account,
    async (wc) => {
      for (let attempt = 0; attempt < DM_LOCATE_ATTEMPTS; attempt++) {
        if (attempt === 0 || attempt === DM_LIST_RELOAD_AT) {
          await wc.loadURL(cfg.listUrl).catch(() => undefined);
          await wait(cfg.waitMs || DM_LIST_WAIT_MS);
        }
        if (isLoginUrl(String(wc.getURL()))) return { ok: false, error: "跳到了登录页，这个账号可能掉线了" };
        const parsed = parseExtracted(await wc.executeJavaScript(cfg.extract, true).catch(() => ""));
        const list = (parsed.items || []).filter((r) => !isSystemDm(r.author || ""));
        const index = list.findIndex((r) => (r.author || "").trim() === item.author);
        if (index >= 0) {
          const raw = await runFill(wc, dmFillScript(cfg, index, item.author, body, send)).catch((e) => JSON.stringify({ ok: false, error: String(e) }));
          return parseFill(raw);
        }
        await wait(DM_LOCATE_RETRY_MS);
      }
      return { ok: false, error: "私信列表里没找到「" + item.author + "」这个会话，可能对方删了会话或列表有更新，重新抓取一次" };
    },
  );
}

export function registerLeads(deps: {
  getWindow: () => BrowserWindow | undefined;
  getData: () => { accounts: Account[] };
  browsers: () => BrowserManager | undefined;
  assertLicensed: () => void;
  assertFeature: () => void;
}) {
  const view = async () => {
    const file = await load();
    const accounts = deps.getData().accounts;
    const comments = withAccountNames(sortQueue(file.comments), accounts);
    return {
      settings: file.settings,
      comments,
      stats: leadsStats(comments),
      scanAt: file.scanAt,
      platforms: SCANNABLE,
      available: SCANNABLE.filter((p) => accounts.some((a) => a.platform === p && a.loginStatus === "logged_in")),
      dmPlatforms: DM_SCANNABLE,
      dmAvailable: DM_SCANNABLE.filter((p) => accounts.some((a) => a.platform === p && a.loginStatus === "logged_in")),
      // 同平台多号是常态，界面按账号筛选要靠这份清单
      accounts: accounts.map((a) => ({
        id: a.id,
        name: accountDisplayName(a),
        platform: a.platform,
        online: a.loginStatus === "logged_in",
      })),
    };
  };

  // 开发版跳过授权门禁：本地 mock 授权常处于「已吊销 / 已过期」状态用来测降级，没必要卡住功能联调。
  const assertLicensed = () => {
    if (!app.isPackaged) return;
    deps.assertLicensed();
  };
  const assertPlugin = () => {
    if (!app.isPackaged) return;
    deps.assertFeature();
  };

  ipcMain.handle("leads:get", () => view());

  /** 平台改版自检：打开某个平台的评论页，把结构摊开。只在开发版可用。 */
  ipcMain.handle("leads:probe", async (_e, raw: unknown) => {
    if (app.isPackaged) throw new Error("仅开发版可用");
    // 开发用：既支持传平台名（走内置评论页），也支持 { platform, url } 临时探任意页面
    const input = (raw && typeof raw === "object" ? raw : { platform: raw }) as { platform?: Platform; accountId?: string; url?: string; script?: string; waitMs?: number; visible?: boolean };
    const platform = input.platform as Platform;
    const cfg = COMMENT_PAGES[platform] || DM_PAGES[platform];
    const url = input.url || cfg?.listUrl;
    if (!url) return { ok: false, error: "这个平台还没接入评论页" };
    const browsers = deps.browsers();
    if (!browsers) return { ok: false, error: "浏览器还没就绪" };
    const account =
      (input.accountId && deps.getData().accounts.find((a) => a.id === input.accountId)) ||
      deps.getData().accounts.find((a) => a.platform === platform && a.loginStatus === "logged_in");
    if (!account) return { ok: false, error: "没有在线账号" };
    const run = async (wc: WebContents) => {
      await wc.loadURL(url).catch(() => undefined);
      await wait(Math.max(2000, Math.min(input.waitMs ?? 6000, 20000)));
      return (await wc.executeJavaScript(input.script || PROBE_SCRIPT, true).catch((e) => JSON.stringify({ error: String(e) }))) as string;
    };
    const json = input.visible
      ? await browsers.withAccountPage(account, undefined, run)
      : await browsers.withHiddenPage(account, run);
    let probe: unknown;
    try {
      probe = JSON.parse(json);
    } catch {
      probe = { raw: json };
    }
    return { ok: true, account: account.name || account.id, platform, probe };
  });

  ipcMain.handle("leads:save-settings", async (_e, raw: unknown) => {
    const file = await load();
    const settings = normalizeLeadsSettings(raw);
    await save({ ...file, settings });
    return { settings };
  });

  ipcMain.handle("leads:scan", async (_e, raw: unknown) => {
    assertLicensed();
    assertPlugin();
    if (scanning) return { ok: false, error: "上一次抓取还没结束，稍等一下" };
    const browsers = deps.browsers();
    if (!browsers) return { ok: false, error: "浏览器还没就绪" };
    // 老调用方传 Platform[]，新调用方传 { platforms, accountIds, kind }
    const input = Array.isArray(raw)
      ? { platforms: raw as Platform[] }
      : ((raw || {}) as { platforms?: Platform[]; accountIds?: string[]; kind?: LeadKind });
    const kind: LeadKind = input.kind === "dm" ? "dm" : "comment";
    const scanList = kind === "dm" ? DM_SCANNABLE : SCANNABLE;
    const picked = Array.isArray(input.platforms) && input.platforms.length
      ? input.platforms.filter((p) => scanList.includes(p))
      : scanList;
    const onlyAccounts = Array.isArray(input.accountIds) && input.accountIds.length ? new Set(input.accountIds) : undefined;
    const accounts = deps.getData().accounts.filter(
      (a) => picked.includes(a.platform) && a.loginStatus === "logged_in" && (!onlyAccounts || onlyAccounts.has(a.id)),
    );
    if (!accounts.length) return { ok: false, error: "这些账号没有在线，先在「账号」页扫码登录" };
    scanning = true;
    const summary: ScanSummary = { scanned: 0, accounts: accounts.length, added: 0, skipped: 0, unknownTime: 0, unfiltered: [], window: "3d", platforms: [] };
    try {
      const file = await load();
      const win = file.settings.scanWindow;
      const dmWin = file.settings.dmScanWindow;
      summary.window = kind === "dm" ? dmWin : win;
      let list = file.comments;
      const incoming: CommentItem[] = [];
      const sendProgress = (done: number, total: number, name: string) =>
        deps.getWindow()?.webContents.send("leads:progress", { phase: "scan", done, total, author: name });
      for (let i = 0; i < accounts.length; i += 1) {
        const account = accounts[i];
        const dmCfg = kind === "dm" ? DM_PAGES[account.platform] : undefined;
        const commentCfg = kind === "comment" ? COMMENT_PAGES[account.platform] : undefined;
        if (!dmCfg && !commentCfg) continue;
        sendProgress(i, accounts.length, account.name || account.id);
        let found = 0;
        try {
          const parsed: ExtractedResult = dmCfg
            ? await extractList(browsers, account, dmCfg, file.settings.maxScanWorks)
            : commentCfg && commentCfg.works && commentCfg.itemUrl && commentCfg.extract
              ? await extractByWorks(browsers, account, commentCfg, file.settings.maxScanWorks)
              : await extractList(browsers, account, commentCfg as CommentPageConfig, file.settings.maxScanWorks);
          const landed = String(parsed.url || "");
          if (/\/(login|passport|sso)\b|login\./i.test(landed)) {
            summary.platforms.push({
              platform: account.platform,
              account: account.name || account.id,
              ok: false,
              found: 0,
              buttons: parsed.replyButtons || 0,
              url: landed.replace(/^https?:\/\/[^/]+/, ""),
              error: "跳到了登录页，这个账号可能掉线了",
            });
            continue;
          }
          const items = toItems(account, parsed.items || [], Date.now(), kind);
          found = items.length;
          // 时效过滤：平台页面上的时间可能是一年前的，按设置的时间范围挡掉
          const filtered = applyScanWindow(items, win, Date.now(), dmWin);
          if (filtered.unfiltered) summary.unfiltered.push(account.name || account.id);
          summary.skipped += filtered.skipped;
          summary.unknownTime += filtered.unknown;
          incoming.push(...filtered.kept);
          const merged = mergeComments(list, filtered.kept);
          list = merged.list;
          summary.added += merged.added;
          summary.scanned += items.length;
          summary.platforms.push({
            platform: account.platform,
            account: account.name || account.id,
            ok: true,
            found,
            kept: filtered.kept.length,
            skipped: filtered.skipped,
            unknownTime: filtered.unknown,
            buttons: parsed.replyButtons || 0,
            url: landed.replace(/^https?:\/\/[^/]+/, ""),
          });
        } catch (error) {
          summary.platforms.push({
            platform: account.platform,
            account: account.name || account.id,
            ok: false,
            found: 0,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      // 抓取期间用户可能改了设置（比如切换时间范围），落盘时以最新的设置为准，
      // 只覆盖评论本身，别把这次扫描开始前的快照写回去
      const latest = await load();
      await save({ ...latest, comments: mergeComments(latest.comments, incoming).list, scanAt: Date.now() });
      deps.getWindow()?.webContents.send("leads:changed");
      return { ok: true, summary };
    } finally {
      scanning = false;
      deps.getWindow()?.webContents.send("leads:progress", { phase: "scan", done: 0, total: 0, finished: true });
    }
  });

  /** 单条回复：定位评论 → 填入 → 可选点发送，结果落盘。批量回复也走这里。 */
  const replyOne = async (raw: unknown): Promise<{ ok: boolean; sent?: boolean; hint?: string; error?: string; sendButton?: string }> => {
    assertLicensed();
    assertPlugin();
    const input = (raw || {}) as { id?: string; text?: string; send?: boolean };
    const file = await load();
    const item = file.comments.find((c) => c.id === input.id);
    if (!item) return { ok: false, error: "这条评论已经不在了，重新抓取一次" };
    const account = deps.getData().accounts.find((a) => a.id === item.accountId);
    if (!account) return { ok: false, error: "账号已被删除，无法回复" };
    const browsers = deps.browsers();
    if (!browsers) return { ok: false, error: "浏览器还没就绪" };
    const isDm = itemKind(item) === "dm";
    const dmCfg = isDm ? DM_PAGES[item.platform] : undefined;
    const cfg = isDm ? undefined : COMMENT_PAGES[item.platform];
    if (isDm ? !dmCfg : !cfg) return { ok: false, error: isDm ? "这个平台还没接入私信" : "这个平台还没接入" };

    const rule = firstRuleFor(file.settings.rules, item);
    const budget = file.budgets[account.id] && file.budgets[account.id].date === today()
      ? file.budgets[account.id]
      : { date: today(), replies: 0, lastReplyAt: 0 };
    // 日上限按「账号 + 规则」分账；节流仍看账号级的上一次时间
    const ruleKey = rule ? ruleBudgetKey(account.id, rule.id) : "";
    const ruleBudget = ruleKey && file.ruleBudgets[ruleKey] && file.ruleBudgets[ruleKey].date === today()
      ? file.ruleBudgets[ruleKey]
      : { date: today(), replies: 0 };
    const now = Date.now();
    if (rule) {
      const blocked = replyBlockedReason(
        rule,
        { repliesToday: budget.replies, lastReplyAt: budget.lastReplyAt, ruleRepliesToday: ruleBudget.replies },
        now,
        replyGapSec(file.settings, true),
      );
      if (blocked) return { ok: false, error: blocked };
    }

    const text = String(input.text || (rule ? renderReply(pickReply(rule, budget.replies), item) : "")).trim();
    if (!text) return { ok: false, error: "没有可发送的内容，先写一句或加一条规则" };
    const replyMax = isDm ? dmCfg?.replyMax : cfg?.replyMax;
    const clipped = replyMax ? Array.from(text).slice(0, replyMax).join("") : text;
    if (input.send === true && !file.settings.autoSend) return { ok: false, error: "先在右上角打开「自动发送」再回复" };
    const send = input.send === true;

    try {
      const parsed = isDm && dmCfg
        ? await replyDmPage(browsers, account, dmCfg, item, clipped, send)
        : await replyCommentPage(browsers, account, cfg as CommentPageConfig, item, clipped, send);
      if (!parsed.ok) return { ok: false, error: parsed.error || "填入失败" };
      const replied = parsed.sent === true;
      const rejected = !replied && !!parsed.message;
      // 回复过程有几十秒，期间可能刚抓了新评论，落盘时按最新数据合并
      const latest = await load();
      const comments = latest.comments.map((c) =>
        c.id === item.id
          ? { ...c, status: (replied ? "replied" : "pending") as CommentItem["status"], replyText: clipped, repliedAt: replied ? Date.now() : c.repliedAt }
          : c,
      );
      const prevAccount = latest.budgets[account.id];
      const accountUsed = prevAccount && prevAccount.date === today() ? prevAccount.replies : 0;
      const budgets = rejected
        ? latest.budgets
        : { ...latest.budgets, [account.id]: { date: today(), replies: accountUsed + 1, lastReplyAt: Date.now() } };
      const prevRule = ruleKey ? latest.ruleBudgets[ruleKey] : undefined;
      const ruleBudgets = ruleKey && !rejected
        ? { ...latest.ruleBudgets, [ruleKey]: { date: today(), replies: prevRule && prevRule.date === today() ? prevRule.replies + 1 : 1 } }
        : latest.ruleBudgets;
      await save({ ...latest, comments, budgets, ruleBudgets });
      deps.getWindow()?.webContents.send("leads:changed");
      return {
        ok: true,
        sent: replied,
        sendButton: parsed.sendButton,
        hint: replied
          ? "已发送，平台接口已确认"
          : rejected
            ? "平台没接受这条回复：" + parsed.message
            : parsed.verify === "api" && parsed.status
              ? "接口返回 " + parsed.status + "，可能没发出去，到账号窗口看一眼"
              : "没等到平台确认发出，这条回复可能没发出去，稍后刷新评论核对",
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };

  const replyOneLocked = async (raw: unknown) => {
    const id = String(((raw || {}) as { id?: unknown }).id || "");
    const accountId = (await load()).comments.find((c) => c.id === id)?.accountId || "";
    if (accountId && replyingAccounts.has(accountId)) return { ok: false, error: "这个账号正在回复上一条，等它完成再试" };
    if (accountId) replyingAccounts.add(accountId);
    try {
      return await replyOne(raw);
    } finally {
      if (accountId) replyingAccounts.delete(accountId);
    }
  };

  ipcMain.handle("leads:reply", (_e, raw: unknown) => replyOneLocked(raw));

  /**
   * 批量回复：只处理「命中规则」的待回复评论，逐条走真实页面。
   * 负评按规则跳过，账号间按设置里的间隔节流，避免同一个号连续动作被识别成机器。
   */
  ipcMain.handle("leads:reply-all", async (_e, raw: unknown) => {
    assertLicensed();
    assertPlugin();
    if (replying) return { ok: false, error: "上一批还在回复，等它跑完再开" };
    const file = await load();
    if (!file.settings.autoSend) return { ok: false, error: "批量回复会真的发出去，需要先打开「自动发送」" };
    const input = Array.isArray(raw) ? { platforms: raw as Platform[] } : ((raw || {}) as { platforms?: Platform[]; ids?: string[]; kind?: LeadKind });
    const kind: LeadKind = input.kind === "dm" ? "dm" : "comment";
    const only = Array.isArray(input.platforms) && input.platforms.length ? input.platforms : undefined;
    // 只发用户勾选的那几条，不做「全表扫一遍全发」
    const wanted = Array.isArray(input.ids) && input.ids.length ? new Set(input.ids) : undefined;
    if (!wanted) return { ok: false, error: kind === "dm" ? "没有勾选要回复的私信" : "没有勾选要回复的评论", total: 0 };
    const queue = sortQueue(file.comments).filter(
      (c) => c.status === "pending" && itemKind(c) === kind && wanted.has(c.id) && (!only || only.includes(c.platform)),
    );
    const targets = queue.filter((c) => {
      const rule = firstRuleFor(file.settings.rules, c);
      return !!rule && !(rule.skipNegative && c.intent === "negative");
    });
    if (!targets.length) return { ok: false, error: "勾选的这些没有命中回复规则", total: 0 };
    // 先按账号分组再串起来：一个号连着回完再换下一个号。混着发要在几个账号窗口之间来回切，
    // 反而更像机器行为，出了问题也定位不到是哪个号。
    const ordered = groupByAccount(targets).flat();

    replying = true;
    const results: Array<{ platform: Platform; account: string; author: string; ok: boolean; sent: boolean; error?: string }> = [];
    try {
      for (let i = 0; i < ordered.length; i++) {
        const item = ordered[i];
        deps.getWindow()?.webContents.send("leads:progress", { done: i, total: ordered.length, platform: item.platform, author: item.author });
        const res = await replyOneLocked({ id: item.id, send: true });
        const account = deps.getData().accounts.find((a) => a.id === item.accountId);
        results.push({ platform: item.platform, account: account ? accountDisplayName(account) : item.accountName, author: item.author, ok: res.ok, sent: res.sent === true, error: res.error });
        if (i < ordered.length - 1) {
          // 同一个号按「两条之间停多久」节流；换号再多停一会儿，几个号轮着动作更像批量操作
          const gap = replyGapSec(file.settings, ordered[i + 1].accountId === item.accountId);
          if (gap) await wait(gap * 1000);
        }
      }
      deps.getWindow()?.webContents.send("leads:progress", { done: ordered.length, total: ordered.length, finished: true });
      return { ok: true, total: ordered.length, sent: results.filter((r) => r.sent).length, results };
    } finally {
      replying = false;
    }
  });

  // 单个或批量忽略：超期评论一次清掉时不用 N 次 IPC、N 次写盘
  ipcMain.handle("leads:ignore", async (_e, raw: unknown) => {
    const ids = new Set((Array.isArray(raw) ? raw : [raw]).filter((x): x is string => typeof x === "string" && !!x));
    if (!ids.size) return { ok: true, ignored: 0 };
    const file = await load();
    let ignored = 0;
    const comments = file.comments.map((c) => {
      if (!ids.has(c.id) || c.status === "ignored") return c;
      ignored += 1;
      return { ...c, status: "ignored" as const };
    });
    if (ignored) await save({ ...file, comments });
    deps.getWindow()?.webContents.send("leads:changed");
    return { ok: true, ignored };
  });
}

export async function resetLeadsCache() {
  cache = undefined;
}

export async function recentComments(accountId: string, limit = 200): Promise<Array<{ content: string; itemTitle: string; createdAt: number }>> {
  const file = await load();
  return file.comments
    .filter((c) => c.accountId === accountId && typeof c.content === "string" && c.content.trim())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit)
    .map((c) => ({ content: c.content.slice(0, 200), itemTitle: (c.itemTitle || "").slice(0, 60), createdAt: c.createdAt }));
}

export const LEADS_DEFAULTS = DEFAULT_LEADS_SETTINGS;
