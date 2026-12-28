import type { ImageSlot } from "./image-studio.ts";
import { aiStyleText, HOT_AI_STYLE_DEFAULT, parseHotImagePrompts } from "./hot-ai-image.ts";

export const MIAOBI_COVER_SIZE = "900x383";
export const MIAOBI_INLINE_SIZE = "1536x1024";
export const MIAOBI_INLINE_MAX = 3;
const TOPIC_MAX = 60;
const HEADING_MAX = 80;
const NO_TEXT = "画面中不要出现文字、字母、水印";

const clip = (s: string, max: number) => Array.from(s.replace(/\s+/g, " ").trim()).slice(0, max).join("");

export function articleHeadings(body: string): string[] {
  const out: string[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const m = raw.trim().match(/^#{1,6}\s*(.+)$/);
    if (!m) continue;
    const text = clip(m[1].replace(/\*\*/g, ""), HEADING_MAX);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= MIAOBI_INLINE_MAX) break;
  }
  return out;
}

export interface MiaobiImageSource {
  title: string;
  body: string;
  topic?: string;
}

interface MiaobiPages {
  title: string;
  topic: string;
  cover: string;
  headings: string[];
}

function pagesOf(input: MiaobiImageSource): MiaobiPages | undefined {
  const title = clip(input.title || input.topic || "", TOPIC_MAX);
  const topic = clip(input.topic || "", TOPIC_MAX);
  if (!title) return undefined;
  const cover = topic && !title.includes(topic) ? topic + "，" + title : title;
  return { title, topic, cover, headings: articleHeadings(input.body) };
}

function coverPrompt(cover: string, style: string): string {
  return "公众号文章封面插图，主题：" + cover + "。" + style + "。画面干净、有质感、留白充足，适合公众号首图横幅构图，" + NO_TEXT;
}

function inlinePrompt(heading: string, title: string, style: string): string {
  return "文章配图，表现小节「" + heading + "」（全文主题：" + title + "）。" + style + "。场景具体、光线自然、构图简洁，" + NO_TEXT;
}

export function miaobiImageSlots(input: MiaobiImageSource & { style?: string }): ImageSlot[] {
  const pages = pagesOf(input);
  if (!pages) return [];
  const style = input.style || aiStyleText(HOT_AI_STYLE_DEFAULT);
  const slots: ImageSlot[] = [{ prompt: coverPrompt(pages.cover, style), size: MIAOBI_COVER_SIZE }];
  for (const heading of pages.headings) slots.push({ prompt: inlinePrompt(heading, pages.title, style), size: MIAOBI_INLINE_SIZE });
  return slots;
}

export function buildMiaobiImageMessages(input: MiaobiImageSource, style = aiStyleText(HOT_AI_STYLE_DEFAULT)): Array<{ role: "system" | "user"; content: string }> {
  const pages = pagesOf(input);
  if (!pages) return [];
  const lines = pages.headings.map((h, i) => "第 " + (i + 2) + " 张（小标题「" + h + "」）：" + h);
  return [
    {
      role: "system",
      content:
        "你给中文公众号文章写 AI 生图提示词。一篇有一张封面和若干张小标题配图，每张一条提示词，顺序一致。" +
        "每条用中文，30 到 60 字，只描述画面：场景、主体、动作、光线、色调、构图；要贴那一节的意思，但不要照抄原句。" +
        "整套统一用这个风格：" + style + "。" +
        "画面是中国日常生活语境，人物是中国人；不要要求画面出现文字、标题、字母、水印或 logo。" +
        '只输出 JSON：{"pages":["提示词", ...]}，条数等于张数。',
    },
    {
      role: "user",
      content: ["标题：" + pages.title, ...(pages.topic && pages.topic !== pages.title ? ["主题：" + pages.topic] : []), "第 1 张（封面）：" + pages.cover, ...lines].join("\n"),
    },
  ];
}

export function parseMiaobiImagePrompts(raw: string, count: number): string[] {
  return parseHotImagePrompts(raw, count);
}

export function applyMiaobiPrompts(slots: ImageSlot[], written: string[]): ImageSlot[] {
  return slots.map((slot, i) => {
    const prompt = (written[i] || "").trim();
    return prompt ? { ...slot, prompt } : slot;
  });
}
