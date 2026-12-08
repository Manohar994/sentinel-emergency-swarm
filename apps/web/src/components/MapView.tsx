import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { INCIDENT_TYPE_LABELS, type DashboardSnapshot, type GeoPoint } from "@sentinel/shared";
import { Card } from "./ui";
import { PRIORITY_STYLE, priorityLabel, resourceLabel } from "../lib/format";
import { t } from "../lib/i18n";

const DEPOT_COLOR = "#38bdf8";
const ll = (p: GeoPoint): L.LatLngExpression => [p.lat, p.lng];

/** Escape text before it is placed in Leaflet tooltip HTML. */
function esc(text: string): string {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return text.replace(/[&<>"']/g, (c) => entities[c] ?? c);
}

export function MapView({ snapshot }: { snapshot: DashboardSnapshot }) {
  const container = useRef<HTMLElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    if (!container.current || map.current) return;
    const m = L.map(container.current, { zoomControl: true, scrollWheelZoom: false, keyboard: true }).setView([13.07, 80.23], 13);
    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      // OSM tile usage policy requires a Referer header.
      referrerPolicy: "strict-origin-when-cross-origin",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    });
    tiles.on("tileerror", () => setTilesFailed(true));
    tiles.addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layer.current;
    const m = map.current;
    if (!group || !m) return;
    group.clearLayers();
    const { state } = snapshot;
    const junctions = new Map(state.junctions.map((j) => [j.id, j]));
    const incidents = new Map(state.incidents.map((i) => [i.id, i]));
    const depots = new Map(state.depots.map((d) => [d.id, d]));

    for (const road of state.roads) {
      const a = junctions.get(road.from);
      const b = junctions.get(road.to);
      if (!a || !b) continue;
      const closed = road.status === "closed";
      L.polyline([ll(a.location), ll(b.location)], {
        color: closed ? "#ef4444" : "#64748b",
        weight: closed ? 5 : 3,
        opacity: closed ? 0.95 : 0.6,
        dashArray: closed ? "2 8" : undefined,
      })
        .bindTooltip(`${esc(road.name)} (${road.id}) — ${closed ? "CLOSED (simulated)" : "open"}`)
        .addTo(group);
    }

    for (const allocation of state.allocations.filter((x) => x.status === "active")) {
      const depot = depots.get(allocation.depotId);
      const incident = incidents.get(allocation.incidentId);
      if (!depot || !incident) continue;
      const points = [ll(depot.location), ...allocation.route.path.flatMap((id) => {
          const junction = junctions.get(id);
          return junction ? [ll(junction.location)] : [];
        }), ll(incident.location)];
      const color = incident.priority ? PRIORITY_STYLE[incident.priority.level].hex : "#94a3b8";
      L.polyline(points, { color, weight: 2, opacity: 0.9, dashArray: allocation.route.usesDetour ? "6 6" : undefined })
        .bindTooltip(
          `${esc(allocation.id)}: ${allocation.quantity} ${esc(resourceLabel(allocation.category).toLowerCase())} → ${esc(incident.id)}<br/>Simulated ETA ${allocation.route.etaMinutes} min${allocation.route.usesDetour ? " (detour)" : ""}`,
        )
        .addTo(group);
    }

    for (const depot of state.depots) {
      L.marker(ll(depot.location), {
        icon: L.divIcon({
          className: "",
          html: `<div style="width:16px;height:16px;background:${DEPOT_COLOR};border:2px solid #0b1220;border-radius:3px;box-shadow:0 0 0 2px ${DEPOT_COLOR}55"></div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        }),
        title: depot.name,
        keyboard: true,
      })
        .bindTooltip(`<strong>${esc(depot.name)}</strong><br/>Depot (simulated position)`)
        .addTo(group);
    }

    for (const incident of state.incidents.filter((i) => i.status === "active")) {
      const level = incident.priority?.level ?? "low";
      L.circleMarker(ll(incident.location), {
        radius: level === "critical" ? 11 : 9,
        color: "#0b1220",
        weight: 2,
        fillColor: PRIORITY_STYLE[level].hex,
        fillOpacity: 0.95,
      })
        .bindTooltip(
          `<strong>${esc(incident.id)} · ${esc(priorityLabel(level))}</strong><br/>${esc(incident.title)}<br/>${esc(INCIDENT_TYPE_LABELS[incident.type])}`,
        )
        .addTo(group);
    }
  }, [snapshot]);

  return (
    <Card
      id="map"
      title={t("Operational map")}
      subtitle={t("Simulated positions and routes drawn on an OpenStreetMap basemap — not live GPS or traffic data")}
    >
      <div className="relative">
        <section
          ref={container}
          className="h-[480px] w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
          aria-label="Map of simulated incidents, depots, routes and road closures. Details are also listed on the Incidents, Resources and Logistics pages."
        />
        <p className="pointer-events-none absolute right-2 top-2 z-[400] rounded bg-slate-950/85 px-2 py-1 text-[11px] font-medium text-amber-200">
          SIMULATION — positions are not live
        </p>
      </div>
      {tilesFailed && (
        <p className="mt-2 text-xs text-amber-300">Basemap tiles could not be loaded; scenario overlays are still shown.</p>
      )}
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-300" aria-label="Map legend">
        {(["critical", "high", "medium", "low"] as const).map((level) => (
          <li key={level} className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-full" style={{ background: PRIORITY_STYLE[level].hex }} aria-hidden />
            {priorityLabel(level)} incident
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: DEPOT_COLOR }} aria-hidden />
          {t("Depot")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5 bg-slate-500" aria-hidden />
          Open road
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block w-5 border-t-4 border-dotted border-red-500" aria-hidden />
          Closed road
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block w-5 border-t-2 border-dashed border-slate-300" aria-hidden />
          Delivery on detour (line colour = incident priority)
        </li>
      </ul>
    </Card>
  );
}
