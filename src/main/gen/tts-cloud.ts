import { promises as fs } from "node:fs";
import path from "node:path";
import { buildSpeechRequest, parseSpeechResponse, type VoiceProvider } from "../../shared/tts";
import { videoDurationSec } from "../video-cover";
import { baiduSpeech } from "./tts-baidu";

const TIMEOUT_MS = 120000;

async function writeAudio(outPath: string, audio: Uint8Array) {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, audio);
  const stat = await fs.stat(outPath).catch(() => undefined);
  if (!stat || stat.size <= 0) throw new Error("配音接口返回的音频是空的");
  const duration = await videoDurationSec(outPath);
  if (!duration) throw new Error("读不出配音时长，换一家或换个格式再试");
  return { path: outPath, duration };
}

export async function synthesizeCloud(provider: VoiceProvider, text: string, outPath: string) {
  const body = text.trim();
  if (!body) throw new Error("没有可配音的文本");
  if (provider.kind === "baidu") return writeAudio(outPath, await baiduSpeech(provider, body));
  const req = buildSpeechRequest(provider, body);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let status = 0;
  let type = "";
  let bytes: Uint8Array;
  try {
    const res = await fetch(req.url, { method: "POST", headers: req.headers, body: req.body, signal: controller.signal });
    status = res.status;
    type = res.headers.get("content-type") || "";
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    const msg = e instanceof Error && e.name === "AbortError" ? "配音超过 " + TIMEOUT_MS / 1000 + " 秒没返回，文本可能太长或网络不通" : "连不上配音接口：" + (e instanceof Error ? e.message : String(e));
    throw new Error(msg);
  } finally {
    clearTimeout(timer);
  }
  return writeAudio(outPath, parseSpeechResponse(provider, status, type, bytes));
}
