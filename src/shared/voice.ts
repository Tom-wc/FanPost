export interface SubtitleCue {
  text: string;
  start: number;
  end: number;
}

export const CUE_MAX = 16;
export const CUE_MIN_SECONDS = 0.8;

const SENTENCE_RE = /[^。！？!?；;…\n]+[。！？!?；;…]*/gu;
const CLAUSE_RE = /[^，,、:：]+[，,、:：]*/gu;
const LIST_PREFIX = /^\s*(?:[-*•·#>]|\d+[.、)）]|[①-⑩])\s*/u;

const length = (s: string) => Array.from(s).length;

function chunk(s: string, max: number): string[] {
  const chars = Array.from(s);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += max) out.push(chars.slice(i, i + max).join(""));
  return out;
}

function splitLong(sentence: string, max: number): string[] {
  if (length(sentence) <= max) return [sentence];
  const parts: string[] = [];
  for (const clause of sentence.match(CLAUSE_RE) ?? [sentence]) {
    if (length(clause) <= max) parts.push(clause);
    else parts.push(...chunk(clause, max));
  }
  const merged: string[] = [];
  for (const part of parts) {
    const last = merged[merged.length - 1];
    if (last !== undefined && length(last) + length(part) <= max) merged[merged.length - 1] = last + part;
    else merged.push(part);
  }
  return merged;
}

export function subtitleCues(text: string, totalSeconds: number, maxChars = CUE_MAX): SubtitleCue[] {
  const total = Number.isFinite(totalSeconds) && totalSeconds > 0 ? totalSeconds : 0;
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+/gu, " ").trim())
    .filter(Boolean);
  if (!total || !lines.length) return [];
  const sentences = lines.flatMap((l) => l.match(SENTENCE_RE) ?? []).map((s) => s.trim()).filter(Boolean);
  if (!sentences.length) return [];
  const texts = sentences.flatMap((s) => splitLong(s, Math.max(4, maxChars)));
  const counts = texts.map(length);
  const sum = counts.reduce((a, b) => a + b, 0) || 1;
  const floorTotal = texts.length * CUE_MIN_SECONDS;
  const useFloor = total >= floorTotal;
  const spare = useFloor ? total - floorTotal : 0;
  const durations = counts.map((n) => (useFloor ? CUE_MIN_SECONDS + (spare * n) / sum : (total * n) / sum));
  let cursor = 0;
  return texts.map((t, i) => {
    const start = Math.round(cursor * 1000) / 1000;
    cursor += durations[i];
    const end = i === texts.length - 1 ? Math.round(total * 1000) / 1000 : Math.round(cursor * 1000) / 1000;
    return { text: t, start, end: Math.max(start, end) };
  });
}

function stamp(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rest = ms % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return pad(h) + ":" + pad(m) + ":" + pad(s) + "," + pad(rest, 3);
}

export function srtText(cues: SubtitleCue[]): string {
  return cues.map((c, i) => (i + 1) + "\n" + stamp(c.start) + " --> " + stamp(c.end) + "\n" + c.text + "\n").join("\n");
}

export function narrationText(body: string): string {
  return body
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(LIST_PREFIX, "").replace(/\s+/gu, " ").trim())
    .filter(Boolean)
    .map((l) => l.replace(/[。！？!?；;…]+$/u, ""))
    .filter(Boolean)
    .join("。")
    .trim();
}

export interface ComposeOptions {
  video: string;
  audio: string;
  srt: string;
  output: string;
  width?: number;
  height?: number;
  fontSize?: number;
  font?: string;
}

const SUBTITLE_STYLE = "PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=1,Outline=0.6,Shadow=0,MarginV=26,Alignment=2";
const SCRIPT_FONT_SIZE = 8;

export const escapeFilterPath = (p: string) => p.replace(/\\/g, "/").replace(/:/g, "\\:");

export function composeArgs(o: ComposeOptions): string[] {
  const fontSize = o.fontSize ?? SCRIPT_FONT_SIZE;
  const style = "FontName=" + (o.font ?? "Microsoft YaHei") + ",FontSize=" + fontSize + "," + SUBTITLE_STYLE;
  const subs = "subtitles=filename='" + escapeFilterPath(o.srt) + "':force_style='" + style + "'";
  const fit =
    o.width && o.height
      ? "scale=" + o.width + ":" + o.height + ":force_original_aspect_ratio=decrease,pad=" + o.width + ":" + o.height + ":(ow-iw)/2:(oh-ih)/2,setsar=1,"
      : "";
  return [
    "-y",
    "-i",
    o.video,
    "-i",
    o.audio,
    "-vf",
    fit + subs,
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-shortest",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    o.output,
  ];
}
