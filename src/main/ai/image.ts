import { app, dialog, ipcMain } from "electron";
import { promises as fs } from "node:fs";
import path from "node:path";
import { sameEndpoint } from "../../shared/ai.ts";
import { IMAGE_SLOT_MAX, parseImageSize } from "../../shared/image-studio.ts";
import { newGrabDir, saveDataImage } from "../grab/images";
import { fetchImage } from "../grab/fetch";
import {
  activeImageProvider,
  imageProviderReady,
  parseImageConfig,
  toImageConfigView,
  type ImageConfig,
  type ImageProvider,
} from "../../shared/ai-image.ts";
import { readSealed, writeSealed } from "../secure-file";
import { listModels } from "./client";
import { generateImage } from "./image-client";

const FILE = () => path.join(app.getPath("userData"), "ai-image-config.json");
const TEST_PROMPT = "一只橘猫趴在窗台上晒太阳，水彩插画风格";
const BATCH_CONCURRENCY = 3;
const IMAGE_DATA_MAX_BYTES = 40 * 1024 * 1024;
const DATA_URL_RE = /^data:image\/(png|jpe?g|webp);base64,([a-z0-9+/=\s]+)$/i;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));

let cache: ImageConfig | undefined;

async function load(): Promise<ImageConfig> {
  if (cache) return cache;
  const raw = await readSealed(FILE()).catch(() => "");
  cache = parseImageConfig(raw);
  return cache;
}

async function save(next: ImageConfig): Promise<ImageConfig> {
  const config = parseImageConfig(next);
  cache = config;
  await writeSealed(FILE(), JSON.stringify(config));
  return config;
}

async function mergeKeys(incoming: ImageConfig): Promise<ImageConfig> {
  const current = await load();
  const providers = incoming.providers.map((p) => {
    if (p.apiKey) return p;
    const old = current.providers.find((x) => x.id === p.id && sameEndpoint(x.baseUrl, p.baseUrl));
    return old?.apiKey ? { ...p, apiKey: old.apiKey } : p;
  });
  return { active: incoming.active, providers };
}

async function draftOf(raw: unknown): Promise<{ provider?: ImageProvider; error?: string }> {
  const v = isRecord(raw) ? raw : {};
  const baseUrl = str(v.baseUrl);
  const model = str(v.model);
  const id = str(v.id);
  if (!baseUrl) return { error: "先填接口地址" };
  if (!/^https?:\/\//i.test(baseUrl)) return { error: "接口地址要以 http:// 或 https:// 开头" };
  if (!model) return { error: "先填模型名，或者点「获取列表」选一个" };
  let apiKey = str(v.apiKey);
  if (!apiKey && id) {
    const saved = await load();
    apiKey = saved.providers.find((p) => p.id === id && sameEndpoint(p.baseUrl, baseUrl))?.apiKey || "";
  }
  const size = str(v.size);
  const headers = isRecord(v.headers) ? (v.headers as Record<string, string>) : undefined;
  return { provider: { id, name: str(v.name) || id || "probe", baseUrl, model, apiKey, ...(size ? { size } : {}), ...(headers ? { headers } : {}) } };
}

interface BatchSlot {
  prompt: string;
  size?: string;
}

function readSlots(raw: unknown): { slots?: BatchSlot[]; error?: string } {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) return { error: "没有要生成的图" };
  if (list.length > IMAGE_SLOT_MAX) return { error: "一次最多生成 " + IMAGE_SLOT_MAX + " 张" };
  const slots: BatchSlot[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = isRecord(list[i]) ? list[i] : {};
    const prompt = str(item.prompt);
    if (!prompt) return { error: "第 " + (i + 1) + " 张还没有提示词" };
    const sizeRaw = str(item.size);
    if (sizeRaw && !parseImageSize(sizeRaw)) return { error: "第 " + (i + 1) + " 张的尺寸不对，要写成 宽x高（256–4096）" };
    const size = parseImageSize(sizeRaw);
    slots.push({ prompt, ...(size ? { size } : {}) });
  }
  return { slots };
}

async function mapLimited<T, R>(list: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let next = 0;
  const run = async () => {
    for (let i = next++; i < list.length; i = next++) out[i] = await worker(list[i], i);
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, run));
  return out;
}

function decodeImageData(raw: unknown): { bytes?: Buffer; error?: string } {
  const data = typeof raw === "string" ? raw.trim() : "";
  const m = DATA_URL_RE.exec(data);
  if (!m) return { error: "只有 png / jpg / webp 的 base64 图片能保存" };
  const bytes = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (!bytes.length) return { error: "图片内容是空的" };
  if (bytes.length > IMAGE_DATA_MAX_BYTES) return { error: "图片太大了，超过 40MB" };
  return { bytes };
}

