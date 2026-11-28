<div align="center">

<img src="public/assets/brand/logo/app-icon.svg" alt="Ship Happens logo" width="96">

# SHIP HAPPENS

**A release broke things for some users. Fix it for them without rolling back everyone.**

Rehearse real feature-flag incidents on **self-hosted [Flagsmith](https://github.com/Flagsmith/flagsmith)**:<br>
diagnose with identity evaluation, target with segments, mitigate with an override, and prove it worked.

[![CI](https://github.com/Akshtale/Ship-Happens/actions/workflows/ci.yml/badge.svg)](https://github.com/Akshtale/Ship-Happens/actions/workflows/ci.yml)
![Flagsmith 2.295.2](https://img.shields.io/badge/Flagsmith-2.295.2-0f766e)
![npm dependencies: 0](https://img.shields.io/badge/npm_dependencies-0-0f766e)
[![License: MIT](https://img.shields.io/badge/license-MIT-334155)](LICENSE)

[▶ Demo video](docs/demo/ship-happens-demo.mp4) · [Quick start](#quick-start) · [How it uses Flagsmith](#how-it-uses-flagsmith) · [Hackathon tracks](#the-four-tracks) · [About](#about-the-author)

<img src="docs/media/playthrough.gif" alt="A recorded run of The Oxygen Crisis: the overview with a 3D spaceship, the incident brief, comparing a failing and a healthy identity, approving a segment override, and the incident report" width="100%">

<sub>A real run against live Flagsmith: brief, diagnosis, approval, verification.</sub>

</div>

---

## The problem

A release goes out behind a feature flag. It works for most users and breaks for one group: an old app build, old firmware, one region, one team. Overall dashboards can still look healthy. The tempting fix is to roll everything back, which takes a working feature away from everyone.

Flagsmith can do better: find out what each user actually gets, name the affected group with a rule, and switch the feature off **for that group only**, live. Ship Happens is a safe place to practise that, with real flags and a real Flagsmith. The spaceship is the setting; the checkout scenario shows the same engine with no spaceship.

> Built for the WeMakeDevs × Flagsmith *Toggle Wars* hackathon.

## How it uses Flagsmith

Nothing about an outcome is hard-coded. For every user, the app asks Flagsmith what flags they get, applies the scenario's failure rules to **what Flagsmith returned**, and closes the incident only when Flagsmith's own evaluations show everyone healthy.

| Step of the incident | Flagsmith capability | What the app really calls | Where you see it |
|---|---|---|---|
| See what each user gets, and why | Identity evaluation with traits; evaluation `reason` | `POST /api/v1/identities/` | Inspector |
| Name the affected group | Segments with trait rules | `GET /api/v1/projects/{id}/segments/` | Segment list, comparison table |
| Mitigate for that group only | Segment override | `POST /api/v1/features/feature-segments/` and the environment's feature states | Approval dialog, with the equivalent CLI command |
| Prove it and keep a way back | Re-evaluation; override removal | `POST /api/v1/identities/`; `DELETE /api/v1/features/feature-segments/{id}/` | Incident report, with the rollback command |
| Isolate each scenario | One environment per scenario | Admin API | Flagsmith dashboard |
| Test a product change | Multivariate flag, experimentation, events | `POST /api/v1/events` | [Experiment](#track-01-the-experiment) |
| Let an agent do the legwork | Flagsmith CLI and API | `flagsmith eval`, `segment list`, `flag update` | [Agent](#track-02-the-incident-agent), [Skill](#track-04-the-agent-skill) |

The **Flagsmith** tab in the control room lists the API calls that were actually made for each change.

```mermaid
flowchart LR
  P([Responder]) -- approves one change --> B[Ship Happens bridge]
  A[Incident agent] -- proposes only --> P
  B -- Admin API write --> F[(Self-hosted Flagsmith)]
  F -- identity evaluation --> B
  B --> V{Everyone healthy?}
  V -- yes --> R([Incident report + rollback])
  V -- no --> P
```

### Why the targeted fix matters (real output)

`node scripts/compare-paths.js` runs one incident twice against live Flagsmith and verifies both by re-evaluating every identity:

| Response | Incident closed | Unaffected users who lost the feature |
|---|---|---|
| Global rollback | yes | **7** |
| Segment override | yes | **0** |

(`oxygen-crisis`, base cause.)

## Screenshots

| Overview, dark | Overview, light |
|---|---|
| <img src="docs/media/overview-dark.jpg" alt="Overview in dark mode with a 3D spaceship and the incident scenarios"> | <img src="docs/media/overview-light.jpg" alt="Overview in light mode"> |
| **Control room, dark** | **Control room, light** |
| <img src="docs/media/control-room-dark.jpg" alt="Control room in dark mode: feature flags, 3D ship, crew list and a trait comparison"> | <img src="docs/media/control-room-light.jpg" alt="Control room in light mode"> |

## Quick start

Requires Docker with Compose. Nothing else: the app has **zero npm dependencies**.

```bash
git clone https://github.com/Akshtale/Ship-Happens.git && cd Ship-Happens
docker compose up -d --build     # Postgres + Flagsmith 2.295.2 + the game bridge
```

The first start downloads the images and migrates Flagsmith; wait a minute or two. Then:

| What | Where |
|---|---|
| App | <http://localhost:3000> |
| Flagsmith dashboard | <http://localhost:8000>: `captain@ship.happens` / `Str0ng-Passw0rd!` (demo only; override via `.env`, see [`.env.example`](.env.example)) |
| Tests (needs the stack running, Node 22+) | `npm test`: 51 tests, 38 against live Flagsmith and 13 unit |
| Experiment data from simulated players | `node scripts/simulate-players.js 240`, then <http://localhost:3000/experiment.html> |

Everything is bound to `127.0.0.1`. See [`SECURITY.md`](SECURITY.md).

## Using it

Start with the **walkthrough** (untimed, with a next-step guide).

1. **Diagnose:** open someone failing and someone healthy. The differing traits are highlighted.
2. **Target:** find the segment whose rule matches only the failing users.
3. **Mitigate:** open the flag, turn it off for that segment, check the estimated blast radius and approve.

Or press **Ask the agent** and review what it proposes.

| Scenario | Real-world shape | Causes |
|---|---|---|
| First Day: The Stuck Airlock | A sign-in change locks out old credentials | 1 (walkthrough) |
| The Oxygen Crisis | A release breaks old firmware, one location or one team | 3 |
| The Checkout Meltdown | A storefront release breaks an app version, the EU or one market | 3 |
| Chaos Director | Generates a new scenario from a template, after your approval, and proves it is solvable | generated |

Where a scenario has several causes, **a new run picks a different one** from last time, so the answer cannot be memorised. Reset replays the same one.

Interface: a one-screen dashboard on desktop (tabs on a phone), collapsible rail and panels, light and dark themes, a 3D vessel drawn in plain WebGL with no libraries, and keyboard shortcuts (`A` agent, `H` hint, `[` `]` panels, `?` help). If you change nothing, a failing system reaches 0% when the timer ends.

## The four tracks

| Track | What to look at | Honest scope |
|---|---|---|
| **03 Build on open-source Flagsmith** | Self-hosted stack in one command, scenario engine you can extend with JSON, control room, tests, CI | One shared run per scenario; no sign-in. A local training tool |
| **02 AI agents and feature flags** | [Incident agent](#track-02-the-incident-agent), in the app and the terminal | Deterministic, **not an LLM** |
| **01 Test something real** | A real Flagsmith experiment with a hypothesis, a flag, event metrics and Flagsmith's own results | Traffic is **simulated**, with success rates set in a script |
| **04 Flagsmith agent skills** | [`flagsmith-incident-triage`](skill/flagsmith-incident-triage/SKILL.md) | Tested on the scenarios here, local only |

### Track 02: the incident agent

It saves the slow part of an incident: working out which group is affected and which of several recent releases explains it.

1. Evaluates every identity and reads each error report.
2. Reads the segment rules and finds one that matches **all** affected identities and **no** healthy ones.
3. Narrows to flags that are on for every affected identity.
4. Compares the error text with each flag's release note.
5. Proposes one segment override with its evidence and confidence, **then stops**.

You approve each change; the approval is single-use and bound to that exact change. If a change does not fix the incident, it asks you to approve the rollback and moves to the next suspect. If no segment isolates the affected users, or no release note explains the errors, **it proposes nothing**.

```bash
node scripts/incident-agent.js oxygen-crisis --start    # asks y/N before changing anything
```

Its decision function receives only what a responder can observe, never the scenario's answer ([`server/agent.js`](server/agent.js)). The tests run it on all six causes of the two timed scenarios: it proposes the targeted fix each time and changes nothing before approval. **Limits:** it matches words, so it depends on release notes that describe what a release needs; it handles one cause at a time; these scenarios are small and written by us, so that result does not show how it would do on your data.

### Track 01: the experiment

**Hypothesis:** players whose next-step guide also highlights the relevant panel and explains why are more likely to diagnose the failing crew than players with the plain guide.

- **Behind a flag:** multivariate `briefing_style` (`control` / `coach`, 50/50). Flagsmith assigns the variant per identity.
- **Metrics from events:** `diagnosed` (opened a genuinely failing user) and `resolved`, sent with `$flag_exposure` to `POST /api/v1/events`.
- **Statistics:** computed by Flagsmith. This repository computes none.

Results from a run of 240 simulated players on a fresh Flagsmith database:

| Metric | control | coach | Flagsmith's lift (95% credible interval) | Chance coach is better |
|---|---|---|---|---|
| diagnosed | 45 / 119 | 93 / 121 | +103% (52% to 154%) | above 99% |
| resolved | 24 / 119 | 71 / 121 | +191% (78% to 304%) | above 99% |

**How to read this:** the bots succeed at rates we wrote into [`simulate-players.js`](scripts/simulate-players.js), with `coach` set higher. The result shows the pipeline works and that Flagsmith recovers a difference we planted. **It says nothing about how people behave.** The next real step would be to run it with people and see whether the lift survives.

![Flagsmith's own results page for the experiment](docs/screenshots/2-experiment-results.png)

More: [experiment list](docs/screenshots/1-experiments-list.png), [multivariate flag](docs/screenshots/3-multivariate-flag.png). Regenerate with `node scripts/capture-flagsmith-screenshots.js`.

### Track 04: the agent skill

[`SKILL.md`](skill/flagsmith-incident-triage/SKILL.md) takes a coding agent through the whole job using only the Flagsmith CLI: check the environment → scope the flag → compare identities → **read every segment rule in one call** → **propose and stop for approval** → apply → verify by evaluation → report with a rollback.

**Safety:** it refuses to apply in production, checks for an override it would overwrite, never edits segment rules, treats one approval as covering one command, and proposes nothing when the evidence does not isolate a cause. The CLI refuses non-interactive writes without `--yes`, which the skill adds only after approval.

**Measured run** (Claude Code subagent that could read only the skill, investigation up to the approval gate; the total includes the agent's own setup and reading the skill):

| Version of the skill | Total tokens | CLI calls | Result |
|---|---|---|---|
| current | 43,592 | 6 | correct proposal, stopped for approval, nothing changed |
| previous | 44,778 | 5 | correct proposal, but had to guess which segment to open |

```bash
# CLI credentials are minted inside the container (never served over HTTP) and rotate on each call
AUTO_APPROVE=1 skill/flagsmith-incident-triage/scripts/demo-run.sh
# scripted full workflow: 7 CLI calls, about 1,100 characters of CLI output, incident resolved
```

An earlier full run with a human approval, apply, verify and rollback is recorded in [`docs/agent-run/transcript.md`](docs/agent-run/transcript.md) (made with the previous version of the skill; its tokens were not measured).

## Add your own scenario

Scenarios are plain JSON in [`missions/`](missions/). Add one and it is provisioned into Flagsmith (flags, segments, an environment, identities). Provisioning is idempotent and doubles as reset.

```jsonc
{ "features":  [{ "name": "checkout_v3", "enabled": true, "description": "release note" }],
  "segments":  [{ "name": "old-app", "conditions": [{ "property": "app_version", "operator": "LESS_THAN", "value": "4.2" }] }],
  "population":[{ "id": "cust_04", "traits": { "app_version": 3.9 } }],
  "failures":  [{ "feature": "checkout_v3", "whenEnabled": true, "identity": { "trait": "app_version", "op": "lt", "value": 4.2 }, "effect": "Payment declined." }],
  "variants":  [ /* optional: other root causes over the same flags, segments and users */ ] }
```

Also optional: `order`, `practice`, `realWorld` and `takeaway`. See [`checkout-meltdown.json`](missions/checkout-meltdown.json) for a complete example.

## Tests, security, supply chain

- `npm test`: Flagsmith-driven outcomes, every root cause, the agent on every cause, grading, validation, the generator's self-check, the experiment, and attacks on the security controls. [CI](.github/workflows/ci.yml) also runs the skill's workflow.
- Hardening ([`SECURITY.md`](SECURITY.md)): server-issued single-use approvals, a Host allow-list against DNS rebinding, no HTTP endpoint that returns a credential, strict CSP, input validation, body and rate limits, a non-root read-only container and loopback-only ports.
- No npm runtime dependencies. Vendored fonts and pinned images are listed in [`THIRD_PARTY.md`](THIRD_PARTY.md).

```
server/     Flagsmith client, scenario engine, incident agent, generator, experiment, approvals, HTTP
missions/   scenarios
public/     dashboard, 3D vessel, guide, icons, themes (ES modules, CSS, WebGL)
skill/      the Agent Skill and its demo script
scripts/    incident agent CLI, simulated players, checks, screenshot and demo video recorders
docs/       demo video, images, Flagsmith screenshots, agent transcript
```

## Flagsmith feedback from building this

- **`EXPERIMENTATION_ENABLED` is off by default**, and the first call returns a bare 403.
- **A multivariate option without a `key` fails silently:** results exist but the UI shows `Variant_1` with no data, because `$flag_exposure.value` is matched against `key`, not `string_value`.
- **`PATCH .../mv-options/{id}/` returns 500** (`KeyError: 'feature'`) on 2.295.2; `PUT` works.
- The self-hosted free plan is capped at one project, so each scenario is an environment.
- **Trait typing:** a segment value is coerced to the trait's JSON type, so integer `4` never matches `LESS_THAN 4.2` while `4.0` does. `JSON.stringify(4.0)` is `4`, so JavaScript clients hit this with version numbers. Our client [sends such traits as floats](server/flagsmith.js) (unit-tested).
- The dashboard shows a maintenance page if `flagsmith.com` is unreachable, because it loads its own UI flags from there.
- CLI: `flagsmith eval --identity --trait` is an excellent what-if tool; a `--dry-run` for `flag update` would complete it. `segment list` includes rules, which `--jq` can flatten into one compact call.
- Creating a segment override takes two Admin API calls, and listing overrides needs a `feature` filter.

## Known limitations

A local training tool: no sign-in, one shared run per scenario, no hosted demo. "Approval" is a single-use ticket bound to one action, not proof of a person's identity. The blast-radius figure is a local estimate; Flagsmith decides the real outcome. The agent and the generator are deterministic, not language models. Experiment traffic is simulated. Tested in Microsoft Edge on Windows, including a phone-sized window, not on a physical phone or other browsers.

## About the author

**Akash Tiwari** designed and built Ship Happens, with AI coding assistance.

[![GitHub](https://img.shields.io/badge/GitHub-Akshtale-181717?logo=github&logoColor=white)](https://github.com/Akshtale)
[![X](https://img.shields.io/badge/X-@akshtale-000000?logo=x&logoColor=white)](https://x.com/akshtale)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-akshtale-0A66C2)](https://www.linkedin.com/in/akshtale)

Feedback, bug reports and new scenario ideas are welcome: [open an issue](https://github.com/Akshtale/Ship-Happens/issues).

## License

MIT. See [`LICENSE`](LICENSE). Third-party components are listed in [`THIRD_PARTY.md`](THIRD_PARTY.md).
