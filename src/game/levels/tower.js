// Skyscraper: a city block of timber-and-glass towers, two rows deep. Every
// floor carries something; take out the posts and it all comes down together.
import { kit } from './kit.js';

export default {
  id: 'tower',
  icon: 'tower',
  card: ['#6a5cff', '#22b8cf'],
  bounds: { w: 10.4, h: 14.6, d: 9 },
  aimZ: 2.8,
  theme: {
    sky: ['#5b6ee8', '#ffc9a3', '#ffe9cf'],
    ground: { tex: 'tiles', color: '#b8bcc9' },
    pad: '#d4d7e2',
    hills: ['#8d8fc0', '#7a7cb0'],
    sun: { color: '#ffe2bd', intensity: 2.6, pos: [-12, 22, 15] },
    cloud: '#fff1e2',
    music: 'tower',
  },
  build(w) {
    const { B, storey, table, gold, pot, barrel, boulder } = kit(w);

    // A tower from a list of [post, height]; returns the top of every floor.
    const tower = (x, z, W, D, plan, shrink = 0.07, mid = false) => {
      let y = 0;
      return plan.map(([post, h], i) => (y = storey({
        x, y, z, w: W - i * shrink, d: D, h, post, deck: post === 'concrete' ? 'concrete' : 'wood',
        t: post === 'concrete' ? 0.52 : 0.42, glass: true, mid,
      })));
    };

    // Back row.
    const back = [-1, 1].map((sx) => tower(sx * 2.7, -4.2, 2.8, 2.5, [
      ['concrete', 1.9], ['concrete', 1.7], ['wood', 1.6], ['wood', 1.6], ['wood', 1.6],
    ]));
    for (const [i, sx] of [[0, -1], [1, 1]]) {
      const x = sx * 2.7, t = back[i];
      barrel(x, t[0], -4.2);
      gold(x, t[1], -4.2, 2);
      pot(x - 0.5, t[2], -4.2);
      pot(x + 0.5, t[2], -4.2);
      w.chest([x, t[3], -4.2], sx < 0 ? 'rocket' : 'quake');
      boulder(x, t[4], -4.2, 0.55);
    }

    // The main tower: seven floors on six posts each, the big chest near the top.
    const m = tower(0, -0.6, 3.9, 2.9, [
      ['concrete', 1.9], ['concrete', 1.7], ['concrete', 1.6], ['wood', 1.6], ['wood', 1.6], ['wood', 1.6], ['wood', 1.5],
    ], 0.12, true);
    const mz = -0.6;
    w.chest([0, 0, mz], 'bomb');
    barrel(-1.0, m[0], mz);
    barrel(1.0, m[0], mz);
    w.tnt([0, m[1], mz]);
    gold(-0.8, m[2], mz, 2);
    gold(0.8, m[2], mz, 2);
    w.chest([0, m[3], mz], 'cluster');
    pot(-0.9, m[3], mz);
    pot(0.9, m[3], mz);
    w.tnt([0, m[4], mz]);
    w.chest([0, m[5], mz], ['bomb', 'drill'], { tier: 'chest' });
    gold(0, m[6], mz, 3);
    pot(-0.7, m[6], mz, '#5aa6d9');
    pot(0.7, m[6], mz, '#5aa6d9');

    // Front corners.
    for (const sx of [-1, 1]) {
      const x = sx * 3.8, z = 1.1;
      const t = tower(x, z, 2.5, 2.3, [['concrete', 1.6], ['concrete', 1.6], ['wood', 1.6], ['wood', 1.6]]);
      if (sx < 0) {
        w.chest([x, 0, z], 'drill');
        pot(x - 0.4, t[0], z);
        pot(x + 0.4, t[0], z);
        barrel(x, t[1], z);
        gold(x, t[2], z, 2);
        w.chest([x, t[3], z], 'heavy');
      } else {
        w.tnt([x, 0, z]);
        barrel(x, t[0], z);
        w.tnt([x, t[1], z]);
        gold(x, t[2], z, 2);
        w.chest([x, t[3], z], 'golden');
      }
    }

    // Street stalls.
    for (const sx of [-1, 1]) {
      const y = table(sx * 1.3, 0, 3.1);
      pot(sx * 1.3 - 0.3, y, 3.1, '#5aa6d9');
      pot(sx * 1.3 + 0.3, y, 3.1);
    }
    void B;
  },
};
