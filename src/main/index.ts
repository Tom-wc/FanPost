import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, protocol, shell } from "electron";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { extractVideoCover } from "./video-cover";
import { JsonStore } from "./store";
import { BrowserManager } from "./browser-manager";
import { AccountEnvs } from "./account-envs";
import { preflightEnv, registerEnvIpc } from "./env-ipc";
import { reviewAlerts, scheduleEnvPatrol } from "./env-patrol";
import { ipSinceLastPublish } from "../shared/env-health";
import { canAutoSubmit } from "./submit-rules";
import { attachWindowDiagnostics } from "./runtime-guard";
import { platformMap } from "../shared/platforms";
import { accountLabel, accountWho, groupByPlatform, interleaveByPlatform, normalizeRemark, normalizeSettings } from "../shared/accounts";
import { Notifier } from "./notify";
import { expiredFor, planRemoval, removeFiles, sweepOrphanHotFiles } from "./history-cleanup";
import { readBrowserLog, sealOldLog, writeBrowserLog } from "./log-bus";
import { sealPlainFiles } from "./seal-files";
import { PublishControl } from "./publish-control";
import { runScheduled, takeSameType, type WaitReason } from "./publish-scheduler";
import { SCHEDULE_CHECK_MS, dueDrafts, isScheduled, missedSchedules, scheduledAtOf } from "../shared/schedule";
import { canRetryNow, classifyFailure, failureMessage, isRetryable, RETRY_DELAY_MS } from "../shared/failure";
import {
  LOGIN_PATROL_ACCOUNT_GAP_MS,
  LOGIN_PATROL_FIRST_DELAY_MS,
  LOGIN_PATROL_INTERVAL_MS,
  MANUAL_PATROL_LANES,
  MANUAL_PATROL_SAME_PLATFORM_GAP_MS,
  dropTaskReminders,
  loginTransition,
  taskNotification,
  repeatsUnreadNotice,
} from "./notify-core";
import { contentFor, supportsType, weixinVideoTitle } from "../shared/platform-rules";
import { isDeclaration } from "../shared/declarations";
import { parseDraftInput, publishInputFromSaved, upsertDraft } from "../shared/drafts";
import { batchSummary } from "../shared/task-outcome";
import { browserCacheBytes, clearBrowserCache } from "./browser-cache";
import { LicenseManager } from "./license";
import { APP_LINK_KEYS, appInfoView, type AppLinkKey } from "../shared/app-info";
import { DEFAULT_ENV_PROMOS, DEFAULT_PROMOS } from "../shared/promo";
import { FEATURE_ERROR, FEATURE_HOT, FEATURE_LABELS, QUOTA_ERROR, TIER_LABELS, canAddAccount, hasFeature, quotaOverflow, type LicenseFeature } from "../shared/license";
import { RULES_MISSING, SAFETY_ERROR } from "../shared/safety-review";
import { PACK_MISSING } from "../shared/platform-pack";
import { currentPack } from "./platform-pack";
import { dropDismissedLog, dropTaskLog, effectiveGapMin, pruneLog, repairTodayLog } from "../shared/pacing";
import { parseSource } from "../shared/copy-check";
import { registerGrabIpc } from "./grab/ipc";
import { registerAi } from "./ai";
import { registerImageAi } from "./ai/image";
import { registerGen } from "./gen/ipc";
import { registerLeads } from "./leads";
import { registerHot } from "./hot";
import { registerMiaobi } from "./miaobi";
import { lookupIp } from "./public-ip";
import { checkMpHealth } from "./grab/wechat";
import { FP_SCHEME, pathFromSrc } from "../shared/mp-html";
import { registerTutorial, tutorialPrivileges } from "./tutorial";
import { MP_HEALTH_FIRST_DELAY_MS, MP_HEALTH_INTERVAL_MS, healthNotice, type MpHealthState, type MpHealthView } from "../shared/mp-health";
const QUEUE_POLL_MS = 3000;
const COPY_MAX_CHARS = 200000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
import type {
  Account,
  AccountInput,
  AccountPatch,
  BrowserBounds,
  ContentOverrides,
  LoginStatus,
  Platform,
  PlatformContent,
  PublishDraft,
  SavedDraft,
  PublishTask,
  TaskStatus,
} from "../shared/types";
const dir = path.dirname(fileURLToPath(import.meta.url));
const iconPath = app.isPackaged
  ? path.join(process.resourcesPath, "build", "icon.png")
  : path.join(dir, "..", "..", "build", "icon.png");
const DEBUG_SWITCHES = ["remote-debugging-port", "remote-debugging-pipe", "inspect", "inspect-brk", "inspect-port", "js-flags"];
if (app.isPackaged && DEBUG_SWITCHES.some((s) => app.commandLine.hasSwitch(s))) app.exit(1);
const userDataDir =
  process.env.FANPOST_USER_DATA_DIR || (app.isPackaged ? "" : path.join(app.getPath("appData"), "fanpost-dev"));
if (userDataDir) app.setPath("userData", userDataDir);
app.commandLine.appendSwitch("log-level", "3");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
let win: BrowserWindow | null = null;
let composerDirty = false;
let closeConfirmed = false;
let browsers: BrowserManager | null = null;
const envs = new AccountEnvs();
const license = new LicenseManager();
const LICENSE_TICK_MS = 3600 * 1000;

function assertQuota() {
  const { tier, limit } = license.current();
  if (tier === "none") throw new Error(QUOTA_ERROR + "还没有激活授权。激活卡密后才能使用全部功能（添加账号、一键填写和发布、公众号、采集导入）。");
  const over = quotaOverflow(store.get().accounts, limit);
  if (!over.length) return;
  const detail = over.map((o) => platformMap[o.platform].name + " " + o.count + " 个").join("、");
  throw new Error(QUOTA_ERROR + "当前是" + TIER_LABELS[tier] + "，每个平台最多 " + limit + " 个账号，超出的有：" + detail + "。请升级授权，或删掉多余的账号后再发布。");
}
function assertSafety(draft: Omit<PublishDraft, "id" | "createdAt">) {
  const rules = license.safetyRules();
  if (!rules) throw new Error(SAFETY_ERROR + RULES_MISSING);
  if (!currentPack()) throw new Error(SAFETY_ERROR + PACK_MISSING);
}
async function logFill(task: PublishTask) {
  const now = Date.now();
  await store.update((d) => {
    if (d.publishLog.some((e) => e.taskId === task.id)) return;
    d.publishLog = [...pruneLog(d.publishLog, now), { accountId: task.accountId, platform: task.platform, at: new Date(now).toISOString(), taskId: task.id }];
  });
}
let quittingAfterSessionFlush = false;
const isBlockedScheme = (url: string) =>
  !/^(https?|devtools|about|blob|data|chrome|file):/i.test(url) &&
  !/^(mailto|tel):/i.test(url);
