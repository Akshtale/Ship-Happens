// Shippy, the helper bot. The face is Open Bot Avatar (MIT, vendored); the knowledge and conversation are in
// shippy-brain.js, which needs no model. When a model is chosen it may reword a note. Shippy can navigate and point:
// every action it can take is in the `actions` it is given, and none of them changes a flag.
import { $, api, reducedMotion, store } from './util.js';
import { respond, complete, SUGGESTIONS } from './shippy-brain.js';
import { mountAvatar } from '../vendor/open-bot-avatar/dom/index.js';
import { validateAvatar } from '../vendor/open-bot-avatar/index.js';

// a little ship's drone: a domed hull with two stubby fins
const DEFINITION = { version: 1, id: 'shippy', name: 'Shippy', body: { path: 'M50 10 C71 10 85 25 85 47 L85 56 L94 66 L94 80 L80 76 C73 86 62 90 50 90 C38 90 27 86 20 76 L6 80 L6 66 L15 56 L15 47 C15 25 29 10 50 10 Z' }, eyes: { x: 50, y: 48, spacing: 17, scale: 1.15 } };
const KEPT = 40; // messages remembered for this browser tab

const faces = [];
function face(host) {
  const checked = validateAvatar(DEFINITION);
  if (!checked.ok) { console.warn('Shippy avatar:', checked.errors.join('; ')); host.textContent = 'S'; return; }
  try { faces.push(mountAvatar(host, { definition: checked.value, color: '#2ee6bd', eyeColor: '#07231d', followPointer: true, label: '' })); }
  catch (e) { console.warn('Shippy avatar unavailable:', e.message); host.textContent = 'S'; }
}
let calm = 0;
function mood(state, feeling = 'neutral', back = 0) {
  clearTimeout(calm);
  for (const f of faces) f.update({ state, mood: feeling });
  if (back) calm = setTimeout(() => mood('idle'), back);
}

const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
const history = {
  read() { try { return JSON.parse(sessionStorage.getItem('sh_chat') || '[]'); } catch { return []; } },
  write(list) { try { sessionStorage.setItem('sh_chat', JSON.stringify(list.slice(-KEPT))); } catch { /* storage is optional */ } },
};

/** The guided tour: what to point at on each screen. Missing or hidden parts are skipped. */
const TOURS = {
  home: [['.hero', 'This is the overview: what the app is for, with the ship.'], ['.home-missions', 'The incident scenarios. Start with the walkthrough.'], ['.how', 'The three Flagsmith capabilities every incident uses.'], ['.home-own', 'How to run the same triage on your own project.'], ['#btnHelp', 'The Flight Manual lives here.'], ['#btnModels', 'Connect a model here, if you want one. Everything works without it.']],
  game: [['.hud', 'Time left, how many people are affected, and the status.'], ['#guide', 'The next-step guide tells you what to do now.'], ['#panel-console', 'The console: flags with their release notes, and the segment rules.'], ['#vessel', 'The systems. A failing one glows and its pin turns amber or red.'], ['#crew', 'The people. Red cards are failing. Select one to inspect them.'], ['#panel-inspect', 'Their traits, what Flagsmith gave them and why. The Flagsmith tab shows the real API calls.'], ['#btnAgent', 'The incident agent proposes a fix. You approve every change.'], ['#btnHint', 'A hint, if you are stuck.']],
};

