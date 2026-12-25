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

export function buildPhotoTermMessages(pages: string[], subject: string): { role: "system" | "user"; content: string }[] {
  return [
    {
      role: "system",
      content:
        "You pick Pixabay stock-photo search terms for Chinese social-media cards (one cover plus several point pages). For every page give " +
        TERMS_PER_SHOT +
        " English search terms, each 1-" +
        TERM_WORDS_MAX +
        " words, most specific first. First name the concrete thing the page is about: a city or place name, landmark, industry, object, food, activity or scene. " +
        "The content is Chinese domestic, so photos must look Chinese rather than western: add china, chinese, asian or the city/region name (beijing, shanghai, hangzhou, guangdong...) to the first two terms whenever the page is about a place, building, street, crowd, transport, food, festival, school, hospital, market or people; prefer Chinese architecture, Chinese food, Chinese streets and Asian hands or back views over western scenes. " +
        "STRICT RULE: never output western portrait faces, selfies, US dollars, banknotes, foreign flags or western holidays. For abstract ideas (money, health, career, family, education) name a concrete Chinese everyday scene or object (e.g. 存钱 -> chinese coin jar, piggy bank coins, hand putting coin). " +
        'Reply JSON only: {"pages":[["term","term","term"], ...]} with exactly one array per page, in order.',
    },
    {
      role: "user",
      content: ["Topic: " + subject, ...pages.map((p, i) => "Page " + (i + 1) + (i === 0 ? " (cover): " : ": ") + p)].join("\n"),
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

export function parseTerms(raw: string, shotCount: number, key = "shots"): string[][] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  let lists: unknown[] = [];
  if (start >= 0 && end > start) {
    try {
      const json: unknown = JSON.parse(raw.slice(start, end + 1));
      if (isRecord(json) && Array.isArray(json[key])) lists = json[key] as unknown[];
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
const ALIAS = new Map([["chinese", "china"], ["asian", "asia"], ["japanese", "japan"], ["korean", "korea"]]);
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/u, (m) => (w.length - m.length >= 3 ? "" : m));
const tokens = (text: string) => new Set(text.toLowerCase().split(/[^a-z]+/u).filter((w) => w.length > 1 && !STOP_WORDS.has(w)).map((w) => ALIAS.get(w) ?? stem(w)));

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

const REGION = new Set(
  "china asia beijing shanghai hangzhou guangdong shenzhen guangzhou chengdu chongqing wuhan nanjing suzhou xian hongkong taiwan macau tibet"
    .split(" ")
    .map(stem),
);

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
        if (!hit.some((x) => !GENERIC.has(x))) return 0;
        if ([...w].some((x) => REGION.has(x)) && ![...have].some((x) => REGION.has(x))) return 0;
        return hit.length / w.size;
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
