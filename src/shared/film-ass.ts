import { scriptSentences, type Shot, type ShotSpan, type SubtitleStyleId } from "./storyboard.ts";
import { cueTexts, textUnits, wrapText } from "./subtitle-wrap.ts";

export interface FilmCue {
  text: string;
  start: number;
  end: number;
  emphasis?: string;
}

interface StyleSpec {
  name: string;
  size: number;
  bold: boolean;
  box: boolean;
  outline: number;
  shadow: number;
  marginV: number;
  emphasis: boolean;
}

export const SUBTITLE_STYLES: Record<SubtitleStyleId, StyleSpec> = {
  clean: { name: "简洁白字", size: 0.058, bold: true, box: false, outline: 0.004, shadow: 0.002, marginV: 0, emphasis: false },
  bold: { name: "大字粗描边", size: 0.068, bold: true, box: false, outline: 0.007, shadow: 0.002, marginV: 0, emphasis: false },
  box: { name: "半透明底条", size: 0.058, bold: true, box: true, outline: 0.014, shadow: 0, marginV: 0, emphasis: false },
  highlight: { name: "重点词高亮", size: 0.066, bold: true, box: false, outline: 0.007, shadow: 0.002, marginV: 0, emphasis: true },
};

const WHITE = "&H00FFFFFF";
const BLACK = "&H00000000";
const HALF_BLACK = "&H80000000";
const YELLOW = "&H0000D7FF";
const TITLE_SIZE = 0.085;
const CARD_SIZE = 0.088;
const CARD_WIDTH = 0.8;
const LINE_WIDTH = 0.86;
const SIDE_MARGIN = 0.05;
const PORTRAIT_SAFE_BOTTOM = 0.24;
const LANDSCAPE_SAFE_BOTTOM = 0.08;
const MAX_LINES = 2;
const MIN_CHARS = 6;
const TRAILING = /[，。,.、；;：:]+$/u;

const NEWLINE_TAG = "\\N";
const baseOf = (w: number, h: number) => Math.min(w, h);

export function cueChars(style: SubtitleStyleId, width: number, height: number): number {
  const spec = SUBTITLE_STYLES[style] ?? SUBTITLE_STYLES.bold;
  return Math.max(MIN_CHARS, Math.floor((width * LINE_WIDTH) / (spec.size * baseOf(width, height))));
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function safeBottom(width: number, height: number): number {
  return Math.round(height * (height > width ? PORTRAIT_SAFE_BOTTOM : LANDSCAPE_SAFE_BOTTOM));
}

function shotTexts(line: string, maxChars: number): string[] {
  return scriptSentences(line)
    .flatMap((s) => cueTexts(s, maxChars, MAX_LINES))
    .map((t) => t.replace(TRAILING, "").trim())
    .filter(Boolean);
}

export function shotCues(shots: Pick<Shot, "line" | "emphasis">[], spans: ShotSpan[], maxChars: number): FilmCue[] {
  return shots.flatMap((shot, i) => {
    const span = spans[i];
    if (!span || span.end <= span.start) return [];
    const texts = shotTexts(shot.line, maxChars);
    const weights = texts.map((t) => Math.max(1, textUnits(t)));
    const sum = weights.reduce((x, y) => x + y, 0);
    let cursor = span.start;
    return texts.map((text, k) => {
      const start = round3(cursor);
      cursor += ((span.end - span.start) * weights[k]) / sum;
      const end = k === texts.length - 1 ? span.end : round3(cursor);
      const hit = shot.emphasis && text.includes(shot.emphasis) ? { emphasis: shot.emphasis } : {};
      return { text: wrapText(text, maxChars).join(String.fromCharCode(10)), start, end, ...hit };
    });
  });
}

export function cardChars(width: number, height: number): number {
  return Math.max(MIN_CHARS, Math.floor((width * CARD_WIDTH) / (CARD_SIZE * baseOf(width, height))));
}

function stamp(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const rest = cs % 100;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h + ":" + pad(m) + ":" + pad(s) + "." + pad(rest);
}

const escapeAss = (s: string) => s.replace(/\\/g, "＼").replace(/\{/g, "｛").replace(/\}/g, "｝").replace(/\r?\n/g, "\\N");

function styleLine(name: string, font: string, size: number, o: { bold: boolean; box: boolean; outline: number; shadow: number; align: number; marginV: number; side: number }): string {
  const outlineColour = o.box ? HALF_BLACK : BLACK;
  return [
    "Style: " + name,
    font,
    Math.round(size),
    WHITE,
    WHITE,
    outlineColour,
    HALF_BLACK,
    o.bold ? -1 : 0,
    0,
    0,
    0,
    100,
    100,
    0,
    0,
    o.box ? 3 : 1,
    Math.round(o.outline * 10) / 10,
    Math.round(o.shadow * 10) / 10,
    o.align,
    o.side,
    o.side,
    Math.round(o.marginV),
    1,
  ].join(",");
}

export interface AssInput {
  width: number;
  height: number;
  style: SubtitleStyleId;
  font: string;
  cues: FilmCue[];
  title?: { text: string; end: number };
  cards?: { text: string; start: number; end: number }[];
}

export function assText(input: AssInput): string {
  const { width: w, height: h, font } = input;
  const base = baseOf(w, h);
  const spec = SUBTITLE_STYLES[input.style] ?? SUBTITLE_STYLES.bold;
  const side = Math.round(w * SIDE_MARGIN);
  const styles = [
    styleLine("Sub", font, spec.size * base, { bold: spec.bold, box: spec.box, outline: spec.outline * base, shadow: spec.shadow * base, align: 2, marginV: spec.marginV * h + safeBottom(w, h), side }),
    styleLine("Title", font, TITLE_SIZE * base, { bold: true, box: false, outline: 0.008 * base, shadow: 0.003 * base, align: 8, marginV: 0.12 * h, side }),
    styleLine("Card", font, CARD_SIZE * base, { bold: true, box: false, outline: 0.003 * base, shadow: 0.004 * base, align: 5, marginV: 0, side }),
  ];
  const cardMax = cardChars(w, h);
  const dialogue = (layer: number, start: number, end: number, style: string, text: string) =>
    "Dialogue: " + layer + "," + stamp(start) + "," + stamp(end) + "," + style + ",,0,0,0,," + text;
  const events: string[] = [];
  for (const c of input.cues) {
    let text = escapeAss(c.text);
    if (spec.emphasis && c.emphasis) {
      const word = escapeAss(c.emphasis);
      text = text.replace(word, "{\\c" + YELLOW + "&}" + word + "{\\c}");
    }
    events.push(dialogue(0, c.start, c.end, "Sub", text));
  }
  const titleMax = Math.max(MIN_CHARS, Math.floor((w * CARD_WIDTH) / (TITLE_SIZE * base)));
  const titleLines = wrapText(input.title?.text.trim() ?? "", titleMax);
  if (input.title && titleLines.length) events.push(dialogue(1, 0, input.title.end, "Title", "{\\fad(200,300)}" + titleLines.map(escapeAss).join(NEWLINE_TAG)));
  for (const card of input.cards ?? []) {
    const lines = wrapText(card.text.replace(/\n/g, ""), cardMax);
    if (lines.length) events.push(dialogue(1, card.start, card.end, "Card", "{\\fad(250,250)}" + lines.map(escapeAss).join(NEWLINE_TAG)));
  }
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: " + w,
    "PlayResY: " + h,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    ...styles,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events,
    "",
  ].join("\n");
}
