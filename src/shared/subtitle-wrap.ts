const NARROW = 0.55;
const CLOSING = /^[，。！？、；：,.!?;:）)》」』"'”’…—]+/u;
const OPENING = /[（(《「『“‘]+$/u;
const CLAUSE_RE = /[^，,、；;：:]+[，,、；;：:]*/gu;

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("zh", { granularity: "word" }) : undefined;

export function charUnits(ch: string): number {
  return /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|[\u{20000}-\u{3FFFD}]/u.test(ch) ? 1 : NARROW;
}

export function textUnits(text: string): number {
  return Array.from(text).reduce((a, ch) => a + charUnits(ch), 0);
}

const HAN = /^\p{Script=Han}$/u;
const DIGITS = /^[0-9０-９.]+$/u;

function glue(raw: string[]): string[] {
  const out: string[] = [];
  let pending = "";
  for (const word of raw) {
    const last = out[out.length - 1];
    if (last !== undefined && DIGITS.test(last) && HAN.test(word)) {
      out[out.length - 1] = last + word;
      continue;
    }
    if (HAN.test(word) && pending) {
      out[out.length - 1] = pending + word;
      pending = "";
      continue;
    }
    out.push(word);
    pending = HAN.test(word) ? word : "";
  }
  return out;
}

export function wordsOf(text: string): string[] {
  if (!segmenter) return Array.from(text);
  return glue(Array.from(segmenter.segment(text), (s) => s.segment));
}

export function clauseWrap(text: string, maxUnits: number): string[] {
  const clauses = text.replace(/\s+/gu, " ").trim().match(/[^，,、；;：:。！？!?]+[，,、；;：:。！？!?]*/gu) ?? [];
  const lines: string[] = [];
  for (const clause of clauses.flatMap((c) => (textUnits(c) > maxUnits ? wrapText(c, maxUnits) : [c.trim()]))) {
    const last = lines[lines.length - 1];
    if (last !== undefined && textUnits(last + clause) <= maxUnits) lines[lines.length - 1] = last + clause;
    else lines.push(clause);
  }
  return lines.filter(Boolean);
}

function splitWord(word: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of Array.from(word)) {
    if (cur && textUnits(cur + ch) > max) {
      out.push(cur);
      cur = ch;
    } else cur += ch;
  }
  return cur ? [...out, cur] : out;
}

function greedy(words: string[], max: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const word of words.flatMap((w) => (textUnits(w) > max ? splitWord(w, max) : [w]))) {
    if (cur && textUnits(cur + word) > max && word.trim()) {
      lines.push(cur);
      cur = word.trimStart();
    } else cur += word;
  }
  if (cur.trim()) lines.push(cur);
  return fixPunctuation(lines.map((l) => l.trim()).filter(Boolean));
}

function fixPunctuation(lines: string[]): string[] {
  const out = [...lines];
  for (let i = 1; i < out.length; i++) {
    const lead = out[i].match(CLOSING)?.[0];
    if (lead) {
      out[i - 1] += lead;
      out[i] = out[i].slice(lead.length).trim();
    }
    const tail = out[i - 1].match(OPENING)?.[0];
    if (tail && out[i - 1].length > tail.length) {
      out[i - 1] = out[i - 1].slice(0, -tail.length);
      out[i] = tail + out[i];
    }
  }
  return out.filter(Boolean);
}

export function wrapText(text: string, maxUnits: number): string[] {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean) return [];
  const words = wordsOf(clean);
  const first = greedy(words, maxUnits);
  if (first.length < 2) return first;
  const even = Math.ceil(textUnits(clean) / first.length);
  for (let target = even; target < maxUnits; target++) {
    const balanced = greedy(words, target);
    if (balanced.length === first.length) return balanced;
  }
  return first;
}

function fill(words: string[], budget: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of words.flatMap((w) => (textUnits(w) > budget ? splitWord(w, budget) : [w]))) {
    if (cur && textUnits(cur + word) > budget) {
      out.push(cur);
      cur = word.trimStart();
    } else cur += word;
  }
  return cur.trim() ? [...out, cur] : out;
}

function evenPieces(text: string, budget: number): string[] {
  const count = Math.ceil(textUnits(text) / budget);
  if (count <= 1) return [text];
  const target = Math.ceil(textUnits(text) / count);
  const words = wordsOf(text);
  for (let size = target; size <= budget; size++) {
    const parts = fill(words, size);
    if (parts.length <= count) return parts;
  }
  return fill(words, budget);
}

export function cueTexts(sentence: string, maxUnits: number, maxLines = 2): string[] {
  const clean = sentence.replace(/\s+/gu, " ").trim();
  if (!clean) return [];
  const budget = maxUnits * maxLines;
  if (textUnits(clean) <= budget) return [clean];
  const clauses = (clean.match(CLAUSE_RE) ?? [clean]).map((c) => c.trim()).filter(Boolean);
  const parts = clauses.flatMap((c) => (textUnits(c) > budget ? evenPieces(c, budget) : [c]));
  return fixPunctuation(
    parts.reduce<string[]>((acc, part) => {
      const last = acc[acc.length - 1];
      if (last !== undefined && textUnits(last + part) <= budget) return [...acc.slice(0, -1), last + part];
      return [...acc, part];
    }, []),
  );
}
