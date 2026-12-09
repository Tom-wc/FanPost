export interface HealthSample {
  at: string;
  ok: boolean;
  ms?: number;
  ip?: string;
  error?: string;
}

export interface HealthStats {
  total: number;
  okRate: number;
  avgMs?: number;
  failStreak: number;
  lastAt?: string;
}

export type AlertKind = "error" | "shared" | "moved";

export interface EnvAlert {
  kind: AlertKind;
  key: string;
}

export const HEALTH_KEEP = 48;
const KEEP_FIELD = 120;

export function pushSample(list: HealthSample[] | undefined, sample: HealthSample, keep = HEALTH_KEEP): HealthSample[] {
  return [...(list || []), sample].slice(-keep);
}

export function healthStats(list: HealthSample[] | undefined): HealthStats {
  const samples = list || [];
  if (!samples.length) return { total: 0, okRate: 0, failStreak: 0 };
  const ok = samples.filter((s) => s.ok);
  const timed = ok.filter((s) => typeof s.ms === "number");
  let failStreak = 0;
  for (let i = samples.length - 1; i >= 0 && !samples[i].ok; i--) failStreak++;
  return {
    total: samples.length,
    okRate: ok.length / samples.length,
    ...(timed.length ? { avgMs: Math.round(timed.reduce((sum, s) => sum + (s.ms || 0), 0) / timed.length) } : {}),
    failStreak,
    lastAt: samples[samples.length - 1].at,
  };
}

export function normalizeSamples(value: unknown): HealthSample[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object" && typeof (s as Record<string, unknown>).at === "string")
    .map((s) => ({
      at: String(s.at),
      ok: s.ok === true,
      ...(typeof s.ms === "number" && Number.isFinite(s.ms) ? { ms: Math.max(0, Math.round(s.ms)) } : {}),
      ...(typeof s.ip === "string" && s.ip ? { ip: s.ip.slice(0, 64) } : {}),
      ...(typeof s.error === "string" && s.error ? { error: s.error.slice(0, KEEP_FIELD) } : {}),
    }))
    .slice(-HEALTH_KEEP);
}

export interface AlertChange {
  raise?: EnvAlert;
  recovered?: EnvAlert;
}

export function alertChange(previous: EnvAlert | undefined, current: EnvAlert | undefined): AlertChange {
  if (current && current.key !== previous?.key) return { raise: current };
  if (!current && previous?.kind === "error") return { recovered: previous };
  return {};
}

export interface AlertInput {
  error?: string;
  ip?: string;
  previousIp?: string;
  sharedIp?: string;
}

export function currentAlert(input: AlertInput): EnvAlert | undefined {
  if (input.error) return { kind: "error", key: "error" };
  if (input.sharedIp) return { kind: "shared", key: "shared|" + input.sharedIp };
  if (input.previousIp && input.ip && input.previousIp !== input.ip) return { kind: "moved", key: "moved|" + input.ip };
  return undefined;
}

const ALERT_KINDS = new Set<AlertKind>(["error", "shared", "moved"]);

export function normalizeAlert(value: unknown): EnvAlert | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  if (!ALERT_KINDS.has(raw.kind as AlertKind) || typeof raw.key !== "string") return undefined;
  return { kind: raw.kind as AlertKind, key: raw.key.slice(0, KEEP_FIELD) };
}

export interface AlertNotice {
  level: "error" | "warning" | "success";
  title: string;
  message: string;
}

export function alertNotice(who: string, change: AlertChange, input: AlertInput): AlertNotice | undefined {
  if (change.recovered) return { level: "success", title: who + " 代理恢复了", message: "出口 IP " + (input.ip || "") + "，可以正常填写了。" };
  const raise = change.raise;
  if (!raise) return undefined;
  if (raise.kind === "error") return { level: "error", title: who + " 代理连不上", message: (input.error || "查不到出口 IP") + "。这个号的发布页会打不开，到「设置 → 账号环境」换个代理，或找代理商看看。" };
  if (raise.kind === "shared") return { level: "warning", title: who + " 和同平台其他号撞了 IP", message: "出口都是 " + input.sharedIp + "，同平台多号同 IP 容易被关联。到「设置 → 账号环境」给其中一个换代理。" };
  return { level: "warning", title: who + " 出口 IP 变了", message: (input.previousIp || "") + " → " + (input.ip || "") + "。频繁换 IP 容易触发异地验证，确认代理是不是长效静态的。" };
}

export function publicIpNotice(prev: string | undefined, next: string | undefined): AlertNotice | undefined {
  if (!prev || !next || prev === next) return undefined;
  return { level: "warning", title: "本机公网 IP 变了", message: prev + " → " + next + "。代理商用「白名单」验证的，要到代理商后台把新 IP 加进白名单，不然绑了代理的号会连不上。" };
}

export function ipSinceLastPublish(health: HealthSample[] | undefined, lastOkAt: string | undefined, currentIp: string | undefined): { from: string; to: string } | undefined {
  if (!lastOkAt || !currentIp) return undefined;
  const cut = Date.parse(lastOkAt);
  const before = (health || []).filter((s) => s.ok && s.ip && Date.parse(s.at) <= cut).pop();
  return before?.ip && before.ip !== currentIp ? { from: before.ip, to: currentIp } : undefined;
}
