import type { SwarmRun } from "@sentinel/shared";
import { formatDateTime } from "../lib/format";
import { t } from "../lib/i18n";
import { RunChanges } from "./RunChanges";
import { Badge, Card, EmptyState } from "./ui";

export function Timeline({ history }: { history: SwarmRun[] }) {
  return (
    <Card
      id="timeline"
      title={t("Decision timeline")}
      subtitle={t("Every coordinator run, newest first, with previous → updated decisions")}
    >
      {history.length === 0 ? (
        <EmptyState title={t("No decisions recorded yet")} />
      ) : (
        <ol className="relative space-y-4 border-l border-slate-800 pl-5">
          {history.map((run, index) => (
            <li key={run.id} className="relative">
              <span
                aria-hidden
                className={`absolute -left-[27px] top-1.5 h-3 w-3 rounded-full ring-4 ring-slate-950 ${run.status === "failed" ? "bg-red-500" : "bg-sky-500"}`}
              />
              <details open={index === 0} className="rounded-lg bg-slate-900/60 p-3">
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono text-xs text-slate-400">{run.id}</span>
                  <span className="font-medium text-slate-100">{run.eventDescription}</span>
                  <Badge
                    className={
                      run.status === "failed"
                        ? "bg-red-500/15 text-red-300 ring-red-500/40"
                        : "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                    }
                  >
                    {run.status === "failed" ? "Rejected" : "Committed"}
                  </Badge>
                  <span className="ml-auto text-xs text-slate-500">{formatDateTime(run.startedAt)}</span>
                </summary>
                <div className="mt-3">
                  <RunChanges run={run} />
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
