import { esc, reducedMotion } from './util.js';
import { ANCHORS as PIPELINE_ANCHORS, SHADOWS as PIPELINE_SHADOWS, PARCEL_SPACING, buildPipeline } from './pipeline3d.js';

// Real-time 3D views in plain WebGL: the vessel, and the checkout pipeline for storefront scenarios. Models are generated in code (no model files, textures or libraries), so the
// app keeps zero dependencies and its strict CSP. Everything that signals state is driven by live system status: damaged
// sections glow on the hull and each system has a numbered pin that matches the readout cards below the viewport.

const MAX_SYSTEMS = 6;
// Where each system lives on the hull (model space: +x is the nose, +y is up). System i uses anchor i.
const ANCHORS = [[2.7, 0.62, 0.25], [-2.9, 0.88, 0.2], [0.9, 1.72, 0.55], [-0.9, 0.12, 2.75], [4.5, -0.15, 0.35], [-2.8, -0.2, -2.05]];
const STATUS_RGB = { NOMINAL: [0, 0, 0], DEGRADED: [1.0, 0.6, 0.18], CRITICAL: [1.0, 0.16, 0.1], RECOVERING: [0.42, 0.78, 0.6] };

/* ---------------- materials: colour, gloss, emission (>2 blinks), hull plating ---------------- */
const mat = (color, gloss = 0.35, glow = 0, plate = 0) => ({ color, gloss, glow, plate });
const HULL = mat([0.56, 0.59, 0.62], 0.45, 0, 1);
const HULL_DARK = mat([0.27, 0.3, 0.34], 0.4, 0, 1);
const METAL = mat([0.15, 0.16, 0.18], 0.85);
const TRIM = mat([0.78, 0.3, 0.18], 0.4, 0, 0.5);
const GOLD = mat([0.62, 0.45, 0.18], 0.8);
const SOLAR = mat([0.045, 0.13, 0.34], 0.68);
const GLASS = mat([0.55, 0.82, 1.0], 0.9, 0.85);
const WINDOW = mat([1.0, 0.84, 0.55], 0.2, 0.95);
const THRUST = mat([0.45, 0.8, 1.0], 0, 1.5);
const NAV_RED = mat([1.0, 0.12, 0.08], 0, 2.6);
const NAV_GREEN = mat([0.15, 1.0, 0.35], 0, 2.6);

