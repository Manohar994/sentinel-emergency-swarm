import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RESOURCE_CATEGORIES, availableUnits, type DashboardSnapshot, type InventoryLevel, type ResourceCategory } from "@sentinel/shared";
import { Card, Meter } from "./ui";
import { SERIES, resourceLabel } from "../lib/format";
import { CHART_THEME, useTheme } from "../lib/theme";
import { t } from "../lib/i18n";

export function ResourceInventory({ snapshot }: { snapshot: DashboardSnapshot }) {
  const { depots } = snapshot.state;
  const [theme] = useTheme();
  const c = CHART_THEME[theme];
  const rows = depots.flatMap((depot) =>
    (Object.entries(depot.inventory) as Array<[ResourceCategory, InventoryLevel]>).map(([category, level]) => ({
      depot,
      category,
      level,
      available: availableUnits(level),
    })),
  );
  // Chart data: utilisation share per category (stock counts differ by orders of magnitude,
  // so the chart shows percentages on one axis and the table carries absolute counts).
  const chartData = RESOURCE_CATEGORIES.map((category) => {
    const levels = rows.filter((r) => r.category === category);
    const total = levels.reduce((s, r) => s + r.level.total, 0);
    const pct = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);
    return {
      name: resourceLabel(category),
      total,
      Allocated: pct(levels.reduce((s, r) => s + r.level.allocated, 0)),
      Unavailable: pct(levels.reduce((s, r) => s + r.level.unavailable, 0)),
      Available: pct(levels.reduce((s, r) => s + r.available, 0)),
    };
  });

  return (
    <div className="space-y-6">
      <Card id="utilisation" title={t("Resource utilisation by category")} subtitle={t("Share of held stock (%) — simulated inventory across all depots")}>
        <div className="h-72" role="img" aria-label="Stacked bar chart of allocated, unavailable and available share per resource category. The same data is in the table below.">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} layout="vertical" margin={{ left: 24, right: 16, top: 8, bottom: 8 }} barCategoryGap={10}>
              <CartesianGrid horizontal={false} stroke={c.grid} />
              <XAxis type="number" domain={[0, 100]} allowDataOverflow ticks={[0, 25, 50, 75, 100]} unit="%" tick={{ fill: c.tick, fontSize: 12 }} stroke={c.axis} />
              <YAxis type="category" dataKey="name" width={140} tick={{ fill: c.label, fontSize: 12 }} stroke={c.axis} />
              <Tooltip
                cursor={{ fill: theme === "light" ? "rgba(15,23,42,0.05)" : "rgba(255,255,255,0.04)" }}
                contentStyle={{ background: c.tooltipBg, border: `1px solid ${c.tooltipBorder}`, borderRadius: 8, color: c.tooltipText }}
                formatter={(value, name) => [`${value}%`, name]}
              />
              <Legend wrapperStyle={{ color: c.tick, fontSize: 12 }} />
              <Bar isAnimationActive={false} dataKey="Allocated" stackId="s" fill={SERIES.allocated} stroke={c.barStroke} strokeWidth={2} />
              <Bar isAnimationActive={false} dataKey="Unavailable" stackId="s" fill={SERIES.unavailable} stroke={c.barStroke} strokeWidth={2} />
              <Bar isAnimationActive={false} dataKey="Available" stackId="s" fill={SERIES.available} stroke={c.barStroke} strokeWidth={2} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card id="inventory-table" title={t("Depot inventory")} subtitle={t("Total = available + allocated + unavailable. Updated by the Resource Management Agent.")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">Inventory per depot and resource category</caption>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-slate-400">
                <th scope="col" className="py-2 pr-3 font-medium">{t("Depot")}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t("Resource")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">{t("Total")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">{t("Available")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">{t("Allocated")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">{t("Unavailable")}</th>
                <th scope="col" className="w-48 py-2 font-medium">{t("Utilisation")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ depot, category, level, available }) => (
                <tr key={`${depot.id}-${category}`} className="border-t border-slate-800">
                  <th scope="row" className="py-2 pr-3 text-left font-normal text-slate-200">{depot.name}</th>
                  <td className="py-2 pr-3 text-slate-300">{resourceLabel(category)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-slate-200">{level.total}</td>
                  <td className={`py-2 pr-3 text-right tabular-nums ${available === 0 ? "text-amber-300" : "text-emerald-300"}`}>{available}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-sky-300">{level.allocated}</td>
                  <td className="py-2 pr-3 text-right tabular-nums text-orange-300">{level.unavailable}</td>
                  <td className="py-2">
                    <Meter value={level.total ? (level.allocated / level.total) * 100 : 0} label={`${depot.name} ${resourceLabel(category)} utilisation`} />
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
