<p align="center"><img src="public/assets/brand/logo/ship-happens-lockup-light.svg" alt="SHIP HAPPENS" width="360"></p>

# SHIP HAPPENS

**The first release you'll have to survive.**
An incident-response escape room where every disaster is a real feature-flag problem, running on **self-hosted [Flagsmith](https://github.com/Flagsmith/flagsmith)**.

A new feature shipped. It works for most people. For a specific group it is killing the ship (or the checkout, or the stream). You get the Flagsmith console, a clock and an approval gate. Find the segment, ship the smallest fix, and the simulation only recovers if **Flagsmith itself** says every identity is healthy.

> Built for the WeMakeDevs × Flagsmith *Toggle Wars* hackathon. Primary target: **Track 03** (build on open-source Flagsmith). Also enters Track 01 (experiment), Track 02 (deterministic Chaos Director and agent-compatible CLI tooling, **not** an LLM agent) and Track 04 (agent skill). See [what each track covers, honestly](#tracks--what-is-and-is-not-claimed).

| | |
|---|---|
| ▶ **Demo trailer** | 2:05, built from real captures: dialogue [`docs/trailer/VOICEOVER.txt`](docs/trailer/VOICEOVER.txt), cue sheet [`docs/trailer/CUE_SHEET.md`](docs/trailer/CUE_SHEET.md). Rebuild with `scripts/trailer/` (see below) |
| 🧪 **Flagsmith experiment screenshots** | [`docs/screenshots/`](docs/screenshots) (taken from the real Flagsmith dashboard) |
| ✅ **Tests** | 44 tests: 33 end-to-end against live Flagsmith + 11 unit (`npm test`) |

## Run it (one command)

Requires Docker with Compose. Nothing else: the app has **zero npm dependencies**.

```bash
git clone https://github.com/Akshtale/Ship-Happens.git && cd Ship-Happens
docker compose up -d --build     # Postgres + Flagsmith 2.295.2 + the game bridge
```

First boot takes about a minute while Flagsmith migrates (we measured ~60 s from a clean clone). Then:

- Game: <http://localhost:3000>
- Flagsmith dashboard (watch your changes land): <http://localhost:8000> — `captain@ship.happens` / `Str0ng-Passw0rd!` (demo-only; override via `.env`, see [`.env.example`](.env.example))
- Tests: `npm test` (needs the stack running)
- Fill the experiment with simulated players (about a minute): `node scripts/simulate-players.js 240`, then open <http://localhost:3000/experiment.html>

Everything is bound to `127.0.0.1`. See [`SECURITY.md`](SECURITY.md).

## How it works, and why it is not a themed dashboard

The simulated world has **no hard-coded outcomes**. For every crew member the bridge calls Flagsmith's identity-evaluation API (`POST /api/v1/identities/` with their traits) and applies the mission's failure rules to *what Flagsmith returned*. Your fix is a real Admin-API write; the grade comes from re-evaluating every identity afterwards.

```
 player ──approve──▶ bridge ──Admin API──▶ Flagsmith (self-hosted)
                       ▲                        │
                       └── identity evaluation ◀┘   → everyone healthy? → verdict
```

What you practise for real: reading **segment rules**, understanding **why an identity got a flag state** (`STATIC` vs `TARGETING_MATCH; segment=…`), **segment overrides vs global rollbacks**, and **blast radius**.

| Fix | Result |
|---|---|
| Segment override on the culprit segment | Grade **S**: the upgrade stays on for everyone who can use it |
| Global rollback | Grade **B**: crew saved, but you threw away a working feature |
| Nothing / wrong segment | The ship is lost |

Extras: **blast-radius preview** before you approve (clearly labelled an *estimate*; Flagsmith decides the real outcome), **progressive hints** that cost points, a **postmortem generated from the audit log**, keyboard shortcuts, sound toggle, reduced-motion support, and a mobile layout.

## Why the surgical fix matters (real output)

`node scripts/compare-paths.js` runs the same incident twice against live Flagsmith. Every outcome is verified by re-evaluating each identity:

| Path | Grade | Score | Healthy users who lost the upgrade |
|---|---|---|---|
| Global rollback | **B** | 579 | 7 |
| Targeted segment override | **S** | 999 | 0 |

(`oxygen-crisis`; `checkout-meltdown` gives B/819/3 vs S/999/0. Scores vary slightly with elapsed time.) The grade also drops if you needlessly change an unrelated flag.

After a mission, **Flight recorder** in the debrief downloads a JSON incident record (initial and final Flagsmith evaluations, the audited change, the verified result). It is not cryptographically signed.

## Reusable scenario engine

Missions are plain JSON in [`missions/`](missions/). Drop one in and it is provisioned into Flagsmith automatically (features, segments, a dedicated environment, identities). Provisioning is idempotent and doubles as *reset*.

```jsonc
{ "features":  [{ "name": "checkout_v3", "enabled": true }],
  "segments":  [{ "name": "old-app", "conditions": [{ "property": "app_version", "operator": "LESS_THAN", "value": "4.2" }] }],
  "population":[{ "id": "cust_04", "traits": { "app_version": 3.9 } }],
  "failures":  [{ "feature": "checkout_v3", "whenEnabled": true, "identity": { "trait": "app_version", "op": "lt", "value": 4.2 }, "effect": "Payment declined." }] }
```

Included: **The Oxygen Crisis** (spaceship) and **The Checkout Meltdown** (no spaceship: same engine, proving it is a training framework). Everything runs in an isolated training project with synthetic identities and never touches real flags.

## Tracks: what is, and is not, claimed

| Track | What we built | Honest scope |
|---|---|---|
| **03 Build on OSS Flagsmith** (primary) | Self-hosted stack via Docker Compose, scenario engine, control-room UI, container-only CLI credential bootstrap, tests, CI | One shared run per mission; no auth. This is a local trainer |
| **01 Test something real** | A real Flagsmith experiment (below) with screenshots from Flagsmith's own dashboard | **Traffic is simulated bots** with conversion rates *we programmed*. It proves the pipeline, not a finding about humans. Real players are tagged separately |
| **04 Agent skills** | [`skill/flagsmith-incident-triage`](skill/flagsmith-incident-triage/SKILL.md): CLI-only triage with an approval gate and verification | The token figure from our script is a **proxy** (see below). The form needs the real count from *your* agent run |
| **02 AI agents** | The Chaos Director + CLI skill as agent-compatible tooling | **Honest positioning:** the track asks for an agent or tool that works with Flagsmith for you, and does not require an LLM. The Director is deterministic and template-driven (**not an LLM, not autonomous AI**): it proposes → waits for human approval → provisions in Flagsmith → proves the mission solvable. A weaker entry than a demonstrated LLM agent |

### Track 01: the experiment, end to end

Flagsmith's own experimentation (enabled with `EXPERIMENTATION_ENABLED=True`, events stored in Flagsmith's PostgreSQL) does all of this; our bridge is just the server-side SDK:

1. **Multivariate flag** `briefing_style` (`control` / `coach`, 50/50). The `coach` variant shows a step-by-step overlay; control shows nothing.
2. Flagsmith evaluates the player's identity and returns the variant; the bridge sends `$flag_exposure` to `POST /api/v1/events`.
3. Conversion events (`diagnosed` = inspected a genuinely failing crew member, `resolved`) are sent the same way.
4. **Flagsmith computes** lift, credible interval and win probability. Nothing statistical is computed by this repo.

On our clean-clone run (240 simulated bots): *diagnosed* control 52/117 vs coach 77/124, and Flagsmith reported a **+39.7% lift** for `coach` (credible interval 5% to 74%, 98.8% probability of being best). Those rates follow the probabilities we put in the bots ([`scripts/simulate-players.js`](scripts/simulate-players.js)), so **do not read it as evidence about real players.** The in-app page <http://localhost:3000/experiment.html> says so too.

Regenerate the screenshots with `STUB_FLAGSMITH_UI_FLAGS=1 NODE_PATH=$(npm root -g) node scripts/capture-flagsmith-screenshots.js` (the stub is needed only if the machine cannot reach flagsmith.com, see feedback).

### Track 04: the agent skill

[`SKILL.md`](skill/flagsmith-incident-triage/SKILL.md) teaches a coding agent to: scope the feature → compare an affected and a healthy identity with `flagsmith eval --identity --trait` → read the segment rule → **propose, then stop for human approval** → `flagsmith flag update … --disable --segment … --yes` → verify by real evaluation → report with a rollback command. Output is filtered with `--jq` to save tokens. The CLI itself refuses non-interactive writes without `--yes`, which the skill only adds after approval.

```bash
# CLI credentials are minted inside the container (never served over HTTP) and rotate on each call:
#   eval "$(docker compose exec -T bridge node server/cli-env.js oxygen-crisis)"
AUTO_APPROVE=1 skill/flagsmith-incident-triage/scripts/demo-run.sh
# clean-clone measurement: 8 CLI calls, ~800 chars of CLI output, game verdict: resolved S
```

~800 chars ÷ 4 ≈ 200 is a **proxy**, not a model token count. For the submission form, run your own agent with the skill and record the count it reports, together with the agent and model.

**Real agent run (Claude Code, human approval):** [`docs/agent-run/transcript.md`](docs/agent-run/transcript.md) records the skill driven by a real coding agent that investigated, **stopped for an interactive human approval of the exact command**, applied, verified by evaluation (game: resolved, S) and executed the rollback. **Token count: not measured**, since the agent cannot read its own usage. The CLI-output-chars figure above is only a proxy.

### Chaos Director

The `🎲 Chaos Director` card generates a **new** incident from seeded templates (warp drive, streaming, banking). It shows exactly what it will create, waits for approval, provisions it in Flagsmith, then **proves the mission is solvable**: it starts broken, and applying the surgical fix itself must yield grade S, otherwise the mission is discarded. Every approved incident adds a few decoy features to the shared training project.

## The demo trailer

The 2:05 trailer is not edited by hand. Every shot is captured from the running app or the real Flagsmith dashboard by [`scripts/trailer/make-trailer.js`](scripts/trailer/make-trailer.js) (Playwright, 1080p/30fps). Each take is trimmed to the exact frame; nothing on screen is a mock-up: counts, grades and evaluations are read from the app, and the side-by-side panels are the app's own rendered inspectors.

Three characters share the dialogue (MISSION CONTROL, SHIP COMPUTER, THE ENGINEER); every technical line is checked against what the app does, and two lines of the originally supplied script were corrected because they overstated it (see the header of [`docs/trailer/VOICEOVER.txt`](docs/trailer/VOICEOVER.txt)).

```bash
NODE_PATH=$(npm root -g) STUB_FLAGSMITH_UI_FLAGS=1 node scripts/trailer/make-trailer.js   # picture: all takes -> docs/trailer/build/ (git-ignored)
python3 scripts/trailer/synth-audio.py                                                    # original music bed + SFX (no samples, no licences)
python3 scripts/trailer/make-voices.py --engine kokoro                                    # or --engine elevenlabs: one file per dialogue line (run on your machine)
node scripts/trailer/mix-audio.js                                                         # duck, master to -14 LUFS, build clean + captioned cuts and the SRT
node scripts/trailer/make-docs.js                                                         # dialogue script + cue sheet
```

Without voice files the mixer still produces a music-and-SFX cut, lists exactly which lines are missing, writes an *estimated* SRT, and refuses to burn captions that would be timed to guesses. `make-voices.py` was written against Kokoro's and ElevenLabs' documented APIs but could not be run where the trailer was built, so it is untested.

## Tests, security, supply chain

- `npm test`: 44 tests: Flagsmith-driven outcomes, grading, validation, hints, Director self-check, postmortem, experiment assignment and variant key, plus the security regressions below. CI: [`.github/workflows/ci.yml`](.github/workflows/ci.yml).
- Hardening (details and history in [`SECURITY.md`](SECURITY.md)): **server-issued single-use approvals** (the applied action is the stored one), **Host allow-list against DNS rebinding**, **no HTTP endpoint returns a credential** (master keys are minted by `docker compose exec … cli-env.js` and rotated), strict CSP, whitelist validation, body and rate limits, non-root read-only container, loopback-only ports. An earlier revision had a master-key endpoint and a client-asserted approval flag; a security review caught it and both were removed, with tests that attack them.
- Zero npm runtime dependencies; vendored OFL fonts and pinned images are listed in [`THIRD_PARTY.md`](THIRD_PARTY.md). Dependabot watches the images.

## Layout

```
docker-compose.yml        Postgres + flagsmith/flagsmith:2.295.2 + bridge
server/                   flagsmith client, engine, director, experiment, approvals, validation, HTTP, cli-env
missions/*.json           scenarios
public/                   control-room UI (ES modules, vanilla CSS/SVG, vendored fonts)
skill/                    Agent Skill + runnable demo
scripts/                  simulate-players, compare-paths, verify-reset, capture screenshots, trailer/ (picture + audio pipeline)
test/                     e2e (real Flagsmith state, security regressions) and unit tests
docs/                     Flagsmith experiment screenshots, trailer dialogue + cue sheet
```

## Flagsmith feedback gathered while building

Things that cost us time, in case they help the team:

- **`EXPERIMENTATION_ENABLED` is off by default**, and the first call just returns a bare 403. Discoverable only by reading the permission class.
- **Multivariate option `key` matters, silently.** Without a `key`, results exist but the UI shows `Variant_1` with no data, because `$flag_exposure.value` is matched against `key`, not `string_value`. A validation warning or auto-derived key would save an hour.
- **`PATCH /projects/{p}/features/{f}/mv-options/{id}/` returns 500** (`KeyError: 'feature'` in the serializer's `validate`) on 2.295.2. `PUT` works.
- Self-hosted **free plan is capped at one project** (hard-coded; `MAX_PROJECTS_IN_FREE_PLAN` does not lift it), so each mission is an *environment* of one project.
- **Trait typing gotcha (root-caused):** Flagsmith coerces a segment condition's value to the *trait's* JSON type, so trait `4` (int) or `"4"` (string) never matches `LESS_THAN 4.2` (`int("4.2")` fails) while `4.0` (float) or `"4.0"` does. `JSON.stringify(4.0)` is `4`, so any JS client hits this with version-like numbers. We reproduced it in isolation and fixed our client to serialise such traits as floats ([`serializeIdentity`](server/flagsmith.js), unit-tested; a mutation check confirms the checkout mission fails without it). Documenting this coercion, or falling back to numeric comparison, would help SDK users.
- **The dashboard shows a "Maintenance" page if `flagsmith.com` is unreachable**, because it fetches its own UI flags from there. Surprising for an air-gapped self-hosted install.
- The CLI needs an organisation **Master API key** (`FLAGSMITH_API_KEY_<host>`) when no OS keychain exists. Clear message, easy to miss. `flagsmith eval --identity --trait` is a superb what-if tool; a `--dry-run` for `flag update` would complete the story.
- The `flagsmith/flagsmith` image has Python but no `wget`/`curl`, which matters for Compose health checks.
- Segment-override creation takes two Admin API calls (feature-segment, then feature-state), and listing overrides requires a `feature` filter.

## Known limitations

2D control room (no 3D); the "approval" is a UI-confirmed, single-use, action-bound ticket issued by the server, **not** independent authentication of a person (this is a localhost trainer); reset restores enabled state, values, segment overrides, identity overrides and segment rules (checked live by `scripts/verify-reset.js`); generated Director incidents persist only if `missions/` is writable (the response says so); the blast-radius figure is a local estimate and Flagsmith verifies the real outcome; one shared run per mission and no authentication (a local trainer, not a service); no hosted demo (Docker only); the Director is template-driven; the experiment's traffic is simulated.

MIT licensed.
