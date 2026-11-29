// Shippy, the helper bot. Its face and feelings are in shippy-face.js; its knowledge and conversation are in
// shippy-brain.js, which needs no model. When a model is chosen it may reword a note. Shippy can navigate and point:
// every action it can take is in the `actions` it is given, and none of them changes a flag.
import { $, api, reducedMotion, store } from './util.js';
import { respond, complete, SUGGESTIONS } from './shippy-brain.js';
import { createDirector } from './shippy-face.js';
import { icon } from './icons.js';

const KEPT = 40; // messages remembered for this browser tab
const DOZE_MS = 75000;
const POKES = [['wink', 'Hi there.'], ['happy', 'That tickles.'], ['surprised', 'Oh! Yes?'], ['proud', 'At your service.'], ['curious', 'Did you want to ask something?']];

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
  const director = createDirector({ onLabel: (label, feeling) => { $('#shMood').textContent = label; panel.dataset.feeling = feeling; launcher.dataset.feeling = feeling; } });
  director.add($('#shFaceSmall'));
  const mood = (feeling, ms) => director.play(feeling, ms);
  let big = false, model = null, busy = false, picked = -1, tour = null, dozing = 0, pokes = [], quiet = store.get('sh_shippy_quiet') === 'on';

  /* ---- dozing off, and waking ---- */
  function wake() {
    clearTimeout(dozing);
    if (director.feeling === 'sleepy') mood('surprised', 1200);
    dozing = setTimeout(() => { if (!busy) mood('sleepy', 0); }, DOZE_MS);
  }

  /** What the face does about an answer. */
  const feelingFor = (local) => (local.kind === 'spoiler' ? 'nope' : local.kind === 'unknown' ? 'confused' : local.kind === 'clarify' ? 'curious' : local.run ? 'wink' : 'happy');

  /** Text arrives a few characters at a time; a click shows it all at once. The whole text is there for screen readers. */
  function reveal(node, text) {
    if (reducedMotion() || text.length < 24) { node.textContent = text; return; }
    node.setAttribute('aria-label', text);
    const step = Math.max(2, Math.ceil(text.length / 28));
    let shown = 0;
    const finish = () => { clearInterval(timer); node.textContent = text; node.removeAttribute('aria-label'); };
    const timer = setInterval(() => { shown += step; if (shown >= text.length) return finish(); node.textContent = text.slice(0, shown); scroll(); }, 15);
    node.addEventListener('click', finish, { once: true });
  }

  /** Screen answers as something to look at. Built node by node: nothing is ever treated as HTML. */
  function card(data) {
    const box = el('div', `sh-card ${data.type}`);
    if (data.type === 'status') {
      const meter = el('progress'); meter.max = data.total; meter.value = data.total - data.affected;
      meter.setAttribute('aria-label', `${data.total - data.affected} of ${data.total} healthy`);
      box.append(meter, el('small', '', `${data.total - data.affected} healthy · ${data.affected} affected`));
    } else if (data.type === 'flag') box.append(el('span', `sh-pill ${data.on ? 'on' : 'off'}`, data.on ? 'On by default' : 'Off by default'));
    else if (data.type === 'person') {
      box.append(el('span', `sh-pill ${data.failing ? 'bad' : 'on'}`, data.failing ? 'Failing' : 'Healthy'));
      const table = el('table');
      for (const [k, v] of data.rows) { const row = el('tr'); row.append(el('th', '', k), el('td', '', v)); table.append(row); }
      const chips = el('div', 'sh-flags');
      for (const [name, reason] of data.chips) { const chip = el('span', '', name); chip.title = reason; chips.append(chip); }
      box.append(table, chips);
    } else if (data.type === 'compare') {
      const table = el('table');
      const head = el('tr'); head.append(el('th', '', 'Trait'), ...data.heads.map(([name, failing]) => el('th', failing ? 'bad' : 'ok', name)));
      table.append(head);
      for (const [k, a, b, differs] of data.rows) { const row = el('tr', differs ? 'differs' : ''); row.append(el('th', '', k), el('td', '', a), el('td', '', b)); table.append(row); }
      box.append(table);
    }
    return box;
  }

  function welcome() {
    const message = line('bot', 'Hello, I am Shippy. Ask me anything about this app, or pick one. I work without any AI model.', false);
    const tiles = el('div', 'sh-tiles');
    for (const [glyph, title, text, run] of [
      ['compass', 'What now?', 'The next step', { run: 'ask', arg: 'What should I do now?' }],
      ['spark', 'Show me around', 'A guided tour', { run: 'tour' }],
      ['code', 'My own project', 'Use it for real', { run: 'ask', arg: 'How do I use it on my own project?' }],
      ['help', 'Commands', 'Type / to see them', { run: 'ask', arg: '/help' }],
    ]) {
      const tile = el('button'); tile.type = 'button';
      const mark = el('span', 'sh-tile-icon'); mark.innerHTML = icon(glyph); // our own fixed icon markup
      tile.append(mark, el('b', '', title), el('small', '', text));
      tile.onclick = () => perform(run);
      tiles.append(tile);
    }
    message.append(tiles);
  }

  /* ---- a word from the launcher when something happens in the app ---- */
  let bubbleTimer = 0;
  function bubble(text) {
    const note = $('#shBubble');
    clearTimeout(bubbleTimer);
    if (!text || quiet || !panel.hidden) { note.hidden = true; return; }
    $('#shBubbleText').textContent = text;
    note.hidden = false;
    bubbleTimer = setTimeout(() => { note.hidden = true; }, 7000);
  }
  const EVENTS = {
    start: (d) => ['alert', 3200, `Incident! ${d.affected} of ${d.total} affected. Ask me “what now?”`],
    better: (d) => ['happy', 2600, `Better: ${d.affected} still affected.`],
    worse: (d) => ['surprised', 2200, `Careful: now ${d.affected} affected.`],
    resolved: (d) => ['celebrate', 6500, d.practice ? 'Fixed! You have the idea.' : 'Fixed, and Flagsmith agrees. Brilliant!'],
    failed: () => ['sad', 5000, 'That one got away. Want to look at what happened?'],
    hint: () => ['wink', 2200, ''],
  };
  window.addEventListener('sh:event', (e) => {
    const react = EVENTS[e.detail && e.detail.type];
    if (!react) return;
    const [feeling, ms, text] = react(e.detail);
    mood(feeling, ms);
    bubble(text);
    wake();
  });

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
    clearTimeout(dozing);
    hideOptions();
    line('you', q);
    input.value = '';
    const local = respond(q, context(), memory);
    if (local.run && local.run.name === 'clear') { busy = false; return clear(); }
    mood('thinking', 0);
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
    const words = holder.querySelector('p');
    // a card carries the detail, so the line above it stays short
    const shownText = local.card ? local.text.split('\n')[0] : text;
    reveal(words, shownText);
    if (local.card) holder.append(card(local.card));
    history.write([...history.read(), { who: 'bot', text }]);
    if (local.readAs) by = `${by}${by ? ' · ' : ''}I read ${local.readAs}`;
    if (by) holder.append(el('small', '', by));
    if (text !== local.text) { // a model reworded it: the exact note is one click away, to check it against
      const source = el('details');
      source.append(el('summary', '', 'Show the exact note'), el('p', '', local.text));
      holder.append(source);
    }
    buttons(holder, local.actions);
    mood(feelingFor(local), 2600);
    wake();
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
    mood('wink', 1600);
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
    if (tour.at >= tour.steps.length || (context().view === 'game' ? 'game' : 'home') !== tour.view) { endTour(); line('bot', 'That is the tour. Ask me about any of it.', false); mood('proud', 2400); return; }
    const [selector, text] = tour.steps[tour.at];
    const node = document.querySelector(selector);
    node.classList.add('sh-spot');
    node.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    const message = line('bot', `${tour.at + 1} of ${tour.steps.length}. ${text}`, false);
    buttons(message, [{ label: tour.at + 1 === tour.steps.length ? 'Finish' : 'Next', run: 'tourNext' }, { label: 'Stop the tour', run: 'tourStop' }]);
    const [next, stop] = message.querySelectorAll('.sh-actions button');
    const retire = () => { next.disabled = stop.disabled = true; };
    next.onclick = () => { retire(); step(); };
    mood('curious', 1800);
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
      director.add($('#shFace'));
      const past = history.read();
      if (past.length) for (const m of past) line(m.who === 'you' ? 'you' : 'bot', m.text, false);
      else welcome();
    }
    bubble('');
    suggest();
    input.focus({ preventScroll: true });
    mood('hello', 2400);
    wake();
    await refreshModel();
  }
  function close(refocus = true) {
    endTour();
    hideOptions();
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    mood('idle', 0);
    if (refocus) launcher.focus({ preventScroll: true });
  }

  launcher.onclick = () => (panel.hidden ? open() : close());
  launcher.addEventListener('pointerenter', () => { wake(); if (panel.hidden && director.feeling === 'idle') mood('curious', 1400); });
  $('#shBubbleText').onclick = () => { bubble(''); open(); };
  $('#shBubbleClose').onclick = () => bubble('');
  // clicking the face gets a reaction; keep at it and it gets dizzy
  $('#shFaceButton').onclick = () => {
    if (director.feeling === 'dizzy') return; // let it get its balance back
    const now = Date.now();
    pokes = [...pokes.filter((t) => now - t < 2600), now];
    clearTimeout(dozing);
    if (pokes.length >= 5) { pokes = []; mood('dizzy', 3200); } else { const [feeling] = POKES[Math.floor(Math.random() * POKES.length)]; mood(feeling, 1900); $('#shMood').textContent = POKES.find((p) => p[0] === feeling)[1]; }
    wake();
  };
  const syncQuiet = () => { const b = $('#shQuiet'); b.setAttribute('aria-pressed', String(quiet)); b.title = quiet ? 'Pop-up notes are off' : 'Pop-up notes are on'; b.setAttribute('aria-label', b.title); b.classList.toggle('off', quiet); };
  $('#shQuiet').onclick = () => { quiet = !quiet; store.set('sh_shippy_quiet', quiet ? 'on' : 'off'); syncQuiet(); mood(quiet ? 'wink' : 'happy', 1500); };
  $('#shWide').onclick = () => { const wide = panel.classList.toggle('wide'); $('#shWide').setAttribute('aria-pressed', String(wide)); scroll(); };
  syncQuiet();
  wake();
  $('#shClose').onclick = () => close();
  $('#shModels').onclick = () => perform({ run: 'models' });
  $('#shForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const chosen = picked >= 0 ? options.children[picked]?.dataset.text : null;
    send(chosen || input.value);
  });
  input.addEventListener('input', () => { showOptions(); if (!busy) { if (input.value) mood('listening', 0); else mood('idle', 0); } wake(); });
  input.addEventListener('blur', () => setTimeout(() => { hideOptions(); if (!busy && director.feeling === 'listening') mood('idle', 0); }, 150));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!options.hidden) { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); } }
    else if (e.key === 'Tab' && !options.hidden && !e.shiftKey) { e.preventDefault(); input.value = options.children[Math.max(0, picked)].dataset.text; hideOptions(); }
    else if (e.key === 'Escape' && !options.hidden) { e.stopPropagation(); hideOptions(); }
  });
  brain.addEventListener('change', () => store.set('sh_shippy_model', brain.checked ? 'on' : 'off'));
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } e.stopPropagation(); }); // typing here must not trigger app shortcuts
}
