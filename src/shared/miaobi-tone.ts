export type ToneLevel = "low" | "mid" | "high";

export interface ToneHit {
  phrase: string;
  count: number;
}

export interface ToneReport {
  level: ToneLevel;
  hits: ToneHit[];
}

const PHRASES = [
  "在当今社会", "随着社会的发展", "值得注意的是", "需要注意的是", "总而言之", "综上所述", "总的来说", "让我们",
  "不仅如此", "与此同时", "毋庸置疑", "不可否认", "众所周知", "首先，", "其次，", "最后，", "此外，",
  "在这个快节奏的时代", "扮演着重要的角色", "具有重要意义", "不断提升", "赋能", "助力", "深度剖析", "一起来看看",
];

const PER_THOUSAND = 1000;
const MIN_CHARS = 250;
const MID_PER_THOUSAND = 8;
const HIGH_PER_THOUSAND = 20;

export function machineTone(text: string): ToneReport {
  const hits = PHRASES.map((phrase) => ({ phrase, count: text.split(phrase).length - 1 }))
    .filter((h) => h.count > 0)
    .sort((a, b) => b.count - a.count);
  const total = hits.reduce((n, h) => n + h.count, 0);
  const chars = Math.max(Array.from(text.replace(/\s/g, "")).length, MIN_CHARS);
  const rate = (total / chars) * PER_THOUSAND;
  const level: ToneLevel = rate >= HIGH_PER_THOUSAND ? "high" : rate >= MID_PER_THOUSAND ? "mid" : "low";
  return { level, hits };
}
