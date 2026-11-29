// The 3D model for storefront scenarios: the four stations of a checkout pipeline on a conveyor, built in code like the
// vessel. Stations stand in the order a customer meets them. ANCHORS is indexed by the scenario's system order
// (payments, search, cart, email), so each pin and damage glow lands on its own station.
export const ANCHORS = [[1.35, 1.3, 0], [-4.05, 1.3, 0], [-1.35, 1.3, 0], [4.05, 1.3, 0]];
export const PARCEL_SPACING = 1.5;
// soft shadows where things meet the floor: [x, y, z, radius across, radius deep]
export const SHADOWS = [...ANCHORS.map(([x]) => [x, -1.17, 0.05, 1.65, 1.25]), [0, -1.19, 1.45, 6.3, 0.8]];

export function buildPipeline(createMesh, mat) {
  const BODY = mat([0.56, 0.59, 0.62], 0.45), DARK = mat([0.24, 0.27, 0.32], 0.4), METAL = mat([0.15, 0.16, 0.18], 0.85);
  const ACCENT = mat([0.1, 0.62, 0.6], 0.5), TRIM = mat([0.78, 0.3, 0.18], 0.4), GOLD = mat([0.62, 0.45, 0.18], 0.8);
  const SCREEN = mat([0.55, 0.82, 1.0], 0.9, 0.85), LAMP = mat([1.0, 0.84, 0.55], 0.2, 0.95), PAPER = mat([0.86, 0.87, 0.88], 0.25);

  const m = createMesh();
  /** A straight bar between two points in the x-y plane. */
  const bar = ([x0, y0], [x1, y1], z, width, depth, material) => {
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = (-(y1 - y0) / len) * (width / 2), ny = ((x1 - x0) / len) * (width / 2);
    m.fin([[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]], z, depth, material);
  };
  const pedestal = (x) => {
    m.drum([x, -0.94, 0], 1.12, 0.18, DARK, { sz: 0.8 });
    m.drum([x, -0.82, 0], 1.0, 0.07, ACCENT, { sz: 0.8, bevel: 0.03 });
    m.drum([x, -0.77, 0], 0.93, 0.05, METAL, { sz: 0.8, bevel: 0.02 });
  };
  for (const [x] of ANCHORS) pedestal(x);

  // search: an index server with a magnifying glass in front
  {
    const x = -4.05;
    m.box([x - 0.18, 0.1, -0.15], [0.95, 1.55, 0.6], DARK);
    for (let row = 0; row < 6; row++) {
      m.box([x - 0.18, -0.48 + row * 0.24, 0.16], [0.8, 0.15, 0.04], METAL);
      for (let i = 0; i < 3; i++) m.box([x - 0.48 + i * 0.1, -0.48 + row * 0.24, 0.19], [0.045, 0.045, 0.03], (row + i) % 4 ? SCREEN : LAMP);
    }
    m.torus([x + 0.28, 0.24, 0.5], 0.42, 0.085, GOLD);
    m.torus([x + 0.28, 0.24, 0.5], 0.31, 0.03, SCREEN);
    bar([x + 0.56, -0.06], [x + 0.92, -0.46], 0.5, 0.16, 0.16, TRIM);
  }
  // cart: a wire basket on wheels, with goods in it
  {
    const x = -1.35;
    for (const z of [-0.36, 0.36]) {
      bar([x - 0.62, 0.45], [x + 0.72, 0.45], z, 0.08, 0.08, BODY);
      bar([x - 0.62, 0.45], [x - 0.4, -0.22], z, 0.08, 0.08, BODY);
      bar([x + 0.72, 0.45], [x + 0.52, -0.22], z, 0.08, 0.08, BODY);
      bar([x - 0.4, -0.22], [x + 0.52, -0.22], z, 0.08, 0.08, BODY);
      for (let i = 1; i < 5; i++) bar([x - 0.62 + i * 0.27, 0.45], [x - 0.4 + i * 0.184, -0.22], z, 0.035, 0.035, BODY);
      bar([x - 0.62, 0.45], [x - 0.92, 0.68], z, 0.08, 0.08, BODY);
      bar([x - 0.35, -0.22], [x - 0.35, -0.4], z, 0.07, 0.07, METAL);
      bar([x + 0.45, -0.22], [x + 0.45, -0.4], z, 0.07, 0.07, METAL);
      for (const wx of [x - 0.35, x + 0.45]) { m.torus([wx, -0.52, z], 0.14, 0.055, METAL, { seg: 28 }); m.torus([wx, -0.52, z], 0.04, 0.035, GOLD, { seg: 16 }); }
    }
    m.box([x - 0.92, 0.68, 0], [0.09, 0.09, 0.82], TRIM);
    m.box([x + 0.06, -0.22, 0], [0.98, 0.05, 0.72], DARK);
    m.box([x - 0.2, 0.08, -0.05], [0.4, 0.55, 0.42], GOLD);
    m.box([x + 0.28, 0.0, 0.1], [0.38, 0.38, 0.36], ACCENT);
    m.box([x + 0.2, 0.34, -0.1], [0.3, 0.3, 0.3], TRIM);
  }
  // payments: a card terminal with a card in its slot
  {
    const x = 1.35;
    m.fin([[x - 0.52, -0.68], [x + 0.52, -0.68], [x + 0.42, 0.78], [x - 0.42, 0.78]], 0, 0.5, DARK);
    m.box([x, 0.45, 0.27], [0.66, 0.42, 0.05], METAL);
    m.box([x, 0.45, 0.3], [0.56, 0.32, 0.03], SCREEN);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 3; col++) m.box([x - 0.2 + col * 0.2, 0.1 - row * 0.17, 0.28], [0.13, 0.1, 0.07], row === 3 && col === 2 ? ACCENT : BODY);
    }
    m.box([x, 0.98, -0.04], [0.56, 0.42, 0.05], GOLD);
    m.box([x, 1.07, -0.008], [0.56, 0.09, 0.02], METAL);
    m.box([x - 0.14, 0.9, -0.008], [0.13, 0.1, 0.02], LAMP);
  }
  // email: the receipt, an envelope
  {
    const x = 4.05;
    m.box([x, 0.12, 0], [1.3, 0.88, 0.16], PAPER);
    m.fin([[x - 0.65, 0.56], [x + 0.65, 0.56], [x, 0.04]], 0.11, 0.05, BODY);
    bar([x - 0.64, 0.55], [x, 0.04], 0.15, 0.05, 0.03, ACCENT);
    bar([x, 0.04], [x + 0.64, 0.55], 0.15, 0.05, 0.03, ACCENT);
    bar([x - 0.64, -0.31], [x - 0.17, 0.1], 0.1, 0.035, 0.03, DARK);
    bar([x + 0.64, -0.31], [x + 0.17, 0.1], 0.1, 0.035, 0.03, DARK);
    m.torus([x, 0.04, 0.17], 0.08, 0.05, TRIM, { seg: 24 });
    m.box([x, -0.5, 0], [0.12, 0.38, 0.12], METAL);
  }

  // data links between stations, and the conveyor in front
  for (const x of [-2.7, 0, 2.7]) {
    m.box([x, -0.74, 0], [0.7, 0.07, 0.12], METAL);
    for (let i = -1; i <= 1; i++) m.box([x + i * 0.18, -0.69, 0], [0.07, 0.04, 0.07], SCREEN);
    m.fin([[x + 0.34, -0.55], [x + 0.54, -0.72], [x + 0.34, -0.89]], 0, 0.08, ACCENT);
  }
  m.box([0, -1.12, 1.42], [10.5, 0.1, 0.62], METAL);
  for (const z of [1.09, 1.75]) m.box([0, -1.09, z], [10.5, 0.15, 0.06], DARK);
  for (let x = -5.1; x <= 5.1; x += 0.3) m.box([x, -1.065, 1.42], [0.06, 0.02, 0.56], DARK);

  // orders moving along the conveyor: their own mesh, so they can slide and wrap every PARCEL_SPACING
  const parcels = createMesh();
  for (let i = -3; i < 4; i++) {
    const x = i * PARCEL_SPACING;
    parcels.box([x, -0.9, 1.42], [0.4, 0.3, 0.38], GOLD);
    parcels.box([x, -0.9, 1.42], [0.09, 0.32, 0.4], PAPER);
  }
  return { stations: m.data, parcels: parcels.data };
}
