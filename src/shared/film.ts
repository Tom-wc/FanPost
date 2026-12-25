import { escapeFilterPath } from "./voice.ts";
import type { MotionId, TransitionId } from "./storyboard.ts";

export type XfadeId = Exclude<TransitionId, "auto" | "none">;

export const TRANSITIONS: { id: TransitionId; name: string }[] = [
  { id: "auto", name: "智能（硬切为主 + 段落转折叠化）" },
  { id: "fade", name: "淡入淡出" },
  { id: "dissolve", name: "溶解" },
  { id: "slideleft", name: "左滑" },
  { id: "slideup", name: "上滑" },
  { id: "wipeleft", name: "擦除" },
  { id: "circleopen", name: "圆形展开" },
  { id: "smoothleft", name: "平滑左移" },
  { id: "none", name: "全程硬切（无转场）" },
];

export type SegmentSource = { kind: "image"; file: string } | { kind: "video"; file: string; start?: number } | { kind: "card"; colors: [string, string] };

export interface FilmSegment {
  source: SegmentSource;
  seconds: number;
  motion: MotionId;
  jump?: boolean;
}

export interface FilmPlan {
  segments: FilmSegment[];
  transition: TransitionId;
  transitionSeconds: number;
  width: number;
  height: number;
  fps: number;
  voice: string;
  bgm?: string;
  bgmVolume?: number;
  grade?: boolean;
  ass: string;
  output: string;
}

export const FILM_FPS = 25;
export const TRANSITION_SECONDS = 0.5;
export const BGM_VOLUME = 0.25;
export const ZOOM = 0.12;
const PRESCALE = 2;
const FADE_OUT_SECONDS = 1.5;
const CARD_SPEED = 0.008;
const AUDIO_FORMAT = "aformat=sample_rates=44100:channel_layouts=stereo";
export const VOICE_POLISH = "highpass=f=85,acompressor=threshold=-18dB:ratio=2.2:attack=8:release=140";
export const VOICE_LOUDNESS = "loudnorm=I=-16:TP=-1.5:LRA=11";
export const BGM_LOUDNESS = "loudnorm=I=-25:TP=-2:LRA=11";
/** 放松一档后的电影调色：柔和对比与暖高光青暗部 + 极轻自然晕影，无硬边遮罩，不压暗整体亮度 */
export const FILM_GRADE =
  "eq=contrast=1.04:brightness=0.022:saturation=1.06:gamma=1.02," +
  "colorbalance=rs=-0.015:bs=0.022:rh=0.02:bh=-0.015," +
  "vignette=angle=PI/9";
const NORMALIZE = "format=yuv420p,setsar=1,settb=AVTB";

const fixed = (n: number) => n.toFixed(3);
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function effectiveTransition(nominal: number[], seconds: number): number {
  const shortest = Math.min(...nominal);
  return Number.isFinite(shortest) && shortest > 0 ? Math.min(seconds, shortest / 2) : 0;
}

/** 计算每一处镜头交界（共 n-1 处）实际使用的转场：auto 模式下仅保留 1~2 处 dissolve，其余硬切 */
export function edgeTransitions(segments: Pick<FilmSegment, "jump">[], transition: TransitionId): (XfadeId | "none")[] {
  const n = segments.length;
  if (n < 2) return [];
  if (transition === "none") return Array.from({ length: n - 1 }, () => "none");
  if (transition !== "auto") return Array.from({ length: n - 1 }, () => transition);

  const marked: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    if (segments[i].jump) marked.push(i);
  }
  let picks = marked.slice(0, 2);
  if (!picks.length) {
    if (n >= 8) picks = [Math.floor(n / 3) - 1, Math.floor((2 * n) / 3) - 1];
    else if (n >= 4) picks = [Math.floor(n / 2) - 1];
  }
  const set = new Set(picks.filter((i) => i >= 0 && i < n - 1));
  return Array.from({ length: n - 1 }, (_, i) => (set.has(i) ? "dissolve" : "none"));
}

export function clipLengthsForEdges(nominal: number[], edges: (XfadeId | "none")[], seconds: number): number[] {
  if (nominal.length < 2 || edges.every((e) => e === "none")) return nominal.map(round3);
  const t = effectiveTransition(nominal, seconds);
  return nominal.map((n, i) => round3(i < nominal.length - 1 && edges[i] !== "none" ? n + t : n));
}

