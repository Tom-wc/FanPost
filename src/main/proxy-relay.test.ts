import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";
import { startRelay } from "./proxy-relay.ts";

function echoServer(): Promise<{ port: number; close: () => void }> {
  return new Promise((resolve) => {
    const s = net.createServer((c) => c.on("data", (d) => c.write("echo:" + d.toString())));
    s.listen(0, "127.0.0.1", () => resolve({ port: (s.address() as net.AddressInfo).port, close: () => s.close() }));
  });
}

function fakeSocks(user: string, pass: string, listenPort = 0): Promise<{ port: number; close: () => void; seen: string[] }> {
  const seen: string[] = [];
  return new Promise((resolve) => {
    const s = net.createServer((c) => {
      let stage = 0;
      let buf = Buffer.alloc(0);
      c.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        if (stage === 0 && buf.length >= 3) {
          c.write(Buffer.from([5, 2]));
          buf = buf.subarray(2 + buf[1]);
          stage = 1;
        }
        if (stage === 1 && buf.length >= 2) {
          const ul = buf[1];
          if (buf.length < 3 + ul) return;
          const pl = buf[2 + ul];
          if (buf.length < 3 + ul + pl) return;
          const u = buf.subarray(2, 2 + ul).toString();
          const p = buf.subarray(3 + ul, 3 + ul + pl).toString();
          buf = buf.subarray(3 + ul + pl);
          const ok = u === user && p === pass;
          c.write(Buffer.from([1, ok ? 0 : 1]));
          if (!ok) return c.end();
          stage = 2;
        }
        if (stage === 2 && buf.length >= 10 && buf[3] === 1) {
          const host = [...buf.subarray(4, 8)].join(".");
          const port = buf.readUInt16BE(8);
          seen.push(host + ":" + port);
          buf = buf.subarray(10);
          stage = 3;
          const r = net.connect(port, host, () => {
            c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
            if (buf.length) r.write(buf);
            c.removeAllListeners("data");
            c.pipe(r).pipe(c);
          });
        }
      });
    });
    s.listen(listenPort, "127.0.0.1", () => resolve({ port: (s.address() as net.AddressInfo).port, close: () => s.close(), seen }));
  });
}

function viaRelay(relayPort: number, targetPort: number, payload: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const c = net.connect(relayPort, "127.0.0.1");
    let stage = 0;
    let out = "";
    c.on("connect", () => c.write(Buffer.from([5, 1, 0])));
    c.on("data", (d) => {
      if (stage === 0) {
        const port = Buffer.alloc(2);
        port.writeUInt16BE(targetPort);
        c.write(Buffer.concat([Buffer.from([5, 1, 0, 1, 127, 0, 0, 1]), port]));
        stage = 1;
        return;
      }
      if (stage === 1) {
        if (d[1] !== 0) return reject(new Error("relay reply " + d[1]));
        stage = 2;
        c.write(payload);
        return;
      }
      out += d.toString();
      c.end();
    });
    c.on("end", () => resolve(out));
    c.on("close", () => resolve(out));
    c.on("error", reject);
  });
}

test("relay forwards through an authenticated socks5 upstream", async () => {
  const echo = await echoServer();
  const upstream = await fakeSocks("alice", "s3cret");
  const errors: string[] = [];
  const relay = await startRelay({ scheme: "socks5", host: "127.0.0.1", port: upstream.port, username: "alice", password: "s3cret" }, (m) => errors.push(m));
  try {
    assert.equal(await viaRelay(relay.port, echo.port, "hi"), "echo:hi");
    assert.deepEqual(upstream.seen, ["127.0.0.1:" + echo.port]);
    assert.deepEqual(errors, []);
  } finally {
    await relay.close();
    upstream.close();
    echo.close();
  }
});

