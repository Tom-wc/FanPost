import { IMAGE_SLOT_MAX, type ImageSlot } from "./image-studio.ts";

export const MIAOBI_COVER_SIZE = "900x383";
export const MIAOBI_INLINE_SIZE = "1536x1024";
const INLINE_MAX = 3;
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
    if (out.length >= INLINE_MAX) break;
  }
  return out;
}

export function miaobiImageSlots(input: { title: string; body: string; topic?: string }): ImageSlot[] {
  const title = clip(input.title || input.topic || "", TOPIC_MAX);
  const topic = clip(input.topic || "", TOPIC_MAX);
  if (!title) return [];
  const coverSubject = topic && !title.includes(topic) ? topic + "，" + title : title;
  const slots: ImageSlot[] = [
    {
      prompt: "公众号文章封面插图，主题：" + coverSubject + "。画面干净、有质感、留白充足，适合公众号首图横幅构图，" + NO_TEXT,
      size: MIAOBI_COVER_SIZE,
    },
  ];
  const headings = articleHeadings(input.body);
  for (const h of headings) {
    if (slots.length >= IMAGE_SLOT_MAX) break;
    slots.push({
      prompt: "文章配图，表现小节「" + h + "」（全文主题：" + title + "）。写实与插画皆可，场景具体、光线自然、构图简洁，" + NO_TEXT,
      size: MIAOBI_INLINE_SIZE,
    });
  }
  return slots;
}
