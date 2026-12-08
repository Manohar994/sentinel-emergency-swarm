import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

describe("App shell", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the SENTINEL shell and displays backend health status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "ok",
          service: "sentinel-server",
          timestamp: "2026-12-08T00:00:00.000Z",
          environment: "test",
          databaseAdapter: "memory",
        }),
      }),
    );

    render(<App />);

    expect(
      screen.getByRole("heading", {
        name: /Autonomous Emergency Response & Supply Chain Swarm/i,
      }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("sentinel-server")).toBeInTheDocument();
      expect(screen.getByText("memory")).toBeInTheDocument();
    });
  });
});
