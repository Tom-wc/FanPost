import { app } from "electron";
import path from "node:path";
import { EMPTY_VOICE_CONFIG, parseVoiceConfig, toVoiceView, voiceReady, activeVoice, type VoiceConfig } from "../../shared/tts";
import { readSealed, writeSealed } from "../secure-file";

const FILE = () => path.join(app.getPath("userData"), "voice-config.json");

let cache: VoiceConfig | undefined;

export async function loadVoiceConfig(): Promise<VoiceConfig> {
  if (cache) return cache;
  const raw = await readSealed(FILE()).catch(() => "");
  cache = parseVoiceConfig(raw);
  return cache;
}

export async function saveVoiceConfig(next: VoiceConfig): Promise<VoiceConfig> {
  const config = parseVoiceConfig(next);
  cache = config;
  await writeSealed(FILE(), JSON.stringify(config));
  return config;
}

export async function mergeVoiceKeys(incoming: VoiceConfig): Promise<VoiceConfig> {
  const current = await loadVoiceConfig();
  const providers = incoming.providers.map((p) => {
    if (p.apiKey) return p;
    const old = current.providers.find((x) => x.id === p.id);
    return old?.apiKey ? { ...p, apiKey: old.apiKey } : p;
  });
  return { engine: incoming.engine, active: incoming.active, providers };
}

export async function voiceConfigView() {
  const config = await loadVoiceConfig();
  return { ...toVoiceView(config), configured: config.providers.length > 0 };
}

export async function activeVoiceProvider() {
  const config = await loadVoiceConfig();
  if (config.engine !== "cloud") return undefined;
  const p = activeVoice(config);
  return p && voiceReady(p) ? p : undefined;
}

export async function clearVoiceCache() {
  cache = undefined;
}
