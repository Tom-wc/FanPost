export const BAIDU_TOKEN_URL = "https://aip.baidubce.com/oauth/2.0/token";
export const BAIDU_TTS_URL = "https://tsn.baidu.com/text2audio";
export const BAIDU_DEFAULT_VOICE = "4100";
export const BAIDU_CHUNK_BYTES = 1000;
const TOKEN_MARGIN_MS = 24 * 60 * 60 * 1000;
const SPEED_BASE = 5;
const SPEED_MAX = 15;

export interface BaiduToken {
  token: string;
  expiresAt: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));

export function baiduTokenUrl(apiKey: string, secretKey: string): string {
  return BAIDU_TOKEN_URL + "?grant_type=client_credentials&client_id=" + encodeURIComponent(apiKey.trim()) + "&client_secret=" + encodeURIComponent(secretKey.trim());
}

export function parseBaiduToken(raw: unknown, now: number): BaiduToken {
  if (!isRecord(raw)) throw new Error("百度没有返回令牌");
  const token = typeof raw.access_token === "string" ? raw.access_token : "";
  if (!token) {
    const why = String(raw.error_description ?? raw.error ?? "");
    throw new Error(/client|unknown|invalid/i.test(why) ? "百度 API Key 或 Secret Key 不对，检查有没有复制完整" : "百度令牌获取失败：" + (why || "没给原因"));
  }
  const seconds = Number(raw.expires_in) > 0 ? Number(raw.expires_in) : 0;
  return { token, expiresAt: now + Math.max(0, seconds * 1000 - TOKEN_MARGIN_MS) };
}

export function baiduSpeed(speed: number): number {
  const n = Number.isFinite(speed) && speed > 0 ? speed : 1;
  return Math.max(0, Math.min(SPEED_MAX, Math.round(SPEED_BASE * n)));
}

export function gbkBytes(text: string): number {
  return Array.from(text).reduce((sum, ch) => sum + (ch.charCodeAt(0) < 128 ? 1 : 2), 0);
}

const PIECE_RE = /[^。！？!?；;，,、\n]+[。！？!?；;，,、\n]*/gu;

function hardSplit(piece: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of Array.from(piece)) {
    if (gbkBytes(cur + ch) > max) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
  }
  return cur ? [...out, cur] : out;
}

export function splitBaiduText(text: string, max = BAIDU_CHUNK_BYTES): string[] {
  const pieces = (text.trim().match(PIECE_RE) ?? []).flatMap((p) => (gbkBytes(p) > max ? hardSplit(p, max) : [p]));
  return pieces.reduce<string[]>((chunks, piece) => {
    const last = chunks[chunks.length - 1];
    if (last !== undefined && gbkBytes(last + piece) <= max) return [...chunks.slice(0, -1), last + piece];
    return [...chunks, piece];
  }, []).map((c) => c.trim()).filter(Boolean);
}

export function baiduSpeechBody(text: string, token: string, voice: string, speed: number, cuid: string): string {
  const per = /^\d+$/.test(voice.trim()) ? voice.trim() : BAIDU_DEFAULT_VOICE;
  return new URLSearchParams({
    tex: encodeURIComponent(text),
    tok: token,
    cuid,
    ctp: "1",
    lan: "zh",
    per,
    spd: String(baiduSpeed(speed)),
    pit: "5",
    vol: "5",
    aue: "3",
  }).toString();
}

const ERRORS: Record<number, string> = {
  500: "百度不支持这个输入",
  501: "百度配音参数不对，检查音色编号",
  502: "百度令牌失效，重新试一次",
  503: "百度合成出错，过一会儿再试",
  3302: "百度鉴权失败，检查 Key，或到控制台确认语音合成已开通、这个音色有额度",
  3305: "百度今天的调用次数用完了，或免费额度已用完",
};

export function baiduSpeechError(raw: string): string {
  try {
    const obj = JSON.parse(raw) as unknown;
    if (isRecord(obj)) {
      const code = Number(obj.err_no ?? obj.err_code ?? 0);
      return ERRORS[code] ?? "百度配音返回错误（" + code + "）：" + String(obj.err_msg ?? obj.err_detail ?? "没给原因");
    }
  } catch {
    return "百度配音返回的内容看不懂：" + raw.slice(0, 120);
  }
  return "百度配音返回的内容看不懂";
}
