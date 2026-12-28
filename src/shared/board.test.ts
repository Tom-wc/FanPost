import assert from "node:assert/strict";
import test from "node:test";
import { accountCards, alertKeys, boardAlerts, calendarDays, calendarItems, dayKey, pendingByAccount, quotaSummary, visibleAlerts, MUTE_TTL_MS } from "./board.ts";
import type { CommentItem } from "./leads.ts";
import { NO_PACING, PACING_FALLBACK } from "./safety.ts";
import type { Account, PublishDraft, PublishTask, SavedDraft } from "./types.ts";

const NOW = Date.parse("2026-11-23T10:00:00+08:00");
const acc = (id: string, platform: Account["platform"], loginStatus: Account["loginStatus"] = "logged_in"): Account => ({ id, platform, name: id, createdAt: "2026-10-01T00:00:00Z", loginStatus });
const task = (id: string, draftId: string, accountId: string, status: PublishTask["status"], platform: PublishTask["platform"] = "douyin", updatedAt = "2026-11-23T01:00:00Z"): PublishTask => ({ id, draftId, accountId, platform, title: "t", status, message: "", createdAt: updatedAt, updatedAt });
const draft = (id: string, createdAt: string, scheduledAt?: string): PublishDraft => ({ id, type: "video", title: "标题" + id, description: "", topics: [], mediaPaths: [], accountIds: [], createdAt, ...(scheduledAt ? { scheduledAt } : {}) });

test("accountCards puts offline and waiting accounts first and counts today's fills", () => {
  const cards = accountCards(
    {
      accounts: [acc("a", "douyin"), acc("b", "kuaishou", "logged_out"), acc("c", "zhihu")],
      tasks: [task("t1", "d1", "c", "manual_required", "zhihu"), task("t2", "d1", "a", "success")],
      publishLog: [{ accountId: "a", platform: "douyin", at: new Date(NOW - 3600_000).toISOString() }],
    },
    PACING_FALLBACK,
    NOW,
    ["douyin", "kuaishou", "zhihu"],
  );
  assert.deepEqual(cards.map((c) => c.account.id), ["b", "c", "a"]);
  assert.equal(cards.find((c) => c.account.id === "a")!.used, 1);
  assert.equal(cards.find((c) => c.account.id === "c")!.waiting, 1);
  assert.equal(cards.find((c) => c.account.id === "a")!.last!.id, "t2");
});

test("quotaSummary counts only online accounts for both limit and used", () => {
  const cards = accountCards(
    {
      accounts: [acc("a", "douyin"), acc("b", "weixin", "logged_out"), acc("c", "zhihu")],
      tasks: [],
      publishLog: [
        { accountId: "a", platform: "douyin", at: new Date(NOW - 3600_000).toISOString() },
        { accountId: "b", platform: "weixin", at: new Date(NOW - 3600_000).toISOString() },
      ],
    },
    { ...PACING_FALLBACK, dailyDefault: 5, daily: { douyin: 3 } },
    NOW,
    ["douyin", "weixin", "zhihu"],
  );
  assert.deepEqual(quotaSummary(cards), { used: 1, limit: 8, available: 7, online: 2, lost: 1 });
});

test("quotaSummary shows no daily quota when safety rules are missing", () => {
  const cards = accountCards({ accounts: [acc("a", "douyin"), acc("c", "zhihu")], tasks: [], publishLog: [] }, NO_PACING, NOW, ["douyin", "zhihu"]);
  assert.deepEqual(quotaSummary(cards), { used: 0, limit: 0, available: 0, online: 2, lost: 0 });
});

test("calendarItems derives state per batch and includes planned saved drafts", () => {
  const drafts = [
    draft("pub", "2026-11-22T02:00:00Z"),
    draft("sch", "2026-11-22T02:00:00Z", "2026-11-25T10:00:00Z"),
    draft("wait", "2026-11-23T01:00:00Z"),
    draft("old", "2026-10-01T01:00:00Z"),
  ];
  const tasks = [task("1", "pub", "a", "success"), task("2", "sch", "a", "pending"), task("3", "wait", "a", "manual_required", "zhihu"), task("4", "old", "a", "success")];
  const saved: SavedDraft[] = [{ id: "s1", type: "image_text", title: "计划", description: "", topics: [], mediaPaths: [], accountIds: ["a", "b"], overrides: {}, scheduledAt: "2026-11-26T12:00:00Z", createdAt: "", updatedAt: "" }];
  const days = calendarDays(NOW, 1, 2);
  const items = calendarItems({ drafts, tasks, savedDrafts: saved }, days[0], days[days.length - 1] + 86_400_000, NOW);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.equal(byId["d:pub"].state, "published");
  assert.equal(byId["d:sch"].state, "scheduled");
  assert.equal(byId["d:wait"].state, "waiting");
  assert.equal(byId["d:old"], undefined);
  assert.equal(byId["s:s1"].state, "planned");
  assert.equal(byId["s:s1"].total, 2);
});

