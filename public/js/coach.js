import { $, esc } from './util.js';
import { crewClass } from './views.js';

// The experiment's treatment: a step-by-step overlay. The control group gets none.
const STEPS = [
  { text: 'Select a <b>failing</b> crew member (red) to see what Flagsmith evaluated for them.', done: (s) => s.sel && s.crew.find((c) => c.id === s.sel)?.failing },
  { text: 'Now select a <b>healthy</b> crew member and compare their traits.', done: (s) => s.sel && s.seenFailing && !s.crew.find((c) => c.id === s.sel)?.failing },
  { text: 'Read the <b>segments</b> in the console. Which rule matches only the failing crew?', manual: true },
  { text: 'Propose a <b>segment override</b> that switches the feature off for that segment only.', done: (s) => s.proposed },
];

export function createCoach() {
  let step = 0, active = false;
  const el = () => $('#coach');
  const render = () => {
    const box = el();
    if (!active || step >= STEPS.length) { box.hidden = true; document.body.classList.remove('has-coach'); return; }
    document.body.classList.add('has-coach');
    const s = STEPS[step];
    box.hidden = false;
    box.innerHTML = `<span class="step" aria-hidden="true">${step + 1}</span><p><span class="sr-only">Coach step ${step + 1} of ${STEPS.length}: </span>${s.text}</p>${s.manual ? '<button type="button" class="btn small" id="coachNext">Got it</button>' : ''}`;
    const next = $('#coachNext');
    if (next) next.onclick = () => { step += 1; render(); };
  };
  return {
    start(variantIsCoach) { active = variantIsCoach; step = 0; render(); },
    stop() { active = false; render(); },
    update(snapshot) {
      if (!active) return;
      const s = STEPS[step];
      if (s && s.done && s.done(snapshot)) { step += 1; render(); }
    },
    get active() { return active; },
  };
}
