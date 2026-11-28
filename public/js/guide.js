import { $, esc, store } from './util.js';

// The next-step guide. Every player gets it. It reads what the player has actually done, so it also steps back when a
// change is aborted or does not fix the incident. `detailed` adds the spotlight and the reason behind each step; on the
// experiment mission Flagsmith decides who gets that (variant "coach") and who gets the plain guide (variant "control").
const STEPS = [
  { name: 'Inspect', target: '#crew', tab: 'ship',
    text: (w) => `Click a <b>failing ${w.one}</b> (red card).`,
    why: 'Flagsmith identity evaluation: their traits go in, and each flag comes back with the reason it was decided.' },
  { name: 'Compare', target: '#crew', tab: 'ship',
    text: (w) => `Now click a <b>healthy ${w.one}</b> (green card) and compare traits.`,
    why: 'The cause is a trait every affected identity shares and healthy ones do not.' },
  { name: 'Find the group', target: '#segments', tab: 'console',
    text: (w) => `Under <b>Segments</b>, find the rule that matches only the failing ${w.many}.`,
    why: 'A Flagsmith segment is a cohort defined by a trait rule. Not every segment here is relevant.', manual: 'I found it' },
  { name: 'Fix', target: '#features', tab: 'console',
    text: () => 'On the feature causing it, pick that segment and press <b>Override off</b>.',
    why: 'A segment override changes the flag for that cohort only, live and reversible. Disabling for everyone is a full rollback.' },
];

export function createGuide({ showTab }) {
  let words = { one: 'crew member', many: 'crew' }, detailed = true, active = false, ack = false, last = {}, drawn = '';
  let visible = store.get('sh_guide') !== 'off';

  const clearSpotlight = () => document.querySelectorAll('.spotlight').forEach((el) => el.classList.remove('spotlight'));
  const current = () => {
    if (!last.seenFailing) return 0;
    if (!last.seenHealthy) return 1;
    if (!ack && !last.proposed) return 2;
    return 3;
  };

  function draw() {
    const box = $('#guide');
    const show = active && visible;
    box.hidden = !show;
    if (!show) { clearSpotlight(); drawn = ''; return; }
    const i = current(), step = STEPS[i];
    const key = `${i}|${detailed}|${words.one}|${!!last.retry}`;
    if (key === drawn) return; // redraw only on a real change so focus and animations survive the 1 s poll
    drawn = key;
    box.innerHTML = `<ol class="guide-track" aria-label="Progress">${STEPS.map((s, n) => `<li class="${n < i ? 'done' : n === i ? 'now' : ''}"${n === i ? ' aria-current="step"' : ''}><span>${n < i ? '✓' : n + 1}</span>${esc(s.name)}</li>`).join('')}</ol>
      <div class="guide-now" role="status">
        <p class="guide-text">${last.retry ? `<em>Some ${words.many} are still failing. Try again.</em> ` : ''}${step.text(words)}</p>
        ${detailed ? `<p class="guide-why">${step.why}</p>` : ''}
      </div>
      <div class="guide-actions">
        ${step.manual ? `<button type="button" class="btn small primary" data-g="ack">${step.manual}</button>` : ''}
        <button type="button" class="btn small" data-g="show">Show me</button>
        <button type="button" class="btn small ghost" data-g="hide">Hide guide</button>
      </div>`;
    clearSpotlight();
    if (detailed) $(step.target).classList.add('spotlight');
  }

  $('#guide').addEventListener('click', (e) => {
    const action = e.target.closest('[data-g]')?.dataset.g;
    if (action === 'ack') { ack = true; draw(); }
    if (action === 'hide') api.toggle(false);
    if (action === 'show') {
      const step = STEPS[current()];
      showTab(step.tab);
      const target = $(step.target);
      target.scrollIntoView({ block: matchMedia('(max-width: 1080px)').matches ? 'center' : 'nearest', behavior: 'smooth' });
      target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash');
    }
  });

  const api = {
    start(options) { words = options.words; detailed = options.detailed; active = true; ack = false; last = {}; drawn = ''; draw(); },
    stop() { active = false; draw(); },
    update(progress) { last = progress; draw(); },
    toggle(on = !visible) { visible = on; store.set('sh_guide', on ? 'on' : 'off'); drawn = ''; draw(); return visible; },
    get visible() { return visible; },
  };
  return api;
}
