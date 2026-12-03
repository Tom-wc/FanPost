import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PROMOS, promosFor, promoIsAd, type PromoItem } from "./promo.ts";

const serverList: PromoItem[] = [
  { id: "lcofo", slot: "about", title: "发票打印助手", url: "https://lcofo.cn", ad: false },
  { id: "pmw2ti9x9", slot: "about", title: "Token平台", url: "https://oojj.top/", ad: false },
];

test("about slot keeps server links and adds the built-in proxy promo once", () => {
  const ids = promosFor(serverList, "about").map((p) => p.id);
  assert.deepEqual(ids, ["lcofo", "pmw2ti9x9", "qg-proxy-about"]);
  assert.equal(promosFor(serverList, "about").filter((p) => p.url.includes("qg.net")).length, 1);
});

test("about slot does not duplicate a promo the server already holds", () => {
  const withProxy: PromoItem[] = [...serverList, { id: "qg-proxy-about", slot: "about", title: "青果网络代理 IP", url: "https://www.qg.net/xdgqdmfd", ad: true }];
  assert.equal(promosFor(withProxy, "about").filter((p) => p.url.includes("qg.net")).length, 1);
});

test("falls back to the built-in about list when the server holds nothing", () => {
  assert.deepEqual(promosFor([], "about").map((p) => p.id), DEFAULT_PROMOS.filter((p) => p.slot === "about").map((p) => p.id));
});

test("keeps other slots unchanged", () => {
  assert.deepEqual(promosFor(serverList, "home"), []);
  assert.deepEqual(promosFor(serverList, "mp"), []);
  assert.deepEqual(promosFor([], "env").map((p) => p.id), ["qg-proxy"]);
});

test("partner hosts carry the ad tag even when the server forgot it", () => {
  assert.equal(promoIsAd(serverList[0]), false);
  assert.equal(promoIsAd(serverList[1]), true);
  assert.equal(promoIsAd({ id: "x", slot: "about", title: "青果", url: "https://www.qg.net/xdgqdmfd", ad: false }), true);
  assert.equal(promoIsAd({ id: "y", slot: "about", title: "别家", url: "https://example.com/", ad: true }), true);
  assert.equal(promoIsAd({ id: "z", slot: "about", title: "坏链接", url: "not a url", ad: false }), false);
});
