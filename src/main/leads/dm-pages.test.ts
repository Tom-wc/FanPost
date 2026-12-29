import test from "node:test";
import assert from "node:assert/strict";
import { DM_PAGES, DM_SCANNABLE, dmFillScript, isSystemDm } from "./dm-pages.ts";

test("私信已接入知乎、B站、小红书、微博、抖音、头条、百家号、视频号", () => {
  for (const p of ["zhihu", "bilibili", "xiaohongshu", "weibo", "douyin", "toutiao", "baijiahao", "weixin"] as const) {
    assert.ok(DM_PAGES[p], p + " 要有私信配置");
    assert.ok(DM_PAGES[p]?.listUrl.startsWith("https://"));
    assert.ok((DM_PAGES[p]?.extract || "").length > 0);
  }
  assert.deepEqual(
    [...DM_SCANNABLE].sort(),
    ["baijiahao", "bilibili", "douyin", "toutiao", "weibo", "weixin", "xiaohongshu", "zhihu"],
  );
});

test("私信抓取脚本和填入脚本语法正确", () => {
  for (const p of DM_SCANNABLE) {
    const cfg = DM_PAGES[p];
    assert.ok(cfg);
    assert.doesNotThrow(() => new Function(cfg.extract));
    const fill = dmFillScript(cfg, 0, "小王", "你好", false);
    assert.doesNotThrow(() => new Function(fill));
    assert.ok(fill.includes('"你好"'));
    assert.ok(fill.includes("return JSON.stringify({ ok: true, sent: false"));
  }
});

test("私信填入脚本转义正文与作者，不会拼出坏代码", () => {
  const cfg = DM_PAGES.zhihu;
  assert.ok(cfg);
  const fill = dmFillScript(cfg, 2, 'a"b\\c', '第一行\n"第二行"</script>', true);
  assert.doesNotThrow(() => new Function(fill));
  assert.ok(fill.includes("if (!true)"));
  assert.ok(fill.includes("const TEXT = \"第一行"));
});

test("系统通知类会话被认出来、正常用户不算", () => {
  assert.equal(isSystemDm("服务通知"), true);
  assert.equal(isSystemDm("系统通知"), true);
  assert.equal(isSystemDm("创作助手"), true);
  assert.equal(isSystemDm("哔哩哔哩智能机"), true);
  assert.equal(isSystemDm(""), true);
  assert.equal(isSystemDm("小王"), false);
  assert.equal(isSystemDm("MSI微星显卡官方账号"), false);
  assert.equal(isSystemDm("大导演张子恒"), false);
});

test("各平台官方号、系统通知和营销号的私信会话会被规避", () => {
  for (const name of [
    "钱包通知",
    "留言板",
    "超话社区",
    "粉丝红包",
    "微博安全中心",
    "微博管理员",
    "微博视频",
    "微博视频号",
    "微博珠宝臻选",
    "微博开新年",
    "新浪新闻",
    "哔哩哔哩大会员",
    "哔哩哔哩会员购",
    "哔哩哔哩英雄联盟赛事",
    "知乎汽车",
    "知乎视频",
    "知乎家居",
    "知乎小伙伴",
    "知乎管理员",
    "知乎小管家",
    "抖音安全中心",
    "小红书成长助手",
    "薯队长",
    "微信团队",
    "视频号团队",
    "头条小助手",
  ]) {
    assert.equal(isSystemDm(name), true, name);
  }
  for (const name of ["知乎用户", "知乎用户12345", "小红书用户", "微博用户_8899", "微信用户", "用户已注销"]) {
    assert.equal(isSystemDm(name), false, name);
  }
});

test("小红书只收单聊、B站只收最外层会话行", () => {
  const xhs = DM_PAGES.xiaohongshu;
  assert.ok(xhs);
  assert.ok(xhs.extract.includes("data-conv-kind"));
  assert.ok(xhs.extract.includes("c2c"));
  assert.ok((xhs.inputSel || "").includes("xhs-im-input-bar-editor"));
  const bili = DM_PAGES.bilibili;
  assert.ok(bili);
  assert.ok(bili.extract.includes("SessionItem__Name_"));
  assert.ok((bili.sendSel || "").includes("MessageSendBox__SendBtn"));
});

