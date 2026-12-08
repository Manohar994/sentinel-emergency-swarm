# SENTINEL Demo Guide

A 5-minute walkthrough of the five simulation events. Expected results below come from running
these exact steps through the coordinator from a fresh reset (8 December 2026 build). Run ids and
allocation ids depend on history, so this guide refers to incidents by id and title.

> Say early and once: everything on screen is simulated. Places, stock, roads and travel times are
> invented; nothing is live.

## 0. Before you start

1. Open the deployed URL (or `npm run dev` locally → http://localhost:5173).
2. Go to **Simulation** and press **Reset simulation** so you start from the initial scenario.
3. If the deployment uses an operator token, paste it into **Operator token** and save it for the
   tab. In public demo mode no token is needed.

## 1. Starting picture (Overview)

What to show:

* **Priority queue**: INC-0001 Riverside General Hospital supply shortage **Critical 97**;
  INC-0002 Lowland Colony flooding **High 68**; INC-0003 Lighthouse Ward power outage
  **Medium 50**. All three are fully resourced; plan status **Stable**.
* **Incidents → Why this priority?** on the hospital: incident type, life-safety risk and urgency
  are the main drivers; "Vulnerable people: Yes" adds 10 points.
* **Road closures and affected deliveries**: all roads open.

## 2. New critical emergency

Simulation → **1 · New critical emergency**.

Expected:

* INC-0004 *Market overpass structural collapse — mass casualty* is registered at **Critical 86**.
* Free personnel run out, so the swarm **preempts the 6 crew committed to the Medium power outage**
  (INC-0003) and gives them to INC-0004. The High flood keeps its crew. The run records this as a
  resolved conflict with the reason.
* INC-0004 also receives ambulances and medical kits from the nearest depots that have them.
* Plan becomes **Strained**: INC-0003 still needs 6 emergency personnel (warning alert).

Point out: only a Critical incident can take resources, and only from lower-priority incidents.

## 3. Road closure

Simulation → **2 · Road closure** → *River Bridge Road* (default) → close.

Expected:

* Two hospital deliveries are rerouted. ETAs go from **23 → 34 min** and **26 → 41 min**
  (simulated).
* Overview shows the closed road and both **deliveries on detour**; the map draws them as detours.
* Detour warnings appear in Active alerts. No allocation is lost because the detours are still
  within the 120-minute feasibility limit.

## 4. Depot stock-out

Simulation → **3 · Depot stock-out** → *Central Medical Depot — Medical kits* (default).

Expected:

* The 40 kits committed from Central Medical to the hospital are released.
* Triage re-scores the hospital **Critical 97 → 100** because network-wide kit stock can no longer
  cover its need (scarcity factor).
* Logistics finds only 5 more kits (South Supply); the hospital is short **35 medical kits**.
* Plan becomes **Critical gaps**, with critical shortage alerts.
* The overpass collapse keeps its kits: Critical incidents do not take from each other. The
  shortfall is shown for a human to decide.

## 5. Resource unavailable

Simulation → **4 · Resource unavailable** → *North Rescue Depot — Rescue boats*, 2 units.

Expected:

* 2 boats go out of service (8 → 6 in service). The flood still has the boats it needs, so no
  allocation changes; a low-stock note shows North Rescue has 0 of 8 boats free.

Point out: the system only changes the plan when it has to.

## 6. Incident resolved

Simulation → **5 · Incident resolved** → choose **INC-0004** (the overpass collapse).

Expected:

* Its personnel and ambulances return to stock; its medical kits are recorded as consumed.
* The freed crew is re-planned at once: the power outage (INC-0003) gets **6 emergency
  personnel** and becomes fully allocated.
* The hospital's kit shortage remains (no kits were freed), so the plan stays at **Critical gaps**.

## 7. Explain the decisions

* **Agents** page: each agent's last decision and the step-by-step trace of the latest run.
* **Timeline**: every run, committed or rejected, with what changed and why.
* **Logistics → Previous allocations**: preempted and invalidated allocations stay visible with
  their reasons.

## Optional: rejected input

Simulation → **Report a custom incident**, change Latitude to `51.5` and submit. The Intake Agent
rejects it (outside the simulated area); the run appears as rejected and nothing changes.

## If something goes wrong

* **Different numbers**: someone else may be using the shared public demo. Press **Reset
  simulation** and start again.
* **"Store: process-memory" on Vercel**: each server instance has its own copy; a cold start resets
  it. Reset and continue.
* **429 Too many requests**: wait a minute (30 state changes per minute per IP).
