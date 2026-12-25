import type { Platform } from "./types";
import { platforms } from "./platforms.ts";
import { supportsType } from "./platform-rules.ts";

export type GenKind = "image_text" | "video" | "both";

export const KIND_LABEL: Record<GenKind, string> = { image_text: "图文", video: "视频", both: "图文 + 视频" };

export function fitsKind(platform: Platform, kind: GenKind): boolean {
  return kind === "both" ? supportsType(platform, "image_text") || supportsType(platform, "video") : supportsType(platform, kind);
}

export function accountsForKind<T extends { platform: Platform }>(accounts: readonly T[], kind: GenKind): T[] {
  return accounts.filter((a) => fitsKind(a.platform, kind));
}

export function kindPlatformNames(kind: GenKind): string[] {
  return platforms.filter((p) => fitsKind(p.id, kind)).map((p) => p.name);
}
