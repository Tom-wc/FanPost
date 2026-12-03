import { ipcMain } from "electron";
import type { Account } from "../shared/types";
import { normalizeProxy, parseProxyLines, preflightIssues, sharedExitIps, type EnvIssue } from "../shared/account-env";
import { platformMap } from "../shared/platforms";
import { EXTRACT_MAX_BYTES, checkExtractUrl, parseExtractReply } from "../shared/proxy-extract";
import type { Platform } from "../shared/types";
import type { AccountEnvs, EnvView } from "./account-envs";

interface EnvIpcDeps {
  envs: AccountEnvs;
  accounts: () => Account[];
  changed: () => void;
  progress: (p: EnvProgress) => void;
}

export interface EnvProgress {
  done: number;
  total: number;
  finished: boolean;
}

const CHECK_CONCURRENCY = 4;
const MAX_BATCH = 500;

const MAX_ID_LENGTH = 80;
const EXTRACT_TIMEOUT_MS = 10000;

async function fetchExtract(input: unknown) {
  if (typeof input !== "string") throw new Error("提取链接不对");
  const url = checkExtractUrl(input);
  const res = await fetch(url, { signal: AbortSignal.timeout(EXTRACT_TIMEOUT_MS), redirect: "follow" }).catch((e) => {
    throw new Error("打不开提取链接：" + (e instanceof Error ? e.message : String(e)));
  });
  const body = (await res.text()).slice(0, EXTRACT_MAX_BYTES);
  const r = parseExtractReply(body);
  if (r.error) throw new Error(r.error);
  return r.lines;
}

export type EnvState = EnvView & { shared: ReturnType<typeof sharedExitIps> };

function assertId(id: unknown): string {
  if (typeof id !== "string" || !id || id.length > MAX_ID_LENGTH) throw new Error("账号参数不对");
  return id;
}

export function registerEnvIpc({ envs, accounts, changed, progress }: EnvIpcDeps) {
  const known = (id: unknown) => {
    const v = assertId(id);
    if (!accounts().some((a) => a.id === v)) throw new Error("账号不存在");
    return v;
  };
  const view = (): EnvState => ({ ...envs.view(), shared: sharedExitIps(envs.view().accounts, (id) => accounts().find((a) => a.id === id)?.platform) });
  const after = async <T>(work: Promise<T>) => {
    await work;
    changed();
    return view();
  };
  ipcMain.handle("env:get", () => view());
  ipcMain.handle("env:set-proxy", (_e, id: unknown, proxy: unknown, keepPassword: unknown) => {
    const target = known(id);
    const parsed = proxy === null ? undefined : normalizeProxy(proxy);
    if (proxy !== null && !parsed) throw new Error("代理格式不对");
    return after(envs.setProxy(target, parsed, keepPassword === true));
  });
  ipcMain.handle("env:bulk-proxy", async (_e, ids: unknown, text: unknown) => {
    if (typeof text !== "string") throw new Error("参数不对");
    const targets = idList(ids);
    const { proxies, bad } = parseProxyLines(text);
    if (bad.length) throw new Error("第 " + bad.join("、") + " 行格式不对");
    if (proxies.length < targets.length) throw new Error("代理只有 " + proxies.length + " 条，选了 " + targets.length + " 个号，不够一号一个");
    for (const [i, id] of targets.entries()) await envs.setProxy(id, proxies[i]);
    changed();
    return view();
  });
  const idList = (ids: unknown) => {
    if (!Array.isArray(ids) || ids.length > MAX_BATCH) throw new Error("参数不对");
    return [...new Set(ids.map(known))];
  };
  let checking = false;
  ipcMain.handle("env:check-many", async (_e, ids: unknown) => {
    const targets = idList(ids);
    if (checking) throw new Error("上一批还在检测，等它跑完");
    checking = true;
    let done = 0;
    const queue = [...targets];
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        await envs.checkExit(id).catch(() => undefined);
        done += 1;
        progress({ done, total: targets.length, finished: false });
      }
    };
    try {
      progress({ done, total: targets.length, finished: false });
      await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, targets.length) }, worker));
    } finally {
      checking = false;
      progress({ done, total: targets.length, finished: true });
    }
    changed();
    return view();
  });
  ipcMain.handle("env:clear-many", async (_e, ids: unknown) => {
    for (const id of idList(ids)) await envs.setProxy(id, undefined);
    changed();
    return view();
  });
  ipcMain.handle("env:regenerate-many", async (_e, ids: unknown) => {
    for (const id of idList(ids)) await envs.regenerate(id);
    changed();
    return view();
  });
  ipcMain.handle("env:check-exit", (_e, id: unknown) => after(envs.checkExit(known(id))));
  ipcMain.handle("env:extract", (_e, url: unknown) => fetchExtract(url));
  ipcMain.handle("env:preflight", async (_e, ids: unknown) => {
    if (!Array.isArray(ids) || ids.length > MAX_BATCH) throw new Error("账号参数不对");
    const wanted = new Set(ids.map(assertId));
    const all = accounts();
    const chosen = all.filter((a) => wanted.has(a.id));
    const lists = await Promise.all(chosen.map(async (a) => (await preflightEnv(envs, a, all)).map((i) => ({ accountId: a.id, text: i.text }))));
    return lists.flat();
  });
  ipcMain.handle("env:regenerate", (_e, id: unknown) => after(envs.regenerate(known(id))));
  ipcMain.handle("env:require-proxy", (_e, platform: unknown, value: unknown) => {
    if (typeof platform !== "string" || !(platform in platformMap)) throw new Error("平台参数不对");
    return after(envs.setRequireProxy(platform as Platform, value === true));
  });
}

export async function preflightEnv(envs: AccountEnvs, account: Account, all: Account[]): Promise<EnvIssue[]> {
  if (envs.envOf(account.id).proxy) await envs.checkExit(account.id);
  return preflightIssues({
    accountId: account.id,
    platform: account.platform,
    envs: envs.view().accounts,
    requireProxy: envs.requireProxy,
    platformOf: (id) => all.find((a) => a.id === id)?.platform,
    nameOf: (id) => all.find((a) => a.id === id)?.name || id,
    accountIds: all.map((a) => a.id),
  });
}
