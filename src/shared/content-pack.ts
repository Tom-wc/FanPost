import type { Account, ContentType, Platform } from "./types.ts";
import type { DraftInput } from "./drafts.ts";
import { platformMap, platforms } from "./platforms.ts";
import { platformRule, supportsType, titleLength } from "./platform-rules.ts";
import { cutText, cutTitle } from "./import-fit.ts";
import { accountLabel } from "./accounts.ts";
import { noteFromText, splitTopics } from "./note-import.ts";

export const VIDEO_EXT = /\.(mp4|mov|mkv|webm)$/i;
export const PACK_MANIFEST = "manifest.json";
export const PACK_MAX = 50;
export const PACK_IMAGE_MAX = 18;
export const COMMON_NAMES = ["通用", "common", "default", "全平台"];
export const IMAGE_DIR_NAMES = ["图文", "图片", "image", "images", "image_text"];
export const VIDEO_DIR_NAMES = ["视频", "video", "videos"];

export interface PackPart {
  video?: string;
  cover?: string;
  images?: string[];
  title?: string;
  text?: string;
  topics?: string[];
}

export interface PackTarget {
  platform: Platform;
  account?: string;
  part: PackPart;
  image?: PackPart;
}

export interface PackSpec {
  name: string;
  common: PackPart;
  commonImage?: PackPart;
  targets: PackTarget[];
}

export interface PackRow {
  id: string;
  topic: string;
  platform: Platform;
  type: ContentType;
  accountIds: string[];
  media: string[];
  cover?: string;
  title: string;
  description: string;
  topics: string[];
  problems: string[];
  notes: string[];
  defaultOff?: boolean;
}

const ALIASES: Record<Platform, string[]> = {
  douyin: ["douyin", "抖音", "dy"],
  kuaishou: ["kuaishou", "快手", "ks"],
  xiaohongshu: ["xiaohongshu", "小红书", "红书", "xhs"],
  toutiao: ["toutiao", "头条", "头条号", "今日头条", "tt"],
  weixin: ["weixin", "视频号", "微信视频号", "channels", "sph"],
  bilibili: ["bilibili", "哔哩哔哩", "b站", "bili"],
  qqmedia: ["qqmedia", "企鹅号", "企鹅"],
  zhihu: ["zhihu", "知乎"],
  baijiahao: ["baijiahao", "百家号", "百家"],
  weibo: ["weibo", "微博"],
};

export function platformFromName(raw: string): Platform | undefined {
  const name = raw.trim().toLowerCase();
  if (!name) return undefined;
  return (Object.entries(ALIASES) as [Platform, string[]][]).find(([, keys]) => keys.includes(name))?.[0];
}

export const isCommonName = (raw: string) => COMMON_NAMES.includes(raw.trim().toLowerCase());

export function targetFromName(raw: string): { platform: Platform; account?: string } | undefined {
  const at = raw.indexOf("@");
  const platform = platformFromName(at < 0 ? raw : raw.slice(0, at));
  if (!platform) return undefined;
  const account = at < 0 ? "" : raw.slice(at + 1).trim();
  return account ? { platform, account } : { platform };
}

export interface FileKey {
  head: string;
  index?: number;
}

export function fileKey(base: string): FileKey {
  const m = /^(.+?)[-_ ]p?(\d{1,3})$/i.exec(base.trim());
  return m ? { head: m[1].trim(), index: Number(m[2]) } : { head: base.trim() };
}

const SECTION = /^【([^】]+)】\s*(.*)$/;
const SECTION_END = /^-{3,}$/;
const HAS_SECTIONS = /^【(标题|正文|话题|简介)】/m;

export function copyFromText(raw: string): Pick<PackPart, "title" | "text" | "topics"> {
  const clean = raw.replace(/^﻿/, "").replace(/\r/g, "");
  if (!clean.trim()) return {};
  if (!HAS_SECTIONS.test(clean)) {
    const note = noteFromText(clean, "");
    return { ...(note.title ? { title: note.title } : {}), ...(note.text ? { text: note.text } : {}), ...(note.topics.length ? { topics: note.topics } : {}) };
  }
  const sections = new Map<string, string[]>();
  let current = "";
  for (const line of clean.split("\n")) {
    const trimmed = line.trim();
    if (SECTION_END.test(trimmed)) {
      current = "";
      continue;
    }
    const m = SECTION.exec(trimmed);
    if (m) {
      current = m[1].trim();
      sections.set(current, m[2] ? [m[2]] : []);
    } else if (current) sections.get(current)?.push(line.trimEnd());
  }
  const get = (...keys: string[]) => keys.map((k) => (sections.get(k) ?? []).join("\n").replace(/\n{3,}/g, "\n\n").trim()).find(Boolean) ?? "";
  const title = get("标题").split("\n")[0]?.trim() ?? "";
  const text = get("正文", "简介", "描述");
  const topics = splitTopics(get("话题", "标签"));
  return { ...(title ? { title } : {}), ...(text ? { text } : {}), ...(topics.length ? { topics } : {}) };
}

