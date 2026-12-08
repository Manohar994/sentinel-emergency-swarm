import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { loadServerConfig } from "./config/env.js";
import { createDatabaseAdapter } from "./infrastructure/db/index.js";

function loadOptionalEnvFile(): void {
  if (typeof process.loadEnvFile !== "function") {
    return;
  }
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(currentDir, "../../../.env"),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      process.loadEnvFile(envPath);
      return;
    }
  }
}

loadOptionalEnvFile();

const config = loadServerConfig();
const db = createDatabaseAdapter(config.DB_ADAPTER);
const app = createApp({ config, db });

const server = app.listen(config.PORT, () => {
  console.log(
    `[sentinel-server] listening on port ${config.PORT} (env=${config.NODE_ENV}, db=${db.kind})`,
  );
});

function shutdown(signal: string): void {
  console.log(`[sentinel-server] received ${signal}, shutting down`);
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
