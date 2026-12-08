# SENTINEL Known Limitations

SENTINEL is a working decision-support **simulation** built for a competition. This page says
plainly what is real code, what is simulated, and what a real deployment would still need.

## What is simulated

| Item | How it is simulated |
|---|---|
| Incidents | Three scripted reports plus a scripted "new critical emergency"; users can add structured reports |
| Places | Fictional hospital, colony, ward, overpass and depot names placed on an OpenStreetMap basemap for context only |
| Population, stock, capacities | Invented numbers |
| Road network | A hand-built 9-junction, 12-road graph |
| Travel times | Straight-line distance × 1.25 at a fixed speed per resource type, plus 10 minutes loading |
| Events | Road closure, stock-out, units out of service, resolution: triggered by a person in the UI |

Nothing is a forecast, and no live traffic, GPS, weather, sensor or hospital data is used.

## What is implemented (real code, tested)

* Six deterministic agents and a coordinator that runs them in a fixed order on a private copy of
  state, checks inventory consistency and commits atomically or rolls back.
* Explainable priority scores with a life-safety floor and a vulnerable-people factor.
* Allocation by priority, suitability, proximity and coverage; Critical-only preemption with
  history; unmet demand reporting.
* Rerouting after road closures; per-category unreachable alerts; shortage and low-stock alerts.
* Full decision history (runs, changes, reasons, rejected runs).
* Express API with validation, rate limiting, operator token mode, security headers, audit log.
* Persistence adapters: in-memory, Redis (Upstash REST, multi-instance safe), Firestore (tested
  against a fake client only).
* React command centre in English, Hindi, Tamil and Telugu, with light and dark themes.

## What is not implemented

* Dispatch, en-route and arrival tracking; allocations are planning commitments only.
* Communication with field teams, acknowledgements, or status updates from the field.
* Resupply or replenishment of depots (stock only returns when reusable assets come back).
* Partial delivery or consumption; resolution assumes consumables were fully used.
* Automatic resolution of conflicts between two Critical incidents.
* User accounts, roles, per-person audit trails, token rotation.
* Real-time push to the browser; the UI refreshes every 15 seconds and after each action.
* Mapping from free-text or voice reports; reports must be structured.
* Verified translations: Hindi, Tamil and Telugu interface text was machine-assisted and has not
  been reviewed by native speakers.

## Deployment limitations

* The public Vercel deployment currently uses the **in-memory store**: each function instance has
  its own state and it resets on cold start. Connecting the free Upstash Redis integration fixes
  this; it has not been connected yet.
* In public demo mode anyone can change the shared simulation (see [SECURITY.md](SECURITY.md)).
* Rate limits are per instance.
* Incident limits (25 active / 100 total) are generous demo values, not measured capacity.

## What a real-world deployment would require

1. Validation of the prioritisation model and weights with emergency managers, against historical
   incidents, and a review against the relevant local or national emergency management framework.
   SENTINEL makes **no claim of compliance** with any standard today.
2. Live, verified data feeds: road status, resource tracking, hospital capacity, weather.
3. Dispatch integration and two-way field communication.
4. Identity and access management with roles, a per-person audit trail and records retention.
5. High availability, disaster recovery, monitoring and incident response for the system itself.
6. Load testing, security testing and accessibility audits with assistive-technology users.
7. Human-in-the-loop approval for preemption and other consequential decisions.
