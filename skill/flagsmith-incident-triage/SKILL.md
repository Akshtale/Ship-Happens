---
name: flagsmith-incident-triage
description: Diagnose and surgically mitigate a feature-flag incident using ONLY the Flagsmith CLI. Use when a feature "works for most users but breaks for some", when asked to roll back or disable a flag for a group of users, or when asked why one user sees a different flag state than another. Finds the root-cause segment, proposes the smallest-blast-radius override, REQUIRES human approval, applies it, verifies via real evaluation, and records the rollback command.
---

# Flagsmith incident triage (CLI-only, approval-gated)

Goal: restore service with the **smallest blast radius**, prove it worked, and leave a rollback.
Prefer a **segment override** over a global disable. Never change anything without explicit human approval.

## Setup (once)
- CLI: `npx --yes @flagsmith/cli@2.0.0` (pinned), written as `flagsmith` below.
- Environment variables: `FLAGSMITH_API_URL`, `FLAGSMITH_SDK_API_URL`, `FLAGSMITH_API_KEY_<host>`, `FLAGSMITH_PROJECT`, `FLAGSMITH_ENVIRONMENT`, and `FLAGSMITH_NO_INPUT=1` (so no command can prompt).
- If your shell does not keep state between calls, set them again in each call.
- For the SHIP HAPPENS demo: `eval "$(docker compose exec -T bridge node server/cli-env.js <mission>)"` sets all of them (the key is minted inside the container and rotated per call). Never print the key.
- Always filter with `--jq`. Raw JSON wastes tokens.

## Workflow

0. **Check where you are:** `flagsmith environment get "$FLAGSMITH_ENVIRONMENT" --jq .name`
   If the name or the user says this is production, investigate and propose only. Hand the commands to a human. If you cannot tell, ask.

1. **Scope the feature:** `flagsmith flag get <feature> --jq '{enabled,segment_overrides,value}'`
   `segment_overrides` is a **count**.

2. **Compare an affected and a healthy identity** (what the SDK really resolves):
   `flagsmith eval <feature> --identity <affected-id> --trait k=v --jq '{enabled,reason}'`
   `flagsmith eval <feature> --identity <healthy-id>  --trait k=v --jq '{enabled,reason}'`
   `STATIC` = environment default; `TARGETING_MATCH; segment=X` = a segment decided it.
   **Both being `STATIC` is normal** when a bad release is on for everyone. It does not rule anything out: go on to step 3.

3. **Read every segment rule in one call** and match them against both identities' traits:
   `flagsmith segment list --jq '[.[]|"\(.name) = \(.rules.type)[\([.rules.rules[]|"\(.type)(\([.conditions[]|"\(.property) \(.operator) \(.value)"]|join(", ")))"]|join(" "))]"]'`
   Read the types: `ALL` and `ANY` combine conditions; `NONE` **inverts** them.
   A candidate must match the affected identity and NOT the healthy one. If several segments qualify, test more identities or say that the evidence cannot separate them. If none qualifies, **propose nothing**.
   Before proposing, check for an override you would overwrite: `flagsmith flag get <feature> --segment <segment> --jq '{enabled}'` (an error saying there is no override is the normal case).

4. **Propose, then STOP.** Print exactly this and wait for a human "yes":
   ```
   PROPOSED CHANGE (blast radius: everyone matching <segment>: <rule>; member count unknown unless you checked)
   flagsmith flag update <feature> --disable --segment <segment> --yes
   ROLLBACK: flagsmith flag delete <feature> --segment <segment> --yes
   ```
   If step 3 found an existing override, the rollback is to restore its previous state with `flag update`, not to delete it.
   List separately what you **verified** (CLI output) and what you **assume** (for example that this flag causes the symptom).
   A global `flag disable` is the last resort: name the users who would lose the feature.

5. **Apply** only after approval: `flagsmith flag update <feature> --disable --segment <segment> --yes`
   Without a terminal the CLI refuses writes unless `--yes` is passed. Add it ONLY after the human approved.

6. **Verify by real evaluation, never assumption.** Repeat step 2. Success means: affected is `enabled:false` with `TARGETING_MATCH; segment=<segment>`, and healthy is `enabled:true` with no segment match (`STATIC` or `DEFAULT`).
   If not, say so, ask to run the rollback, and report the failure.

7. **Report** in 5 lines: root cause, command applied, verification output, rollback command, anything unverified.

## Safety rules
- Production: never apply. Hand the exact commands to a human.
- One change at a time; verify before the next.
- Never edit a segment's rules to "fix" an incident without separate approval: an override is reversible, a rule edit changes who matches.
- An approval covers one command. A different command needs a new approval.
