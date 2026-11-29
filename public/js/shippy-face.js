// Shippy's face and feelings. The body is Open Bot Avatar (MIT, vendored). Each feeling here is a pose of our own: how
// the body tilts, bounces and squashes and what the eyes do, plus a colour and sometimes a few floating marks. With
// reduced motion the library holds still poses and no marks are thrown.
import { reducedMotion } from './util.js';
import { mountAvatar } from '../vendor/open-bot-avatar/dom/index.js';
import { validateAvatar } from '../vendor/open-bot-avatar/index.js';

// a little ship's drone: a domed hull with two stubby fins
const DEFINITION = { version: 1, id: 'shippy', name: 'Shippy', body: { path: 'M50 10 C71 10 85 25 85 47 L85 56 L94 66 L94 80 L80 76 C73 86 62 90 50 90 C38 90 27 86 20 76 L6 80 L6 66 L15 56 L15 47 C15 25 29 10 50 10 Z' }, eyes: { x: 50, y: 48, spacing: 17, scale: 1.15 } };

const TEAL = '#2ee6bd', AMBER = '#e4a324', CORAL = '#ff8a6b', SLATE = '#8fa6bd', GOLD = '#f5c451', LILAC = '#b7a6ff';
const age = (ctx) => (Number.isFinite(ctx.stateAge) ? ctx.stateAge : 10);
/** 1 at the start, easing to 0 over `s` seconds: for things that happen once. */
const burst = (ctx, s) => (ctx.reducedMotion ? 0 : Math.max(0, 1 - age(ctx) / s) ** 1.5);

/** A pose starts from the resting one, so every feeling still breathes and blinks. */
const feel = (id, shape, pace = 1) => ({ id, pose(ctx) { const pose = ctx.rest(pace); shape(pose, ctx); return pose; } });

export const FEELINGS = {
  idle: { state: 'idle', colour: TEAL, label: 'Ready to help' },
  thinking: { state: 'thinking', colour: LILAC, label: 'Thinking…' },
  celebrate: { state: 'done', mood: 'happy', colour: GOLD, label: 'Celebrating!', marks: ['✦', 14], css: 'party' },
  hello: { colour: TEAL, label: 'Hello!', marks: ['✦', 4], state: feel('hello', (p, c) => { p.roll += 13 * c.wave(0.75) * burst(c, 2.4); p.lift -= 2.6 * Math.abs(c.wave(1.5)) * burst(c, 2.4); p.eyes = { arc: 1, slit: 0 }; p.gazeY = 0; }) },
  listening: { colour: TEAL, label: 'Listening…', state: feel('listening', (p, c) => { p.pitch += 0.17; p.roll = 5 + 1.5 * c.wave(2.6); p.gazeX = -0.2 + 0.5 * c.wave(1.9); p.gazeY = 0.85; p.sy = 1.03; }) },
  happy: { colour: TEAL, label: 'Happy to help', marks: ['✦', 3], state: feel('happy', (p, c) => { const hop = Math.abs(c.wave(0.9)) * burst(c, 1.8); p.lift -= 3.4 * hop; p.sy += 0.07 * hop; p.sx -= 0.04 * hop; p.eyes = { arc: 1, slit: 0 }; p.gazeX = 0; p.gazeY = 0; }) },
  proud: { colour: GOLD, label: 'Nicely done', marks: ['✦', 6], state: feel('proud', (p) => { p.pitch -= 0.2; p.sy = 1.06; p.sx = 0.97; p.eyes = { arc: 1, slit: 0 }; p.gazeY = -0.3; }) },
  curious: { colour: TEAL, label: 'Hmm, which one?', marks: ['?', 2], state: feel('curious', (p, c) => { p.roll = 15 + 2 * c.wave(2.2); p.yaw += 0.2 * c.wave(3.4); p.gazeX = 0.5 * c.wave(3.4); p.gazeY = -0.35; p.squintL = 0.4; p.squintR = 0; }) },
  confused: { colour: SLATE, label: 'Not sure about that', marks: ['?', 3], state: feel('confused', (p, c) => { p.roll = -9 + 9 * c.wave(1.7) * burst(c, 2.6); p.gazeX = 0.75 * c.wave(1.1); p.gazeY = -0.2; p.squintL = 0.05; p.squintR = 0.55; }) },
  nope: { colour: CORAL, label: 'No spoilers', css: 'shake', state: feel('nope', (p, c) => { p.yaw += 0.55 * c.wave(0.42) * burst(c, 1.5); p.eyes = { arc: 0, slit: 0.35 }; p.squintL = 0.35; p.squintR = 0.35; p.gazeY = 0; }) },
  alert: { colour: AMBER, label: 'Something is wrong!', marks: ['!', 3], css: 'jolt', state: feel('alert', (p, c) => { p.yaw += 0.3 * c.wave(1.15); p.gazeX = 0.9 * c.wave(1.15); p.gazeY = -0.1; p.sy = 1.08 + 0.06 * burst(c, 0.9); p.sx = 0.95; p.lift -= 3 * burst(c, 0.5); p.blink = 0; }, 0.6) },
  surprised: { colour: TEAL, label: 'Oh!', marks: ['!', 1], css: 'jolt', state: feel('surprised', (p, c) => { p.sy = 1 + 0.18 * burst(c, 0.9); p.sx = 1 - 0.1 * burst(c, 0.9); p.lift -= 5 * burst(c, 0.7); p.blink = 0; p.gazeX = 0; p.gazeY = 0; }) },
  sad: { colour: SLATE, label: 'That one got away', marks: ['·', 3], state: feel('sad', (p, c) => { p.pitch += 0.28; p.lift += 2.2; p.sy = 0.93; p.sx = 1.04; p.roll = -4 + c.wave(5); p.eyes = { arc: 0, slit: 0.55 }; p.gazeY = 0.95; p.gazeX = 0; }, 1.8) },
  wink: { colour: TEAL, label: 'Got it', marks: ['✦', 2], state: feel('wink', (p, c) => { const w = age(c) < 0.9; p.roll = 12 * (w ? 1 : 0.4); p.lift -= 2 * burst(c, 0.7); p.eyes = { arc: w ? 1 : 0.2, slit: 0 }; p.squintL = 0; p.squintR = w ? 0.85 : 0.05; p.gazeX = 0.25; p.gazeY = -0.1; }) },
  dizzy: { colour: LILAC, label: 'Whoa, dizzy…', marks: ['✦', 8], css: 'dizzy', state: feel('dizzy', (p, c) => { const spin = burst(c, 3); p.roll = 22 * c.wave(0.8) * spin; p.yaw += 0.5 * c.wave(1.1) * spin; p.gazeX = c.wave(0.55) * spin; p.gazeY = c.wave(0.55, 1.57) * spin; p.squintL = 0.3; p.squintR = 0.55; }) },
  sleepy: { colour: SLATE, label: 'Dozing', marks: ['z', 3], loop: true, state: feel('sleepy', (p, c) => { p.pitch += 0.2; p.roll = 8 + 2 * c.wave(6); p.lift += 1.4; p.sy = 1 + 0.035 * c.wave(4.6); p.sx = 1 - 0.02 * c.wave(4.6); p.eyes = { arc: 0, slit: 0.96 }; p.blink = 0; p.gazeY = 0.6; p.gazeX = 0; }, 2.2) },
};

