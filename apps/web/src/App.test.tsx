import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { setLang } from "./lib/i18n";
import { fixtures, mockApi } from "./test/mockApi";

// Leaflet needs a real layout engine; the map is covered by the production smoke test.
vi.mock("./components/MapView", () => ({
  MapView: () => <section aria-label="Operational map (mocked)">map</section>,
}));

function goTo(name: string) {
  fireEvent.click(screen.getByRole("link", { name: new RegExp(`^${name}`) }));
}

describe("SENTINEL command center", () => {
  beforeEach(() => {
    window.location.hash = "";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("shows a loading state, then the overview from backend state", async () => {
    mockApi();
    render(<App />);
    expect(screen.getByRole("status")).toHaveTextContent(/Loading coordinated state/);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    expect(
      screen.getByRole("heading", { name: /Autonomous Emergency Response & Supply Chain Swarm/ }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/not a real emergency dispatch service/i).length).toBeGreaterThan(0);
    const queue = screen.getByRole("region", { name: "Priority queue" });
    expect(within(queue).getAllByRole("listitem")).toHaveLength(3);
    expect(within(queue).getByText(/Critical 97/)).toBeInTheDocument();
    const roads = screen.getByRole("region", { name: "Road closures and affected deliveries" });
    expect(within(roads).getByText("All simulated roads are open")).toBeInTheDocument();
  });

  it("switches interface language and theme from the header", async () => {
    mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    act(() => setLang("hi"));
    try {
      expect(screen.getByRole("link", { name: /^सारांश/ })).toBeInTheDocument();
    } finally {
      act(() => setLang("en"));
    }
    expect(screen.getByRole("link", { name: /^Overview/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Switch to (light|dark) mode/ }));
    expect(["light", "dark"]).toContain(document.documentElement.dataset.theme);
  });

  it("shows an error state with retry when the backend is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach the SENTINEL server");
    mockApi();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("All 3 active incident(s) fully resourced.");
  });

  it("renders incidents with priority, requirements and explanation", async () => {
    mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    goTo("Incidents");
    const board = screen.getByRole("region", { name: "Incident board" });
    expect(
      within(board).getByText("Riverside General Hospital — critical medical supply shortage"),
    ).toBeInTheDocument();
    expect(within(board).getByText(/Critical · 97\/100/)).toBeInTheDocument();
    expect(within(board).getByText(/High · 68\/100/)).toBeInTheDocument();
    expect(within(board).getByText(/Medium · 50\/100/)).toBeInTheDocument();
    expect(within(board).getAllByText("Why this priority?")).toHaveLength(3);
    // Every card states whether people who cannot self-evacuate are affected.
    expect(within(board).getAllByText("Vulnerable people")).toHaveLength(3);
    fireEvent.click(within(board).getByRole("radio", { name: "resolved" }));
    expect(within(board).getByText("No resolved incidents")).toBeInTheDocument();
  });

  it("renders the resource inventory table from backend stock", async () => {
    mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    goTo("Resources");
    const table = await screen.findByRole("table", { name: /Inventory per depot/ }, { timeout: 5000 });
    const personnel = within(table).getByText("Emergency personnel").closest("tr")!;
    expect(
      within(personnel)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(expect.arrayContaining(["30", "4", "26", "0"]));
  });

  it("triggers a simulation event and shows previous vs updated decisions", async () => {
    const fetchMock = mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    goTo("Simulation");
    fireEvent.click(screen.getByRole("button", { name: "Report critical emergency" }));
    await screen.findByText(/New critical emergency reported: .* preempted/);
    const post = fetchMock.mock.calls.find(
      ([url, init]) => url === "/api/simulation/events" && init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ type: "new_critical_emergency" });
    expect(screen.getAllByText("Preempted").length).toBeGreaterThan(0);
    expect(screen.getByText(/6 reassigned to INC-0004/)).toBeInTheDocument();
    // Header reflects the new backend state.
    expect(screen.getByText("Plan: Strained")).toBeInTheDocument();
    expect(fixtures.afterCritical.snapshot.state.plan.status).toBe("strained");
  });

  it("sends the selected road for a road closure", async () => {
    const fetchMock = mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    goTo("Simulation");
    fireEvent.change(screen.getByLabelText("Road to close"), { target: { value: "R-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Close road" }));
    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([url, init]) => url === "/api/simulation/events" && init?.method === "POST",
      );
      expect(JSON.parse(String(post?.[1]?.body))).toEqual({ type: "road_closure", roadId: "R-10" });
    });
  });

  it("shows agent-level rejection details without changing state", async () => {
    mockApi((url, init) =>
      url === "/api/incidents" && init?.method === "POST"
        ? {
            status: 422,
            body: {
              ok: false,
              error: {
                code: "VALIDATION_FAILED",
                message: "Incident location is outside the simulation area",
                details: [{ path: "location", message: "Location must lie inside the simulated operating area" }],
                runId: "RUN-0002",
              },
            },
          }
        : undefined,
    );
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    goTo("Simulation");
    fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "51.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit report" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Report incident — not applied");
    expect(alert).toHaveTextContent("location: Location must lie inside the simulated operating area");
  });

  it("sends the vulnerable-people flag with a custom incident report", async () => {
    const fetchMock = mockApi((url, init) =>
      url === "/api/incidents" && init?.method === "POST"
        ? {
            status: 422,
            body: {
              ok: false,
              error: { code: "VALIDATION_FAILED", message: "stop here", details: [], runId: "RUN-0002" },
            },
          }
        : undefined,
    );
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    goTo("Simulation");
    fireEvent.click(screen.getByLabelText("People who cannot self-evacuate"));
    fireEvent.click(screen.getByRole("button", { name: "Submit report" }));
    await waitFor(() => {
      const post = fetchMock.mock.calls.find(([url, init]) => url === "/api/incidents" && init?.method === "POST");
      expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ vulnerablePeople: true, lifeSafetyRisk: "moderate" });
    });
  });

  it("gives every control on every page an accessible name", async () => {
    mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    for (const page of ["Overview", "Incidents", "Resources", "Agents", "Logistics", "Simulation", "Timeline"]) {
      goTo(page);
      for (const role of ["button", "link", "textbox", "combobox", "checkbox", "radio", "spinbutton"] as const) {
        const all = screen.queryAllByRole(role);
        const named = screen.queryAllByRole(role, { name: /\S/ });
        expect(named.length, `${page}: every ${role} has a name`).toBe(all.length);
      }
      expect(screen.getAllByRole("heading", { level: 2 }).length, `${page}: has section headings`).toBeGreaterThan(0);
    }
  });

  it("has no axe accessibility violations on any page", async () => {
    mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    for (const page of ["Overview", "Incidents", "Resources", "Agents", "Logistics", "Simulation", "Timeline"]) {
      goTo(page);
      // jsdom has no layout engine, so colour contrast cannot be computed here.
      const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
      const found = result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
      expect(found, `${page} axe violations`).toEqual([]);
    }
  });

  it("shows agents from real executions and the execution trace", async () => {
    mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    goTo("Agents");
    for (const name of [
      "Incident Intake Agent",
      "Triage & Priority Agent",
      "Resource Management Agent",
      "Route Intelligence Agent",
      "Logistics Allocation Agent",
      "Monitoring & Reassessment Agent",
      "Swarm Coordinator",
    ]) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
    const trace = screen.getByRole("region", { name: "Coordinator execution trace" });
    expect(within(trace).getAllByRole("listitem").length).toBeGreaterThanOrEqual(8);
  });

  it("lists the decision timeline and logistics assignments", async () => {
    mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    goTo("Timeline");
    expect(screen.getByText("Initial assessment of 3 scenario incident(s)")).toBeInTheDocument();
    goTo("Logistics");
    const table = screen.getByRole("table", { name: "Active allocations" });
    expect(within(table).getAllByRole("row")).toHaveLength(8); // header + 7 allocations
    expect(screen.getByText("All active requirements are covered")).toBeInTheDocument();
  });

  it("polls the backend for updates", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = mockApi();
    render(<App />);
    await screen.findByText("All 3 active incident(s) fully resourced.");
    const before = fetchMock.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_500);
    });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(before);
  });
});
