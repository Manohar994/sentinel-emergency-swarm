import request from "supertest";
import { describe, expect, it } from "vitest";
import { InMemoryDatabaseAdapter } from "../src/infrastructure/db/index.js";
import { testApp } from "./helpers.js";

const report = {
  type: "food_shortage",
  title: "Shelter food supplies exhausted",
  locationName: "Southpark shelter (fictional)",
  location: { lat: 13.045, lng: 80.205 },
  affectedPopulation: 1200,
  urgency: 3,
};

describe("Read APIs", () => {
  it("GET /api/state returns the coordinated snapshot with the simulation disclaimer", async () => {
    const { app } = await testApp();
    const res = await request(app).get("/api/state");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    const { state, stats, latestRun, system } = res.body.data;
    expect(state.incidents).toHaveLength(3);
    expect(stats.activeIncidents).toBe(3);
    expect(stats.criticalIncidents).toBe(1);
    expect(latestRun.id).toBe("RUN-0001");
    expect(system.simulation).toBe(true);
    expect(system.disclaimer).toMatch(/not a real emergency dispatch service/);
  });

  it("serves incidents, resources, allocations, agents, plan, history and events", async () => {
    const { app } = await testApp();
    const incidents = await request(app).get("/api/incidents?status=active");
    expect(incidents.body.data).toHaveLength(3);
    const one = await request(app).get("/api/incidents/INC-0001");
    expect(one.body.data.incident.priority.level).toBe("critical");
    expect(one.body.data.allocations.length).toBeGreaterThan(0);
    const resources = await request(app).get("/api/resources");
    expect(resources.body.data.depots).toHaveLength(3);
    expect(resources.body.data.totals.find((t: { category: string }) => t.category === "personnel").total).toBe(30);
    expect((await request(app).get("/api/allocations?status=active")).body.data).toHaveLength(7);
    expect((await request(app).get("/api/agents")).body.data).toHaveLength(7);
    expect((await request(app).get("/api/swarm/plan")).body.data.status).toBe("stable");
    expect((await request(app).get("/api/history?limit=5")).body.data[0].id).toBe("RUN-0001");
    expect((await request(app).get("/api/history/RUN-0001")).body.data.steps).toHaveLength(8);
    expect((await request(app).get("/api/events")).body.data[0].type).toBe("initial_assessment");
    expect((await request(app).get("/api/status")).body.data.system.authMode).toBe("open-development");
  });

  it("returns 404s and 400s for bad ids and queries", async () => {
    const { app } = await testApp();
    expect((await request(app).get("/api/incidents/INC-9999")).status).toBe(404);
    expect((await request(app).get("/api/history/RUN-9999")).status).toBe(404);
    expect((await request(app).get("/api/incidents/bad%20id!")).status).toBe(400);
    expect((await request(app).get("/api/history?limit=0")).status).toBe(400);
    expect((await request(app).get("/api/allocations?status=bogus")).status).toBe(400);
  });
});

