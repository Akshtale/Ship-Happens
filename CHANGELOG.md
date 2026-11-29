# Changelog

## 1.0.0 (29 November 2026)

First release, built for the WeMakeDevs × Flagsmith *Toggle Wars* hackathon.

- **Training app** on self-hosted Flagsmith 2.295.2: identity evaluation, segments, segment overrides, verification by re-evaluation and Feature Health, with a spaceship scenario, an online-store scenario, a walkthrough and a scenario generator.
- **Your own project:** a command-line tool that investigates an incident report, read-only unless you ask it to apply. It stops if Flagsmith changed before you confirm, saves an undo record before writing, and will not undo over a later change.
- **Incident agent:** uses a model you choose (local servers are discovered) or fixed rules, with read-only tools, a code check and human approval.
- **Experiment:** a multivariate flag with exposure and metric events, and Flagsmith's own results (traffic is simulated).
- **Agent Skill:** `flagsmith-incident-triage`.
- **Extras:** 3D vessel and checkout pipeline in plain WebGL, the Flight Manual, Shippy the helper bot, light and dark themes.
- **Demo:** a narrated video, and a GitHub Codespaces setup for trying the stack in your own account.

Limits are listed in the [README](README.md#known-limitations) and [connect/README.md](connect/README.md#limits).
