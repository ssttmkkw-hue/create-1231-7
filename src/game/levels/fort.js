// Fortress: a palisade, then a stone wall with a weak brick gatehouse, powder
// stores between them, and the crown in a concrete bunker under a watchtower.
import { kit } from './kit.js';

export default {
  id: 'fort',
  icon: 'fort',
  card: ['#8d6e63', '#455a64'],
  bounds: { w: 11.2, h: 11.6, d: 10 },
  aimZ: 4.4,
  theme: {
    sky: ['#3f7fd9', '#bfe0ff', '#e6f3ff'],
    ground: { tex: 'grass', color: '#a8c46a' },
    pad: '#cdbb8a',
    hills: ['#8fb35f', '#7aa352'],
    sun: { color: '#fff0d0', intensity: 2.7, pos: [-11, 23, 15] },
    music: 'pirate',
  },
  build(w) {
    const { B, wall, stack, storey, T, coins } = kit(w);

    // Palisade of tall logs, with a low gate.
    for (let i = -8; i <= 8; i++) {
      if (Math.abs(i) <= 1) continue;
      B('wood', i * 0.6, 0, 4.4, 0.56, 2.6 + (i % 2 ? 0.3 : 0), 0.56);
    }
    B('wood', 0, 0, 4.4, 1.72, 1.2, 0.4);
    coins(0, 1.2, 4.4, 3);

    // Powder stores between the two walls.
    for (const sx of [-1, 1]) {
      const x = sx * 3.0;
      w.tnt([x - 0.45, 0, 3.1]);
      w.tnt([x + 0.45, 0, 3.1]);
      w.tnt([x, 0.9, 3.1]);
    }

    // Stone curtain wall; the gatehouse in the middle is brick and planks.
    const top = wall({
      x: 0, z: 1.7, cols: 7, rows: 9, b: [1.2, 0.6, 0.7],
      types: (row, u) => (Math.abs(u) < 1.9 ? (row < 3 && Math.abs(u) < 0.7 ? 'wood' : 'clay') : 'stone'),
    });
    for (let i = -3; i <= 3; i += 2) B('stone', i * 1.2, top, 1.7, 0.6, 0.6, 0.7);
    coins(-1.2, top, 1.7, 3);
    coins(1.2, top, 1.7, 3);

    // Corner towers.
    const tl = stack({ x: -4.85, z: 1.7, rows: 14, type: 'stone' });
    w.vault([-4.85, tl, 1.7], { tier: 'safe', hp: 3, size: 1.1 });
    const tr = stack({ x: 4.85, z: 1.7, rows: 14, type: 'stone' });
    w.crate([4.85, tr, 1.7], 'cluster');

    // Courtyard.
    const table = (x, z, item) => {
      for (const k of [-0.45, 0.45]) B('wood', x + k, 0, z, 0.3, 1.0, 0.9);
      B('wood', x, 1.002, z, 1.5, 0.2, 1.1);
      w.crate([x, 1.21, z], item);
    };
    table(-3.6, -0.4, 'quake');
    table(3.6, -0.4, 'rocket');
    w.vault([3.9, 0, -3.0], { tier: 'safe', hp: 3 });
    T('amethyst', -3.9, 0, -3.0);
    T('topaz', -4.5, 0, -2.5);

    // The bunker: concrete walls, a heavy roof, the crown inside.
    const bz = -2.8;
    for (const sx of [-1, 1]) wall({ x: sx * 1.55, z: bz, cols: 2, rows: 4, type: 'concrete', along: 'z' });
    wall({ x: 0, z: bz - 1.5, cols: 3, rows: 4, type: 'concrete' });
    B('wood', 0, 0, bz + 1.0, 2.4, 1.2, 0.3);
    B('wood', 0, 1.202, bz + 1.0, 2.4, 1.2, 0.3);
    B('concrete', 0, 2.41, bz - 0.2, 4.0, 0.35, 3.2);
    w.vault([0, 0, bz - 0.2], { tier: 'crown', hp: 6 });

    // Watchtower on the bunker roof.
    let y = 2.77;
    y = storey({ x: 0, y, z: bz - 0.2, w: 2.8, d: 2.2, h: 1.9, pillar: 'wood', slab: 'wood' });
    T('star', 0, y, bz - 0.2);
    y = storey({ x: 0, y, z: bz - 0.2, w: 2.5, d: 2.1, h: 1.8, pillar: 'wood', slab: 'wood' });
    coins(-0.5, y, bz - 0.2, 3);
    coins(0.5, y, bz - 0.2, 3);
    y = storey({ x: 0, y, z: bz - 0.2, w: 2.2, d: 2.0, h: 1.7, pillar: 'glass', slab: 'wood' });
    w.crate([0, y, bz - 0.2], 'bomb');
  },
};
