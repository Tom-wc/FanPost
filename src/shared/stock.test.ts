import test from "node:test";
import assert from "node:assert/strict";
import { buildPhotoTermMessages, buildTermMessages, chineseTerms, isEnglishTerm, mergeClips, parseTerms, stockSignupUrl, isFreshSearch, pickRelevant, SEARCH_CACHE_MS, type StockClip } from "./stock.ts";

const clip = (id: string, duration: number): StockClip => ({ id, source: "pexels", url: "https://x/" + id + ".mp4", width: 1080, height: 1920, duration });

test("mergeClips drops duplicates by id and keeps order", () => {
  assert.deepEqual(mergeClips([[clip("a", 6), clip("b", 6)], [clip("a", 6), clip("c", 6)]]).map((c) => c.id), ["a", "b", "c"]);
});

test("term prompt lists every shot and asks for JSON", () => {
  const msgs = buildTermMessages([{ line: "早上喝咖啡", visual: "咖啡杯特写" }, { line: "出门跑步", visual: "出门跑步" }], "晨间习惯");
  assert.match(msgs[0].content, /JSON/);
  assert.match(msgs[1].content, /Shot 1: 早上喝咖啡 \| visual: 咖啡杯特写/);
  assert.match(msgs[1].content, /Shot 2: 出门跑步$/);
});

test("parseTerms cleans terms and pads missing shots", () => {
  const raw = 'ok {"shots":[["Coffee Cup!", "coffee cup", "morning kitchen light warm sun"],["跑步", "running shoes"]]}';
  assert.deepEqual(parseTerms(raw, 3), [["coffee cup", "morning kitchen light warm"], ["running shoes"], []]);
  assert.deepEqual(parseTerms("garbage", 2), [[], []]);
});

test("照片卡片的搜索词提示词按页给词，要求带中国/亚洲语境", () => {
  const msgs = buildPhotoTermMessages(["杭州楼市回暖", "二手房挂牌量增加"], "杭州楼市");
  assert.match(msgs[0].content, /Pixabay/);
  assert.match(msgs[0].content, /china, chinese, asian/);
  assert.match(msgs[0].content, /"pages"/);
  assert.match(msgs[1].content, /Topic: 杭州楼市/);
  assert.match(msgs[1].content, /Page 1 \(cover\): 杭州楼市回暖/);
  assert.match(msgs[1].content, /Page 2: 二手房挂牌量增加/);
});

test("照片提示词的结果按 pages 字段解析", () => {
  const raw = '{"pages":[["hangzhou skyline","chinese city buildings"],["chinese apartment building"],[]]}';
  assert.deepEqual(parseTerms(raw, 3, "pages"), [["hangzhou skyline", "chinese city buildings"], ["chinese apartment building"], []]);
  assert.deepEqual(parseTerms(raw, 2), [[], []]);
});

test("标签写 china 也能对上 chinese 这类词", () => {
  const mk = (id: string, tags: string): StockClip => ({ id, source: "pixabay", url: id, width: 1080, height: 1920, duration: 0, tags });
  const out = pickRelevant([{ term: "chinese city", clips: [mk("cn", "china, city, street"), mk("us", "usa, city, street")] }]);
  assert.deepEqual(out.map((c) => c.id), ["cn"]);
});

test("搜索词带中国语境时，只有标签也带中国/亚洲的图才算相关", () => {
  const mk = (id: string, tags: string): StockClip => ({ id, source: "pixabay", url: id, width: 1080, height: 1920, duration: 0, tags });
  const out = pickRelevant([
    {
      term: "chinese apartment building",
      clips: [mk("paris", "apartment, building, balcony, paris, france"), mk("china", "apartment, building, china, chinese"), mk("asia", "apartment, building, asia")],
    },
  ]);
  assert.deepEqual(out.map((c) => c.id), ["china", "asia"]);
  const neutral = pickRelevant([{ term: "apartment building", clips: [mk("paris", "apartment, building, balcony, paris, france")] }]);
  assert.deepEqual(neutral.map((c) => c.id), ["paris"]);
});