app.on("web-contents-created", (_event, contents) => {
  contents.on("will-frame-navigate", (e) => {
    if (isBlockedScheme(e.url)) e.preventDefault();
  });
  contents.on("will-navigate", (e, url) => {
    if (isBlockedScheme(url)) e.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isBlockedScheme(url)) return { action: "deny" };
    return { action: "allow" };
  });
});
const store = new JsonStore();
const notifier = new Notifier(store, () => win);
let patrolTimer: ReturnType<typeof setTimeout> | undefined;
let patrolRunning = false;
let publishRunning = false;
let scheduleTickImpl: (() => Promise<unknown>) | undefined;
let runningDraftIds = new Set<string>();
let queueRunning = false;
let queueDraining = false;
const publishControl = new PublishControl((state) => win?.webContents.send("publish:state", state));
async function dropDrafts(draftIds: string[]) {
  if (!draftIds.length) return 0;
  const dropping = new Set(draftIds);
  for (const t of store.get().tasks) if (dropping.has(t.draftId)) cancelAutoVerify(t.id);
  const { next, files } = planRemoval(store.get(), draftIds);
  await store.update((d) => {
    d.drafts = next.drafts;
    d.tasks = next.tasks;
    d.notifications = next.notifications;
  });
  await removeFiles(files);
  await writeBrowserLog(`history-pruned drafts=${draftIds.length} files=${files.length}`);
  win?.webContents.send("data:changed");
  return draftIds.length;
}
const pruneHistory = async () => {
  const n = await dropDrafts(expiredFor(store.get(), Date.now(), [...runningDraftIds]));
  await sweepOrphanHotFiles(store.get()).catch(() => 0);
  return n;
};
async function notifyLoginChange(
  accountId: string,
  account: { platform: Platform; name: string; remark?: string },
  previous: LoginStatus | undefined,
  next: LoginStatus,
) {
  const edge = loginTransition(previous, next);
  const who = accountWho(account);
  if (edge === "offline")
    await notifier.notify({
      level: "error",
      kind: "account_offline",
      title: who + " 已掉线",
      message: "请到账号管理重新扫码登录，否则该账号的发布任务会失败。",
      accountId,
    });
  else if (edge === "online")
    await notifier.notify(
      {
        level: "success",
        kind: "account_offline",
        title: who + " 已恢复登录",
        message: "账号登录状态已恢复正常。",
        accountId,
      },
      { system: false },
    );
}
let mpHealthState: MpHealthState | undefined;
async function onMpHealth(h: MpHealthView) {
  const notice = healthNotice(mpHealthState, h);
  if (h.state !== "offline") mpHealthState = h.state;
  win?.webContents.send("mp:health", h);
  if (notice) await notifier.notify({ ...notice, kind: "mp_health" }, notice.level === "success" ? { system: false } : {});
}
function scheduleMpHealth(delay: number) {
  setTimeout(() => {
    void checkMpHealth()
      .then(onMpHealth)
      .catch((e) => writeBrowserLog("mp-health-error " + String(e)))
      .finally(() => scheduleMpHealth(MP_HEALTH_INTERVAL_MS));
  }, delay);
}
const IMAGE_FILE = /\.(jpe?g|png|webp|gif)$/i;
const VIDEO_FILE = /\.(mp4|m4v|mov|webm|mkv)$/i;
const MAX_PREVIEW_BYTES = 512 * 1024 * 1024;
const VIDEO_TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska" };

/** 视频要能拖进度，必须按 Range 分片返回；整段塞进内存既慢又占 */
function videoResponse(file: string, size: number, range: string | null) {
  const type = VIDEO_TYPES[path.extname(file).slice(1).toLowerCase()] || "video/mp4";
  const match = /^bytes=(\d*)-(\d*)$/.exec((range || "").trim());
  if (!match) {
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
      status: 200,
      headers: { "Content-Type": type, "Content-Length": String(size), "Accept-Ranges": "bytes" },
    });
  }
  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!(start >= 0 && start <= end)) return new Response("", { status: 416 });
  return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
    status: 206,
    headers: {
      "Content-Type": type,
      "Content-Length": String(end - start + 1),
      "Content-Range": "bytes " + start + "-" + end + "/" + size,
      "Accept-Ranges": "bytes",
    },
  });
}