test("relay refuses and reports a wrong upstream password instead of going direct", async () => {
  const echo = await echoServer();
  const upstream = await fakeSocks("alice", "s3cret");
  const errors: string[] = [];
  const relay = await startRelay({ scheme: "socks5", host: "127.0.0.1", port: upstream.port, username: "alice", password: "wrong" }, (m) => errors.push(m));
  try {
    await assert.rejects(viaRelay(relay.port, echo.port, "hi"), /relay reply/);
    assert.match(errors[0], /账号或密码不对/);
  } finally {
    await relay.close();
    upstream.close();
    echo.close();
  }
});

test("relay reports an unreachable upstream", async () => {
  const errors: string[] = [];
  const relay = await startRelay({ scheme: "socks5", host: "127.0.0.1", port: 1 }, (m) => errors.push(m));
  try {
    await assert.rejects(viaRelay(relay.port, 80, "hi"), /relay reply/);
    assert.equal(errors.length, 1);
  } finally {
    await relay.close();
  }
});

function fakeHttpProxy(user: string, pass: string): Promise<{ port: number; close: () => void; open: () => number }> {
  const want = "Basic " + Buffer.from(user + ":" + pass).toString("base64");
  const live = new Set<net.Socket>();
  return new Promise((resolve) => {
    const s = net.createServer((c) => {
      let head = "";
      const onData = (d: Buffer) => {
        head += d.toString("latin1");
        if (!head.includes("\r\n\r\n")) return;
        c.off("data", onData);
        const [, target] = head.split(" ");
        if (!head.includes("Proxy-Authorization: " + want)) return void c.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n");
        const [host, port] = target.split(":");
        const r = net.connect(Number(port), host, () => {
          c.write("HTTP/1.1 200 Connection established\r\n\r\n");
          live.add(r);
          r.on("close", () => live.delete(r));
          c.pipe(r).pipe(c);
        });
      };
      c.on("data", onData);
    });
    s.listen(0, "127.0.0.1", () => resolve({ port: (s.address() as net.AddressInfo).port, close: () => s.close(), open: () => live.size }));
  });
}

test("relay forwards through an authenticated http CONNECT upstream and maps 407 to a password error", async () => {
  const echo = await echoServer();
  const upstream = await fakeHttpProxy("bob", "pw");
  const errors: string[] = [];
  const good = await startRelay({ scheme: "http", host: "127.0.0.1", port: upstream.port, username: "bob", password: "pw" }, (m) => errors.push(m));
  const bad = await startRelay({ scheme: "http", host: "127.0.0.1", port: upstream.port, username: "bob", password: "nope" }, (m) => errors.push(m));
  try {
    assert.equal(await viaRelay(good.port, echo.port, "yo"), "echo:yo");
    await assert.rejects(viaRelay(bad.port, echo.port, "yo"), /relay reply/);
    assert.deepEqual(errors, ["代理账号或密码不对"]);
  } finally {
    await good.close();
    await bad.close();
    upstream.close();
    echo.close();
  }
});

test("relay handles many parallel connections without mixing data", async () => {
  const echo = await echoServer();
  const upstream = await fakeSocks("alice", "s3cret");
  const relay = await startRelay({ scheme: "socks5", host: "127.0.0.1", port: upstream.port, username: "alice", password: "s3cret" }, () => undefined);
  try {
    const ids = Array.from({ length: 30 }, (_, i) => "msg" + i);
    const got = await Promise.all(ids.map((id) => viaRelay(relay.port, echo.port, id)));
    assert.deepEqual(got, ids.map((id) => "echo:" + id));
  } finally {
    await relay.close();
    upstream.close();
    echo.close();
  }
});