function pickAccounts(platform: Platform, ref: string | undefined, accounts: Account[]): { accounts: Account[]; problem?: string } {
  const own = accounts.filter((a) => a.platform === platform);
  if (ref) {
    const want = ref.toLowerCase();
    const hit = own.find((a) => accountLabel(a).toLowerCase() === want || a.name.trim().toLowerCase() === want);
    if (!hit) return { accounts: [], problem: "找不到" + platformMap[platform].name + "账号「" + ref + "」" };
    return hit.loginStatus === "logged_in" ? { accounts: [hit] } : { accounts: [], problem: accountLabel(hit) + " 已掉线，请先重新登录" };
  }
  const online = own.filter((a) => a.loginStatus === "logged_in");
  if (online.length) return { accounts: online };
  if (own[0]) return { accounts: [], problem: platformMap[platform].name + "账号都已掉线，请先重新登录" };
  return { accounts: [], problem: "还没有添加" + platformMap[platform].name + "账号" };
}

export function accountProblems(platform: Platform, ids: string[], accounts: Account[]): string[] {
  const own = new Map(accounts.filter((a) => a.platform === platform).map((a) => [a.id, a]));
  if (!ids.length) return ["没有选账号"];
  const picked = ids.map((id) => own.get(id));
  if (picked.some((a) => !a)) return ["账号不属于" + platformMap[platform].name];
  const offline = (picked as Account[]).filter((a) => a.loginStatus !== "logged_in");
  return offline.length ? [offline.map(accountLabel).join("、") + " 已掉线，请先重新登录"] : [];
}

function fitText(platform: Platform, type: ContentType, title: string, text: string) {
  const rule = platformRule(platform, type);
  const notes: string[] = [];
  let t = title.replace(/\s+/g, " ").trim();
  let b = text;
  if (!rule.mergeTitleIntoBody && rule.titleMax !== undefined && titleLength(t) > rule.titleMax) {
    t = cutTitle(t, rule.titleMax);
    notes.push("标题超过 " + rule.titleMax + " 字，已缩短");
  }
  const bodyMax = rule.bodyMax !== undefined && rule.mergeTitleIntoBody ? rule.bodyMax - titleLength(t) - 1 : rule.bodyMax;
  if (bodyMax !== undefined && titleLength(b) > bodyMax) {
    b = cutText(b, Math.max(50, bodyMax));
    notes.push((type === "video" ? "简介" : "正文") + "超过上限，已缩短");
  }
  return { title: t, description: b, notes };
}

const typeName = (type: ContentType) => (type === "video" ? "视频" : "图文");

const hasCopy = (p: PackPart) => !!(p.title || p.text || p.topics?.length);

function partFor(target: PackTarget, type: ContentType): PackPart | undefined {
  if (type === "video") return target.part.video ? target.part : undefined;
  if (target.image && (target.image.images?.length || hasCopy(target.image))) return target.image;
  if (target.part.images?.length && !target.part.video) return target.part;
  if (!target.part.video && hasCopy(target.part)) return target.part;
  return undefined;
}

function commonFor(spec: PackSpec, type: ContentType): PackPart {
  if (type === "video") return spec.common;
  return spec.commonImage ?? spec.common;
}

interface RowInput {
  spec: PackSpec;
  platform: Platform;
  type: ContentType;
  part?: PackPart;
  ref?: string;
}

function buildRow({ spec, platform, type, part, ref }: RowInput, accounts: Account[]): Omit<PackRow, "id"> {
  const name = platformMap[platform].name;
  const common = commonFor(spec, type);
  const problems: string[] = [];
  const notes: string[] = [];
  const own = part ?? {};
  const imageMax = platformRule(platform, type).imageMax ?? PACK_IMAGE_MAX;
  const ownImages = type === "image_text" ? own.images ?? [] : [];
  const commonImages = (common.images?.length ? common.images : spec.common.images) ?? [];
  const media =
    type === "video"
      ? [own.video ?? common.video].filter((x): x is string => !!x)
      : (ownImages.length ? ownImages : commonImages).slice(0, imageMax);
  if (!supportsType(platform, type)) problems.push(name + "不支持" + typeName(type));
  if (!media.length) problems.push(type === "video" ? "没有" + name + "的视频，也没有通用视频" : "没有" + name + "的图片，也没有通用图");
  if (type === "video" && !own.video && media.length) notes.push("用通用视频，和别的平台是同一条，默认不勾");
  if (type === "image_text" && !ownImages.length && media.length) notes.push("用通用图片");
  const picked = pickAccounts(platform, ref, accounts);
  if (picked.problem) problems.push(picked.problem);
  else problems.push(...accountProblems(platform, picked.accounts.map((a) => a.id), accounts));
  const rawTitle = own.title ?? common.title ?? spec.common.title ?? spec.name;
  const rawText = own.text ?? common.text ?? spec.common.text ?? rawTitle;
  if (!own.title && !own.text) notes.push(common.title || common.text || spec.common.title || spec.common.text ? "用通用文案" : "没有文案，标题用选题名");
  const fit = fitText(platform, type, rawTitle, rawText);
  const cover = type === "video" ? (own.video ? own.cover : common.cover) : undefined;
  return {
    topic: spec.name,
    platform,
    type,
    accountIds: picked.accounts.map((a) => a.id),
    media,
    ...(cover ? { cover } : {}),
    title: fit.title,
    description: fit.description,
    topics: own.topics ?? common.topics ?? spec.common.topics ?? [],
    problems,
    notes: [...notes, ...fit.notes],
    ...(part ? {} : { defaultOff: true }),
  };
}