function registerImageProtocol() {
  protocol.handle(FP_SCHEME, async (req) => {
    const raw = pathFromSrc(req.url);
    if (!raw || !path.isAbsolute(raw)) return new Response("", { status: 404 });
    if (VIDEO_FILE.test(raw)) {
      const stat = await fs.stat(raw).catch(() => undefined);
      if (!stat?.isFile() || stat.size > MAX_PREVIEW_BYTES) return new Response("", { status: 404 });
      return videoResponse(raw, stat.size, req.headers.get("range"));
    }
    if (!IMAGE_FILE.test(raw)) return new Response("", { status: 404 });
    const stat = await fs.stat(raw).catch(() => undefined);
    if (!stat?.isFile() || stat.size > MAX_THUMB_BYTES) return new Response("", { status: 404 });
    return net.fetch(pathToFileURL(raw).href);
  });
}
async function runLoginPatrol(manual = false) {
  if (patrolRunning || !browsers) return { checked: 0, offline: 0, skipped: true };
  if (publishRunning && !manual) return { checked: 0, offline: 0, skipped: true };
  patrolRunning = true;
  let checked = 0,
    done = 0;
  const accounts = store.get().accounts;
  const probe = async (account: Account) => {
    if (manual) win?.webContents.send("patrol:progress", { done, total: accounts.length, accountId: account.id, state: "checking" });
    const result = await browsers?.probeLogin(account);
    if (result) {
      checked++;
      await browsers?.reportLogin(account.id, result.loggedIn ? "logged_in" : "logged_out");
    }
    done++;
    const state = result ? (result.loggedIn ? "online" : "offline") : "unknown";
    if (manual) win?.webContents.send("patrol:progress", { done, total: accounts.length, accountId: account.id, state });
  };
  try {
    if (manual) {
      const queues = groupByPlatform(accounts);
      let next = 0;
      const lane = async () => {
        for (let q = queues[next++]; q; q = queues[next++])
          for (const [index, account] of q.entries()) {
            if (index > 0) await sleep(MANUAL_PATROL_SAME_PLATFORM_GAP_MS);
            await probe(account);
          }
      };
      win?.webContents.send("patrol:progress", { done, total: accounts.length });
      await Promise.all(Array.from({ length: publishRunning ? 1 : MANUAL_PATROL_LANES }, lane));
    } else
      for (const [index, account] of accounts.entries()) {
        if (index > 0) await sleep(LOGIN_PATROL_ACCOUNT_GAP_MS);
        await probe(account);
      }
  } finally {
    patrolRunning = false;
  }
  const offline = store.get().accounts.filter((a) => a.loginStatus === "logged_out").length;
  return { checked, offline, skipped: false };
}
function scheduleLoginPatrol(delay = LOGIN_PATROL_FIRST_DELAY_MS) {
  if (patrolTimer) clearTimeout(patrolTimer);
  patrolTimer = setTimeout(async () => {
    await runLoginPatrol().catch((error) =>
      writeBrowserLog("login-patrol-error " + String(error)),
    );
    scheduleLoginPatrol(LOGIN_PATROL_INTERVAL_MS);
  }, delay);
}
const MAX_OVERRIDE_TEXT = 20000;
const MAX_THUMB_BYTES = 15 * 1024 * 1024;
const THUMB_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
function sanitizeOverrides(value: unknown): ContentOverrides | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: ContentOverrides = {};
  for (const [platform, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!(platform in platformMap) || !raw || typeof raw !== "object") continue;
    const src = raw as Record<string, unknown>;
    const content: PlatformContent = {};
    if (typeof src.title === "string") content.title = src.title.slice(0, MAX_OVERRIDE_TEXT);
    if (typeof src.description === "string")
      content.description = src.description.slice(0, MAX_OVERRIDE_TEXT);
    if (Array.isArray(src.topics))
      content.topics = src.topics.filter((t): t is string => typeof t === "string").slice(0, 50);
    if (typeof src.coverPath === "string") content.coverPath = src.coverPath;
    if (typeof src.mediaPath === "string" && path.isAbsolute(src.mediaPath)) content.mediaPath = src.mediaPath;
    if (typeof src.question === "string" && src.question.trim()) content.question = src.question.trim().slice(0, 300);
    if (typeof src.zone === "string" && src.zone.trim()) content.zone = src.zone.trim().slice(0, 20);
    if (Object.keys(content).length) result[platform as Platform] = content;
  }
  return Object.keys(result).length ? result : undefined;
}
async function withVideoCovers(overrides: ContentOverrides | undefined): Promise<ContentOverrides | undefined> {
  if (!overrides) return overrides;
  const entries = await Promise.all(
    Object.entries(overrides).map(async ([platform, own]) => {
      if (!own?.mediaPath || own.coverPath) return [platform, own] as const;
      const cover = await extractVideoCover(own.mediaPath).then((r) => r.path).catch(() => undefined);
      return [platform, cover ? { ...own, coverPath: cover } : own] as const;
    }),
  );
  return Object.fromEntries(entries) as ContentOverrides;
}
async function notifyTask(taskId: string) {
  const data = store.get();
  const task = data.tasks.find((t) => t.id === taskId);
  const account = data.accounts.find((a) => a.id === task?.accountId);
  if (!task || !account) return;
  const input = taskNotification(
    task.status,
    platformMap[account.platform].name,
    accountLabel(account),
    task.title,
    task.message,
  );
  if (!input) return;
  const notice = { ...input, accountId: account.id, taskId: task.id };
  if (repeatsUnreadNotice(data, notice)) return;
  await notifier.notify(notice);
}
const AUTO_VERIFY_DELAYS_MS = [20_000, 120_000, 300_000, 600_000, 1_200_000, 1_800_000];
const AUTO_SUBMIT_VERIFY_DELAY_MS = 8000;
const NAV_CONFIRMS_PUBLISH: Platform[] = ["qqmedia"];
const VIDEO_TASK_LIMIT_MS = 12 * 60000;
const IMAGE_TASK_LIMIT_MS = 5 * 60000;
const verifyTimers = new Map<string, ReturnType<typeof setTimeout>>();
const verifying = new Set<string>();
const overdueTasks = new Set<string>();
async function verifyTask(id: string, manual: boolean): Promise<{ ok: boolean; reason?: string }> {
  const data = store.get(),
    task = data.tasks.find((x) => x.id === id),
    account = data.accounts.find((x) => x.id === task?.accountId),
    draft = data.drafts.find((x) => x.id === task?.draftId);
  if (!task || !account || !draft || !browsers) {
    if (manual) throw new Error("任务或账号不存在");
    return { ok: false, reason: "任务或账号不存在" };
  }
  const auditable = manual && account.platform === "xiaohongshu";
  if (task.status === "success" && !auditPending.has(id) && !auditable) return { ok: true };
  if (verifying.has(id)) return { ok: false, reason: "正在检查中" };
  verifying.add(id);
  try {
    const content = contentFor(draft, account.platform);
    const title = account.platform === "weixin" && draft.type === "video" ? weixinVideoTitle(content.title, content.description) : content.title;
    const alt = account.platform === "weixin" ? [content.description] : [];
    const result = await browsers.checkPublished(account, title, alt);
    if (result.ok && result.audit?.state === "rejected") {
      cancelAutoVerify(id);
      await store.update((d) => {
        const t = d.tasks.find((x) => x.id === id);
        if (t) Object.assign(t, { status: "failed", message: "已发出但平台审核没通过（被限流）：" + result.audit!.reason.replace(/[。.]+$/, "") + "。到平台后台「笔记管理」修改或删除这条。", updatedAt: new Date().toISOString() });
        d.publishLog = dropTaskLog(d.publishLog, id);
      });
      await notifyTask(id);
      win?.webContents.send("data:changed");
      return { ok: false, reason: result.audit.reason };
    }
    if (result.ok && result.audit?.state === "reviewing") {
      if (manual) throw new Error("后台已找到这条，平台还在审核中，审核完再查");
      return { ok: false, reason: "平台审核中" };
    }
    if (result.ok) {
      cancelAutoVerify(id);
      const recheck = auditPending.has(id);
      auditPending.delete(id);
      if (recheck) return { ok: true };
      if (account.platform === "xiaohongshu") scheduleAuditRecheck(id);
      let dropped = 0;
      await store.update((d) => {
        const t = d.tasks.find((x) => x.id === id);
        if (t)
          Object.assign(t, {
            status: "success",
            message: manual ? "后台已找到该作品，发布成功" : "已自动确认：后台找到该作品，发布成功",
            ...(/^https?:\/\//i.test(result.url) ? { publishedUrl: result.url } : {}),
            updatedAt: new Date().toISOString(),
          });
        dropped = dropTaskReminders(d, id);
      });
      await logFill(task);
      if (dropped) win?.webContents.send("data:changed");
      await notifyTask(id);
      await pruneHistory();
    } else if (manual)
      await notifier.notify(
        {
          level: "info",
          kind: "check_result",
          title: accountWho(account) + " 暂未找到已发布作品",
          message: (result.reason || "作品管理里没有该标题") + "。平台审核中或还没点发布时属正常，稍后可再查。",
          accountId: account.id,
          taskId: id,
        },
        { system: false },
      );
    win?.webContents.send("data:changed");
    return { ok: result.ok, reason: result.reason };
  } finally {
    verifying.delete(id);
  }
}
async function giveUpAutoVerify(id: string) {
  const task = store.get().tasks.find((t) => t.id === id);
  if (task?.status !== "manual_required" || !/^已自动点击发布/.test(task.message)) return;
  await store.update((d) => {
    const t = d.tasks.find((x) => x.id === id);
    if (t) Object.assign(t, { message: "自动发布未确认：已点过发布，但平台后台一直没查到这条。请点「打开发布页」看是否被验证或报错拦下，发出后点「检查是否已发布」。", updatedAt: new Date().toISOString() });
  });
  win?.webContents.send("data:changed");
  await notifyTask(id);
}
function cancelAutoVerify(id: string) {
  const timer = verifyTimers.get(id);
  if (timer) clearTimeout(timer);
  verifyTimers.delete(id);
}
const AUDIT_RECHECK_MS = 15 * 60_000;
const auditPending = new Set<string>();
function scheduleAuditRecheck(id: string) {
  setTimeout(() => {
    if (store.get().tasks.find((t) => t.id === id)?.status !== "success") return;
    auditPending.add(id);
    void verifyTask(id, false)
      .catch((e) => writeBrowserLog("audit-recheck-error task=" + id + " err=" + String(e)))
      .finally(() => auditPending.delete(id));
  }, AUDIT_RECHECK_MS);
}
function scheduleAutoVerify(id: string, attempt = 0) {
  cancelAutoVerify(id);
  if (attempt >= AUTO_VERIFY_DELAYS_MS.length) {
    void giveUpAutoVerify(id);
    return;
  }
  verifyTimers.set(
    id,
    setTimeout(async () => {
      verifyTimers.delete(id);
      if (store.get().tasks.find((t) => t.id === id)?.status !== "manual_required") return;
      const r = await verifyTask(id, false).catch((e) => {
        writeBrowserLog("auto-verify-error task=" + id + " err=" + String(e));
        return { ok: false };
      });
      if (!r.ok) scheduleAutoVerify(id, attempt + 1);
    }, AUTO_VERIFY_DELAYS_MS[attempt]),
  );
}
async function dismissTasks(match: (t: PublishTask) => boolean) {
  await store.update((d) => {
    for (const t of d.tasks)
      if (t.status === "manual_required" && match(t)) {
        cancelAutoVerify(t.id);
        Object.assign(t, { status: "dismissed", message: "已忽略，不再提醒。需要时可在发布记录里重新打开发布页。", updatedAt: new Date().toISOString() });
      }
    d.publishLog = dropDismissedLog(d.publishLog, d.tasks);
  });
  await pruneHistory();
}
async function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: "#eef1f0",
    title: "浪叉多平台发布助手",
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(dir, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  attachWindowDiagnostics(win);
  browsers = new BrowserManager(win, async (id, update) => {
    let changed = false,
      previous: LoginStatus | undefined,
      snapshot: { platform: Platform; name: string; remark?: string } | undefined;
    await store.update((d) => {
      const account = d.accounts.find((x) => x.id === id);
      if (!account) return;
      previous = account.loginStatus;
      changed = Object.entries(update).some(
        ([key, value]) => account[key as keyof typeof account] !== value,
      );
      if (changed) Object.assign(account, update);
      snapshot = { platform: account.platform, name: account.name, remark: account.remark };
    });
    if (changed) win?.webContents.send("data:changed");
    if (update.loginStatus && snapshot)
      await notifyLoginChange(id, snapshot, previous, update.loginStatus);
  }, envs);
  scheduleLoginPatrol();
  scheduleEnvPatrol({ envs, notifier, accounts: () => store.get().accounts, changed: () => win?.webContents.send("env:changed") });
  if (process.env.ELECTRON_RENDERER_URL)
    await win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else await win.loadFile(path.join(dir, "../../dist/index.html"));
  win.on("close", (event) => {
    if (!composerDirty || closeConfirmed || !win) return;
    event.preventDefault();
    win.webContents.send("app:close-request");
  });
  win.on("closed", () => {
    if (process.platform === "darwin") {
      void browsers?.destroy();
      browsers = null;
    }
    win = null;
  });
}
function ipc() {
  ipcMain.handle("data:get", () => store.get());
  const envDeps = { envs, notifier, accounts: () => store.get().accounts, changed: () => win?.webContents.send("env:changed") };
  registerEnvIpc({ envs, accounts: envDeps.accounts, changed: () => { envDeps.changed(); void reviewAlerts(envDeps).catch((e) => writeBrowserLog("env-alert-error " + String(e))); }, progress: (p) => win?.webContents.send("env:progress", p) });
  ipcMain.handle("data:recovery", () => store.getRecovery());
  ipcMain.handle("browser:close", (_e, id: string) => browsers?.close(id));
  ipcMain.handle("account:add", (_e, input: AccountInput) => {
    const { tier, limit } = license.current();
    if (tier === "none") throw new Error(QUOTA_ERROR + "还没有激活授权。激活卡密后才能使用全部功能（添加账号、一键填写和发布、公众号、采集导入）。");
    if (!canAddAccount(store.get().accounts, input.platform, limit))
      throw new Error(QUOTA_ERROR + "当前是" + TIER_LABELS[tier] + "，每个平台最多 " + limit + " 个账号，" + platformMap[input.platform].name + "已经满了。请升级授权后再添加。");
    return store.update((d) => {
      d.accounts.push({
        id: randomUUID(),
        platform: input.platform,
        name: platformMap[input.platform].name + "账号",
        loginStatus: "logged_out",
        createdAt: new Date().toISOString(),
      });
    });
  });
  ipcMain.handle("account:update", (_e, id: string, patch: AccountPatch) =>
    store.update((d) => {
      const account = d.accounts.find((x) => x.id === id);
      if (!account) throw new Error("账号不存在");
      if (patch && "remark" in patch) account.remark = normalizeRemark(patch.remark) || undefined;
    }),
  );
  ipcMain.handle("settings:update", (_e, patch: unknown) =>
    store.update((d) => {
      d.settings = normalizeSettings({ ...d.settings, ...(patch && typeof patch === "object" ? patch : {}) });
    }).then(async () => {
      await pruneHistory();
      return store.get();
    }),
  );
  const licenseView = () => ({ ...license.current(), machine: license.machineCode(), over: quotaOverflow(store.get().accounts, license.current().limit) });
  ipcMain.handle("license:get", () => licenseView());
  const licenseChanged = () => {
    const view = licenseView();
    win?.webContents.send("license:changed", view);
    return view;
  };
  const assertFeature = (feature: LicenseFeature) => {
    if (!hasFeature(license.current(), feature)) throw new Error(FEATURE_ERROR + "「" + FEATURE_LABELS[feature] + "」是扩展功能，需要先在「设置 → 系统设置 → 授权」里输入插件卡密激活。");
  };
  registerGrabIpc({
    win: () => win,
    getData: () => store.get(),
    update: (fn) => store.update(fn),
    rules: () => license.safetyRules(),
    onHealth: (h) => void onMpHealth(h),
    assertFeature,
    assertLicensed: () => {
      if (license.current().tier === "none") throw new Error(QUOTA_ERROR + "还没有激活授权。激活卡密后才能使用全部功能（添加账号、一键填写和发布、公众号、采集导入）。");
    },
  });
  if (!app.isPackaged) ipcMain.handle("dev:log", (_e, n: unknown) => readBrowserLog(typeof n === "number" ? n : 200));
  ipcMain.handle("net:ip", (_e, force: unknown) => lookupIp(force === true));
  registerAi(() => win ?? undefined);
  registerImageAi();
  registerMiaobi({
    win: () => win,
    assertLicensed: () => {
      if (license.current().tier === "none") throw new Error(QUOTA_ERROR + "还没有激活授权。激活卡密后才能使用全部功能（添加账号、一键填写和发布、公众号、采集导入）。");
    },
  });
  registerGen(assertFeature);
  registerHot({
    getAccounts: () => store.get().accounts,
    browsers: () => browsers ?? undefined,
    assertFeature: () => assertFeature(FEATURE_HOT),
    rules: () => license.safetyRules(),
  });
  registerLeads({
    getWindow: () => win ?? undefined,
    getData: () => store.get(),
    browsers: () => browsers ?? undefined,
    assertLicensed: () => {
      if (license.current().tier === "none") throw new Error(QUOTA_ERROR + "还没有激活授权。激活卡密后才能使用全部功能（添加账号、一键填写和发布、公众号、采集导入）。");
    },
    assertFeature: () => assertFeature(FEATURE_HOT),
  });
  ipcMain.handle("safety:rules", () => ({ rules: license.safetyRules() ?? null, ...license.rulesInfo() }));
  ipcMain.handle("license:activate", async (_e, key: unknown) => {
    if (typeof key !== "string") throw new Error("卡密格式不对");
    await license.activate(key);
    await license.refreshRules(true);
    return licenseChanged();
  });
  ipcMain.handle("license:addon", async (_e, key: unknown) => {
    if (typeof key !== "string") throw new Error("插件卡密格式不对");
    await license.activateAddon(key);
    return licenseChanged();
  });
  ipcMain.handle("license:refresh", async () => {
    await license.refresh(true);
    await license.refreshRules(true);
    return licenseChanged();
  });
  ipcMain.handle("license:unbind", async () => {
    if (publishControl.current !== "idle") throw new Error("正在填写或发布，等这一批结束后再解绑");
    await license.unbind();
    return licenseChanged();
  });
  ipcMain.handle("app:copy-text", (_e, raw: unknown) => {
    if (typeof raw !== "string" || !raw || raw.length > COPY_MAX_CHARS) throw new Error("没有可复制的内容");
    clipboard.writeText(raw);
    return true;
  });
  ipcMain.handle("app:info", async (_e, force: unknown) => appInfoView(app.getVersion(), await license.appInfo(force === true)));
  ipcMain.handle("app:open-link", async (_e, key: unknown) => {
    if (!APP_LINK_KEYS.includes(key as AppLinkKey)) throw new Error("未知链接");
    const url = (await license.appInfo())[key as AppLinkKey];
    if (!url) throw new Error("链接还没配置");
    await shell.openExternal(url);
  });
  ipcMain.handle("app:open-url", async (_e, raw: unknown) => {
    const url = typeof raw === "string" ? raw.trim() : "";
    const info = await license.appInfo();
    const known = [...(info.promos ?? DEFAULT_PROMOS).map((p) => p.url), ...DEFAULT_ENV_PROMOS.map((p) => p.url), ...(info.notices ?? []).map((n) => n.url)].filter(Boolean);
    if (!known.includes(url) || !/^https:\/\//i.test(url)) throw new Error("这个链接不能打开");
    await shell.openExternal(url);
  });
  ipcMain.handle("cache:size",() => browserCacheBytes(store.get().accounts.map((a) => a.id)));
  ipcMain.handle("cache:clear", async () => {
    if (publishControl.current !== "idle") throw new Error("正在填写或发布，等这一批结束后再清理");
    return clearBrowserCache(store.get().accounts.map((a) => a.id));
  });
  ipcMain.handle("history:clear", async () => {
    const data = store.get();
    const removed = await dropDrafts(data.drafts.filter((d) => !runningDraftIds.has(d.id)).map((d) => d.id));
    return { removed, data: store.get() };
  });
  ipcMain.handle("history:remove", async (_e, ids: unknown) => {
    const wanted = new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : []);
    const draftIds = store.get().drafts.filter((d) => wanted.has(d.id) && !runningDraftIds.has(d.id)).map((d) => d.id);
    const removed = await dropDrafts(draftIds);
    return { removed, data: store.get() };
  });
  ipcMain.handle("account:remove", async (_e, id: string) => {
    await browsers?.close(id);
    await browsers?.wipeAccountSession(id);
    await envs.forget(id);
    for (const t of store.get().tasks) if (t.accountId === id) cancelAutoVerify(t.id);
    await store.update((d) => {
      const gone = new Set(d.tasks.filter((x) => x.accountId === id).map((x) => x.id));
      d.accounts = d.accounts.filter((x) => x.id !== id);
      d.tasks = d.tasks.filter((x) => x.accountId !== id);
      d.notifications = d.notifications.filter((n) => n.accountId !== id && !(n.taskId && gone.has(n.taskId)));
      for (const type of ["video", "image_text"] as const) {
        d.accountSelections[type] = (d.accountSelections[type] || []).filter(
          (accountId) => accountId !== id,
        );
      }
    });
    const empty = store.get().drafts.filter((x) => !runningDraftIds.has(x.id) && !store.get().tasks.some((t) => t.draftId === x.id)).map((x) => x.id);
    await dropDrafts(empty);
    return store.get();
  });
  ipcMain.handle(
    "browser:show",
    async (_e, id: string, target: "home" | "publish" | "reveal" = "home") => {
      const a = store.get().accounts.find((x) => x.id === id);
      if (!a) throw new Error("账号不存在");
      await browsers?.show(a, target);
    },
  );
  ipcMain.handle("browser:hide", () => browsers?.hide());
  ipcMain.handle("browser:bounds", (_e, b: BrowserBounds) =>
    browsers?.setBounds(b),
  );
  ipcMain.handle(
    "browser:navigate",
    (_e, a: "back" | "forward" | "reload" | "home", id: string) =>
      browsers?.navigate(
        a,
        store.get().accounts.find((x) => x.id === id),
      ),
  );
  ipcMain.handle("video:cover", async (_e, videoPath: string) => {
    try {
      return { ok: true, ...(await extractVideoCover(videoPath)) };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });
  ipcMain.handle(
    "file:pick",
    async (_e, kind: "video" | "images" | "cover") => {
      if (!win) return [];
      const r = await dialog.showOpenDialog(win, {
        properties:
          kind === "images" ? ["openFile", "multiSelections"] : ["openFile"],
        filters:
          kind === "video"
            ? [{ name: "视频", extensions: ["mp4", "mov", "mkv", "webm"] }]
            : [{ name: "图片", extensions: ["jpg", "jpeg", "png", "webp"] }],
      });
      if (r.canceled) return [];
      return r.filePaths;
    },
  );
  ipcMain.handle("file:thumb", async (_e, filePath: unknown) => {
    if (typeof filePath !== "string" || !path.isAbsolute(filePath)) return "";
    const ext = path.extname(filePath).toLowerCase();
    const mime = THUMB_MIME[ext];
    if (!mime) return "";
    const stat = await fs.stat(filePath).catch(() => undefined);
    if (!stat?.isFile() || stat.size > MAX_THUMB_BYTES) return "";
    const bytes = await fs.readFile(filePath);
    return "data:" + mime + ";base64," + bytes.toString("base64");
  });
  ipcMain.handle("draft:save", async (_e, id: unknown, raw: unknown) => {
    const input = parseDraftInput(raw);
    if (!input) throw new Error("草稿数据无效");
    const draftId = typeof id === "string" && id ? id : randomUUID();
    const data = await store.update((d) => {
      d.savedDrafts = upsertDraft(d.savedDrafts, input, draftId, new Date().toISOString());
    });
    win?.webContents.send("data:changed");
    return { id: draftId, data };
  });
  ipcMain.handle("draft:remove", async (_e, id: unknown) => {
    const data = await store.update((d) => {
      d.savedDrafts = d.savedDrafts.filter((x) => x.id !== id);
    });
    win?.webContents.send("data:changed");
    void sweepOrphanHotFiles(data).catch(() => 0);
    return data;
  });
  ipcMain.handle("draft:remove-many", async (_e, raw: unknown) => {
    const ids = new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
    if (!ids.size) throw new Error("没有选中草稿");
    let removed = 0;
    const data = await store.update((d) => {
      const before = d.savedDrafts.length;
      d.savedDrafts = d.savedDrafts.filter((x) => !ids.has(x.id));
      removed = before - d.savedDrafts.length;
    });
    win?.webContents.send("data:changed");
    void sweepOrphanHotFiles(data).catch(() => 0);
    return { removed, data };
  });
  const createPublish = async (draft: Omit<PublishDraft, "id" | "createdAt">) => {
      assertQuota();
      const source = parseSource(draft.source);
      draft = { ...draft, source };
      assertSafety(draft);
      if (draft.type === "video" && draft.mediaPaths[0]) {
        try {
          draft.coverPath = (await extractVideoCover(draft.mediaPaths[0])).path;
        } catch {
          draft.coverPath = undefined;
        }
      }
      if (draft.type === "video") draft = { ...draft, overrides: await withVideoCovers(draft.overrides) };
      const now = new Date().toISOString(),
        created = {
          ...draft,
          declaration: isDeclaration(draft.declaration) ? draft.declaration : undefined,
          original: draft.original === true ? true : undefined,
          overrides: sanitizeOverrides(draft.overrides),
          id: randomUUID(),
          createdAt: now,
        };
      return store.update((d) => {
        d.drafts.unshift(created);
        for (const id of created.accountIds) {
          const a = d.accounts.find((x) => x.id === id);
          if (a && supportsType(a.platform, created.type))
            d.tasks.unshift({
              id: randomUUID(),
              draftId: created.id,
              accountId: id,
              platform: a.platform,
              title: contentFor(created, a.platform).title,
              status: "pending",
              message: "等待自动发布",
              createdAt: now,
              updatedAt: now,
            });
        }
      });
  };
  ipcMain.handle("publish:create", (_e, draft: Omit<PublishDraft, "id" | "createdAt">) => createPublish(draft));
  const startPublish = (draftId: string) => startPublishMany([draftId]);
  const startPublishMany = async (draftIds: string[]) => {
    const drafts = draftIds.map((id) => store.get().drafts.find((x) => x.id === id)).filter((d): d is PublishDraft => !!d);
    if (!drafts.length) throw new Error("发布内容不存在");
    assertQuota();
    if (!license.safetyRules()) throw new Error(SAFETY_ERROR + RULES_MISSING);
    if (!currentPack()) throw new Error(SAFETY_ERROR + PACK_MISSING);
    if (publishRunning) {
      if (drafts.every((d) => d.scheduledAt)) return undefined;
      throw new Error("已有一批发布任务在进行中，请等这一批填写完成后再开始下一批（视频和图文分批进行）。");
    }
    const ids = new Set(drafts.map((d) => d.id));
    publishRunning = true;
    runningDraftIds = ids;
    if (!queueRunning) publishControl.start();
    try {
      await runPublishBatch(drafts);
    } finally {
      publishRunning = false;
      runningDraftIds = new Set();
      if (!queueRunning) publishControl.finish();
      if (store.get().tasks.some((t) => ids.has(t.draftId) && t.status === "pending")) {
        await store.update((d) => {
          for (const t of d.tasks)
            if (ids.has(t.draftId) && t.status === "pending")
              Object.assign(t, { status: "failed", message: "这一批已结束，这一条没开始填写。需要时可重新发布。", updatedAt: new Date().toISOString() });
        });
        win?.webContents.send("data:changed");
      }
    }
    for (const d of drafts) startRetryTimer(d.id);
    await pruneHistory();
    return store.get();
  };
  ipcMain.handle("publish:auto", async (_e, draftId: string) => {
    const result = await startPublish(String(draftId));
    return result ?? store.get();
  });
  const publishQueue: string[] = [];
  const waitIdle = async () => {
    while (publishRunning) await sleep(QUEUE_POLL_MS);
  };
  const drainQueue = async () => {
    if (queueRunning || queueDraining) return;
    queueDraining = true;
    await waitIdle();
    queueRunning = true;
    queueDraining = false;
    publishControl.start();
    const ran: PublishDraft[] = [];
    try {
      while (publishQueue.length) {
        if (publishControl.stopped) {
          await failQueued(publishQueue.splice(0));
          break;
        }
        const { group: ids, rest } = takeSameType(publishQueue, (id) => store.get().drafts.find((x) => x.id === id)?.type);
        publishQueue.splice(0, publishQueue.length, ...rest);
        await startPublishMany(ids).catch((e) => writeBrowserLog("queue-error drafts=" + ids.length + " " + String(e).slice(0, 160)));
        for (const id of ids) {
          const d = store.get().drafts.find((x) => x.id === id);
          if (d) ran.push(d);
        }
        win?.webContents.send("data:changed");
      }
    } finally {
      queueRunning = false;
      publishControl.finish();
    }
    await notifyQueueDone(ran);
  };
  const launchRetry = async (draftId: string, manual: boolean) => {
    const n = await retryFailedTasks(draftId, manual);
    if (!n) return 0;
    if (!publishQueue.includes(draftId)) publishQueue.push(draftId);
    void drainQueue();
    return n;
  };
  const failQueued = async (ids: string[]) => {
    const set = new Set(ids);
    await store.update((d) => {
      for (const t of d.tasks)
        if (set.has(t.draftId) && t.status === "pending")
          Object.assign(t, { status: "failed", message: "已手动停止，未填写。需要时可重新发布这一条。", updatedAt: new Date().toISOString() });
    });
    win?.webContents.send("data:changed");
  };
  const notifyQueueDone = async (ran: PublishDraft[]) => {
    if (!ran.length) return;
    const ids = new Set(ran.map((d) => d.id));
    const done = store.get().tasks.filter((t) => ids.has(t.draftId));
    const summary = batchSummary(done, true, (p) => platformMap[p].name);
    await notifier.notify({
      level: summary.failed || summary.needsYou || summary.unfinished ? "warning" : "info",
      kind: "batch_done",
      title: "一键发布结束（" + summary.head + "）：共 " + ids.size + " 篇",
      message: summary.message + (summary.needsYou ? "到通知中心「待你点发布」逐个处理。" : ""),
      taskId: ran[0].id,
    });
  };
  ipcMain.handle("publish:saved", async (_e, ids: unknown) => {
    const wanted = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
    const saved = wanted.map((id) => store.get().savedDrafts.find((d) => d.id === id)).filter((d): d is SavedDraft => !!d && d.mediaPaths.length > 0 && d.accountIds.length > 0 && !!d.title.trim());
    if (!saved.length) throw new Error("选中的草稿缺素材、标题或账号，打开补全后再发布");
    const ordered = [...saved.filter((d) => d.type === "image_text"), ...saved.filter((d) => d.type === "video")];
    const failed: string[] = [];
    for (const d of ordered) {
      try {
        const data = await createPublish(publishInputFromSaved(d));
        publishQueue.push(data.drafts[0].id);
        await store.update((x) => {
          x.savedDrafts = x.savedDrafts.filter((y) => y.id !== d.id);
        });
      } catch (e) {
        failed.push(d.title.slice(0, 20) + "：" + String(e instanceof Error ? e.message : e).slice(0, 80));
      }
    }
    win?.webContents.send("data:changed");
    void drainQueue();
    return { queued: ordered.length - failed.length, skipped: wanted.length - saved.length, failed, data: store.get() };
  });
  ipcMain.handle("publish:saved-at", async (_e, raw: unknown) => {
    const items = Array.isArray(raw) ? raw : [];
    const plan = items
      .map((x) => ({ id: typeof x?.id === "string" ? x.id : "", at: scheduledAtOf(x?.at) }))
      .filter((x): x is { id: string; at: string } => !!x.id && !!x.at && Date.parse(x.at) > Date.now());
    const failed: string[] = [];
    let queued = 0;
    for (const p of plan) {
      const d = store.get().savedDrafts.find((x) => x.id === p.id);
      if (!d || !d.mediaPaths.length || !d.accountIds.length || !d.title.trim()) continue;
      try {
        const data = await createPublish(publishInputFromSaved(d));
        const pid = data.drafts[0].id;
        await store.update((x) => {
          x.savedDrafts = x.savedDrafts.filter((y) => y.id !== d.id);
          const nd = x.drafts.find((y) => y.id === pid);
          if (nd) nd.scheduledAt = p.at;
        });
        queued += 1;
      } catch (e) {
        failed.push(d.title.slice(0, 20) + "：" + String(e instanceof Error ? e.message : e).slice(0, 80));
      }
    }
    win?.webContents.send("data:changed");
    return { queued, skipped: items.length - queued - failed.length, failed, data: store.get() };
  });
  const scheduleTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const startRetryTimer = (draftId: string) => {
    const count = store.get().tasks.filter((t) => t.draftId === draftId && isRetryable(t)).length;
    if (!count) return;
    clearTimeout(retryTimers.get(draftId));
    retryTimers.set(
      draftId,
      setTimeout(async () => {
        retryTimers.delete(draftId);
        const n = await launchRetry(draftId, false).catch((e) => {
          void writeBrowserLog("retry-error " + String(e).slice(0, 160));
          return 0;
        });
        if (n) await writeBrowserLog("retry-start draft=" + draftId + " tasks=" + n);
      }, RETRY_DELAY_MS),
    );
  };

  let scheduleScanBusy = false;
  const scheduleTick = async () => {
    if (scheduleScanBusy || publishRunning) return;
    scheduleScanBusy = true;
    try {
      const data = store.get();
      const batch = dueDrafts(data.drafts, data.tasks, Date.now());
      const due = batch[0];
      if (!due) return;
      const started = new Date().toISOString();
      const ids = new Set(batch.map((x) => x.id));
      await store.update((d) => {
        for (const x of d.drafts) if (ids.has(x.id)) x.scheduleQueuedAt = started;
      });
      await writeBrowserLog("schedule-fire drafts=" + batch.length + " at=" + due.scheduledAt);
      win?.webContents.send("data:changed");
      const r = await startPublishMany([...ids]).catch(async (e) => {
        await writeBrowserLog("schedule-error " + String(e).slice(0, 160));
        await notifier.notify({ level: "error", kind: "publish_failed", title: "定时发布没能开始：" + due.title + (batch.length > 1 ? " 等 " + batch.length + " 条" : ""), message: String(e instanceof Error ? e.message : e).slice(0, 200) });
        return undefined;
      });
      win?.webContents.send("data:changed");
      return r;
    } finally {
      scheduleScanBusy = false;
    }
  };

  scheduleTickImpl = scheduleTick;
  ipcMain.handle("publish:schedule", async (_e, draftId: unknown, raw: unknown) => {
    const id = String(draftId || "");
    const at = raw === null || raw === undefined || raw === "" ? undefined : scheduledAtOf(raw);
    return store.update((d) => {
      const draft = d.drafts.find((x) => x.id === id);
      if (!draft) return;
      if (at) draft.scheduledAt = at;
      else {
        delete draft.scheduledAt;
        delete draft.scheduleQueuedAt;
      }
    });
  });
  ipcMain.handle("publish:missed", () => {
    const data = store.get();
    return missedSchedules(data.drafts, data.tasks, Date.now());
  });
  ipcMain.handle("publish:run-now", async (_e, draftId: unknown) => {
    const id = String(draftId || "");
    await store.update((d) => {
      const x = d.drafts.find((y) => y.id === id);
      if (x) x.scheduledAt = new Date().toISOString();
    });
    return (await scheduleTick()) ?? store.get();
  });
  ipcMain.handle("publish:retry-failed", async (_e, draftId: unknown) => {
    const id = String(draftId || "");
    clearTimeout(retryTimers.get(id));
    retryTimers.delete(id);
    return { retried: await launchRetry(id, true) };
  });
  ipcMain.handle("publish:state", () => publishControl.current);
  ipcMain.handle("publish:pause", () => publishControl.pause());
  ipcMain.handle("publish:resume", () => publishControl.resume());
  ipcMain.handle("publish:stop", () => publishControl.stop());
  async function setWaiting(taskId: string, message: string) {
    await store.update((d) => {
      const current = d.tasks.find((x) => x.id === taskId);
      if (current) Object.assign(current, { message, updatedAt: new Date().toISOString() });
    });
    win?.webContents.send("data:changed");
  }
  async function runWithDeadline(task: PublishTask, draft: PublishDraft) {
    const limit = draft.type === "video" ? VIDEO_TASK_LIMIT_MS : IMAGE_TASK_LIMIT_MS;
    let timer: NodeJS.Timeout | undefined;
    const overdue = new Promise<"overdue">((resolve) => (timer = setTimeout(() => resolve("overdue"), limit)));
    const running = runPublishTask(task, draft).then(() => "done" as const);
    const outcome = await Promise.race([running, overdue]);
    clearTimeout(timer);
    if (outcome === "done") {
      overdueTasks.delete(task.id);
      return;
    }
    overdueTasks.add(task.id);
    void running.catch(() => undefined).finally(() => overdueTasks.delete(task.id));
    const current = store.get().tasks.find((x) => x.id === task.id);
    if (!current || current.status === "success") return;
    const clicked = /^(已自动点击发布|已填好，正在自动点击发布)/.test(current.message || "");
    await store.update((d) => {
      const t = d.tasks.find((x) => x.id === task.id);
      if (t)
        Object.assign(t, {
          status: "manual_required",
          message: clicked
            ? "已自动点击发布，超过 " + limit / 60000 + " 分钟还没确认到，先跳过去发后面的号，后台会继续自动复查。也可以点「检查后台」。"
            : "超过 " + limit / 60000 + " 分钟没完成（停在：" + (current.message || "未知步骤").slice(0, 40) + "），已跳过去发后面的号。请点「打开发布页」看现场。",
          updatedAt: new Date().toISOString(),
        });
    });
    await writeBrowserLog("task-overdue id=" + task.id + " platform=" + task.platform + " clicked=" + clicked);
    if (clicked) scheduleAutoVerify(task.id);
    win?.webContents.send("data:changed");
    await notifyTask(task.id);
  }
  async function recordFailure(taskId: string, extra: string[] = []) {
    const current = store.get().tasks.find((x) => x.id === taskId);
    if (!current) return;
    if (current.status !== "failed" && !/未确认|没查到|暂未查到/.test(current.message || "")) return;
    const got = classifyFailure([current.message || "", ...extra]);
    const prev = current.failure;
    await store.update((d) => {
      const t = d.tasks.find((x) => x.id === taskId);
      if (!t) return;
      t.failure = {
        bucket: got.bucket,
        reason: got.reason,
        detail: (current.message || "").slice(0, 600),
        at: new Date().toISOString(),
        retried: prev?.retried ?? 0,
        ...(prev?.gaveUp ? { gaveUp: true } : {}),
      };
    });
  }

  function ipMovedNote(accountId: string, taskId: string) {
    const env = envs.envOf(accountId);
    if (!env.proxy) return undefined;
    const lastOk = store
      .get()
      .tasks.filter((t) => t.accountId === accountId && t.id !== taskId && t.status === "success")
      .reduce<string | undefined>((m, t) => (!m || t.updatedAt > m ? t.updatedAt : m), undefined);
    const moved = ipSinceLastPublish(env.health, lastOk, env.exit?.ip);
    return moved ? "这个号的出口 IP 跟上次发布时不一样（" + moved.from + " → " + moved.to + "），平台可能把它当成异地登录，要求短信或安全验证。代理尽量用固定 IP 的，家宽拨号换 IP 后先在发布页手动验证一次" : undefined;
  }

  async function runPublishTask(task: PublishTask, draft: PublishDraft) {
    const account = store.get().accounts.find((x) => x.id === task.accountId);
    if (!account || !browsers) return;
    await setWaiting(task.id, "正在开始填写");
    const progress = async (status: TaskStatus, message: string) => {
      if (overdueTasks.has(task.id)) return;
      await store.update((d) => {
        const current = d.tasks.find((x) => x.id === task.id);
        if (current) Object.assign(current, { status, message, updatedAt: new Date().toISOString() });
      });
      win?.webContents.send("data:changed");
    };
    let filled = false;
    const checked = (await preflightEnv(envs, account, store.get().accounts).catch((e) => [{ level: "warn" as const, text: "检查账号环境出错：" + String(e) }])).map((i) => i.text);
    void reviewAlerts(envDeps).catch((e) => writeBrowserLog("env-alert-error " + String(e)));
    const moved = ipMovedNote(account.id, task.id);
    const envNotes = moved ? [...checked, moved] : checked;
    const envTail = envNotes.length ? "（账号环境提醒：" + envNotes.join("；") + "）" : "";
    const proxyDown = envNotes.some((x) => x.includes("代理连不上"));
    try {
      const result = await browsers.autoPublish(account, draft, progress, task.id);
      await progress(result.status, result.status === "failed" ? failureMessage(result.message, proxyDown) + envTail : result.message);
      filled = result.status === "manual_required" && !/登录已失效|未就绪|未定位|出错|未生效|有误|未找到/.test(result.message);
    } catch (error) {
      await progress("failed", failureMessage("自动发布任务异常：" + (error instanceof Error ? error.message : String(error))));
    }
    await saveTaskSnapshot(task.id, account.id);
    if (filled && draft.autoSubmit && canAutoSubmit(account.platform, draft.type) && !overdueTasks.has(task.id)) {
      await progress("publishing", "已填好，正在自动点击发布");
      const submitted = await browsers.submit(account, draft.type).catch((e) => ({ ok: false, reason: String(e) }));
      if (!submitted.ok && "captcha" in submitted && submitted.captcha) {
        await progress("manual_required", "自动发布未完成：" + submitted.reason + "。请点「打开发布页」完成验证，验证通过后如果页面没自动发出，再点一次「发布」；发出后会自动确认。" + (moved ? "（可能原因：" + moved + "）" : ""));
        scheduleAutoVerify(task.id);
      } else if (!submitted.ok) await progress("manual_required", "自动发布未完成：" + submitted.reason + "。内容已填好，请检查后手动点发布。");
      else if ("settled" in submitted && submitted.settled === false && NAV_CONFIRMS_PUBLISH.includes(account.platform)) {
        await progress("manual_required", "点了「发布」后页面没有跳转，可能没真正发出去。请点「打开发布页」看是否有未填项或验证拦截，确认后手动点发布。");
      } else {
        await progress("manual_required", "已自动点击发布，正在到平台后台确认");
        await sleep(AUTO_SUBMIT_VERIFY_DELAY_MS);
        const verified = await verifyTask(task.id, false).catch(() => ({ ok: false }));
        if (!verified.ok) {
          await progress("manual_required", "已自动点击发布，平台后台暂未查到（可能在审核中），稍后会自动再查");
          scheduleAutoVerify(task.id);
        }
      }
    }
    const final = store.get().tasks.find((x) => x.id === task.id);
    if (final && final.status !== "failed") await logFill(task);
    if (!overdueTasks.has(task.id)) {
      await recordFailure(task.id);
      await notifyTask(task.id);
    }
  }

  async function retryFailedTasks(draftId: string, manual: boolean) {
    const current = store.get().drafts.find((x) => x.id === draftId);
    if (!current) return 0;
    const retryable = store
      .get()
      .tasks.filter((t) => t.draftId === draftId && (manual ? canRetryNow(t) : isRetryable(t)))
      .map((t) => t.id);
    if (!retryable.length) return 0;
    const waiting = queueRunning || publishRunning ? "，排在当前这批后面" : "";
    await store.update((d) => {
      for (const t of d.tasks)
        if (retryable.includes(t.id)) {
          const message = manual ? "重新发布：等待开始填写" + waiting : "第一次没成功（" + (t.failure?.reason || "失败") + "），自动重试一次" + waiting;
          Object.assign(t, { status: "pending", message, updatedAt: new Date().toISOString() });
          if (t.failure && !manual) t.failure = { ...t.failure, retried: t.failure.retried + 1 };
        }
    });
    win?.webContents.send("data:changed");
    return retryable.length;
  }

  async function saveTaskSnapshot(taskId: string, accountId: string) {
    const file = path.join(app.getPath("userData"), "task-artifacts", "snap-" + taskId + ".jpg");
    const saved = await browsers?.saveSnapshot(accountId, file).catch((error) => {
      void writeBrowserLog(`snapshot-failed task=${taskId} error=${String(error)}`);
      return false;
    });
    if (!saved) return;
    await store.update((d) => {
      const t = d.tasks.find((x) => x.id === taskId);
      if (t) t.snapshotPath = file;
    });
    win?.webContents.send("data:changed");
  }
  async function waitForTurn(task: PublishTask, ms: number, reason: WaitReason, shown: Set<string>) {
    const minutes = ms >= 120000 ? "约 " + Math.round(ms / 60000) + " 分钟" : "约 " + Math.max(1, Math.round(ms / 1000)) + " 秒";
    if (reason === "same-platform") await setWaiting(task.id, "同平台账号错开：" + minutes + "后开始填写");
    if (reason === "slot" && !shown.has(task.id)) {
      shown.add(task.id);
      await setWaiting(task.id, "排队中：同时填写的账号已满，有空位后开始");
    }
    let wasPaused = false;
    const go = await publishControl.wait(ms, sleep, async () => {
      wasPaused = true;
      await setWaiting(task.id, "已暂停：点「继续」后开始填写");
    });
    if (go && wasPaused) await setWaiting(task.id, "已继续，等待开始填写");
    return go;
  }
  async function runPublishBatch(drafts: PublishDraft[]) {
    const draft = drafts[0];
    const draftId = draft.id;
    const byId = new Map(drafts.map((d) => [d.id, d]));
    const tasks = interleaveByPlatform(drafts.flatMap((d) => store.get().tasks.filter((x) => x.draftId === d.id && x.status !== "success").reverse()));
    const settings = () => store.get().settings;
    const shown = new Set<string>();
    const isVideo = drafts.some((d) => d.type === "video");
    const queue = await runScheduled(tasks, {
      limit: () => (isVideo ? settings().videoConcurrency : settings().imageConcurrency),
      samePlatformGapMs: () => effectiveGapMin(license.safetyRules()?.pacing, settings().samePlatformGapMin) * 60000,
      now: Date.now,
      wait: (task, ms, reason) => waitForTurn(task, ms, reason, shown),
      run: (task) => runWithDeadline(task, byId.get(task.draftId) ?? draft),
    });
    if (queue.length) {
      const stoppedIds = new Set(queue.map((t) => t.id));
      await store.update((d) => {
        for (const t of d.tasks)
          if (stoppedIds.has(t.id) && t.status === "pending")
            Object.assign(t, { status: "failed", message: "已手动停止，未填写。需要时可重新发布这一条。", updatedAt: new Date().toISOString() });
      });
      win?.webContents.send("data:changed");
    }
    if (queueRunning) return;
    const done = store.get().tasks.filter((t) => t.draftId === draftId);
    const summary = batchSummary(done, !!draft.autoSubmit, (p) => platformMap[p].name);
    await notifier.notify({
      level: summary.failed || (draft.autoSubmit && summary.needsYou) ? "warning" : "info",
      kind: "batch_done",
      title: (draft.type === "video" ? "视频" : "图文") + (queue.length ? "批次已停止" : draft.autoSubmit ? "自动发布结束" : "批次填写完成") + (draft.autoSubmit ? "（" + summary.head + "）" : "") + "：" + draft.title,
      message: summary.message + (queue.length ? "其中 " + queue.length + " 个因手动停止未填写。" : "") + (summary.needsYou && draft.autoSubmit ? "到通知中心「待你点发布」逐个处理。" : ""),
      taskId: draftId,
    });
  }
  ipcMain.handle("task:open", async (_e, id: string) => {
    const data = store.get(),
      task = data.tasks.find((x) => x.id === id),
      account = data.accounts.find((x) => x.id === task?.accountId);
    if (!task || !account) throw new Error("任务或账号不存在");
    const watch = () => {
      cancelAutoVerify(id);
      browsers?.watchLeave(account.id, () => {
        if (store.get().tasks.find((t) => t.id === id)?.status === "manual_required") scheduleAutoVerify(id);
      });
    };
    if (browsers?.hasView(account.id)) {
      const type = data.drafts.find((x) => x.id === task.draftId)?.type || "video";
      await browsers.returnToPublish(account, type);
      watch();
      void browsers.healImages(account).catch(() => 0);
      return store.update((d) => {
        const t = d.tasks.find((x) => x.id === id);
        if (!t) return;
        t.openedAt = new Date().toISOString();
        if (t.status === "dismissed") Object.assign(t, { status: "manual_required", message: "已重新打开发布页，请检查并完成发布", updatedAt: t.openedAt });
        if (t.status === "failed") Object.assign(t, { status: "manual_required", message: "之前自动填写失败：" + t.message.replace(/。发布页还停在这个账号里.*$/, "") + "。已打开发布页，请按页面现场补齐后手动点发布，发出后会自动确认。", updatedAt: t.openedAt });
      });
    }
    const type = data.drafts.find((x) => x.id === task.draftId)?.type || "video";
    await browsers?.preparePublish(account, type);
    watch();
    return store.update((d) => {
      const t = d.tasks.find((x) => x.id === id);
      if (t)
        Object.assign(t, {
          status: "manual_required",
          message: "官方发布页已打开，请检查并完成发布",
          openedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
    });
  });
  ipcMain.handle("task:preview", async (_e, id: unknown) => {
    const task = store.get().tasks.find((x) => x.id === id);
    if (!task) return { live: "", snapshot: "" };
    const running = ["opening", "uploading", "publishing"].includes(task.status);
    const live = running && browsers ? await browsers.preview(task.accountId) : "";
    let snapshot = "";
    if (!running && task.snapshotPath) {
      const bytes = await fs.readFile(task.snapshotPath).catch(() => undefined);
      if (bytes) snapshot = "data:image/jpeg;base64," + bytes.toString("base64");
    }
    return { live, snapshot };
  });
  ipcMain.handle("task:open-published", async (_e, id: unknown) => {
    const data = store.get(),
      task = data.tasks.find((x) => x.id === id),
      account = data.accounts.find((x) => x.id === task?.accountId);
    if (!task?.publishedUrl || !account || !browsers) throw new Error("没有可打开的作品页");
    await browsers.openUrl(account, task.publishedUrl);
  });
  ipcMain.handle("task:complete", async (_e, id: string) => {
    await store.update((d) => {
      const t = d.tasks.find((x) => x.id === id);
      if (t)
        Object.assign(t, {
          status: "success",
          message: "发布成功（手动标记）",
          updatedAt: new Date().toISOString(),
        });
      dropTaskReminders(d, id);
    });
    const done = store.get().tasks.find((x) => x.id === id);
    if (done && done.status === "success") await logFill(done);
    await pruneHistory();
    return store.get();
  });
  ipcMain.handle("task:check", async (_e, id: string) => {
    const result = await verifyTask(id, true);
    return { ...result, data: store.get() };
  });
  ipcMain.handle("task:dismiss", async (_e, ids: unknown) => {
    const wanted = new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : []);
    await dismissTasks((t) => wanted.has(t.id));
    return store.get();
  });
  ipcMain.handle("task:dismiss-all", async () => {
    await dismissTasks(() => true);
    return store.get();
  });
  ipcMain.handle("notification:read", (_e, ids: string[] | "all") =>
    notifier.markRead(ids === "all" ? "all" : Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : []),
  );
  ipcMain.handle("notification:clear", () => notifier.clearRead());
  ipcMain.handle("account:patrol", async () => {
    const result = await runLoginPatrol(true);
    return { ...result, data: store.get() };
  });
  ipcMain.handle("task:fail", async (_e, id: string, reason: string) => {
    await store.update((d) => {
      const t = d.tasks.find((x) => x.id === id);
      if (t) {
        Object.assign(t, {
          status: "failed",
          message: reason || "发布失败，未填写原因",
          updatedAt: new Date().toISOString(),
        });
        d.publishLog = dropTaskLog(d.publishLog, id);
      }
    });
    await pruneHistory();
    return store.get();
  });
}
const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) app.quit();
else
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
protocol.registerSchemesAsPrivileged([{ scheme: FP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }, tutorialPrivileges]);
app.whenReady().then(async () => {
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]) : null);
  await sealOldLog().catch(() => undefined);
  const recovery = await store.load();
  await sealPlainFiles().catch((e) => writeBrowserLog("seal-files-failed " + String(e)));
  if (recovery.warning) console.warn(recovery.warning);
  const OPEN_STATES = ["pending", "opening", "uploading", "publishing"];
  const waitingSchedule = new Set(store.get().drafts.filter((d) => isScheduled(d) && !d.scheduleQueuedAt).map((d) => d.id));
  const isInterrupted = (t: PublishTask) => OPEN_STATES.includes(t.status) && !(t.status === "pending" && waitingSchedule.has(t.draftId));
  const interrupted = store.get().tasks.filter(isInterrupted).length;
  await store.update((d) => {
    for (const t of d.tasks)
      if (isInterrupted(t))
        Object.assign(t, {
          status: "failed",
          message: t.status === "pending" ? "上次运行被中断（应用已关闭），这一条还没开始填写。需要时可重新发布。" : "上次运行被中断（应用已关闭），未完成填写。可重新发布，或打开发布页手动处理。",
          updatedAt: new Date().toISOString(),
        });
    d.publishLog = dropDismissedLog(repairTodayLog(d.publishLog, d.tasks, Date.now()), d.tasks);
  });
  await pruneHistory();
  await envs.load();
  await license.init();
  registerImageProtocol();
  registerTutorial();
  ipc();
  await createWindow();
  if (interrupted) await notifier.notify({ level: "warning", kind: "publish_failed", title: "上次关闭时还有 " + interrupted + " 条没发完", message: "应用关闭打断了发布，这些已标为失败、不会自动再发。到「发布记录」里点「重新发布」即可。" });
  const refreshAll = async () => {
    const before = JSON.stringify(license.current().features);
    await license.refresh();
    await license.refreshRules();
    if (JSON.stringify(license.current().features) !== before) win?.webContents.send("license:changed", { ...license.current(), machine: license.machineCode(), over: quotaOverflow(store.get().accounts, license.current().limit) });
  };
  void refreshAll();
  void lookupIp();
  scheduleMpHealth(MP_HEALTH_FIRST_DELAY_MS);
  setInterval(() => void refreshAll(), LICENSE_TICK_MS);
  setInterval(() => void scheduleTickImpl?.(), SCHEDULE_CHECK_MS);
  setTimeout(() => void scheduleTickImpl?.(), 12000);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
app.on("before-quit", (event) => {
  if (quittingAfterSessionFlush || !browsers) return;
  event.preventDefault();
  quittingAfterSessionFlush = true;
  void browsers.destroy().finally(async () => {
    await envs.closeAll().catch(() => undefined);
    browsers = null;
    app.quit();
  });
});
ipcMain.handle("app:dirty", (_e, dirty: unknown) => {
  composerDirty = dirty === true;
});
ipcMain.handle("app:close-confirmed", () => {
  closeConfirmed = true;
  win?.close();
});
ipcMain.handle(
  "account:selection",
  (_e, type: "video" | "image_text", accountIds: string[]) =>
    store.update((d) => {
      const valid = new Set(d.accounts.map((account) => account.id));
      d.accountSelections[type] = Array.from(
        new Set(accountIds.filter((id) => valid.has(id))),
      );
    }),
);
