import { app, session, type Session } from "electron";
import { randomInt } from "node:crypto";
import { osCodec } from "./secure-file";
import { PersistentJsonStore } from "./persistent-store";
import { startRelay, type Relay } from "./proxy-relay";
import { writeBrowserLog } from "./log-bus";
import { DEFAULT_REQUIRE_PROXY, fingerprintFor, normalizeEnv, normalizeRequireProxy, proxyLabel, timezoneForRegion, type AccountEnv, type ExitInfo, type ProxyConfig, type RequireProxyMap } from "../shared/account-env";
import type { Platform } from "../shared/types";
import type { EnvProfile } from "./browser/fingerprint";
import { pushSample, type EnvAlert } from "../shared/env-health";
import { explainProxyError } from "../shared/proxy-extract";
import { runExitProbe, type ExitProbe } from "../shared/exit-sources";

const SEED_MAX = 2 ** 31 - 1;
const EXIT_TIMEOUT_MS = 8000;

interface EnvFile {
  accounts: Record<string, AccountEnv>;
  requireProxy: RequireProxyMap;
  publicIp?: string;
}

const IP_TEXT_MAX = 64;

const newSeed = () => randomInt(1, SEED_MAX);

function parseFile(value: unknown): EnvFile {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const accounts = (raw.accounts && typeof raw.accounts === "object" ? raw.accounts : {}) as Record<string, unknown>;
  return {
    accounts: Object.fromEntries(Object.entries(accounts).map(([id, env]) => [id, normalizeEnv(env, newSeed)])),
    requireProxy: normalizeRequireProxy(raw.requireProxy, raw.requireProxyStrict),
    ...(typeof raw.publicIp === "string" && raw.publicIp ? { publicIp: raw.publicIp.slice(0, IP_TEXT_MAX) } : {}),
  };
}

export const accountPartition = (id: string) => "persist:account-" + id;

export interface EnvView {
  accounts: Record<string, Omit<AccountEnv, "proxy"> & { proxy?: Omit<ProxyConfig, "password"> & { hasPassword: boolean; label: string } }>;
  requireProxy: RequireProxyMap;
}

export class AccountEnvs {
  private readonly store = new PersistentJsonStore<EnvFile>({
    directory: app.getPath("userData"),
    fileName: "account-env.json",
    empty: { accounts: {}, requireProxy: { ...DEFAULT_REQUIRE_PROXY } },
    parse: parseFile,
    codec: osCodec(),
  });
  private readonly relays = new Map<string, { key: string; relay: Relay }>();
  private readonly relayErrors = new Map<string, { message: string; at: number }>();
  private readonly applied = new Map<string, string>();
  private readonly exitChecks = new Map<string, Promise<ExitInfo>>();

  load() {
    return this.store.load();
  }

  envOf(id: string): AccountEnv {
    return this.store.get().accounts[id] || { seed: 0 };
  }

  get publicIp(): string | undefined {
    return this.store.get().publicIp;
  }

  async rememberPublicIp(ip: string) {
    await this.store.update((d) => {
      d.publicIp = ip.slice(0, IP_TEXT_MAX);
    });
  }

  get requireProxy(): RequireProxyMap {
    return this.store.get().requireProxy;
  }

  async ensure(id: string): Promise<AccountEnv> {
    const existing = this.store.get().accounts[id];
    if (existing) return existing;
    await this.store.update((d) => {
      if (!d.accounts[id]) d.accounts[id] = { seed: newSeed() };
    });
    return this.store.get().accounts[id];
  }

  profile(id: string): EnvProfile {
    const env = this.envOf(id);
    return { fingerprint: fingerprintFor(env.seed || 1), timezone: timezoneForRegion(env.exit?.region) || "Asia/Shanghai" };
  }

  view(): EnvView {
    const d = this.store.get();
    const accounts = Object.fromEntries(
      Object.entries(d.accounts).map(([id, env]) => {
        if (!env.proxy) return [id, { seed: env.seed, exit: env.exit }];
        const { password, ...rest } = env.proxy;
        return [id, { seed: env.seed, exit: env.exit, health: env.health, alert: env.alert, proxy: { ...rest, hasPassword: !!password, label: proxyLabel(env.proxy) } }];
      }),
    );
    return { accounts, requireProxy: d.requireProxy };
  }

  async setRequireProxy(platform: Platform, value: boolean) {
    await this.store.update((d) => {
      d.requireProxy = { ...d.requireProxy, [platform]: value };
    });
  }

