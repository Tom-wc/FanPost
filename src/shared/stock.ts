export type StockSource = "pexels" | "pixabay";
export type Orientation = "portrait" | "landscape";

const STOCK_SIGNUP: Record<StockSource, string> = { pexels: "https://www.pexels.com/api/", pixabay: "https://pixabay.com/api/docs/" };

export function stockSignupUrl(source: unknown): string | null {
  return source === "pexels" || source === "pixabay" ? STOCK_SIGNUP[source] : null;
}

export const SEARCH_CACHE_MS = 24 * 3600_000;

export function isFreshSearch(at: number, now: number): boolean {
  return Number.isFinite(at) && now - at < SEARCH_CACHE_MS;
}

export interface StockClip {
  id: string;
  source: StockSource;
  url: string;
  width: number;
  height: number;
  duration: number;
  tags?: string;
}

export interface StockKeys {
  pexels: string;
  pixabay: string;
}

const TERMS_PER_SHOT = 3;
const TERM_WORDS_MAX = 4;

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object");

export function mergeClips(lists: StockClip[][]): StockClip[] {
  const seen = new Set<string>();
  const out: StockClip[] = [];
  for (const clip of lists.flat()) {
    if (seen.has(clip.id)) continue;
    seen.add(clip.id);
    out.push(clip);
  }
  return out;
}
export interface TermShot {
  line: string;
  visual: string;
}

export function buildTermMessages(shots: TermShot[], subject: string): { role: "system" | "user"; content: string }[] {
  return [
    {
      role: "system",
      content:
        "You pick B-roll stock-footage search terms for Chinese short videos. For every shot give " +
        TERMS_PER_SHOT +
        " English search terms, each 1-" +
        TERM_WORDS_MAX +
        " words, concrete and filmable (hands, objects, close-ups, workspace details, back views, city traffic timelapse, natural light B-roll), most specific first; avoid abstract words, brand names and text. " +
        "STRICT RULE: Never output western portrait faces, selfies, US dollars, banknotes, foreign flags or western holidays; prefer faceless hands doing an action, everyday objects, over-the-shoulder or atmospheric urban/home B-roll. For abstract concepts use concrete everyday object B-roll (e.g. finance -> typing laptop desk, coffee notebook pen, city traffic dusk). " +
        'Reply JSON only: {"shots":[["term","term","term"], ...]} with exactly one array per shot, in order.',
    },
    {
      role: "user",
      content: ["Topic: " + subject, ...shots.map((s, i) => "Shot " + (i + 1) + ": " + s.line + (s.visual && s.visual !== s.line ? " | visual: " + s.visual : ""))].join("\n"),
    },
  ];
}

const cleanTerm = (t: unknown) =>
  String(t ?? "")
    .replace(/[^A-Za-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, TERM_WORDS_MAX)
    .join(" ")
    .toLowerCase();

export function parseTerms(raw: string, shotCount: number): string[][] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  let lists: unknown[] = [];
  if (start >= 0 && end > start) {
    try {
      const json: unknown = JSON.parse(raw.slice(start, end + 1));
      if (isRecord(json) && Array.isArray(json.shots)) lists = json.shots;
    } catch {
      lists = [];
    }
  }
  return Array.from({ length: shotCount }, (_, i) => {
    const item = lists[i];
    const terms = (Array.isArray(item) ? item : []).map(cleanTerm).filter(Boolean);
    return [...new Set(terms)].slice(0, TERMS_PER_SHOT);
  });
}

const ASCII_TERM = /^[ -~]+$/;

export function isEnglishTerm(term: string): boolean {
  return ASCII_TERM.test(term);
}

export function chineseTerms(visual: string, subject: string): string[] {
  const pick = (t: string) => t.replace(/[^\p{Script=Han}\w\s]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 20);
  return [...new Set([pick(visual), pick(subject)].filter(Boolean))];
}

const STOP_WORDS = new Set(["the", "and", "with", "for", "from", "into", "a", "an", "of", "on", "in", "at", "to"]);
const RELEVANT_SHARE = 0.5;
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/u, (m) => (w.length - m.length >= 3 ? "" : m));
const tokens = (text: string) => new Set(text.toLowerCase().split(/[^a-z]+/u).filter((w) => w.length > 1 && !STOP_WORDS.has(w)).map(stem));

export interface TermResult {
  term: string;
  clips: StockClip[];
}

const SENSITIVE = new Set(
  "religion religious quran koran bible church mosque temple buddha buddhism islam muslim christian christianity cross prayer pray worship ramadan hijab nun priest monk flag military army soldier police gun weapon rifle pistol war blood cigarette smoking smoke cigar vape alcohol beer wine whiskey vodka cocktail drunk bar bikini lingerie underwear swimsuit nude sexy casino gambling hospital patient medical surgery injury syringe dollar banknote euro currency selfie caucasian blonde portrait face mask horror scary eerie ghost halloween christmas santa easter thanksgiving wreath"
    .split(" ")
    .map(stem),
);

export const isSensitive = (tags: string): boolean => [...tokens(tags)].some((t) => SENSITIVE.has(t));

const GENERIC = new Set(
  "morning early late night evening day daytime afternoon dawn sunrise sunset dusk sun sunlight light lighting golden hour dark bright warm cold water sky cloud fog mist nature outdoor indoor home relax relaxed calm peaceful beautiful time hand moving move hold holding place placing put open back view side close closeup"
    .split(" ")
    .map(stem),
);

export function pickRelevant(found: TermResult[]): StockClip[] {
  const wanted = found.map((f) => tokens(f.term)).filter((t) => t.size);
  const all = mergeClips(found.map((f) => f.clips));
  if (!wanted.length) return all;
  const score = (clip: StockClip) => {
    const have = tokens(clip.tags ?? "");
    return Math.max(
      ...wanted.map((w) => {
        const hit = [...w].filter((x) => have.has(x));
        return hit.some((x) => !GENERIC.has(x)) ? hit.length / w.size : 0;
      }),
    );
  };
  return all
    .filter((clip) => !isSensitive(clip.tags ?? ""))
    .map((clip, i) => ({ clip, i, s: score(clip) }))
    .filter((x) => x.s > RELEVANT_SHARE)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.clip);
}
