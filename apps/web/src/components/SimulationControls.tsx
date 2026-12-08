import { useMemo, useState, type FormEvent } from "react";
import {
  INCIDENT_TYPES,
  INCIDENT_TYPE_LABELS,
  LIFE_SAFETY_RISKS,
  type DashboardSnapshot,
  type IncidentReport,
  type IncidentType,
  type LifeSafetyRisk,
  type ResourceCategory,
  type SimulationEventInput,
} from "@sentinel/shared";
import { operatorToken } from "../api/client";
import type { ActionFeedback } from "../hooks/useSwarm";
import { Card, buttonStyles, inputStyles } from "./ui";
import { RunChanges } from "./RunChanges";
import { resourceLabel } from "../lib/format";
import { t } from "../lib/i18n";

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

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-slate-300">{label}</label>
      {children}
    </div>
  );
}

export function SimulationControls({ snapshot, pending, feedback, onDismiss, onSimulate, onReport, onReassess, onReset }: Props) {
  const { state, system } = snapshot;
  const busy = pending !== null;
  const openRoads = state.roads.filter((r) => r.status === "open");
  const activeIncidents = state.incidents.filter((i) => i.status === "active");
  const stockOptions = useMemo(
    () =>
      state.depots.flatMap((d) =>
        (Object.keys(d.inventory) as ResourceCategory[]).map((c) => ({ value: `${d.id}|${c}`, label: `${d.name} — ${resourceLabel(c)}` })),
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
  const resolveTarget = activeIncidents.some((i) => i.id === resolveId) ? resolveId : (activeIncidents.at(-1)?.id ?? "");

  const split = (v: string) => v.split("|") as [string, ResourceCategory];

  return (
    <div className="space-y-6">
      {system.authMode === "token" && (
        <Card id="operator" title={t("Operator access")} subtitle="State-changing actions on this deployment require the operator token. It is kept only in this browser tab.">
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              operatorToken.set(token.trim());
            }}
          >
            <div className="min-w-[240px] flex-1">
              <Field label="Operator token" htmlFor="operator-token">
                <input id="operator-token" type="password" autoComplete="off" className={inputStyles} value={token} onChange={(e) => setToken(e.target.value)} />
              </Field>
            </div>
            <button type="submit" className={buttonStyles.secondary}>Save for this tab</button>
          </form>
        </Card>
      )}
      {system.authMode === "open-demo" && (
        <p className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-400">
          Public demo mode: anyone can trigger simulated events (rate limited and audit logged). No real-world systems are affected.
        </p>
      )}

      <div aria-live="polite" aria-atomic="true">
        {pending && (
          <p className="rounded-lg border border-sky-800 bg-sky-950/50 px-3 py-2 text-sm text-sky-200" role="status">
            Running coordinator: {pending}…
          </p>
        )}
        {feedback && !pending && (
          <div className={`rounded-xl border p-4 ${feedback.kind === "success" ? "border-emerald-700/60 bg-emerald-950/30" : "border-red-700/60 bg-red-950/30"}`} role={feedback.kind === "error" ? "alert" : "status"}>
            <div className="flex items-start justify-between gap-3">
              <h3 className={`text-sm font-semibold ${feedback.kind === "success" ? "text-emerald-200" : "text-red-200"}`}>{feedback.title}</h3>
              <button type="button" onClick={onDismiss} className="text-xs text-slate-400 hover:text-slate-200" aria-label="Dismiss result">{t("Dismiss")}</button>
            </div>
            {feedback.run ? (
              <div className="mt-2"><RunChanges run={feedback.run} limit={12} /></div>
            ) : (
              <p className="mt-1 text-sm text-slate-200">{feedback.message}</p>
            )}
            {feedback.details && (
              <ul className="mt-2 list-disc pl-5 text-xs text-red-200">
                {feedback.details.map((d) => <li key={`${d.path}:${d.message}`}>{d.path ? `${d.path}: ` : ""}{d.message}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card id="evt-critical" title={t("1 · New critical emergency")} subtitle="Scripted: Market overpass structural collapse (needs personnel, ambulances, medical kits)">
          <p className="mb-3 text-xs text-slate-400">Watch the Logistics Agent preempt a lower-priority commitment when free stock runs out.</p>
          <button type="button" className={buttonStyles.danger} disabled={busy} onClick={() => onSimulate("New critical emergency", { type: "new_critical_emergency" })}>
            {t("Report critical emergency")}
          </button>
        </Card>

        <Card id="evt-road" title={t("2 · Road closure")} subtitle={t("The Route Agent recalculates every affected delivery")}>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Field label={t("Road to close")} htmlFor="road-select">
                <select id="road-select" className={inputStyles} value={road} onChange={(e) => setRoadId(e.target.value)} disabled={!openRoads.length}>
                  {openRoads.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.id})</option>)}
                </select>
              </Field>
            </div>
            <button type="button" className={buttonStyles.primary} disabled={busy || !road} onClick={() => onSimulate("Road closure", { type: "road_closure", roadId: road })}>
              {t("Close road")}
            </button>
          </div>
        </Card>

        <Card id="evt-stockout" title={t("3 · Depot stock-out")} subtitle="All stock of one category at a depot is lost; dependent commitments are re-planned">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Field label={t("Depot and resource")} htmlFor="stockout-select">
                <select id="stockout-select" className={inputStyles} value={stockOut} onChange={(e) => setStockOut(e.target.value)}>
                  {stockOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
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

        <Card id="evt-unavailable" title={t("4 · Resource becomes unavailable")} subtitle="e.g. boats break down; capacity is enforced lowest-priority first">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Field label={t("Depot and resource")} htmlFor="unavailable-select">
                <select id="unavailable-select" className={inputStyles} value={unavailable} onChange={(e) => setUnavailable(e.target.value)}>
                  {stockOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            </div>
            <div className="w-24">
              <Field label={t("Units")} htmlFor="unavailable-qty">
                <input id="unavailable-qty" type="number" min={1} max={1000} className={inputStyles} value={unavailableQty} onChange={(e) => setUnavailableQty(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))} />
              </Field>
            </div>
            <button
              type="button"
              className={buttonStyles.primary}
              disabled={busy}
              onClick={() => {
                const [depotId, category] = split(unavailable);
                onSimulate("Resource unavailable", { type: "resource_unavailable", depotId, category, quantity: unavailableQty });
              }}
            >
              {t("Mark unavailable")}
            </button>
          </div>
        </Card>

        <Card id="evt-resolve" title={t("5 · Incident resolved")} subtitle="Reusable assets return to stock; consumables are recorded as delivered">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <Field label={t("Incident")} htmlFor="resolve-select">
                <select id="resolve-select" className={inputStyles} value={resolveTarget} onChange={(e) => setResolveId(e.target.value)} disabled={!activeIncidents.length}>
                  {activeIncidents.map((i) => <option key={i.id} value={i.id}>{i.id} — {i.title}</option>)}
                </select>
              </Field>
            </div>
            <button type="button" className={buttonStyles.primary} disabled={busy || !resolveTarget} onClick={() => onSimulate("Incident resolved", { type: "incident_resolved", incidentId: resolveTarget })}>
              {t("Resolve incident")}
            </button>
          </div>
          {!activeIncidents.length && <p className="mt-2 text-xs text-slate-400">No active incidents to resolve.</p>}
        </Card>

        <Card id="evt-system" title={t("Swarm actions")} subtitle={t("Re-run every agent, or restore the initial scenario")}>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonStyles.secondary} disabled={busy} onClick={onReassess}>{t("Re-run full assessment")}</button>
            <button type="button" className={buttonStyles.secondary} disabled={busy} onClick={onReset}>{t("Reset simulation")}</button>
          </div>
        </Card>
      </div>

      <ReportIncidentForm busy={busy} onReport={onReport} />
    </div>
  );
}

function ReportIncidentForm({ busy, onReport }: { busy: boolean; onReport: (r: IncidentReport) => void }) {
  const [type, setType] = useState<IncidentType>("food_shortage");
  const [title, setTitle] = useState("Relief camp food supplies running out");
  const [locationName, setLocationName] = useState("Southpark relief camp (fictional)");
  const [lat, setLat] = useState("13.046");
  const [lng, setLng] = useState("80.207");
  const [population, setPopulation] = useState("1500");
  const [urgency, setUrgency] = useState("3");
  const [risk, setRisk] = useState<LifeSafetyRisk>("moderate");
  const [vulnerable, setVulnerable] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onReport({
      type,
      title,
      locationName,
      location: { lat: Number(lat), lng: Number(lng) },
      affectedPopulation: Number(population),
      urgency: Number(urgency),
      lifeSafetyRisk: risk,
      vulnerablePeople: vulnerable,
    });
  };

  return (
    <Card id="report-incident" title={t("Report a custom incident")} subtitle="Goes through the Incident Intake Agent (validation, normalisation, standard requirement template)">
      <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={submit}>
        <Field label={t("Type")} htmlFor="r-type">
          <select id="r-type" className={inputStyles} value={type} onChange={(e) => setType(e.target.value as IncidentType)}>
            {INCIDENT_TYPES.map((t) => <option key={t} value={t}>{INCIDENT_TYPE_LABELS[t]}</option>)}
          </select>
        </Field>
        <Field label={t("Title")} htmlFor="r-title">
          <input id="r-title" required minLength={3} maxLength={120} className={inputStyles} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("Location name")} htmlFor="r-loc">
          <input id="r-loc" required minLength={2} maxLength={120} className={inputStyles} value={locationName} onChange={(e) => setLocationName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("Latitude")} htmlFor="r-lat">
            <input id="r-lat" required inputMode="decimal" className={inputStyles} value={lat} onChange={(e) => setLat(e.target.value)} />
          </Field>
          <Field label={t("Longitude")} htmlFor="r-lng">
            <input id="r-lng" required inputMode="decimal" className={inputStyles} value={lng} onChange={(e) => setLng(e.target.value)} />
          </Field>
        </div>
        <Field label={t("Affected population")} htmlFor="r-pop">
          <input id="r-pop" required type="number" min={0} max={10000000} className={inputStyles} value={population} onChange={(e) => setPopulation(e.target.value)} />
        </Field>
        <Field label={t("Urgency (1–5)")} htmlFor="r-urg">
          <select id="r-urg" className={inputStyles} value={urgency} onChange={(e) => setUrgency(e.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
        <Field label={t("Life-safety risk")} htmlFor="r-risk">
          <select id="r-risk" className={inputStyles} value={risk} onChange={(e) => setRisk(e.target.value as LifeSafetyRisk)}>
            {LIFE_SAFETY_RISKS.map((r) => <option key={r} value={r} className="capitalize">{r}</option>)}
          </select>
        </Field>
        <div className="flex items-end">
          <label htmlFor="r-vulnerable" className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <input id="r-vulnerable" type="checkbox" className="h-4 w-4 accent-sky-500" checked={vulnerable} onChange={(e) => setVulnerable(e.target.checked)} />
            {t("People who cannot self-evacuate")}
          </label>
        </div>
        <div className="flex items-end">
          <button type="submit" className={buttonStyles.primary} disabled={busy}>{t("Submit report")}</button>
        </div>
      </form>
      <p className="mt-2 text-xs text-slate-500">Locations must lie inside the simulated area (lat 12.95–13.20, lng 80.10–80.35).</p>
    </Card>
  );
}
