import type { Account } from "../shared/types";
import { sharedExitIps } from "../shared/account-env";
import { alertChange, alertNotice, currentAlert, publicIpNotice } from "../shared/env-health";
import { lookupIp } from "./public-ip";
import { platformMap } from "../shared/platforms";
import { accountLabel } from "../shared/accounts";
import type { AccountEnvs } from "./account-envs";
import type { Notifier } from "./notify";
import { writeBrowserLog } from "./log-bus";

export const ENV_PATROL_FIRST_DELAY_MS = 3 * 60 * 1000;
export const ENV_PATROL_INTERVAL_MS = 30 * 60 * 1000;
const PATROL_LANES = 2;

interface PatrolDeps {
  envs: AccountEnvs;
  notifier: Notifier;
  accounts: () => Account[];
  changed: () => void;
}

let running = false;

export async function reviewAlerts({ envs, notifier, accounts }: PatrolDeps) {
  const list = accounts();
  const all = envs.view().accounts;
  const shared = sharedExitIps(all, (id) => list.find((a) => a.id === id)?.platform);
  for (const account of list) {
    const env = envs.envOf(account.id);
    if (!env.proxy) continue;
    const exit = env.exit;
    const sharedIp = shared.find((g) => g.platform === account.platform && g.accountIds.includes(account.id))?.ip;
    const input = { error: exit?.error, ip: exit?.ip, previousIp: exit?.previousIp, sharedIp };
    const current = currentAlert(input);
    const change = alertChange(env.alert, current);
    if (current?.key !== env.alert?.key) await envs.setAlert(account.id, current);
    const notice = alertNotice(platformMap[account.platform].name + "·" + accountLabel(account), change, input);
    if (!notice) continue;
    await notifier.notify({ ...notice, kind: "env_health", accountId: account.id }, notice.level === "success" ? { system: false } : {});
  }
}

async function watchPublicIp({ envs, notifier }: PatrolDeps) {
  const { publicIp } = await lookupIp(true);
  if (!publicIp) return;
  const notice = publicIpNotice(envs.publicIp, publicIp);
  if (publicIp !== envs.publicIp) await envs.rememberPublicIp(publicIp);
  if (notice) await notifier.notify({ ...notice, kind: "env_health" });
}

export async function runEnvPatrol(deps: PatrolDeps) {
  if (running) return;
  running = true;
  try {
    const queue = deps.accounts().filter((a) => deps.envs.envOf(a.id).proxy);
    if (!queue.length) return;
    await watchPublicIp(deps).catch((e) => writeBrowserLog("env-patrol-ip-error " + String(e)));
    const lane = async () => {
      for (let a = queue.shift(); a; a = queue.shift()) await deps.envs.checkExit(a.id).catch((e) => writeBrowserLog("env-patrol-check-error account=" + a.id + " " + String(e)));
    };
    await Promise.all(Array.from({ length: PATROL_LANES }, lane));
    await reviewAlerts(deps);
    deps.changed();
  } finally {
    running = false;
  }
}

export function scheduleEnvPatrol(deps: PatrolDeps, delay = ENV_PATROL_FIRST_DELAY_MS) {
  setTimeout(() => {
    void runEnvPatrol(deps)
      .catch((e) => writeBrowserLog("env-patrol-error " + String(e)))
      .finally(() => scheduleEnvPatrol(deps, ENV_PATROL_INTERVAL_MS));
  }, delay);
}
