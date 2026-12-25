import { app } from "electron";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { readSealed, writeSealed } from "../secure-file";
import { loadAiConfig } from "../ai";
import { completeChat } from "../ai/client";
import { activeProvider, providerReady } from "../../shared/ai";
import { buildPhotoTermMessages, buildTermMessages, chineseTerms, isFreshSearch, parseTerms, type StockClip, type StockKeys } from "../../shared/stock";
import { parsePixabayPhotos, pixabayPhotoUrl } from "../../shared/stock-photo";
import type { Shot } from "../../shared/storyboard";

const FILE = () => path.join(app.getPath("userData"), "stock-config.json");
const CACHE_DIR = () => path.join(app.getPath("userData"), "stock-cache");
const SEARCH_TIMEOUT_MS = 20000;
const DOWNLOAD_TIMEOUT_MS = 180000;
const TEST_TERM = "city";
const EMPTY: StockKeys = { pexels: "", pixabay: "" };

let cache: StockKeys | undefined;

export interface StockView {
  pexels: boolean;
  pixabay: boolean;
}

export async function loadStockKeys(): Promise<StockKeys> {
  if (cache) return cache;
  const raw = await readSealed(FILE()).catch(() => "");
  try {
    const json: unknown = raw ? JSON.parse(raw) : {};
    const obj = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
    cache = { pexels: String(obj.pexels ?? "").trim(), pixabay: String(obj.pixabay ?? "").trim() };
  } catch {
    cache = { ...EMPTY };
  }
  return cache;
}

export async function saveStockKeys(raw: unknown): Promise<StockView> {
  const current = await loadStockKeys();
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const field = (name: keyof StockKeys) => (typeof obj[name] === "string" ? String(obj[name]).trim() : current[name]);
  const next: StockKeys = { pexels: field("pexels"), pixabay: field("pixabay") };
  cache = next;
  await writeSealed(FILE(), JSON.stringify(next));
  return stockView(next);
}

export function stockView(keys: StockKeys): StockView {
  return { pexels: Boolean(keys.pexels), pixabay: Boolean(keys.pixabay) };
}

async function getJson(url: string, headers: Record<string, string>, label: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (res.status === 401 || res.status === 403 || res.status === 400) throw new Error(label + " 的 Key 不对或已失效，去设置里重新填");
    if (res.status === 429) throw new Error(label + " 请求太频繁，过一会儿再试");
    if (!res.ok) throw new Error(label + " 搜索失败：HTTP " + res.status);
    return await res.json();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error(label + " 连接超时，检查网络");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function cachedJson(url: string, headers: Record<string, string>, label: string): Promise<unknown> {
  const dir = path.join(CACHE_DIR(), "search");
  const file = path.join(dir, createHash("md5").update(url).digest("hex") + ".json");
  const saved = await fs
    .readFile(file, "utf8")
    .then((t) => JSON.parse(t) as { at: number; json: unknown })
    .catch(() => undefined);
  if (saved && isFreshSearch(saved.at, Date.now())) return saved.json;
  const json = await getJson(url, headers, label);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, JSON.stringify({ at: Date.now(), json }), "utf8");
  return json;
}

export async function testStockKeys(): Promise<{ ok: boolean; count: number; error?: string }> {
  const keys = await loadStockKeys();
  if (!keys.pixabay) return { ok: false, count: 0, error: "还没填 Pixabay Key" };
  try {
    const photos = parsePixabayPhotos(await cachedJson(pixabayPhotoUrl(TEST_TERM, keys.pixabay, "portrait"), {}, "Pixabay"));
    return { ok: photos.length > 0, count: photos.length, ...(photos.length ? {} : { error: "能连上但没搜到图片" }) };
  } catch (error) {
    return { ok: false, count: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function stockTerms(shots: Pick<Shot, "line" | "visual">[], subject: string): Promise<string[][]> {
  const config = await loadAiConfig();
  const provider = activeProvider(config);
  const fallback = shots.map((s) => chineseTerms(s.visual, subject));
  if (!provider || !providerReady(provider)) return fallback;
  const result = await completeChat(provider, buildTermMessages(shots, subject));
  if (!result.ok) return fallback;
  const terms = parseTerms(result.text, shots.length);
  return terms.map((t, i) => (t.length ? t : fallback[i]));
}

export async function photoTerms(pages: string[], subject: string): Promise<string[][]> {
  const config = await loadAiConfig();
  const provider = activeProvider(config);
  const fallback = pages.map((p) => chineseTerms(p, subject));
  if (!provider || !providerReady(provider)) return fallback;
  const result = await completeChat(provider, buildPhotoTermMessages(pages, subject));
  if (!result.ok) return fallback;
  const terms = parseTerms(result.text, pages.length, "pages");
  return terms.map((t, i) => (t.length ? t : fallback[i]));
}

export async function download(clip: StockClip, ext = ".mp4"): Promise<string> {
  const dir = CACHE_DIR();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, createHash("md5").update(clip.url).digest("hex") + ext);
  const hit = await fs.stat(file).catch(() => undefined);
  if (hit && hit.size > 0) return file;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(clip.url, { signal: controller.signal });
    if (!res.ok) throw new Error("素材下载失败：HTTP " + res.status);
    const temp = file + ".part";
    await fs.writeFile(temp, Buffer.from(await res.arrayBuffer()));
    await fs.rename(temp, file);
    return file;
  } finally {
    clearTimeout(timer);
  }
}
