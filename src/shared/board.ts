import type { Account, AppData, Platform, PublishTask } from "./types.ts";
import type { CommentItem } from "./leads.ts";
import type { PacingRules } from "./safety.ts";
import { dailyLimit, usedToday } from "./pacing.ts";
import { isConfirming, needsYou } from "./task-outcome.ts";

export interface AccountCard {
  account: Account;
  used: number;
  limit: number;
  waiting: number;
  running: number;
  last?: PublishTask;
}

const RUNNING: PublishTask["status"][] = ["pending", "opening", "uploading", "publishing"];

export function accountCards(data: Pick<AppData, "accounts" | "tasks" | "publishLog">, rules: PacingRules, now: number, order: Platform[]): AccountCard[] {
  const rank = new Map(order.map((p, i) => [p, i]));
  return data.accounts
    .map((account) => {
      const mine = data.tasks.filter((t) => t.accountId === account.id);
      const last = mine.reduce<PublishTask | undefined>((best, t) => (!best || t.updatedAt > best.updatedAt ? t : best), undefined);
      return {
        account,
        used: usedToday(data.publishLog, account.id, now),
        limit: dailyLimit(rules, account, now),
        waiting: mine.filter(needsYou).length,
        running: mine.filter((t) => RUNNING.includes(t.status) || isConfirming(t)).length,
        last,
      };
    })
    .sort(
      (a, b) =>
        Number(b.account.loginStatus === "logged_out") - Number(a.account.loginStatus === "logged_out") ||
        b.waiting - a.waiting ||
        (rank.get(a.account.platform) ?? 99) - (rank.get(b.account.platform) ?? 99) ||
        a.account.createdAt.localeCompare(b.account.createdAt),
    );
}

export interface QuotaSummary {
  used: number;
  limit: number;
  available: number;
  online: number;
  lost: number;
}

export function quotaSummary(cards: AccountCard[]): QuotaSummary {
  const live = cards.filter((c) => c.account.loginStatus === "logged_in");
  const used = live.reduce((n, c) => n + c.used, 0);
  const limit = live.reduce((n, c) => n + c.limit, 0);
  return { used, limit, available: Math.max(0, limit - used), online: live.length, lost: cards.length - live.length };
}

export type CalendarState = "published" | "scheduled" | "waiting" | "failed" | "running" | "planned";

export interface CalendarItem {
  id: string;
  draftId?: string;
  savedId?: string;
  day: string;
  time: string;
  title: string;
  type: "video" | "image_text";
  state: CalendarState;
  platforms: Platform[];
  done: number;
  total: number;
}

export function dayKey(ms: number) {
  const d = new Date(ms);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
};

function stateOf(tasks: PublishTask[], scheduledAt: string | undefined, now: number): CalendarState {
  if (scheduledAt && Date.parse(scheduledAt) > now && tasks.every((t) => t.status === "pending")) return "scheduled";
  if (tasks.some(needsYou)) return "waiting";
  if (tasks.some((t) => RUNNING.includes(t.status) || isConfirming(t))) return "running";
  if (tasks.length && tasks.every((t) => t.status === "success" || t.status === "dismissed")) return "published";
  if (tasks.some((t) => t.status === "failed")) return "failed";
  return "published";
}

export function calendarItems(data: Pick<AppData, "drafts" | "tasks" | "savedDrafts">, from: number, to: number, now: number): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const d of data.drafts) {
    const at = Date.parse(d.scheduledAt || d.createdAt);
    if (!(at >= from && at < to)) continue;
    const tasks = data.tasks.filter((t) => t.draftId === d.id);
    if (!tasks.length) continue;
    items.push({
      id: "d:" + d.id,
      draftId: d.id,
      day: dayKey(at),
      time: hhmm(at),
      title: d.title,
      type: d.type,
      state: stateOf(tasks, d.scheduledAt, now),
      platforms: [...new Set(tasks.map((t) => t.platform))],
      done: tasks.filter((t) => t.status === "success").length,
      total: tasks.length,
    });
  }
  for (const s of data.savedDrafts) {
    if (!s.scheduledAt) continue;
    const at = Date.parse(s.scheduledAt);
    if (!(at >= from && at < to)) continue;
    items.push({ id: "s:" + s.id, savedId: s.id, day: dayKey(at), time: hhmm(at), title: s.title, type: s.type, state: "planned", platforms: [], done: 0, total: s.accountIds.length });
  }
  return items.sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
}

