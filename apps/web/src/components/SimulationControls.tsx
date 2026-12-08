import type { DashboardSnapshot, IncidentReport, ResourceCategory, SimulationEventInput } from "@sentinel/shared";
import { useMemo, useState } from "react";
import { operatorToken } from "../api/client";
import type { ActionFeedback } from "../hooks/useSwarm";
import { resourceLabel } from "../lib/format";
import { t } from "../lib/i18n";
import { ReportIncidentForm } from "./ReportIncidentForm";
import { RunChanges } from "./RunChanges";
import { buttonStyles, Card, Field, inputStyles } from "./ui";

interface Props {
  snapshot: DashboardSnapshot;
  pending: string | null;
  feedback: ActionFeedback | null;
  onDismiss: () => void;
  onSimulate: (label: string, input: SimulationEventInput) => void;
  onReport: (report: IncidentReport) => void;
  onReassess: () => void;
  onReset: () => void;
}

export function SimulationControls({
  snapshot,
  pending,
  feedback,
  onDismiss,
  onSimulate,
  onReport,
  onReassess,
  onReset,
}: Props) {
  const { state, system } = snapshot;
  const busy = pending !== null;
  const openRoads = state.roads.filter((r) => r.status === "open");
  const activeIncidents = state.incidents.filter((i) => i.status === "active");
  const stockOptions = useMemo(
    () =>
      state.depots.flatMap((d) =>
        (Object.keys(d.inventory) as ResourceCategory[]).map((c) => ({
          value: `${d.id}|${c}`,
          label: `${d.name} — ${resourceLabel(c)}`,
        })),
      ),
    [state.depots],
  );

  const [roadId, setRoadId] = useState("R-04");
  const [stockOut, setStockOut] = useState("D-MED|medical_kit");
  const [unavailable, setUnavailable] = useState("D-RES|rescue_boat");
  const [unavailableQty, setUnavailableQty] = useState(2);
  const [resolveId, setResolveId] = useState("");
  const [token, setToken] = useState(operatorToken.get());

  const road = openRoads.some((r) => r.id === roadId) ? roadId : (openRoads[0]?.id ?? "");
  const resolveTarget = activeIncidents.some((i) => i.id === resolveId)
    ? resolveId
    : (activeIncidents.at(-1)?.id ?? "");

  const split = (v: string) => v.split("|") as [string, ResourceCategory];

  return (
    <div className="space-y-6">
      {system.authMode === "token" && (
        <Card
          id="operator"
          title={t("Operator access")}
          subtitle="State-changing actions on this deployment require the operator token. It is kept only in this browser tab."
        >
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              operatorToken.set(token.trim());
            }}
          >
            <div className="min-w-[240px] flex-1">
              <Field label="Operator token" htmlFor="operator-token">
                <input
                  id="operator-token"
                  type="password"
                  autoComplete="off"
                  className={inputStyles}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
              </Field>
            </div>
            <button type="submit" className={buttonStyles.secondary}>
              Save for this tab
            </button>
          </form>
        </Card>
      )}
      {system.authMode === "open-demo" && (
        <p className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-400">
          Public demo mode: anyone can trigger simulated events (rate limited and audit logged). No real-world systems
          are affected.
        </p>
      )}

      <div aria-live="polite" aria-atomic="true">
        {pending && (
          <p className="rounded-lg border border-sky-800 bg-sky-950/50 px-3 py-2 text-sm text-sky-200" role="status">
            Running coordinator: {pending}…
          </p>
        )}
        {feedback && !pending && (
          <div
            className={`rounded-xl border p-4 ${feedback.kind === "success" ? "border-emerald-700/60 bg-emerald-950/30" : "border-red-700/60 bg-red-950/30"}`}
            role={feedback.kind === "error" ? "alert" : "status"}
          >
            <div className="flex items-start justify-between gap-3">
              <h3
                className={`text-sm font-semibold ${feedback.kind === "success" ? "text-emerald-200" : "text-red-200"}`}
              >
                {feedback.title}
              </h3>
              <button
                type="button"
                onClick={onDismiss}
                className="text-xs text-slate-400 hover:text-slate-200"
                aria-label="Dismiss result"
              >
                {t("Dismiss")}
              </button>
            </div>
            {feedback.run ? (
              <div className="mt-2">
                <RunChanges run={feedback.run} limit={12} />
              </div>
            ) : (
              <p className="mt-1 text-sm text-slate-200">{feedback.message}</p>
            )}
            {feedback.details && (
              <ul className="mt-2 list-disc pl-5 text-xs text-red-200">
                {feedback.details.map((d) => (
                  <li key={`${d.path}:${d.message}`}>
                    {d.path ? `${d.path}: ` : ""}
                    {d.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          id="evt-critical"
          title={t("1 · New critical emergency")}
          subtitle="Scripted: Market overpass structural collapse (needs personnel, ambulances, medical kits)"
        >
          <p className="mb-3 text-xs text-slate-400">
            Watch the Logistics Agent preempt a lower-priority commitment when free stock runs out.
          </p>
          <button
            type="button"
            className={buttonStyles.danger}
            disabled={busy}
            onClick={() => onSimulate("New critical emergency", { type: "new_critical_emergency" })}
          >
            {t("Report critical emergency")}
          </button>
        </Card>

        <Card
          id="evt-road"
          title={t("2 · Road closure")}
          subtitle={t("The Route Agent recalculates every affected delivery")}
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Field label={t("Road to close")} htmlFor="road-select">
                <select
                  id="road-select"
                  className={inputStyles}
                  value={road}
                  onChange={(e) => setRoadId(e.target.value)}
                  disabled={!openRoads.length}
                >
                  {openRoads.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.id})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <button
              type="button"
              className={buttonStyles.primary}
              disabled={busy || !road}
              onClick={() => onSimulate("Road closure", { type: "road_closure", roadId: road })}
            >
              {t("Close road")}
            </button>
          </div>
        </Card>

        <Card
          id="evt-stockout"
          title={t("3 · Depot stock-out")}
          subtitle="All stock of one category at a depot is lost; dependent commitments are re-planned"
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Field label={t("Depot and resource")} htmlFor="stockout-select">
                <select
                  id="stockout-select"
                  className={inputStyles}
                  value={stockOut}
                  onChange={(e) => setStockOut(e.target.value)}
                >
                  {stockOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <button
              type="button"
              className={buttonStyles.primary}
              disabled={busy}
              onClick={() => {
                const [depotId, category] = split(stockOut);
                onSimulate("Depot stock-out", { type: "depot_stock_out", depotId, category });
              }}
            >
              {t("Trigger stock-out")}
            </button>
          </div>
        </Card>

        <Card
          id="evt-unavailable"
          title={t("4 · Resource becomes unavailable")}
          subtitle="e.g. boats break down; capacity is enforced lowest-priority first"
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Field label={t("Depot and resource")} htmlFor="unavailable-select">
                <select
                  id="unavailable-select"
                  className={inputStyles}
                  value={unavailable}
                  onChange={(e) => setUnavailable(e.target.value)}
                >
                  {stockOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="w-24">
              <Field label={t("Units")} htmlFor="unavailable-qty">
                <input
                  id="unavailable-qty"
                  type="number"
                  min={1}
                  max={1000}
                  className={inputStyles}
                  value={unavailableQty}
                  onChange={(e) => setUnavailableQty(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))}
                />
              </Field>
            </div>
            <button
              type="button"
              className={buttonStyles.primary}
              disabled={busy}
              onClick={() => {
                const [depotId, category] = split(unavailable);
                onSimulate("Resource unavailable", {
                  type: "resource_unavailable",
                  depotId,
                  category,
                  quantity: unavailableQty,
                });
              }}
            >
              {t("Mark unavailable")}
            </button>
          </div>
        </Card>

        <Card
          id="evt-resolve"
          title={t("5 · Incident resolved")}
          subtitle="Reusable assets return to stock; consumables are recorded as delivered"
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Field label={t("Incident")} htmlFor="resolve-select">
                <select
                  id="resolve-select"
                  className={inputStyles}
                  value={resolveTarget}
                  onChange={(e) => setResolveId(e.target.value)}
                  disabled={!activeIncidents.length}
                >
                  {activeIncidents.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.id} — {i.title}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <button
              type="button"
              className={buttonStyles.primary}
              disabled={busy || !resolveTarget}
              onClick={() => onSimulate("Incident resolved", { type: "incident_resolved", incidentId: resolveTarget })}
            >
              {t("Resolve incident")}
            </button>
          </div>
          {!activeIncidents.length && <p className="mt-2 text-xs text-slate-400">No active incidents to resolve.</p>}
        </Card>

        <Card
          id="evt-system"
          title={t("Swarm actions")}
          subtitle={t("Re-run every agent, or restore the initial scenario")}
        >
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonStyles.secondary} disabled={busy} onClick={onReassess}>
              {t("Re-run full assessment")}
            </button>
            <button type="button" className={buttonStyles.secondary} disabled={busy} onClick={onReset}>
              {t("Reset simulation")}
            </button>
          </div>
        </Card>
      </div>

      <ReportIncidentForm busy={busy} onReport={onReport} />
    </div>
  );
}
