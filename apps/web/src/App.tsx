import type { Incident } from "@sentinel/shared";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { AgentActivity } from "./components/AgentActivity";
import { IncidentBoard } from "./components/IncidentBoard";
import { Logistics } from "./components/Logistics";
import { Overview } from "./components/Overview";
import { SimulationControls } from "./components/SimulationControls";
import { Timeline } from "./components/Timeline";
import { buttonStyles } from "./components/ui";
import { useSwarm } from "./hooks/useSwarm";
import { LANGUAGES, type Lang, setLang, t, useLang } from "./lib/i18n";
import { useTheme } from "./lib/theme";

// Leaflet is only needed on the map page; load it on demand.
const ResourceInventory = lazy(() =>
  import("./components/ResourceInventory").then((m) => ({ default: m.ResourceInventory })),
);
const MapView = lazy(() => import("./components/MapView").then((m) => ({ default: m.MapView })));

export const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "incidents", label: "Incidents" },
  { id: "resources", label: "Resources" },
  { id: "map", label: "Map" },
  { id: "agents", label: "Agents" },
  { id: "logistics", label: "Logistics" },
  { id: "simulation", label: "Simulation" },
  { id: "timeline", label: "Timeline" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

function sectionFromHash(): SectionId {
  const id = window.location.hash.replace(/^#\/?/, "");
  return (SECTIONS.find((s) => s.id === id)?.id ?? "overview") as SectionId;
}

const PLAN_DOT = { stable: "bg-emerald-400", strained: "bg-amber-400", critical_gaps: "bg-red-500" } as const;
const PLAN_TEXT = { stable: "Stable", strained: "Strained", critical_gaps: "Critical gaps" } as const;

export function App() {
  const { load, history, pending, feedback, dismissFeedback, run, refresh } = useSwarm();
  const [section, setSection] = useState<SectionId>(sectionFromHash);
  useLang(); // re-render the tree when the interface language changes

  useEffect(() => {
    const onHash = () => setSection(sectionFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = useCallback((id: SectionId) => {
    window.location.hash = `/${id}`;
    setSection(id);
  }, []);

  const resolve = useCallback(
    (incident: Incident) => {
      void run(`Resolve ${incident.id}`, () => api.resolveIncident(incident.id));
    },
    [run],
  );

  const snapshot = load.kind === "ready" ? load.snapshot : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-sky-600 focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="border-b border-slate-800 bg-slate-950/95">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-4 px-4 py-3">
          <div className="flex items-center gap-3">
            <div
              aria-hidden
              className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-sky-500 to-emerald-500 text-sm font-black text-slate-950"
            >
              S
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-sky-400">SENTINEL</p>
              <h1 className="text-sm font-semibold text-slate-50 sm:text-base">
                {t("Autonomous Emergency Response & Supply Chain Swarm")}
              </h1>
            </div>
          </div>
          <p className="hidden text-xs italic text-slate-400 2xl:block">
            {t("One emergency. Multiple intelligent agents. One coordinated response.")}
          </p>
          {snapshot && (
            <div className="ml-auto flex flex-wrap items-center gap-3 text-xs" role="status" aria-label="System status">
              {snapshot.state.plan && (
                <span className="flex items-center gap-1.5 text-slate-200">
                  <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${PLAN_DOT[snapshot.state.plan.status]}`} />
                  {t("Plan")}: {t(PLAN_TEXT[snapshot.state.plan.status])}
                </span>
              )}
              <span className="text-slate-400">State v{snapshot.state.version}</span>
              <span className="text-slate-400">Store: {snapshot.system.persistence}</span>
            </div>
          )}
          <div className={`flex items-center gap-2 ${snapshot ? "" : "ml-auto"}`}>
            <LanguageSelect />
            <ThemeToggle />
          </div>
        </div>
        <div className="border-t border-amber-500/20 bg-amber-500/5 px-4 py-1.5 text-center text-[11px] text-amber-200">
          {t(
            "Simulation only — all incidents, depots, stock, positions and travel times are simulated. Not a real emergency dispatch service.",
          )}
        </div>
        <nav aria-label="Command center sections" className="mx-auto max-w-[1500px] overflow-x-auto px-2">
          <ul className="flex gap-1 py-1">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#/${s.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    go(s.id);
                  }}
                  aria-current={section === s.id ? "page" : undefined}
                  className={`block whitespace-nowrap rounded-md px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-sky-400 ${section === s.id ? "bg-slate-800 text-slate-50" : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"}`}
                >
                  {t(s.label)}
                  {s.id === "incidents" && snapshot ? (
                    <span className="ml-1.5 rounded bg-slate-700 px-1.5 text-xs tabular-nums">
                      {snapshot.stats.activeIncidents}
                    </span>
                  ) : null}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main id="main" className="mx-auto max-w-[1500px] px-4 py-6">
        {load.kind === "loading" && (
          <div role="status" className="py-24 text-center text-slate-400">
            {t("Loading coordinated state from the swarm…")}
          </div>
        )}
        {load.kind === "error" && (
          <div
            role="alert"
            className="mx-auto max-w-lg rounded-xl border border-red-700/60 bg-red-950/30 p-6 text-center"
          >
            <h2 className="text-base font-semibold text-red-200">{t("Cannot load SENTINEL state")}</h2>
            <p className="mt-1 text-sm text-slate-300">{load.message}</p>
            <button type="button" className={`${buttonStyles.secondary} mt-4`} onClick={() => void refresh()}>
              {t("Retry")}
            </button>
          </div>
        )}
        {snapshot && (
          <>
            {section === "overview" && <Overview snapshot={snapshot} />}
            {section === "incidents" && <IncidentBoard snapshot={snapshot} onResolve={resolve} pending={pending} />}
            {section === "resources" && (
              <Suspense
                fallback={
                  <div role="status" className="py-24 text-center text-slate-400">
                    Loading inventory…
                  </div>
                }
              >
                <ResourceInventory snapshot={snapshot} />
              </Suspense>
            )}
            {section === "map" && (
              <Suspense
                fallback={
                  <div role="status" className="py-24 text-center text-slate-400">
                    Loading map…
                  </div>
                }
              >
                <MapView snapshot={snapshot} />
              </Suspense>
            )}
            {section === "agents" && <AgentActivity snapshot={snapshot} history={history} />}
            {section === "logistics" && <Logistics snapshot={snapshot} />}
            {section === "simulation" && (
              <SimulationControls
                snapshot={snapshot}
                pending={pending}
                feedback={feedback}
                onDismiss={dismissFeedback}
                onSimulate={(label, input) => void run(label, () => api.simulate(input))}
                onReport={(report) => void run("Report incident", () => api.reportIncident(report))}
                onReassess={() => void run("Full reassessment", () => api.reassess())}
                onReset={() => void run("Reset simulation", () => api.reset())}
              />
            )}
            {section === "timeline" && <Timeline history={history} />}
            {feedback && section !== "simulation" && (
              <div
                role="status"
                aria-live="polite"
                className={`fixed bottom-4 right-4 z-[1000] max-w-sm rounded-xl border p-3 text-sm shadow-xl ${feedback.kind === "success" ? "border-emerald-700 bg-slate-900" : "border-red-700 bg-slate-900"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <p
                    className={
                      feedback.kind === "success" ? "font-medium text-emerald-200" : "font-medium text-red-200"
                    }
                  >
                    {feedback.title}
                  </p>
                  <button
                    type="button"
                    className="text-xs text-slate-400 hover:text-slate-200"
                    onClick={dismissFeedback}
                    aria-label="Dismiss notification"
                  >
                    ✕
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-300">{feedback.message}</p>
              </div>
            )}
          </>
        )}
      </main>
      <footer className="border-t border-slate-800 px-4 py-4 text-center text-xs text-slate-500">
        SENTINEL · deterministic multi-agent simulation · map data © OpenStreetMap contributors
      </footer>
    </div>
  );
}

function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
    >
      <span aria-hidden>{theme === "dark" ? "☀" : "☾"}</span>
      {t(theme === "dark" ? "Light mode" : "Dark mode")}
    </button>
  );
}

function LanguageSelect() {
  const lang = useLang();
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
      <span aria-hidden>🌐</span>
      <span className="sr-only">{t("Language")}</span>
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value as Lang, true)}
        className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}