export function calendarDays(now: number, weeksBefore: number, weeksAfter: number) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const monday = d.getTime() - ((d.getDay() + 6) % 7) * 86_400_000;
  const start = monday - weeksBefore * 7 * 86_400_000;
  const count = (weeksBefore + weeksAfter + 1) * 7;
  return Array.from({ length: count }, (_, i) => {
    const t = new Date(start);
    t.setDate(t.getDate() + i);
    return t.getTime();
  });
}

export type AlertKind = "lost" | "schedule-lost" | "failed" | "waiting" | "comment" | "upcoming" | "dormant" | "full";
export type AlertTone = "bad" | "warn" | "info" | "muted";

export interface BoardAlert {
  key: string;
  kind: AlertKind;
  tone: AlertTone;
  text: string;
  accountId?: string;
  draftId?: string;
  at?: string;
}

const ALERT_RANK: Record<AlertKind, number> = { lost: 0, "schedule-lost": 1, failed: 2, waiting: 3, comment: 4, upcoming: 5, dormant: 6, full: 7 };
const HOUR = 3_600_000;
export const UPCOMING_WINDOW_MS = 2 * HOUR;
export const FAILED_WINDOW_MS = 72 * HOUR;
export const DORMANT_MS = 7 * 24 * HOUR;
export const MUTE_TTL_MS = 24 * HOUR;

export type AlertMutes = Record<string, number>;

export const alertKeys = {
  lost: (accountId: string) => "lost:" + accountId,
  scheduleLost: (draftId: string) => "sl:" + draftId,
  failed: (draftId: string) => "f:" + draftId,
  waiting: (accountId: string) => "w:" + accountId,
  comment: (accountId: string, commentId: string) => "c:" + accountId + ":" + commentId,
  upcoming: (draftId: string) => "up:" + draftId,
  dormant: (accountId: string) => "d:" + accountId,
  full: (accountId: string) => "full:" + accountId,
};

export function mutedSet(mutes: AlertMutes | undefined, now: number): Set<string> {
  const out = new Set<string>();
  for (const [key, at] of Object.entries(mutes || {})) if (now - Number(at) < MUTE_TTL_MS) out.add(key);
  return out;
}

export function visibleAlerts(alerts: BoardAlert[], mutes: AlertMutes | undefined, now: number): BoardAlert[] {
  const muted = mutedSet(mutes, now);
  return muted.size ? alerts.filter((al) => !muted.has(al.key)) : alerts;
}

type AlertData = Pick<AppData, "accounts" | "tasks" | "drafts"> & { comments?: CommentItem[] };
type NameOf = (a: Account) => string;

const latestComment = (list: CommentItem[]) => list.reduce((best, c) => (c.createdAt > best.createdAt ? c : best), list[0]);


function pendingCommentGroups(data: AlertData): Map<string, CommentItem[]> {
  const out = new Map<string, CommentItem[]>();
  for (const c of data.comments || []) if (c.status === "pending") out.set(c.accountId, [...(out.get(c.accountId) || []), c]);
  return out;
}

function scheduledBatches(data: AlertData, now: number) {
  return data.drafts
    .filter((d) => d.scheduledAt && Date.parse(d.scheduledAt) > now)
    .map((d) => ({ draft: d, tasks: data.tasks.filter((t) => t.draftId === d.id && t.status === "pending") }))
    .filter((b) => b.tasks.length > 0);
}

