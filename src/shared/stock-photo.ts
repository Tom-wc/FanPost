import type { Orientation, StockClip } from "./stock.ts";

const PHOTO_PER_PAGE = 30;
const PHOTO_MIN_SIDE = 1000;

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object");
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function pixabayPhotoUrl(term: string, key: string, orientation: Orientation, lang = "en"): string {
  const params = new URLSearchParams({
    key,
    q: term,
    image_type: "photo",
    orientation: orientation === "portrait" ? "vertical" : "horizontal",
    safesearch: "true",
    per_page: String(PHOTO_PER_PAGE),
    lang,
  });
  return "https://pixabay.com/api/?" + params.toString();
}

export function parsePixabayPhotos(json: unknown): StockClip[] {
  const hits = isRecord(json) && Array.isArray(json.hits) ? json.hits : [];
  return hits.flatMap((h): StockClip[] => {
    if (!isRecord(h)) return [];
    const url = String(h.largeImageURL ?? "");
    const width = num(h.imageWidth);
    const height = num(h.imageHeight);
    if (!url || Math.min(width, height) < PHOTO_MIN_SIDE) return [];
    return [{ id: "pixabay-photo-" + String(h.id ?? url), source: "pixabay", url, width, height, duration: 0, tags: String(h.tags ?? "") }];
  });
}

export function assignPhotos(candidates: StockClip[][], backup: StockClip[] = []): Array<StockClip | undefined> {
  const used = new Set<string>();
  const take = (list: StockClip[]) => {
    const hit = list.find((c) => !used.has(c.id));
    if (hit) used.add(hit.id);
    return hit;
  };
  const own = candidates.map((list) => take(list));
  const spare = [...candidates.flat(), ...backup];
  return own.map((hit) => hit ?? take(spare));
}
