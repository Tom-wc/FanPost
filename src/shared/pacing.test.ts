import test from "node:test";
import assert from "node:assert/strict";
import { dropDismissedLog, dropTaskLog, parsePublishLog, repairTodayLog, usedToday } from "./pacing.ts";

const NOW = new Date(2026, 11, 9, 15, 0, 0).getTime();
const today = (h: number) => new Date(2026, 11, 9, h, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 8, 10, 0, 0).toISOString();

test("任务后来被标失败，它占的额度退回", () => {
  const log = [
    { accountId: "a", platform: "douyin" as const, at: today(9), taskId: "t1" },
    { accountId: "a", platform: "douyin" as const, at: today(10), taskId: "t2" },
  ];
  const next = dropTaskLog(log, "t1");
  assert.equal(usedToday(next, "a", NOW), 1);
  assert.equal(log.length, 2);
});

test("手动忽略的失败任务退回它占的额度，成功的和待发布的不动", () => {
  const log = [
    { accountId: "a", platform: "bilibili" as const, at: today(9), taskId: "t1" },
    { accountId: "a", platform: "bilibili" as const, at: today(10), taskId: "t2" },
    { accountId: "a", platform: "bilibili" as const, at: today(11), taskId: "t3" },
    { accountId: "a", platform: "bilibili" as const, at: today(11) },
  ];
  const next = dropDismissedLog(log, [
    { id: "t1", status: "dismissed" },
    { id: "t2", status: "success" },
    { id: "t3", status: "manual_required" },
  ]);
  assert.equal(usedToday(next, "a", NOW), 3);
  assert.ok(next.some((e) => e.taskId === "t2") && next.some((e) => e.taskId === "t3") && next.some((e) => !e.taskId));
  assert.equal(log.length, 4);
});

test("今天有旧格式记录时按今天的任务重算，失败和已忽略的不算，往日记录不动", () => {
  const log = [
    { accountId: "a", platform: "douyin" as const, at: yesterday },
    { accountId: "a", platform: "douyin" as const, at: today(9) },
    { accountId: "a", platform: "douyin" as const, at: today(10) },
    { accountId: "a", platform: "douyin" as const, at: today(11) },
  ];
  const tasks = [
    { id: "t1", accountId: "a", platform: "douyin" as const, status: "success" as const, createdAt: today(9) },
    { id: "t2", accountId: "a", platform: "douyin" as const, status: "failed" as const, createdAt: today(10) },
    { id: "t3", accountId: "a", platform: "douyin" as const, status: "manual_required" as const, createdAt: today(11) },
    { id: "t4", accountId: "a", platform: "douyin" as const, status: "success" as const, createdAt: yesterday },
    { id: "t5", accountId: "a", platform: "douyin" as const, status: "dismissed" as const, createdAt: today(12) },
  ];
  const fixed = repairTodayLog(log, tasks, NOW);
  assert.equal(usedToday(fixed, "a", NOW), 2);
  assert.equal(fixed.filter((e) => e.at === yesterday).length, 1);
  assert.deepEqual(fixed.filter((e) => e.taskId).map((e) => e.taskId).sort(), ["t1", "t3"]);
});

test("今天的记录都带任务号时不重算", () => {
  const log = [{ accountId: "a", platform: "douyin" as const, at: today(9), taskId: "t9" }];
  assert.equal(repairTodayLog(log, [], NOW), log);
});

test("读盘时保留任务号", () => {
  assert.deepEqual(parsePublishLog([{ accountId: "a", platform: "douyin", at: today(9), taskId: "t1" }]), [{ accountId: "a", platform: "douyin", at: today(9), taskId: "t1" }]);
});
