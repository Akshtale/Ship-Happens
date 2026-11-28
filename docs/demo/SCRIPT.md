# Demo video script

Video: [ship-happens-demo.mp4](ship-happens-demo.mp4), 02:29, silent with captions burned in. To add a voiceover, read each line at its time.
Regenerate both with `node scripts/record-demo.js`.

| Time | Heading | Line |
|---|---|---|
| 00:01 | The problem | A release works for most users and breaks one group. Rolling it back takes the feature away from everyone. |
| 00:07 | Ship Happens | A place to rehearse that incident, running on self-hosted Flagsmith. Every flag, segment and change is real. |
| 00:13 | Incident brief | Each scenario maps to a real one, such as a release that breaks old clients, one region or one team. |
| 00:23 | Identity evaluation | The app sends each identity and its traits to Flagsmith and shows only what Flagsmith returns. |
| 00:29 | Why did they get it? | This failing user receives the new flag. The reason is STATIC: the environment default decided it. |
| 00:34 | Compare | Next to a healthy user, the traits that differ are highlighted. Suit firmware stands out. |
| 00:40 | Segments | A Flagsmith segment names the cohort with a rule: suit_firmware below 3. |
| 00:45 | Segment override, with approval | Blast radius first: 5 rescued, no collateral (an estimate). The same change is shown as a Flagsmith CLI command. |
| 00:54 | Verified by Flagsmith | Every identity is evaluated again. The report gives the root cause, the command, the rollback and the lesson. |
| 01:01 | No redeploy | The Flagsmith tab lists the real Admin API calls behind the change. |
| 01:16 | The self-hosted Flagsmith dashboard | The same segment override, in Flagsmith itself: legacy-suits is off, everyone else keeps the new filter. |
| 01:27 | A second incident: checkout | The same engine with no spaceship. Some customers cannot pay. |
| 01:34 | Flagsmith incident agent | It evaluates identities, reads segments and flag state, matches the errors to release notes, then proposes. It is deterministic, not an LLM. |
| 01:43 | A human approves every change | The agent cannot apply anything. The approval is single-use and bound to this exact change. |
| 01:50 | Verified | Flagsmith confirms nobody is affected. Causes change between runs, so the answer cannot be memorised. |
| 02:01 | A Flagsmith experiment | Does a guide that also highlights the panel and explains why help people diagnose? A multivariate flag splits players 50/50. |
| 02:09 | Results computed by Flagsmith | The traffic is 240 simulated players with success rates set in a script. It proves the pipeline, not how people behave. |
| 02:17 | Also included | An Agent Skill that runs the same triage with only the Flagsmith CLI: investigate, propose, stop for approval, apply, verify. |
| 02:23 | Break it here, not in production | github.com/Akshtale/Ship-Happens  ·  docker compose up -d --build |