test("没配 AI 时用中文画面词去搜，按是否英文选语言", () => {
  assert.equal(isEnglishTerm("city night"), true);
  assert.equal(isEnglishTerm("城市"), false);
  assert.deepEqual(chineseTerms("城市夜景，霓虹灯！", "城市生活"), ["城市夜景 霓虹灯", "城市生活"]);
});

test("signup links only resolve for known stock sources over https", () => {
  assert.equal(stockSignupUrl("pexels"), "https://www.pexels.com/api/");
  assert.equal(stockSignupUrl("pixabay"), "https://pixabay.com/api/docs/");
  assert.equal(stockSignupUrl("https://evil.example"), null);
  assert.equal(stockSignupUrl(undefined), null);
});

test("搜索结果按 Pixabay 要求缓存 24 小时，过期才重新请求", () => {
  const now = 1_000_000_000_000;
  assert.equal(isFreshSearch(now - 23 * 3600_000, now), true);
  assert.equal(isFreshSearch(now - 25 * 3600_000, now), false);
  assert.equal(isFreshSearch(Number.NaN, now), false);
  assert.equal(SEARCH_CACHE_MS, 24 * 3600_000);
});

test("素材标签至少对上某个搜索词的一半才算相关，都不相关就宁缺毋滥", () => {
  const mk = (id: string, tags: string): StockClip => ({ id, source: "pixabay", url: id, width: 1080, height: 1920, duration: 10, tags });
  const found = [
    { term: "drinking warm water morning", clips: [mk("sunrise", "sunrise, water, morning, drone"), mk("glass", "glass, water, woman, drinking, morning")] },
    { term: "glass water kitchen", clips: [mk("kitchen", "kitchen, glass, water, faucet"), mk("glass", "glass, water, woman, drinking, morning")] },
  ];
  assert.deepEqual(pickRelevant(found).map((c) => c.id), ["kitchen", "glass"]);
  assert.deepEqual(pickRelevant([{ term: "person marking calendar", clips: [mk("rain", "rain, street, night")] }]), []);
  assert.deepEqual(pickRelevant([{ term: "person marking calendar", clips: [mk("cal", "calendars, hand, marked, desk"), mk("rain", "rain, street")] }]).map((c) => c.id), ["cal"]);
  assert.deepEqual(pickRelevant([{ term: "早起 喝水", clips: [mk("any", "water")] }]).map((c) => c.id), ["any"]);
});

test("宗教、旗帜、武器、烟酒、暴露类素材直接排除，避开国内平台审核", () => {
  const mk = (id: string, tags: string): StockClip => ({ id, source: "pixabay", url: id, width: 1080, height: 1920, duration: 10, tags });
  const out = pickRelevant([{ term: "woman reading book", clips: [mk("quran", "woman, quran, read, book"), mk("bible", "woman, reading, book, bible"), mk("ok", "woman, reading, book, bed"), mk("wine", "woman, reading, book, wine")] }]);
  assert.deepEqual(out.map((c) => c.id), ["ok"]);
});

test("只靠早晨、阳光、水这类泛词凑分的素材不算相关", () => {
  const mk = (id: string, tags: string): StockClip => ({ id, source: "pixabay", url: id, width: 1080, height: 1920, duration: 10, tags });
  const out = pickRelevant([{ term: "morning sunlight workspace", clips: [mk("forest", "forest, fog, morning, sunlight"), mk("desk", "desk, workspace, morning, laptop")] }]);
  assert.deepEqual(out.map((c) => c.id), ["desk"]);
});

test("外币与自拍正脸标签过滤", () => {
  const mk = (id: string, tags: string): StockClip => ({ id, source: "pixabay", url: id, width: 1080, height: 1920, duration: 15, tags });
  const filtered = pickRelevant([{ term: "saving money desk", clips: [mk("usd", "dollar, banknote, money, saving"), mk("desk", "desk, notebook, saving, pen")] }]);
  assert.deepEqual(filtered.map((c) => c.id), ["desk"]);
});
