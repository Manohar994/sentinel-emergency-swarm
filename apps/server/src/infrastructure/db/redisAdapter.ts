import {
  type CommitPrecondition,
  ConcurrentUpdateError,
  type DatabaseAdapter,
  type WriteOperation,
} from "./adapter.js";

/**
 * Redis persistence over the Upstash REST API (what Vercel's Upstash/KV integration provides).
 * Uses plain `fetch` — no SDK. Each collection is one Redis hash: field = document id,
 * value = JSON. Commits run as a single Lua script, so they are atomic and can carry an
 * optimistic-concurrency precondition, which keeps several serverless instances consistent.
 */

export interface RedisRestOptions {
  url: string;
  token: string;
  prefix: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/** KEYS[1] = precondition hash (or ""), then one key per op. ARGV: check flag, field, expected, then (op, field, value) triples. */
const COMMIT_SCRIPT = `
if ARGV[1] == "1" then
  local current = redis.call("HGET", KEYS[1], ARGV[2])
  if ARGV[3] == "" then
    if current then return "CONFLICT" end
  elseif current ~= ARGV[3] then
    return "CONFLICT"
  end
end
local n = 0
for i = 2, #KEYS do
  local base = 4 + (i - 2) * 3
  if ARGV[base] == "set" then
    redis.call("HSET", KEYS[i], ARGV[base + 1], ARGV[base + 2])
  else
    redis.call("HDEL", KEYS[i], ARGV[base + 1])
  end
  n = n + 1
end
return "OK"
`;

export class RedisRestDatabaseAdapter implements DatabaseAdapter {
  public readonly kind = "redis" as const;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: RedisRestOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private key(collection: string): string {
    return `${this.options.prefix}${collection}`;
  }

  private async command<T>(args: Array<string | number>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 8000);
    try {
      const res = await this.fetchImpl(this.options.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.options.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(args),
        signal: controller.signal,
      });
      const body = (await res.json()) as { result?: T; error?: string };
      if (!res.ok || body.error !== undefined) {
        // Do not include the response text: it could echo request data.
        throw new Error(`Redis command ${String(args[0])} failed (HTTP ${res.status})`);
      }
      return body.result as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async ping(): Promise<boolean> {
    try {
      return (await this.command<string>(["PING"])) === "PONG";
    } catch {
      return false;
    }
  }

  async get<T>(collection: string, id: string): Promise<T | null> {
    const raw = await this.command<string | null>(["HGET", this.key(collection), id]);
    return raw === null ? null : (JSON.parse(raw) as T);
  }

  async set<T>(collection: string, id: string, value: T): Promise<void> {
    await this.command(["HSET", this.key(collection), id, JSON.stringify(value)]);
  }

  async list<T>(collection: string): Promise<T[]> {
    const values = await this.command<string[]>(["HVALS", this.key(collection)]);
    return values.map((raw) => JSON.parse(raw) as T);
  }

  async delete(collection: string, id: string): Promise<boolean> {
    return (await this.command<number>(["HDEL", this.key(collection), id])) > 0;
  }

  async commit(operations: WriteOperation[], precondition?: CommitPrecondition): Promise<void> {
    const keys: string[] = [precondition ? this.key(precondition.collection) : this.key("meta")];
    const args: string[] = precondition
      ? [
          "1",
          precondition.id,
          precondition.expected === null || precondition.expected === undefined
            ? ""
            : JSON.stringify(precondition.expected),
        ]
      : ["0", "", ""];
    for (const op of operations) {
      keys.push(this.key(op.collection));
      args.push(op.type, op.id, op.type === "set" ? JSON.stringify(op.value) : "");
    }
    const result = await this.command<string>(["EVAL", COMMIT_SCRIPT, keys.length, ...keys, ...args]);
    if (result === "CONFLICT") throw new ConcurrentUpdateError();
  }
}
