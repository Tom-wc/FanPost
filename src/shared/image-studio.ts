export interface ImageSlot {
  prompt: string;
  size: string;
}

export const IMAGE_SLOT_MAX = 9;
export const IMAGE_SIZE_MIN_PX = 256;
export const IMAGE_SIZE_MAX_PX = 4096;
export const DEFAULT_IMAGE_SIZE = "1024x1024";

export const IMAGE_SIZE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "1024x1024", label: "1:1 方图 1024×1024" },
  { value: "1024x1536", label: "2:3 竖图 1024×1536" },
  { value: "1536x1024", label: "3:2 横图 1536×1024" },
  { value: "1280x720", label: "16:9 横图 1280×720" },
  { value: "900x383", label: "2.35:1 公众号封面 900×383" },
];

const SIZE_RE = /^(\d{2,4})x(\d{2,4})$/i;
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseImageSize(raw: unknown): string {
  const s = str(raw);
  const m = SIZE_RE.exec(s);
  if (!m) return "";
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (w < IMAGE_SIZE_MIN_PX || w > IMAGE_SIZE_MAX_PX || h < IMAGE_SIZE_MIN_PX || h > IMAGE_SIZE_MAX_PX) return "";
  return w + "x" + h;
}

export function blankSlot(size = DEFAULT_IMAGE_SIZE): ImageSlot {
  return { prompt: "", size };
}

export function normalizeSlots(raw: unknown): ImageSlot[] {
  if (!Array.isArray(raw)) return [blankSlot()];
  const out: ImageSlot[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    out.push({ prompt: str(item.prompt).slice(0, 2000), size: parseImageSize(item.size) || DEFAULT_IMAGE_SIZE });
    if (out.length >= IMAGE_SLOT_MAX) break;
  }
  return out.length ? out : [blankSlot()];
}

export function validateSlots(slots: ImageSlot[]): string | undefined {
  if (!slots.length) return "至少要有一张图";
  if (slots.length > IMAGE_SLOT_MAX) return "一次最多生成 " + IMAGE_SLOT_MAX + " 张，分两批更稳";
  const empty = slots.findIndex((s) => !s.prompt.trim());
  if (empty >= 0) return "第 " + (empty + 1) + " 张还没有提示词";
  const bad = slots.findIndex((s) => !parseImageSize(s.size));
  if (bad >= 0) return "第 " + (bad + 1) + " 张的尺寸不对，要写成 宽x高（256–4096），比如 1024x1024";
  return undefined;
}

function slotFromLine(line: string): ImageSlot | string {
  let text = line.trim().replace(/^\d+\s*[.、．:：)]\s*/, "");
  const parts = text.split(/\s*[|｜]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 1 && parseImageSize(parts[0])) return "这一行只有尺寸，没有提示词";
  let size = "";
  if (parts.length >= 2) {
    const tail = parseImageSize(parts[parts.length - 1]);
    const head = parseImageSize(parts[0]);
    if (tail) {
      size = tail;
      text = parts.slice(0, -1).join(" | ");
    } else if (head) {
      size = head;
      text = parts.slice(1).join(" | ");
    }
  }
  if (!text) return "这一行只有尺寸，没有提示词";
  return { prompt: text.slice(0, 2000), size: size || DEFAULT_IMAGE_SIZE };
}

export function importImageSettings(text: string): { slots: ImageSlot[]; error?: string } {
  const body = text.trim();
  if (!body) return { slots: [blankSlot()], error: "先粘贴或导入设定内容" };
  if (body.startsWith("[") || body.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return { slots: [blankSlot()], error: "设定的 JSON 格式不对，检查一下引号和逗号" };
    }
    const list = Array.isArray(parsed) ? parsed : isRecord(parsed) && Array.isArray(parsed.slots) ? parsed.slots : null;
    if (!list) return { slots: [blankSlot()], error: "JSON 里要放 [{ \"prompt\": \"…\", \"size\": \"1024x1024\" }] 这样的列表" };
    if (!list.length) return { slots: [blankSlot()], error: "列表是空的" };
    if (list.length > IMAGE_SLOT_MAX) return { slots: [blankSlot()], error: "一次最多生成 " + IMAGE_SLOT_MAX + " 张，导入的设定有 " + list.length + " 条" };
    const slots: ImageSlot[] = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!isRecord(item)) return { slots: [blankSlot()], error: "第 " + (i + 1) + " 条不是 { prompt, size } 格式" };
      const prompt = str(item.prompt);
      if (!prompt) return { slots: [blankSlot()], error: "第 " + (i + 1) + " 条没有 prompt" };
      const sizeRaw = str(item.size);
      const size = sizeRaw ? parseImageSize(sizeRaw) : DEFAULT_IMAGE_SIZE;
      if (!size) return { slots: [blankSlot()], error: "第 " + (i + 1) + " 条的尺寸不对，要写成 宽x高（256–4096）" };
      slots.push({ prompt: prompt.slice(0, 2000), size });
    }
    return { slots };
  }
  const lines = body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > IMAGE_SLOT_MAX) return { slots: [blankSlot()], error: "一次最多生成 " + IMAGE_SLOT_MAX + " 张，导入的设定有 " + lines.length + " 条" };
  const slots: ImageSlot[] = [];
  for (let i = 0; i < lines.length; i++) {
    const one = slotFromLine(lines[i]);
    if (typeof one === "string") return { slots: [blankSlot()], error: "第 " + (i + 1) + " 行：" + one };
    slots.push(one);
  }
  return { slots };
}

export function exportImageSettings(slots: ImageSlot[]): string {
  return JSON.stringify({ slots: normalizeSlots(slots).map((s) => ({ prompt: s.prompt, size: s.size })) }, null, 2);
}