/* ---------------- geometry ---------------- */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function createMesh() {
  const data = []; // pos(3) normal(3) colour(3) gloss glow plate
  const vert = (p, n, m) => data.push(p[0], p[1], p[2], n[0], n[1], n[2], m.color[0], m.color[1], m.color[2], m.gloss, m.glow, m.plate);
  const tri = (a, b, c, na, nb, nc, m) => { vert(a, na, m); vert(b, nb, m); vert(c, nc, m); };
  /** Flat quad; the normal is pointed away from `inside`. */
  const quad = (a, b, c, d, m, inside) => {
    let n = norm(cross(sub(c, a), sub(d, b)));
    const out = sub([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2], inside);
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = [-n[0], -n[1], -n[2]];
    tri(a, b, c, n, n, n, m); tri(a, c, d, n, n, n, m);
  };

  /** A convex solid from two matching loops of points (used for boxes, wings and fins). */
  function solid(lower, upper, m) {
    const all = [...lower, ...upper];
    const mid = [0, 1, 2].map((i) => all.reduce((s, p) => s + p[i], 0) / all.length);
    const k = lower.length;
    for (let i = 0; i < k; i++) quad(lower[i], lower[(i + 1) % k], upper[(i + 1) % k], upper[i], m, mid);
    for (const loop of [lower, upper]) for (let i = 1; i < k - 1; i++) quad(loop[0], loop[i], loop[i + 1], loop[i + 1], m, mid);
  }
  /**
   * A box with chamfered edges. The chamfer takes the normals of the two faces it joins, so the shading rolls across it
   * and the edge catches light the way a machined part does.
   */
  function box(centre, size, m, bevel = Math.min(0.04, Math.min(...size) * 0.22)) {
    const half = size.map((v) => v / 2);
    const axis = (i, s) => [0, 1, 2].map((k) => (k === i ? s : 0));
    /** The corner of the face on axis i: full size along i, pulled in by the bevel along the other two. */
    const at = (i, signs) => [0, 1, 2].map((k) => centre[k] + signs[k] * (k === i ? half[k] : half[k] - bevel));
    const strip = (pts, normals) => { for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) tri(pts[a], pts[b], pts[c], normals[a], normals[b], normals[c], m); };
    for (let i = 0; i < 3; i++) {
      const [u, v] = [(i + 1) % 3, (i + 2) % 3];
      for (const s of [-1, 1]) {
        const n = axis(i, s);
        strip([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const g = [0, 0, 0]; g[i] = s; g[u] = a; g[v] = b; return at(i, g); }), [n, n, n, n]);
      }
      for (const su of [-1, 1]) for (const sv of [-1, 1]) { // the chamfer running along axis i
        const g = (a) => { const out = [0, 0, 0]; out[i] = a; out[u] = su; out[v] = sv; return out; };
        strip([at(u, g(-1)), at(u, g(1)), at(v, g(1)), at(v, g(-1))], [axis(u, su), axis(u, su), axis(v, sv), axis(v, sv)]);
      }
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(at(0, [x, y, z]), at(1, [x, y, z]), at(2, [x, y, z]), [x, 0, 0], [0, y, 0], [0, 0, z], m);
  }
  /** Horizontal plate: outline of [x, z] points, centred on height y. */
  const wing = (outline, y, thickness, m) => solid(outline.map(([x, z]) => [x, y - thickness / 2, z]), outline.map(([x, z]) => [x, y + thickness / 2, z]), m);
  /** Vertical plate: outline of [x, y] points, centred on depth z. */
  const fin = (outline, z, thickness, m) => solid(outline.map(([x, y]) => [x, y, z - thickness / 2]), outline.map(([x, y]) => [x, y, z + thickness / 2]), m);

  /** An upright round slab (around the y axis) with a rounded top rim. */
  function drum([cx, cy, cz], radius, height, m, { sz = 1, seg = 56, bevel = Math.min(0.05, height * 0.35) } = {}) {
    const top = cy + height / 2;
    const profile = [[radius, cy - height / 2, 1, 0], [radius, top - bevel, 1, 0], [radius - bevel, top, 0, 1], [0.001, top, 0, 1]];
    const point = ([r, y], a) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r * sz];
    const normal = ([, , nr, ny], a) => norm([Math.cos(a) * nr, ny, (Math.sin(a) * nr) / sz]);
    for (let i = 0; i < profile.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2, b = ((j + 1) / seg) * Math.PI * 2, p = profile[i], q = profile[i + 1];
        tri(point(p, a), point(q, a), point(q, b), normal(p, a), normal(q, a), normal(q, b), m);
        tri(point(p, a), point(q, b), point(p, b), normal(p, a), normal(q, b), normal(p, b), m);
      }
    }
  }

  /** A smooth ring facing the viewer (in the x-y plane): radius R, tube radius r. */
  function torus([cx, cy, cz], R, r, m, { seg = 48, sides = 14 } = {}) {
    const point = (a, b) => [cx + Math.cos(a) * (R + Math.cos(b) * r), cy + Math.sin(a) * (R + Math.cos(b) * r), cz + Math.sin(b) * r];
    const normal = (a, b) => [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
    for (let i = 0; i < seg; i++) {
      for (let j = 0; j < sides; j++) {
        const [a, a2] = [i, i + 1].map((k) => (k / seg) * Math.PI * 2), [b, b2] = [j, j + 1].map((k) => (k / sides) * Math.PI * 2);
        tri(point(a, b), point(a2, b), point(a2, b2), normal(a, b), normal(a2, b), normal(a2, b2), m);
        tri(point(a, b), point(a2, b2), point(a, b2), normal(a, b), normal(a2, b2), normal(a, b2), m);
      }
    }
  }

  /** Surface of revolution around the x axis. profile: [x, radius] from nose to tail. */
  function lathe(profile, m, { at = [0, 0, 0], sy = 1, sz = 1, seg = 56 } = {}) {
    for (let i = 0; i < profile.length - 1; i++) {
      const [x0, r0] = profile[i], [x1, r1] = profile[i + 1];
      const len = Math.hypot(x1 - x0, r1 - r0) || 1;
      const nx = (r1 - r0) / len, nr = (x0 - x1) / len;
      const point = (x, r, a) => [at[0] + x, at[1] + Math.cos(a) * r * sy, at[2] + Math.sin(a) * r * sz];
      const normal = (a) => norm([nx, (Math.cos(a) * nr) / sy, (Math.sin(a) * nr) / sz]);
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2, b = ((j + 1) / seg) * Math.PI * 2;
        const p = point(x0, r0, a), q = point(x1, r1, a), r = point(x1, r1, b), s = point(x0, r0, b);
        tri(p, q, r, normal(a), normal(a), normal(b), m); tri(p, r, s, normal(a), normal(b), normal(b), m);
      }
    }
  }
  return { data, box, wing, fin, lathe, drum, torus };
}

/** Soft contact shadows: flat ellipses on the floor. The "gloss" slot carries the distance from the centre. */
function buildShadows(spots) {
  const data = [];
  const seg = 40;
  for (const [x, y, z, rx, rz] of spots) {
    const vert = (a, t) => data.push(x + Math.cos(a) * rx * t, y, z + Math.sin(a) * rz * t, 0, 1, 0, 0, 0, 0, t, 0, 0);
    for (let j = 0; j < seg; j++) { vert(0, 0); vert((j / seg) * Math.PI * 2, 1); vert(((j + 1) / seg) * Math.PI * 2, 1); }
  }
  return data;
}

