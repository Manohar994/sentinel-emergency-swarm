import {
  type AlertSeverity,
  PRIORITY_LABELS,
  type PriorityLevel,
  RESOURCE_LABELS,
  type ResourceCategory,
  type ServiceStatus,
} from "@sentinel/shared";

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const resourceLabel = (c: ResourceCategory) => RESOURCE_LABELS[c];
export const priorityLabel = (p: PriorityLevel) => PRIORITY_LABELS[p];

/** Status colours (reserved for state, always paired with a text label). */
export const PRIORITY_STYLE: Record<PriorityLevel, { badge: string; dot: string; hex: string; icon: string }> = {
  critical: { badge: "bg-red-500/15 text-red-300 ring-red-500/40", dot: "bg-red-500", hex: "#dc3c3d", icon: "▲" },
  high: {
    badge: "bg-orange-500/15 text-orange-300 ring-orange-500/40",
    dot: "bg-orange-400",
    hex: "#f18a59",
    icon: "◆",
  },
  medium: { badge: "bg-amber-400/15 text-amber-200 ring-amber-400/40", dot: "bg-amber-400", hex: "#fbb315", icon: "●" },
  low: { badge: "bg-slate-500/20 text-slate-300 ring-slate-500/40", dot: "bg-slate-400", hex: "#94a3b8", icon: "○" },
};

export const SEVERITY_STYLE: Record<AlertSeverity, { badge: string; label: string; icon: string }> = {
  critical: { badge: "bg-red-500/15 text-red-300 ring-red-500/40", label: "Critical", icon: "▲" },
  warning: { badge: "bg-amber-400/15 text-amber-200 ring-amber-400/40", label: "Warning", icon: "!" },
  info: { badge: "bg-sky-500/15 text-sky-300 ring-sky-500/40", label: "Info", icon: "i" },
};

export const SERVICE_STATUS: Record<ServiceStatus, { label: string; badge: string }> = {
  awaiting_resources: { label: "Awaiting resources", badge: "bg-red-500/10 text-red-300 ring-red-500/30" },
  partially_allocated: { label: "Partially allocated", badge: "bg-amber-400/10 text-amber-200 ring-amber-400/30" },
  fully_allocated: { label: "Fully allocated", badge: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30" },
  resolved: { label: "Resolved", badge: "bg-slate-500/15 text-slate-300 ring-slate-500/30" },
};

/** Categorical series colours for the dark surface (validated: blue, orange, aqua). */
export const SERIES = { allocated: "#338ced", unavailable: "#e76624", available: "#00a888" } as const;
