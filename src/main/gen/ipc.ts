import { app, ipcMain, shell } from "electron";
import path from "node:path";
import { FEATURE_HOT } from "../../shared/license";
import { synthesizeCloud } from "./tts-cloud";
import { loadVoiceConfig, mergeVoiceKeys, saveVoiceConfig, voiceConfigView } from "./voice-config";
import { activeVoice, parseVoiceConfig, voiceReady, VOICE_ERRORS, type VoiceProvider } from "../../shared/tts";
import { activeProvider } from "../../shared/ai";
import { loadAiConfig } from "../ai";
import { loadStockKeys, saveStockKeys, stockView, testStockKeys } from "./stock";
import { stockSignupUrl } from "../../shared/stock";

const PROBE_TEXT = "这是一段配音测试，听一下声音和语速合不合适。";

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object");

async function probeProvider(raw: unknown): Promise<VoiceProvider | undefined | string> {
  const config = await loadVoiceConfig();
  const draft = isRecord(raw) && isRecord(raw.provider) ? raw.provider : undefined;
  if (!draft) return activeVoice(config);
  const parsed = parseVoiceConfig({ engine: "cloud", providers: [draft] }).providers[0];
  if (!parsed) return "配音服务商参数不对";
  const reuseAi = isRecord(raw) && raw.reuseAiKey === true;
  const aiKey = reuseAi ? activeProvider(await loadAiConfig())?.apiKey || "" : "";
  const key = parsed.apiKey || aiKey || config.providers.find((p) => p.id === parsed.id)?.apiKey || "";
  return { ...parsed, apiKey: key };
}

function registerVoice(gate: () => void) {
  ipcMain.handle("gen:voiceConfig", async () => voiceConfigView());

  ipcMain.handle("gen:voiceSave", async (_e, raw: unknown) => {
    gate();
    const reuseId = isRecord(raw) && typeof raw.reuseAiFor === "string" ? raw.reuseAiFor : "";
    let merged = await mergeVoiceKeys(parseVoiceConfig(raw));
    if (reuseId) {
      const ai = activeProvider(await loadAiConfig());
      if (!ai || !ai.apiKey.trim()) throw new Error("「设置 → AI 模型」里还没有可用的 API Key");
      merged = { ...merged, providers: merged.providers.map((p) => (p.id === reuseId ? { ...p, apiKey: ai.apiKey } : p)) };
    }
    await saveVoiceConfig(merged);
    return voiceConfigView();
  });

  ipcMain.handle("gen:voiceTest", async (_e, raw: unknown) => {
    gate();
    const provider = await probeProvider(raw);
    if (typeof provider === "string") return { ok: false, error: provider };
    if (!provider) return { ok: false, error: VOICE_ERRORS.missing };
    if (!voiceReady(provider)) return { ok: false, error: VOICE_ERRORS.notReady };
    const started = Date.now();
    const out = path.join(app.getPath("userData"), "voice", "probe-" + Date.now().toString(36) + ".mp3");
    try {
      const r = await synthesizeCloud(provider, PROBE_TEXT, out);
      return { ok: true, ms: Date.now() - started, seconds: Math.round(r.duration * 100) / 100 };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}

function registerStock(gate: () => void) {
  ipcMain.handle("gen:stockKeys", async () => {
    gate();
    return stockView(await loadStockKeys());
  });

  ipcMain.handle("gen:stockSave", async (_e, raw: unknown) => {
    gate();
    return saveStockKeys(raw);
  });

  ipcMain.handle("gen:stockTest", async () => {
    gate();
    return testStockKeys();
  });

  ipcMain.handle("gen:stockSignup", async (_e, source: unknown) => {
    gate();
    const url = stockSignupUrl(source);
    if (!url) throw new Error("这个链接不能打开");
    await shell.openExternal(url);
  });
}

export function registerGen(assertFeature: (feature: typeof FEATURE_HOT) => void) {
  const gate = () => assertFeature(FEATURE_HOT);
  registerVoice(gate);
  registerStock(gate);
}
