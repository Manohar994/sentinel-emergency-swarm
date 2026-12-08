import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { loadServerConfig } from "./config/env.js";
import { createLogger } from "./observability/logger.js";

function loadOptionalEnvFile(): void {
  if (typeof process.loadEnvFile !== "function") {
    return;
  }
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.resolve(process.cwd(), ".env"), path.resolve(currentDir, "../../../.env")];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      process.loadEnvFile(envPath);
      return;
    }
  }
}

async function main(): Promise<void> {
  loadOptionalEnvFile();
  const config = loadServerConfig();
  const logger = createLogger(config.LOG_LEVEL !== "silent");
  const { app, db } = await buildApp({ config, logger });

  const server = app.listen(config.PORT, () => {
    logger.info(`sentinel-server listening on port ${config.PORT}`, { env: config.NODE_ENV, db: db.kind });
  });

  const shutdown = (signal: string) => {
    logger.info(`received ${signal}, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  // Configuration and startup errors: print the message only (no secrets are in it).
  process.stderr.write(`[sentinel-server] failed to start: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
