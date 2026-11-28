import { reducedMotion } from './util.js';

/** Slow three-layer parallax starfield. Draws once if the user prefers reduced motion. */
export function startStars(canvas) {
  const g = canvas.getContext('2d');
  let w = 0, h = 0, raf = 0;
  const layers = [
    { n: 60, speed: 0.02, size: 0.8, alpha: 0.35 },
    { n: 40, speed: 0.05, size: 1.1, alpha: 0.55 },
    { n: 18, speed: 0.11, size: 1.6, alpha: 0.85 },
  ].map((l) => ({ ...l, stars: [] }));

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const l of layers) l.stars = Array.from({ length: l.n }, () => ({ x: Math.random() * w, y: Math.random() * h, t: Math.random() * 6.28 }));
    draw(0);
  }

  function draw(dt) {
    g.clearRect(0, 0, w, h);
    for (const l of layers) {
      for (const s of l.stars) {
        s.x -= l.speed * dt; if (s.x < 0) { s.x = w; s.y = Math.random() * h; }
        s.t += dt * 0.002;
        g.globalAlpha = l.alpha * (0.7 + 0.3 * Math.sin(s.t));
        g.fillStyle = '#cfe9ff';
        g.fillRect(s.x, s.y, l.size, l.size);
      }
    }
  }

  let last = performance.now();
  function frame(now) {
    draw(Math.min(48, now - last)); last = now;
    raf = requestAnimationFrame(frame);
  }

  resize();
  window.addEventListener('resize', resize);
  if (!reducedMotion()) raf = requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (!document.hidden && !reducedMotion()) { last = performance.now(); raf = requestAnimationFrame(frame); }
  });
}
