export interface DraftMedia {
  mediaPaths: string[];
  coverPath?: string;
}

const clean = (list: string[]) => list.map((x) => String(x ?? "").trim()).filter(Boolean);

export function draftMedia(images: string[], cover?: string): DraftMedia {
  const pics = clean(images);
  const top = String(cover ?? "").trim();
  const mediaPaths = top ? [top, ...pics.filter((p) => p !== top)] : Array.from(new Set(pics));
  const coverPath = top || mediaPaths[0];
  return { mediaPaths, ...(coverPath ? { coverPath } : {}) };
}
