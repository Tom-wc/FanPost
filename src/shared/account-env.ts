import type { Platform } from "./types.ts";
import { normalizeAlert, normalizeSamples, type EnvAlert, type HealthSample } from "./env-health.ts";

export type ProxyScheme = "http" | "socks5";

export interface ProxyConfig {
  scheme: ProxyScheme;
  host: string;
  port: number;
  username?: string;
  password?: string;
}

export interface ExitInfo {
  ip: string;
  region?: string;
  isp?: string;
  checkedAt: string;
  error?: string;
  previousIp?: string;
}

export interface AccountEnv {
  seed: number;
  proxy?: ProxyConfig;
  exit?: ExitInfo;
  health?: HealthSample[];
  alert?: EnvAlert;
}

export interface Fingerprint {
  cores: number;
  memory: number;
  screen: { width: number; height: number };
  gpu: { vendor: string; renderer: string };
  noiseSeed: number;
}

export interface EnvIssue {
  level: "block" | "warn";
  text: string;
}

const PORT_MAX = 65535;
const FIELD_MAX = 200;
const SCHEMES: Record<string, ProxyScheme> = { http: "http", https: "http", socks5: "socks5", socks5h: "socks5", socks: "socks5" };
const HOST = /^[a-z0-9.-]+$|^\[?[0-9a-f:]+\]?$/i;

const GPUS: Array<{ vendor: string; renderer: string }> = [
  { vendor: "Google Inc. (Intel)", renderer: "ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E92) Direct3D11 vs_5_0 ps_5_0, D3D11)" },
  { vendor: "Google Inc. (Intel)", renderer: "ANGLE (Intel, Intel(R) UHD Graphics 770 (0x00004680) Direct3D11 vs_5_0 ps_5_0, D3D11)" },
  { vendor: "Google Inc. (Intel)", renderer: "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)" },
  { vendor: "Google Inc. (NVIDIA)", renderer: "ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F82) Direct3D11 vs_5_0 ps_5_0, D3D11)" },
  { vendor: "Google Inc. (NVIDIA)", renderer: "ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER (0x000021C4) Direct3D11 vs_5_0 ps_5_0, D3D11)" },
  { vendor: "Google Inc. (NVIDIA)", renderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)" },
  { vendor: "Google Inc. (AMD)", renderer: "ANGLE (AMD, AMD Radeon RX 6600 (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)" },
  { vendor: "Google Inc. (AMD)", renderer: "ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)" },
];
const SCREENS = [
  { width: 1920, height: 1080 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
  { width: 1366, height: 768 },
  { width: 1536, height: 864 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1200 },
];
const HARDWARE: Array<{ cores: number; memory: number }> = [
  { cores: 4, memory: 8 },
  { cores: 6, memory: 8 },
  { cores: 8, memory: 8 },
  { cores: 12, memory: 8 },
  { cores: 16, memory: 8 },
  { cores: 4, memory: 4 },
];

function mix(seed: number, salt: number) {
  let x = (seed ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}


export function fingerprintFor(seed: number): Fingerprint {
  const h = mix(seed, 1);
  const gpu = GPUS[h % GPUS.length];
  const rest = Math.floor(h / GPUS.length);
  const hw = HARDWARE[rest % HARDWARE.length];
  const screen = SCREENS[Math.floor(rest / HARDWARE.length) % SCREENS.length];
  return { cores: hw.cores, memory: hw.memory, screen, gpu, noiseSeed: mix(seed, 4) };
}

const cleanField = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= FIELD_MAX ? v : undefined);
const validPort = (n: number) => Number.isInteger(n) && n > 0 && n <= PORT_MAX;
const validHost = (h: string) => h.length > 0 && h.length <= 253 && HOST.test(h);

export function normalizeProxy(value: unknown): ProxyConfig | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const scheme = SCHEMES[String(raw.scheme)];
  const host = typeof raw.host === "string" ? raw.host.trim() : "";
  const port = Number(raw.port);
  if (!scheme || !validHost(host) || !validPort(port)) return undefined;
  const username = cleanField(raw.username);
  const password = username ? cleanField(raw.password) : undefined;
  return { scheme, host, port, ...(username ? { username } : {}), ...(password ? { password } : {}) };
}

function fromUrl(text: string): ProxyConfig | undefined {
  const m = text.match(/^([a-z0-9]+):\/\//i);
  if (!m) return undefined;
  const scheme = SCHEMES[m[1].toLowerCase()];
  if (!scheme) return undefined;
  try {
    const u = new URL(text.replace(/^[a-z0-9]+:/i, "http:"));
    return normalizeProxy({ scheme, host: u.hostname.replace(/^\[|\]$/g, ""), port: u.port, username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) });
  } catch {
    return undefined;
  }
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const looksHost = (v: string) => IPV4.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v);
const isPort = (v: string) => /^\d{1,5}$/.test(v);