export function registerImageAi() {
  ipcMain.handle("ai:image-config", async () => {
    const config = await load();
    const provider = activeImageProvider(config);
    return { ...toImageConfigView(config), ready: imageProviderReady(provider), templates: true };
  });

  ipcMain.handle("ai:image-save", async (_e, raw: unknown) => {
    const incoming = parseImageConfig(raw);
    const saved = await save(await mergeKeys(incoming));
    return { ...toImageConfigView(saved), ready: imageProviderReady(activeImageProvider(saved)) };
  });

  ipcMain.handle("ai:image-test", async (_e, id: unknown) => {
    const config = await load();
    const provider = config.providers.find((p) => p.id === id) || activeImageProvider(config);
    if (!provider) return { ok: false, ms: 0, error: "还没添加生图模型" };
    if (!imageProviderReady(provider)) return { ok: false, ms: 0, error: "这个生图模型缺少 API Key 或模型名" };
    const r = await generateImage(provider, TEST_PROMPT);
    return r.ok
      ? { ok: true, ms: r.ms, sample: r.images[0], model: provider.model }
      : { ok: false, ms: r.ms, error: r.error || "调用失败" };
  });

  ipcMain.handle("ai:image-probe", async (_e, raw: unknown) => {
    const { provider, error } = await draftOf(raw);
    if (!provider) return { ok: false, ms: 0, error };
    const r = await generateImage(provider, TEST_PROMPT);
    return { ok: r.ok, ms: r.ms, sample: r.images[0], baseUrl: r.baseUrl, model: provider.model, error: r.error };
  });

  ipcMain.handle("ai:image-models", async (_e, raw: unknown) => {
    const v = isRecord(raw) ? raw : {};
    const baseUrl = str(v.baseUrl);
    if (!baseUrl) return { ok: false, models: [], error: "先填接口地址" };
    if (!/^https?:\/\//i.test(baseUrl)) return { ok: false, models: [], error: "接口地址要以 http:// 或 https:// 开头" };
    const id = str(v.id);
    let apiKey = str(v.apiKey);
    if (!apiKey && id) {
      const saved = await load();
      apiKey = saved.providers.find((p) => p.id === id && sameEndpoint(p.baseUrl, baseUrl))?.apiKey || "";
    }
    const headers = isRecord(v.headers) ? (v.headers as Record<string, string>) : undefined;
    return listModels({ id: id || "image", name: "image", baseUrl, model: "-", apiKey, ...(headers ? { headers } : {}) });
  });

  ipcMain.handle("ai:image-generate-batch", async (_e, raw: unknown) => {
    const { slots, error } = readSlots(isRecord(raw) ? raw.slots : raw);
    if (!slots) return { ok: false, results: [], ms: 0, error };
    return runImageBatch(slots);
  });

  ipcMain.handle("ai:image-save-file", async (_e, raw: unknown) => {
    const v = isRecord(raw) ? raw : {};
    const { bytes, error } = decodeImageData(v.data);
    if (!bytes) return { ok: false, error };
    try {
      const dir = await newGrabDir();
      const file = await saveDataImage(bytes, dir, 1);
      if (!file) return { ok: false, error: "认不出图片格式，只有 png / jpg / webp 能存" };
      return { ok: true, path: file };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle("ai:image-export", async (_e, raw: unknown) => {
    const v = isRecord(raw) ? raw : {};
    const { bytes, error } = decodeImageData(v.data);
    if (!bytes) return { ok: false, error };
    const m = DATA_URL_RE.exec(String(v.data).trim());
    const ext = m && /png/i.test(m[1]) ? ".png" : m && /webp/i.test(m[1]) ? ".webp" : ".jpg";
    const base = str(v.name).replace(/[\\/:*?"<>|]/g, "").slice(0, 60) || "AI配图";
    const picked = await dialog.showSaveDialog({ title: "保存图片", defaultPath: path.join(app.getPath("pictures"), base + ext), filters: [{ name: "图片", extensions: [ext.slice(1)] }] });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    try {
      await fs.writeFile(picked.filePath, bytes);
      return { ok: true, path: picked.filePath };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });
}

export interface ImageBatchResult {
  ok: boolean;
  results: Array<{ ok: boolean; images: string[]; prompt: string; size: string; ms: number; error?: string }>;
  ms: number;
  model?: string;
  error?: string;
}

export async function runImageBatch(slots: BatchSlot[]): Promise<ImageBatchResult> {
  const started = Date.now();
  const provider = activeImageProvider(await load());
  if (!provider) return { ok: false, results: [], ms: 0, error: "还没添加生图模型，到「设置 → 功能设置 → 生图模型」里加一个" };
  if (!imageProviderReady(provider)) return { ok: false, results: [], ms: 0, error: "当前生图模型缺少 API Key 或模型名" };
  const results = await mapLimited(slots, BATCH_CONCURRENCY, async (slot) => {
    const r = await generateImage(provider, slot.prompt, { n: 1, size: slot.size });
    return { ok: r.ok, images: r.images, prompt: slot.prompt, size: slot.size || "", ms: r.ms, error: r.error };
  });
  return { ok: results.some((r) => r.ok), results, ms: Date.now() - started, model: provider.model };
}

export async function saveImageDataUrl(data: string, dir: string, index: number): Promise<string> {
  if (/^https?:\/\//i.test(data)) {
    const fetched = await fetchImage(data, "").catch(() => undefined);
    if (!fetched) return "";
    return (await saveDataImage(fetched.bytes, dir, index)) || "";
  }
  const { bytes } = decodeImageData(data);
  if (!bytes) return "";
  return (await saveDataImage(bytes, dir, index)) || "";
}

export const loadImageConfig = () => load();

export async function clearImageCache() {
  cache = undefined;
}
