# 🚀 SHIP HAPPENS

**The first release you'll have to survive.**
An incident-response escape room where every disaster is a real feature-flag problem, running on **self-hosted [Flagsmith](https://github.com/Flagsmith/flagsmith)**.

A new feature shipped. It works for most people. For a specific group, it's killing the ship (or the checkout, or the stream). You get the Flagsmith console, a clock, and an approval gate. Find the segment, ship the smallest fix, and the simulation only recovers if **Flagsmith itself** says every identity is healthy.

> Built for the WeMakeDevs × Flagsmith *Toggle Wars* hackathon — Track 03 (build on open-source Flagsmith), with Track 02 and Track 04 components.

## Run it (one command)

```bash
git clone <this repo> && cd Ship-Happens
docker compose up -d --build     # Postgres + Flagsmith + the SHIP HAPPENS bridge
open http://localhost:3000       # first boot takes ~1 minute while Flagsmith migrates
```

- Game: <http://localhost:3000>
- Flagsmith dashboard (watch your changes land for real): <http://localhost:8000> — login `captain@ship.happens` / `Str0ng-Passw0rd!` (demo-only credentials)
- Tests: `npm test` (needs the stack running) — 12 end-to-end tests against live Flagsmith.

## Why this is more than a themed dashboard

The simulated world has **no hard-coded outcome**. For every crew member the bridge calls Flagsmith's identity-evaluation API (`POST /api/v1/identities/` with their traits) and applies the mission's failure rules to *what Flagsmith returned*. Your fix is a real Admin-API write; the grade comes from re-evaluating every identity afterwards.

```
 player ──approve──▶ bridge ──Admin API──▶ Flagsmith (self-hosted)
                       ▲                        │
                       └── identity evaluation ◀┘   → crew healthy? → verdict
```

What you practise, for real: reading **segment rules**, understanding **why an identity got a flag state** (`STATIC` vs `TARGETING_MATCH; segment=…`), **segment overrides vs global rollbacks**, and **blast radius**.

| Fix | Result |
|---|---|
| Segment override on the culprit segment | Grade **S** — upgrade stays on for everyone who can use it |
| Global rollback | Grade **B** — crew saved, but you threw away a working feature |
| Nothing / wrong segment | The ship is lost |

## Reusable scenario engine (Track 03)

Missions are plain JSON in [`missions/`](missions/). Drop a file in, restart the bridge, and it is provisioned into Flagsmith (features, segments, a dedicated environment, identities) automatically:

```jsonc
{ "features":  [{ "name": "checkout_v3", "enabled": true }],
  "segments":  [{ "name": "old-app", "conditions": [{ "property": "app_version", "operator": "LESS_THAN", "value": "4.2" }] }],
  "population":[{ "id": "cust_04", "traits": { "app_version": 3.9 } }],
  "failures":  [{ "feature": "checkout_v3", "whenEnabled": true, "identity": { "trait": "app_version", "op": "lt", "value": 4.2 }, "effect": "Payment declined." }] }
```

Included: **The Oxygen Crisis** (spaceship) and **The Checkout Meltdown** (no spaceship — same engine, proving it's a training framework, not a one-off game). Provisioning is idempotent and doubles as *reset*.
Everything runs in an isolated training project with synthetic identities and never touches real flags.

## Chaos Director — scenario generator (Track 02 component)

`🎲 Chaos Director` on the title screen generates a **new** incident (seeded templates: warp drive, streaming, banking). It:

1. **proposes** a plan and shows exactly what it will create — nothing changes yet;
2. waits for **human approval**;
3. provisions it in Flagsmith, then **self-verifies**: the mission must start broken, and applying the surgical fix itself must yield grade S. Otherwise it discards the mission.

It also writes a **postmortem** (`GET /api/missions/<id>/postmortem`) built only from the recorded audit log and verified result.

> Honest scope: the Director is deterministic and template-driven — it is **not** LLM-powered. It uses the Flagsmith Admin API (not MCP/CLI).

## Flagsmith Agent Skill (Track 04 component)

[`skill/flagsmith-incident-triage/SKILL.md`](skill/flagsmith-incident-triage/SKILL.md) teaches a coding agent to triage a feature-flag incident using **only the official Flagsmith CLI** (`@flagsmith/cli`): scope → compare affected vs healthy identity (`flagsmith eval --identity --trait`) → read the segment rule → **propose and stop for human approval** → apply a segment override → verify by real evaluation → report with a rollback command. All output is filtered with `--jq` to keep tokens low.

Run its exact command sequence against a live mission (the human-approval point is simulated by `AUTO_APPROVE=1`):

```bash
AUTO_APPROVE=1 skill/flagsmith-incident-triage/scripts/demo-run.sh
# => 8 CLI calls, ~700 chars of CLI output (~170-token proxy), game verdict: resolved S
```

That script's token figure is a **proxy** (CLI output chars ÷ 4), not a model token count. For the submission form, record the real count from your own agent run (agent/model dependent).

Safety: refuses production, one change at a time, verification before reporting, and the CLI itself refuses non-interactive writes without `--yes`, which the skill only adds *after* approval.

## Layout

```
docker-compose.yml        Postgres + flagsmith/flagsmith + bridge
server/flagsmith.js       tiny Admin + SDK API client (zero dependencies)
server/engine.js          provisioning, evaluation, actions, grading, postmortem
server/director.js        scenario generator + self-verification
missions/*.json           scenarios
public/                   control-room UI (vanilla JS/CSS/SVG)
skill/                    Agent Skill + runnable demo
test/e2e.test.js          proves the simulation is driven by real Flagsmith state
```

## Flagsmith feedback gathered while building

- Self-hosted **free plan is capped at one project** (hard-coded; `MAX_PROJECTS_IN_FREE_PLAN` does not lift it). We model each mission as an *environment* of one project.
- **Trait typing gotcha:** a trait sent as JSON `4.0` arrives as the integer `4`, and a `LESS_THAN 4.2` segment condition then did not match it. Our tests caught the divergence; we avoid whole-number floats in scenarios.
- The CLI needs an organisation **Master API key** (`FLAGSMITH_API_KEY_<host>`) when no OS keychain exists (CI, containers). Clear message, but easy to miss.
- `flagsmith eval --identity --trait` is a superb what-if tool; `--jq` makes it agent-friendly. A `--dry-run` for `flag update` would complete the story.
- Segment-override creation takes two Admin API calls (feature-segment, then feature-state), and listing overrides requires a `feature` filter.

## Not included (on purpose)

No A/B experiment (Track 01) — we did not build or verify Flagsmith's experiment/analytics results, so we don't claim it.

MIT licensed.
