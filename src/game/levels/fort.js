// Fortress: a palisade with a swinging stone over the gate, powder stores, a
// stone wall with a brick gatehouse, and a loaded watchtower on a bunker.
import { kit } from './kit.js';

export default {
  id: 'fort',
  icon: 'fort',
  card: ['#8d6e63', '#455a64'],
  bounds: { w: 11, h: 11.6, d: 10 },
  aimZ: 4.6,
  theme: {
    sky: ['#3f7fd9', '#bfe0ff', '#e6f3ff'],
    ground: { tex: 'grass', color: '#a8c46a' },
    pad: '#cdbb8a',
    hills: ['#8fb35f', '#7aa352'],
    sun: { color: '#fff0d0', intensity: 2.7, pos: [-11, 23, 15] },
    music: 'pirate',
  },
  build(w) {
    const { B, wall, ring, storey, table, gold, pot, barrel, boulder } = kit(w);

    // Palisade of logs. Over the gate hangs a stone on a rope: knock it and
    // it swings into whatever stands behind.
    for (let i = -8; i <= 8; i++) {
      if (Math.abs(i) <= 1) continue;
      B('wood', i * 0.56, 0, 4.6, 0.5, 2.3 + (i % 2 ? 0.3 : 0), 0.5);
    }
    for (const sx of [-1, 1]) B('wood', sx * 0.86, 0, 4.6, 0.4, 3.6, 0.5);
    const beam = B('wood', 0, 3.602, 4.6, 2.5, 0.3, 0.6);
    const stone = boulder(0, 1.3, 4.6, 0.45);
    w.hang(beam, [0, -0.15, 0], stone, [0, 0.45, 0], 1.25);

    // Powder stores between the two walls.
    for (const sx of [-1, 1]) {
      const x = sx * 3.0;
      w.tnt([x - 0.36, 0, 3.2]);
      w.tnt([x + 0.36, 0, 3.2]);
      w.tnt([x, 0.73, 3.2]);
      barrel(sx * 1.6, 0, 3.2);
    }

    // Stone curtain wall; the gatehouse in the middle is brick and planks.
    const top = wall({
      x: 0, z: 1.8, cols: 10, rows: 13,
      types: (row, u) => (Math.abs(u) < 1.5 ? (row < 5 && Math.abs(u) < 0.7 ? 'wood' : 'clay') : 'stone'),
    });
    for (let i = -4; i <= 4; i += 2) B('stone', i * 0.8 + 0.4, top, 1.8, 0.8, 0.4, 0.5);
    for (const x of [-2.0, 2.0]) pot(x, top, 1.8);

    // Corner towers.
    const tl = ring({ x: -4.8, z: 1.8, rows: 18 });
    B('wood', -4.8, tl, 1.8, 1.5, 0.16, 1.5);
    w.chest([-4.8, tl + 0.17, 1.8], 'cluster');
    const tr = ring({ x: 4.8, z: 1.8, rows: 18 });
    B('wood', 4.8, tr, 1.8, 1.5, 0.16, 1.5);
    boulder(4.8, tr + 0.17, 1.8, 0.5);

    // Courtyard.
    let y = table(-3.5, 0, -0.3);
    w.chest([-3.5, y, -0.3], 'quake');
    y = table(3.5, 0, -0.3);
    w.chest([3.5, y, -0.3], 'rocket');
    for (const x of [-4.2, 4.2]) { barrel(x, 0, -2.6); barrel(x, 0.81, -2.6); pot(x * 0.85, 0, -3.6, '#5aa6d9'); }

    // The bunker: concrete walls, a heavy roof, the big chest inside.
    const bz = -2.8;
    for (const sx of [-1, 1]) wall({ x: sx * 1.55, z: bz, cols: 3, rows: 6, type: 'concrete', along: 'z' });
    wall({ x: 0, z: bz - 1.45, cols: 3, rows: 6, type: 'concrete' });
    B('wood', 0, 0, bz + 1.1, 2.4, 1.2, 0.3);
    B('wood', 0, 1.202, bz + 1.1, 2.4, 1.2, 0.3);
    const roof = [];
    for (let i = 0; i < 3; i++) roof.push(B('concrete', 0, 2.42, bz - 1.1 + i * 1.1, 3.9, 0.3, 1.08));
    w.floor(roof);
    w.chest([0, 0, bz - 0.2], ['bomb', 'cluster'], { tier: 'chest' });
    gold(-0.95, 0, bz - 0.2, 2);
    gold(0.95, 0, bz - 0.2, 2);

    // Watchtower on the bunker roof.
    y = 2.73;
    y = storey({ x: 0, y, z: bz, w: 2.8, d: 2.2, h: 1.7 });
    w.tnt([0, y, bz]);
    pot(-0.8, y, bz);
    pot(0.8, y, bz);
    y = storey({ x: 0, y, z: bz, w: 2.5, d: 2.1, h: 1.6 });
    gold(0, y, bz, 3);
    y = storey({ x: 0, y, z: bz, w: 2.2, d: 2.0, h: 1.5, glass: true });
    w.chest([0, y, bz], 'bomb');
  },
};
