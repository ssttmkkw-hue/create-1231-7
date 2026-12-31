// Pyramid: seventeen courses of sandstone with a treasure chamber at its heart
// and loaded ledges all the way up.
import { kit } from './kit.js';

export default {
  id: 'pyramid',
  icon: 'pyramid',
  card: ['#f6c453', '#e07a3f'],
  bounds: { w: 10.8, h: 10.6, d: 8 },
  aimZ: 3.6,
  theme: {
    sky: ['#2f8fdc', '#ffe3b0', '#fff2d6'],
    ground: { tex: 'sand', color: '#d9a85a' },
    pad: '#e8c27a',
    hills: ['#cf9a52', '#c08a48'],
    sun: { color: '#fff0c8', intensity: 3.0, pos: [-9, 26, 14] },
    cloud: '#fff8ea',
    music: 'temple',
  },
  build(w) {
    const { B, table, gold, pot, barrel } = kit(w);
    const S = 0.58, H = 0.54, g = 0.002;
    // Each course is one block narrower than the one below, so every block
    // rests on two. The pyramid is a shell: three blocks deep around the
    // chamber at the bottom, two deep above it, then a single row to the top.
    const zRows = (L) => (L < 3 ? [S, 0, -S] : L < 9 ? [S / 2, -S / 2] : [0]);
    const N = 18;
    let tier = [];
    for (let L = 0; L < N - 1; L++) {
      const n = N - L;
      const y = L * (H + g);
      const course = [];
      for (const z of zRows(L)) {
        const mid = Math.abs(z) < 0.01;
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * S;
          // The chamber in the middle row, behind a wooden door.
          if (L < 2 && mid && Math.abs(x) < S * 1.6) continue;
          if (L < 2 && z === S && Math.abs(x) < S * 1.1) { B('wood', x, y, z, S, H, S); continue; }
          // A stone lintel carries the courses above the chamber.
          if (L === 2 && mid && Math.abs(x) < 2.6 * S) {
            if (x < -2 * S) B('stone', 0, y, z, 5 * S, H, S);
            continue;
          }
          course.push(B('sand', x, y, z, S, H, S));
        }
      }
      // Two courses together count as one storey.
      if (L >= 5) {
        tier.push(...course);
        if (L % 2 === 0 || L === N - 2) { w.floor(tier); tier = []; }
      }
    }
    const apex = (N - 1) * (H + g);
    gold(0, apex, 0, 3);
    w.chest([0, 0, 0], ['bomb', 'rocket'], { tier: 'chest' });

    // Things on the side ledges, all the way up.
    const ledge = (c, sx) => [sx * ((N - c - 0.5) / 2) * S, (c + 1) * (H + g), zRows(c)[0]];
    for (const sx of [-1, 1]) {
      pot(...ledge(0, sx));
      pot(...ledge(2, sx), '#5aa6d9');
      gold(...ledge(4, sx));
      pot(...ledge(6, sx));
      gold(...ledge(8, sx));
      pot(...ledge(10, sx), '#5aa6d9');
      gold(...ledge(12, sx));
      pot(...ledge(14, sx));
    }

    // Offering tables out front.
    let y = table(-4.0, 0, 3.6, 'clay');
    w.chest([-4.0, y, 3.6], 'bomb');
    y = table(-1.6, 0, 3.9, 'clay');
    w.chest([-1.6, y, 3.9], 'drill');
    y = table(1.6, 0, 3.9, 'clay');
    w.chest([1.6, y, 3.9], 'quake');
    y = table(4.0, 0, 3.6, 'clay');
    w.chest([4.0, y, 3.6], 'cluster');
    w.tnt([-2.8, 0, 3.0]);
    w.tnt([2.8, 0, 3.0]);
    barrel(0, 0, 3.4);
  },
};
