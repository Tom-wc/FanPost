export const CAPTCHA_TEXT_SOURCE = "安全验证|请完成下方验证|拖动.{0,6}滑块|滑块验证|扫码验证|请完成短信验证|短信验证码";
export const CAPTCHA_TEXT = new RegExp(CAPTCHA_TEXT_SOURCE);
export const VERIFY_LAYER = /verify|captcha/i;

const OVERLAY_CLASS = /modal|dialog|popup|layer|verify|captcha|mask|overlay|drawer|geetest|nc_wrapper|nc-container/i;
const VERIFY_URL = /captcha|verify|security/i;
const VERIFY_FRAME = /captcha|verify|geetest|(?:^|[/.])sec(?:[/.?]|$)/i;
const ORIGIN = /^[a-z]+:\/\/[^/]+/i;
const MAX_BODY_CHARS = 8000;
const MAX_TEXT_NODES = 30000;
const MAX_DIALOG_HITS = 8;
const MAX_SNIPPET_CHARS = 120;

export interface CaptchaProbe {
  dialog: string;
  frames: string;
  href: string;
}

export const isOverlayClass = (className: string) => OVERLAY_CLASS.test(className);
export const isVerifyHref = (href: string) => VERIFY_URL.test(href.replace(ORIGIN, ""));
export const isVerifyFrame = (src: string) => VERIFY_FRAME.test(src);

export function isCaptchaProbe(probe: CaptchaProbe): boolean {
  return CAPTCHA_TEXT.test(probe.dialog) || isVerifyHref(probe.href) || isVerifyFrame(probe.frames);
}

export const emptyProbe = (): CaptchaProbe => ({ dialog: "", frames: "", href: "" });

const reg = (source: string, flags = "") => "new RegExp(" + JSON.stringify(source) + (flags ? "," + JSON.stringify(flags) : "") + ")";

export const CAPTCHA_PROBE_JS =
  "(()=>{" +
  "const RE=" + reg(CAPTCHA_TEXT_SOURCE) + ";const CLS=" + reg(OVERLAY_CLASS.source, "i") + ";const FRAME=" + reg(VERIFY_FRAME.source, "i") + ";const URL=" + reg(VERIFY_URL.source, "i") + ";" +
  "const vis=e=>{if(!e||!e.getClientRects().length||getComputedStyle(e).visibility==='hidden')return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0};" +
  "const frames=[...document.querySelectorAll('iframe')].filter(vis).map(f=>f.src||'').filter(s=>FRAME.test(s)).join(' ');" +
  "const href=location.href;const body=(document.body&&document.body.innerText||'').slice(0," + MAX_BODY_CHARS + ");" +
  "if(!RE.test(body)&&!frames&&!URL.test(href.replace(" + ORIGIN.toString() + ",'')))return{dialog:'',frames:'',href};" +
  "const inOverlay=n=>{for(let e=n.parentElement;e&&e!==document.documentElement;e=e.parentElement){if(CLS.test(String(e.className||''))||getComputedStyle(e).position==='fixed')return true}return false};" +
  "const out=[];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;let seen=0;" +
  "while((n=w.nextNode())&&seen<" + MAX_TEXT_NODES + "){seen++;const v=(n.nodeValue||'').trim();if(!v||!RE.test(v))continue;if(!inOverlay(n))continue;out.push(v.slice(0," + MAX_SNIPPET_CHARS + "));if(out.length>=" + MAX_DIALOG_HITS + ")break}" +
  "return{dialog:out.join(' '),frames,href}})()";
