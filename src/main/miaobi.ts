import { app, ipcMain, type BrowserWindow } from "electron";
import { promises as fs } from "node:fs";
import path from "node:path";
import { activeProvider, AI_ERRORS, providerReady } from "../shared/ai.ts";
import { LENGTHS, miaobiMessages, parseArticle, parseStyles, REFERENCE_MAX, type MiaobiLength, type MiaobiMode, type MiaobiStyle } from "../shared/miaobi.ts";
import { aiStyleText } from "../shared/hot-ai-image.ts";
import { applyMiaobiPrompts, buildMiaobiImageMessages, miaobiImageSlots, parseMiaobiImagePrompts, type MiaobiImageSource } from "../shared/miaobi-images.ts";
import type { ImageSlot } from "../shared/image-studio.ts";
import { loadAiConfig } from "./ai";
import { completeChat, streamChat } from "./ai/client";
import { grabMpArticle } from "./grab/mp-import";

interface Deps {
  win: () => BrowserWindow | null;
  assertLicensed: () => void;
}

const FILE = () => path.join(app.getPath("userData"), "miaobi-styles.json");
const RUN_TIMEOUT_MS = 300_000;
const PROMPT_TIMEOUT_MS = 60_000;
const TOPIC_MAX = 200;
const IMAGE_BODY_MAX = 20_000;
const MODES: MiaobiMode[] = ["write", "remake", "humanize"];
const running = new Map<string, AbortController>();

const str = (v: unknown, max: number) => (typeof v === "string" ? Array.from(v.trim()).slice(0, max).join("") : "");

async function loadStyles(): Promise<MiaobiStyle[]> {
  const raw = await fs.readFile(FILE(), "utf8").catch(() => "[]");
  try {
    return parseStyles(JSON.parse(raw));
  } catch {
    return parseStyles([]);
  }
}

async function saveStyles(raw: unknown): Promise<MiaobiStyle[]> {
  const styles = parseStyles(raw);
  await fs.writeFile(FILE(), JSON.stringify(styles.filter((s) => !s.builtin)), "utf8");
  return styles;
}

async function provider() {
  const p = activeProvider(await loadAiConfig());
  if (!p) throw new Error(AI_ERRORS.missing);
  if (!providerReady(p)) throw new Error(AI_ERRORS.notReady);
  return p;
}

function parseRun(raw: unknown) {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const mode = MODES.includes(v.mode as MiaobiMode) ? (v.mode as MiaobiMode) : "write";
  const length = (Object.keys(LENGTHS) as MiaobiLength[]).includes(v.length as MiaobiLength) ? (v.length as MiaobiLength) : "medium";
  const req = { mode, length, topic: str(v.topic, TOPIC_MAX), reference: str(v.reference, REFERENCE_MAX), styleId: str(v.styleId, 64) };
  if (mode === "write" && !req.topic) throw new Error("先填要写的主题");
  if (mode !== "write" && !req.reference) throw new Error(mode === "remake" ? "先贴参考文章的链接或原文" : "先选一篇文章或贴上要改的原文");
  return { requestId: str(v.requestId, 80), req };
}

async function run(deps: Deps, raw: unknown) {
  deps.assertLicensed();
  const { requestId, req } = parseRun(raw);
  if (!requestId) throw new Error("缺少请求编号");
  const p = await provider();
  const style = (await loadStyles()).find((s) => s.id === req.styleId)?.prompt;
  const controller = new AbortController();
  running.set(requestId, controller);
  try {
    const result = await streamChat(p, miaobiMessages({ ...req, ...(style ? { style } : {}) }), {
      signal: controller.signal,
      timeoutMs: RUN_TIMEOUT_MS,
      onDelta: (delta) => deps.win()?.webContents.send("miaobi:delta", { requestId, delta }),
    });
    if (!result.ok) return { ok: false as const, error: result.error || "写作失败，稍后再试" };
    return { ok: true as const, article: parseArticle(result.text), model: p.model };
  } finally {
    running.delete(requestId);
  }
}

async function grabReference(deps: Deps, raw: unknown) {
  deps.assertLicensed();
  const url = str(raw, 2000);
  if (!/^https?:\/\//i.test(url)) throw new Error("链接要以 http:// 或 https:// 开头");
  const g = await grabMpArticle(url);
  if (!g.text.trim()) throw new Error("这篇文章没有可用的文字，换一篇或直接贴原文");
  return { title: g.title, text: g.text, url: g.source.url };
}

function readImageSource(raw: unknown): MiaobiImageSource & { style: string } {
  const v = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const styleIn = v.aiStyle && typeof v.aiStyle === "object" && !Array.isArray(v.aiStyle) ? (v.aiStyle as Record<string, unknown>) : {};
  return {
    title: str(v.title, TOPIC_MAX),
    body: str(v.body, IMAGE_BODY_MAX),
    topic: str(v.topic, TOPIC_MAX),
    style: aiStyleText(styleIn.id, styleIn.custom),
  };
}

async function imageSlots(deps: Deps, raw: unknown): Promise<ImageSlot[]> {
  deps.assertLicensed();
  const src = readImageSource(raw);
  const fallback = miaobiImageSlots(src);
  if (!fallback.length) return fallback;
  const p = activeProvider(await loadAiConfig());
  if (!p || !providerReady(p)) return fallback;
  const result = await completeChat(p, buildMiaobiImageMessages(src, src.style), { timeoutMs: PROMPT_TIMEOUT_MS }).catch(() => undefined);
  if (!result?.ok) return fallback;
  return applyMiaobiPrompts(fallback, parseMiaobiImagePrompts(result.text, fallback.length));
}

export function registerMiaobi(deps: Deps) {
  ipcMain.handle("miaobi:styles", () => loadStyles());
  ipcMain.handle("miaobi:save-styles", (_e, raw: unknown) => saveStyles(raw));
  ipcMain.handle("miaobi:grab", (_e, url: unknown) => grabReference(deps, url));
  ipcMain.handle("miaobi:run", (_e, raw: unknown) => run(deps, raw));
  ipcMain.handle("miaobi:image-slots", (_e, raw: unknown) => imageSlots(deps, raw));
  ipcMain.handle("miaobi:cancel", (_e, requestId: unknown) => {
    if (typeof requestId === "string") running.get(requestId)?.abort();
    return true;
  });
}
