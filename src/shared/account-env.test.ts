import assert from "node:assert/strict";
import test from "node:test";
import {
  shouldAskNetwork,
  envIssues,
  envStatus,
  normalizeRequireProxy,
  preflightIssues,
  fingerprintFor,
  localPeers,
  normalizeEnv,
  parseProxy,
  parseProxyLines,
  proxyLabel,
  sharedExitIps,
  timezoneForRegion,
  type AccountEnv,
} from "./account-env.ts";

test("parseProxy reads ip:port:user:pass from a provider panel", () => {
  assert.deepEqual(parseProxy("1.2.3.4:8000:alice:s3cr:et"), { scheme: "http", host: "1.2.3.4", port: 8000, username: "alice", password: "s3cr:et" });
});

test("parseProxy reads socks5 urls with credentials", () => {
  assert.deepEqual(parseProxy("socks5://bob:p%40ss@proxy.example.com:1080"), { scheme: "socks5", host: "proxy.example.com", port: 1080, username: "bob", password: "p@ss" });
});

test("parseProxy reads user:pass@host:port without scheme", () => {
  assert.deepEqual(parseProxy("u:p@10.0.0.1:3128"), { scheme: "http", host: "10.0.0.1", port: 3128, username: "u", password: "p" });
});

test("parseProxy accepts the formats proxy vendors hand out", () => {
  const auth = { scheme: "http", host: "1.2.3.4", port: 8000, username: "user", password: "pass" };
  for (const line of ["user:pass:1.2.3.4:8000", "1.2.3.4:8000@user:pass", "1.2.3.4 8000 user pass", "1.2.3.4\t8000\tuser\tpass", "1.2.3.4:8000,user,pass", "1.2.3.4:8000|user|pass", "user:pass@1.2.3.4:8000 # 备注"]) {
    assert.deepEqual(parseProxy(line), auth, line);
  }
  assert.deepEqual(parseProxy("1.2.3.4：8000"), { scheme: "http", host: "1.2.3.4", port: 8000 });
  assert.deepEqual(parseProxy("tunnel.example.net:12345"), { scheme: "http", host: "tunnel.example.net", port: 12345 });
  assert.deepEqual(parseProxy("socks5h://u:p@1.2.3.4:1080/"), { scheme: "socks5", host: "1.2.3.4", port: 1080, username: "u", password: "p" });
  assert.deepEqual(parseProxy("http://u-zone-cn:p@gw.example.com:7777"), { scheme: "http", host: "gw.example.com", port: 7777, username: "u-zone-cn", password: "p" });
  assert.deepEqual(parseProxy("http://[2001:db8::1]:8080"), { scheme: "http", host: "2001:db8::1", port: 8080 });
});

test("parseProxy rejects bad ports and junk", () => {
  assert.equal(parseProxy("1.2.3.4:99999"), undefined);
  assert.equal(parseProxy("hello"), undefined);
  assert.equal(parseProxy("ftp://1.2.3.4:21"), undefined);
  assert.equal(parseProxy(""), undefined);
});

test("parseProxyLines skips blanks and reports bad lines by number", () => {
  const r = parseProxyLines("1.1.1.1:80\n\n bad line \n2.2.2.2:81:u:p\n");
  assert.equal(r.proxies.length, 2);
  assert.deepEqual(r.bad, [3]);
});

test("proxyLabel never shows the password", () => {
  const label = proxyLabel({ scheme: "socks5", host: "1.2.3.4", port: 1080, username: "u", password: "topsecret" });
  assert.equal(label.includes("topsecret"), false);
  assert.match(label, /SOCKS5 1\.2\.3\.4:1080/);
});

test("fingerprintFor is stable per seed and differs between seeds", () => {
  const a1 = fingerprintFor(12345);
  const a2 = fingerprintFor(12345);
  const b = fingerprintFor(987654);
  assert.deepEqual(a1, a2);
  assert.notDeepEqual(a1, b);
});

