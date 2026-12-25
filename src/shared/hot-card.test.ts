import test from "node:test";
import assert from "node:assert/strict";
import { CARD_MOTIONS, PAGE_CHARS, VIDEO_CARD_SAFE, hotVideoLines, hotVideoPages, videoCardLayout } from "./hot-card.ts";
import { ZOOM } from "./film.ts";

const W = 1080;
const H = 1920;
const NL = String.fromCharCode(10);

test("视频卡片的边距大于镜头推近时裁掉的部分，水印和色条不会被切", () => {
  const crop = (1 - 1 / (1 + ZOOM)) / 2;
  assert.ok(VIDEO_CARD_SAFE.side > crop);
  assert.ok(VIDEO_CARD_SAFE.top > crop);
  assert.deepEqual(CARD_MOTIONS, ["push-in", "pull-out"]);
});

test("视频卡片每张显示的就是要念的整段话，和配音一一对应", () => {
  const body = ["1. 以前晚上刷手机。第二天起不来", "2. 早上先做最难的事"].join(NL);
  assert.deepEqual(hotVideoLines("早起三十天", body), ["早起三十天", "以前晚上刷手机。第二天起不来", "早上先做最难的事"]);
  assert.deepEqual(hotVideoLines("只有标题", "  "), ["只有标题"]);
});

test("短句用大字，长段自动缩小字号，整块落在安全区中间", () => {
  const short = videoCardLayout("早上先做最难的事", W, H, "point");
  const long = videoCardLayout("以前晚上抱着手机刷到停不下来，第二天起不来，白天没精神，晚上又想补偿自己继续刷，越刷越晚，整个人陷进一个怪圈里出不来。后来我把手机放到客厅充电，卧室只留一本纸书，第一周很难熬，第二周开始能在十一点前睡着，早上六点自然醒", W, H, "point");
  assert.ok(short.size > long.size);
  for (const box of [short, long]) {
    assert.ok(box.top >= H * VIDEO_CARD_SAFE.top);
    assert.ok(box.top + box.height <= H * (1 - VIDEO_CARD_SAFE.bottom));
    assert.ok(box.lines.length <= 8);
  }
  const mid = (H * VIDEO_CARD_SAFE.top + H * (1 - VIDEO_CARD_SAFE.bottom)) / 2;
  assert.ok(Math.abs(short.top + short.height / 2 - mid) < 2);
});

test("卡片换行不在词中间断开", () => {
  const box = videoCardLayout("新手做小红书最容易踩的坑就是不看数据只凭感觉发笔记", W, H, "point");
  assert.equal(box.lines.join(""), "新手做小红书最容易踩的坑就是不看数据只凭感觉发笔记");
  assert.ok(!box.lines.some((l, i) => i > 0 && l.startsWith("书")));
});

test("长段落按句子拆成几张续页卡，每张不超过上限，编号沿用同一个要点", () => {
  const body = "1. 以前晚上抱着手机刷到停不下来，第二天起不来。这30天我给自己定了个规矩：晚上不刷手机，到点睡；早上起来先喝一杯温水，然后不急着看消息，直接把最难的那件事放到早上做。" + NL + "2. 坚持三十天看看";
  const pages = hotVideoPages("早起", body);
  assert.equal(pages[0].n, 0);
  assert.ok(pages.length >= 4);
  assert.ok(pages.slice(1, -1).every((p) => p.n === 1));
  assert.equal(pages[pages.length - 1].n, 2);
  assert.ok(pages.every((p) => Array.from(p.text).length <= PAGE_CHARS || !/[。！？；]/u.test(p.text.slice(0, -1))));
  assert.equal(pages.slice(1, -1).map((p) => p.text).join(""), "以前晚上抱着手机刷到停不下来，第二天起不来。这30天我给自己定了个规矩：晚上不刷手机，到点睡；早上起来先喝一杯温水，然后不急着看消息，直接把最难的那件事放到早上做");
  assert.deepEqual(hotVideoLines("早起", body), pages.map((p) => p.text));
});
