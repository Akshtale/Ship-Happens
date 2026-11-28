'use strict';
// Beat sheet v2 (~2:05). Restructured after the trailer review:
//   - isolated hook graphic, three-voice cold open, shorter logo reveal
//   - side-by-side inspector comparison; approval dialog cut to ~1/3 of its former length
//   - recovery as 5 distinct real shots (before / applied / after / grade / evidence)
//   - every figure on screen is read from the running app, never typed in
//
// Voices (dialogue is generated separately, one audio file per line; see make-voices.py):
//   control  = MISSION CONTROL  — serious, radio-filtered, never shouts
//   computer = SHIP COMPUTER    — smooth, deadpan, politely catastrophic
//   engineer = THE ENGINEER     — natural, grounded, explains the real Flagsmith behaviour (most technical lines)
// Every technical sentence is checked against what the app does. Jokes make no product claims.
//
// `at` offsets are seconds from the start of the take. Lines may run past the end of their take into the next one.

module.exports = [
  { id: '01a-hook', beat: 'HOOK', dur: 2.5,
    voice: [{ id: 'mc-mayday', who: 'control', at: 0.1, text: 'Mayday. Five crew members are losing oxygen.' }],
    head: [],
    sfx: [{ at: 0.0, name: 'ping' }, { at: 0.25, name: 'static' }],
    truth: 'Oversized graphic; the numbers are read from the live mission state, not typed.' },

  { id: '01-cold', beat: 'HOOK', dur: 2.5,
    voice: [],
    head: [{ a: 0.2, b: 2.5, text: 'OXYGEN CRITICAL', sub: 'TRAINING SIMULATION', tone: 'bad', pos: 'tr' }],
    sfx: [{ at: 0.1, name: 'ping' }],
    truth: 'Real app; the take waits until the app itself reports oxygen CRITICAL.' },

  { id: '02-twist', beat: 'HOOK', dur: 6,
    voice: [
      { id: 'cm-good-news', who: 'computer', at: 0.2, text: 'Good news. It is not a hardware failure.' },
      { id: 'en-then-what', who: 'engineer', at: 3.35, text: 'Then what is it?' },
      { id: 'cm-flag', who: 'computer', at: 5.0, text: 'A feature flag.' }],
    head: [{ a: 5.0, b: 6, text: 'THE BUG IS A FLAG.', sub: 'oxygen_filter_v2', tone: 'bad', mono: true }],
    sfx: [{ at: 0.8, name: 'tick' }, { at: 4.8, name: 'bass' }],
    truth: 'Real inspector of a failing crew member; the flag row is highlighted only when named.' },

  { id: '03-title', beat: 'TITLE', dur: 5.5,
    voice: [{ id: 'en-welcome', who: 'engineer', at: 0.4, text: 'Welcome to Ship Happens: an incident-response escape room, running on real, self-hosted Flagsmith.' }],
    head: [],
    sfx: [{ at: 0.3, name: 'latch' }, { at: 4.5, name: 'tick' }],
    truth: 'Supplied SVG lockup and hero art over the real landing page, then the real mission screen.' },

  { id: '04-compare', beat: 'INVESTIGATE', dur: 9.5,
    voice: [{ id: 'en-compare', who: 'engineer', at: 0.5, text: 'Same flag. Different traits. Different impact. The failing crew run older suit firmware.' }],
    head: [{ a: 4.6, b: 9.5, text: 'SAME FLAG.\nDIFFERENT IMPACT.', tone: 'cream', pos: 'tc' }],
    sfx: [{ at: 0.9, name: 'tick' }, { at: 3.0, name: 'tick' }],
    truth: 'Both panels are the app\'s own rendered inspectors, placed side by side. Before the fix both evaluate ON / STATIC.' },

  { id: '05-cause', beat: 'INVESTIGATE', dur: 12,
    voice: [{ id: 'en-cause', who: 'engineer', at: 0.4, text: 'The flag is on for everyone. But the legacy-suits segment, firmware below three, matches exactly the crew who are failing. That is where to look.' }],
    head: [{ a: 5.2, b: 12, text: 'FOUND:', sub: 'legacy-suits', tone: 'warn', mono: true }],
    sfx: [{ at: 5.0, name: 'tick' }],
    truth: 'Real console data from Flagsmith.' },

  { id: '06-propose', beat: 'REPAIR', dur: 6.5,
    voice: [{ id: 'en-propose', who: 'engineer', at: 0.3, text: 'I will not switch the feature off for everyone. I will override just that segment.' }],
    head: [{ a: 2.6, b: 6.5, text: 'TARGET THE CAUSE.', tone: 'cream' }],
    sfx: [{ at: 4.5, name: 'click' }],
    truth: 'The real console offers both "Disable for everyone" and "Override off"; the pointer visits both.' },

  { id: '07-blast', beat: 'REPAIR', dur: 8.5,
    voice: [{ id: 'en-blast', who: 'engineer', at: 0.3, text: 'Before anything changes, the simulator estimates the blast radius: five rescued, zero collateral. Flagsmith decides the real outcome afterwards.' }],
    head: [{ a: 0.8, b: 8.5, text: '5 RESCUED / 0 COLLATERAL', sub: 'ESTIMATED FROM THE SEGMENT RULE', tone: 'ok', pos: 'tr' }],
    sfx: [{ at: 1.2, name: 'tick' }, { at: 3.0, name: 'tick' }],
    truth: 'The preview is a labelled estimate in the app; the real outcome is verified after applying.' },

  { id: '08-approve', beat: 'REPAIR', dur: 8,
    voice: [{ id: 'en-approve', who: 'engineer', at: 0.3, text: 'The server issues a single-use approval for exactly this change. Approve it, and only then does Flagsmith update.' }],
    head: [{ a: 0.8, b: 8, text: 'PROPOSE → APPROVE → APPLY', tone: 'cream', pos: 'tr' }],
    sfx: [{ at: 6.7, name: 'latch' }],
    truth: 'Real propose -> approve flow with a server-issued proposal. Cut at the click; the result is the next shots.' },

  { id: '09a-before', beat: 'RECOVERY', dur: 2,
    voice: [{ id: 'en-recheck', who: 'engineer', at: 0.2, text: 'Recheck the crew.' }],
    head: [],
    sfx: [],
    truth: 'Real HUD, zoomed. Figures read from the app.' },

  { id: '09b-applied', beat: 'RECOVERY', dur: 3.6,
    voice: [],
    head: [{ a: 2.0, b: 3.6, text: 'APPLIED', sub: 'CHANGE VERIFIED', tone: 'ok', pos: 'tr' }],
    sfx: [{ at: 0.3, name: 'latch' }],
    truth: 'The app\'s own audit-log line for the change, with its before/after count.' },

  { id: '09c-after', beat: 'RECOVERY', dur: 3,
    voice: [
      { id: 'cm-restored', who: 'computer', at: 0.5, text: 'Oxygen restored.' },
      { id: 'en-and', who: 'engineer', at: 2.2, text: 'And?' }],
    head: [],
    sfx: [{ at: 0.2, name: 'chord' }],
    truth: 'Real HUD and system meters after the change; the figures are whatever the app shows.' },

  { id: '09d-grade', beat: 'RECOVERY', dur: 3.4,
    voice: [{ id: 'cm-learning', who: 'computer', at: 0.2, text: 'I have marked this as a learning opportunity.' }],
    head: [],
    sfx: [],
    truth: 'The real debrief. Score, time and counts are whatever this run produced.' },

  { id: '09e-evidence', beat: 'RECOVERY', dur: 3.4,
    voice: [{ id: 'en-state', who: 'engineer', at: 0.3, text: 'That was Flagsmith state changing. Not a cutscene.' }],
    head: [{ a: 0.4, b: 3.4, text: 'TARGETING_MATCH', sub: 'segment=legacy-suits', tone: 'ok', mono: true }],
    sfx: [{ at: 0.4, name: 'tick' }],
    truth: 'Real inspector after the fix: the failing crew member now evaluates OFF via the segment override.' },

  { id: '10-dashboard', beat: 'PROOF', dur: 11,
    voice: [{ id: 'en-dashboard', who: 'engineer', at: 0.3, text: 'Here is the same override in the real, self-hosted Flagsmith dashboard. Same segment. Same change.' }],
    head: [{ a: 0.8, b: 11, text: 'REAL SELF-HOSTED FLAGSMITH', tone: 'cream' }],
    sfx: [{ at: 1.2, name: 'tick' }],
    truth: 'Real Flagsmith dashboard (project, environment and override visible). No credentials shown.' },

  { id: '11a-missions', beat: 'REUSE', dur: 2,
    voice: [{ id: 'en-hardcoded', who: 'engineer', at: 0.1, text: 'The spaceship is not hardcoded.' }],
    head: [{ a: 0.2, b: 2, text: 'ONE ENGINE.\nMANY INCIDENTS.', tone: 'cream', pos: 'tr' }],
    sfx: [{ at: 1.0, name: 'tick' }],
    truth: 'The real mission list.' },

  { id: '11b-checkout', beat: 'REUSE', dur: 3,
    voice: [{ id: 'en-checkout', who: 'engineer', at: 0.1, text: 'The same engine runs a checkout failure.' }],
    head: [],
    sfx: [{ at: 0.1, name: 'tick' }],
    truth: 'The real checkout mission, running.' },

  { id: '11c-json', beat: 'REUSE', dur: 4,
    voice: [{ id: 'en-json', who: 'engineer', at: 0.2, text: 'Missions are plain JSON. Write your own.' }],
    head: [{ a: 0.3, b: 4, text: 'missions/checkout-meltdown.json', sub: 'EXCERPT', tone: 'cream', mono: true }],
    sfx: [],
    truth: 'Excerpt of the real file; values are taken from the parsed file.' },

  { id: '12-experiment', beat: 'EXPERIMENT', dur: 11,
    voice: [{ id: 'en-experiment', who: 'engineer', at: 0.3, text: 'A real Flagsmith experiment: guided versus unguided briefings. The traffic is simulated, so it proves the pipeline, not a result about people.' }],
    head: [{ a: 3.4, b: 11, text: 'A/B EXPERIMENT', sub: 'SIMULATED TRAFFIC', tone: 'warn', pos: 'tr' }],
    sfx: [],
    truth: 'Real Flagsmith experiment. The traffic is scripted bots with programmed rates: it shows the pipeline works, not that people learn better.' },

  { id: '13-cli', beat: 'CLI SKILL', dur: 11,
    voice: [{ id: 'en-cli', who: 'engineer', at: 0.4, text: 'And a CLI skill that investigates, proposes, waits for approval, applies, and verifies. Eight tested calls.' }],
    head: [{ a: 0.5, b: 11, text: 'REUSABLE CLI SKILL', tone: 'cream' }],
    sfx: [{ at: 9.2, name: 'tick' }],
    truth: 'Real output of skill/.../demo-run.sh, rendered as a terminal. No measured agent token count is claimed.' },

  { id: '14-end', beat: 'END', dur: 6.5,
    voice: [
      { id: 'cm-shift', who: 'computer', at: 0.3, text: 'Your next shift begins in seven minutes.' },
      { id: 'en-break', who: 'engineer', at: 3.6, text: 'Break it here. Not in production.' }],
    head: [],
    sfx: [{ at: 1.0, name: 'chime' }],
    truth: 'Repo URL must be public before upload.' },
];