describe("State-changing APIs", () => {
  it("POST /api/incidents registers, triages and allocates (201)", async () => {
    const { app } = await testApp();
    const res = await request(app).post("/api/incidents").send(report);
    expect(res.status).toBe(201);
    const { run, snapshot } = res.body.data;
    expect(run.status).toBe("committed");
    const created = snapshot.state.incidents.find((i: { id: string }) => i.id === "INC-0004");
    expect(created.priority.level).toBeDefined();
    expect(created.serviceStatus).toBe("fully_allocated");
  });

  it("POST /api/incidents rejects schema-invalid bodies with 400 and field details", async () => {
    const { app } = await testApp();
    const res = await request(app)
      .post("/api/incidents")
      .send({ ...report, urgency: 11, extra: 1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.length).toBeGreaterThan(0);
  });

  it("agent-level rejection returns 422 and is recorded as a failed run without state change", async () => {
    const { app } = await testApp();
    const before = (await request(app).get("/api/state")).body.data.state;
    const res = await request(app)
      .post("/api/incidents")
      .send({ ...report, type: "power_outage", requirements: [{ category: "rescue_boat", quantity: 1 }] });
    expect(res.status).toBe(422);
    expect(res.body.error.runId).toBe("RUN-0002");
    const after = (await request(app).get("/api/state")).body.data.state;
    expect(after.incidents).toEqual(before.incidents);
    expect(after.allocations).toEqual(before.allocations);
    expect((await request(app).get("/api/history/RUN-0002")).body.data.status).toBe("failed");
  });

  it("handles all five simulation events and reports reassessment", async () => {
    const { app } = await testApp();
    const critical = await request(app).post("/api/simulation/events").send({ type: "new_critical_emergency" });
    expect(critical.status).toBe(200);
    expect(critical.body.data.run.changes.map((c: { kind: string }) => c.kind)).toContain("allocation_preempted");

    const closure = await request(app).post("/api/simulation/events").send({ type: "road_closure", roadId: "R-04" });
    expect(closure.status).toBe(200);
    expect(closure.body.data.run.changes.map((c: { kind: string }) => c.kind)).toContain("allocation_rerouted");

    const stockOut = await request(app)
      .post("/api/simulation/events")
      .send({ type: "depot_stock_out", depotId: "D-MED", category: "medical_kit" });
    expect(stockOut.status).toBe(200);
    expect(stockOut.body.data.snapshot.state.plan.status).toBe("critical_gaps");

    const unavailable = await request(app)
      .post("/api/simulation/events")
      .send({ type: "resource_unavailable", depotId: "D-RES", category: "rescue_boat", quantity: 2 });
    expect(unavailable.status).toBe(200);

    const resolved = await request(app)
      .post("/api/simulation/events")
      .send({ type: "incident_resolved", incidentId: "INC-0002" });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.run.changes.map((c: { kind: string }) => c.kind)).toContain("allocation_closed");

    const history = (await request(app).get("/api/history")).body.data;
    expect(history.map((r: { eventType: string }) => r.eventType).slice(0, 5)).toEqual([
      "incident_resolved",
      "resource_unavailable",
      "depot_stock_out",
      "road_closure",
      "new_critical_emergency",
    ]);
  });

  it("maps domain errors to 404 / 409", async () => {
    const { app } = await testApp();
    expect(
      (await request(app).post("/api/simulation/events").send({ type: "road_closure", roadId: "R-99" })).status,
    ).toBe(404);
    expect((await request(app).post("/api/incidents/INC-0003/resolve")).status).toBe(200);
    expect((await request(app).post("/api/incidents/INC-0003/resolve")).status).toBe(409);
    expect(
      (
        await request(app)
          .post("/api/simulation/events")
          .send({ type: "depot_stock_out", depotId: "D-MED", category: "rescue_boat" })
      ).status,
    ).toBe(404);
    expect((await request(app).post("/api/simulation/events").send({ type: "teleport" })).status).toBe(400);
  });

  it("reset restores the initial scenario while keeping run ids unique", async () => {
    const { app } = await testApp();
    await request(app).post("/api/simulation/events").send({ type: "new_critical_emergency" });
    const res = await request(app).post("/api/simulation/reset");
    expect(res.status).toBe(200);
    expect(res.body.data.run.id).toBe("RUN-0003");
    expect(res.body.data.snapshot.state.incidents).toHaveLength(3);
    expect(res.body.data.snapshot.state.plan.status).toBe("stable");
  });

  it("serialises concurrent requests: parallel emergencies never over-allocate", async () => {
    const { app, service } = await testApp();
    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        request(app)
          .post("/api/simulation/events")
          .send({
            type: "new_critical_emergency",
            incident: {
              type: "infrastructure_damage",
              title: `Collapse ${i}`,
              locationName: "Zone (fictional)",
              location: { lat: 13.05 + i * 0.005, lng: 80.22 },
              affectedPopulation: 400,
              urgency: 5,
              lifeSafetyRisk: "severe",
            },
          }),
      ),
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
    const state = service.getState();
    for (const depot of state.depots) {
      for (const level of Object.values(depot.inventory)) {
        expect(level!.allocated + level!.unavailable).toBeLessThanOrEqual(level!.total);
      }
    }
    expect(new Set(state.incidents.map((i) => i.id)).size).toBe(11);
  });

  it("returns 503 and keeps state unchanged when persistence fails", async () => {
    const db = new InMemoryDatabaseAdapter();
    const { app, service } = await testApp({}, db);
    const before = structuredClone(service.getState());
    db.commit = async () => {
      throw new Error("disk on fire");
    };
    const res = await request(app).post("/api/simulation/events").send({ type: "new_critical_emergency" });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("PERSISTENCE_UNAVAILABLE");
    expect(JSON.stringify(res.body)).not.toContain("disk on fire");
    expect(service.getState()).toEqual(before);
  });
});

describe("Operator authorization", () => {
  const TOKEN = "test-operator-token-0123456789abcdef";

  it("requires a bearer token for mutations when ADMIN_API_TOKEN is set", async () => {
    const { app } = await testApp({ ADMIN_API_TOKEN: TOKEN });
    expect((await request(app).post("/api/swarm/assess")).status).toBe(401);
    expect((await request(app).post("/api/swarm/assess").set("Authorization", "Bearer wrong-token")).status).toBe(403);
    const ok = await request(app).post("/api/swarm/assess").set("Authorization", `Bearer ${TOKEN}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.run.eventType).toBe("manual_reassessment");
    // Reads stay public.
    expect((await request(app).get("/api/state")).status).toBe(200);
    expect((await request(app).get("/api/status")).body.data.system.authMode).toBe("token");
  });

  it("rate limits mutations", async () => {
    const { app } = await testApp({ MUTATION_RATE_LIMIT_PER_MINUTE: "2" });
    expect((await request(app).post("/api/swarm/assess")).status).toBe(200);
    expect((await request(app).post("/api/swarm/assess")).status).toBe(200);
    const limited = await request(app).post("/api/swarm/assess");
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("RATE_LIMITED");
  });
});
