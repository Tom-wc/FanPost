import type { ContentType, Platform } from "./types.ts";
import { platformRule } from "./platform-rules.ts";
import { MP_RULES } from "./mp-rules.ts";
import { platformMap } from "./platforms.ts";

export type GenTarget = Platform | "mp";

export interface MediaSpec {
  width: number;
  height: number;
}

export interface PlatformGenSpec {
  name: string;
  image?: MediaSpec;
  video?: MediaSpec;
  cover: MediaSpec;
  square?: MediaSpec;
  imageMax?: number;
  mergeTitleIntoBody: boolean;
  tone: string;
}

export interface TextLimit {
  titleMin?: number;
  titleMax?: number;
  bodyMax?: number;
  topicMax?: number;
  digestMax?: number;
}

const IMAGE_COVER = { width: 864, height: 1536 };
const IMAGE_PORTRAIT = { width: 1088, height: 1440 };
const LANDSCAPE = { width: 1280, height: 720 };
const MP_COVER = { width: 1152, height: 480 };
const MP_BODY = { width: 1024, height: 768 };
const MP_SQUARE = { width: 1024, height: 1024 };
const VIDEO_PORTRAIT = { width: 1080, height: 1920 };
const VIDEO_LANDSCAPE = { width: 1920, height: 1080 };

export const GEN_SPEC: Record<GenTarget, PlatformGenSpec> = {
  douyin: { name: "抖音", video: VIDEO_PORTRAIT, image: IMAGE_PORTRAIT, cover: IMAGE_COVER, imageMax: 35, mergeTitleIntoBody: false, tone: "口播感强，开头三秒抓人，短句，结尾引导关注" },
  kuaishou: { name: "快手", video: VIDEO_PORTRAIT, image: IMAGE_PORTRAIT, cover: IMAGE_COVER, imageMax: 31, mergeTitleIntoBody: true, tone: "接地气，像跟熟人聊天，不说教" },
  xiaohongshu: { name: "小红书", video: VIDEO_PORTRAIT, image: IMAGE_PORTRAIT, cover: IMAGE_COVER, imageMax: 18, mergeTitleIntoBody: false, tone: "第一人称，有细节有情绪，短句，结尾抛问题" },
  toutiao: { name: "头条号", video: VIDEO_LANDSCAPE, image: { width: 1280, height: 960 }, cover: LANDSCAPE, mergeTitleIntoBody: false, tone: "先给结论再给依据，平实客观" },
  weixin: { name: "视频号", video: VIDEO_PORTRAIT, cover: IMAGE_COVER, mergeTitleIntoBody: false, tone: "克制，一句话说清看点" },
  bilibili: { name: "哔哩哔哩", video: VIDEO_LANDSCAPE, cover: LANDSCAPE, mergeTitleIntoBody: false, tone: "网感强，可抛反差或疑问" },
  qqmedia: { name: "企鹅号", video: VIDEO_LANDSCAPE, cover: LANDSCAPE, mergeTitleIntoBody: false, tone: "信息明确，交代要点" },
  zhihu: { name: "知乎", video: VIDEO_LANDSCAPE, image: LANDSCAPE, cover: LANDSCAPE, mergeTitleIntoBody: false, tone: "先结论后依据，讲过程和数据，不鸡汤" },
  baijiahao: { name: "百家号", video: VIDEO_LANDSCAPE, image: LANDSCAPE, cover: LANDSCAPE, mergeTitleIntoBody: false, tone: "分点清楚，偏经验总结" },
  weibo: { name: "微博", video: VIDEO_LANDSCAPE, image: { width: 1024, height: 1024 }, cover: LANDSCAPE, imageMax: 18, mergeTitleIntoBody: true, tone: "一两句话讲完，轻松有梗" },
  mp: { name: "公众号", video: VIDEO_LANDSCAPE, image: MP_BODY, cover: MP_COVER, square: MP_SQUARE, imageMax: 20, mergeTitleIntoBody: false, tone: "标题有信息量和点击欲，正文成篇分点，结尾可转发" },
};

export function videoSpec(target: GenTarget): MediaSpec {
  return genSpec(target).video ?? { width: 1080, height: 1920 };
}

export function genSpec(target: GenTarget): PlatformGenSpec {
  const spec = GEN_SPEC[target];
  if (!spec) throw new Error("没有生成规格：" + target);
  return spec;
}

export function textLimit(target: GenTarget, type: ContentType): TextLimit {
  if (target === "mp") return { titleMax: MP_RULES.titleMax, digestMax: MP_RULES.digestMax };
  const rule = platformRule(target, type);
  return { titleMin: rule.titleMin, titleMax: rule.titleMax, bodyMax: rule.bodyMax, topicMax: rule.topicMax };
}

export function fitTitle(text: string, max?: number): string {
  const chars = Array.from(String(text ?? ""));
  return max === undefined ? chars.join("") : chars.slice(0, max).join("");
}

export function genName(target: GenTarget): string {
  return target === "mp" ? GEN_SPEC.mp.name : platformMap[target].name;
}

export interface TitleCheck {
  ok: boolean;
  length: number;
  reason?: string;
}

export function checkTitle(target: GenTarget, type: ContentType, title: string): TitleCheck {
  const limit = textLimit(target, type);
  const length = Array.from(title ?? "").length;
  const merged = target !== "mp" && GEN_SPEC[target as Platform]?.mergeTitleIntoBody;
  if (merged) return { ok: true, length };
  if (limit.titleMax !== undefined && length > limit.titleMax) return { ok: false, length, reason: "超出 " + (length - limit.titleMax) + " 字" };
  if (limit.titleMin !== undefined && length < limit.titleMin) return { ok: false, length, reason: "还差 " + (limit.titleMin - length) + " 字" };
  return { ok: true, length };
}
