import type { AgentId, DashboardSnapshot, SwarmRun } from "@sentinel/shared";
import { useState } from "react";
import { formatTime } from "../lib/format";
import { t } from "../lib/i18n";
import { Badge, Card, EmptyState } from "./ui";

const STATE_STYLE = {
  idle: { label: "Idle — last run OK", className: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40", icon: "✓" },
  error: { label: "Error on last run", className: "bg-red-500/15 text-red-300 ring-red-500/40", icon: "▲" },
  never_run: { label: "Not run yet", className: "bg-slate-500/15 text-slate-300 ring-slate-500/30", icon: "○" },
} as const;

const STEP_STYLE = {
  completed: "text-emerald-300",
  skipped: "text-slate-400",
  failed: "text-red-300",
} as const;

export function AgentActivity({ snapshot, history }: { snapshot: DashboardSnapshot; history: SwarmRun[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const run = history.find((r) => r.id === selected) ?? history[0] ?? null;

  const lastStep = (id: AgentId) => run?.steps.filter((s) => s.agentId === id).at(-1);

  return (
    <div className="space-y-6">
      <p className="text-xs text-slate-400">
        Agents execute synchronously inside each coordinator run on the server; the status below is read from the
        recorded executions, not animated.
      </p>
      <h2 className="text-base font-semibold text-slate-50">{t("Agent status")}</h2>
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {snapshot.state.agents.map((agent) => {
          const st =
            agent.state === "idle" && agent.lastStatus === "skipped"
              ? { ...STATE_STYLE.idle, label: "Idle — skipped (not needed)" }
              : STATE_STYLE[agent.state];
          const step = lastStep(agent.id);
          return (
            <li
              key={agent.id}
              className={`rounded-xl border bg-slate-900/70 p-4 ${agent.id === "coordinator" ? "border-sky-700/60" : "border-slate-800"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-50">{agent.name}</h3>
                <Badge className={st.className}>
                  <span aria-hidden>{st.icon}</span>
                  {st.label}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-slate-400">{agent.role}</p>
              <dl className="mt-3 grid grid-cols-2 gap-1 text-xs">
                <dt className="text-slate-500">{t("Executions")}</dt>
                <dd className="tabular-nums text-slate-200">{agent.runs}</dd>
                <dt className="text-slate-500">{t("Last run")}</dt>
                <dd className="text-slate-200">
                  {agent.lastRunId ?? "—"} · {formatTime(agent.lastRunAt)}
                </dd>
              </dl>
              <p className="mt-2 text-xs text-slate-300">
                <span className="text-slate-500">{t("Last decision:")}</span> {agent.lastSummary ?? "—"}
              </p>
              {agent.lastError && (
                <p className="mt-2 text-xs text-red-300" role="status">
                  Error: {agent.lastError}
                </p>
              )}
              {step?.reasons[0] && <p className="mt-2 line-clamp-3 text-xs text-slate-400">Why: {step.reasons[0]}</p>}
            </li>
          );
        })}
      </ul>

      <Card
        id="execution-trace"
        title={t("Coordinator execution trace")}
        subtitle={t("Which agent ran, what it received, what it decided and why")}
        actions={
          history.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-slate-400">
              Run
              <select
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                value={run?.id ?? ""}
                onChange={(e) => setSelected(e.target.value)}
              >
                {history.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} — {r.eventDescription.slice(0, 60)}
                  </option>
                ))}
              </select>
            </label>
          )
        }
      >
        {!run ? (
          <EmptyState title={t("No runs recorded yet")} />
        ) : (
          <ol className="space-y-3">
            {run.steps.map((step) => (
              <li key={step.seq} className="rounded-lg bg-slate-950/50 p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono text-xs text-slate-500">{String(step.seq).padStart(2, "0")}</span>
                  <span className="font-semibold text-slate-100">
                    {snapshot.state.agents.find((a) => a.id === step.agentId)?.name}
                  </span>
                  <span className="text-xs text-slate-400">· {step.phase}</span>
                  <span className={`ml-auto text-xs font-medium uppercase ${STEP_STYLE[step.status]}`}>
                    {step.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  <span className="text-slate-500">{t("Received:")}</span> {step.input}
                </p>
                <p className="mt-1 text-sm text-slate-100">
                  <span className="text-xs text-slate-500">{t("Decided:")}</span> {step.decision}
                </p>
                {step.reasons.length > 0 && (
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-400">
                    {step.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
