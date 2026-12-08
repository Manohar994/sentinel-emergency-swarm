import type { DashboardSnapshot } from "@sentinel/shared";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fixtures } from "../test/mockApi";
import { RouteList } from "./MapView";

describe("map route list", () => {
  it("lists every active delivery in text with its roads and simulated ETA", () => {
    const snapshot = fixtures.initial.snapshot as unknown as DashboardSnapshot;
    const active = snapshot.state.allocations.filter((a) => a.status === "active");
    render(<RouteList snapshot={snapshot} />);
    const table = screen.getByRole("table", { name: "Routes on the map" });
    expect(within(table).getAllByRole("row")).toHaveLength(active.length + 1);
    const first = active[0]!;
    expect(within(table).getAllByText(new RegExp(`→ ${first.incidentId}$`)).length).toBeGreaterThan(0);
    expect(within(table).getAllByText(new RegExp(`^${first.route.etaMinutes} min`)).length).toBeGreaterThan(0);
  });
});
