import test from "node:test";
import assert from "node:assert/strict";
import { parsePixabayPhotos, pixabayPhotoUrl } from "./stock-photo.ts";

test("photo search asks Pixabay for safe photos in the card's orientation", () => {
  const url = new URL(pixabayPhotoUrl("morning coffee", "k1", "portrait"));
  assert.equal(url.origin + url.pathname, "https://pixabay.com/api/");
  assert.equal(url.searchParams.get("q"), "morning coffee");
  assert.equal(url.searchParams.get("image_type"), "photo");
  assert.equal(url.searchParams.get("orientation"), "vertical");
  assert.equal(url.searchParams.get("safesearch"), "true");
  assert.equal(new URL(pixabayPhotoUrl("desk", "k1", "landscape")).searchParams.get("orientation"), "horizontal");
});

test("photo hits keep the large image and its tags, small ones are dropped", () => {
  const json = {
    hits: [
      { id: 1, largeImageURL: "https://x/1.jpg", imageWidth: 4000, imageHeight: 6000, tags: "coffee, cup, morning" },
      { id: 2, largeImageURL: "https://x/2.jpg", imageWidth: 500, imageHeight: 400, tags: "tiny" },
      { id: 3, imageWidth: 4000, imageHeight: 3000, tags: "no url" },
    ],
  };
  const photos = parsePixabayPhotos(json);
  assert.equal(photos.length, 1);
  assert.deepEqual(photos[0], { id: "pixabay-photo-1", source: "pixabay", url: "https://x/1.jpg", width: 4000, height: 6000, duration: 0, tags: "coffee, cup, morning" });
  assert.deepEqual(parsePixabayPhotos({}), []);
});

test("every card page gets a different photo, borrowing spare hits when its own search found none", async () => {
  const { assignPhotos } = await import("./stock-photo.ts");
  const clip = (id: string) => ({ id, source: "pixabay" as const, url: id, width: 1, height: 1, duration: 0 });
  const picked = assignPhotos([[clip("a"), clip("b")], [], [clip("a"), clip("c")], []]);
  assert.deepEqual(picked.map((c) => c?.id), ["a", "b", "c", undefined]);
});

test("a page keeps its own first hit when nothing clashes", async () => {
  const { assignPhotos } = await import("./stock-photo.ts");
  const clip = (id: string) => ({ id, source: "pixabay" as const, url: id, width: 1, height: 1, duration: 0 });
  assert.deepEqual(assignPhotos([[clip("x")], [clip("y")]]).map((c) => c?.id), ["x", "y"]);
});

test("pages still empty after sharing fall back to the topic search results", async () => {
  const { assignPhotos } = await import("./stock-photo.ts");
  const clip = (id: string) => ({ id, source: "pixabay" as const, url: id, width: 1, height: 1, duration: 0 });
  assert.deepEqual(assignPhotos([[clip("a")], [], []], [clip("a"), clip("t1"), clip("t2")]).map((c) => c?.id), ["a", "t1", "t2"]);
});
