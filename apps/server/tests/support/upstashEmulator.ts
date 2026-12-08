import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import net from "node:net";

/**
 * Test-only stand-in for the Upstash REST API: a `fetch` implementation that forwards the
 * JSON command array to a local `redis-server` over RESP and answers `{ result }` / `{ error }`
 * like Upstash does. Lets the Redis adapter (including its Lua commit) run against real Redis.
 */

export const hasRedis = spawnSync("redis-server", ["--version"]).status === 0;

type Resp = string | number | null | Resp[] | { error: string };

class RespClient {
  private buffer = Buffer.alloc(0);
  private waiting: Array<(value: Resp) => void> = [];

  constructor(private readonly socket: net.Socket) {
    socket.on("data", (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      for (;;) {
        const parsed = parse(this.buffer, 0);
        if (!parsed) break;
        this.buffer = this.buffer.subarray(parsed.end);
        this.waiting.shift()?.(parsed.value);
      }
    });
  }

  send(args: Array<string | number>): Promise<Resp> {
    const parts = [`*${args.length}\r\n`];
    for (const arg of args) {
      const s = String(arg);
      parts.push(`$${Buffer.byteLength(s)}\r\n${s}\r\n`);
    }
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      this.socket.write(parts.join(""));
    });
  }

  close(): void {
    this.socket.destroy();
  }
}

function parse(buf: Buffer, start: number): { value: Resp; end: number } | null {
  const lineEnd = buf.indexOf("\r\n", start);
  if (lineEnd < 0) return null;
  const type = String.fromCharCode(buf[start]!);
  const line = buf.toString("utf8", start + 1, lineEnd);
  const next = lineEnd + 2;
  switch (type) {
    case "+":
      return { value: line, end: next };
    case "-":
      return { value: { error: line }, end: next };
    case ":":
      return { value: Number(line), end: next };
    case "$": {
      const len = Number(line);
      if (len < 0) return { value: null, end: next };
      if (buf.length < next + len + 2) return null;
      return { value: buf.toString("utf8", next, next + len), end: next + len + 2 };
    }
    case "*": {
      const count = Number(line);
      if (count < 0) return { value: null, end: next };
      const items: Resp[] = [];
      let pos = next;
      for (let i = 0; i < count; i++) {
        const item = parse(buf, pos);
        if (!item) return null;
        items.push(item.value);
        pos = item.end;
      }
      return { value: items, end: pos };
    }
    default:
      throw new Error(`Unexpected RESP type ${type}`);
  }
}

export interface UpstashEmulator {
  fetch: typeof fetch;
  /** Number of REST calls served, per command name. */
  calls: Map<string, number>;
  flush(): Promise<void>;
  stop(): Promise<void>;
}

const TOKEN = "test-token";
export const EMULATOR_URL = "http://upstash.test";
export const EMULATOR_TOKEN = TOKEN;

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function connect(port: number): Promise<net.Socket> {
  for (let i = 0; i < 50; i++) {
    try {
      return await new Promise<net.Socket>((resolve, reject) => {
        const socket = net.connect(port, "127.0.0.1", () => resolve(socket));
        socket.once("error", reject);
      });
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw new Error("redis-server did not start");
}

export async function startUpstashEmulator(): Promise<UpstashEmulator> {
  const port = await freePort();
  const proc: ChildProcess = spawn("redis-server", ["--port", String(port), "--save", "", "--appendonly", "no"], {
    stdio: "ignore",
  });
  const client = new RespClient(await connect(port));
  const calls = new Map<string, number>();

  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const auth = new Headers(init?.headers).get("authorization");
    if (auth !== `Bearer ${TOKEN}`) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }
    const args = JSON.parse(String(init?.body)) as Array<string | number>;
    const name = String(args[0]).toUpperCase();
    calls.set(name, (calls.get(name) ?? 0) + 1);
    const reply = await client.send(args);
    if (reply !== null && typeof reply === "object" && !Array.isArray(reply)) {
      return new Response(JSON.stringify({ error: reply.error }), { status: 400 });
    }
    return new Response(JSON.stringify({ result: reply }), { status: 200 });
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    calls,
    async flush() {
      await client.send(["FLUSHALL"]);
      calls.clear();
    },
    async stop() {
      client.close();
      proc.kill();
    },
  };
}
