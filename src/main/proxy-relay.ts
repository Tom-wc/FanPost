import net from "node:net";
import type { ProxyConfig } from "../shared/account-env";

const CONNECT_TIMEOUT_MS = 15000;
const SOCKS_VERSION = 5;
const AUTH_NONE = 0;
const AUTH_PASSWORD = 2;
const CMD_CONNECT = 1;
const ATYP_IPV4 = 1;
const ATYP_DOMAIN = 3;
const ATYP_IPV6 = 4;
const REPLY_OK = 0;
const REPLY_FAIL = 1;

interface Target {
  host: string;
  port: number;
}

class Reader {
  private buf = Buffer.alloc(0);
  private waiting?: { size: number; resolve: (b: Buffer) => void; reject: (e: Error) => void };
  private failed?: Error;
  private readonly onData = (chunk: Buffer) => {
    this.buf = Buffer.concat([this.buf, chunk]);
    this.flush();
  };
  private readonly onEnd = () => this.fail(new Error("连接被关闭"));

  private readonly socket: net.Socket;

  constructor(socket: net.Socket) {
    this.socket = socket;
    socket.on("data", this.onData);
    socket.on("end", this.onEnd);
    socket.on("error", this.onEnd);
  }

  read(size: number): Promise<Buffer> {
    if (this.failed) return Promise.reject(this.failed);
    return new Promise((resolve, reject) => {
      this.waiting = { size, resolve, reject };
      this.flush();
    });
  }

  release(): Buffer {
    this.socket.off("data", this.onData);
    this.socket.off("end", this.onEnd);
    this.socket.off("error", this.onEnd);
    this.socket.pause();
    const rest = this.buf;
    this.buf = Buffer.alloc(0);
    return rest;
  }

  private flush() {
    const w = this.waiting;
    if (!w || this.buf.length < w.size) return;
    this.waiting = undefined;
    const out = this.buf.subarray(0, w.size);
    this.buf = this.buf.subarray(w.size);
    w.resolve(out);
  }

  private fail(error: Error) {
    this.failed = error;
    const w = this.waiting;
    this.waiting = undefined;
    w?.reject(error);
  }
}

function connect(host: string, port: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host, port });
    const timer = setTimeout(() => {
      s.destroy();
      reject(new Error("连接代理超时"));
    }, CONNECT_TIMEOUT_MS);
    s.once("connect", () => {
      clearTimeout(timer);
      resolve(s);
    });
    s.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

function addressBytes(host: string) {
  if (net.isIPv4(host)) return Buffer.from([ATYP_IPV4, ...host.split(".").map(Number)]);
  const name = Buffer.from(host, "utf8");
  return Buffer.concat([Buffer.from([ATYP_DOMAIN, name.length]), name]);
}

async function socksUpstream(p: ProxyConfig, t: Target) {
  const s = await connect(p.host, p.port);
  const r = new Reader(s);
  const readExact = (_: net.Socket, n: number) => r.read(n);
  const auth = p.username ? AUTH_PASSWORD : AUTH_NONE;
  s.write(Buffer.from([SOCKS_VERSION, 1, auth]));
  const [, method] = await readExact(s, 2);
  if (method !== auth) throw new Error("代理不接受这种登录方式");
  if (auth === AUTH_PASSWORD) {
    const u = Buffer.from(p.username || ""),
      pw = Buffer.from(p.password || "");
    s.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([pw.length]), pw]));
    const [, status] = await readExact(s, 2);
    if (status !== 0) throw new Error("代理账号或密码不对");
  }
  const port = Buffer.alloc(2);
  port.writeUInt16BE(t.port);
  s.write(Buffer.concat([Buffer.from([SOCKS_VERSION, CMD_CONNECT, 0]), addressBytes(t.host), port]));
  const head = await readExact(s, 4);
  if (head[1] !== REPLY_OK) throw new Error("代理拒绝连接目标（代码 " + head[1] + "）");
  const atyp = head[3];
  const len = atyp === ATYP_IPV4 ? 4 : atyp === ATYP_IPV6 ? 16 : (await readExact(s, 1))[0];
  await readExact(s, len + 2);
  return { socket: s, rest: r.release() };
}