/** An engine bell with a glowing throat; its exhaust opening faces -x. */
function engine(mesh, [x, y, z], r) {
  mesh.lathe([[0.1, r * 0.62], [-0.18, r * 0.7], [-0.5, r]], METAL, { at: [x, y, z], seg: 28 });
  mesh.lathe([[-0.5, r], [-0.52, r * 0.88]], GOLD, { at: [x, y, z], seg: 28 });
  mesh.lathe([[-0.52, r * 0.88], [-0.3, 0.001]], THRUST, { at: [x, y, z], seg: 28 });
}

const ENGINES = [[-3.75, 0.36, 0, 0.34], [-3.75, -0.22, 0.45, 0.34], [-3.75, -0.22, -0.45, 0.34], [-4.3, -0.2, 2.05, 0.36], [-4.3, -0.2, -2.05, 0.36]];

function buildHull() {
  const m = createMesh();
  const body = { sy: 0.78 };
  // main fuselage: nose, forward hull, neck, mid hull, spine, drive section
  m.lathe([[5.5, 0.001], [5.36, 0.13], [4.9, 0.27]], METAL, body);
  m.lathe([[4.9, 0.27], [4.2, 0.47], [3.35, 0.63], [2.95, 0.63], [2.86, 0.47]], HULL, body);
  m.lathe([[2.86, 0.47], [2.3, 0.47]], METAL, body);
  m.lathe([[2.3, 0.47], [2.12, 0.78], [1.5, 0.84], [0.1, 0.84], [-0.12, 0.58]], HULL, body);
  m.lathe([[-0.12, 0.5], [-1.65, 0.5]], HULL_DARK, body);
  for (let x = -0.35; x > -1.6; x -= 0.31) m.lathe([[x, 0.5], [x - 0.04, 0.58], [x - 0.12, 0.58], [x - 0.16, 0.5]], METAL, body);
  m.lathe([[-1.65, 0.58], [-1.82, 0.94], [-2.25, 1.02], [-3.3, 1.02], [-3.62, 0.8]], HULL, body);
  m.lathe([[-3.62, 0.8], [-3.76, 0.7], [-3.76, 0.001]], METAL, body);
  // livery bands
  m.lathe([[3.22, 0.645], [3.04, 0.645]], TRIM, body);
  m.lathe([[1.42, 0.852], [1.26, 0.852]], TRIM, body);
  m.lathe([[-2.35, 1.035], [-2.52, 1.035]], TRIM, body);

  // bridge: raised module with a glazed front
  m.lathe([[4.15, 0.001], [3.85, 0.2], [3.1, 0.3], [2.5, 0.24], [2.35, 0.001]], HULL, { at: [0, 0.43, 0], sy: 0.62, sz: 1.2 });
  m.lathe([[4.02, 0.11], [3.82, 0.225]], GLASS, { at: [0, 0.445, 0], sy: 0.62, sz: 1.2 });

  // window rows along both flanks
  for (const side of [1, -1]) {
    for (let i = 0; i < 15; i++) if (i % 5 !== 3) m.box([0.25 + i * 0.11, 0.16, side * 0.822], [0.055, 0.045, 0.03], WINDOW);
    for (let i = 0; i < 9; i++) if (i !== 4) m.box([0.4 + i * 0.13, -0.1, side * 0.832], [0.05, 0.035, 0.025], WINDOW);
    for (let i = 0; i < 6; i++) m.box([3.0 + i * 0.12, 0.13, side * (0.605 - i * 0.004)], [0.05, 0.04, 0.03], WINDOW);
    for (let i = 0; i < 8; i++) if (i % 3 !== 2) m.box([-2.95 + i * 0.12, 0.24, side * 0.968], [0.06, 0.045, 0.035], WINDOW);
  }

  // solar arrays on booms
  for (const side of [1, -1]) {
    m.box([-0.9, 0, side * 1.15], [0.12, 0.09, 1.4], METAL);
    m.box([-0.9, 0, side * 2.62], [0.07, 0.06, 1.75], METAL);
    for (let col = 0; col < 2; col++) {
      for (let row = 0; row < 5; row++) m.box([-0.9 + (col ? 0.34 : -0.34), 0, side * (1.9 + row * 0.35)], [0.58, 0.025, 0.31], SOLAR);
    }
    m.box([-0.9, 0, side * 3.53], [1.34, 0.05, 0.06], GOLD);
    m.box([-0.9, 0.05, side * 3.6], [0.09, 0.07, 0.07], side > 0 ? NAV_GREEN : NAV_RED);
  }

  // outboard drive nacelles on swept pylons
  for (const side of [1, -1]) {
    m.wing([[-2.0, side * 0.7], [-2.75, side * 1.85], [-3.55, side * 1.85], [-3.25, side * 0.75]], -0.18, 0.13, HULL_DARK);
    const at = [0, -0.2, side * 2.05];
    m.lathe([[-1.85, 0.001], [-2.02, 0.2], [-2.4, 0.36], [-2.55, 0.37]], HULL, { at, seg: 30 });
    m.lathe([[-2.55, 0.395], [-2.7, 0.395]], TRIM, { at, seg: 30 });
    m.lathe([[-2.7, 0.37], [-3.95, 0.37], [-4.2, 0.26]], HULL, { at, seg: 30 });
    m.lathe([[-1.93, 0.14], [-2.02, 0.205]], GLASS, { at, seg: 30 });
    for (let k = 0; k < 4; k++) m.box([-3.05 - k * 0.2, -0.2, side * 2.42], [0.12, 0.09, 0.04], METAL);
    m.box([-3.35, 0.19, side * 2.05], [0.95, 0.035, 0.09], GLASS);
  }
  for (const [x, y, z, r] of ENGINES) engine(m, [x, y, z], r);

  // tail fins
  m.fin([[-2.2, 0.72], [-3.2, 1.72], [-3.75, 1.72], [-3.55, 0.65]], 0, 0.09, HULL_DARK);
  m.fin([[-3.23, 1.58], [-3.72, 1.58], [-3.73, 1.68], [-3.29, 1.68]], 0, 0.115, TRIM);
  m.fin([[-2.45, -0.72], [-3.15, -1.32], [-3.65, -1.32], [-3.5, -0.65]], 0, 0.08, HULL_DARK);
  m.box([-3.5, 1.77, 0], [0.09, 0.08, 0.08], NAV_RED);
  for (const side of [1, -1]) m.wing([[3.75, side * 0.45], [3.0, side * 1.12], [2.68, side * 1.12], [2.9, side * 0.52]], -0.12, 0.07, HULL_DARK);

  // sensor mast and dish
  m.box([2.62, 0.72, -0.1], [0.05, 0.7, 0.05], METAL);
  m.box([2.62, 1.08, -0.1], [0.07, 0.07, 0.07], NAV_RED);
  m.box([1.75, 0.82, -0.28], [0.06, 0.36, 0.06], METAL);
  m.lathe([[0.0, 0.001], [0.05, 0.2], [0.16, 0.34]], HULL, { at: [1.72, 1.04, -0.28], seg: 28 });
  m.lathe([[0.16, 0.34], [0.07, 0.19], [0.03, 0.001]], METAL, { at: [1.72, 1.04, -0.28], seg: 28 });
  m.box([1.92, 1.04, -0.28], [0.2, 0.025, 0.025], GOLD);

  // surface detail: deterministic, so the vessel looks the same on every load
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [from, to, radius] of [[0.25, 1.95, 0.84], [-3.2, -1.95, 1.02], [3.0, 3.3, 0.63]]) {
    for (let i = 0; i < 22; i++) {
      const x = from + rnd() * (to - from);
      const angle = (rnd() - 0.5) * 1.7 + (i % 4 === 0 ? Math.PI : 0);
      m.box([x, Math.cos(angle) * radius * 0.78, Math.sin(angle) * radius * 0.94], [0.07 + rnd() * 0.24, 0.035 + rnd() * 0.05, 0.05 + rnd() * 0.13], rnd() > 0.82 ? GOLD : HULL_DARK);
    }
  }
  m.box([0.9, -0.7, 0], [1.3, 0.2, 0.55], HULL_DARK);
  m.box([-2.75, -0.82, 0], [1.0, 0.18, 0.6], HULL_DARK);
  return m.data;
}