export function clipLengths(nominal: number[], transition: TransitionId, seconds: number): number[] {
  const dummy = nominal.map(() => ({}));
  return clipLengthsForEdges(nominal, edgeTransitions(dummy, transition), seconds);
}

export function xfadeOffsets(nominal: number[], _seconds: number): number[] {
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i < nominal.length - 1; i++) {
    sum += nominal[i];
    out.push(round3(sum));
  }
  return out;
}

export function filmTotal(plan: Pick<FilmPlan, "segments">): number {
  return round3(plan.segments.reduce((a, s) => a + s.seconds, 0));
}

const CENTER_X = "iw/2-(iw/zoom/2)";
const CENTER_Y = "ih/2-(ih/zoom/2)";

function zoomExpr(motion: MotionId, frames: number): { z: string; x: string; y: string } {
  const p = "on/" + frames;
  const hold = String(1 + ZOOM);
  switch (motion) {
    case "push-in":
      return { z: "1+" + ZOOM + "*" + p, x: CENTER_X, y: CENTER_Y };
    case "pull-out":
      return { z: hold + "-" + ZOOM + "*" + p, x: CENTER_X, y: CENTER_Y };
    case "pan-left":
      return { z: hold, x: "(iw-iw/zoom)*(1-" + p + ")", y: CENTER_Y };
    case "pan-right":
      return { z: hold, x: "(iw-iw/zoom)*" + p, y: CENTER_Y };
    case "pan-up":
      return { z: hold, x: CENTER_X, y: "(ih-ih/zoom)*(1-" + p + ")" };
    case "pan-down":
      return { z: hold, x: CENTER_X, y: "(ih-ih/zoom)*" + p };
    default:
      return { z: "1", x: "0", y: "0" };
  }
}

export function motionFilter(motion: MotionId, seconds: number, width: number, height: number, fps: number): string {
  const frames = Math.max(1, Math.round(seconds * fps));
  const bw = width * PRESCALE;
  const bh = height * PRESCALE;
  const { z, x, y } = zoomExpr(motion, frames);
  return (
    "scale=" + bw + ":" + bh + ":force_original_aspect_ratio=increase,crop=" + bw + ":" + bh +
    ",zoompan=z='" + z + "':x='" + x + "':y='" + y + "':d=" + frames + ":s=" + width + "x" + height + ":fps=" + fps
  );
}

function segmentInput(seg: FilmSegment, length: number, plan: FilmPlan): string[] {
  const src = seg.source;
  if (src.kind === "image") return ["-i", src.file];
  if (src.kind === "video") return [...(src.start ? ["-ss", fixed(src.start)] : []), "-stream_loop", "-1", "-t", fixed(length), "-i", src.file];
  const gradient =
    "gradients=s=" + plan.width + "x" + plan.height + ":r=" + plan.fps + ":c0=" + src.colors[0] + ":c1=" + src.colors[1] +
    ":nb_colors=2:speed=" + CARD_SPEED + ":d=" + fixed(length);
  return ["-f", "lavfi", "-t", fixed(length), "-i", gradient];
}

function segmentFilter(seg: FilmSegment, index: number, length: number, plan: FilmPlan): string {
  const { width: w, height: h, fps } = plan;
  const label = "[s" + index + "]";
  if (seg.source.kind === "image") return "[" + index + ":v]" + motionFilter(seg.motion, length, w, h, fps) + "," + NORMALIZE + label;
  if (seg.source.kind === "video") {
    return (
      "[" + index + ":v]scale=" + w + ":" + h + ":force_original_aspect_ratio=increase,crop=" + w + ":" + h +
      ",fps=" + fps + ",trim=duration=" + fixed(length) + ",setpts=PTS-STARTPTS," + NORMALIZE + label
    );
  }
  return "[" + index + ":v]" + NORMALIZE + label;
}

