/**
 * Regenerates the frontend test fixtures from the REAL agent engine, so web tests render
 * exactly what the backend produces. Run: npm run fixtures --workspace=@sentinel/server
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { InMemoryDatabaseAdapter } from "../src/infrastructure/db/index.js";
import { SwarmRepository } from "../src/infrastructure/persistence/swarmRepository.js";
import { SwarmService } from "../src/services/swarmService.js";

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/src/test/fixtures");
let tick = 0;
const now = () => new Date(Date.UTC(2026, 11, 8, 9, 0, tick++)).toISOString();

const service = new SwarmService(new SwarmRepository(new InMemoryDatabaseAdapter()), {
  authMode: "open-development",
  environment: "test",
  now,
});
await service.initialize();
const initial = { snapshot: service.snapshot(), history: service.listRuns(50) };
const critical = await service.simulate({ type: "new_critical_emergency" }, "fixture");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "initial.json"), `${JSON.stringify(initial)}\n`);
fs.writeFileSync(
  path.join(outDir, "afterCritical.json"),
  `${JSON.stringify({ run: critical.run, snapshot: critical.snapshot })}\n`,
);
console.log(`fixtures written to ${outDir}`);
