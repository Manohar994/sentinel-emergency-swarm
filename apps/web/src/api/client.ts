import type { ApiErrorBody, DashboardSnapshot, IncidentReport, SimulationEventInput, SwarmRun } from "@sentinel/shared";

const TOKEN_KEY = "sentinel.operatorToken";

/** Operator token is typed by the user and kept only for this browser tab (never bundled). */
export const operatorToken = {
  get(): string {
    try {
      return sessionStorage.getItem(TOKEN_KEY) ?? "";
    } catch {
      return "";
    }
  },
  set(value: string): void {
    try {
      if (value) sessionStorage.setItem(TOKEN_KEY, value);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable: token simply isn't remembered */
    }
  },
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Array<{ path: string; message: string }> = [],
    public readonly runId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body) headers["Content-Type"] = "application/json";
  const token = operatorToken.get();
  if (token && init.method === "POST") headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Cannot reach the SENTINEL server");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok || !body || (body as { ok?: boolean }).ok !== true) {
    const err = (body as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "HTTP_ERROR",
      err?.message ?? `Request failed (HTTP ${res.status})`,
      err?.details ?? [],
      err?.runId,
    );
  }
  return (body as { data: T }).data;
}

export interface MutationResult {
  run: SwarmRun;
  snapshot: DashboardSnapshot;
}

export const api = {
  snapshot: () => request<DashboardSnapshot>("/state"),
  history: (limit = 50) => request<SwarmRun[]>(`/history?limit=${limit}`),
  simulate: (input: SimulationEventInput) =>
    request<MutationResult>("/simulation/events", { method: "POST", body: JSON.stringify(input) }),
  reportIncident: (report: IncidentReport) =>
    request<MutationResult>("/incidents", { method: "POST", body: JSON.stringify(report) }),
  resolveIncident: (id: string) =>
    request<MutationResult>(`/incidents/${encodeURIComponent(id)}/resolve`, { method: "POST" }),
  reassess: () => request<MutationResult>("/swarm/assess", { method: "POST" }),
  reset: () => request<MutationResult>("/simulation/reset", { method: "POST" }),
};