function cleanInput(input: string) {
  return input
    .replace(/[：]/g, ":")
    .replace(/[＠]/g, "@")
    .replace(/\s*#.*$/, "")
    .trim()
    .replace(/\/+$/, "");
}

function fromParts(parts: string[]): ProxyConfig | undefined {
  if (parts.length === 2 || parts.length >= 4) {
    if (looksHost(parts[0]) && isPort(parts[1])) return normalizeProxy({ scheme: "http", host: parts[0], port: parts[1], username: parts[2], password: parts.slice(3).join(":") });
    const n = parts.length;
    if (n >= 4 && looksHost(parts[n - 2]) && isPort(parts[n - 1])) return normalizeProxy({ scheme: "http", host: parts[n - 2], port: parts[n - 1], username: parts[0], password: parts.slice(1, n - 2).join(":") });
  }
  return undefined;
}

export function parseProxy(input: string): ProxyConfig | undefined {
  const text = cleanInput(input);
  if (!text) return undefined;
  if (/^[a-z0-9]+:\/\//i.test(text)) return fromUrl(text);
  const at = text.lastIndexOf("@");
  if (at > 0) {
    const left = text.slice(0, at), right = text.slice(at + 1);
    const [rh, rp] = right.split(":");
    if (looksHost(rh) && isPort(rp || "")) {
      const [user, ...pass] = left.split(":");
      return normalizeProxy({ scheme: "http", host: rh, port: rp, username: user, password: pass.join(":") });
    }
    const [lh, lp] = left.split(":");
    if (looksHost(lh) && isPort(lp || "")) {
      const [user, ...pass] = right.split(":");
      return normalizeProxy({ scheme: "http", host: lh, port: lp, username: user, password: pass.join(":") });
    }
    return undefined;
  }
  const colon = fromParts(text.split(":"));
  if (colon) return colon;
  const loose = text.split(/[\s,|;]+/).filter(Boolean);
  if (loose.length > 1) {
    const head = loose[0].split(":");
    return fromParts(head.length === 2 ? [...head, ...loose.slice(1)] : loose);
  }
  return undefined;
}

export function parseProxyLines(input: string): { proxies: ProxyConfig[]; bad: number[] } {
  const proxies: ProxyConfig[] = [];
  const bad: number[] = [];
  input.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const p = parseProxy(line);
    if (p) proxies.push(p);
    else bad.push(i + 1);
  });
  return { proxies, bad };
}

export const proxyLabel = (p: ProxyConfig) => (p.scheme === "socks5" ? "SOCKS5 " : "HTTP ") + p.host + ":" + p.port + (p.username ? "（带账号密码）" : "");

function normalizeExit(value: unknown): ExitInfo | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const ip = typeof raw.ip === "string" ? raw.ip.slice(0, 64) : "";
  const checkedAt = typeof raw.checkedAt === "string" ? raw.checkedAt : "";
  const opt = (k: string) => (typeof raw[k] === "string" && raw[k] ? { [k]: String(raw[k]).slice(0, 120) } : {});
  return { ip, checkedAt, ...opt("region"), ...opt("isp"), ...opt("error"), ...opt("previousIp") };
}

export function normalizeEnv(value: unknown, newSeed: () => number): AccountEnv {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const seed = Number.isInteger(raw.seed) && Number(raw.seed) > 0 ? Number(raw.seed) : newSeed();
  const proxy = normalizeProxy(raw.proxy);
  const exit = proxy ? normalizeExit(raw.exit) : undefined;
  const health = proxy ? normalizeSamples(raw.health) : [];
  const alert = proxy ? normalizeAlert(raw.alert) : undefined;
  return { seed, ...(proxy ? { proxy } : {}), ...(exit ? { exit } : {}), ...(health.length ? { health } : {}), ...(alert ? { alert } : {}) };
}

export function sharedExitIps(envs: Record<string, AccountEnv>, platformOf: (id: string) => Platform | undefined) {
  const groups = new Map<string, { ip: string; platform: Platform; accountIds: string[] }>();
  for (const [id, env] of Object.entries(envs)) {
    const platform = platformOf(id);
    const ip = env.exit?.ip;
    if (!platform || !ip) continue;
    const key = platform + "|" + ip;
    const g = groups.get(key) || { ip, platform, accountIds: [] };
    groups.set(key, { ...g, accountIds: [...g.accountIds, id] });
  }
  return [...groups.values()].filter((g) => g.accountIds.length > 1);
}

export type RequireProxyMap = Partial<Record<Platform, boolean>>;