function hasCommon(spec: PackSpec, type: ContentType) {
  const c = commonFor(spec, type);
  return type === "video" ? !!c.video : !!(c.images?.length || spec.common.images?.length);
}

function rowsForSpec(spec: PackSpec, accounts: Account[]): Omit<PackRow, "id">[] {
  const withAccount = new Set(accounts.map((a) => a.platform));
  const rows: Omit<PackRow, "id">[] = [];
  for (const type of ["video", "image_text"] as ContentType[]) {
    for (const { id: platform } of platforms) {
      const owned = spec.targets.filter((t) => t.platform === platform).map((t) => ({ t, part: partFor(t, type) })).filter((x) => x.part);
      if (owned.length) {
        for (const { t, part } of owned) rows.push(buildRow({ spec, platform, type, part, ref: t.account }, accounts));
        continue;
      }
      if (!withAccount.has(platform) || !supportsType(platform, type) || !hasCommon(spec, type)) continue;
      rows.push(buildRow({ spec, platform, type }, accounts));
    }
  }
  return rows;
}

export function planPacks(specs: PackSpec[], accounts: Account[]): { rows: PackRow[]; problems: string[] } {
  const rows: PackRow[] = [];
  const problems: string[] = [];
  for (const spec of specs) {
    const found = rowsForSpec(spec, accounts);
    if (!found.length) {
      problems.push("「" + spec.name + "」里没有按平台命名的文件，跳过（例：抖音.mp4、小红书.txt、小红书-1.jpg）");
      continue;
    }
    for (const row of found) rows.push({ ...row, id: String(rows.length) });
  }
  const seen = new Map<string, string>();
  for (const r of rows) {
    for (const id of r.accountIds) {
      const key = id + "|" + r.type + "|" + r.media.join("|");
      const prev = seen.get(key);
      if (prev) r.notes.push("和「" + prev + "」是同一个号同一份素材");
      else seen.set(key, r.topic);
    }
  }
  return { rows, problems };
}

export const rowReady = (r: PackRow) => !r.problems.length && r.accountIds.length > 0 && r.media.length > 0;

const ACCOUNT_PROBLEM = /账号|掉线/;

export function withAccounts(r: PackRow, ids: string[], accounts: Account[]): PackRow {
  const unique = Array.from(new Set(ids));
  const keep = r.problems.filter((p) => !ACCOUNT_PROBLEM.test(p));
  return { ...r, accountIds: unique, problems: [...keep, ...accountProblems(r.platform, unique, accounts)] };
}

export function draftFromRow(r: PackRow): DraftInput {
  return {
    type: r.type,
    title: r.title,
    description: r.description,
    topics: r.topics,
    mediaPaths: r.media,
    ...(r.type === "video" && r.cover ? { coverPath: r.cover } : r.type === "image_text" && r.media[0] ? { coverPath: r.media[0] } : {}),
    accountIds: r.accountIds,
    overrides: {},
    declaration: "ai",
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === "string" && !!t.trim()).map((t) => t.trim()) : undefined);

export function partFromJson(raw: unknown): PackPart {
  if (!isRecord(raw)) return {};
  const part: PackPart = {
    video: str(raw.video),
    cover: str(raw.cover),
    images: strList(raw.images),
    title: str(raw.title),
    text: str(raw.text) ?? str(raw.description),
    topics: strList(raw.topics)?.map((t) => t.replace(/^#/, "")),
  };
  return Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined)) as PackPart;
}

export function parseManifest(value: unknown, name: string): { spec?: PackSpec; problems: string[] } {
  if (!isRecord(value)) return { problems: ["「" + name + "」的 manifest.json 不是对象"] };
  const problems: string[] = [];
  const targets: PackTarget[] = [];
  for (const [key, raw] of Object.entries(isRecord(value.platforms) ? value.platforms : {})) {
    const t = targetFromName(key);
    if (!t) problems.push("「" + name + "」manifest 里的「" + key + "」认不出是哪个平台，已跳过");
    else targets.push({ ...t, part: partFromJson(raw) });
  }
  return { spec: { name: str(value.name) ?? name, common: partFromJson(value), targets }, problems };
}