  async setProxy(id: string, proxy: ProxyConfig | undefined, keepPassword = false) {
    await this.ensure(id);
    await this.store.update((d) => {
      const env = d.accounts[id];
      const password = keepPassword && proxy && !proxy.password && env.proxy?.username === proxy.username ? env.proxy?.password : proxy?.password;
      const next = proxy ? { ...proxy, ...(password ? { password } : {}) } : undefined;
      d.accounts[id] = { seed: env.seed, ...(next ? { proxy: next } : {}) };
    });
    this.applied.delete(id);
    await this.closeRelay(id);
    await this.applyNetwork(id);
  }

  async regenerate(id: string) {
    await this.store.update((d) => {
      const env = d.accounts[id] || { seed: 0 };
      d.accounts[id] = { ...env, seed: newSeed() };
    });
  }

  async forget(id: string) {
    await this.closeRelay(id);
    this.applied.delete(id);
    await this.store.update((d) => {
      delete d.accounts[id];
    });
  }

  private async closeRelay(id: string) {
    const r = this.relays.get(id);
    this.relays.delete(id);
    await r?.relay.close().catch(() => undefined);
  }

  private async proxyRules(id: string, proxy: ProxyConfig) {
    const needsRelay = proxy.scheme === "socks5" || !!proxy.username;
    if (!needsRelay) return "http://" + proxy.host + ":" + proxy.port;
    const key = JSON.stringify(proxy);
    const existing = this.relays.get(id);
    if (existing?.key === key) return "socks5://127.0.0.1:" + existing.relay.port;
    await this.closeRelay(id);
    const relay = await startRelay(proxy, (message) => {
      this.relayErrors.set(id, { message, at: Date.now() });
      void writeBrowserLog(`proxy-relay-error account=${id} error=${message}`);
    });
    this.relays.set(id, { key, relay });
    return "socks5://127.0.0.1:" + relay.port;
  }

  async applyNetwork(id: string, target: Session = session.fromPartition(accountPartition(id))) {
    const env = this.envOf(id);
    const rules = env.proxy ? await this.proxyRules(id, env.proxy) : "";
    const key = rules || "direct";
    if (this.applied.get(id) === key) return;
    if (rules) await target.setProxy({ proxyRules: rules, proxyBypassRules: "<-loopback>" });
    else await target.setProxy({ mode: "direct" });
    await target.closeAllConnections().catch(() => undefined);
    this.applied.set(id, key);
    void writeBrowserLog(`proxy-applied account=${id} mode=${env.proxy ? env.proxy.scheme : "direct"}`);
  }

  checkExit(id: string): Promise<ExitInfo> {
    const running = this.exitChecks.get(id);
    if (running) return running;
    const job = this.runCheckExit(id).finally(() => {
      this.exitChecks.delete(id);
    });
    this.exitChecks.set(id, job);
    return job;
  }

  private exitError(env: AccountEnv, reason: string): string {
    return env.proxy ? "连不上代理（" + explainProxyError(reason) + "）" : "网络不通";
  }

  private async runCheckExit(id: string): Promise<ExitInfo> {
    await this.ensure(id);
    await this.applyNetwork(id);
    const env = this.envOf(id);
    const ses = session.fromPartition(accountPartition(id));
    const previous = env.exit?.ip;
    const started = Date.now();
    this.relayErrors.delete(id);
    const result = await runExitProbe({
      timeoutMs: EXIT_TIMEOUT_MS,
      fetchText: async (url, timeoutMs) => {
        const res = await ses.fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
        return { ok: res.ok, status: res.status, text: await res.text() };
      },
    });
    let info: ExitInfo;
    if (result.probe) {
      info = { ...(result.probe as ExitProbe), checkedAt: new Date().toISOString() };
    } else {
      const relay = this.relayErrors.get(id);
      const reason = (relay && relay.at >= started ? relay.message : result.failures[result.failures.length - 1] || "查不到出口 IP").slice(0, 60);
      info = { ip: "", checkedAt: new Date().toISOString(), error: this.exitError(env, reason) };
    }
    const withPrev = previous && info.ip && previous !== info.ip ? { ...info, previousIp: previous } : info;
    await this.store.update((d) => {
      const cur = d.accounts[id];
      if (!cur) return;
      const sample = { at: withPrev.checkedAt, ok: !withPrev.error, ...(withPrev.error ? { error: withPrev.error } : { ms: Date.now() - started, ip: withPrev.ip }) };
      d.accounts[id] = { ...cur, exit: withPrev, ...(cur.proxy ? { health: pushSample(cur.health, sample) } : {}) };
    });
    return withPrev;
  }

  async setAlert(id: string, alert: EnvAlert | undefined) {
    await this.store.update((d) => {
      const cur = d.accounts[id];
      if (!cur) return;
      const { alert: _old, ...rest } = cur;
      d.accounts[id] = alert ? { ...rest, alert } : rest;
    });
  }

  async closeAll() {
    await Promise.all([...this.relays.keys()].map((id) => this.closeRelay(id)));
  }
}
