import { parseProxyLines, type ProxyConfig } from "./account-env.ts";

export const EXTRACT_MAX_BYTES = 64 * 1024;
const URL_MAX = 2000;
const AUTH_HINT = /407|账号或密码不对|ERR_PROXY_AUTH|ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY_CONNECTION_FAILED/i;

export function explainProxyError(reason: string): string {
  if (!AUTH_HINT.test(reason)) return reason;
  return "代理不让连：账号密码不对，或本机公网 IP 没加进代理商白名单";
}

export function checkExtractUrl(input: string): string {
  const text = input.trim();
  if (!text || text.length > URL_MAX) throw new Error("提取链接不对");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error("提取链接不对，要以 http:// 或 https:// 开头");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("提取链接要以 http:// 或 https:// 开头");
  return url.toString();
}

type Row = Record<string, unknown>;
const field = (r: Row, keys: string[]) => keys.map((k) => r[k]).find((v) => typeof v === "string" || typeof v === "number");

function fromJsonRows(rows: unknown[]): string[] {
  return rows
    .filter((r): r is Row => !!r && typeof r === "object")
    .map((r) => {
      const server = field(r, ["server", "proxy_ip", "proxy"]);
      const host = field(r, ["ip", "host"]);
      const port = field(r, ["port"]);
      const user = field(r, ["user", "username", "account", "auth_key", "authKey"]);
      const pass = field(r, ["pass", "password", "pwd", "auth_pwd", "authPwd"]);
      const base = host && port ? host + ":" + port : server ? String(server) : "";
      return base && user && pass ? base + ":" + user + ":" + pass : base;
    })
    .filter(Boolean);
}

function findRows(value: unknown, depth = 0): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object" || depth > 3) return undefined;
  for (const v of Object.values(value as Row)) {
    const rows = findRows(v, depth + 1);
    if (rows) return rows;
  }
  return undefined;
}

function jsonError(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const r = value as Row;
  const msg = field(r, ["msg", "message", "error", "Msg", "Message"]);
  return typeof msg === "string" && msg.trim() ? msg.trim().slice(0, 80) : undefined;
}

const CHANNEL_USED = /空闲通道|NO_AVAILABLE_CHANNEL|通道数.*(用完|不足)/i;
const CHANNEL_HINT = "长效 IP 已经提取过、正在用。到代理商后台「在用 IP」里复制地址填到下面，或先释放再提取";

function withHint(error: string) {
  return CHANNEL_USED.test(error) ? CHANNEL_HINT + "（" + error.slice(0, 40) + "）" : error;
}

export function parseExtractReply(body: string): { proxies: ProxyConfig[]; lines: string[]; error?: string } {
  const text = body.trim();
  let lines: string[] = [];
  let error: string | undefined;
  if (/^[[{]/.test(text)) {
    try {
      const json = JSON.parse(text) as unknown;
      lines = fromJsonRows(findRows(json) || (json && typeof json === "object" ? [json] : []));
      if (!lines.length) error = jsonError(json);
    } catch {
      error = "提取链接返回的内容看不懂";
    }
  } else lines = text.split(/\r?\n|\r\n|<br\s*\/?>/i).map((l) => l.trim()).filter(Boolean);
  const { proxies } = parseProxyLines(lines.join("\n"));
  const good = lines.filter((l) => parseProxyLines(l).proxies.length);
  if (!proxies.length) return { proxies, lines: [], error: withHint(error || (text ? "提取链接没返回代理：" + text.slice(0, 80) : "提取链接返回空内容")) };
  return { proxies, lines: good };
}
