# Demo video

[ship-happens-demo.mp4](ship-happens-demo.mp4): 2:20, narrated, captions burned in. Subtitles: [ship-happens-demo.srt](ship-happens-demo.srt).

## How it was made

- **Voices:** synthetic, generated on this machine with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0).
- **Sound and music:** synthesized from scratch by [sound.py](../../scripts/trailer/sound.py). No samples or stock audio.
- **Picture:** filmed from the running app, the self-hosted Flagsmith dashboard and the command-line tool by [capture.js](../../scripts/trailer/capture.js). Flag states, counts and command output come from the filmed run.
- **Edited on top:** labels, cards and highlight rings. The recorder bypasses the page's Content Security Policy to draw them, so the video is not evidence about the policy. The 3D models also appear alone on a dark stage, the two-fix comparison and the finale are animations of outcomes measured live in Flagsmith, and the agent skill scene replays an excerpt of a [recorded run](../agent-run/run-2026-11-29.md).
- **Cut:** time spent waiting for the model, with the real waiting time shown on screen.
- **Simulated:** the crew, the shop's customers, and the 240 experiment players.

To rebuild: see the comments at the top of the three scripts in [scripts/trailer](../../scripts/trailer/).

## Narration

| Time | Voice | Line |
|---|---|---|
| 0:00 | Control | Five crew members are losing oxygen. |
| 0:05 | Ship computer | Good news: we can save them. Bad news: we could ruin the feature for everyone else. |
| 0:13 | Engineer | Ship Happens. Break it here. Not in production. |
| 0:18 | Engineer | It's an incident response simulator powered by real, self-hosted Flagsmith. The ship isn't a cutscene. It's driven by actual flag evaluations. |
| 0:29 | Engineer | The flag is on for both crew members. Their traits are different. The new regulator breaks older firmware. That's who we need to protect. |
| 0:40 | Engineer | The legacy suits segment describes that exact group. So we don't roll back the whole release. We target the group that needs help. |
| 0:49 | Engineer | We propose a segment override, preview the estimated impact, and review the exact change. Nothing is applied until it's confirmed. |
| 0:59 | Ship computer | Authorization received. |
| 1:01 | Engineer | Flagsmith now serves the risky feature off to those five, and on to everyone else. Verified. |
| 1:11 | Engineer | Here's the same override in Flagsmith. The incident is contained. And Flagsmith's feature health records that the release still needs fixing. |
| 1:21 | Engineer | Now change the world. A checkout release breaks old app versions. Same engine, different scenario, configured with JSON. |
| 1:31 | Engineer | An optional local model investigates with read-only tools. Code checks the proposed segment. A human decides whether to act. The agent never receives a write tool. |
| 1:44 | Engineer | It's useful beyond the game. Our command line tool triages a report from your own Flagsmith project, read-only until you explicitly confirm. |
| 1:54 | Engineer | We also ran a Flagsmith A B experiment. The traffic was simulated. The assignment, events and results are real. |
| 2:03 | Engineer | And a reusable agent skill takes a coding agent from diagnosis, through human approval, to verified recovery. |
| 2:11 | Control | All crew stable. Nice work, engineer. |
| 2:14 | Ship computer | Next shift in seven minutes. |
