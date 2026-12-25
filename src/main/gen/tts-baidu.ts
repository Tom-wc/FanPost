import type { VoiceProvider } from "../../shared/tts";
import { BAIDU_TTS_URL, baiduSpeechBody, baiduSpeechError, baiduTokenUrl, parseBaiduToken, splitBaiduText, type BaiduToken } from "../../shared/tts-baidu";

const TIMEOUT_MS = 60000;
const CUID = "fanpost";
const tokens = new Map<string, BaiduToken>();

async function fetchWithTimeout(url: string, init: RequestInit, label: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    throw new Error(e instanceof Error && e.name === "AbortError" ? label + "超时，检查网络" : "连不上" + label + "：" + (e instanceof Error ? e.message : String(e)));
  } finally {
    clearTimeout(timer);
  }
}

export async function baiduToken(p: VoiceProvider): Promise<string> {
  const key = (p.appId ?? "") + "|" + p.apiKey;
  const hit = tokens.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.token;
  const res = await fetchWithTimeout(baiduTokenUrl(p.appId ?? "", p.apiKey), { method: "POST" }, "百度鉴权");
  const json: unknown = await res.json().catch(() => ({}));
  const token = parseBaiduToken(json, Date.now());
  tokens.set(key, token);
  return token.token;
}

async function baiduChunk(p: VoiceProvider, text: string, token: string): Promise<Buffer> {
  const res = await fetchWithTimeout(BAIDU_TTS_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: baiduSpeechBody(text, token, p.voice, p.speed, CUID) }, "百度配音");
  const type = res.headers.get("content-type") || "";
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!/audio/i.test(type)) throw new Error(baiduSpeechError(bytes.toString("utf8")));
  if (!bytes.length) throw new Error("百度配音返回了空音频");
  return bytes;
}

export async function baiduSpeech(p: VoiceProvider, text: string): Promise<Uint8Array> {
  const chunks = splitBaiduText(text);
  if (!chunks.length) throw new Error("没有可配音的文本");
  const token = await baiduToken(p);
  const parts: Buffer[] = [];
  for (const chunk of chunks) parts.push(await baiduChunk(p, chunk, token));
  return new Uint8Array(Buffer.concat(parts));
}
