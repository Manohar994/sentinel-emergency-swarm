# SENTINEL — 3-Minute Pitching Script

About 400 words, roughly 3 minutes at a calm pace. Slide numbers refer to
[PITCH_DECK.md](PITCH_DECK.md).

---

**[0:00 — Slide 1]**
Hello, we are presenting SENTINEL: one emergency, multiple intelligent agents, one coordinated
response.

**[0:10 — Slides 2–3]**
When a disaster hits a city, the situation changes every few minutes. New incidents arrive, depots
run low, roads close. Today those decisions are split across desks. One team ranks incidents,
another tracks stock, another plans routes. Each works from its own view. So the same ambulance can
be promised twice, a closed road is noticed only when a delivery is late, and afterwards nobody can
explain why one incident was served before another.

**[0:40 — Slide 4]**
SENTINEL gives each of those decisions to a specialised agent. Intake validates reports. Triage
scores urgency. Resource Management owns the stock. Route Intelligence plans paths. Logistics
matches depots to incidents. Monitoring watches for what breaks.

**[1:00 — Slide 5]**
The key piece is the Swarm Coordinator. It runs the agents in a fixed order on a private copy of
the state, checks that no unit is promised twice and no stock goes negative, and only then commits.
If anything fails, the whole run is thrown away. Every decision is recorded with its reason.

**[1:20 — Slide 6]**
Prioritisation puts life safety first. Each score is built from six visible factors, including
whether people who cannot evacuate themselves are affected. Severe life-safety risk is never
ranked below High. An operator can always see why the hospital comes first.

**[1:40 — Slide 7, or live demo]**
Watch it adapt. A mass-casualty collapse arrives and is rated Critical. There are no free crews, so
SENTINEL takes six from the lower-priority power outage, not from the flood. A bridge closes: two
hospital deliveries are rerouted and their new travel times are shown. A depot runs out of medical
kits: the hospital's priority rises, and the 35-kit gap is flagged for a human, because SENTINEL
will not take from one critical incident to give to another. When the collapse is resolved, its
crews go straight back to the power outage.

**[2:20 — Slide 8]**
It is built to be trusted: TypeScript end to end, deterministic rules, over a hundred automated
tests including randomised stock checks and concurrent requests, input validation, rate limiting
and an audit log. It runs in four languages.

**[2:40 — Slide 9]**
To be clear about limits: this is a simulation. Places, stock and travel times are invented, there
is no live data and no dispatch tracking. Next we would add live feeds, field confirmation, user
roles, and validate the model with emergency managers.

**[2:55 — Slide 10]**
SENTINEL turns scattered decisions into one coordinated, explainable plan. Thank you.
