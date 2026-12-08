import { vi } from "vitest";
import afterCritical from "./fixtures/afterCritical.json";
import initial from "./fixtures/initial.json";

export const fixtures = { initial, afterCritical };

type Handler = (url: string, init?: RequestInit) => { status: number; body: unknown } | undefined;

const json = (status: number, body: unknown) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body } as Response);

/** Stub fetch with the real-engine fixtures; `override` can intercept specific calls. */
export function mockApi(override?: Handler) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const custom = override?.(url, init);
    if (custom) return json(custom.status, custom.body);
    if (url.startsWith("/api/state")) return json(200, { ok: true, data: initial.snapshot });
    if (url.startsWith("/api/history")) return json(200, { ok: true, data: initial.history });
    if (url === "/api/simulation/events" && init?.method === "POST")
      return json(200, { ok: true, data: afterCritical });
    return json(404, { ok: false, error: { code: "NOT_FOUND", message: "not mocked" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
