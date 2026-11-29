// A page that turns like paper, driven by one number: 0 lies flat where it started, 1 lies flat on the other side.
// The leaf is cut into narrow strips hinged one to the next, so it bends as it goes: the part at the spine leads and the
// free edge trails. The same function draws an automatic turn and one held by the pointer. Styles are set through the
// DOM (never markup attributes), as the content security policy requires.

const STRIPS = 14;
const CURL = 58; // degrees of bend at the middle of a turn

const div = (cls, ...children) => { const el = document.createElement('div'); el.className = cls; el.append(...children); return el; };

/** A still copy of a page: no ids, nothing focusable, live 3D replaced by whatever the caller draws instead. */
export function still(page, tidy) {
  const copy = page.cloneNode(true);
  for (const el of copy.querySelectorAll('[id]')) el.removeAttribute('id');
  tidy?.(copy);
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  return copy;
}

/**
 * Build the leaf and what lies under it inside `book`.
 *   forward  the right-hand page lifts and lands on the left
 *   front    the page you were reading; back  the page that will lie there afterwards
 *   under    the old page on the far side, which stays until the leaf covers it (null when there is none)
 *   rigid    a cover board does not bend
 * Returns { draw(progress, bend, lean), play(from, to, ms, done), stop(), remove() }.
 */
export function makeLeaf(book, { forward, front, back, under, rigid, tidy }) {
  const width = book.clientWidth / 2;
  const count = rigid ? 1 : STRIPS;
  const stripWidth = width / count;
  const side = forward ? 'right' : 'left';
  const leaf = div(`mn-leaf ${side}`);
  const strips = [], shades = [];

  const slice = (faceName, page, offset) => {
    const copy = still(page, tidy);
    copy.style.width = `${width}px`;
    copy.style.left = `${-offset}px`;
    const shade = div('mn-shade');
    const el = div(`mn-slice ${faceName}`, copy, shade);
    return { el, shade };
  };

  let parent = leaf;
  for (let i = 0; i < count; i++) {
    const strip = div('mn-strip');
    strip.style.width = `${stripWidth}px`;
    if (i > 0) strip.style[forward ? 'left' : 'right'] = '100%';
    // i counts outwards from the spine. Which slice of each page this strip carries depends on which side it is on.
    const fromSpine = i * stripWidth, fromEdge = width - (i + 1) * stripWidth;
    const a = slice('front', front, forward ? fromSpine : fromEdge);
    const b = slice('back', back, forward ? fromEdge : fromSpine);
    strip.append(a.el, b.el);
    parent.append(strip);
    parent = strip;
    strips.push(strip);
    shades.push([a.shade, b.shade]);
  }

  const cast = div(`mn-cast ${forward ? 'left' : 'right'}`);
  const below = under ? div(`mn-under ${forward ? 'left' : 'right'}`, still(under, tidy)) : null;
  if (below) book.append(below);
  book.append(cast, leaf);

  const sign = forward ? -1 : 1;
  let progress = 0, frame = 0;

  function draw(p, bend = CURL, lean = 0) {
    progress = Math.max(0, Math.min(1, p));
    const lift = Math.sin(Math.PI * progress);
    const curl = rigid ? 0 : lift * bend;
    let angle = 0;
    for (let i = 0; i < count; i++) {
      const absolute = 180 * progress + (count > 1 ? curl * (0.5 - i / (count - 1)) : 0);
      const local = i === 0 ? absolute : absolute - angle;
      angle = absolute;
      strips[i].style.transform = `rotateY(${(sign * local).toFixed(3)}deg)`;
      // paper is darkest where it stands on edge; a soft highlight runs along the bend
      const tilt = Math.abs(Math.sin((absolute * Math.PI) / 180));
      const sheen = rigid ? 0 : Math.max(0, Math.sin((i / count) * Math.PI * 2 + progress * 3)) * 0.07 * lift;
      shades[i][0].style.opacity = String(Math.max(0, tilt * 0.34 - sheen));
      shades[i][1].style.opacity = String(Math.max(0, tilt * 0.3 - sheen));
    }
    leaf.style.transform = `translateZ(${(lift * 2).toFixed(2)}px) rotateX(${(lift * lean).toFixed(2)}deg)`;
    cast.style.opacity = String(lift * 0.55);
    cast.style.transform = `scaleX(${(0.35 + 0.65 * Math.min(1, progress * 1.4)).toFixed(3)})`;
  }

  const stop = () => { cancelAnimationFrame(frame); frame = 0; };
  const remove = () => { stop(); leaf.remove(); cast.remove(); below?.remove(); };

  /** Move from where the leaf is to `to`, easing out; `done` runs once. */
  function play(to, ms, done, bend = CURL) {
    stop();
    const from = progress, began = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - began) / ms);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      draw(from + (to - from) * eased, bend);
      if (t < 1) frame = requestAnimationFrame(tick);
      else { frame = 0; done(); }
    };
    frame = requestAnimationFrame(tick);
  }

  draw(0);
  return { draw, play, stop, remove, get progress() { return progress; } };
}

/**
 * Where a held page stands: it is at 0 where it was grabbed and reaches 1 when the pointer has travelled to the far edge
 * of the facing page, following the same arc the paper's edge would.
 */
export function dragProgress({ startX, x, spineX, width, forward }) {
  const dir = forward ? 1 : -1;
  const fromSpine = Math.max(0, dir * (startX - spineX));
  const travelled = Math.max(0, dir * (startX - x));
  const reach = fromSpine + width;
  const u = Math.max(-1, Math.min(1, 1 - (2 * travelled) / reach));
  return Math.acos(u) / Math.PI;
}

/** Let go: finish the turn if it is past halfway or was flicked that way; otherwise the page falls back. */
export const shouldFinish = (progress, speed) => progress > 0.5 || (speed > 0.45 && progress > 0.06);
