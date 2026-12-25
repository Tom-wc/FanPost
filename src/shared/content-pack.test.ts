import test from "node:test";
import assert from "node:assert/strict";
import { draftFromRow, fileKey, parseManifest, planPacks, platformFromName, rowReady, targetFromName, withAccounts, copyFromText, type PackSpec } from "./content-pack.ts";
import type { Account } from "./types.ts";

const acc = (id: string, platform: Account["platform"], name: string, online = true, remark?: string) =>
  ({ id, platform, name, loginStatus: online ? "logged_in" : "logged_out", ...(remark ? { remark } : {}) }) as unknown as Account;

const accounts = [
  acc("dy1", "douyin", "抖音一号", false),
  acc("dy2", "douyin", "抖音二号", true, "美食号"),
  acc("xhs", "xiaohongshu", "红书号"),
  acc("wb", "weibo", "微博号"),
  acc("ks", "kuaishou", "快手号", false),
];

test("平台名支持中文、英文和简写", () => {
  assert.equal(platformFromName("抖音"), "douyin");
  assert.equal(platformFromName("B站"), "bilibili");
  assert.equal(platformFromName(" XHS "), "xiaohongshu");
  assert.equal(platformFromName("视频号"), "weixin");
  assert.equal(platformFromName("随便"), undefined);
});

test("文件名带 @备注名 指定账号", () => {
  assert.deepEqual(targetFromName("抖音@美食号"), { platform: "douyin", account: "美食号" });
  assert.deepEqual(targetFromName("小红书"), { platform: "xiaohongshu" });
  assert.equal(targetFromName("未知@号"), undefined);
});

test("文件名编号拆成平台和序号", () => {
  assert.deepEqual(fileKey("小红书-2"), { head: "小红书", index: 2 });
  assert.deepEqual(fileKey("通用_10"), { head: "通用", index: 10 });
  assert.deepEqual(fileKey("抖音@美食号-1"), { head: "抖音@美食号", index: 1 });
  assert.deepEqual(fileKey("抖音"), { head: "抖音" });
});

test("视频按平台各发各的，不写 @ 选第一个在线账号", () => {
  const spec: PackSpec = {
    name: "选题A",
    common: { title: "通用标题", text: "通用简介" },
    targets: [{ platform: "douyin", part: { video: "C:/p/抖音.mp4", cover: "C:/p/抖音.jpg", title: "抖音标题", text: "抖音简介", topics: ["美食"] } }],
  };
  const { rows, problems } = planPacks([spec], accounts);
  assert.deepEqual(problems, []);
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.type, "video");
  assert.deepEqual(r.accountIds, ["dy2"]);
  assert.deepEqual(r.media, ["C:/p/抖音.mp4"]);
  assert.equal(r.cover, "C:/p/抖音.jpg");
  assert.ok(rowReady(r));
  const d = draftFromRow(r);
  assert.equal(d.type, "video");
  assert.deepEqual(d.accountIds, ["dy2"]);
  assert.equal(d.coverPath, "C:/p/抖音.jpg");
  assert.equal(d.declaration, "ai");
});

test("图文没有自己的图用通用图，没有文案用通用文案", () => {
  const spec: PackSpec = {
    name: "选题B",
    common: { images: ["C:/p/通用-1.jpg", "C:/p/通用-2.jpg"], title: "通用标题", text: "通用正文" },
    targets: [
      { platform: "xiaohongshu", part: { images: ["C:/p/小红书-1.jpg"], title: "红书标题", text: "红书正文" } },
      { platform: "weibo", part: { text: "微博正文" } },
    ],
  };
  const { rows: all } = planPacks([spec], accounts);
  const rows = all.filter((r) => !r.defaultOff);
  assert.equal(rows.length, 2);
  assert.ok(all.filter((r) => r.defaultOff).every((r) => r.notes.includes("用通用图片")));
  assert.deepEqual(rows[0].media, ["C:/p/小红书-1.jpg"]);
  assert.equal(rows[0].title, "红书标题");
  assert.deepEqual(rows[1].media, ["C:/p/通用-1.jpg", "C:/p/通用-2.jpg"]);
  assert.ok(rows[1].notes.includes("用通用图片"));
  assert.equal(draftFromRow(rows[1]).coverPath, "C:/p/通用-1.jpg");
  assert.ok(rows.every(rowReady));
});

test("不写 @ 时默认勾选该平台全部已登录账号，写 @ 只发那一个", () => {
  const more = [...accounts, acc("dy3", "douyin", "抖音三号")];
  const spec: PackSpec = { name: "多号", common: {}, targets: [{ platform: "douyin", part: { video: "C:/p/抖音.mp4", title: "t" } }] };
  const { rows } = planPacks([spec], more);
  assert.deepEqual(rows[0].accountIds, ["dy2", "dy3"]);
  assert.ok(rowReady(rows[0]));
  assert.deepEqual(draftFromRow(rows[0]).accountIds, ["dy2", "dy3"]);
  const fixed = planPacks([{ ...spec, targets: [{ ...spec.targets[0], account: "美食号" }] }], more);
  assert.deepEqual(fixed.rows[0].accountIds, ["dy2"]);
});

test("预览里改账号会重新校验", () => {
  const spec: PackSpec = { name: "改号", common: {}, targets: [{ platform: "douyin", part: { video: "C:/p/抖音.mp4", title: "t" } }] };
  const row = planPacks([spec], accounts).rows[0];
  const withOffline = withAccounts(row, ["dy2", "dy1"], accounts);
  assert.match(withOffline.problems.join(), /抖音一号 已掉线/);
  assert.ok(!rowReady(withOffline));
  assert.match(withAccounts(row, ["xhs"], accounts).problems.join(), /不属于抖音/);
  assert.match(withAccounts(row, [], accounts).problems.join(), /没有选账号/);
  const back = withAccounts(withOffline, ["dy2", "dy2"], accounts);
  assert.deepEqual(back.accountIds, ["dy2"]);
  assert.ok(rowReady(back));
});