export function startShippy({ context, actions }) {
  const launcher = $('#btnShippy'), panel = $('#shippy'), log = $('#shLog'), input = $('#shInput'), chips = $('#shChips'), brain = $('#shBrain'), options = $('#shSuggest');
  const memory = {};
  face($('#shFaceSmall'));
  let big = false, model = null, busy = false, picked = -1, tour = null;

  /* ---- messages ---- */
  const scroll = () => { log.scrollTop = log.scrollHeight; };
  function line(who, text, keep = true) {
    const message = el('div', `sh-msg ${who}`);
    message.append(el('p', '', text)); // never HTML: a model or a question could contain anything
    log.append(message);
    scroll();
    if (keep && text) history.write([...history.read(), { who: who.split(' ')[0], text }]);
    return message;
  }
  function perform(action) {
    if (action.run === 'ask') return send(action.arg);
    if (action.run === 'tour') return startTour();
    if (action.run === 'clear') return clear();
    const name = action.run || action.name;
    if (!Object.hasOwn(actions, name)) return undefined;
    if (actions[name](action.arg) === false) return void line('bot', 'That is only available while an incident is running.', false);
    // get out of the way of whatever was opened; switching the theme or selecting someone keeps the chat open
    if (!['theme', 'select', 'panel', 'details'].includes(name)) close(false);
    return undefined;
  }
  function buttons(message, list) {
    if (!list.length) return;
    const row = el('div', 'sh-actions');
    for (const a of list) {
      if (a.run === 'link') {
        const anchor = el('a', '', a.label);
        anchor.href = a.arg; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer';
        row.append(anchor);
        continue;
      }
      const b = el('button', '', a.label);
      b.type = 'button';
      b.onclick = () => perform(a);
      row.append(b);
    }
    message.append(row);
    scroll();
  }

  function suggest() {
    const list = SUGGESTIONS[context().view === 'game' ? 'game' : 'home'];
    chips.replaceChildren(...list.map((q) => { const b = el('button', '', q); b.type = 'button'; b.onclick = () => send(q); return b; }));
  }

  async function send(question) {
    const q = String(question).trim().slice(0, 300);
    if (!q || busy) return;
    busy = true;
    hideOptions();
    line('you', q);
    input.value = '';
    const local = respond(q, context(), memory);
    if (local.run && local.run.name === 'clear') { busy = false; return clear(); }
    mood('thinking');
    const holder = line('bot typing', '', false);
    let text = local.text;
    let by = local.kind === 'screen' ? 'from your screen' : local.kind === 'note' ? 'from my notes' : '';
    // the model only rewords notes; the screen, commands, refusals and "I don't know" stay exactly as they are
    if (model && brain.checked && local.kind === 'note') {
      try {
        const r = await api('POST', '/shippy', { question: q });
        if (r.source === 'model') { text = r.answer; by = `${r.model}, from my notes`; } else if (r.reason) by = `from my notes (${r.reason})`;
      } catch { by = 'from my notes (the model could not be reached)'; }
    } else if (!reducedMotion()) await new Promise((r) => setTimeout(r, 260));
    holder.classList.remove('typing');
    holder.querySelector('p').textContent = text;
    history.write([...history.read(), { who: 'bot', text }]);
    if (local.readAs) by = `${by}${by ? ' · ' : ''}I read ${local.readAs}`;
    if (by) holder.append(el('small', '', by));
    if (text !== local.text) { // a model reworded it: the exact note is one click away, to check it against
      const source = el('details');
      source.append(el('summary', '', 'Show the exact note'), el('p', '', local.text));
      holder.append(source);
    }
    buttons(holder, local.actions);
    mood(local.kind === 'unknown' || local.kind === 'spoiler' || local.kind === 'clarify' ? 'waiting' : 'done', local.kind === 'note' || local.kind === 'screen' ? 'happy' : 'neutral', 2600);
    busy = false;
    suggest();
    if (local.run) {
      if (local.run.name === 'tour') startTour();
      else setTimeout(() => perform({ run: local.run.name, arg: local.run.arg }), reducedMotion() ? 0 : 450);
    }
  }

  function clear() {
    history.write([]);
    for (const key of Object.keys(memory)) delete memory[key];
    log.replaceChildren();
    line('bot', 'Cleared. What would you like to know?', false);
    suggest();
  }

  /* ---- autocomplete ---- */
  function hideOptions() { options.hidden = true; options.replaceChildren(); picked = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
  function showOptions() {
    const list = complete(input.value, context());
    if (!list.length) return hideOptions();
    options.replaceChildren(...list.map((item, i) => {
      const option = el('li');
      option.id = `shOpt${i}`; option.setAttribute('role', 'option'); option.setAttribute('aria-selected', 'false'); option.dataset.text = item.text;
      option.append(el('span', '', item.text), el('small', '', item.hint));
      option.addEventListener('pointerdown', (e) => { e.preventDefault(); send(item.text); });
      return option;
    }));
    options.hidden = false; picked = -1; input.setAttribute('aria-expanded', 'true');
    return undefined;
  }
  function move(step) {
    const all = [...options.children];
    if (!all.length) return;
    picked = (picked + step + all.length) % all.length;
    all.forEach((o, i) => o.setAttribute('aria-selected', String(i === picked)));
    input.setAttribute('aria-activedescendant', all[picked].id);
  }

  /* ---- the tour ---- */
  function endTour() { document.querySelector('.sh-spot')?.classList.remove('sh-spot'); tour = null; }
  function startTour() {
    endTour();
    const view = context().view === 'game' ? 'game' : 'home';
    tour = { view, steps: TOURS[view].filter(([sel]) => { const node = document.querySelector(sel); return node && node.checkVisibility(); }), at: -1 };
    if (!panel.hidden) step(); else open().then(step);
  }
  function step() {
    if (!tour) return;
    document.querySelector('.sh-spot')?.classList.remove('sh-spot');
    tour.at += 1;
    if (tour.at >= tour.steps.length || (context().view === 'game' ? 'game' : 'home') !== tour.view) { endTour(); line('bot', 'That is the tour. Ask me about any of it.', false); mood('done', 'happy', 2000); return; }
    const [selector, text] = tour.steps[tour.at];
    const node = document.querySelector(selector);
    node.classList.add('sh-spot');
    node.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    const message = line('bot', `${tour.at + 1} of ${tour.steps.length}. ${text}`, false);
    buttons(message, [{ label: tour.at + 1 === tour.steps.length ? 'Finish' : 'Next', run: 'tourNext' }, { label: 'Stop the tour', run: 'tourStop' }]);
    const [next, stop] = message.querySelectorAll('.sh-actions button');
    const retire = () => { next.disabled = stop.disabled = true; };
    next.onclick = () => { retire(); step(); };
    stop.onclick = () => { retire(); endTour(); line('bot', 'Tour stopped.', false); };
    next.focus({ preventScroll: true });
  }

  /* ---- the model, if one is chosen ---- */
  async function refreshModel() {
    model = await api('GET', '/agent').then((a) => a.model).catch(() => null);
    $('#shBrainRow').hidden = !model;
    $('#shBrainName').textContent = model ? `Word answers with ${model}` : '';
    $('#shModels').textContent = model ? 'Change model' : 'No model: connect one';
    if (model) brain.checked = store.get('sh_shippy_model') !== 'off';
  }
  window.addEventListener('sh:model', refreshModel);

  /* ---- opening and closing ---- */
  async function open() {
    panel.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    if (!big) {
      big = true;
      face($('#shFace'));
      const past = history.read();
      if (past.length) for (const m of past) line(m.who === 'you' ? 'you' : 'bot', m.text, false);
      else line('bot', 'Hello, I am Shippy. Ask how anything works, ask what to do next, or type / for commands. I work without any AI model.', false);
    }
    suggest();
    input.focus({ preventScroll: true });
    mood('done', 'happy', 1800);
    await refreshModel();
  }
  function close(refocus = true) {
    endTour();
    hideOptions();
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    mood('idle');
    if (refocus) launcher.focus({ preventScroll: true });
  }

  launcher.onclick = () => (panel.hidden ? open() : close());
  $('#shClose').onclick = () => close();
  $('#shModels').onclick = () => perform({ run: 'models' });
  $('#shForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const chosen = picked >= 0 ? options.children[picked]?.dataset.text : null;
    send(chosen || input.value);
  });
  input.addEventListener('input', showOptions);
  input.addEventListener('blur', () => setTimeout(hideOptions, 150));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!options.hidden) { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); } }
    else if (e.key === 'Tab' && !options.hidden && !e.shiftKey) { e.preventDefault(); input.value = options.children[Math.max(0, picked)].dataset.text; hideOptions(); }
    else if (e.key === 'Escape' && !options.hidden) { e.stopPropagation(); hideOptions(); }
  });
  brain.addEventListener('change', () => store.set('sh_shippy_model', brain.checked ? 'on' : 'off'));
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } e.stopPropagation(); }); // typing here must not trigger app shortcuts
}
