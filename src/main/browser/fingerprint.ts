import type { WebContents } from "electron";
import type { Fingerprint } from "../../shared/account-env";

const CDP_TIMEOUT_MS = 5000;
const CHROME_VERSION = process.versions.chrome || "142.0.0.0";
const CHROME_MAJOR = CHROME_VERSION.split(".")[0];
const GREASE = { brand: "Not_A Brand", major: "99", full: "99.0.0.0" };
const WORKER_TYPES = new Set(["worker", "shared_worker", "service_worker"]);

export const chromeUa = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;

const uaMetadata = {
  brands: [
    { brand: "Chromium", version: CHROME_MAJOR },
    { brand: "Google Chrome", version: CHROME_MAJOR },
    { brand: GREASE.brand, version: GREASE.major },
  ],
  fullVersionList: [
    { brand: "Chromium", version: CHROME_VERSION },
    { brand: "Google Chrome", version: CHROME_VERSION },
    { brand: GREASE.brand, version: GREASE.full },
  ],
  platform: "Windows",
  platformVersion: "10.0.0",
  architecture: "x86",
  model: "",
  mobile: false,
  bitness: "64",
  wow64: false,
};

export interface EnvProfile {
  fingerprint: Fingerprint;
  timezone?: string;
}

const core = (fp: Fingerprint) => `
const seed=${fp.noiseSeed}>>>0;
const nativeToString=Function.prototype.toString;
const fakes=new WeakMap();
const mask=(fn,name)=>{fakes.set(fn,"function "+name+"() { [native code] }");return fn};
const ts=mask(function toString(){return fakes.has(this)?fakes.get(this):nativeToString.call(this)},"toString");
Object.defineProperty(Function.prototype,"toString",{...Object.getOwnPropertyDescriptor(Function.prototype,"toString"),value:ts});
const getter=(proto,key,fn)=>{const d=proto&&Object.getOwnPropertyDescriptor(proto,key);if(!d||!d.get)return;Object.defineProperty(proto,key,{...d,get:mask(fn,"get "+key)})};
const method=(proto,key,wrap)=>{const d=proto&&Object.getOwnPropertyDescriptor(proto,key);if(!d||typeof d.value!=="function")return;Object.defineProperty(proto,key,{...d,value:mask(wrap(d.value),key)})};
const nav=self.WorkerNavigator?WorkerNavigator.prototype:self.Navigator&&Navigator.prototype;
getter(nav,"hardwareConcurrency",()=>${fp.cores});
getter(nav,"deviceMemory",()=>${fp.memory});
const glParam=(orig)=>function getParameter(k){if(k===37446)return ${JSON.stringify(fp.gpu.renderer)};if(k===37445)return ${JSON.stringify(fp.gpu.vendor)};return orig.call(this,k)};
for(const C of [self.WebGLRenderingContext,self.WebGL2RenderingContext])if(C)method(C.prototype,"getParameter",glParam);
const rnd=(i)=>{let x=(seed^Math.imul(i+1,2246822519))>>>0;x^=x>>>15;x=Math.imul(x,2654435761)>>>0;x^=x>>>13;return x>>>0};
const noise=(d)=>{for(let i=0;i<d.length;i+=4)if((rnd(i>>2)&63)===0)d[i]=d[i]^1;return d};
`;