test("fingerprintFor keeps hardware combos plausible", () => {
  for (let seed = 1; seed < 400; seed += 7) {
    const fp = fingerprintFor(seed);
    assert.ok([4, 6, 8, 12, 16].includes(fp.cores));
    assert.ok([4, 8].includes(fp.memory));
    assert.ok(fp.screen.width >= 1366 && fp.screen.height >= 768);
    assert.match(fp.gpu.renderer, /^ANGLE \(/);
    assert.ok(fp.gpu.vendor.startsWith("Google Inc. ("));
  }
});

test("normalizeEnv drops broken proxies and keeps a seed", () => {
  const env = normalizeEnv({ proxy: { scheme: "http", host: "", port: 1 }, seed: "x" }, () => 42);
  assert.equal(env.proxy, undefined);
  assert.equal(env.seed, 42);
  const kept = normalizeEnv({ proxy: { scheme: "socks5", host: "1.2.3.4", port: 1080 }, seed: 7, exit: { ip: "1.2.3.4", region: "浙江 杭州", checkedAt: "2026-12-03T00:00:00Z" } }, () => 1);
  assert.equal(kept.proxy?.host, "1.2.3.4");
  assert.equal(kept.seed, 7);
  assert.equal(kept.exit?.region, "浙江 杭州");
});

test("sharedExitIps groups accounts on the same platform behind one ip", () => {
  const envs: Record<string, AccountEnv> = {
    a: { seed: 1, exit: { ip: "9.9.9.9", checkedAt: "" } },
    b: { seed: 2, exit: { ip: "9.9.9.9", checkedAt: "" } },
    c: { seed: 3, exit: { ip: "8.8.8.8", checkedAt: "" } },
    d: { seed: 4, exit: { ip: "9.9.9.9", checkedAt: "" } },
  };
  const platformOf = (id: string) => (id === "d" ? "douyin" : "xiaohongshu");
  assert.deepEqual(sharedExitIps(envs, platformOf), [{ ip: "9.9.9.9", platform: "xiaohongshu", accountIds: ["a", "b"] }]);
});

test("envIssues reminds about a missing proxy only when the platform asks for one", () => {
  const issues = envIssues({ env: { seed: 1 }, requireProxy: true });
  assert.equal(issues[0].level, "warn");
  assert.equal(envIssues({ env: { seed: 1 }, requireProxy: false }).length, 0);
});

test("envIssues only warns on a failed exit check or an ip change", () => {
  const proxy = { scheme: "http" as const, host: "1.1.1.1", port: 80 };
  const failed = envIssues({ env: { seed: 1, proxy, exit: { ip: "", checkedAt: "", error: "连不上代理" } }, requireProxy: true });
  assert.equal(failed[0].level, "warn");
  const moved = envIssues({ env: { seed: 1, proxy, exit: { ip: "2.2.2.2", checkedAt: "", previousIp: "3.3.3.3" } }, requireProxy: true });
  assert.equal(moved[0].level, "warn");
});

test("timezoneForRegion maps mainland regions to Shanghai and others explicitly", () => {
  assert.equal(timezoneForRegion("中国 浙江 杭州"), "Asia/Shanghai");
  assert.equal(timezoneForRegion("中国 香港"), "Asia/Hong_Kong");
  assert.equal(timezoneForRegion("美国 加利福尼亚"), undefined);
});

test("fingerprintFor spreads gpu and cores independently across seeds", () => {
  const combos = new Set<string>();
  for (let seed = 1; seed <= 4000; seed++) {
    const f = fingerprintFor(seed * 7919);
    combos.add(f.gpu.renderer + "|" + f.cores);
  }
  assert.ok(combos.size === 40, "only " + combos.size + " combos");
});

test("preflightIssues warns when a xiaohongshu account shares its exit ip with another one", () => {
  const proxy = { scheme: "socks5" as const, host: "1.1.1.1", port: 1080 };
  const envs: Record<string, AccountEnv> = {
    a: { seed: 1, proxy, exit: { ip: "9.9.9.9", checkedAt: "" } },
    b: { seed: 2, proxy, exit: { ip: "9.9.9.9", checkedAt: "" } },
  };
  const base = { platform: "xiaohongshu" as const, envs, platformOf: () => "xiaohongshu" as const, nameOf: (id: string) => "号" + id };
  const strict = preflightIssues({ ...base, accountId: "a", requireProxy: { xiaohongshu: true } });
  assert.equal(strict.length, 1);
  assert.equal(strict[0].level, "warn");
  assert.match(strict[0].text, /号b/);
  assert.equal(preflightIssues({ ...base, accountId: "a", requireProxy: {} })[0].level, "warn");
});

test("preflightIssues follows the per-platform requirement", () => {
  const base = { accountId: "x", platform: "douyin" as const, envs: {}, platformOf: () => "douyin" as const, nameOf: (id: string) => id };
  assert.deepEqual(preflightIssues({ ...base, requireProxy: { xiaohongshu: true } }), []);
  assert.equal(preflightIssues({ ...base, requireProxy: { douyin: true } })[0].level, "warn");
});

test("preflightIssues does not flag accounts on the local network as sharing an ip", () => {
  const envs: Record<string, AccountEnv> = { a: { seed: 1, exit: { ip: "9.9.9.9", checkedAt: "" } }, b: { seed: 2, exit: { ip: "9.9.9.9", checkedAt: "" } } };
  assert.deepEqual(preflightIssues({ accountId: "a", platform: "douyin", envs, requireProxy: {}, platformOf: () => "douyin", nameOf: (id) => id }), []);
});

test("one account per platform may stay on the local network without a reminder", () => {
  const proxy = { scheme: "socks5" as const, host: "127.0.0.1", port: 10808 };
  const envs: Record<string, AccountEnv> = { a: { seed: 1 }, b: { seed: 2, proxy, exit: { ip: "9.9.9.9", checkedAt: "" } } };
  const base = { platform: "xiaohongshu" as const, envs, requireProxy: { xiaohongshu: true }, platformOf: () => "xiaohongshu" as const, nameOf: (id: string) => "号" + id, accountIds: ["a", "b"] };
  assert.deepEqual(localPeers({ ...base, accountId: "a" }), []);
  assert.deepEqual(preflightIssues({ ...base, accountId: "a" }), []);
});

test("two accounts of one platform on the local network get a reminder naming the other", () => {
  const envs: Record<string, AccountEnv> = { a: { seed: 1 } };
  const platformOf = (id: string) => (id === "z" ? ("douyin" as const) : ("xiaohongshu" as const));
  const base = { platform: "xiaohongshu" as const, envs, requireProxy: { xiaohongshu: true }, platformOf, nameOf: (id: string) => "号" + id, accountIds: ["a", "c", "z"] };
  assert.deepEqual(localPeers({ ...base, accountId: "a" }), ["c"]);
  const issues = preflightIssues({ ...base, accountId: "a" });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].level, "warn");
  assert.match(issues[0].text, /号c/);
});

