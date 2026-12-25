import { BAIDU_DEFAULT_VOICE, BAIDU_TTS_URL } from "./tts-baidu.ts";

export type VoiceKind = "baidu" | "openai" | "minimax" | "volc";
export type VoiceEngine = "system" | "cloud";

export interface VoiceProvider {
  id: string;
  name: string;
  kind: VoiceKind;
  baseUrl: string;
  apiKey: string;
  voice: string;
  model: string;
  speed: number;
  appId?: string;
  cluster?: string;
  groupId?: string;
}

export interface VoiceConfig {
  engine: VoiceEngine;
  active: string;
  providers: VoiceProvider[];
}

export interface VoiceProviderView {
  id: string;
  name: string;
  kind: VoiceKind;
  baseUrl: string;
  voice: string;
  model: string;
  speed: number;
  keyMask: string;
  hasKey: boolean;
  appId?: string;
  cluster?: string;
  groupId?: string;
}

export interface VoiceConfigView {
  engine: VoiceEngine;
  active: string;
  providers: VoiceProviderView[];
  ready: boolean;
}

export interface VoiceKindMeta {
  kind: VoiceKind;
  name: string;
  baseUrl: string;
  voice: string;
  model: string;
  keyLabel: string;
  help: string;
  needsAppId: boolean;
}

export const VOICE_KINDS: VoiceKindMeta[] = [
  {
    kind: "baidu",
    name: "百度智能云（免费额度）",
    baseUrl: BAIDU_TTS_URL,
    voice: BAIDU_DEFAULT_VOICE,
    model: "tts",
    keyLabel: "Secret Key",
    help: "百度智能云控制台 → 语音技术 → 创建应用，应用列表里复制 API Key 和 Secret Key；领免费资源后个人账号有一次性免费额度（臻品音色 1 万次）。音色从下拉里挑。",
    needsAppId: true,
  },
  {
    kind: "openai",
    name: "OpenAI 兼容（/audio/speech）",
    baseUrl: "https://api.siliconflow.cn/v1",
    voice: "FunAudioLLM/CosyVoice2-0.5B:alex",
    model: "FunAudioLLM/CosyVoice2-0.5B",
    keyLabel: "API Key",
    help: "硅基流动、智谱、OpenAI、Azure OpenAI 兼容端点都能用。地址一般以 /v1 结尾，音色填厂商文档里的 voice 名（硅基流动形如 FunAudioLLM/CosyVoice2-0.5B:alex）",
    needsAppId: false,
  },
  {
    kind: "minimax",
    name: "MiniMax（t2a_v2）",
    baseUrl: "https://api.minimax.chat",
    voice: "male-qingse",
    model: "speech-02-hd",
    keyLabel: "API Key",
    help: "音色填 MiniMax 的 voice_id（如 male-qingse、female-shaonv），有分组 GroupId 的话一并填上",
    needsAppId: false,
  },
  {
    kind: "volc",
    name: "火山引擎（豆包语音）",
    baseUrl: "https://openspeech.bytedance.com/api/v1/tts",
    voice: "zh_female_shuangkuaisisi_moon_bigtts",
    model: "volcano_tts",
    keyLabel: "Access Token",
    help: "火山控制台语音合成页里拿 App ID 和 Access Token；cluster（模型版本）默认 volcano_tts，大模型音色填 volcano_tts 即可，音色名如 zh_female_shuangkuaisisi_moon_bigtts",
    needsAppId: true,
  },
];

export const EMPTY_VOICE_CONFIG: VoiceConfig = { engine: "system", active: "", providers: [] };

export interface VoicePreset {
  value: string;
  label: string;
}

const cosy = (name: string) => "FunAudioLLM/CosyVoice2-0.5B:" + name;

