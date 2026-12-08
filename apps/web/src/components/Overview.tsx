import type { DashboardSnapshot } from "@sentinel/shared";
import { PRIORITY_STYLE, priorityLabel, resourceLabel, SEVERITY_STYLE } from "../lib/format";
import { t } from "../lib/i18n";
import { RunChanges } from "./RunChanges";
import { Badge, Card, EmptyState, StatTile } from "./ui";

const PLAN_STATUS = {
  stable: { label: "Stable", className: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40", icon: "✓" },
  strained: { label: "Strained", className: "bg-amber-400/15 text-amber-200 ring-amber-400/40", icon: "!" },
  critical_gaps: { label: "Critical gaps", className: "bg-red-500/15 text-red-300 ring-red-500/40", icon: "▲" },
} as const;

export function Overview({ snapshot }: { snapshot: DashboardSnapshot }) {
  const { stats, state, latestRun } = snapshot;
  const plan = state.plan;
  const status = plan ? PLAN_STATUS[plan.status] : null;
  const closedRoads = state.roads.filter((r) => r.status === "closed");
  const detours = state.allocations.filter((a) => a.status === "active" && a.route.usesDetour);
  const incidentTitle = new Map(state.incidents.map((i) => [i.id, i.title]));
  const depotName = new Map(state.depots.map((d) => [d.id, d.name]));
  return (
    <div className="space-y-6">
      <Card
        id="response-status"
        title={t("Overall response status")}
        subtitle={plan ? `Coordinated plan from ${plan.generatedInRun}` : "No plan yet"}
        actions={
          status && (
            <Badge className={status.className}>
              <span aria-hidden>{status.icon}</span>
              {status.label}
            </Badge>
          )
        }
      >
        <p className="text-base text-slate-100">{plan?.headline ?? "Awaiting first assessment."}</p>
        {plan && plan.totalUnmet.length > 0 && (
          <p className="mt-2 text-sm text-amber-200">
            Unmet demand:{" "}
            {plan.totalUnmet.map((u) => `${u.quantity} ${resourceLabel(u.category).toLowerCase()}`).join(", ")}
          </p>
        )}
      </Card>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label={t("Active incidents")} value={stats.activeIncidents} />
        <StatTile
          label={t("Critical incidents")}
          value={stats.criticalIncidents}
          tone={stats.criticalIncidents ? "critical" : "default"}
        />
        <StatTile label={t("Available units")} value={stats.availableUnits} hint={t("all resource types combined")} />
        <StatTile
          label={t("Allocated units")}
          value={stats.allocatedUnits}
          hint={t("committed by plan, not tracked in transit")}
        />
        <StatTile label={t("Unmet units")} value={stats.unmetUnits} tone={stats.unmetUnits ? "warning" : "good"} />
        <StatTile
          label={t("Active alerts")}
          value={stats.activeAlerts}
          tone={snapshot.state.alerts.some((a) => a.severity === "critical") ? "critical" : "default"}
        />
        <StatTile
          label={t("Closed roads")}
          value={stats.closedRoads}
          tone={stats.closedRoads ? "warning" : "default"}
        />
        <StatTile
          label={t("Deliveries on detour")}
          value={detours.length}
          tone={detours.length ? "warning" : "default"}
        />
      </dl>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card
          id="priority-queue"
          title={t("Priority queue")}
          subtitle={t("Incidents in the order the swarm serves them")}
        >
          {plan?.entries.length ? (
            <ol className="space-y-2">
              {plan.entries.map((e) => (
                <li key={e.incidentId} className="flex items-center gap-3 rounded-lg bg-slate-950/50 px-3 py-2">
                  <span className="w-6 text-right text-sm tabular-nums text-slate-400">#{e.rank}</span>
                  <Badge className={PRIORITY_STYLE[e.priorityLevel].badge}>
                    <span aria-hidden>{PRIORITY_STYLE[e.priorityLevel].icon}</span>
                    {priorityLabel(e.priorityLevel)} {e.priorityScore}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-100" title={e.title}>
                    <span className="text-slate-400">{e.incidentId}</span> {e.title}
                  </span>
                  <span className="text-xs tabular-nums text-slate-300">{e.fulfillmentPct}%</span>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState title={t("No active incidents")} />
          )}
        </Card>

        <Card id="alerts" title={t("Active alerts")} subtitle={t("Raised by the Monitoring & Reassessment Agent")}>
          {state.alerts.length ? (
            <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {state.alerts.map((a) => (
                <li key={a.id} className="flex gap-2 text-sm">
                  <Badge className={SEVERITY_STYLE[a.severity].badge}>
                    <span aria-hidden>{SEVERITY_STYLE[a.severity].icon}</span>
                    {SEVERITY_STYLE[a.severity].label}
                  </Badge>
                  <span className="text-slate-200">{a.message}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={t("No active alerts")} />
          )}
        </Card>
      </div>

      <Card
        id="road-impact"
        title={t("Road closures and affected deliveries")}
        subtitle={t("Simulated road network — closures are scenario events, not live traffic data")}
      >
        {closedRoads.length === 0 ? (
          <EmptyState title={t("All simulated roads are open")} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-400">{t("Closed roads")}</h3>
              <ul className="space-y-1 text-sm">
                {closedRoads.map((r) => (
                  <li key={r.id} className="text-slate-200">
                    <span className="text-slate-400">{r.id}</span> {r.name}
                    {r.closureReason && <span className="text-slate-400"> — {r.closureReason}</span>}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-400">
                {t("Deliveries on detour")}
              </h3>
              {detours.length === 0 ? (
                <p className="text-sm text-slate-400">{t("No active delivery is rerouted.")}</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {detours.map((a) => (
                    <li key={a.id} className="text-slate-200">
                      {a.quantity} {resourceLabel(a.category).toLowerCase()} · {depotName.get(a.depotId) ?? a.depotId} →{" "}
                      {incidentTitle.get(a.incidentId) ?? a.incidentId}
                      <span className="tabular-nums text-amber-200">
                        {" "}
                        ({a.route.baselineEtaMinutes} → {a.route.etaMinutes} min)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Card>

      {latestRun && (
        <Card
          id="latest-run"
          title={t("Latest coordinator run")}
          subtitle={`${latestRun.id} · ${latestRun.eventDescription}`}
        >
          <RunChanges run={latestRun} />
        </Card>
      )}
    </div>
  );
}
