import { app } from "electron";
import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getFfmpegBinary, videoDurationSec } from "../video-cover";
import { spansFromDurations, SHOT_GAP_SECONDS, type ShotSpan } from "../../shared/storyboard";
import { synthesizeVoice, DEFAULT_VOICE } from "./tts";
import { synthesizeCloud } from "./tts-cloud";
import { loadVoiceConfig } from "./voice-config";
import { activeVoice, voiceReady, VOICE_ERRORS } from "../../shared/tts";

const STASH_DIR = "gen";
const execFileAsync = promisify(execFile);
const uniqueStem = () => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

export interface Narration {
  path: string;
  duration: number;
  engine: "cloud" | "system";
  provider: string;
}

export function stashFolder(): string {
  const root = path.join(app.getPath("userData"), STASH_DIR);
  const day = new Date().toISOString().slice(0, 10);
  const folder = path.join(root, day + "-" + Date.now().toString(36));
  mkdirSync(folder, { recursive: true });
  return folder;
}

export async function synthesizeNarration(text: string, engineRaw: unknown, voiceRaw?: unknown, rateRaw?: unknown): Promise<Narration> {
  const config = await loadVoiceConfig();
  const engine = engineRaw === "cloud" || engineRaw === "system" ? engineRaw : config.engine;
  const dir = path.join(app.getPath("userData"), "voice");
  mkdirSync(dir, { recursive: true });
  if (engine === "cloud") {
    const provider = activeVoice(config);
    if (!provider) throw new Error(VOICE_ERRORS.missing);
    if (!voiceReady(provider)) throw new Error(VOICE_ERRORS.notReady);
    const out = path.join(dir, "voice-" + uniqueStem() + ".mp3");
    const r = await synthesizeCloud(provider, text, out);
    return { path: r.path, duration: r.duration, engine: "cloud", provider: provider.name };
  }
  const voice = typeof voiceRaw === "string" && voiceRaw ? voiceRaw : DEFAULT_VOICE;
  const rate = Number.isFinite(Number(rateRaw)) ? Number(rateRaw) : 0;
  const out = path.join(dir, "voice-" + uniqueStem() + ".wav");
  const r = await synthesizeVoice(text, out, voice, rate);
  return { path: r.path, duration: r.duration, engine: "system", provider: voice };
}

export interface ShotNarration extends Narration {
  spans: ShotSpan[];
}

const LINE_CONCURRENCY = 3;

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function joinAudio(parts: Narration[], gap: number, output: string): Promise<void> {
  const binary = await getFfmpegBinary();
  const inputs = parts.flatMap((p) => ["-i", p.path]);
  const chains = parts.map((_, i) => "[" + i + ":a]aformat=sample_rates=44100:channel_layouts=stereo" + (i < parts.length - 1 ? ",apad=pad_dur=" + gap : "") + "[a" + i + "]");
  const graph = chains.join(";") + ";" + parts.map((_, i) => "[a" + i + "]").join("") + "concat=n=" + parts.length + ":v=0:a=1[out]";
  await execFileAsync(binary, ["-y", "-hide_banner", ...inputs, "-filter_complex", graph, "-map", "[out]", output], { windowsHide: true, timeout: JOIN_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 });
}

const JOIN_TIMEOUT_MS = 5 * 60 * 1000;

export async function narrateShots(lines: string[], engineRaw: unknown, voiceRaw?: unknown, rateRaw?: unknown): Promise<ShotNarration> {
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  if (!clean.length) throw new Error("没有可配音的台词");
  const parts = await mapLimited(clean, LINE_CONCURRENCY, (line) => synthesizeNarration(line, engineRaw, voiceRaw, rateRaw));
  const output = path.join(path.dirname(parts[0].path), "voice-" + Date.now().toString(36) + "-shots.wav");
  await joinAudio(parts, SHOT_GAP_SECONDS, output);
  const spans = spansFromDurations(parts.map((p) => p.duration), SHOT_GAP_SECONDS);
  const duration = (await videoDurationSec(output)) ?? spans[spans.length - 1].end;
  return { path: output, duration, engine: parts[0].engine, provider: parts[0].provider, spans };
}