/**
 * One director for every face on screen (the small one in the header and the big one in the panel).
 * play(feeling, ms) shows a feeling and drifts back to rest after `ms`; 0 keeps it until the next one.
 */
export function createDirector({ onLabel } = {}) {
  const faces = [];
  let now = 'idle', timer = 0, thrower = 0;
  const checked = validateAvatar(DEFINITION);

  function add(host, { follow = true } = {}) {
    if (!checked.ok) { console.warn('Shippy avatar:', checked.errors.join('; ')); host.textContent = 'S'; return; }
    try {
      const avatar = mountAvatar(host, { definition: checked.value, color: TEAL, eyeColor: '#07231d', followPointer: follow, label: '' });
      faces.push({ host, avatar, follow });
    } catch (e) { console.warn('Shippy avatar unavailable:', e.message); host.textContent = 'S'; }
  }

  /** A few marks drift up from each visible face. Positions are set through the DOM, as the security policy requires. */
  function toss(symbol, count) {
    if (reducedMotion()) return;
    for (const { host } of faces) {
      if (!host.checkVisibility?.()) continue;
      const small = host.clientWidth < 44;
      for (let i = 0; i < (small ? Math.ceil(count / 3) : count); i++) {
        const mark = document.createElement('i');
        mark.className = `sh-mark ${symbol === '✦' ? 'star' : ''}`;
        mark.textContent = symbol;
        const angle = Math.random() * Math.PI - Math.PI;
        const reach = (small ? 16 : 30) + Math.random() * (small ? 12 : 34);
        mark.style.setProperty('--x', `${(Math.cos(angle) * reach).toFixed(1)}px`);
        mark.style.setProperty('--y', `${(Math.sin(angle) * reach - 6).toFixed(1)}px`);
        mark.style.setProperty('--delay', `${Math.round(Math.random() * 380)}ms`);
        mark.style.setProperty('--size', `${(small ? 8 : 11) + Math.round(Math.random() * 6)}px`);
        host.append(mark);
        setTimeout(() => mark.remove(), 2000);
      }
    }
  }

  function play(name, ms = 2600) {
    const feeling = FEELINGS[name] || FEELINGS.idle;
    now = FEELINGS[name] ? name : 'idle';
    clearTimeout(timer);
    clearInterval(thrower);
    for (const { host, avatar, follow } of faces) {
      // eyes follow the pointer only while resting: a feeling decides where it looks
      avatar.update({ state: feeling.state || 'idle', mood: feeling.mood || 'neutral', color: feeling.colour, followPointer: follow && now === 'idle' });
      host.classList.remove('sh-fx-shake', 'sh-fx-jolt', 'sh-fx-party', 'sh-fx-dizzy');
      if (feeling.css && !reducedMotion()) { void host.offsetWidth; host.classList.add(`sh-fx-${feeling.css}`); }
    }
    if (feeling.marks) {
      toss(...feeling.marks);
      if (feeling.loop) thrower = setInterval(() => toss(feeling.marks[0], 1), 1300);
    }
    onLabel?.(feeling.label, now);
    if (ms && now !== 'idle') timer = setTimeout(() => play('idle', 0), ms);
  }

  return { add, play, get feeling() { return now; } };
}