test("calendarItems treats dismissed failed tasks as failed rather than published", () => {
  const drafts = [draft("dis", "2026-11-23T01:00:00Z"), draft("mix", "2026-11-23T01:00:00Z")];
  const tasks = [task("1", "dis", "a", "dismissed", "bilibili"), task("2", "mix", "a", "success", "bilibili"), task("3", "mix", "b", "dismissed", "bilibili")];
  const days = calendarDays(NOW, 1, 2);
  const items = calendarItems({ drafts, tasks, savedDrafts: [] }, days[0], days[days.length - 1] + 86_400_000, NOW);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.equal(byId["d:dis"].state, "failed");
  assert.equal(byId["d:dis"].done, 0);
  assert.equal(byId["d:dis"].total, 1);
  assert.equal(byId["d:mix"].state, "failed");
  assert.equal(byId["d:mix"].done, 1);
  assert.equal(byId["d:mix"].total, 2);
});

test("calendarDays starts on Monday of the previous week and spans whole weeks", () => {
  const days = calendarDays(NOW, 1, 2);
  assert.equal(days.length, 28);
  assert.equal(new Date(days[0]).getDay(), 1);
  assert.ok(days.some((d) => dayKey(d) === dayKey(NOW)));
});

test("boardAlerts covers lost, schedule risk, failures, waiting, upcoming, dormant and full in priority order", () => {
  const accounts = [acc("lost", "douyin", "logged_out"), acc("ok", "zhihu"), { ...acc("old", "weibo"), createdAt: "2026-10-01T00:00:00Z" }];
  const soon = new Date(NOW + 30 * 60_000).toISOString();
  const drafts = [draft("sch", "2026-11-23T01:00:00Z", soon), draft("bad", "2026-11-22T01:00:00Z")];
  const tasks: PublishTask[] = [
    task("1", "sch", "lost", "pending"),
    task("2", "sch", "ok", "pending", "zhihu"),
    { ...task("3", "bad", "ok", "failed", "zhihu", new Date(NOW - 3600_000).toISOString()), failure: { bucket: "network", reason: "网络超时", detail: "", at: "", retried: 1 } } as PublishTask,
    task("4", "bad", "ok", "manual_required", "zhihu", new Date(NOW - 3600_000).toISOString()),
    task("5", "x", "old", "success", "weibo", "2026-11-01T00:00:00Z"),
  ];
  const cards = accountCards({ accounts, tasks, publishLog: [{ accountId: "ok", platform: "zhihu", at: new Date(NOW - 60_000).toISOString() }] }, { ...PACING_FALLBACK, dailyDefault: 1 }, NOW, ["douyin", "zhihu", "weibo"]);
  const alerts = boardAlerts({ accounts, tasks, drafts }, cards, NOW, (a) => a.name, (p) => p);
  assert.deepEqual(alerts.map((a) => a.kind), ["lost", "schedule-lost", "failed", "waiting", "upcoming", "dormant", "full"]);
  assert.match(alerts.find((a) => a.kind === "failed")!.text, /网络超时/);
  assert.match(alerts.find((a) => a.kind === "dormant")!.text, /22 天/);
  assert.equal(alerts.find((a) => a.kind === "upcoming")!.draftId, "sch");
});

test("pendingByAccount counts lost, scheduled-while-lost, failed tasks, waiting and dormant per account", () => {
  const accounts = [acc("lost", "douyin", "logged_out"), acc("ok", "zhihu"), acc("old", "weibo")];
  const soon = new Date(NOW + 30 * 60_000).toISOString();
  const recent = new Date(NOW - 3600_000).toISOString();
  const drafts = [draft("sch", "2026-11-23T01:00:00Z", soon)];
  const tasks: PublishTask[] = [
    task("1", "sch", "lost", "pending"),
    task("2", "b", "ok", "failed", "zhihu", recent),
    task("3", "c", "ok", "failed", "zhihu", recent),
    task("4", "d", "ok", "manual_required", "zhihu", recent),
  ];
  const cards = accountCards({ accounts, tasks, publishLog: [] }, PACING_FALLBACK, NOW, ["douyin", "zhihu", "weibo"]);
  const m = pendingByAccount({ accounts, tasks, drafts }, cards, NOW);
  assert.equal(m.get("lost"), 2);
  assert.equal(m.get("ok"), 3);
  assert.equal(m.get("old"), 1);
});