export function boardAlerts(data: AlertData, cards: AccountCard[], now: number, nameOf: NameOf, platformName: (p: Platform) => string): BoardAlert[] {
  const out: BoardAlert[] = [];
  const who = (a: Account) => platformName(a.platform) + " · " + nameOf(a);
  const byId = new Map(data.accounts.map((a) => [a.id, a]));
  for (const c of cards) if (c.account.loginStatus === "logged_out") out.push({ key: alertKeys.lost(c.account.id), kind: "lost", tone: "bad", text: who(c.account) + " 已掉线", accountId: c.account.id });
  for (const b of scheduledBatches(data, now)) {
    const lost = b.tasks.map((t) => byId.get(t.accountId)).filter((a): a is Account => !!a && a.loginStatus === "logged_out");
    const at = b.draft.scheduledAt!;
    if (lost.length)
      out.push({ key: alertKeys.scheduleLost(b.draft.id), kind: "schedule-lost", tone: "bad", text: "定时「" + b.draft.title.slice(0, 16) + "」里 " + lost.map(who).join("、") + " 已掉线，到点会失败", accountId: lost[0].id, draftId: b.draft.id, at });
    if (Date.parse(at) - now <= UPCOMING_WINDOW_MS)
      out.push({ key: alertKeys.upcoming(b.draft.id), kind: "upcoming", tone: "info", text: Math.max(1, Math.round((Date.parse(at) - now) / 60000)) + " 分钟后定时发布「" + b.draft.title.slice(0, 16) + "」（" + b.tasks.length + " 个账号），请保持软件开着", draftId: b.draft.id, at });
  }
  const failedByDraft = new Map<string, PublishTask[]>();
  for (const t of data.tasks) if (t.status === "failed" && now - Date.parse(t.updatedAt) <= FAILED_WINDOW_MS) failedByDraft.set(t.draftId, [...(failedByDraft.get(t.draftId) || []), t]);
  for (const [draftId, list] of failedByDraft) {
    const draft = data.drafts.find((d) => d.id === draftId);
    const reason = list[0].failure?.reason || list[0].message.slice(0, 30);
    out.push({ key: alertKeys.failed(draftId), kind: "failed", tone: "bad", text: "「" + (draft?.title || list[0].title).slice(0, 16) + "」" + list.length + " 个账号发布失败" + (reason ? "：" + reason : ""), draftId, accountId: list[0].accountId, at: list[0].updatedAt });
  }
  for (const c of cards) if (c.waiting > 0) out.push({ key: alertKeys.waiting(c.account.id), kind: "waiting", tone: "warn", text: who(c.account) + " 有 " + c.waiting + " 条待你点发布", accountId: c.account.id });
  for (const [accountId, list] of pendingCommentGroups(data)) {
    const acc = byId.get(accountId);
    if (!acc) continue;
    const ask = list.filter((c) => c.intent === "ask").length;
    const negative = list.filter((c) => c.intent === "negative").length;
    const latest = latestComment(list);
    out.push({
      key: alertKeys.comment(accountId, latest.id),
      kind: "comment",
      tone: negative ? "bad" : "warn",
      text: who(acc) + " " + list.length + " 条评论待回复" + (ask ? "，" + ask + " 条提问" : "") + (negative ? "，" + negative + " 条负评" : "") + "（@" + latest.author.slice(0, 12) + "：" + latest.content.slice(0, 18) + "）",
      accountId,
      at: new Date(latest.createdAt).toISOString(),
    });
  }
  for (const c of cards) {
    if (c.account.loginStatus !== "logged_in" || c.running || c.waiting) continue;
    const lastOk = data.tasks.filter((t) => t.accountId === c.account.id && t.status === "success").reduce((m, t) => Math.max(m, Date.parse(t.updatedAt)), 0);
    const since = lastOk || Date.parse(c.account.createdAt);
    if (now - since >= DORMANT_MS) out.push({ key: alertKeys.dormant(c.account.id), kind: "dormant", tone: "muted", text: who(c.account) + " " + Math.floor((now - since) / (24 * HOUR)) + " 天没发内容了", accountId: c.account.id });
  }
  for (const c of cards) if (c.account.loginStatus === "logged_in" && c.used >= c.limit) out.push({ key: alertKeys.full(c.account.id), kind: "full", tone: "muted", text: who(c.account) + " 今日额度已用满", accountId: c.account.id });
  return out.sort((a, b) => ALERT_RANK[a.kind] - ALERT_RANK[b.kind] || (a.at || "").localeCompare(b.at || ""));
}

const PER_ACCOUNT: AlertKind[] = ["lost", "dormant"];

export function pendingByAccount(data: AlertData, cards: AccountCard[], now: number, mutes?: AlertMutes): Map<string, number> {
  const out = new Map<string, number>();
  const muted = mutedSet(mutes, now);
  const add = (id: string, n = 1) => out.set(id, (out.get(id) || 0) + n);
  const byId = new Map(data.accounts.map((a) => [a.id, a]));
  for (const al of boardAlerts(data, cards, now, (a) => a.name, (p) => p))
    if (PER_ACCOUNT.includes(al.kind) && al.accountId && !muted.has(al.key)) add(al.accountId);
  for (const c of cards) if (c.waiting && !muted.has(alertKeys.waiting(c.account.id))) add(c.account.id, c.waiting);
  for (const t of data.tasks)
    if (t.status === "failed" && now - Date.parse(t.updatedAt) <= FAILED_WINDOW_MS && !muted.has(alertKeys.failed(t.draftId))) add(t.accountId);
  for (const b of scheduledBatches(data, now))
    if (!muted.has(alertKeys.scheduleLost(b.draft.id)))
      for (const t of b.tasks) if (byId.get(t.accountId)?.loginStatus === "logged_out") add(t.accountId);
  for (const [accountId, list] of pendingCommentGroups(data))
    if (!muted.has(alertKeys.comment(accountId, latestComment(list).id))) add(accountId, list.length);
  return out;
}
