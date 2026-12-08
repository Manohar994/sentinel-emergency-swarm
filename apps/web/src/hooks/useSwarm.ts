import type { DashboardSnapshot, SwarmRun } from "@sentinel/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, type MutationResult } from "../api/client";

export type LoadState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; snapshot: DashboardSnapshot };

export interface ActionFeedback {
  kind: "success" | "error";
  title: string;
  message: string;
  run?: SwarmRun;
  details?: Array<{ path: string; message: string }>;
}

const POLL_MS = 15_000;

/** Loads the coordinated state from the backend and runs state-changing actions. */
export function useSwarm() {
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });
  const [history, setHistory] = useState<SwarmRun[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const [snapshot, runs] = await Promise.all([api.snapshot(), api.history(50)]);
      setLoad({ kind: "ready", snapshot });
      setHistory(runs);
    } catch (err) {
      setLoad((prev) =>
        prev.kind === "ready" ? prev : { kind: "error", message: err instanceof Error ? err.message : "Unknown error" },
      );
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!busy.current && document.visibilityState !== "hidden") void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const run = useCallback(
    async (label: string, action: () => Promise<MutationResult>) => {
      if (busy.current) return;
      busy.current = true;
      setPending(label);
      try {
        const result = await action();
        setLoad({ kind: "ready", snapshot: result.snapshot });
        setHistory((prev) => [result.run, ...prev.filter((r) => r.id !== result.run.id)].slice(0, 50));
        setFeedback({ kind: "success", title: label, message: result.run.summary, run: result.run });
      } catch (err) {
        const apiErr = err instanceof ApiError ? err : null;
        setFeedback({
          kind: "error",
          title: `${label} — not applied`,
          message:
            apiErr?.status === 401 || apiErr?.status === 403
              ? `${apiErr.message}. Enter a valid operator token under Simulation controls.`
              : err instanceof Error
                ? err.message
                : "Unknown error",
          ...(apiErr?.details.length ? { details: apiErr.details } : {}),
        });
        // A rejected run is still recorded in history: refresh to show it.
        void refresh();
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [refresh],
  );

  return { load, history, pending, feedback, dismissFeedback: () => setFeedback(null), run, refresh };
}
