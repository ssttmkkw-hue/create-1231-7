// Shorthand for level files. Every y passed to these helpers is the BOTTOM of
// the piece, so structures can be described from the ground up.

export function kit(w) {
  // One brick: type, centre x, bottom y, centre z, size.
  const B = (type, x, y, z, sx, sy, sz, o) => w.brick(type, [x, y + sy / 2, z], [sx, sy, sz], o);

  // Running-bond wall. `along` is 'x' (faces the launcher) or 'z' (side wall).
  // types(row, u) picks the material per brick (u = offset along the wall);
  // returning null leaves the brick out.
  const wall = ({ x, y = 0, z, cols, rows, type = 'clay', b = [1.2, 0.6, 0.6], along = 'x', skip, types }) => {
    const [L, H, D] = b;
    const total = cols * L;
    const put = (row, u, len, i) => {
      const t = types ? types(row, u, i) : type;
      if (!t || skip?.(row, i, u)) return;
      const yy = y + row * (H + 0.002);
      if (along === 'x') B(t, x + u, yy, z, len, H, D);
      else B(t, x, yy, z + u, D, H, len);
    };
    for (let r = 0; r < rows; r++) {
      if (r % 2 === 0) {
        for (let i = 0; i < cols; i++) put(r, -total / 2 + (i + 0.5) * L, L, i);
      } else {
        put(r, -total / 2 + L / 4, L / 2, -1);
        for (let i = 0; i < cols - 1; i++) put(r, -total / 2 + (i + 1) * L, L, i);
        put(r, total / 2 - L / 4, L / 2, cols);
      }
    }
    return y + rows * (H + 0.002);
  };

  // Square tower of paired bricks, turning 90 degrees every row.
  const stack = ({ x, y = 0, z, rows, type = 'stone', b = [1.2, 0.6, 0.6] }) => {
    const [L, H, D] = b;
    for (let r = 0; r < rows; r++) {
      const yy = y + r * (H + 0.002);
      for (const k of [-1, 1]) {
        if (r % 2 === 0) B(type, x, yy, z + k * (L - D) / 2, L, H, D);
        else B(type, x + k * (L - D) / 2, yy, z, D, H, L);
      }
    }
    return y + rows * (H + 0.002);
  };

  // One storey: four corner pillars carrying a slab. Returns the slab's top.
  const storey = ({ x, y, z, w: W, d: D, h = 1.5, pillar = 'wood', slab = 'wood', t = 0.5, th = 0.26, inset = 0.1, extra }) => {
    const px = W / 2 - t / 2 - inset, pz = D / 2 - t / 2 - inset;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(pillar, x + sx * px, y, z + sz * pz, t, h, t);
    if (extra) for (const ex of extra) B(pillar, x + ex[0], y, z + ex[1], t, h, t);
    B(slab, x, y + h + 0.002, z, W, th, D);
    return y + h + th + 0.004;
  };

  // Treasure resting on a surface whose top is at y.
  const T = (type, x, y, z, o) => {
    const lift = type === 'gold' || type === 'silver' ? 0.06 : type === 'star' ? 0.3 : 0.34;
    return w.treasure(type, [x, y + lift, z], o);
  };

  const coins = (x, y, z, n = 3, type = 'gold') => {
    for (let i = 0; i < n; i++) w.treasure(type, [x, y + 0.06 + i * 0.105, z]);
  };

  return { B, wall, stack, storey, T, coins };
}
