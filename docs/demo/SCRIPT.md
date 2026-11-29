# Demo video script

Video: [ship-happens-demo.mp4](ship-happens-demo.mp4), 03:18, silent with captions burned in. To add a voiceover, read each line at its time.
Regenerate both with `node scripts/record-demo.js`.

| Time | Heading | Line |
|---|---|---|
| 00:02 | The problem | A release works for most users and breaks one group. Rolling it back takes the feature away from everyone. |
| 00:08 | Ship Happens | A place to rehearse that incident, running on self-hosted Flagsmith. Every flag, segment and change is real. |
| 00:15 | Incident brief | Each scenario maps to a real one, such as a release that breaks old clients, one region or one team. |
| 00:25 | Identity evaluation | The app sends each identity and its traits to Flagsmith and shows only what Flagsmith returns. |
| 00:31 | Why did they get it? | This failing user receives the new flag. The reason is STATIC: the environment default decided it. |
| 00:37 | Compare | Next to a healthy user, the traits that differ are highlighted. Suit firmware stands out. |
| 00:43 | Segments | A Flagsmith segment names the cohort with a rule: suit_firmware below 3. |
| 00:49 | Segment override, with approval | Blast radius first: 5 rescued, no collateral (an estimate). The same change is shown as a Flagsmith CLI command. |
| 00:57 | Verified by Flagsmith | Every identity is evaluated again. The report gives the root cause, the command, the rollback and the lesson. |
| 01:05 | No redeploy | The Flagsmith tab lists the real Admin API calls behind the change. |
| 01:21 | The self-hosted Flagsmith dashboard | The same segment override, in Flagsmith itself: legacy-suits is off, everyone else keeps the new filter. |
| 01:30 | Feature Health | The fix is a mitigation, not a repair. Ship Happens marks the flag unhealthy in Flagsmith, with the reason, so the whole team can see it. |
| 01:39 | A second incident: an online store | The same engine, now a checkout pipeline. Some customers cannot pay. |
| 01:44 | Flagsmith incident agent | A model on this machine (qwen3.5:4b) investigates with read-only Flagsmith tools. It has no tool that changes anything. |
| 02:05 | A proposal, checked by code | Code confirms the segment matches every affected user and no healthy one, and that the flag is on for them. |
| 02:13 | A human approves every change | The agent cannot apply anything. The approval is single-use and bound to this exact change. |
| 02:20 | Verified | Flagsmith confirms nobody is affected. Causes change between runs, so the answer cannot be memorised. |
| 02:33 | A Flagsmith experiment | Does a guide that also highlights the panel and explains why help people diagnose? A multivariate flag splits players 50/50. |
| 02:41 | Results computed by Flagsmith | The traffic is 240 simulated players with success rates set in a script. It proves the pipeline, not how people behave. |
| 02:48 | On your own project | Not only these scenarios: export failing and healthy users from your logs or database, and point the tool at your Flagsmith. This is its real output on a separate test project. |
| 02:58 | Read-only until you confirm | It proposes one segment override, warns when the cause is unconfirmed, and applies only after you type the environment name. Every change can be undone. |
| 03:07 | Also included | An Agent Skill that runs the same triage with only the Flagsmith CLI: investigate, propose, stop for approval, apply, verify. |
| 03:13 | Break it here, not in production | github.com/Akshtale/Ship-Happens  ·  docker compose up -d --build |