export const VOICE_PRESETS: Record<VoiceKind, VoicePreset[]> = {
  baidu: [
    { value: "4100", label: "度小雯 · 女声，臻品，新闻播报" },
    { value: "4106", label: "度博文 · 男声，臻品，讲解" },
    { value: "4115", label: "度小贤 · 男声，臻品，电台" },
    { value: "4119", label: "度小鹿 · 女声，臻品，甜美" },
    { value: "4144", label: "度姗姗 · 女声，臻品，温柔" },
    { value: "5003", label: "度逍遥 · 男声，精品，情感" },
    { value: "5118", label: "度小鹿 · 女声，精品" },
    { value: "106", label: "度博文 · 男声，精品" },
    { value: "0", label: "度小美 · 女声，基础" },
    { value: "1", label: "度小宇 · 男声，基础" },
  ],
  openai: [
    { value: cosy("alex"), label: "Alex · 男声，沉稳" },
    { value: cosy("benjamin"), label: "Benjamin · 男声，偏低" },
    { value: cosy("charles"), label: "Charles · 男声，偏亮" },
    { value: cosy("david"), label: "David · 男声，年轻" },
    { value: cosy("anna"), label: "Anna · 女声，温柔" },
    { value: cosy("bella"), label: "Bella · 女声，明亮" },
    { value: cosy("claire"), label: "Claire · 女声，柔和" },
    { value: cosy("diana"), label: "Diana · 女声，成熟" },
  ],
  minimax: [
    { value: "male-qingse", label: "青涩青年 · 男声" },
    { value: "male-boyuan", label: "播音男声 · 男声" },
    { value: "male-junlang", label: "俊朗青年 · 男声" },
    { value: "female-shaonv", label: "少女 · 女声" },
    { value: "female-yujie", label: "御姐 · 女声" },
    { value: "female-chengshu", label: "成熟女声 · 女声" },
  ],
  volc: [
    { value: "zh_female_shuangkuaisisi_moon_bigtts", label: "爽快思思 · 女声" },
    { value: "zh_female_wanwanxiaohe_moon_bigtts", label: "湾湾小何 · 女声" },
    { value: "zh_female_kefunvsheng_mars_bigtts", label: "客服女声 · 女声" },
    { value: "zh_male_baqiqingshu_moon_bigtts", label: "霸气青叔 · 男声" },
    { value: "zh_male_yangguangqingnian_moon_bigtts", label: "阳光青年 · 男声" },
    { value: "zh_male_jingqiangkanye_moon_bigtts", label: "京腔侃爷 · 男声" },
  ],
};

export function voicePresets(kind: VoiceKind, current = ""): VoicePreset[] {
  const list = VOICE_PRESETS[kind] ?? [];
  const v = current.trim();
  if (!v || list.some((p) => p.value === v)) return list;
  return [{ value: v, label: v + "（当前）" }, ...list];
}

export const SPEED_MIN = 0.5;
export const SPEED_MAX = 2;
export const VOICE_TEXT_MAX = 4000;

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

const isKind = (v: string): v is VoiceKind => v === "baidu" || v === "openai" || v === "minimax" || v === "volc";

export function normalizeVoiceBase(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function kindMeta(kind: VoiceKind): VoiceKindMeta {
  return VOICE_KINDS.find((k) => k.kind === kind) ?? VOICE_KINDS[0];
}

export function clampSpeed(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, n)) * 100) / 100;
}

function parseProvider(v: unknown, index: number): VoiceProvider | undefined {
  if (!isRecord(v)) return undefined;
  const kindRaw = text(v.kind);
  if (!isKind(kindRaw)) return undefined;
  const meta = kindMeta(kindRaw);
  const baseUrl = normalizeVoiceBase(text(v.baseUrl) || meta.baseUrl);
  if (!/^https?:\/\//i.test(baseUrl)) return undefined;
  const id = text(v.id) || "v" + index;
  const appId = text(v.appId);
  return {
    id,
    name: text(v.name) || meta.name,
    kind: kindRaw,
    baseUrl,
    apiKey: text(v.apiKey),
    voice: text(v.voice) || meta.voice,
    model: text(v.model) || meta.model,
    speed: clampSpeed(v.speed),
    ...(appId ? { appId } : {}),
    ...(text(v.cluster) ? { cluster: text(v.cluster) } : {}),
    ...(text(v.groupId) ? { groupId: text(v.groupId) } : {}),
  };
}

export function parseVoiceConfig(raw: unknown): VoiceConfig {
  const obj = typeof raw === "string" ? (() => {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return undefined;
    }
  })() : raw;
  if (!isRecord(obj)) return { ...EMPTY_VOICE_CONFIG, providers: [] };
  const list = Array.isArray(obj.providers) ? obj.providers : [];
  const providers: VoiceProvider[] = [];
  list.forEach((item, i) => {
    const p = parseProvider(item, i);
    if (p && !providers.some((x) => x.id === p.id)) providers.push(p);
  });
  const active = text(obj.active);
  const engine: VoiceEngine = obj.engine === "cloud" && providers.length ? "cloud" : "system";
  return {
    engine,
    active: providers.some((p) => p.id === active) ? active : providers[0]?.id || "",
    providers,
  };
}