/** The habitat ring is its own mesh so it can spin around the fuselage. */
function buildRing() {
  const m = createMesh();
  const at = [0.9, 0, 0], R = 1.72;
  m.lathe([[0.2, R - 0.13], [0.2, R + 0.06], [0.11, R + 0.14], [-0.11, R + 0.14], [-0.2, R + 0.06], [-0.2, R - 0.13], [0.2, R - 0.13]], HULL, { at, seg: 72 });
  m.lathe([[0.04, R + 0.152], [-0.04, R + 0.152]], TRIM, { at, seg: 72 });
  for (let i = 0; i < 48; i++) {
    if (i % 6 === 0) continue;
    const a = (i / 48) * Math.PI * 2;
    for (const x of [0.207, -0.207]) m.box([0.9 + x, Math.cos(a) * (R - 0.02), Math.sin(a) * (R - 0.02)], [0.015, 0.06, 0.06], WINDOW);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const c = Math.cos(a), s = Math.sin(a), w = 0.06;
    const end = (r, x) => [[x - w, c * r - s * w, s * r + c * w], [x + w, c * r - s * w, s * r + c * w], [x + w, c * r + s * w, s * r - c * w], [x - w, c * r + s * w, s * r - c * w]];
    const loops = [end(0.5, 0.9), end(R - 0.1, 0.9)];
    const centre = [0.9, c * R / 2, s * R / 2];
    for (let k = 0; k < 4; k++) {
      const a0 = loops[0][k], a1 = loops[0][(k + 1) % 4], b1 = loops[1][(k + 1) % 4], b0 = loops[1][k];
      let n = norm(cross(sub(b1, a0), sub(b0, a1)));
      const out = sub([(a0[0] + b1[0]) / 2, (a0[1] + b1[1]) / 2, (a0[2] + b1[2]) / 2], centre);
      if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = n.map((v) => -v);
      for (const p of [a0, a1, b1, a0, b1, b0]) m.data.push(...p, ...n, ...METAL.color, METAL.gloss, 0, 0);
    }
  }
  return m.data;
}

