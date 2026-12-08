import type { DecisionChange, SwarmRun } from "@sentinel/shared";
import { t } from "../lib/i18n";
import { Badge } from "./ui";

const KIND_LABEL: Record<DecisionChange["kind"], string> = {
  incident_registered: "Incident registered",
  incident_rejected: "Incident rejected",
  incident_resolved: "Incident resolved",
  priority_assessed: "Priority assessed",
  priority_changed: "Priority changed",
  inventory_changed: "Inventory changed",
  road_closed: "Road closed",
  allocation_created: "Allocation created",
  allocation_rerouted: "Rerouted",
  allocation_invalidated: "Allocation invalidated",
  allocation_preempted: "Preempted",
  allocation_closed: "Allocation closed",
  conflict_resolved: "Conflict resolved",
};

const KIND_TONE: Partial<Record<DecisionChange["kind"], string>> = {
  allocation_preempted: "bg-red-500/15 text-red-300 ring-red-500/40",
  allocation_invalidated: "bg-amber-400/15 text-amber-200 ring-amber-400/40",
  conflict_resolved: "bg-violet-500/15 text-violet-300 ring-violet-500/40",
  allocation_rerouted: "bg-amber-400/15 text-amber-200 ring-amber-400/40",
  allocation_created: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40",
};

/** Shows previous → updated decisions with the reason for each change. */
export function RunChanges({ run, limit }: { run: SwarmRun; limit?: number }) {
  const changes = limit ? run.changes.slice(0, limit) : run.changes;
  return (
    <div className="space-y-3">
      <p className={`text-sm ${run.status === "failed" ? "text-red-300" : "text-slate-200"}`}>{run.summary}</p>
      {changes.length === 0 ? (
        <p className="text-xs text-slate-400">{t("No decisions changed in this run.")}</p>
      ) : (
        <ul className="space-y-2">
          {changes.map((c) => (
            <li
              key={`${c.kind}:${c.subjectId}:${c.before ?? ""}:${c.after ?? ""}`}
              className="rounded-lg bg-slate-950/50 px-3 py-2 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={KIND_TONE[c.kind] ?? "bg-slate-500/15 text-slate-300 ring-slate-500/30"}>
                  {KIND_LABEL[c.kind]}
                </Badge>
                <span className="font-mono text-xs text-slate-400">{c.subjectId}</span>
              </div>
              {(c.before || c.after) && (
                <p className="mt-1 text-slate-200">
                  {c.before && <span className="text-slate-400 line-through decoration-slate-600">{c.before}</span>}
                  {c.before && c.after && (
                    <>
                      <span aria-hidden className="mx-1 text-slate-500">
                        →
                      </span>
                      <span className="sr-only"> changed to </span>
                    </>
                  )}
                  {c.after && <span>{c.after}</span>}
                </p>
              )}
              <p className="mt-1 text-xs text-slate-400">Why: {c.reason}</p>
            </li>
          ))}
          {limit && run.changes.length > limit && (
            <li className="text-xs text-slate-400">
              +{run.changes.length - limit} more change(s) in the Decision Timeline.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