export function activeVoice(config: VoiceConfig): VoiceProvider | undefined {
  return config.providers.find((p) => p.id === config.active);
}

export function voiceReady(p: VoiceProvider | undefined): boolean {
  if (!p) return false;
  if (!p.apiKey) return false;
  if (p.kind === "volc" || p.kind === "baidu") return Boolean(p.appId && p.voice);
  return Boolean(p.voice);
}

export function maskVoiceKey(key: string): string {
  const k = key.trim();
  if (!k) return "";
  if (k.length <= 8) return "••••";
  return k.slice(0, 3) + "••••" + k.slice(-4);
}

export function toVoiceView(config: VoiceConfig): VoiceConfigView {
  return {
    engine: config.engine,
    active: config.active,
    ready: config.engine === "cloud" ? voiceReady(activeVoice(config)) : true,
    providers: config.providers.map((p) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      baseUrl: p.baseUrl,
      voice: p.voice,
      model: p.model,
      speed: p.speed,
      keyMask: maskVoiceKey(p.apiKey),
      hasKey: Boolean(p.apiKey),
      ...(p.appId ? { appId: p.appId } : {}),
      ...(p.cluster ? { cluster: p.cluster } : {}),
      ...(p.groupId ? { groupId: p.groupId } : {}),
    })),
  };
}

export interface SpeechRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export function speechEndpoint(p: VoiceProvider): string {
  const base = normalizeVoiceBase(p.baseUrl);
  if (p.kind === "openai") {
    if (/\/audio\/speech$/i.test(base)) return base;
    return base + "/audio/speech";
  }
  if (p.kind === "minimax") {
    const path = /\/t2a_v2$/i.test(base) ? base : base + "/v1/t2a_v2";
    return p.groupId ? path + (path.includes("?") ? "&" : "?") + "GroupId=" + encodeURIComponent(p.groupId) : path;
  }
  return base;
}

export function buildSpeechRequest(p: VoiceProvider, raw: string, requestId = ""): SpeechRequest {
  const body = raw.trim().slice(0, VOICE_TEXT_MAX);
  if (!body) throw new Error("没有可配音的文本");
  const url = speechEndpoint(p);
  if (p.kind === "openai") {
    return {
      url,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + p.apiKey },
      body: JSON.stringify({
        model: p.model,
        input: body,
        voice: p.voice,
        speed: p.speed,
        response_format: "mp3",
      }),
    };
  }
  if (p.kind === "minimax") {
    return {
      url,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + p.apiKey },
      body: JSON.stringify({
        model: p.model,
        text: body,
        stream: false,
        voice_setting: { voice_id: p.voice, speed: p.speed, vol: 1, pitch: 0 },
        audio_setting: { sample_rate: 32000, bitrate: 128000, format: "mp3", channel: 1 },
      }),
    };
  }
  return {
    url,
    headers: { "Content-Type": "application/json", Authorization: "Bearer;" + p.apiKey },
    body: JSON.stringify({
      app: { appid: p.appId || "", token: p.apiKey, cluster: p.cluster || "volcano_tts" },
      user: { uid: "fanpost" },
      audio: { voice_type: p.voice, encoding: "mp3", speed_ratio: p.speed, rate: 24000 },
      request: {
        reqid: (requestId || Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).replace(/[^a-zA-Z0-9]/g, ""),
        text: body,
        operation: "query",
        with_frontend: 1,
        frontend_type: "unitTson",
      },
    }),
  };
}

const looksAudio = (type: string) => /audio|mpeg|octet-stream/i.test(type);

function audioFromBase64(raw: string): Uint8Array {
  const clean = raw.replace(/^data:[^,]+,/, "").trim();
  if (!clean) throw new Error("配音接口没有返回音频");
  return new Uint8Array(Buffer.from(clean, "base64"));
}