const pageOnly = (fp: Fingerprint) => `
const W=${fp.screen.width},H=${fp.screen.height},TASKBAR=48;
const sp=self.Screen&&Screen.prototype;
getter(sp,"width",()=>W);getter(sp,"height",()=>H);getter(sp,"availWidth",()=>W);getter(sp,"availHeight",()=>H-TASKBAR);
const c2d=self.CanvasRenderingContext2D&&CanvasRenderingContext2D.prototype;
const gid=c2d&&c2d.getImageData;
method(c2d,"getImageData",(orig)=>function getImageData(...a){const img=orig.apply(this,a);noise(img.data);return img});
const shadow=(c)=>{const o=document.createElement("canvas");o.width=c.width;o.height=c.height;const x=o.getContext("2d");x.drawImage(c,0,0);const img=gid.call(x,0,0,c.width,c.height);noise(img.data);x.putImageData(img,0,0);return o};
const hc=self.HTMLCanvasElement&&HTMLCanvasElement.prototype;
method(hc,"toDataURL",(orig)=>function toDataURL(...a){return this.width&&this.height&&this.getContext&&gid?orig.apply(shadow(this),a):orig.apply(this,a)});
method(hc,"toBlob",(orig)=>function toBlob(...a){return this.width&&this.height&&gid?orig.apply(shadow(this),a):orig.apply(this,a)});
const touched=new WeakSet();
method(self.AudioBuffer&&AudioBuffer.prototype,"getChannelData",(orig)=>function getChannelData(...a){const r=orig.apply(this,a);if(!touched.has(r)){touched.add(r);for(let i=0;i<r.length;i+=97)r[i]+=((rnd(i)&255)-128)*1e-9}return r});
`;

const wrap = (body: string) => `(()=>{try{${body}}catch(e){}})();`;
export const pageScript = (fp: Fingerprint) => wrap(core(fp) + pageOnly(fp));
export const workerScript = (fp: Fingerprint) => wrap(core(fp));

const pinned = new WeakSet<WebContents>();
const applied = new WeakMap<WebContents, string>();

export const isPinned = (wc: WebContents) => pinned.has(wc);

function send(wc: WebContents, method: string, params: object = {}, sessionId?: string) {
  const call = wc.debugger.sendCommand(method, params, sessionId);
  return Promise.race([call, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("cdp timeout " + method)), CDP_TIMEOUT_MS))]);
}

async function setupTarget(wc: WebContents, profile: EnvProfile, sessionId: string | undefined, isWorker: boolean) {
  const fp = profile.fingerprint;
  await send(wc, "Emulation.setUserAgentOverride", { userAgent: chromeUa, acceptLanguage: "zh-CN,zh", platform: "Win32", userAgentMetadata: uaMetadata }, sessionId).catch(() => undefined);
  if (isWorker) {
    await send(wc, "Runtime.evaluate", { expression: workerScript(fp) }, sessionId).catch(() => undefined);
  } else {
    if (profile.timezone) await send(wc, "Emulation.setTimezoneOverride", { timezoneId: profile.timezone }, sessionId).catch(() => undefined);
    await send(wc, "Emulation.setHardwareConcurrencyOverride", { hardwareConcurrency: fp.cores }, sessionId).catch(() => undefined);
    await send(wc, "Page.enable", {}, sessionId);
    await send(wc, "Page.addScriptToEvaluateOnNewDocument", { source: pageScript(fp), runImmediately: true }, sessionId);
  }
  await send(wc, "Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId).catch(() => undefined);
  if (sessionId) await send(wc, "Runtime.runIfWaitingForDebugger", {}, sessionId).catch(() => undefined);
}

export async function applyProfile(wc: WebContents, profile: EnvProfile) {
  const key = JSON.stringify(profile);
  if (applied.get(wc) === key) return;
  if (!wc.getURL()) await wc.loadURL("about:blank").catch(() => undefined);
  if (!wc.debugger.isAttached()) wc.debugger.attach("1.3");
  pinned.add(wc);
  if (!applied.has(wc)) {
    wc.debugger.on("message", (_event, method, params: { sessionId: string; targetInfo: { type: string } }) => {
      if (method !== "Target.attachedToTarget") return;
      const current = applied.get(wc);
      if (!current) return;
      void setupTarget(wc, JSON.parse(current) as EnvProfile, params.sessionId, WORKER_TYPES.has(params.targetInfo.type)).catch(() => undefined);
    });
    wc.debugger.on("detach", () => {
      applied.delete(wc);
      pinned.delete(wc);
    });
  }
  applied.set(wc, key);
  await setupTarget(wc, profile, undefined, false);
}
