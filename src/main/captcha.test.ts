import assert from "node:assert/strict";
import test from "node:test";
import { CAPTCHA_PROBE_JS, isCaptchaProbe, isOverlayClass, isVerifyFrame, isVerifyHref } from "./browser/captcha.ts";

test("weibo feed text with captcha words is not a captcha when no overlay carries it", () => {
  assert.equal(isCaptchaProbe({ dialog: "", frames: "", href: "https://weibo.com/" }), false);
});

test("verification dialog text is a captcha", () => {
  assert.equal(isCaptchaProbe({ dialog: "为保障账号安全，请完成下方验证", frames: "", href: "https://weibo.com/" }), true);
  assert.equal(isCaptchaProbe({ dialog: "请完成短信验证", frames: "", href: "https://member.bilibili.com/platform/upload/video/frame" }), true);
  assert.equal(isCaptchaProbe({ dialog: "百度安全验证 拖动滑块使图片转正", frames: "", href: "https://baijiahao.baidu.com/builder/rc/edit" }), true);
});

test("verification url or frame counts even without overlay text", () => {
  assert.equal(isCaptchaProbe({ dialog: "", frames: "", href: "https://passport.weibo.com/security/verify?x=1" }), true);
  assert.equal(isCaptchaProbe({ dialog: "", frames: "https://verify.snssdk.com/captcha/index.html", href: "https://creator.douyin.com/creator-micro/content/upload" }), true);
  assert.equal(isVerifyHref("https://weibo.com/"), false);
  assert.equal(isVerifyHref("https://creator.xiaohongshu.com/publish/publish"), false);
  assert.equal(isVerifyFrame("https://www.weibo.com/aj/static/editor.js"), false);
});

test("douyin page's always-present community security frame is not a captcha", () => {
  const listener = "https://creator.douyin.com/community_security/v2/general_appeal/listener";
  assert.equal(isVerifyFrame(listener), false);
  assert.equal(isVerifyFrame("https://www.douyin.com/ucenter/security/storage-bridge/index.html"), false);
  assert.equal(isCaptchaProbe({ dialog: "", frames: listener + " " + listener, href: "https://creator.douyin.com/creator-micro/content/manage" }), false);
  assert.equal(isVerifyFrame("https://sec.douyin.com/index.html"), true);
  assert.equal(isVerifyFrame("https://lf-rc1.yhgfb-cn-static.com/obj/rc-verifycenter/rmc-nocaptcha/1.0.0.54/index.html"), true);
});

test("probe only counts visible iframes with a real size", () => {
  assert.match(CAPTCHA_PROBE_JS, /getBoundingClientRect\(\);return r\.width>0&&r\.height>0/);
});

test("overlay classes cover dialog, verify layer and popup containers", () => {
  for (const name of ["W_layer", "woo-modal", "passMod_dialog-container", "base-verify-bg", "nc_wrapper", "el-overlay", "captcha-box", "drawer-mask"]) {
    assert.equal(isOverlayClass(name), true, name);
  }
  for (const name of ["", "wbpro-feed", "Feed_body_3R0rO", "woo-button"]) {
    assert.equal(isOverlayClass(name), false, name);
  }
});

test("probe script embeds the shared patterns and walks text nodes only when the page text hits", () => {
  assert.match(CAPTCHA_PROBE_JS, /安全验证\|请完成下方验证/);
  assert.match(CAPTCHA_PROBE_JS, /createTreeWalker/);
  assert.match(CAPTCHA_PROBE_JS, /position==='fixed'/);
  assert.match(CAPTCHA_PROBE_JS, /querySelectorAll\('iframe'\)/);
});
