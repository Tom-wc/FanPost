import { isLocalEndpoint, LOCAL_SLOW_HINT } from "../../shared/ai.ts";
import {
  buildImageBody,
  candidateImageUrls,
  extractImages,
  imageBaseOf,
  imageErrorHint,
  imageTimeoutOf,
  type ImageProvider,
} from "../../shared/ai-image.ts";

export interface GenerateImageResult {
  ok: boolean;
  images: string[];
  ms: number;
  baseUrl?: string;
  error?: string;
}

export interface GenerateImageOptions {
  size?: string;
  n?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

function headersFor(config: ImageProvider) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (config.apiKey) headers.authorization = "Bearer " + config.apiKey;
  return { ...headers, ...(config.headers || {}) };
}

function worthRetry(status: number, type: string) {
  if (status === 404 || status === 405) return true;
  return /text\/html/i.test(type);
}

async function inlineImage(ref: string, signal: AbortSignal): Promise<string> {
  if (!/^https?:\/\//i.test(ref)) return ref;
  try {
    const res = await fetch(ref, { signal });
    if (!res.ok) return ref;
    const type = res.headers.get("content-type") || "";
    if (!/^image\//i.test(type)) return ref;
    const buf = Buffer.from(await res.arrayBuffer());
    return "data:" + type.split(";")[0] + ";base64," + buf.toString("base64");
  } catch {
    return ref;
  }
}

export async function generateImage(config: ImageProvider, prompt: string, opts: GenerateImageOptions = {}): Promise<GenerateImageResult> {
  const started = Date.now();
  const urls = candidateImageUrls(config.baseUrl);
  if (!urls.length) return { ok: false, images: [], ms: 0, error: "接口地址为空，先填一个以 http:// 或 https:// 开头的地址" };
  if (!config.model.trim()) return { ok: false, images: [], ms: 0, error: "模型名是空的，点「获取列表」选一个" };
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? imageTimeoutOf(config.baseUrl);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort);
  try {
    const body = JSON.stringify(buildImageBody(config, prompt, { n: opts.n, size: opts.size }));
    let failure: GenerateImageResult | undefined;
    for (const url of urls) {
      const res = await fetch(url, { method: "POST", headers: headersFor(config), body, signal: controller.signal });
      const type = res.headers.get("content-type") || "";
      const payload = await res.text().catch(() => "");
      if (res.ok && !/text\/html/i.test(type)) {
        const baseUrl = imageBaseOf(url);
        const refs = extractImages(payload);
        if (!refs.length) return { ok: false, images: [], ms: Date.now() - started, baseUrl, error: imageErrorHint(res.status, payload) };
        const images = await Promise.all(refs.map((ref) => inlineImage(ref, controller.signal)));
        return { ok: true, images, ms: Date.now() - started, baseUrl };
      }
      failure = { ok: false, images: [], ms: Date.now() - started, error: imageErrorHint(res.status, payload) };
      if (!worthRetry(res.status, type)) break;
    }
    return failure || { ok: false, images: [], ms: Date.now() - started, error: "连不上接口" };
  } catch (error) {
    if (controller.signal.aborted) {
      const byUser = opts.signal?.aborted === true;
      return {
        ok: false,
        images: [],
        ms: Date.now() - started,
        error: byUser
          ? "已取消"
          : isLocalEndpoint(config.baseUrl)
            ? "等了 " + Math.round(timeoutMs / 1000) + " 秒还没出图。" + LOCAL_SLOW_HINT
            : "生图超时（" + Math.round(timeoutMs / 1000) + " 秒没响应）",
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, images: [], ms: Date.now() - started, error: /ENOTFOUND|EAI_AGAIN|getaddrinfo/.test(msg) ? "域名解析不了，检查地址有没有写错" : msg };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