/** Exhaust cones. The "gloss" slot carries the distance along the plume (0 at the nozzle, 1 at the tip). */
function buildPlumes() {
  const data = [];
  const seg = 24, rings = 10;
  for (const [x, y, z, r] of ENGINES) {
    for (const [scale, length] of [[0.82, 1.9], [0.45, 1.25]]) {
      const point = (i, j) => {
        const t = i / rings, a = (j / seg) * Math.PI * 2, radius = r * scale * (1 - t * 0.8) * (1 + 0.18 * Math.sin(t * Math.PI));
        return { p: [x - 0.48 - t * length, y + Math.cos(a) * radius, z + Math.sin(a) * radius], n: [0.12, Math.cos(a), Math.sin(a)], t };
      };
      for (let i = 0; i < rings; i++) {
        for (let j = 0; j < seg; j++) {
          const q = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j), point(i + 1, j + 1), point(i, j + 1)];
          for (const v of q) data.push(...v.p, ...norm(v.n), 0.35, 0.72, 1.0, v.t, 0, 0);
        }
      }
    }
  }
  return data;
}

/* ---------------- the models a viewport can show ---------------- */
// parts: mesh data plus how each part moves. halfWidth/halfHeight and centre frame the camera.
const MODELS = {
  space: {
    anchors: ANCHORS, yaw: -0.62, pitch: 0.36, sway: 0.2, halfWidth: 5.55, halfHeight: 2.55, centre: -0.35,
    tag: 'Live hull view', name: 'the vessel',
    parts: () => [{ data: buildHull() }, { data: buildRing(), move: (t) => rotateX(t * 0.22) }],
    plumes: buildPlumes,
  },
  commerce: {
    anchors: PIPELINE_ANCHORS, yaw: -0.24, pitch: 0.34, sway: 0.1, halfWidth: 5.9, halfHeight: 2.35, centre: 0,
    tag: 'Live pipeline view', name: 'the checkout pipeline', shadows: PIPELINE_SHADOWS,
    parts: () => {
      const { stations, parcels } = buildPipeline(createMesh, mat);
      return [{ data: stations }, { data: parcels, move: (t) => translate((t * 0.45) % PARCEL_SPACING, 0, 0) }];
    },
  },
};
/** Whether there is a 3D model whose pins fit this many systems. */
export const has3d = (scene, count) => !!MODELS[scene] && (scene === 'space' || count === MODELS[scene].anchors.length);

/* ---------------- shaders ---------------- */
const SHADOW_FRAGMENT = `
precision mediump float;
varying vec3 vWorld, vNormal, vColor, vMat, vObject;
uniform float uTime;
void main() {
  float a = pow(max(1.0 - vMat.x, 0.0), 1.6) * 0.5;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`;

const VERTEX = `
attribute vec3 aPos, aNormal, aColor, aMat;
uniform mat4 uViewProj, uModel;
varying vec3 vWorld, vNormal, vColor, vMat, vObject;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz; vObject = aPos; vNormal = mat3(uModel) * aNormal; vColor = aColor; vMat = aMat;
  gl_Position = uViewProj * world;
}`;

