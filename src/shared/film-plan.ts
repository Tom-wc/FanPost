import type { FilmSegment } from "./film.ts";
import { filmKind, type FilmKindId, type Shot, type ShotSpan, type Storyboard, type SubtitleStyleId, type TransitionId } from "./storyboard.ts";
import { CARD_MOTIONS, hotVideoLines } from "./hot-card.ts";
import { videoSpec, type GenTarget } from "./gen-spec.ts";

export type VisualMode = "material" | "card";

export const CARD_PALETTES: [string, string][] = [
  ["0x0f172a", "0x1e293b"],
  ["0x111827", "0x1f2937"],
  ["0x18181b", "0x27272a"],
  ["0x0c1222", "0x172036"],
];

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;

export function isVideoFile(file: string): boolean {
  return VIDEO_EXT.test(file);
}

export interface SegmentOptions {
  mode: VisualMode;
  materials?: string[];
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function sourceFor(index: number, opts: SegmentOptions): FilmSegment["source"] {
  if (opts.mode === "card") return { kind: "card", colors: CARD_PALETTES[index % CARD_PALETTES.length] };
  const list = opts.materials ?? [];
  const file = list[index % list.length];
  return isVideoFile(file) ? { kind: "video", file } : { kind: "image", file };
}

export function filmSegments(shots: Shot[], spans: ShotSpan[], opts: SegmentOptions): FilmSegment[] {
  if (opts.mode === "material" && !opts.materials?.length) throw new Error("先选素材：图片或视频都可以");
  return shots.map((shot, i) => ({
    source: sourceFor(i, opts),
    seconds: round3(spans[i].end - spans[i].start),
    motion: shot.motion,
    ...(shot.jump ? { jump: true } : {}),
  }));
}

export interface HotFilmInput {
  title: string;
  body: string;
  frames: string[];
  platform: GenTarget;
}

export interface HotFilmSpec {
  storyboard: Storyboard;
  target: GenTarget;
  mode: "material";
  materials: string[];
  transition: TransitionId;
  subtitle: SubtitleStyleId;
  subtitles: false;
  showTitle: false;
}

const HOT_KIND = "talk";

function cardStoryboard(title: string, body: string, kind: FilmKindId, frameCount: number): Storyboard {
  const lines = hotVideoLines(title, body).slice(0, Math.max(1, frameCount));
  const shots: Shot[] = (lines.length ? lines : [title]).map((line, i) => ({ line, visual: line, motion: CARD_MOTIONS[i % CARD_MOTIONS.length] }));
  return { kind, title, topics: [], cover: title, shots };
}
const PORTRAIT_FALLBACK: GenTarget = "douyin";

export function hotFilmSpec(input: HotFilmInput): HotFilmSpec {
  if (!input.frames.length) throw new Error("没有可用的画面");
  const title = input.title.trim();
  const kind = filmKind(HOT_KIND);
  const storyboard = cardStoryboard(title, input.body, kind.id, input.frames.length);
  const size = videoSpec(input.platform);
  return {
    storyboard,
    target: size.height > size.width ? input.platform : PORTRAIT_FALLBACK,
    mode: "material",
    materials: input.frames,
    transition: kind.transition,
    subtitle: kind.subtitle,
    subtitles: false,
    showTitle: false,
  };
}
