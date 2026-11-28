import test from "node:test";
import assert from "node:assert/strict";
import { appInfoView } from "./app-info.ts";
import { UPDATE_SNOOZE_MS, normalizeUpdateSnooze, updatePromptDue } from "./update.ts";

const NOW = Date.parse("2026-11-28T10:00:00+08:00");
const at = (latest: string, version = "1.0.0") => appInfoView(version, { latestVersion: latest });

test("prompts as soon as a newer version shows up and nothing was snoozed", () => {
  assert.equal(updatePromptDue(at("1.0.1"), null, NOW), true);
  assert.equal(updatePromptDue(at("1.0.0"), null, NOW), false);
  assert.equal(updatePromptDue(undefined, null, NOW), false);
});

test("a running snooze for the same version stays quiet until it expires", () => {
  const snooze = { version: "1.0.1", until: NOW + 3_600_000 };
  assert.equal(updatePromptDue(at("1.0.1"), snooze, NOW), false);
  assert.equal(updatePromptDue(at("1.0.1"), snooze, NOW + 3_600_000), true);
  assert.equal(updatePromptDue(at("1.0.1"), { ...snooze, until: NOW - 1 }, NOW), true);
});

test("a version newer than the snoozed one prompts right away", () => {
  const snooze = { version: "1.0.1", until: NOW + 3_600_000 };
  assert.equal(updatePromptDue(at("1.0.2"), snooze, NOW), true);
  assert.equal(updatePromptDue(at("1.0.1"), snooze, NOW), false);
});

test("normalizeUpdateSnooze keeps a current record and drops junk or expired ones", () => {
  const until = NOW + UPDATE_SNOOZE_MS;
  assert.deepEqual(normalizeUpdateSnooze({ version: "1.0.1", until }, NOW), { version: "1.0.1", until });
  assert.equal(normalizeUpdateSnooze(null, NOW), null);
  assert.equal(normalizeUpdateSnooze({ version: "v1", until }, NOW), null);
  assert.equal(normalizeUpdateSnooze({ version: "1.0.1", until: "soon" }, NOW), null);
  assert.equal(normalizeUpdateSnooze({ version: "1.0.1", until: NOW - 1 }, NOW), null);
  assert.equal(normalizeUpdateSnooze({ version: "1.0.1", until: NOW + 365 * 86_400_000 }, NOW), null);
});