export const DEFAULT_REQUIRE_PROXY: RequireProxyMap = { xiaohongshu: true };

export const requiresProxy = (map: RequireProxyMap, platform: Platform) => map[platform] === true;

export type EnvStatus = "direct" | "missing" | "unchecked" | "ok" | "error" | "shared" | "moved";

export const ENV_STATUS_LABELS: Record<EnvStatus, string> = {
  missing: "未绑",
  error: "连不上",
  shared: "同平台同 IP",
  moved: "IP 变过",
  unchecked: "未检测",
  ok: "正常",
  direct: "本机网络",
};

export function envStatus(input: { env: AccountEnv | undefined; required: boolean; shared: boolean }): EnvStatus {
  const { env, required, shared } = input;
  if (!env?.proxy) return required ? "missing" : "direct";
  if (!env.exit) return "unchecked";
  if (env.exit.error) return "error";
  if (shared) return "shared";
  if (env.exit.previousIp && env.exit.previousIp !== env.exit.ip) return "moved";
  return "ok";
}

export function envIssues(input: { env: AccountEnv; requireProxy: boolean }): EnvIssue[] {
  const { env } = input;
  if (!env.proxy) return input.requireProxy ? [{ level: "warn", text: "还没绑独立 IP，会用本机网络发布，同平台多号容易被关联。可到「设置 → 账号环境」绑一个代理" }] : [];
  if (env.exit?.error) return [{ level: "warn", text: "代理连不上：" + env.exit.error + "。继续的话发布页多半打不开（不会改走本机网络），建议先换个代理" }];
  if (env.exit?.previousIp && env.exit.previousIp !== env.exit.ip) return [{ level: "warn", text: "出口 IP 变了（" + env.exit.previousIp + " → " + env.exit.ip + "），频繁换 IP 容易触发异地登录验证" }];
  return [];
}

const TZ_BY_REGION: Array<[RegExp, string]> = [
  [/香港/, "Asia/Hong_Kong"],
  [/澳门/, "Asia/Macau"],
  [/台湾/, "Asia/Taipei"],
  [/^中国/, "Asia/Shanghai"],
];

export function timezoneForRegion(region: string | undefined) {
  if (!region) return undefined;
  return TZ_BY_REGION.find(([re]) => re.test(region))?.[1];
}

interface PreflightInput {
  accountId: string;
  platform: Platform;
  envs: Record<string, AccountEnv>;
  requireProxy: RequireProxyMap;
  platformOf: (id: string) => Platform | undefined;
  nameOf: (id: string) => string;
  accountIds?: string[];
}

export function localPeers(input: Pick<PreflightInput, "accountId" | "platform" | "envs" | "platformOf"> & { accountIds: string[] }): string[] {
  return input.accountIds.filter((id) => id !== input.accountId && input.platformOf(id) === input.platform && !input.envs[id]?.proxy);
}

function localIssue(input: PreflightInput): EnvIssue[] {
  if (!requiresProxy(input.requireProxy, input.platform)) return [];
  if (!input.accountIds) return envIssues({ env: { seed: 0 }, requireProxy: true });
  const peers = localPeers({ ...input, accountIds: input.accountIds });
  if (!peers.length) return [];
  return [{ level: "warn", text: "和「" + peers.map(input.nameOf).join("、") + "」都走本机网络，同平台多号同一个 IP 容易被关联。给其中一个绑独立 IP 就行，可到「设置 → 账号环境」" }];
}

export function preflightIssues(input: PreflightInput): EnvIssue[] {
  const env = input.envs[input.accountId] || { seed: 0 };
  if (!env.proxy) return localIssue(input);
  const issues = envIssues({ env, requireProxy: false });
  if (env.exit?.error) return issues;
  const clash = sharedExitIps(input.envs, input.platformOf).find((g) => g.platform === input.platform && g.accountIds.includes(input.accountId));
  if (!clash) return issues;
  const others = clash.accountIds.filter((id) => id !== input.accountId).map(input.nameOf);
  const text = "和「" + others.join("、") + "」用的是同一个出口 IP（" + clash.ip + "），同平台多号同 IP 容易被关联";
  return [...issues, { level: "warn", text }];
}

export function shouldAskNetwork(platform: Platform, accounts: { platform: Platform }[]): boolean {
  return accounts.some((a) => a.platform === platform);
}

export function normalizeRequireProxy(value: unknown, legacyStrict: unknown): RequireProxyMap {
  if (value && typeof value === "object") {
    const raw = value as Record<string, unknown>;
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "boolean")) as RequireProxyMap;
  }
  return legacyStrict === false ? {} : { ...DEFAULT_REQUIRE_PROXY };
}
