import { aiErrorText, isLocalEndpoint, maskKey, normalizeBaseUrl } from "./ai.ts";

export interface ImageProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  size?: string;
  headers?: Record<string, string>;
}

export interface ImageConfig {
  active: string;
  providers: ImageProvider[];
}

export interface ImageProviderTemplate {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  note: string;
}

export const EMPTY_IMAGE_CONFIG: ImageConfig = { active: "", providers: [] };
export const IMAGE_LOCAL_TIMEOUT_MS = 600_000;
export const IMAGE_CLOUD_TIMEOUT_MS = 180_000;
export const IMAGE_SIZE_OPTIONS = ["1024x1024", "1024x1536", "1536x1024", "1328x1328"];
export const IMAGE_MIN_COUNT = 1;
export const IMAGE_MAX_COUNT = 4;
export const IMAGE_PROVIDER_TEMPLATES: ImageProviderTemplate[] = [
  {
    id: "local",
    name: "本地生图工具（OpenAI 兼容）",
    baseUrl: "http://127.0.0.1:18080/v1",
    model: "",
    note: "本机工具填自己的地址和 Key，点「获取列表」从返回的模型名里选一个；首次出图要加载模型，等 1–3 分钟正常",
  },
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-image-1", note: "需填 API Key；模型名以「获取列表」为准" },
  { id: "siliconflow", name: "硅基流动", baseUrl: "https://api.siliconflow.cn/v1", model: "", note: "需填 API Key；点「获取列表」选生图模型，如 Kwai-Kolors 系列" },
  { id: "custom", name: "自定义（OpenAI 兼容）", baseUrl: "", model: "", note: "填厂商文档里的 base URL（一般以 /v1 结尾）和模型名，接口走 images/generations" },
];

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const hasVersionSeg = (base: string) => /\/v\d+[a-z]*$/i.test(base);

const cleanHeaders = (v: unknown): Record<string, string> | undefined => {
  if (!isRecord(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) if (typeof val === "string" && k.trim() && val.trim()) out[k.trim()] = val.trim();
  return Object.keys(out).length ? out : undefined;
};

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function imageEndpoint(baseUrl: string) {
  const base = normalizeBaseUrl(baseUrl);
  return /\/images\/generations$/i.test(base) ? base : base + "/images/generations";
}

export function candidateImageUrls(baseUrl: string): string[] {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) return [];
  if (/\/images\/generations$/i.test(base)) return [base];
  const list = [base + "/images/generations"];
  if (!hasVersionSeg(base)) list.push(base + "/v1/images/generations");
  return [...new Set(list)];
}

export function imageBaseOf(url: string) {
  return normalizeBaseUrl(url).replace(/\/images\/generations$/i, "");
}

function parseImageProvider(v: unknown, index: number): ImageProvider | undefined {
  if (!isRecord(v)) return undefined;
  const baseUrl = text(v.baseUrl);
  if (!/^https?:\/\//i.test(baseUrl)) return undefined;
  const model = text(v.model);
  if (!model) return undefined;
  const id = text(v.id) || "img" + index;
  const size = text(v.size);
  const headers = cleanHeaders(v.headers);
  return {
    id,
    name: text(v.name) || id,
    baseUrl: normalizeBaseUrl(baseUrl),
    apiKey: text(v.apiKey),
    model,
    ...(size ? { size } : {}),
    ...(headers ? { headers } : {}),
  };
}

export function parseImageConfig(raw: unknown): ImageConfig {
  const obj = typeof raw === "string" ? safeJson(raw) : raw;
  if (!isRecord(obj)) return { ...EMPTY_IMAGE_CONFIG };
  const list = Array.isArray(obj.providers) ? obj.providers : [];
  const providers: ImageProvider[] = [];
  list.forEach((item, i) => {
    const p = parseImageProvider(item, i);
    if (p && !providers.some((x) => x.id === p.id)) providers.push(p);
  });
  const active = text(obj.active);
  return { active: providers.some((p) => p.id === active) ? active : providers[0]?.id || "", providers };
}

export function activeImageProvider(config: ImageConfig): ImageProvider | undefined {
  return config.providers.find((p) => p.id === config.active);
}

export function imageProviderReady(p: ImageProvider | undefined): boolean {
  if (!p) return false;
  return Boolean(p.model) && Boolean(p.apiKey || isLocalEndpoint(p.baseUrl));
}

export interface ImageProviderView {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  keyMask: string;
  hasKey: boolean;
  size?: string;
  headers?: Record<string, string>;
}

export interface ImageConfigView {
  active: string;
  providers: ImageProviderView[];
}

export function toImageConfigView(config: ImageConfig): ImageConfigView {
  return {
    active: config.active,
    providers: config.providers.map((p) => ({
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      model: p.model,
      keyMask: maskKey(p.apiKey),
      hasKey: Boolean(p.apiKey),
      ...(p.size ? { size: p.size } : {}),
      ...(p.headers ? { headers: p.headers } : {}),
    })),
  };
}

export function imageTimeoutOf(baseUrl: string) {
  return isLocalEndpoint(baseUrl) ? IMAGE_LOCAL_TIMEOUT_MS : IMAGE_CLOUD_TIMEOUT_MS;
}

export function buildImageBody(p: Pick<ImageProvider, "model" | "size">, prompt: string, opts: { n?: number; size?: string } = {}) {
  const rawN = Math.round(Number(opts.n ?? 1));
  const n = Number.isFinite(rawN) ? Math.min(IMAGE_MAX_COUNT, Math.max(IMAGE_MIN_COUNT, rawN)) : IMAGE_MIN_COUNT;
  const size = text(opts.size ?? p.size);
  return { model: p.model, prompt, n, ...(size ? { size } : {}) };
}

function imageRef(v: unknown): string {
  const s = text(v);
  if (!s) return "";
  return /^data:image\//i.test(s) || /^https?:\/\//i.test(s) ? s : "";
}

function imageFromEntry(entry: unknown): string {
  if (typeof entry === "string") return imageRef(entry);
  if (!isRecord(entry)) return "";
  const b64 = text(entry.b64_json);
  if (b64) return /^data:image\//i.test(b64) ? b64 : "data:image/png;base64," + b64;
  return imageRef(entry.url);
}

export function extractImages(raw: string): string[] {
  const obj = safeJson(raw);
  if (!isRecord(obj)) return [];
  const lists = [Array.isArray(obj.data) ? obj.data : [], Array.isArray(obj.images) ? obj.images : []];
  const out: string[] = [];
  for (const list of lists) {
    for (const entry of list) {
      const ref = imageFromEntry(entry);
      if (ref && !out.includes(ref)) out.push(ref);
    }
  }
  if (!out.length && typeof obj.image === "string") {
    const ref = imageRef(obj.image) || imageFromEntry({ b64_json: obj.image });
    if (ref) out.push(ref);
  }
  return out;
}

export function imageErrorHint(status: number, body: string): string {
  const raw = (body || "").trim();
  if (status >= 200 && status < 300) {
    const text2 = aiErrorText(status, raw);
    if (raw && !/没给原因|接口返回/.test(text2)) return text2;
    return "接口通了，但没返回图片。模型可能只支持对话不支持生图，或返回格式不是 OpenAI 兼容（data[].b64_json / url）";
  }
  return aiErrorText(status, raw);
}
