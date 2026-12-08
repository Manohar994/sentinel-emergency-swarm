import {
  availableUnits,
  type DashboardSnapshot,
  type InventoryLevel,
  RESOURCE_CATEGORIES,
  type ResourceCategory,
} from "@sentinel/shared";
import { resourceLabel, SERIES } from "../lib/format";
import { t } from "../lib/i18n";
import { Card, Meter } from "./ui";

const SEGMENTS = [
  { key: "allocated", label: "Allocated", color: SERIES.allocated },
  { key: "unavailable", label: "Unavailable", color: SERIES.unavailable },
  { key: "available", label: "Available", color: SERIES.available },
] as const;

export function ResourceInventory({ snapshot }: { snapshot: DashboardSnapshot }) {
  const { depots } = snapshot.state;
  const rows = depots.flatMap((depot) =>
    (Object.entries(depot.inventory) as Array<[ResourceCategory, InventoryLevel]>).map(([category, level]) => ({
      depot,
      category,
      level,
      available: availableUnits(level),
    })),
  );
  // Network-wide totals per category: the question an operator asks first is "how much of X
  // is left anywhere?"; the per-depot table below answers "where is it?".
  const network = RESOURCE_CATEGORIES.map((category) => {
    const levels = rows.filter((r) => r.category === category);
    return {
      category,
      total: levels.reduce((s, r) => s + r.level.total, 0),
      allocated: levels.reduce((s, r) => s + r.level.allocated, 0),
      unavailable: levels.reduce((s, r) => s + r.level.unavailable, 0),
      available: levels.reduce((s, r) => s + r.available, 0),
    };
  }).filter((n) => n.total > 0);

  return (
    <div className="space-y-6">
      <Card
        id="utilisation"
        title={t("Network stock by category")}
        subtitle={t("Simulated inventory summed across all depots")}
      >
        <ul className="space-y-3">
          {network.map((n) => (
            <li key={n.category} className="grid gap-1 sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:gap-3">
              <span className="text-sm text-slate-200">{resourceLabel(n.category)}</span>
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-800" aria-hidden>
                {SEGMENTS.map((seg) => (
                  <div
                    key={seg.key}
                    style={{ width: `${(n[seg.key] / n.total) * 100}%`, backgroundColor: seg.color }}
                  />
                ))}
              </div>
              <span className={`text-xs tabular-nums ${n.available === 0 ? "text-amber-300" : "text-slate-300"}`}>
                {n.available} {t("available")} · {n.allocated} {t("allocated")} · {n.unavailable} {t("unavailable")} /{" "}
                {n.total}
              </span>
            </li>
          ))}
        </ul>
        <ul className="mt-3 flex flex-wrap gap-4 text-xs text-slate-400" aria-hidden>
          {SEGMENTS.map((seg) => (
            <li key={seg.key} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: seg.color }} />
              {t(seg.label)}
            </li>
          ))}
        </ul>
      </Card>

      <Card
        id="inventory-table"
        title={t("Depot inventory")}
        subtitle={t("Total = available + allocated + unavailable. Updated by the Resource Management Agent.")}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">Inventory per depot and resource category</caption>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-slate-400">
                <th scope="col" className="py-2 pr-3 font-medium">
                  {t("Depot")}
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  {t("Resource")}
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  {t("Total")}
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  {t("Available")}
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  {t("Allocated")}
                </th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">
                  {t("Unavailable")}
                </th>
                <th scope="col" className="w-48 py-2 font-medium">
                  {t("Utilisation")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ depot, category, level, available }) => (
                <tr key={`${depot.id}-${category}`} className="border-t border-slate-800">
                  <th scope="row" className="py-2 pr-3 text-left font-normal text-slate-200">
                    {depot.name}
                  </th>
                  <td className="py-2 pr-3 text-slate-300">{resourceLabel(category)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-200">{level.total}</td>
                  <td
                    className={`py-2 pr-3 text-right tabular-nums ${available === 0 ? "text-amber-300" : "text-emerald-300"}`}
                  >
                    {available}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums text-sky-300">{level.allocated}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-orange-300">{level.unavailable}</td>
                  <td className="py-2">
                    <Meter
                      value={level.total ? (level.allocated / level.total) * 100 : 0}
                      label={`${depot.name} ${resourceLabel(category)} utilisation`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
