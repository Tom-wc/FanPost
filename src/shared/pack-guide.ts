import type { ContentType, Platform } from "./types.ts";
import { platformMap, platforms } from "./platforms.ts";
import { platformRule, supportsType } from "./platform-rules.ts";

export interface GuideRow {
  platform: Platform;
  name: string;
  type: ContentType;
  titleMin?: number;
  titleMax?: number;
  bodyMax?: number;
  topicMax?: number;
  imageMax?: number;
  merged: boolean;
  media: string;
  tone: string;
}

const VIDEO_MEDIA: Partial<Record<Platform, string>> = {
  douyin: "竖屏 9:16（1080×1920），15 秒-3 分钟",
  kuaishou: "竖屏 9:16（1080×1920），15 秒-3 分钟",
  xiaohongshu: "竖屏 9:16 或 3:4，1-5 分钟",
  weixin: "竖屏 9:16 或横屏 16:9，1 分钟内完播更好",
  toutiao: "横屏 16:9（1920×1080）优先，1-10 分钟",
  bilibili: "横屏 16:9（1920×1080），3 分钟以上更合适",
  qqmedia: "横屏 16:9（1920×1080）",
  weibo: "横竖都行，1-5 分钟",
};

const IMAGE_MEDIA: Partial<Record<Platform, string>> = {
  douyin: "竖图 3:4 或 9:16，3-9 张",
  kuaishou: "竖图 3:4，3-9 张",
  xiaohongshu: "竖图 3:4（1080×1440），首图要有大字标题，3-9 张",
  weibo: "方图 1:1 或竖图 3:4，1-9 张",
  toutiao: "文章配图 16:9，3 张以上，首图做封面",
  zhihu: "文章配图 16:9，按段落插图",
  baijiahao: "文章配图 16:9，3 张以上，首图做封面",
};

const TONE: Partial<Record<Platform, string>> = {
  douyin: "口语化，开头一句就是钩子，短句",
  kuaishou: "接地气、像朋友聊天，直接说能解决什么",
  xiaohongshu: "第一人称种草笔记，分段加少量表情，结尾引导收藏",
  weixin: "简短亲切，适合朋友圈转发",
  toutiao: "资讯标题，信息量足，正文讲清楚来龙去脉",
  bilibili: "标题有梗有信息量，简介写清楚视频讲了什么、分几部分",
  qqmedia: "资讯风格，标题直给重点",
  zhihu: "以问题开头，专业、有条理、讲依据",
  baijiahao: "资讯风格，段落清晰，适合搜索",
  weibo: "短、有态度，带 1-3 个 #话题#",
};

export function packGuide(): GuideRow[] {
  const rows: GuideRow[] = [];
  for (const type of ["video", "image_text"] as ContentType[])
    for (const p of platforms) {
      if (!supportsType(p.id, type)) continue;
      const rule = platformRule(p.id, type);
      rows.push({
        platform: p.id,
        name: platformMap[p.id].name,
        type,
        titleMin: rule.titleMin,
        titleMax: rule.mergeTitleIntoBody ? undefined : rule.titleMax,
        bodyMax: rule.bodyMax,
        topicMax: rule.topicMax,
        imageMax: type === "image_text" ? rule.imageMax : undefined,
        merged: !!rule.mergeTitleIntoBody,
        media: (type === "video" ? VIDEO_MEDIA : IMAGE_MEDIA)[p.id] ?? "",
        tone: TONE[p.id] ?? "",
      });
    }
  return rows;
}

const limitText = (r: GuideRow) =>
  [
    r.merged ? "标题会并到正文第一行，标题+正文合计 ≤" + r.bodyMax + " 字" : r.titleMax ? "标题 " + (r.titleMin ? r.titleMin + "-" + r.titleMax + " 字" : "≤" + r.titleMax + " 字") : "",
    !r.merged && r.bodyMax ? "正文 ≤" + r.bodyMax + " 字" : "",
    r.topicMax ? "话题 ≤" + r.topicMax + " 个" : "",
    r.imageMax ? "图片 ≤" + r.imageMax + " 张" : "",
  ]
    .filter(Boolean)
    .join("，");

export const guideLine = (r: GuideRow) => "- " + r.name + "：" + [limitText(r), r.media, r.tone].filter(Boolean).join("；");

const specSections = (rows: GuideRow[]): string[] => {
  const weixin = platformRule("weixin", "video");
  return [
    "【文案格式】每个平台一个 .txt，内容固定用四个分段：",
    "【标题】一行标题",
    "【正文】正文，可以多段",
    "【话题】话题1 话题2 话题3（不带 #，空格分隔）",
    "【配图建议】给做图/剪辑的人看的说明（导入时自动忽略）",
    "",
    "视频文案的文件名用「平台名.txt」（抖音.txt、快手.txt、视频号.txt……），图文文案用「图文/平台名.txt」（图文/小红书.txt、图文/微博.txt……）。再写一份 通用.txt，给没有单独文案的平台兜底。",
    "",
    "【视频平台】",
    ...rows.filter((r) => r.type === "video").map(guideLine),
    "",
    "【图文平台】",
    ...rows.filter((r) => r.type === "image_text").map(guideLine),
    "",
    "【硬性要求】",
    "- 严格遵守上面的字数和话题数，超出会被软件自动截断。",
    "- 视频号短标题 " + weixin.titleMin + "-" + weixin.titleMax + " 字，只能用文字、数字和《》“”：+？%℃，不要用 emoji 和其他标点。",
    "- 不写「最」「第一」「国家级」等绝对化用语，不写联系方式、外链和二维码引导，不承诺收益或疗效。",
    "",
    "【素材命名】",
    "- 视频：抖音.mp4、快手.mp4……同名 .jpg 是封面（如 抖音.jpg）；共用一条视频就叫 通用.mp4。",
    "- 图文图片：图文/小红书_p1.jpg、图文/小红书_p2.jpg……p1 是首图；共用的图叫 图文/通用_p1.jpg。",
    "- 同一平台多个号要发不同版本时，文件名加 @备注名，如 抖音@美食号.txt、抖音@美食号.mp4。",
  ];
};

export function packSpecText(): string {
  return ["内容包生成规范（浪叉多平台发布助手）", "", ...specSections(packGuide())].join("\n");
}

export function packAiPrompt(topic: string): string {
  return [
    "你是多平台短视频和图文运营。请围绕选题「" + (topic.trim() || "在这里写选题") + "」，为下面每个平台分别写一份文案，按平台调性改写，不要每个平台一字不差。",
    "每个平台输出一段：第一行写「文件名：xxx.txt」，下面按【标题】【正文】【话题】【配图建议】四个分段写。最后再写一份 通用.txt。",
    "【配图建议】里写清第几张图放什么、视频封面写什么字，按下面的素材命名编号说。",
    "",
    ...specSections(packGuide()),
  ].join("\n");
}
