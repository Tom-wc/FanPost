export type PromoSlot = "home" | "about" | "mp" | "env";

export const PROMO_SLOTS: Record<PromoSlot, string> = {
  home: "账号页空白处",
  about: "关于页",
  mp: "公众号页",
  env: "账号环境（绑代理）",
};

export interface PromoItem {
  id: string;
  slot: PromoSlot;
  title: string;
  desc?: string;
  url: string;
  image?: string;
  ad: boolean;
}

export interface Notice {
  id: string;
  title: string;
  body: string;
  level: "info" | "warning";
  url?: string;
  until?: string;
}

export const DEFAULT_PROMOS: PromoItem[] = [
  { id: "lcofo", slot: "about", title: "发票打印助手", desc: "电子发票批量合并、自动统计、一键打印，免费在线使用", url: "https://lcofo.cn", ad: false },
  { id: "qg-proxy-about", slot: "about", title: "青果网络代理 IP", desc: "国内长效静态 IP，多号各绑一条，开通后把提取链接贴到「设置 → 账号环境」就能用", url: "https://www.qg.net/xdgqdmfd", ad: true },
];

export const DEFAULT_ENV_PROMOS: PromoItem[] = [
  { id: "qg-proxy", slot: "env", title: "没有代理？去青果网络注册", desc: "国内长效静态 IP，开通后把提取链接贴到绑代理里就能用", url: "https://www.qg.net/xdgqdmfd", ad: true },
];

const MAX_ITEMS = 20;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : undefined);
const https = (v: unknown) => {
  const s = str(v, 300);
  if (!s) return undefined;
  try {
    return new URL(s).protocol === "https:" ? s : undefined;
  } catch {
    return undefined;
  }
};

export function parsePromos(raw: unknown): PromoItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PromoItem[] = [];
  for (const r of raw.slice(0, MAX_ITEMS)) {
    if (!isRecord(r)) continue;
    const id = str(r.id, 40);
    const title = str(r.title, 40);
    const url = https(r.url);
    const slot = r.slot === "home" || r.slot === "about" || r.slot === "mp" || r.slot === "env" ? r.slot : undefined;
    if (!id || !title || !url || !slot) continue;
    const desc = str(r.desc, 80);
    const image = https(r.image);
    out.push({ id, slot, title, url, ad: r.ad === true, ...(desc ? { desc } : {}), ...(image ? { image } : {}) });
  }
  return out;
}

export function parseNotices(raw: unknown, now: number): Notice[] {
  if (!Array.isArray(raw)) return [];
  const out: Notice[] = [];
  for (const r of raw.slice(0, MAX_ITEMS)) {
    if (!isRecord(r)) continue;
    const id = str(r.id, 40);
    const title = str(r.title, 60);
    const body = str(r.body, 600) ?? "";
    if (!id || !title) continue;
    const until = str(r.until, 30);
    if (until && !Number.isNaN(Date.parse(until)) && Date.parse(until) < now) continue;
    const url = https(r.url);
    out.push({ id, title, body, level: r.level === "warning" ? "warning" : "info", ...(url ? { url } : {}), ...(until ? { until } : {}) });
  }
  return out;
}

const AD_HOSTS = ["qg.net", "oojj.top"];

export function promoIsAd(p: PromoItem): boolean {
  if (p.ad) return true;
  try {
    const host = new URL(p.url).hostname.replace(/^www\./, "");
    return AD_HOSTS.includes(host);
  } catch {
    return false;
  }
}

export function promosFor(list: PromoItem[], slot: PromoSlot): PromoItem[] {
  const found = list.filter((p) => p.slot === slot);
  if (slot === "about") {
    const ids = new Set(found.map((p) => p.id));
    const urls = new Set(found.map((p) => p.url));
    return [...found, ...DEFAULT_PROMOS.filter((p) => p.slot === slot && !ids.has(p.id) && !urls.has(p.url))];
  }
  return slot === "env" && !found.length ? DEFAULT_ENV_PROMOS : found;
}
