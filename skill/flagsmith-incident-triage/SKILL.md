---
name: flagsmith-incident-triage
description: Diagnose and surgically mitigate a feature-flag incident using ONLY the Flagsmith CLI. Use when a feature "works for most users but breaks for some", when asked to roll back / disable a flag for a group of users, or when asked why one user sees a different flag state than another. Finds the root-cause segment, proposes the smallest-blast-radius override, REQUIRES human approval, applies it, verifies via real evaluation, and records the rollback command.
---

# Flagsmith incident triage (CLI-only, approval-gated)

Goal: restore service with the **smallest blast radius**, prove it worked, and leave a rollback.
Prefer a **segment override** over a global disable. Never change anything without explicit human approval.

## Setup (once)
Needs the `flagsmith` CLI (`npm i -g @flagsmith/cli`). For the SHIP HAPPENS demo, get credentials with `eval "$(docker compose exec -T bridge node server/cli-env.js <mission>)"` (minted inside the container, rotated per call). The CLI needs these env vars (`FLAGSMITH_API_URL`,
`FLAGSMITH_API_KEY_<host>`, `FLAGSMITH_PROJECT`, `FLAGSMITH_ENVIRONMENT`). Always use `--no-input`.
Always filter output with `--jq` — raw JSON wastes tokens.

## Workflow

1. **Scope the feature** (1 call, compact):
   `flagsmith flag get <feature> --jq '{enabled,segment_overrides,value}'`
2. **Compare an affected vs an unaffected identity** (what the SDK really resolves):
   `flagsmith eval <feature> --identity <affected-id> --trait k=v --jq '{enabled,reason}'`
   `flagsmith eval <feature> --identity <healthy-id>  --trait k=v --jq '{enabled,reason}'`
   `reason: STATIC` = global default; `TARGETING_MATCH; segment=X` = a segment decided it.
3. **Find what the affected users share.** List segments, then read the candidate rule:
   `flagsmith segment list --jq '[.[]|{name,id}]'`
   `flagsmith segment get <segment> --jq '.rules.rules[].conditions'`
   A segment is the root cause only if its rule matches the affected identity's traits and NOT the healthy one's.
   Separate **verified** facts (CLI output) from **assumptions** (say which is which).
4. **Propose, then STOP.** Print exactly this and wait for a human "yes":
   ```
   PROPOSED CHANGE (blast radius: only segment <segment>)
   flagsmith flag update <feature> --disable --segment <segment> --yes
   ROLLBACK: flagsmith flag delete <feature> --segment <segment> --yes
   ```
   If no segment explains it, say so and propose nothing. A global `flag disable` is the last resort — call out the collateral.
5. **Apply** only after approval: `flagsmith flag update <feature> --disable --segment <segment> --yes`
   (Without a TTY the CLI refuses writes unless `--yes` is passed — add `--yes` ONLY after the human approved; it is the CLI-level confirmation gate.)
6. **Verify with real evaluation, never assumption.** Re-run step 2 for both identities. Success =
   affected: `enabled:false`, reason `TARGETING_MATCH; segment=<segment>`; healthy: `enabled:true` with no segment match (reason `STATIC`/`DEFAULT`).
   If not, run the rollback command and report failure.
7. **Report** in 5 lines: root cause, command applied, verification output, rollback command, anything unverified.

## Safety rules
- Production environments: refuse to apply; hand the exact commands to a human instead.
- One change at a time; verify before the next.
- Never edit a segment's rules to "fix" an incident without separate approval — an override is reversible, a rule edit changes who matches.