test("账号掉线、找不到、没添加的行标红", () => {
  const spec: PackSpec = {
    name: "选题C",
    common: {},
    targets: [
      { platform: "kuaishou", part: { video: "C:/p/快手.mp4" } },
      { platform: "douyin", account: "不存在", part: { video: "C:/p/抖音.mp4" } },
      { platform: "bilibili", part: { video: "C:/p/B站.mp4" } },
    ],
  };
  const { rows } = planPacks([spec], accounts);
  const row = (p: string) => rows.find((r) => r.platform === p)!;
  assert.match(row("kuaishou").problems.join(), /掉线/);
  assert.deepEqual(row("kuaishou").accountIds, []);
  assert.match(row("douyin").problems.join(), /找不到/);
  assert.match(row("bilibili").problems.join(), /还没有添加/);
  assert.ok(rows.every((r) => !rowReady(r)));
});

test("指定的账号掉线时不选上，行里写明掉线", () => {
  const spec: PackSpec = { name: "指定掉线", common: {}, targets: [{ platform: "douyin", account: "抖音一号", part: { video: "C:/p/抖音.mp4", title: "t" } }] };
  const row = planPacks([spec], accounts).rows[0];
  assert.deepEqual(row.accountIds, []);
  assert.match(row.problems.join(), /抖音一号.*掉线/);
  assert.ok(!rowReady(row));
});

test("超长标题自动缩短并提示", () => {
  const long = "这是一个特别特别特别长的标题超过二十个字一定会被缩短的";
  const spec: PackSpec = { name: "选题D", common: {}, targets: [{ platform: "xiaohongshu", part: { images: ["C:/p/1.jpg"], title: long, text: "正文" } }] };
  const { rows } = planPacks([spec], accounts);
  assert.ok(rows[0].title.length < long.length);
  assert.ok(rows[0].notes.some((n) => n.includes("已缩短")));
});

test("没有平台文件的选题跳过并说明", () => {
  const { rows, problems } = planPacks([{ name: "空的", common: { text: "x" }, targets: [] }], accounts);
  assert.equal(rows.length, 0);
  assert.match(problems[0], /没有按平台命名的文件/);
});

test("manifest.json 兼容，平台键支持 @账号", () => {
  const { spec, problems } = parseManifest(
    { name: "M", title: "通用", platforms: { "抖音@美食号": { video: "C:/p/a.mp4", topics: ["#美食"] }, 乱写: {} } },
    "dir",
  );
  assert.equal(spec?.name, "M");
  assert.equal(spec?.common.title, "通用");
  assert.deepEqual(spec?.targets[0], { platform: "douyin", account: "美食号", part: { video: "C:/p/a.mp4", topics: ["美食"] } });
  assert.equal(problems.length, 1);
});

test("WorkBuddy 分段文案：【标题】【正文】【话题】，其余段落忽略", () => {
  const raw = "【平台】抖音\n\n【标题】\n电子发票想打印？\n\n【正文】\n第一行\n第二行\n\n【话题】\n#电子发票 #报销工具\n\n【封面图】抖音.jpg\n\n【上传参数】\n文件：抖音.mp4\n\n---\n文案来源：x";
  assert.deepEqual(copyFromText(raw), { title: "电子发票想打印？", text: "第一行\n第二行", topics: ["电子发票", "报销工具"] });
  assert.deepEqual(copyFromText("标题\n#话题\n正文"), { title: "标题", text: "正文", topics: ["话题"] });
});

test("图片编号支持 _p1 写法，今日头条认作头条号", () => {
  assert.deepEqual(fileKey("小红书_p3"), { head: "小红书", index: 3 });
  assert.equal(platformFromName("今日头条"), "toutiao");
});

test("按已添加账号的平台列出：有自己素材的默认勾，只能用通用素材的列出但默认不勾", () => {
  const more = [...accounts, acc("qq", "qqmedia", "企鹅号")];
  const spec: PackSpec = {
    name: "平台找素材",
    common: { video: "C:/p/通用.mp4", title: "通用标题" },
    commonImage: { images: ["C:/p/图文/通用_p1.jpg"], title: "通用图文" },
    targets: [{ platform: "douyin", part: { video: "C:/p/抖音.mp4", title: "抖音" }, image: { images: ["C:/p/图文/抖音_p1.jpg"], title: "抖音图文" } }],
  };
  const { rows } = planPacks([spec], more);
  const key = (r: { type: string; platform: string }) => r.type + ":" + r.platform;
  const dyVideo = rows.find((r) => key(r) === "video:douyin");
  const dyImage = rows.find((r) => key(r) === "image_text:douyin");
  const qqVideo = rows.find((r) => key(r) === "video:qqmedia");
  const wbImage = rows.find((r) => key(r) === "image_text:weibo");
  assert.deepEqual(dyVideo?.media, ["C:/p/抖音.mp4"]);
  assert.equal(dyVideo?.defaultOff, undefined);
  assert.deepEqual(dyImage?.media, ["C:/p/图文/抖音_p1.jpg"]);
  assert.equal(dyImage?.title, "抖音图文");
  assert.deepEqual(qqVideo?.media, ["C:/p/通用.mp4"]);
  assert.equal(qqVideo?.defaultOff, true);
  assert.equal(wbImage?.title, "通用图文");
  assert.ok(!rows.some((r) => r.platform === "zhihu" && r.type === "video"));
});