const FRAGMENT = `
precision mediump float;
varying vec3 vWorld, vNormal, vColor, vMat, vObject;
uniform vec3 uEye, uRim;
uniform float uTime;
uniform vec3 uHotPos[${MAX_SYSTEMS}], uHotColor[${MAX_SYSTEMS}];
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.989, 78.233, 37.719))) * 4375.85); }

// A studio the surfaces reflect, made up in code: dim floor, cool sky, a wide softbox overhead and two strip lights.
// "blur" widens the lights, standing in for rough surfaces.
vec3 studio(vec3 r, float blur) {
  vec3 room = mix(vec3(0.036, 0.04, 0.046), vec3(0.16, 0.23, 0.34), smoothstep(-0.35 - blur, 0.35 + blur, r.y));
  float top = smoothstep(0.72 - blur, 0.96, dot(r, normalize(vec3(0.15, 0.95, 0.3))));
  float side = smoothstep(0.88 - blur, 0.985, dot(r, normalize(vec3(-0.8, 0.28, 0.5))));
  float back = smoothstep(0.86 - blur, 0.985, dot(r, normalize(vec3(0.75, 0.2, -0.62))));
  return room + (vec3(1.5, 1.46, 1.38) * top + vec3(0.5, 0.8, 1.15) * side + vec3(0.62, 0.64, 0.68) * back) * (1.0 - blur * 0.6);
}
vec3 filmic(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

void main() {
  vec3 n = normalize(vNormal), view = normalize(uEye - vWorld);
  if (dot(n, view) < 0.0) n = -n;
  vec3 base = vColor;
  float gloss = vMat.x, glow = vMat.y, plate = vMat.z;

  // hull plating: staggered panels with seams and slight tonal variation
  if (plate > 0.0) {
    float around = atan(vObject.z, vObject.y) * 2.55;
    float band = floor(around);
    float along = vObject.x * 2.6 + hash(vec3(band, 1.0, 2.0)) * 3.0;
    float tone = hash(vec3(floor(along), band, 5.0));
    float seam = max(step(fract(along), 0.035), step(fract(around), 0.045));
    base *= 1.0 + plate * ((tone - 0.5) * 0.28 - seam * 0.34);
    base *= 1.0 + plate * (hash(floor(vObject * 34.0)) - 0.5) * 0.07;
    gloss *= 0.75 + tone * 0.5;
  }

  // light in linear space: material colours are authored as screen colours, so decode them first
  vec3 albedo = pow(max(base, 0.0), vec3(2.2));
  float metal = smoothstep(0.7, 0.82, gloss);            // the glossiest materials are the metals
  float rough = clamp(1.0 - gloss * 0.82, 0.14, 0.9);
  vec3 f0 = mix(vec3(0.04), albedo, metal);
  float facing = max(dot(n, view), 0.0);
  vec3 fresnel = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - facing, 5.0);

  // key, fill and ambient from above and below
  vec3 keyDir = normalize(vec3(0.45, 0.78, 0.55)), fillDir = normalize(vec3(-0.6, -0.2, 0.55));
  float key = max(dot(n, keyDir), 0.0);
  vec3 ambient = mix(vec3(0.044, 0.047, 0.054), vec3(0.19, 0.24, 0.32), 0.5 + 0.5 * n.y);
  vec3 light = vec3(2.5, 2.32, 2.05) * key + vec3(0.22, 0.42, 0.7) * max(dot(n, fillDir), 0.0) + ambient * 1.35;

  float power = exp2(10.0 * (1.0 - rough)) + 2.0;
  float spec = pow(max(dot(n, normalize(keyDir + view)), 0.0), power) * (power + 8.0) / 25.0;
  vec3 color = albedo * light * (1.0 - metal * 0.85)
    + fresnel * (studio(reflect(-view, n), rough * 0.55) * (1.0 + metal * 0.6) + vec3(1.0, 0.94, 0.84) * min(spec, 6.0) * key);
  color += pow(uRim, vec3(2.2)) * pow(1.0 - facing, 3.0) * 0.9;   // back light that separates the silhouette

  vec3 shine = pow(max(vColor, 0.0), vec3(2.2));
  if (glow > 2.0) color = mix(shine * 0.05, shine * 3.0, step(0.72, fract(uTime * 0.8 + vObject.z * 0.13)));
  else if (glow > 1.0) color = shine * (2.1 + 0.25 * sin(uTime * 23.0 + vObject.y * 9.0));
  else if (glow > 0.0) color = mix(color, shine * 1.35, glow);

  // damaged systems light up the surrounding hull
  for (int i = 0; i < ${MAX_SYSTEMS}; i++) {
    float reach = max(1.0 - distance(vObject, uHotPos[i]) / 1.25, 0.0);
    color += uHotColor[i] * reach * reach * (0.55 + 0.45 * sin(uTime * 4.5 + float(i)));
  }

  gl_FragColor = vec4(pow(filmic(color), vec3(1.0 / 2.2)), 1.0);
}`;

const PLUME_FRAGMENT = `
precision mediump float;
varying vec3 vWorld, vNormal, vColor, vMat, vObject;
uniform vec3 uEye;
uniform float uTime;
void main() {
  float t = vMat.x;
  float facing = abs(dot(normalize(vNormal), normalize(uEye - vWorld)));
  float flicker = 0.86 + 0.14 * sin(uTime * 31.0 + vObject.x * 11.0 + vObject.z * 5.0);
  float a = pow(1.0 - t, 1.8) * pow(facing, 1.4) * flicker;
  vec3 color = mix(vec3(0.82, 0.95, 1.0), vColor * vec3(0.55, 0.7, 1.0), min(t * 2.4, 1.0));
  gl_FragColor = vec4(color * a * 1.05, a);
}`;