async function httpUpstream(p: ProxyConfig, t: Target) {
  const s = await connect(p.host, p.port);
  const r = new Reader(s);
  const readExact = (_: net.Socket, n: number) => r.read(n);
  const auth = p.username ? "Proxy-Authorization: Basic " + Buffer.from(p.username + ":" + (p.password || "")).toString("base64") + "\r\n" : "";
  s.write(`CONNECT ${t.host}:${t.port} HTTP/1.1\r\nHost: ${t.host}:${t.port}\r\n${auth}\r\n`);
  let head = "";
  while (!head.includes("\r\n\r\n")) head += (await readExact(s, 1)).toString("latin1");
  const code = Number(head.split(" ")[1]);
  if (code === 407) throw new Error("代理账号或密码不对");
  if (code !== 200) throw new Error("代理拒绝连接目标（HTTP " + code + "）");
  return { socket: s, rest: r.release() };
}

export const openUpstream = (p: ProxyConfig, t: Target) => (p.scheme === "socks5" ? socksUpstream(p, t) : httpUpstream(p, t));

async function readTarget(client: net.Socket, r: Reader): Promise<Target> {
  const readExact = (_: net.Socket, n: number) => r.read(n);
  const [ver, n] = await readExact(client, 2);
  if (ver !== SOCKS_VERSION) throw new Error("bad socks version");
  await readExact(client, n);
  client.write(Buffer.from([SOCKS_VERSION, AUTH_NONE]));
  const head = await readExact(client, 4);
  if (head[1] !== CMD_CONNECT) throw new Error("only CONNECT");
  let host: string;
  if (head[3] === ATYP_IPV4) host = [...(await readExact(client, 4))].join(".");
  else if (head[3] === ATYP_DOMAIN) host = (await readExact(client, (await readExact(client, 1))[0])).toString("utf8");
  else {
    const b = await readExact(client, 16);
    host = Array.from({ length: 8 }, (_, i) => b.readUInt16BE(i * 2).toString(16)).join(":");
  }
  const port = (await readExact(client, 2)).readUInt16BE();
  return { host, port };
}

function reply(client: net.Socket, code: number) {
  if (!client.destroyed) client.write(Buffer.from([SOCKS_VERSION, code, 0, ATYP_IPV4, 0, 0, 0, 0, 0, 0]));
}

export interface Relay {
  port: number;
  close: () => Promise<void>;
}

export function startRelay(upstream: ProxyConfig, onError: (message: string) => void): Promise<Relay> {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((client) => {
    sockets.add(client);
    client.on("close", () => sockets.delete(client));
    client.on("error", () => client.destroy());
    void (async () => {
      let remote: net.Socket | undefined;
      const reader = new Reader(client);
      let target: Target;
      try {
        target = await readTarget(client, reader);
      } catch {
        client.destroy();
        return;
      }
      try {
        const up = await openUpstream(upstream, target);
        remote = up.socket;
        sockets.add(remote);
        remote.on("close", () => sockets.delete(up.socket));
        remote.on("error", () => client.destroy());
        reply(client, REPLY_OK);
        const early = reader.release();
        if (up.rest.length) client.write(up.rest);
        if (early.length) remote.write(early);
        client.pipe(remote);
        remote.pipe(client);
        client.resume();
        remote.resume();
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
        reply(client, REPLY_FAIL);
        client.destroy();
        remote?.destroy();
      }
    })();
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        port,
        close: () =>
          new Promise<void>((done) => {
            for (const s of sockets) s.destroy();
            server.close(() => done());
          }),
      });
    });
  });
}
