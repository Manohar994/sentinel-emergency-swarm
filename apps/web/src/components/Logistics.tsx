import type { DashboardSnapshot } from "@sentinel/shared";
import { PRIORITY_STYLE, priorityLabel, resourceLabel } from "../lib/format";
import { t } from "../lib/i18n";
import { Badge, Card, EmptyState } from "./ui";

const CLOSED_LABEL = {
  invalidated: "Invalidated",
  preempted: "Preempted",
  returned: "Returned",
  consumed: "Delivered / consumed",
} as const;

export function Logistics({ snapshot }: { snapshot: DashboardSnapshot }) {
  const { state } = snapshot;
  const incidents = new Map(state.incidents.map((i) => [i.id, i]));
  const depots = new Map(state.depots.map((d) => [d.id, d]));
  const active = state.allocations.filter((a) => a.status === "active");
  const closed = state.allocations
    .filter((a) => a.status !== "active")
    .slice()
    .reverse();
  const unmet = state.plan?.entries.filter((e) => e.unmet.length > 0) ?? [];

  return (
    <div className="space-y-6">
      <Card
        id="assignments"
        title={t("Resource-to-incident assignments")}
        subtitle={t(
          "Planned commitments, not dispatch tracking. Delivery estimates are simulated over the scenario road graph.",
        )}
      >
        {active.length === 0 ? (
          <EmptyState title={t("No active assignments")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <caption className="sr-only">{t("Active allocations")}</caption>
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-slate-400">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("Allocation")}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("Incident")}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("Resource")}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("From depot")}
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    {t("ETA")}
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    {t("Route")}
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    {t("Reasoning")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {active.map((a) => {
                  const incident = incidents.get(a.incidentId);
                  const level = incident?.priority?.level ?? "low";
                  const firstEta = a.etaHistory[0]?.etaMinutes;
                  return (
                    <tr key={a.id} className="border-t border-slate-800 align-top">
                      <td className="py-2 pr-3 font-mono text-xs text-slate-300">{a.id}</td>
                      <td className="py-2 pr-3">
                        <Badge className={PRIORITY_STYLE[level].badge}>
                          <span aria-hidden>{PRIORITY_STYLE[level].icon}</span>
                          {priorityLabel(level)}
                        </Badge>
                        <div className="mt-1 text-xs text-slate-300">{a.incidentId}</div>
                      </td>
                      <td className="py-2 pr-3 text-slate-200">
                        {a.quantity} × {resourceLabel(a.category)}
                      </td>
                      <td className="py-2 pr-3 text-slate-300">{depots.get(a.depotId)?.name}</td>
                      <td className="py-2 pr-3 text-right tabular-nums text-slate-100">
                        {a.route.etaMinutes} min
                        {firstEta !== undefined && firstEta !== a.route.etaMinutes && (
                          <div className="text-xs text-amber-300">was {firstEta} min</div>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-xs">
                        {a.route.feasible ? (
                          <Badge
                            className={
                              a.route.usesDetour
                                ? "bg-amber-400/15 text-amber-200 ring-amber-400/40"
                                : "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                            }
                          >
                            {a.route.usesDetour ? "Feasible · detour" : "Feasible · direct"}
                          </Badge>
                        ) : (
                          <Badge className="bg-red-500/15 text-red-300 ring-red-500/40">Infeasible</Badge>
                        )}
                        <div className="mt-1 text-slate-400">{a.route.distanceKm} km</div>
                      </td>
                      <td className="max-w-md py-2 text-xs text-slate-400">{a.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        id="unmet"
        title={t("Unmet demand")}
        subtitle={t("Requirements no depot can currently cover with free, reachable stock")}
      >
        {unmet.length === 0 ? (
          <EmptyState title={t("All active requirements are covered")} />
        ) : (
          <ul className="space-y-2">
            {unmet.map((e) => (
              <li
                key={e.incidentId}
                className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-950/50 px-3 py-2 text-sm"
              >
                <Badge className={PRIORITY_STYLE[e.priorityLevel].badge}>
                  <span aria-hidden>{PRIORITY_STYLE[e.priorityLevel].icon}</span>
                  {priorityLabel(e.priorityLevel)}
                </Badge>
                <span className="text-slate-100">{e.incidentId}</span>
                <span className="text-slate-300">
                  short {e.unmet.map((u) => `${u.quantity} ${resourceLabel(u.category).toLowerCase()}`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        id="closed-allocations"
        title={t("Previous allocations")}
        subtitle={t(
          "Nothing is removed silently: invalidated, preempted and completed allocations stay here with their reason",
        )}
      >
        {closed.length === 0 ? (
          <EmptyState title={t("No closed allocations yet")} />
        ) : (
          <ul className="space-y-2">
            {closed.map((a) => (
              <li key={a.id} className="rounded-lg bg-slate-950/50 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-slate-400">{a.id}</span>
                  <Badge className="bg-slate-500/15 text-slate-300 ring-slate-500/30">
                    {CLOSED_LABEL[a.status as keyof typeof CLOSED_LABEL]}
                  </Badge>
                  <span className="text-slate-200">
                    {a.quantity} × {resourceLabel(a.category)} → {a.incidentId}
                  </span>
                  <span className="text-xs text-slate-500">in {a.closedInRun}</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">Why: {a.closedReason}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