test("relay closes the browser side when the upstream drops mid-transfer", async () => {
  const sink = await new Promise<{ port: number; close: () => void; kill: () => void }>((resolve) => {
    const conns = new Set<net.Socket>();
    const s = net.createServer((c) => {
      conns.add(c);
      c.on("error", () => undefined);
      c.write("partial");
    });
    s.listen(0, "127.0.0.1", () => resolve({ port: (s.address() as net.AddressInfo).port, close: () => s.close(), kill: () => conns.forEach((c) => c.destroy()) }));
  });
  const upstream = await fakeSocks("alice", "s3cret");
  const relay = await startRelay({ scheme: "socks5", host: "127.0.0.1", port: upstream.port, username: "alice", password: "s3cret" }, () => undefined);
  try {
    const closed = await new Promise<string>((resolve, reject) => {
      const c = net.connect(relay.port, "127.0.0.1");
      let stage = 0;
      let out = "";
      const timer = setTimeout(() => reject(new Error("client was left hanging")), 3000);
      c.on("connect", () => c.write(Buffer.from([5, 1, 0])));
      c.on("data", (d) => {
        if (stage === 0) {
          const port = Buffer.alloc(2);
          port.writeUInt16BE(sink.port);
          c.write(Buffer.concat([Buffer.from([5, 1, 0, 1, 127, 0, 0, 1]), port]));
          stage = 1;
          return;
        }
        if (stage === 1) {
          stage = 2;
          out += d.subarray(10).toString();
        } else out += d.toString();
        if (out === "partial") sink.kill();
      });
      c.on("error", () => undefined);
      c.on("close", () => {
        clearTimeout(timer);
        resolve(out);
      });
    });
    assert.equal(closed, "partial");
  } finally {
    await relay.close();
    upstream.close();
    sink.close();
  }
});

test("relay works again once a dead upstream comes back on the same port", async () => {
  const echo = await echoServer();
  const probe = await fakeSocks("alice", "s3cret");
  const port = probe.port;
  probe.close();
  const errors: string[] = [];
  const relay = await startRelay({ scheme: "socks5", host: "127.0.0.1", port, username: "alice", password: "s3cret" }, (m) => errors.push(m));
  try {
    await assert.rejects(viaRelay(relay.port, echo.port, "a"), /relay reply/);
    const revived = await fakeSocks("alice", "s3cret", port);
    try {
      assert.equal(await viaRelay(relay.port, echo.port, "b"), "echo:b");
      assert.equal(errors.length, 1);
    } finally {
      revived.close();
    }
  } finally {
    await relay.close();
    echo.close();
  }
});

test("relay does not report a proxy fault when the browser closes before the handshake finishes", async () => {
  const upstream = await fakeSocks("alice", "s3cret");
  const errors: string[] = [];
  const relay = await startRelay({ scheme: "socks5", host: "127.0.0.1", port: upstream.port, username: "alice", password: "s3cret" }, (m) => errors.push(m));
  try {
    const c = net.connect(relay.port, "127.0.0.1");
    await new Promise<void>((resolve) => {
      c.on("connect", () => c.write(Buffer.from([5, 1, 0])));
      c.on("data", () => resolve());
    });
    c.destroy();
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(errors, []);
    assert.deepEqual(upstream.seen, []);
  } finally {
    await relay.close();
    upstream.close();
  }
});

test("relay tears down the upstream when the browser side goes away", async () => {
  const echo = await echoServer();
  const upstream = await fakeHttpProxy("bob", "pw");
  const relay = await startRelay({ scheme: "http", host: "127.0.0.1", port: upstream.port, username: "bob", password: "pw" }, () => undefined);
  try {
    const c = net.connect(relay.port, "127.0.0.1");
    await new Promise<void>((resolve) => {
      let stage = 0;
      c.on("connect", () => c.write(Buffer.from([5, 1, 0])));
      c.on("data", () => {
        if (stage++ === 0) {
          const port = Buffer.alloc(2);
          port.writeUInt16BE(echo.port);
          c.write(Buffer.concat([Buffer.from([5, 1, 0, 1, 127, 0, 0, 1]), port]));
        } else resolve();
      });
    });
    assert.equal(upstream.open(), 1);
    c.destroy();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(upstream.open(), 0);
  } finally {
    await relay.close();
    upstream.close();
    echo.close();
  }
});
