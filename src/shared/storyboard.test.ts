import { test } from "node:test";
import assert from "node:assert/strict";
import { FILM_KINDS, filmKind, spansFromDurations } from "./storyboard.ts";

test("七种视频类型都有结构、节奏、默认转场和字幕样式", () => {
  assert.equal(FILM_KINDS.length, 7);
  for (const k of FILM_KINDS) {
    assert.ok(k.name && k.structure && k.hook, k.id);
    assert.ok(k.shotSeconds >= 2 && k.shotSeconds <= 8, k.id);
    assert.ok(k.transition && k.subtitle, k.id);
  }
  assert.equal(filmKind("不存在").id, FILM_KINDS[0].id);
});

test("每镜单独配音后按真实时长排时间，镜头之间留停顿，最后一镜不留", () => {
  assert.deepEqual(spansFromDurations([2, 3.5, 1], 0.25), [
    { start: 0, end: 2.25 },
    { start: 2.25, end: 6 },
    { start: 6, end: 7 },
  ]);
  assert.deepEqual(spansFromDurations([]), []);
});