test("normalizeRequireProxy migrates the old single switch", () => {
  assert.deepEqual(normalizeRequireProxy(undefined, undefined), { xiaohongshu: true });
  assert.deepEqual(normalizeRequireProxy(undefined, false), {});
  assert.deepEqual(normalizeRequireProxy({ douyin: true, weibo: "x" }, true), { douyin: true });
});

test("envStatus reports the most urgent state first", () => {
  const proxy = { scheme: "http" as const, host: "1.1.1.1", port: 80 };
  assert.equal(envStatus({ env: undefined, required: true, shared: false }), "missing");
  assert.equal(envStatus({ env: { seed: 1 }, required: false, shared: false }), "direct");
  assert.equal(envStatus({ env: { seed: 1, proxy }, required: true, shared: false }), "unchecked");
  assert.equal(envStatus({ env: { seed: 1, proxy, exit: { ip: "", checkedAt: "", error: "x" } }, required: true, shared: true }), "error");
  assert.equal(envStatus({ env: { seed: 1, proxy, exit: { ip: "2.2.2.2", checkedAt: "" } }, required: true, shared: true }), "shared");
  assert.equal(envStatus({ env: { seed: 1, proxy, exit: { ip: "2.2.2.2", checkedAt: "", previousIp: "3.3.3.3" } }, required: true, shared: false }), "moved");
});

test("asks for a network only when the platform already has an account", () => {
  const accounts = [{ platform: "xiaohongshu" as const }, { platform: "douyin" as const }];
  assert.equal(shouldAskNetwork("xiaohongshu", accounts), true);
  assert.equal(shouldAskNetwork("kuaishou", accounts), false);
  assert.equal(shouldAskNetwork("kuaishou", []), false);
});
