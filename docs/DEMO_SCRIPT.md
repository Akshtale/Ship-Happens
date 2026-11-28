# Demo video script (target ≈ 2:00, hard limit 3:00)

`docs/demo/ship-happens-demo.webm` is a captioned screen recording of exactly this flow
(regenerate with `NODE_PATH=$(npm root -g) node scripts/record-demo.js`). Record your voice over it, or
re-record live following the beats below, then upload to YouTube (unlisted) or Loom and paste the link in the form.

| Time | On screen | Say |
|---|---|---|
| 0:00 | Title screen | "Ship Happens is an escape room where every disaster is a real feature-flag incident, running on self-hosted Flagsmith." |
| 0:08 | Enter *The Oxygen Crisis* | "A feature shipped seven minutes ago. It works for most of the crew. Five of twelve are suffocating." |
| 0:15 | Click a failing crew member | "I inspect a failing crew member. This is what Flagsmith actually evaluated for them: the global flag." |
| 0:25 | Click a healthy one, read segments | "Compare traits. One segment, `legacy-suits`, matches only the failing group." |
| 0:35 | Pick segment, *Override off* → approval dialog | "I could disable the feature for everyone. Instead I propose a segment override. Nothing is applied without my approval, and I see the blast radius first: rescues five, collateral zero." |
| 0:50 | Approve → Grade S | "Flagsmith applies it. The ship only recovers because Flagsmith now evaluates every crew member as healthy: no hard-coded animation." |
| 1:00 | Postmortem | "A postmortem generated from the real audit log." |
| 1:08 | Flagsmith dashboard: segment override | "And here is the real self-hosted dashboard with the override we just approved." |
| 1:18 | Flagsmith experiment results | "Track 1: a real Flagsmith experiment. A multivariate flag splits players between a coach overlay and none. Flagsmith assigns, stores the events and computes the lift. The traffic is simulated bots, labelled as such." |
| 1:35 | Chaos Director | "The Chaos Director generates a brand-new incident, asks for approval, provisions it, and proves it is solvable before offering it. It is template-driven, not an LLM." |
| 1:50 | Skill card | "Track 4: an agent skill using only the Flagsmith CLI: eval, segment get, propose, stop for approval, apply, verify." |
| 1:58 | Outro | "Missions are JSON: write your own. Open source, one command to run." |

## Numbers to read from your own run
- Skill token count (form field): run your agent with `skill/flagsmith-incident-triage/SKILL.md` and copy the count
  it reports. The script's number is only a proxy (CLI output chars ÷ 4).
- Experiment screenshots (form field, max 3): `docs/screenshots/*.png` (regenerate with
  `scripts/capture-flagsmith-screenshots.js`).