function videoChain(plan: FilmPlan, nominal: number[], edges: (XfadeId | "none")[]): string[] {
  const n = plan.segments.length;
  if (n === 1) return ["[s0]null[vcat]"];
  if (edges.every((e) => e === "none")) {
    return [Array.from({ length: n }, (_, i) => "[s" + i + "]").join("") + "concat=n=" + n + ":v=1:a=0[vcat]"];
  }
  const t = effectiveTransition(nominal, plan.transitionSeconds);
  const offsets = xfadeOffsets(nominal, t);

  const groups: { start: number; end: number; afterEdge?: { index: number; kind: XfadeId } }[] = [];
  let gStart = 0;
  for (let i = 0; i < n - 1; i++) {
    const edge = edges[i];
    if (edge !== "none") {
      groups.push({ start: gStart, end: i, afterEdge: { index: i, kind: edge } });
      gStart = i + 1;
    }
  }
  groups.push({ start: gStart, end: n - 1 });

  const out: string[] = [];
  const groupLabels: string[] = [];
  for (const [gi, g] of groups.entries()) {
    const count = g.end - g.start + 1;
    if (count === 1) {
      groupLabels.push("[s" + g.start + "]");
    } else {
      const lbl = "[g" + gi + "]";
      const inputs = Array.from({ length: count }, (_, k) => "[s" + (g.start + k) + "]").join("");
      out.push(inputs + "concat=n=" + count + ":v=1:a=0" + lbl);
      groupLabels.push(lbl);
    }
  }

  let prev = groupLabels[0];
  for (let gi = 1; gi < groups.length; gi++) {
    const edge = groups[gi - 1].afterEdge!;
    const next = gi === groups.length - 1 ? "[vcat]" : "[x" + gi + "]";
    out.push(prev + groupLabels[gi] + "xfade=transition=" + edge.kind + ":duration=" + fixed(t) + ":offset=" + fixed(offsets[edge.index]) + next);
    prev = next;
  }
  return out;
}

function audioChain(plan: FilmPlan): string[] {
  const voice = plan.segments.length;
  const voiceFilter = VOICE_POLISH + "," + VOICE_LOUDNESS + "," + AUDIO_FORMAT;
  if (!plan.bgm) return ["[" + voice + ":a]" + voiceFilter + ",apad[aout]"];
  const total = filmTotal(plan);
  const fadeAt = Math.max(0, total - FADE_OUT_SECONDS);
  const volume = ((plan.bgmVolume ?? BGM_VOLUME) / BGM_VOLUME).toFixed(2);
  return [
    "[" + voice + ":a]" + voiceFilter + ",apad,asplit=2[vo][vk]",
    "[" + (voice + 1) + ":a]" + BGM_LOUDNESS + "," + AUDIO_FORMAT + ",volume=" + volume + "[bg]",
    "[bg][vk]sidechaincompress=threshold=0.02:ratio=12:attack=20:release=400[duck]",
    "[vo][duck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,afade=t=out:st=" + fixed(fadeAt) + ":d=" + fixed(FADE_OUT_SECONDS) + "[aout]",
  ];
}

function shouldGrade(plan: FilmPlan): boolean {
  if (!plan.grade) return false;
  return plan.segments.some((s) => s.source.kind !== "card");
}

export function filmGraph(plan: FilmPlan): string {
  if (!plan.segments.length) throw new Error("没有可以拼的镜头");
  const nominal = plan.segments.map((s) => s.seconds);
  const edges = edgeTransitions(plan.segments, plan.transition);
  const lengths = clipLengthsForEdges(nominal, edges, plan.transitionSeconds);
  const postChain = shouldGrade(plan)
    ? "[vcat]" + FILM_GRADE + ",ass=filename='" + escapeFilterPath(plan.ass) + "'[vout]"
    : "[vcat]ass=filename='" + escapeFilterPath(plan.ass) + "'[vout]";
  return [
    ...plan.segments.map((seg, i) => segmentFilter(seg, i, lengths[i], plan)),
    ...videoChain(plan, nominal, edges),
    postChain,
    ...audioChain(plan),
  ].join(";\n");
}

export function filmArgs(plan: FilmPlan, graphFile: string): string[] {
  const nominal = plan.segments.map((s) => s.seconds);
  const edges = edgeTransitions(plan.segments, plan.transition);
  const lengths = clipLengthsForEdges(nominal, edges, plan.transitionSeconds);
  return [
    "-y",
    "-hide_banner",
    ...plan.segments.flatMap((seg, i) => segmentInput(seg, lengths[i], plan)),
    "-i",
    plan.voice,
    ...(plan.bgm ? ["-stream_loop", "-1", "-i", plan.bgm] : []),
    "-filter_complex_script",
    graphFile,
    "-map",
    "[vout]",
    "-map",
    "[aout]",
    "-t",
    fixed(filmTotal(plan)),
    "-r",
    String(plan.fps),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    plan.output,
  ];
}
