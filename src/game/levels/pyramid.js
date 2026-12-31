// Pyramid: heavy sandstone blocks that ordinary shots can only nudge. The item
// crates out front decide who gets to dig out the crown inside.
import { kit } from './kit.js';

export default {
  id: 'pyramid',
  icon: 'pyramid',
  card: ['#f6c453', '#e07a3f'],
  bounds: { w: 10.6, h: 10.6, d: 8 },
  aimZ: 3.4,
  theme: {
    sky: ['#2f8fdc', '#ffe3b0', '#fff2d6'],
    ground: { tex: 'sand', color: '#ecd193' },
    pad: '#f4dfa8',
    hills: ['#e3c27a', '#d6b268'],
    sun: { color: '#fff0c8', intensity: 3.0, pos: [-9, 26, 14] },
    cloud: '#fff8ea',
    music: 'temple',
  },
  build(w) {
    const { B, T, coins } = kit(w);
    const S = 1.15, H = 1.0, g = 0.002;
    // Each layer is one block narrower than the one below, so every block
    // rests on two. The lower layers are three blocks deep.
    const zRows = (L) => (L < 3 ? [S, 0, -S] : L < 6 ? [S / 2, -S / 2] : [0]);
    for (let L = 0; L < 8; L++) {
      const n = 9 - L;
      const y = L * (H + g);
      for (const z of zRows(L)) {
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * S;
          if (L === 0 && x === 0 && z === 0) continue; // the chamber
          if (L === 0 && x === 0 && z === S) { B('wood', x, y, z, S, H, S); continue; } // the door
          // Stone lintels over the chamber and its door.
          if (L === 1 && z >= 0 && Math.abs(x) < S) {
            if (x < 0) B('stone', 0, y, z, 2 * S, H, S);
            continue;
          }
          B('sand', x, y, z, S, H, S);
        }
      }
    }
    w.vault([0, 0, 0], { tier: 'crown', hp: 6, size: 0.96 });
    // The capstone is a safe.
    w.vault([0, 8 * (H + g), 0], { tier: 'safe', hp: 3, size: 1.1 });
    T('diamond', 0, 8 * (H + g) + 1.1, 0);
    // Treasure on the steps.
    for (const sx of [-1, 1]) {
      coins(sx * 4 * S, H, S, 2);
      coins(sx * 3 * S, 3 * H, S / 2, 2);
      T('star', sx * 2 * S, 5 * H + 0.01, S / 2);
      T(sx < 0 ? 'topaz' : 'ruby', sx * S, 7 * H + 0.02, 0);
    }

    // Offering tables out front: whoever opens a crate keeps the ball.
    const table = (x, z, item) => {
      for (const k of [-0.4, 0.4]) B('clay', x + k, 0, z, 0.3, 0.8, 0.8);
      B('wood', x, 0.802, z, 1.4, 0.2, 1.0);
      w.crate([x, 1.01, z], item);
    };
    table(-4.1, 3.6, 'bomb');
    table(-1.6, 3.8, 'drill');
    table(1.6, 3.8, 'rocket');
    table(4.1, 3.6, 'cluster');
    w.tnt([-2.85, 0, 2.9]);
    w.tnt([2.85, 0, 2.9]);
  },
};
