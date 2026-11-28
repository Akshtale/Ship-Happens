'use strict';
// Beat sheet for the 2:20 trailer. Durations and overlay words come from the supplied timeline.csv; the voiceover is
// the supplied script with TWO factual corrections (marked CORRECTED) so every spoken claim matches what the app does.
//
// A beat may be split into several takes (hard cuts inside a beat). Each take is captured separately from the real,
// running app and trimmed to its exact duration.

module.exports = [
  { id: '01-cold', beat: 'COLD OPEN', dur: 3,
    vo: 'Five of twelve crew members are losing oxygen.',
    head: [{ a: 0.1, b: 3, text: '5 OF 12 CREW\nOXYGEN CRITICAL', sub: 'TRAINING SIMULATION', tone: 'bad', pos: 'tr' }],
    sfx: 'One short low alarm + heartbeat pulse. Soundtrack OFF.',
    truth: 'Oxygen is actually in CRITICAL state in this take (the take waits until the app itself reports it).' },

  { id: '02-twist', beat: 'THE TWIST', dur: 4,
    vo: 'The culprit? A feature flag.',
    head: [{ a: 0.3, b: 4, text: 'THE BUG IS A FLAG.', sub: 'oxygen_filter_v2', tone: 'bad', mono: true }],
    sfx: 'Cut all alarms on "feature flag"; brief vacuum/silence; bass note enters.',
    truth: 'Actual inspector for a failing crew member. The highlighted row is the real flag evaluation.' },

  { id: '03-title', beat: 'TITLE REVEAL', dur: 7,
    vo: 'Meet Ship Happens: an incident-response escape room powered by real, self-hosted Flagsmith.',
    head: [{ a: 0.5, b: 2.7, text: 'PLAY THE INCIDENT', tone: 'cream', pos: 'tr' }],
    sfx: 'Restrained industrial beat starts (96-104 BPM); soft metal latch.',
    truth: 'Lockup is the supplied SVG master over the real landing page; then the real mission screen.' },

  { id: '04-compare', beat: 'COMPARE TWO IDENTITIES', dur: 11,
    vo: 'Every crew member has traits. Compare one who is safe with one who is failing. Same flag. Different traits. Different outcome.', // CORRECTED
    head: [{ a: 5.9, b: 10.8, text: 'SAME FLAG.\nDIFFERENT RESULT.', tone: 'cream' }],
    sfx: 'Quiet cursor taps, short panned ticks for each selection.',
    truth: 'Both readings are real inspector output. Before the fix both identities evaluate ON/STATIC; the traits differ.' },

  { id: '05-cause', beat: 'FIND THE CAUSE', dur: 13,
    vo: 'The global feature is on. But the legacy-suits segment catches the failing crew. That is the configuration we need to investigate.',
    head: [{ a: 4.4, b: 13, text: 'FOUND:', sub: 'legacy-suits', tone: 'warn', mono: true }],
    sfx: 'Tiny diagnostic chirp; beat continues; no distracting alarms.',
    truth: 'The segment and its rule (suit_firmware < 3) are the real console data from Flagsmith.' },

  { id: '06-propose', beat: 'PROPOSE PRECISE FIX', dur: 11,
    vo: 'We do not shut down the whole feature. We propose a fix for just the affected segment.',
    head: [{ a: 4.2, b: 11, text: 'TARGET THE CAUSE.', tone: 'cream' }],
    sfx: 'Single mechanical switch click; soft rising tone begins.',
    truth: 'The real console offers both "Disable for everyone" and "Override off" for the segment; the pointer visits both.' },

  { id: '07-blast', beat: 'BLAST-RADIUS PROOF', dur: 13,
    vo: "Before anything changes, the simulator estimates the blast radius: five rescued, zero collateral. Then Flagsmith's own evaluations decide the real outcome.", // CORRECTED
    head: [{ a: 1.2, b: 13, text: '5 RESCUED / 0 COLLATERAL', sub: 'ESTIMATED FROM THE SEGMENT RULE', tone: 'ok', pos: 'tr' }],
    sfx: 'Beat ducks; two soft confirmation ticks; 0.4 seconds of space before the next cut.',
    truth: 'The preview is a labelled estimate in the app; the true outcome is verified by Flagsmith after applying.' },

  { id: '08-approve', beat: 'ONE-TIME APPROVAL', dur: 14,
    vo: 'We review the exact change. The server requires a single-use approval. Only then does it update Flagsmith.',
    head: [{ a: 1, b: 14, text: 'PROPOSE → APPROVE → APPLY', tone: 'cream', pos: 'tr' }],
    sfx: 'Low click, digital latch, then half a second of near silence after approval.',
    truth: 'Real propose -> approve flow with a server-issued proposal. No client-supplied "approved" anywhere on screen.' },

  { id: '09a-recover', beat: 'RECOVERY PAYOFF', dur: 4,
    vo: 'Recheck the crew. They recover.',
    head: [{ a: 1.6, b: 4, text: 'ACTUAL STATE.\nACTUAL RECOVERY.', tone: 'ok', pos: 'tr' }],
    sfx: 'Warm resolved chord; restrained mechanical hum returns.',
    truth: 'Live crew cards and system meters after the real approval.' },

  { id: '09c-grade', beat: 'RECOVERY PAYOFF', dur: 4,
    vo: 'Grade S.',
    head: [],
    sfx: '',
    truth: 'The real debrief; score, time and counts are whatever this run produced.' },

  { id: '09b-evidence', beat: 'RECOVERY PAYOFF', dur: 4,
    vo: 'The ship responds because Flagsmith state changed—not because a cutscene played.',
    head: [{ a: 0.4, b: 4, text: 'TARGETING_MATCH', sub: 'segment=legacy-suits', tone: 'ok', mono: true }],
    sfx: '',
    truth: 'Real inspector after the fix: the failing crew member now evaluates OFF via the segment override.' },

  { id: '10-dashboard', beat: 'REVEAL THE ENGINE', dur: 11,
    vo: 'Here is the proof: our self-hosted Flagsmith dashboard. Same segment. Same override. Same change.',
    head: [{ a: 0.8, b: 11, text: 'REAL SELF-HOSTED FLAGSMITH', tone: 'cream' }],
    sfx: 'Music thins out so narration is crisp; quiet keyboard tap.',
    truth: 'Real Flagsmith dashboard (project, environment and override visible). No credentials shown.' },

  { id: '11a-missions', beat: 'REUSABLE PRODUCT', dur: 4,
    vo: 'And the spaceship is not hardcoded.',
    head: [{ a: 0.4, b: 4, text: 'ONE ENGINE.\nMANY INCIDENTS.', tone: 'cream', pos: 'tr' }],
    sfx: 'Tactile tap.',
    truth: 'The real mission list.' },

  { id: '11b-checkout', beat: 'REUSABLE PRODUCT', dur: 4,
    vo: 'The same scenario engine powers a checkout failure.',
    head: [],
    sfx: 'Quick data-load sound.',
    truth: 'The real checkout mission, running.' },

  { id: '11c-json', beat: 'REUSABLE PRODUCT', dur: 4,
    vo: 'Missions are reusable JSON.',
    head: [{ a: 0.3, b: 4, text: 'missions/checkout-meltdown.json', sub: 'EXCERPT', tone: 'cream', mono: true }],
    sfx: '',
    truth: 'Excerpt of the real file, verbatim.' },

  { id: '12-experiment', beat: 'TRACK 01 EVIDENCE', dur: 13,
    vo: 'We also run a real Flagsmith experiment: guided versus unguided briefings. Its assignment and event pipeline work with clearly labeled simulated traffic.',
    head: [{ a: 3.4, b: 13, text: 'A/B EXPERIMENT', sub: 'SIMULATED TRAFFIC', tone: 'warn', pos: 'tr' }],
    sfx: 'Music steady and sparse. No victory sting.',
    truth: 'Real Flagsmith experiment. The traffic is scripted bots with programmed rates: it shows the pipeline works, not that people learn better.' },

  { id: '13-cli', beat: 'TRACK 04 EVIDENCE', dur: 10,
    vo: 'And our CLI skill follows the workflow: investigate, propose, wait for approval, apply, verify. Eight tested CLI calls.',
    head: [{ a: 0.5, b: 10, text: 'REUSABLE CLI SKILL', tone: 'cream' }],
    sfx: 'Subtle typewriter taps, one verified tick.',
    truth: 'Real output of skill/.../demo-run.sh, rendered as a terminal. No measured agent token count is claimed.' },

  { id: '14-end', beat: 'END CARD', dur: 6,
    vo: 'Ship Happens. Break it here. Not in production. Open source.',
    head: [],
    sfx: 'Music resolves to one short motif; clean tail.',
    truth: 'Repo URL must be public before upload.' },
];
