// Shorthand for level files. Every y passed to these helpers is the BOTTOM of
// the piece, so structures can be described from the ground up. Everything is
// assembled from small pieces so it comes apart the way a real stack would.

const GAP = 0.002;

export function kit(w) {
  // One brick: type, centre x, bottom y, centre z, size.
  const B = (type, x, y, z, sx, sy, sz, o) => w.brick(type, [x, y + sy / 2, z], [sx, sy, sz], o);

  // Running-bond wall. `along` is 'x' (faces the launcher) or 'z' (side wall).
  // types(row, u) picks the material per brick (u = offset along the wall);
  // returning null leaves the brick out.
  const wall = ({ x, y = 0, z, cols, rows, type = 'clay', b = [0.8, 0.4, 0.5], along = 'x', types }) => {
    const [L, H, D] = b;
    const total = cols * L;
    const put = (row, u, len) => {
      const t = types ? types(row, u) : type;
      if (!t) return;
      const yy = y + row * (H + GAP);
      if (along === 'x') B(t, x + u, yy, z, len, H, D);
      else B(t, x, yy, z + u, D, H, len);
    };
    for (let r = 0; r < rows; r++) {
      if (r % 2 === 0) {
        for (let i = 0; i < cols; i++) put(r, -total / 2 + (i + 0.5) * L, L);
      } else {
        put(r, -total / 2 + L / 4, L / 2);
        for (let i = 0; i < cols - 1; i++) put(r, -total / 2 + (i + 1) * L, L);
        put(r, total / 2 - L / 4, L / 2);
      }
    }
    return y + rows * (H + GAP);
  };

  // Hollow square tower: four bricks per course in a pinwheel that flips every
  // course. Outer size is L + D.
  const ring = ({ x, y = 0, z, rows, type = 'stone', b = [0.8, 0.4, 0.4] }) => {
    const [L, H, D] = b;
    const o = L / 2, e = D / 2;
    for (let r = 0; r < rows; r++) {
      const yy = y + r * (H + GAP);
      const f = r % 2 ? -1 : 1;
      B(type, x - f * e, yy, z - o, L, H, D);
      B(type, x + f * e, yy, z + o, L, H, D);
      B(type, x + o, yy, z - f * e, D, H, L);
      B(type, x - o, yy, z + f * e, D, H, L);
    }
    return y + rows * (H + GAP);
  };

  // A post made of stacked segments.
  const post = (type, x, y, z, h, t, n = 2) => {
    const sh = (h - (n - 1) * GAP) / n;
    for (let i = 0; i < n; i++) B(type, x, y + i * (sh + GAP), z, t, sh, t);
  };

  // One storey: posts carry two beams, the beams carry floor planks. Returns
  // the top of the planks. The beams and planks are registered as a floor.
  // o: { x, y, z, w, d, h, post: type, deck: type, t, planks, mid }
  const storey = ({ x, y, z, w: W, d: D, h = 1.6, post: pt = 'wood', deck = 'wood', t = 0.42, planks = 3, mid = false, glass = false }) => {
    const px = W / 2 - t / 2 - 0.05, pz = D / 2 - t / 2 - 0.05;
    const xs = mid ? [-px, 0, px] : [-px, px];
    // Concrete posts are single heavy pieces; lighter ones come in two segments.
    for (const ox of xs) for (const oz of [-pz, pz]) post(pt, x + ox, y, z + oz, h, t, pt === 'concrete' || pt === 'stone' ? 1 : 2);
    const pieces = [];
    const by = y + h + GAP;
    for (const ox of xs) pieces.push(B(deck, x + ox, by, z, t + 0.1, 0.2, D));
    const py = by + 0.2 + GAP;
    const pd = D / planks;
    for (let i = 0; i < planks; i++) pieces.push(B(deck, x, py, z - D / 2 + (i + 0.5) * pd, W, 0.16, pd - 0.02));
    if (glass) {
      // Two panes across the front, either side of the middle post if there is one.
      const gap = mid ? t + 0.1 : 0.02;
      const gw = (W - 2 * t - 0.3 - gap) / 2;
      for (const k of [-1, 1]) B('glass', x + k * (gap / 2 + gw / 2), y, z + D / 2 - 0.2, gw, h - 0.06, 0.08);
    }
    w.floor(pieces);
    return py + 0.16 + GAP;
  };

  // A small table with something on it.
  const table = (x, y, z, type = 'wood') => {
    for (const k of [-0.42, 0.42]) B(type, x + k, y, z, 0.24, 0.7, 0.7);
    B('wood', x, y + 0.7 + GAP, z, 1.3, 0.16, 0.9);
    return y + 0.86 + 2 * GAP;
  };

  const gold = (x, y, z, n = 1) => {
    for (let i = 0; i < n; i++) B('gold', x, y + i * (0.22 + GAP), z, 0.5, 0.22, 0.3);
  };
  const pot = (x, y, z, c) => w.prop('pot', [x, y, z], { c });
  const barrel = (x, y, z) => w.prop('barrel', [x, y, z]);
  const boulder = (x, y, z, r = 0.5) => w.prop('boulder', [x, y, z], { r });

  return { B, wall, ring, post, storey, table, gold, pot, barrel, boulder };
}
