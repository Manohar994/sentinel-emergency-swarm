import { z } from "zod";

const BooleanFlag = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((value) => value === "true" || value === "1");

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    DB_ADAPTER: z.enum(["memory", "firestore", "redis"]).default("memory"),
    /** Upstash Redis REST endpoint + token (Vercel's Upstash integration sets KV_REST_API_*). */
    REDIS_REST_URL: z.url().optional(),
    REDIS_REST_TOKEN: z.string().min(1).optional(),
    REDIS_KEY_PREFIX: z
      .string()
      .regex(/^[a-z0-9_:]{0,32}$/, "Use lowercase letters, digits, '_' and ':'")
      .default("sentinel:"),
    GCP_PROJECT_ID: z.string().trim().min(1).optional(),
    FIRESTORE_DATABASE_ID: z.string().trim().min(1).optional(),
    FIRESTORE_COLLECTION_PREFIX: z
      .string()
      .regex(/^[a-z0-9_]{0,32}$/, "Use lowercase letters, digits and underscores")
      .default("sentinel_"),
    /** Bearer token required for state-changing endpoints. Never sent to the browser bundle. */
    ADMIN_API_TOKEN: z.string().min(24, "ADMIN_API_TOKEN must be at least 24 characters").optional(),
    /**
     * Public demo mode: allows anyone to trigger SIMULATED events without a token (still rate
     * limited and audit logged). Intended for a public competition demo of simulated data only.
     */
    PUBLIC_DEMO_MODE: BooleanFlag,
    /** Comma-separated list of allowed cross-origin callers. Same-origin needs no entry. */
    CORS_ORIGINS: z.string().default(""),
    /** Number of reverse-proxy hops to trust for client IPs (Cloud Run: 1). */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(300),
    MUTATION_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1_000).default(30),
    LOG_LEVEL: z.enum(["silent", "info"]).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.DB_ADAPTER === "redis" && (!env.REDIS_REST_URL || !env.REDIS_REST_TOKEN)) {
      ctx.addIssue({
        code: "custom",
        path: ["REDIS_REST_URL"],
        message: "DB_ADAPTER=redis requires REDIS_REST_URL and REDIS_REST_TOKEN",
      });
    }
    if (env.NODE_ENV === "production" && !env.ADMIN_API_TOKEN && !env.PUBLIC_DEMO_MODE) {
      ctx.addIssue({
        code: "custom",
        path: ["ADMIN_API_TOKEN"],
        message: "Production requires ADMIN_API_TOKEN, or PUBLIC_DEMO_MODE=true for a public simulated demo",
      });
    }
  });

export type ServerConfig = z.output<typeof EnvSchema>;
export type ServerConfigInput = z.input<typeof EnvSchema>;

/**
 * Accept the variable names Vercel's Upstash / KV integration injects, so connecting the store
 * in the Vercel dashboard is enough — no manual copying of secrets.
 */
function withProviderAliases(env: Record<string, string | undefined>): Record<string, string | undefined> {
  return {
    ...env,
    REDIS_REST_URL: env.REDIS_REST_URL ?? env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL,
    REDIS_REST_TOKEN: env.REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN,
  };
}

export function loadServerConfig(env: NodeJS.ProcessEnv | ServerConfigInput = process.env): ServerConfig {
  const parsed = EnvSchema.safeParse(withProviderAliases(env as Record<string, string | undefined>));
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid server configuration — ${problems}`);
  }
  return parsed.data;
}

export function corsOrigins(config: ServerConfig): string[] {
  const configured = config.CORS_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (configured.length) return configured;
  return config.NODE_ENV === "development" ? ["http://localhost:5173"] : [];
}
