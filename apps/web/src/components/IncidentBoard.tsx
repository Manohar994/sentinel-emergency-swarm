import { type DashboardSnapshot, INCIDENT_TYPE_LABELS, type Incident } from "@sentinel/shared";
import { useState } from "react";
import { formatDateTime, PRIORITY_STYLE, priorityLabel, resourceLabel, SERVICE_STATUS } from "../lib/format";
import { t } from "../lib/i18n";
import { Badge, buttonStyles, Card, EmptyState, Meter } from "./ui";

type Filter = "active" | "resolved" | "all";

export function IncidentBoard({
  snapshot,
  onResolve,
  pending,
}: {
  snapshot: DashboardSnapshot;
  onResolve: (incident: Incident) => void;
  pending: string | null;
}) {
  const [filter, setFilter] = useState<Filter>("active");
  const { state } = snapshot;
  const rank = new Map(state.plan?.entries.map((e) => [e.incidentId, e]) ?? []);
  const incidents = state.incidents
    .filter((i) => filter === "all" || i.status === filter)
    .sort((a, b) => (rank.get(a.id)?.rank ?? 999) - (rank.get(b.id)?.rank ?? 999) || a.id.localeCompare(b.id));

  return (
    <Card
      id="incident-board"
      title={t("Incident board")}
      subtitle={t("Simulated incidents ordered by the Triage Agent's priority score")}
      actions={
        <fieldset className="flex rounded-lg border border-slate-700 p-0.5 text-xs">
          <legend className="sr-only">Filter incidents</legend>
          {(["active", "resolved", "all"] as const).map((f) => (
            <label
              key={f}
              className={`cursor-pointer rounded-md px-2.5 py-1 capitalize has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-sky-400 ${filter === f ? "bg-slate-700 text-slate-50" : "text-slate-400 hover:text-slate-200"}`}
            >
              <input
                type="radio"
                name="incident-filter"
                value={f}
                checked={filter === f}
                onChange={() => setFilter(f)}
                className="sr-only"
              />
              {f}
            </label>
          ))}
        </fieldset>
      }
    >
      {incidents.length === 0 ? (
        <EmptyState title={`No ${filter === "all" ? "" : filter} incidents`} />
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {incidents.map((incident) => {
            const entry = rank.get(incident.id);
            const allocations = state.allocations.filter((a) => a.incidentId === incident.id && a.status === "active");
            const priority = incident.priority;
            const style = priority ? PRIORITY_STYLE[priority.level] : PRIORITY_STYLE.low;
            return (
              <li
                key={incident.id}
                className="rounded-xl border border-slate-800 bg-slate-950/40 p-4"
                style={{ borderLeft: `4px solid ${style.hex}` }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-slate-400">
                      {incident.id} · {INCIDENT_TYPE_LABELS[incident.type]}
                    </p>
                    <h3 className="mt-0.5 text-sm font-semibold text-slate-50">{incident.title}</h3>
                    <p className="text-xs text-slate-400">
                      {incident.locationName} · reported {formatDateTime(incident.reportedAt)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {priority && (
                      <Badge className={style.badge}>
                        <span aria-hidden>{style.icon}</span>
                        {priorityLabel(priority.level)} · {priority.score}/100
                      </Badge>
                    )}
                    <Badge className={SERVICE_STATUS[incident.serviceStatus].badge}>
                      {SERVICE_STATUS[incident.serviceStatus].label}
                    </Badge>
                  </div>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <div>
                    <dt className="text-slate-500">{t("Population")}</dt>
                    <dd className="tabular-nums text-slate-200">{incident.affectedPopulation.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{t("Urgency")}</dt>
                    <dd className="text-slate-200">{incident.urgency}/5</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{t("Life-safety risk")}</dt>
                    <dd className="capitalize text-slate-200">{incident.lifeSafetyRisk}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{t("Vulnerable people")}</dt>
                    <dd className="text-slate-200">{incident.vulnerablePeople ? t("Yes") : t("No")}</dd>
                  </div>
                </dl>

                <table className="mt-3 w-full text-xs">
                  <caption className="sr-only">Required and assigned resources for {incident.id}</caption>
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th scope="col" className="font-medium">
                        {t("Resource")}
                      </th>
                      <th scope="col" className="text-right font-medium">
                        {t("Required")}
                      </th>
                      <th scope="col" className="text-right font-medium">
                        {t("Assigned")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {incident.requirements.map((req) => {
                      const assigned = allocations
                        .filter((a) => a.category === req.category)
                        .reduce((s, a) => s + a.quantity, 0);
                      return (
                        <tr key={req.category} className="border-t border-slate-800/70">
                          <td className="py-1 text-slate-200">{resourceLabel(req.category)}</td>
                          <td className="py-1 text-right tabular-nums text-slate-300">{req.quantity}</td>
                          <td
                            className={`py-1 text-right tabular-nums ${incident.status === "active" && assigned < req.quantity ? "text-amber-300" : "text-slate-100"}`}
                          >
                            {incident.status === "resolved" ? "—" : assigned}
                            {incident.status === "active" && assigned < req.quantity && (
                              <span className="sr-only"> (short by {req.quantity - assigned})</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {entry && (
                  <div className="mt-3">
                    <Meter value={entry.fulfillmentPct} label={`${incident.id} requirements covered`} color="#338ced" />
                  </div>
                )}

                {priority && (
                  <details className="mt-3 text-xs">
                    <summary className="cursor-pointer text-sky-300 hover:text-sky-200">Why this priority?</summary>
                    <p className="mt-2 text-slate-300">{priority.explanation}</p>
                    <ul className="mt-2 space-y-1">
                      {priority.factors.map((f) => (
                        <li key={f.key} className="flex gap-2">
                          <span className="w-14 shrink-0 tabular-nums text-slate-100">
                            {f.points}/{f.maxPoints}
                          </span>
                          <span className="text-slate-400">
                            <span className="text-slate-300">{f.label}:</span> {f.detail}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {incident.status === "active" && (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      className={buttonStyles.secondary}
                      disabled={pending !== null}
                      onClick={() => onResolve(incident)}
                    >
                      Mark resolved
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
