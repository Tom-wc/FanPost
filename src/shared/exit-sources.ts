export interface ExitProbe {
  ip: string;
  region?: string;
  isp?: string;
}

export interface ExitSource {
  url: string;
  parse: (text: string) => ExitProbe | undefined;
}

export interface ProbeReply {
  ok: boolean;
  status?: number;
  text: string;
}

export interface ExitProbeResult {
  probe?: ExitProbe;
  failures: string[];
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const IPV6 = /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/i;

const isIp = (v: unknown): v is string => typeof v === "string" && (IPV4.test(v) || IPV6.test(v));
const clean = (v: unknown) => (typeof v === "string" ? v.replace(/[–—]/g, " ").replace(/\s+/g, " ").trim() || undefined : undefined);

const COUNTRY_NAMES: Record<string, string> = { CN: "中国", HK: "香港", MO: "澳门", TW: "台湾" };
const countryName = (code: unknown) => (typeof code === "string" ? COUNTRY_NAMES[code.toUpperCase()] || code.toUpperCase() : undefined);

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const parseZxinc = (text: string): ExitProbe | undefined => {
  const j = parseJson(text) as { data?: { myip?: unknown; location?: unknown; country?: unknown; local?: unknown } } | undefined;
  const d = j?.data;
  const ip = typeof d?.myip === "string" ? d.myip.trim() : "";
  if (!isIp(ip)) return undefined;
  const region = clean(d?.country) || clean(d?.location);
  const isp = clean(d?.local);
  return { ip, ...(region ? { region } : {}), ...(isp ? { isp } : {}) };
};

const parseIpip = (text: string): ExitProbe | undefined => {
  const j = parseJson(text) as { data?: { ip?: unknown; location?: unknown[] } } | undefined;
  const ip = typeof j?.data?.ip === "string" ? j.data.ip.trim() : "";
  if (!isIp(ip)) return undefined;
  const loc = (Array.isArray(j?.data?.location) ? j.data.location : []).filter((x): x is string => typeof x === "string" && !!x);
  const region = loc.slice(0, 3).join(" ") || undefined;
  const isp = loc.length > 3 ? loc[loc.length - 1] : undefined;
  return { ip, ...(region ? { region } : {}), ...(isp ? { isp } : {}) };
};

const parseTrace = (text: string): ExitProbe | undefined => {
  const rows = Object.fromEntries(
    text
      .split(/\r?\n/)
      .map((line) => line.split("="))
      .filter((p) => p.length >= 2)
      .map(([k, ...rest]) => [k.trim(), rest.join("=").trim()]),
  );
  if (!isIp(rows.ip)) return undefined;
  const region = countryName(rows.loc);
  return { ip: rows.ip, ...(region ? { region } : {}) };
};

const parsePlain = (text: string): ExitProbe | undefined => {
  const ip = text.trim().split(/\s+/)[0] || "";
  return isIp(ip) ? { ip } : undefined;
};

const parseIpinfo = (text: string): ExitProbe | undefined => {
  const j = parseJson(text) as { ip?: unknown; country?: unknown; org?: unknown } | undefined;
  const ip = typeof j?.ip === "string" ? j.ip.trim() : "";
  if (!isIp(ip)) return undefined;
  const region = countryName(j?.country);
  const isp = typeof j?.org === "string" ? j.org.replace(/^AS\d+\s+/i, "").trim() || undefined : undefined;
  return { ip, ...(region ? { region } : {}), ...(isp ? { isp } : {}) };
};

export const EXIT_SOURCES: ExitSource[] = [
  { url: "https://ip.zxinc.org/api.php?type=json", parse: parseZxinc },
  { url: "https://myip.ipip.net/json", parse: parseIpip },
  { url: "https://www.cloudflare.com/cdn-cgi/trace", parse: parseTrace },
  { url: "https://ip.3322.net", parse: parsePlain },
  { url: "https://ifconfig.me/ip", parse: parsePlain },
  { url: "https://ipinfo.io/json", parse: parseIpinfo },
];

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 80);

export async function runExitProbe(input: {
  fetchText: (url: string, timeoutMs: number) => Promise<ProbeReply>;
  timeoutMs: number;
  sources?: ExitSource[];
}): Promise<ExitProbeResult> {
  const failures: string[] = [];
  for (const source of input.sources || EXIT_SOURCES) {
    try {
      const res = await input.fetchText(source.url, input.timeoutMs);
      if (!res.ok) {
        failures.push("HTTP " + (res.status ?? "?"));
        continue;
      }
      const probe = source.parse(res.text);
      if (probe) return { probe, failures };
      failures.push("返回内容看不懂");
    } catch (error) {
      failures.push(describe(error));
    }
  }
  return { failures };
}
