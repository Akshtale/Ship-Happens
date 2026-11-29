<div align="center">

<h1>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/assets/brand/logo/ship-happens-lockup-light.svg">
  <img src="public/assets/brand/logo/ship-happens-lockup-dark.svg" alt="Ship Happens" width="480">
</picture>
</h1>

**A release broke things for some users. Fix it for them without rolling back everyone.**

Rehearse real feature-flag incidents on **self-hosted [Flagsmith](https://github.com/Flagsmith/flagsmith)**:<br>
diagnose with identity evaluation, target with segments, mitigate with an override, and prove it worked.

[![CI](https://github.com/Akshtale/Ship-Happens/actions/workflows/ci.yml/badge.svg)](https://github.com/Akshtale/Ship-Happens/actions/workflows/ci.yml)
![Flagsmith 2.295.2](https://img.shields.io/badge/Flagsmith-2.295.2-0f766e)
![npm dependencies: 0](https://img.shields.io/badge/npm_dependencies-0-0f766e)
[![License: MIT](https://img.shields.io/badge/license-MIT-334155)](LICENSE)

[▶ Demo video, 2:20, narrated](https://www.youtube.com/watch?v=fJH8eao9GrE) · [Try it live](#try-it-live) · [Quick start](#quick-start) · [Use it on your own project](#use-it-on-your-own-project) · [How it uses Flagsmith](#how-it-uses-flagsmith) · [Hackathon tracks](#the-four-tracks) · [About](#about-the-author)

<a href="https://www.youtube.com/watch?v=fJH8eao9GrE"><img src="docs/media/demo-poster.jpg" alt="Watch the 2 minute 20 second narrated demo of Ship Happens on YouTube" width="100%"></a>

<sub><b><a href="https://www.youtube.com/watch?v=fJH8eao9GrE">Watch the narrated demo on YouTube</a></b> (2:20) · <a href="docs/demo/ship-happens-demo.mp4">video file</a> · <a href="docs/demo/SCRIPT.md">how it was made</a></sub>

<img src="docs/media/playthrough.gif" alt="A recorded run of The Oxygen Crisis: the overview with a 3D spaceship, the incident brief, comparing a failing and a healthy identity, approving a segment override, and the incident report" width="100%">

<sub>A real run against live Flagsmith: brief, diagnosis, approval, verification.</sub>

</div>

---

## Judge it in two minutes

| Track | The proof | Check it yourself | What it does not prove |
|---|---|---|---|
| **03 Build on open-source Flagsmith** | Self-hosted Flagsmith does the deciding: one command starts the stack, and an incident closes only on its evaluations. The [same triage runs on your own project](#use-it-on-your-own-project) | `docker compose up -d --build`, then `node scripts/compare-paths.js`: a global rollback takes the feature from **7** healthy users, the targeted override from **0** | A shared, local training app with no sign-in. The tool for your own project is not tested on hosted Flagsmith |
| **02 AI agents and feature flags** | [An agent](#track-02-the-incident-agent) investigates with read-only tools, code checks who the change reaches, a person approves. It has no write tool | `node scripts/incident-agent.js oxygen-crisis --start` (works without a model too, using rules) | That the suspect flag is the cause: only applying and re-checking shows that |
| **01 Test something real** | [A Flagsmith experiment](#track-01-the-experiment): multivariate flag, exposure and metric events, statistics computed by Flagsmith | `node scripts/simulate-players.js 240`, then the Experiments page in Flagsmith | Anything about people: the 240 players are scripted bots |
| **04 Flagsmith agent skills** | [`flagsmith-incident-triage`](skill/flagsmith-incident-triage/SKILL.md) takes an agent from report to verified recovery with only the CLI, stopping for approval | The [measured run](docs/agent-run/run-2026-11-29.md): 11 CLI calls; 43,966 total tokens for the investigation | Token cost of apply and verify, which could not be separated. One run, one scenario |

## Try it live

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Akshtale/Ship-Happens?quickstart=1)

This starts the real stack (Postgres, Flagsmith and the app) in a **private codespace in your own GitHub account**, using that account's Codespaces allowance. The first start takes a few minutes; then open port **3000** from the *Ports* tab (port 8000 is the Flagsmith dashboard, with the demo sign-in listed under [Quick start](#quick-start)). Leave the ports private. No AI model runs there, so the agent uses its rules. Tested in a real 2-core codespace: the stack started, and the app and dashboard answered through GitHub's port proxy.

There is deliberately no shared public server: the app has no sign-in, so every visitor would be changing the same flags.

## The problem

A release goes out behind a feature flag. It works for most users and breaks for one group: an old app build, old firmware, one region, one team. Overall dashboards can still look healthy. The tempting fix is to roll everything back, which takes a working feature away from everyone.

Flagsmith can do better: find out what each user actually gets, name the affected group with a rule, and switch the feature off **for that group only**, live. Ship Happens is a safe place to practise that, with real flags and a real Flagsmith. The spaceship is the setting; the checkout scenario shows the same engine with no spaceship.

> Built for the WeMakeDevs × Flagsmith *Toggle Wars* hackathon.

**Two ways to use it:** rehearse on the built-in scenarios, or **run the same triage on your own Flagsmith** for your website, backend or database.

## Use it on your own project

Export who is failing and who is fine from your logs or database, and point the tool at your Flagsmith. It proposes one segment override and applies it only when you confirm.

```bash
cp connect/examples/triage.example.env triage.env          # your Flagsmith address and keys
node --env-file=triage.env connect/triage.js check         # read-only; proves lookups store nothing
node --env-file=triage.env connect/triage.js run my-incident.csv
```

- **Read-only by default.** Applying needs `--apply` and the environment name typed at a terminal. It respects change requests and writes an undo record.
- **Any stack:** a [SQL export](connect/integrations/export-incident.sql), drop-in recorders for [Node.js](connect/integrations/collector.js) and [Python](connect/integrations/collector.py), or any CSV or JSON.
- **Real segment rules:** nested ALL/ANY/NONE and the usual operators. The matcher agreed with a real Flagsmith in all 95 checks (19 segment setups, 5 users); what it cannot decide, such as percentage splits, it skips and says so.
- **Honest about causes:** it checks who a change reaches, not that the flag is to blame. On 8 other incidents the model got 7 right and the rules 6; the tool warns when a suspect is unconfirmed.

**Full guide, safety rules, measurements and limits: [`connect/README.md`](connect/README.md).** Tested against self-hosted Flagsmith 2.295.2; not against hosted Flagsmith.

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
| Let an AI agent do the legwork | Flagsmith API and CLI as read-only tools | `flagsmith eval`, `segment list`, `flag update` | [Agent](#track-02-the-incident-agent), [Skill](#track-04-the-agent-skill) |
| Keep the team informed after the fix | **Feature Health** | `POST /api/v1/feature-health/{secret}`; `GET …/feature-health/events/` | Incident report; the flag's **Health** tab in Flagsmith |
| Ask "what changed?" and "what is already known to be broken?" | Flag change times, Feature Health, audit log where the plan shows it | `GET …/featurestates/`; `GET /api/v1/audit/` | [Tool for your own project](connect/README.md#what-flagsmith-already-knows) |
| Look up real users without storing them | Transient identities | `POST /api/v1/identities/` with `"transient": true` | Tool for your own project |

The **Flagsmith** tab in the control room lists the API calls that were actually made for each change.

When Flagsmith verifies an incident is over, the app marks the faulty flag **unhealthy** with the reason, because the release is still broken for that group. A new run clears it.

<img src="docs/screenshots/flagsmith-feature-health.png" alt="Flagsmith's own Health tab for oxygen_filter_v2, showing the unhealthy event Ship Happens recorded: incident mitigated, release still broken" width="100%">

<details>
<summary>Flagsmith features we looked at and do not use, and why</summary>

From Flagsmith's documentation unless we say we tested it.

| Feature | Why not |
|---|---|
| Change requests, scheduled flags | Documented as paid plans. The tool detects an environment that requires change requests and will not write around it |
| Stale flag detection | Documented as paid plans |
| Release pipelines | Documented as a closed beta |
| Audit log as a main signal | On our free self-hosted instance the API returned no entries. The tool uses it when entries come back |
| Official MCP server | A good fit for AI assistants; not integrated or tested here |
| Feature Versioning writes | Needs a different write API; the tool stays read-only there |

</details>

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

**The same engine as an online store:** a 3D checkout pipeline (search, cart, payments, email).

<img src="docs/media/checkout-dark.jpg" alt="The Checkout Meltdown: a 3D checkout pipeline with a search station, shopping cart, card terminal and envelope, above the customer list">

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
| Tests (needs the stack running, Node 22+) | `npm test`: 101 tests, including live Flagsmith tests of the app and of the tool on a separate project |
| Experiment data from simulated players | `node scripts/simulate-players.js 240`, then <http://localhost:3000/experiment.html> |

Everything is bound to `127.0.0.1`. See [`SECURITY.md`](SECURITY.md).

### Optional: connect an AI model

**Nothing needs a model.** Without one, the incident agent uses fixed rules and Shippy answers from its notes.

To use one, start **Ollama**, **LM Studio** or a **llama.cpp** server on your machine, open **AI model** in the app's side bar, and pick any model it offers. No model name is built into the app. The incident agent needs a model that supports **tool calling**; the window says which Ollama models do. For example, with Ollama:

```bash
ollama pull <a model that supports tool calling>    # then press Refresh in the AI model window
```

The app looks for local servers only at fixed addresses on your machine, and the browser can only choose among what it finds. For **any other OpenAI-compatible server**, set `AGENT_BASE_URL` (and `AGENT_API_KEY`) in `.env` and run `docker compose up -d`; `AGENT_MODEL` sets a default (see [`.env.example`](.env.example)). A server that is not on your machine receives the scenario's identity traits and error texts, so use test data only. On Linux, a local model server must listen on an address the container can reach.

## Using it

Start with the **walkthrough** (untimed, with a next-step guide). The **Flight Manual** (side bar, or `?`) is the in-app help: a floating book with a front and back cover. **Grab a page and pull it across**: it curls like paper and falls back if you let go early. It has blueprint plates with live 3D models, diagrams of how Flagsmith decides a flag and how the agent is kept safe, tickable checklists and non-normal procedures.

<img src="docs/media/flight-manual.gif" alt="The Flight Manual in use: the front cover is pulled open, pages curl as they are dragged across, and a tab jumps to the diagram of how Flagsmith decides a flag" width="100%">

<sub>Recorded in the app: pages are pulled across with the mouse.</sub>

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

Interface: a one-screen dashboard on desktop (tabs on a phone), collapsible rail and panels, light and dark themes, 3D views (a vessel, and a checkout pipeline for the store) drawn in plain WebGL with no libraries: models built in code, reflections, bevelled edges and soft shadows, and keyboard shortcuts (`A` agent, `H` hint, `[` `]` panels, `?` flight manual). If you change nothing, a failing system reaches 0% when the timer ends.

## Shippy, the helper bot

<img src="docs/media/shippy.gif" align="right" width="340" alt="Shippy answering what to do next and who is failing, refusing to give the answer away, then getting dizzy after being poked too often">

Press **Shippy** in the header. **It works with no AI model:**

- **Knows the app:** notes on the app, how it uses Flagsmith and the own-project tool, with a local search that forgives typos, offers **"Did you mean?"** when unsure, and says so when it does not know.
- **Reads your screen:** "what now?", "who is failing?", "what are the errors?", "why is Varga failing?", "compare Varga and Okafor", "what does this flag do?", segment rules and the log.
- **Follows the conversation:** "why is she failing?", "what does it do?", "tell me more". It forgets names when you change incident.
- **Does things:** slash commands (`/help`), autocomplete, a **guided tour** of the screen, and navigation ("dark mode", "open the manual", "start the oxygen scenario", "connect ollama").
- **Has feelings:** about fifteen expressions of its own (listening, thinking, curious, confused, refusing, alert, celebrating, sad, dozing, dizzy if you keep poking it), reactions to what happens in the incident with an optional speech bubble, answers as cards, a welcome menu and a wider view. Reduced motion holds it still.
- **Never changes a flag and never solves the incident for you.** Everything it can do is on a fixed list in `main.js`, and a test checks nothing outside that list is offered.

**With a model chosen**, the model rewords the matching notes. It is not called for screen answers, refusals or questions no note covers. A model can still word things wrongly (in testing, one swapped "segment" for "flag"), so each answer says where it came from and a reworded one has **Show the exact note**.

Brain: [`public/js/shippy-brain.js`](public/js/shippy-brain.js). Face: [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar) (MIT).

<br clear="right">

## The four tracks

| Track | What to look at | Honest scope |
|---|---|---|
| **03 Build on open-source Flagsmith** | Self-hosted stack in one command, scenario engine you can extend with JSON, control room, tests, CI | One shared run per scenario; no sign-in. A local training tool |
| **02 AI agents and feature flags** | [Incident agent](#track-02-the-incident-agent): your own model investigates through read-only Flagsmith tools, code checks the blast radius, a human approves. Also works on [your own project](#use-it-on-your-own-project) | Measured with one small local model on small incidents we wrote. Without a model it falls back to fixed rules |
| **01 Test something real** | A real Flagsmith experiment with a hypothesis, a flag, event metrics and Flagsmith's own results | Traffic is **simulated**, with success rates set in a script |
| **04 Flagsmith agent skills** | [`flagsmith-incident-triage`](skill/flagsmith-incident-triage/SKILL.md) | Tested on the scenarios here, local only |

### Track 02: the incident agent

It does the slow part of an incident: working out which group is affected and which of several recent releases explains it.

```mermaid
flowchart LR
  M[Model, any OpenAI-compatible server] -- read-only tool calls --> F[(Flagsmith evaluations,<br>segments, release notes)]
  F --> M
  M -- proposes one override --> G{Code check:<br>exactly the affected group?}
  G -- no, with the reason --> M
  G -- yes --> H([Human approves]) --> A[Apply, then verify in Flagsmith]
```

- **The model investigates.** It gets the identities, their traits and their error reports, and calls `list_segments`, `list_flags` and `evaluate_identity`. It ends with `propose_override` or `no_safe_change`.
- **Code checks the proposal** before anyone sees it: the segment must match **all** affected identities and **no** healthy ones, and the flag must be on for all of them. A rejection goes back to the model with the reason. The check cannot tell whether that flag really causes the errors; applying and re-evaluating does.
- **A human approves.** The model has no tool that writes. The approval is single-use and bound to that exact change. If the errors continue, the agent asks to roll back and tries the next suspect.
- **It degrades safely.** After a few calls it is asked to decide. If the model is unreachable, too slow or still does not finish in 8 calls, a rule-based agent investigates instead, and the app says so. It matches segments exactly, then matches error words to release notes.

```bash
node scripts/incident-agent.js oxygen-crisis --start     # asks y/N before changing anything
node scripts/incident-agent.js oxygen-crisis --start --rules
node scripts/eval-agent.js --repeat 3                    # measures the agent; approves its own changes, local stack only
```

**Measured** with `qwen3.5:4b` on an NVIDIA RTX 2060 SUPER (8 GB). Each proposal was applied and judged by what Flagsmith then evaluated:

| Final version, 3 rounds over all six causes of the two timed scenarios | Result |
|---|---|
| 18 incidents | **18 solved by the first proposal**, all graded as the targeted fix |
| Average per incident | 5.3 model calls, about 7,400 tokens, 14 seconds |

Read this with care. Earlier versions did worse: the first solved 5 of 6 with the model (the rules took over on the sixth), one version gave up on one cause in every round, and one run was graded "mitigated with collateral" for a reason we did not find. We changed the instructions and the turn limit after seeing failures, so these causes are not unseen test cases. Repeats at temperature 0 are not independent. The code check leaves the model little room on *which segment*, so its real judgement is *which flag*, and on [eight other incidents](connect/README.md#how-far-to-trust-the-suspect) it got one wrong. The first call after loading the model took about two minutes, so the app starts loading it when a scenario starts. Code: [`server/llm-agent.js`](server/llm-agent.js), [`server/agent.js`](server/agent.js). Neither sees the scenario's answer.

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

**Measured run of the current version**, from a bare incident report to a verified fix ([full record](docs/agent-run/run-2026-11-29.md)):

| Stage | Who | CLI calls | Total tokens |
|---|---|---|---|
| Find the flag and segment, propose, stop | Claude Code subagent that could read only the skill | 7 | 43,966 (includes the agent's setup and reading the skill) |
| Apply after the engineer's explicit yes, verify | The session the engineer talks to | 4 | not separately measurable |

Result: incident resolved, and the training app's own check found no unaffected user who lost the feature. One run on one of our scenarios. A run with the previous wording needed 15 calls and 47,865 tokens to reach the proposal, which led to the added "find the feature" step; the two runs are not a controlled comparison.

```bash
# CLI credentials are minted inside the container (never served over HTTP) and rotate on each call
AUTO_APPROVE=1 skill/flagsmith-incident-triage/scripts/demo-run.sh
# scripted full workflow: 7 CLI calls, 1,100 to 1,400 characters of CLI output, incident resolved
```

An older full run, including a rollback, made with an earlier version of the skill, is in [`docs/agent-run/transcript.md`](docs/agent-run/transcript.md).

## Add your own scenario

Scenarios are plain JSON in [`missions/`](missions/). Add one and it is provisioned into Flagsmith (flags, segments, an environment, identities). Provisioning is idempotent and doubles as reset.

```jsonc
{ "features":  [{ "name": "checkout_v3", "enabled": true, "description": "release note" }],
  "segments":  [{ "name": "old-app", "conditions": [{ "property": "app_version", "operator": "LESS_THAN", "value": "4.2" }] }],
  "population":[{ "id": "cust_04", "traits": { "app_version": 3.9 } }],
  "failures":  [{ "feature": "checkout_v3", "whenEnabled": true, "identity": { "trait": "app_version", "op": "lt", "value": 4.2 }, "effect": "Payment declined." }],
  "variants":  [ /* optional: other root causes over the same flags, segments and users */ ] }
```

A scenario needs `id`, `title`, `ship`, `timeLimitSec`, `systems`, `features`, `segments`, `population`, `failures`, `benefits`, `solution` (a segment, a feature and `enabled`) and `debrief` (texts for `S`, `B` and `F`); the sketch above shows only the parts that define the incident. Optional: `briefing`, `hints`, `order`, `practice`, `realWorld` and `takeaway`. See [`checkout-meltdown.json`](missions/checkout-meltdown.json) for a complete example.

## Tests, security, supply chain

- `npm test`: Flagsmith-driven outcomes, every root cause, the agent on every cause, grading, validation, the generator's self-check, the experiment, and attacks on the security controls. [CI](.github/workflows/ci.yml) also runs the skill's workflow.
- Hardening ([`SECURITY.md`](SECURITY.md)): server-issued single-use approvals, a Host allow-list against DNS rebinding, no HTTP endpoint that returns a credential, strict CSP, input validation, body and rate limits, a non-root read-only container and loopback-only ports.
- No npm runtime dependencies. Vendored fonts and pinned images are listed in [`THIRD_PARTY.md`](THIRD_PARTY.md).

```
connect/    the same triage for your own Flagsmith: CLI, segment matcher, recorders, SQL export
server/     Flagsmith client, scenario engine, incident agent (model and rules), model discovery, generator, experiment, approvals, HTTP
missions/   scenarios
public/     dashboard, 3D views, guide, icons, themes (ES modules, CSS, WebGL)
skill/      the Agent Skill and its demo script
scripts/    incident agent CLI, simulated players, checks, screenshot recorder; scripts/trailer builds the narrated demo video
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

The web app is a local training tool: no sign-in, one shared run per scenario, no shared hosted demo. Real projects use the [command-line tool](connect/README.md), which has [its own limits](connect/README.md#limits). "Approval" is a single-use ticket bound to one action, not proof of a person's identity. The blast-radius figure is a local estimate; Flagsmith decides the real outcome. The incident generator is template-driven. The agent uses a language model only if you configure one, and its results above come from one small model on small scenarios we wrote. Experiment traffic is simulated. Tested in Microsoft Edge on Windows, including a phone-sized window, not on a physical phone or other browsers.

## About the author

**Akash Tiwari** designed and built Ship Happens, with AI coding assistance.

[![GitHub](https://img.shields.io/badge/GitHub-Akshtale-181717?logo=github&logoColor=white)](https://github.com/Akshtale)
[![X](https://img.shields.io/badge/X-@akshtale-000000?logo=x&logoColor=white)](https://x.com/akshtale)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-akshtale-0A66C2)](https://www.linkedin.com/in/akshtale)

Feedback, bug reports and new scenario ideas are welcome: [open an issue](https://github.com/Akshtale/Ship-Happens/issues).

## License

MIT. See [`LICENSE`](LICENSE). Third-party components are listed in [`THIRD_PARTY.md`](THIRD_PARTY.md).
