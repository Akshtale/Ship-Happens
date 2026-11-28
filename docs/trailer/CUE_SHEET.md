# Trailer cue sheet (v2)

Total 02:04.9 (124.9s) · 1920×1080 · 30 fps · 21 takes · 23 dialogue lines · 22 SFX cues.

Picture is captured from the running app and the real Flagsmith dashboard. Music and SFX are synthesized (original, no licences). Dialogue is generated separately.

| Time | Take | Beat | Dialogue | SFX (name@seconds into take) | What is on screen / truth note |
|---|---|---|---|---|---|
| 00:00.0–00:02.5 | `01a-hook` | HOOK | **MISSION CONTROL**: Mayday. Five crew members are losing oxygen. | ping@0, static@0.25 | Oversized graphic; the numbers are read from the live mission state, not typed. |
| 00:02.5–00:05.0 | `01-cold` | HOOK | — | ping@0.1 | Real app; the take waits until the app itself reports oxygen CRITICAL. |
| 00:05.0–00:11.0 | `02-twist` | HOOK | **SHIP COMPUTER**: Good news. It is not a hardware failure.<br>**THE ENGINEER**: Then what is it?<br>**SHIP COMPUTER**: A feature flag. | tick@0.8, bass@4.8 | Real inspector of a failing crew member; the flag row is highlighted only when named. |
| 00:11.0–00:16.5 | `03-title` | TITLE | **THE ENGINEER**: Welcome to Ship Happens: an incident-response escape room, running on real, self-hosted Flagsmith. | latch@0.3, tick@4.5 | Supplied SVG lockup and hero art over the real landing page, then the real mission screen. |
| 00:16.5–00:26.0 | `04-compare` | INVESTIGATE | **THE ENGINEER**: Same flag. Different traits. Different impact. The failing crew run older suit firmware. | tick@0.9, tick@3 | Both panels are the app's own rendered inspectors, placed side by side. Before the fix both evaluate ON / STATIC. |
| 00:26.0–00:38.0 | `05-cause` | INVESTIGATE | **THE ENGINEER**: The flag is on for everyone. But the legacy-suits segment, firmware below three, matches exactly the crew who are failing. That is where to look. | tick@5 | Real console data from Flagsmith. |
| 00:38.0–00:44.5 | `06-propose` | REPAIR | **THE ENGINEER**: I will not switch the feature off for everyone. I will override just that segment. | click@4.5 | The real console offers both "Disable for everyone" and "Override off"; the pointer visits both. |
| 00:44.5–00:53.0 | `07-blast` | REPAIR | **THE ENGINEER**: Before anything changes, the simulator estimates the blast radius: five rescued, zero collateral. Flagsmith decides the real outcome afterwards. | tick@1.2, tick@3 | The preview is a labelled estimate in the app; the real outcome is verified after applying. |
| 00:53.0–01:01.0 | `08-approve` | REPAIR | **THE ENGINEER**: The server issues a single-use approval for exactly this change. Approve it, and only then does Flagsmith update. | latch@6.7 | Real propose -> approve flow with a server-issued proposal. Cut at the click; the result is the next shots. |
| 01:01.0–01:03.0 | `09a-before` | RECOVERY | **THE ENGINEER**: Recheck the crew. | — | Real HUD, zoomed. Figures read from the app. |
| 01:03.0–01:06.6 | `09b-applied` | RECOVERY | — | latch@0.3 | The app's own audit-log line for the change, with its before/after count. |
| 01:06.6–01:09.6 | `09c-after` | RECOVERY | **SHIP COMPUTER**: Oxygen restored.<br>**THE ENGINEER**: And? | chord@0.2 | Real HUD and system meters after the change; the figures are whatever the app shows. |
| 01:09.6–01:13.0 | `09d-grade` | RECOVERY | **SHIP COMPUTER**: I have marked this as a learning opportunity. | — | The real debrief. Score, time and counts are whatever this run produced. |
| 01:13.0–01:16.4 | `09e-evidence` | RECOVERY | **THE ENGINEER**: That was Flagsmith state changing. Not a cutscene. | tick@0.4 | Real inspector after the fix: the failing crew member now evaluates OFF via the segment override. |
| 01:16.4–01:27.4 | `10-dashboard` | PROOF | **THE ENGINEER**: Here is the same override in the real, self-hosted Flagsmith dashboard. Same segment. Same change. | tick@1.2 | Real Flagsmith dashboard (project, environment and override visible). No credentials shown. |
| 01:27.4–01:29.4 | `11a-missions` | REUSE | **THE ENGINEER**: The spaceship is not hardcoded. | tick@1 | The real mission list. |
| 01:29.4–01:32.4 | `11b-checkout` | REUSE | **THE ENGINEER**: The same engine runs a checkout failure. | tick@0.1 | The real checkout mission, running. |
| 01:32.4–01:36.4 | `11c-json` | REUSE | **THE ENGINEER**: Missions are plain JSON. Write your own. | — | Excerpt of the real file; values are taken from the parsed file. |
| 01:36.4–01:47.4 | `12-experiment` | EXPERIMENT | **THE ENGINEER**: A real Flagsmith experiment: guided versus unguided briefings. The traffic is simulated, so it proves the pipeline, not a result about people. | — | Real Flagsmith experiment. The traffic is scripted bots with programmed rates: it shows the pipeline works, not that people learn better. |
| 01:47.4–01:58.4 | `13-cli` | CLI SKILL | **THE ENGINEER**: And a CLI skill that investigates, proposes, waits for approval, applies, and verifies. Eight tested calls. | tick@9.2 | Real output of skill/.../demo-run.sh, rendered as a terminal. No measured agent token count is claimed. |
| 01:58.4–02:04.9 | `14-end` | END | **SHIP COMPUTER**: Your next shift begins in seven minutes.<br>**THE ENGINEER**: Break it here. Not in production. | chime@1 | Repo URL must be public before upload. |