/* ---------------- maths (column-major 4x4) ---------------- */
function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}
const rotateX = (a) => new Float32Array([1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]);
const rotateY = (a) => new Float32Array([Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]);
const translate = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), d = near - far;
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / d, -1, 0, 0, (2 * far * near) / d, 0]);
}

function compile(gl, vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  ['aPos', 'aNormal', 'aColor', 'aMat'].forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const uniforms = {};
  for (const name of ['uViewProj', 'uModel', 'uEye', 'uRim', 'uTime', 'uHotPos[0]', 'uHotColor[0]']) uniforms[name.replace('[0]', '')] = gl.getUniformLocation(program, name);
  return { program, uniforms };
}

/**
 * Mount the 3D viewport inside `container`. Returns { update(systems), destroy() }, or null when WebGL is unavailable
 * (the caller then keeps the flat SVG diagram).
 */
export function createShip3D(container, { showcase = false, scene = 'space' } = {}) {
  const spec = MODELS[scene] || MODELS.space;
  const root = document.createElement('div');
  root.className = showcase ? 'viewport3d showcase' : 'viewport3d';
  root.innerHTML = `<canvas tabindex="0"></canvas><div class="pins" aria-hidden="true"></div>
    <div class="vp-tag vp-tl" aria-hidden="true">${spec.tag}</div>
    <div class="vp-tag vp-tr" aria-hidden="true"></div>
    <div class="vp-tag vp-br" aria-hidden="true">Drag to rotate. Double-click to reset.</div>`;
  const canvas = root.querySelector('canvas');
  const pinBox = root.querySelector('.pins');
  const summary = root.querySelector('.vp-tr');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true });
  if (!gl) return null;

  let hullShader, plumeShader, shadowShader, meshes;
  const hotPos = new Float32Array(MAX_SYSTEMS * 3), hotColor = new Float32Array(MAX_SYSTEMS * 3);
  spec.anchors.forEach((a, i) => hotPos.set(a, i * 3));
  const upload = (data) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return { buffer, count: data.length / 12 };
  };
  // everything that lives on the graphics device, so it can be made again if the device is reset
  const build = () => {
    hullShader = compile(gl, VERTEX, FRAGMENT);
    plumeShader = compile(gl, VERTEX, PLUME_FRAGMENT);
    shadowShader = compile(gl, VERTEX, SHADOW_FRAGMENT);
    meshes = { parts: spec.parts().map((p) => ({ ...upload(p.data), move: p.move })), plume: spec.plumes && upload(spec.plumes()), shadow: spec.shadows && upload(buildShadows(spec.shadows)) };
  };
  try { build(); } catch (e) { console.warn('3D vessel unavailable:', e.message); return null; }
  container.replaceChildren(root);
  container.__html = undefined; // setHtml's cache no longer describes this element

  let yaw = spec.yaw, pitch = spec.pitch, userYaw = 0, userPitch = 0, drag = null, raf = 0, alert = 0, alertTarget = 0, last = 0;
  let width = 0, height = 0, pins = [], signature = null;
  const still = reducedMotion();

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = root.clientWidth; height = root.clientHeight;
    canvas.width = Math.max(1, Math.round(width * dpr)); canvas.height = Math.max(1, Math.round(height * dpr));
    request();
  }

  function drawMesh(shader, mesh, model, viewProj, eye, time) {
    const u = shader.uniforms;
    gl.useProgram(shader.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 48, i * 12); }
    gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniform3fv(u.uEye, eye);
    gl.uniform1f(u.uTime, time);
    // on a light background the rim light is toned down so the hull keeps a crisp silhouette
    const day = document.documentElement.dataset.theme === 'light' ? 0.45 : 1;
    if (u.uRim) gl.uniform3f(u.uRim, (0.2 + alert * 0.32) * day, (0.46 - alert * 0.16) * day, (0.8 - alert * 0.42) * day);
    if (u.uHotPos) { gl.uniform3fv(u.uHotPos, hotPos); gl.uniform3fv(u.uHotColor, hotColor); }
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  function draw(now) {
    raf = 0;
    if (!width || !height || gl.isContextLost()) return; // hidden (another mobile tab, or the title screen), or reset
    const time = still ? 0 : now / 1000;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    alert += still ? alertTarget - alert : (alertTarget - alert) * Math.min(1, dt * 3);
    yaw = spec.yaw + userYaw + (still || drag ? 0 : Math.sin(time * 0.16) * spec.sway);
    pitch = spec.pitch + userPitch + (still || drag ? 0 : Math.sin(time * 0.23) * 0.035);

    // pull the camera back far enough that the whole model fits whatever the panel's shape
    const fov = 0.62, aspect = width / height;
    const distance = Math.max(spec.halfWidth / (Math.tan(fov / 2) * aspect), spec.halfHeight / Math.tan(fov / 2)) + 0.5;
    const viewProj = multiply(perspective(fov, aspect, 0.5, 80), translate(0, -0.05, -distance));
    const bob = still ? 0 : Math.sin(time * 0.7) * 0.05;
    const model = multiply(translate(0, bob, 0), multiply(rotateX(pitch), multiply(rotateY(yaw), translate(spec.centre, 0, 0))));
    const eye = [0, 0.05, distance];

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    for (const part of meshes.parts) drawMesh(hullShader, part, part.move ? multiply(model, part.move(time)) : model, viewProj, eye, time);
    if (meshes.shadow) { // blended over whatever is behind the canvas, without hiding anything in the depth buffer
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      drawMesh(shadowShader, meshes.shadow, model, viewProj, eye, time);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    if (meshes.plume) {
      // additive glow reads well on dark; on light it would wash out, so the exhaust is composited over instead
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, document.documentElement.dataset.theme === 'light' ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE); gl.depthMask(false);
      drawMesh(plumeShader, meshes.plume, model, viewProj, eye, time);
      gl.depthMask(true);
    }

    const clip = multiply(viewProj, model);
    pins.forEach((pin, i) => {
      const [x, y, z] = spec.anchors[i];
      const w = clip[3] * x + clip[7] * y + clip[11] * z + clip[15];
      const sx = ((clip[0] * x + clip[4] * y + clip[8] * z + clip[12]) / w * 0.5 + 0.5) * width;
      const sy = (0.5 - (clip[1] * x + clip[5] * y + clip[9] * z + clip[13]) / w * 0.5) * height;
      pin.style.setProperty('transform', `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`);
    });
    if (!still) request();
  }

  function request() { if (!raf && !document.hidden) raf = requestAnimationFrame(draw); }

  canvas.addEventListener('pointerdown', (e) => {
    // start from the current swayed angle so grabbing the ship does not make it jump
    userYaw = yaw - spec.yaw; userPitch = pitch - spec.pitch;
    drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    userYaw += (e.clientX - drag.x) * 0.008;
    userPitch = Math.max(-1.2, Math.min(0.9, userPitch + (e.clientY - drag.y) * 0.006));
    drag = { x: e.clientX, y: e.clientY }; request();
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { drag = null; });
  const reset = () => { userYaw = 0; userPitch = 0; request(); };
  canvas.addEventListener('dblclick', reset);
  canvas.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
    if (e.key === 'Home') { e.preventDefault(); return reset(); }
    if (!step) return;
    e.preventDefault(); userYaw += step[0]; userPitch = Math.max(-1.2, Math.min(0.9, userPitch + step[1])); request();
  });

  // a driver restart or a sleeping laptop takes the graphics device away: ask for it back and draw the model again
  const paused = (is) => root.classList.toggle('paused', is);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; paused(true); });
  canvas.addEventListener('webglcontextrestored', () => {
    try { build(); } catch (e) { console.warn('3D vessel could not be restored:', e.message); return; }
    paused(false); resize();
  });

  const observer = new ResizeObserver(resize);
  observer.observe(root);
  const onVisibility = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else request(); };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('themechange', request); // needed when motion is reduced and nothing else triggers a redraw

  function update(systems) {
    pins.forEach((pin, i) => { // health ticks every second: patch the number in place
      const value = pin.querySelector('b'), text = systems[i] ? `${systems[i].health}%` : '';
      if (value && value.textContent !== text) value.textContent = text;
    });
    const next = systems.map((s) => `${s.label}:${s.status}`).join('|');
    if (next === signature) return; // the poll runs every second; touch the DOM only on a real change
    signature = next;
    const shown = systems.slice(0, MAX_SYSTEMS);
    pinBox.innerHTML = shown.map((s, i) => `<div class="pin ${esc(s.status)}"><span class="pin-dot">${i + 1}</span><span class="pin-label">${esc(s.label.toLowerCase())} <b>${Number(s.health)}%</b></span></div>`).join('');
    pins = [...pinBox.children];
    hotColor.fill(0);
    shown.forEach((s, i) => hotColor.set((STATUS_RGB[s.status] || STATUS_RGB.NOMINAL).map((v) => v * 0.9), i * 3));
    const bad = systems.filter((s) => s.status === 'CRITICAL' || s.status === 'DEGRADED').length;
    alertTarget = bad ? 1 : 0;
    if (showcase) { canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `3D view of ${spec.name}. Arrow keys rotate.`); return request(); }
    summary.textContent = bad ? `${bad} of ${systems.length} systems failing` : `All ${systems.length} systems stable`;
    summary.classList.toggle('bad', bad > 0);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `3D view of ${spec.name}. ${systems.map((s, i) => `${i + 1}, ${s.label}: ${s.status}`).join('; ')}. Arrow keys rotate.`);
    request();
  }

  function destroy() {
    cancelAnimationFrame(raf); raf = 0;
    observer.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('themechange', request);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    root.remove();
  }

  return { update, destroy };
}
