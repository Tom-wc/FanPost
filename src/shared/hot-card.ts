import type { MotionId } from "./storyboard.ts";
import { narrationText } from "./voice.ts";
import { pointSections } from "./hot.ts";
import { clauseWrap } from "./subtitle-wrap.ts";
import { ZOOM } from "./film.ts";

export type CardKind = "cover" | "point";

export interface CardBox {
  size: number;
  lines: string[];
  lineHeight: number;
  top: number;
  textTop: number;
  height: number;
}

export const VIDEO_CARD_SAFE = { side: 0.1, top: 0.09, bottom: 0.24 };
export const CARD_MOTIONS: MotionId[] = ["push-in", "pull-out"];
export const NUMBER_SIZE = 0.16;
export const HINT_SIZE = 0.034;

const COVER_SIZES = [0.1, 0.09, 0.08, 0.07, 0.062];
const POINT_SIZES = [0.078, 0.07, 0.062, 0.056, 0.05, 0.045];
const COVER_LINES = 4;
const POINT_LINES = 8;
const COVER_LEADING = 1.3;
const POINT_LEADING = 1.5;
const NUMBER_GAP = 0.05;
const HINT_GAP = 0.04;

export function hotVideoLines(title: string, body: string): string[] {
  return hotVideoPages(title, body).map((p) => p.text);
}

export interface VideoPage {
  text: string;
  n: number;
}

export const PAGE_CHARS = 40;
const SENTENCE_END = /(?<=[。！？!?；;])/u;
const CLAUSE_END = /(?<=[，,、：:])/u;

const len = (s: string) => Array.from(s).length;

function pack(parts: string[], limit: number): string[] {
  const out: string[] = [];
  for (const part of parts) {
    const last = out[out.length - 1];
    if (last !== undefined && len(last + part) <= limit) out[out.length - 1] = last + part;
    else out.push(part);
  }
  return out;
}

export function splitPage(text: string, limit = PAGE_CHARS): string[] {
  const sentences = text.split(SENTENCE_END).map((s) => s.trim()).filter(Boolean);
  const pieces = sentences.flatMap((s) => (len(s) > limit ? pack(s.split(CLAUSE_END).filter(Boolean), limit) : [s]));
  return pack(pieces, limit);
}

export function hotVideoPages(title: string, body: string): VideoPage[] {
  const head = title.trim();
  const points = pointSections(body)
    .map((p) => narrationText(p.full))
    .filter(Boolean);
  const cover: VideoPage[] = head ? [{ text: head, n: 0 }] : [];
  return [...cover, ...points.flatMap((point, i) => splitPage(point).map((text) => ({ text, n: i + 1 })))];
}

function fit(text: string, width: number, sizes: number[], maxLines: number, W: number): { size: number; lines: string[] } {
  for (const ratio of sizes) {
    const size = Math.round(W * ratio);
    const lines = clauseWrap(text, Math.floor(width / size));
    if (lines.length <= maxLines) return { size, lines };
  }
  const size = Math.round(W * sizes[sizes.length - 1]);
  return { size, lines: clauseWrap(text, Math.floor(width / size)).slice(0, maxLines) };
}

export function videoCardLayout(text: string, W: number, H: number, kind: CardKind): CardBox {
  const isCover = kind === "cover";
  const width = (W * (1 - 2 * VIDEO_CARD_SAFE.side)) / (1 + ZOOM);
  const { size, lines } = fit(text, width, isCover ? COVER_SIZES : POINT_SIZES, isCover ? COVER_LINES : POINT_LINES, W);
  const lineHeight = Math.round(size * (isCover ? COVER_LEADING : POINT_LEADING));
  const header = isCover ? 0 : Math.round(W * (NUMBER_SIZE + NUMBER_GAP));
  const footer = isCover ? Math.round(W * (HINT_GAP + HINT_SIZE)) : 0;
  const height = header + lines.length * lineHeight + footer;
  const areaTop = H * VIDEO_CARD_SAFE.top;
  const areaBottom = H * (1 - VIDEO_CARD_SAFE.bottom);
  const top = Math.max(areaTop, Math.round((areaTop + areaBottom - height) / 2));
  return { size, lines, lineHeight, top, textTop: top + header, height };
}
