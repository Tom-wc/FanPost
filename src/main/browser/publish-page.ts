import type { Platform } from "../../shared/types";

const BILIBILI_UPLOAD_PATH = /^\/platform\/upload\//;

export function isOffPublishPage(platform: Platform, url: string): boolean {
  if (platform !== "bilibili" || !url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "member.bilibili.com") return false;
    return !BILIBILI_UPLOAD_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
}