const comment = (accountId: string, author: string, content: string, intent: CommentItem["intent"] = "other", status: CommentItem["status"] = "pending"): CommentItem => ({
  id: accountId + ":" + author,
  platform: "douyin",
  accountId,
  accountName: accountId,
  itemId: "",
  itemTitle: "",
  commentId: author,
  author,
  content,
  createdAt: NOW - 60_000,
  intent,
  status,
});

test("boardAlerts and pendingByAccount pull unreplied comments in per account", () => {
  const fresh = new Date(NOW - 3600_000).toISOString();
  const accounts = [
    { ...acc("a", "douyin"), createdAt: fresh },
    { ...acc("b", "zhihu"), createdAt: fresh },
  ];
  const comments = [
    comment("a", "张三", "这个多少钱？", "ask"),
    comment("a", "李四", "太贵了不值", "negative"),
    comment("a", "王五", "已经回过了", "other", "replied"),
    comment("b", "赵六", "收藏了"),
  ];
  const cards = accountCards({ accounts, tasks: [], publishLog: [] }, PACING_FALLBACK, NOW, ["douyin", "zhihu"]);
  const alerts = boardAlerts({ accounts, tasks: [], drafts: [], comments }, cards, NOW, (a) => a.name, (p) => p);
  const hit = alerts.find((a) => a.kind === "comment" && a.accountId === "a")!;
  assert.match(hit.text, /2 条评论待回复/);
  assert.match(hit.text, /1 条提问/);
  assert.match(hit.text, /1 条负评/);
  assert.match(hit.text, /张三|李四/);
  assert.equal(hit.tone, "bad");
  assert.equal(alerts.find((a) => a.kind === "comment" && a.accountId === "b")!.tone, "warn");
  const m = pendingByAccount({ accounts, tasks: [], drafts: [], comments }, cards, NOW);
  assert.equal(m.get("a"), 2);
  assert.equal(m.get("b"), 1);
});

test("muting a comment alert hides that row and its badge count until the mute expires", () => {
  const fresh = new Date(NOW - 3600_000).toISOString();
  const accounts = [
    { ...acc("a", "douyin"), createdAt: fresh },
    { ...acc("b", "zhihu"), createdAt: fresh },
  ];
  const comments = [comment("a", "张三", "多少钱？", "ask"), comment("b", "赵六", "收藏了")];
  const cards = accountCards({ accounts, tasks: [], publishLog: [] }, PACING_FALLBACK, NOW, ["douyin", "zhihu"]);
  const data = { accounts, tasks: [], drafts: [] as PublishDraft[], comments };
  const raw = boardAlerts(data, cards, NOW, (a) => a.name, (p) => p);
  const key = alertKeys.comment("a", "a:张三");
  const mutes = { [key]: NOW };
  const shown = visibleAlerts(raw, mutes, NOW);
  assert.equal(shown.length, raw.length - 1);
  assert.equal(shown.some((al) => al.accountId === "a"), false);
  assert.equal(pendingByAccount(data, cards, NOW, mutes).get("a"), undefined);
  assert.equal(pendingByAccount(data, cards, NOW).get("a"), 1);
  assert.equal(visibleAlerts(raw, { [key]: NOW - MUTE_TTL_MS }, NOW).length, raw.length);
});

test("a new comment brings the muted alert back and muted lost alerts stop counting", () => {
  const fresh = new Date(NOW - 3600_000).toISOString();
  const accounts = [
    { ...acc("a", "douyin"), createdAt: fresh },
    acc("lost", "kuaishou", "logged_out"),
  ];
  const before = [comment("a", "张三", "多少钱？", "ask")];
  const after = [...before, { ...comment("a", "李四", "还在吗"), createdAt: NOW - 30_000 }];
  const cards = accountCards({ accounts, tasks: [], publishLog: [] }, PACING_FALLBACK, NOW, ["douyin", "kuaishou"]);
  const mutes = { [alertKeys.comment("a", "a:张三")]: NOW, [alertKeys.lost("lost")]: NOW };
  const oldAlerts = boardAlerts({ accounts, tasks: [], drafts: [], comments: before }, cards, NOW, (x) => x.name, (p) => p);
  assert.equal(visibleAlerts(oldAlerts, mutes, NOW).some((al) => al.accountId === "a"), false);
  const newAlerts = boardAlerts({ accounts, tasks: [], drafts: [], comments: after }, cards, NOW, (x) => x.name, (p) => p);
  assert.equal(visibleAlerts(newAlerts, mutes, NOW).some((al) => al.accountId === "a"), true);
  assert.equal(visibleAlerts(newAlerts, mutes, NOW).some((al) => al.kind === "lost"), false);
  assert.equal(pendingByAccount({ accounts, tasks: [], drafts: [], comments: before }, cards, NOW, mutes).get("lost"), undefined);
  assert.equal(pendingByAccount({ accounts, tasks: [], drafts: [], comments: before }, cards, NOW).get("lost"), 1);
});
