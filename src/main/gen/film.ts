import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getFfmpegBinary } from "../video-cover";
import type { ShotNarration } from "./narration";
import { videoSpec, type GenTarget } from "../../shared/gen-spec";
import type { ShotSpan, Storyboard, SubtitleStyleId, TransitionId } from "../../shared/storyboard";
import { assText, cardChars, cueChars, shotCues } from "../../shared/film-ass";
import { filmArgs, filmGraph, filmTotal, FILM_FPS, TRANSITION_SECONDS, type FilmPlan } from "../../shared/film";
import { subtitleFont } from "../../shared/system-voice";
import { filmSegments, type VisualMode } from "../../shared/film-plan";

const execFileAsync = promisify(execFile);
const COMPOSE_TIMEOUT_MS = 30 * 60 * 1000;
const TITLE_SECONDS = 3;
const FONT = subtitleFont(process.platform);
const STEM_MAX = 30;

export interface FilmJob {
  storyboard: Storyboard;
  target: GenTarget;
  mode: VisualMode;
  materials: string[];
  transition: TransitionId;
  subtitle: SubtitleStyleId;
  subtitles?: boolean;
  showTitle: boolean;
  grade?: boolean;
  bgm?: string;
  bgmVolume?: number;
}

export interface FilmDeps {
  folder: string;
  narrate: (lines: string[]) => Promise<ShotNarration>;
}

export interface FilmResult {
  path: string;
  seconds: number;
  shots: number;
  width: number;
  height: number;
  voice: string;
}

function subtitleFile(job: FilmJob, spans: ShotSpan[], size: { width: number; height: number }, folder: string): string {
  const shots = job.storyboard.shots;
  const isCard = job.mode === "card";
  const total = spans[spans.length - 1]?.end ?? 0;
  const heading = (job.storyboard.cover || job.storyboard.title).trim();
  const repeatsLine = heading !== "" && (shots[0]?.line ?? "").includes(heading);
  const title = job.showTitle && heading && !isCard && !repeatsLine ? { text: heading, end: Math.min(TITLE_SECONDS, total) } : undefined;
  const blank = shots.map((s) => ({ ...s, line: "" }));
  const cues = !isCard && job.subtitles !== false ? shots : blank;
  const text = assText({
    width: size.width,
    height: size.height,
    style: job.subtitle,
    font: FONT,
    cues: shotCues(cues, spans, cueChars(job.subtitle, size.width, size.height)),
    ...(title ? { title } : {}),
    cards: shotCues(isCard ? shots : blank, spans, cardChars(size.width, size.height)),
  });
  const file = path.join(folder, "subtitle.ass");
  writeFileSync(file, text, "utf8");
  return file;
}

function fileStem(title: string): string {
  return title.replace(/[\\/:*?"<>|\s]+/g, "").slice(0, STEM_MAX) || "成片";
}

export async function makeFilm(job: FilmJob, deps: FilmDeps): Promise<FilmResult> {
  const shots = job.storyboard.shots;
  if (!shots.length) throw new Error("分镜是空的");
  const narration = await deps.narrate(shots.map((s) => s.line));
  const spans = narration.spans;
  const size = videoSpec(job.target);
  const plan: FilmPlan = {
    segments: filmSegments(shots, spans, { mode: job.mode, materials: job.materials }),
    transition: job.transition,
    transitionSeconds: TRANSITION_SECONDS,
    width: size.width,
    height: size.height,
    fps: FILM_FPS,
    voice: narration.path,
    ...(job.grade ? { grade: true } : {}),
    ...(job.bgm ? { bgm: job.bgm, bgmVolume: job.bgmVolume } : {}),
    ass: subtitleFile(job, spans, size, deps.folder),
    output: path.join(deps.folder, fileStem(job.storyboard.title) + "-" + size.width + "x" + size.height + ".mp4"),
  };
  const graphFile = path.join(deps.folder, "graph.txt");
  writeFileSync(graphFile, filmGraph(plan), "utf8");
  const binary = await getFfmpegBinary();
  await execFileAsync(binary, filmArgs(plan, graphFile), { windowsHide: true, timeout: COMPOSE_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 });
  return { path: plan.output, seconds: Math.round(filmTotal(plan)), shots: shots.length, width: size.width, height: size.height, voice: narration.provider };
}
