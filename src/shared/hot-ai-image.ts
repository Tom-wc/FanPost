const TOPIC_MAX = 80;
const PAGE_MAX = 100;
const PROMPT_MAX = 140;
const STYLE_MAX = 60;
export const HOT_IMAGE_MAX = 6;

export interface HotAiStyle {
  id: string;
  label: string;
  text: string;
}

export const HOT_AI_STYLES: HotAiStyle[] = [
  { id: "photo", label: "写实照片", text: "写实摄影照片风格，真实光影和质感" },
  { id: "flat", label: "扁平插画", text: "扁平插画风格，色块干净，线条简洁" },
  { id: "watercolor", label: "水彩手绘", text: "水彩手绘风格，笔触自然，色彩柔和" },
  { id: "render", label: "3D 渲染", text: "3D 渲染风格，柔和立体光影，质感细腻" },
  { id: "guochao", label: "国潮插画", text: "国潮插画风格，中国风元素，配色鲜明" },
  { id: "line", label: "极简线稿", text: "极简线稿风格，留白多，细线条" },
  { id: "custom", label: "自定义", text: "" },
];
export const HOT_AI_STYLE_DEFAULT = "photo";

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
const clip = (s: string, max: number) => Array.from(s.replace(/\s+/g, " ").trim()).slice(0, max).join("");

export function aiStyleText(id: unknown, custom?: unknown): string {
  const key = typeof id === "string" ? id : "";
  const fallback = HOT_AI_STYLES.find((s) => s.id === HOT_AI_STYLE_DEFAULT)!.text;
  if (key === "custom") return clip(typeof custom === "string" ? custom : "", STYLE_MAX) || fallback;
  return HOT_AI_STYLES.find((s) => s.id === key)?.text || fallback;
}

export function hotCardImagePrompts(title: string, pages: string[], style = aiStyleText(HOT_AI_STYLE_DEFAULT)): string[] {
  const topic = clip(title, TOPIC_MAX);
  if (!topic) return [];
  const list = (pages.length ? pages : [topic]).slice(0, HOT_IMAGE_MAX);
  return list.map((raw, i) => clip(i === 0 ? topic : clip(raw, PAGE_MAX), PAGE_MAX) + "，" + style + "，画面简洁干净");
}

export function buildHotImagePromptMessages(title: string, pages: string[], style = aiStyleText(HOT_AI_STYLE_DEFAULT)): Array<{ role: "system" | "user"; content: string }> {
  const lines = pages.slice(0, HOT_IMAGE_MAX).map((p, i) => "第 " + (i + 1) + " 页" + (i === 0 ? "（封面）" : "") + "：" + clip(p, PAGE_MAX));
  return [
    {
      role: "system",
      content:
        "你给中文社交媒体的图文卡片写 AI 生图提示词。一套卡片有一张封面和若干要点页，每页一条提示词，顺序一致。" +
        "每条用中文，30 到 60 字，只描述画面：场景、主体、动作、光线、色调、构图；要贴合那一页的意思，但不要照抄原句。" +
        "整套卡片统一用这个风格：" + style + "。" +
        "画面是中国日常生活语境，人物是中国人；不要要求画面出现文字、标题、字母、水印或 logo。" +
        '只输出 JSON：{"pages":["提示词", ...]}，条数等于页数。',
    },
    { role: "user", content: ["主题：" + clip(title, TOPIC_MAX), ...lines].join("\n") },
  ];
}

export function parseHotImagePrompts(raw: string, count: number): string[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  let lists: unknown[] = [];
  if (start >= 0 && end > start) {
    try {
      const json: unknown = JSON.parse(raw.slice(start, end + 1));
      if (isRecord(json) && Array.isArray(json.pages)) lists = json.pages;
    } catch {
      lists = [];
    }
  }
  return Array.from({ length: count }, (_, i) => clip(typeof lists[i] === "string" ? (lists[i] as string) : "", PROMPT_MAX));
}

export interface AiImageOutcome {
  ok: boolean;
  images: string[];
  error?: string;
}

export function pickAiImages(results: AiImageOutcome[]): string[] {
  return results.map((r) => (r.ok && r.images.length ? r.images[0] : ""));
}

export function aiImageError(results: AiImageOutcome[], fallback?: string): string {
  return results.find((r) => !r.ok && r.error)?.error || fallback || "";
}
