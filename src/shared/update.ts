import type { AppInfoView } from "./app-info.ts";
import type { UpdateSnooze } from "./types.ts";
import { compareVersions } from "./app-info.ts";

const HOUR = 3_600_000;
const VERSION_PATTERN = /^\d{1,3}\.\d{1,3}\.\d{1,4}$/;

export const UPDATE_SNOOZE_MS = 72 * HOUR;
export const UPDATE_SNOOZE_MAX_MS = 30 * 24 * HOUR;

export function updatePromptDue(info: AppInfoView | undefined, snooze: UpdateSnooze | null, now: number): boolean {
  if (!info?.hasUpdate || !info.latestVersion) return false;
  if (!snooze) return true;
  if (now >= snooze.until) return true;
  return compareVersions(info.latestVersion, snooze.version) > 0;
}

export function normalizeUpdateSnooze(value: unknown, now = Date.now()): UpdateSnooze | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const version = typeof raw.version === "string" && VERSION_PATTERN.test(raw.version) ? raw.version : undefined;
  const until = Number(raw.until);
  if (!version || !Number.isFinite(until) || until <= now || until > now + UPDATE_SNOOZE_MAX_MS) return null;
  return { version, until };
}