test("小红书没有发送按钮时用回车发送", () => {
  const xhs = DM_PAGES.xiaohongshu;
  assert.ok(xhs);
  assert.equal(xhs.sendKey, "enter");
  const fill = dmFillScript(xhs, 0, "小王", "你好", true);
  assert.doesNotThrow(() => new Function(fill));
  assert.ok(fill.includes('SEND_KEY = "enter"'));
  assert.ok(fill.includes('new KeyboardEvent("keydown"'));
  assert.ok(fill.includes("sendButton: label || (SEND_KEY ? \"回车\" : \"\")"));
});

test("抖音私信走创作者中心消息页，发送按钮用 e2e 标记", () => {
  const dy = DM_PAGES.douyin;
  assert.ok(dy);
  assert.equal(dy.listUrl, "https://creator.douyin.com/creator-micro/data/following/chat");
  assert.ok(dy.extract.includes("data-e2e='conversation-item'") || dy.extract.includes('data-e2e="conversation-item"'));
  assert.ok(dy.extract.includes("conversationConversationItemtitle"));
  assert.equal(dy.sendSel, ".e2e-send-msg-btn");
  assert.ok((dy.inputSel || "").includes("messageEditorinputArea"));
  assert.ok(DM_SCANNABLE.includes("douyin"));
  const fill = dmFillScript(dy, 0, "小王", "你好", true);
  assert.doesNotThrow(() => new Function(fill));
  assert.ok(fill.includes("pointerdown"));
  assert.equal(isSystemDm("抖音小助手"), true);
});

test("头条私信走消息中心的私信会话，输入框与发送按钮来自 IM 组件", () => {
  const tt = DM_PAGES.toutiao;
  assert.ok(tt);
  assert.equal(tt.listUrl, "https://mp.toutiao.com/profile_v4/personal/message");
  assert.ok(tt.extract.includes("notify-im-user-item"));
  assert.ok(tt.extract.includes("recent-msg"));
  assert.equal(tt.listSel, ".notify-im-user-item");
  assert.ok((tt.inputSel || "").includes("textarea.editor"));
  assert.equal(tt.sendSel, ".message-box-btn");
  assert.equal(isSystemDm("话题邀请"), true);
  assert.equal(isSystemDm("作者成长助手"), true);
  assert.equal(isSystemDm("活动通知"), true);
});

test("百家号私信用会话列表与 Lexical 编辑器，发送按钮按类名子串匹配", () => {
  const bj = DM_PAGES.baijiahao;
  assert.ok(bj);
  assert.equal(bj.listUrl, "https://baijiahao.baidu.com/builder/rc/fans");
  assert.ok(bj.extract.includes("list-item-wraper"));
  assert.ok(bj.extract.includes("username"));
  assert.ok(bj.extract.includes("msg-content-main"));
  assert.equal(bj.listSel, ".list-item-wraper .list-item");
  assert.ok((bj.inputSel || "").includes("editorInput"));
  assert.ok((bj.sendSel || "").includes("sendBtn"));
});

test("视频号私信在 wujie 的 shadowRoot 里查找会话和输入框", () => {
  const wx = DM_PAGES.weixin;
  assert.ok(wx);
  assert.equal(wx.listUrl, "https://channels.weixin.qq.com/platform/private_msg");
  assert.equal(wx.shadowHost, "wujie-app");
  assert.ok(wx.extract.includes("wujie-app"));
  assert.ok(wx.extract.includes("session-wrap"));
  assert.equal(wx.listSel, ".session-wrap");
  assert.equal(wx.inputSel, "textarea.edit_area");
  assert.equal(wx.sendSel, "mp-button.btn");
  const fill = dmFillScript(wx, 0, "小王", "你好", false);
  assert.doesNotThrow(() => new Function(fill));
  assert.ok(fill.includes('const SHADOW = "wujie-app"'));
  assert.ok(fill.includes("hostEl.shadowRoot"));
  assert.ok(fill.includes("[...scope.querySelectorAll("));
});

test("私信富文本输入框先请主进程可信输入，编辑器状态没更新时再退回页面内填入", () => {
  const zh = DM_PAGES.zhihu;
  assert.ok(zh);
  const fill = dmFillScript(zh, 0, "小王", "你好", false);
  assert.ok(fill.includes("__fpInputReq"));
  assert.ok(fill.lastIndexOf('document.execCommand("insertText"') > fill.indexOf("__fpInputReq"));
});

test("没有 shadowHost 的平台仍在 document 里查找", () => {
  const zh = DM_PAGES.zhihu;
  assert.ok(zh);
  const fill = dmFillScript(zh, 0, "小王", "你好", false);
  assert.ok(fill.includes('const SHADOW = ""'));
  assert.ok(fill.includes("|| document"));
});
