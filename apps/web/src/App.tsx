import { useEffect, useState } from "react";
import { HealthStatusSchema, type HealthStatus } from "@sentinel/shared";

type HealthState =
  | { kind: "loading" }
  | { kind: "ready"; data: HealthStatus }
  | { kind: "error"; message: string };

export function App() {
  const [health, setHealth] = useState<HealthState>({ kind: "loading" });

  useEffect(() => {
    let active = true;

    async function fetchHealth() {
      try {
        const res = await fetch("/api/health");
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json: unknown = await res.json();
        const parsed = HealthStatusSchema.parse(json);
        if (active) {
          setHealth({ kind: "ready", data: parsed });
        }
      } catch (err) {
        if (active) {
          setHealth({
            kind: "error",
            message: err instanceof Error ? err.message : "Unknown error",
          });
        }
      }
    }

    void fetchHealth();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <section className="max-w-lg w-full rounded-xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg space-y-4">
        <header className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
            SENTINEL
          </p>
          <h1 className="text-xl font-semibold text-slate-50">
            Autonomous Emergency Response &amp; Supply Chain Swarm
          </h1>
          <p className="text-sm text-slate-400">
            Project skeleton initialized. Dashboard modules and simulated agents are not yet
            implemented.
          </p>
        </header>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-sm">
          <div className="font-medium text-slate-300 mb-1">Backend Health Check</div>
          {health.kind === "loading" && (
            <p className="text-slate-400">Checking /api/health...</p>
          )}
          {health.kind === "ready" && (
            <dl className="grid grid-cols-2 gap-y-1 text-xs text-slate-300">
              <dt className="text-slate-500">Status</dt>
              <dd className="text-emerald-400 font-medium">{health.data.status}</dd>
              <dt className="text-slate-500">Service</dt>
              <dd>{health.data.service}</dd>
              <dt className="text-slate-500">Database Adapter</dt>
              <dd>{health.data.databaseAdapter}</dd>
              <dt className="text-slate-500">Environment</dt>
              <dd>{health.data.environment}</dd>
            </dl>
          )}
          {health.kind === "error" && (
            <p className="text-amber-400">Unavailable ({health.message})</p>
          )}
        </div>
      </section>
    </main>
  );
}