function audioFromHex(raw: string): Uint8Array {
  const clean = raw.trim();
  if (!clean || !/^[0-9a-f]+$/i.test(clean)) throw new Error("配音接口返回的音频不是十六进制，检查接口格式");
  return new Uint8Array(Buffer.from(clean, "hex"));
}

export class VoiceError extends Error {}

export function parseSpeechResponse(p: VoiceProvider, status: number, contentType: string, bytes: Uint8Array): Uint8Array {
  if (status < 200 || status >= 300) throw new VoiceError(voiceErrorText(status, Buffer.from(bytes).toString("utf8")));
  if (looksAudio(contentType)) {
    if (!bytes.length) throw new VoiceError("配音接口返回了空音频");
    return bytes;
  }
  const raw = Buffer.from(bytes).toString("utf8").trim();
  if (!raw) throw new VoiceError("配音接口返回了空内容");
  if (/^<(!doctype|html)/i.test(raw)) throw new VoiceError("这个地址返回的是网页，不是配音接口，检查接口地址");
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw new VoiceError("配音接口返回的内容看不懂：" + raw.slice(0, 120));
  }
  if (!isRecord(obj)) throw new VoiceError("配音接口返回的内容看不懂");
  if (p.kind === "minimax") {
    const resp = isRecord(obj.base_resp) ? obj.base_resp : {};
    const code = Number(resp.status_code ?? 0);
    if (code !== 0) throw new VoiceError("MiniMax 返回错误（" + code + "）：" + (text(resp.status_msg) || "没给原因"));
    const data = isRecord(obj.data) ? obj.data : {};
    return audioFromHex(text(data.audio));
  }
  if (p.kind === "volc") {
    const code = Number(obj.code ?? -1);
    if (code !== 3000) throw new VoiceError("火山返回错误（" + code + "）：" + (text(obj.message) || "没给原因"));
    const data = text(obj.data);
    if (!data) throw new VoiceError("火山没有返回音频，检查音色名和 cluster");
    return audioFromBase64(data);
  }
  const nested = isRecord(obj.data) ? obj.data : undefined;
  const b64 = text(obj.audio) || text(obj.audio_base64) || (nested ? text(nested.audio) || text(nested.audio_base64) : "");
  if (b64) return audioFromBase64(b64);
  const link = text(obj.url) || (nested ? text(nested.url) : "");
  if (link) throw new VoiceError("这家返回的是音频下载地址，不是音频本身，暂不支持：" + link.slice(0, 80));
  throw new VoiceError("配音接口返回里没有音频字段：" + raw.slice(0, 120));
}

export function voiceErrorText(status: number, raw: string): string {
  const brief = (raw || "").replace(/\s+/g, " ").trim().slice(0, 150);
  let msg = brief;
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const err = isRecord(obj) ? obj.error : undefined;
    if (typeof err === "string") msg = err;
    else if (isRecord(err)) msg = text(err.message) || text(err.msg);
    if (!msg) msg = text(obj.message) || text(obj.msg) || brief;
  } catch {
    void 0;
  }
  const low = msg.toLowerCase();
  if (status === 401 || /invalid.*(token|key)|unauthorized|令牌|鉴权/.test(low)) return "Key 不对或已失效（HTTP 401），检查有没有复制完整";
  if (status === 402 || /quota|balance|insufficient|余额|额度/.test(low)) return "账户余额或额度不够了（HTTP 402）";
  if (status === 403) return "这个 Key 没有配音权限（HTTP 403）";
  if (status === 404) return "配音接口地址不存在（HTTP 404），检查地址和有没有写错路径";
  if (status === 429) return "请求太频繁被限流了（HTTP 429），等一会儿再试";
  if (status >= 500) return "服务端出错（HTTP " + status + "）：" + (brief || "没给原因");
  return "配音接口返回 " + status + "：" + (msg || "没给原因");
}

export const VOICE_ERRORS = {
  missing: "还没配置云端配音。到「设置 → 配音」里选一家、填上 Key，或者改回系统离线语音。",
  notReady: "云端配音缺少 Key 或音色，去「设置 → 配音」补上。",
} as const;
