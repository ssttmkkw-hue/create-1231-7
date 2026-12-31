// Skyscraper: a city block of glass-and-timber towers, two rows deep. Take out
// the pillars and whole floors come down with whatever was standing on them.
import { kit } from './kit.js';

export default {
  id: 'tower',
  icon: 'tower',
  card: ['#6a5cff', '#22b8cf'],
  bounds: { w: 10.2, h: 15.2, d: 9 },
  aimZ: 2.6,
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
    const { B, storey, T, coins } = kit(w);

    // One floor with a glass front. Returns the top of its slab.
    const floor = (x, z, y, W, D, h, pillar, t = 0.5) => {
      const top = storey({ x, y, z, w: W, d: D, h, pillar, slab: pillar === 'concrete' ? 'concrete' : 'wood', t });
      B('glass', x, y, z + D / 2 - 0.2, W - 2 * t - 0.5, h - 0.05, 0.1);
      return top;
    };
    // A tower from a list of [pillar, height]; returns the top of every floor.
    const tower = (x, z, W, D, plan, shrink = 0.08) => {
      let y = 0;
      return plan.map(([pillar, h], i) => (y = floor(x, z, y, W - i * shrink, D, h, pillar, pillar === 'concrete' ? 0.6 : 0.5)));
    };

    // Back row: two concrete-footed blocks with a skybridge between them.
    const back = [-1, 1].map((sx) => tower(sx * 2.7, -4.2, 2.8, 2.6, [
      ['concrete', 2.0], ['concrete', 1.8], ['wood', 1.7], ['wood', 1.7], ['glass', 1.7], ['wood', 1.6],
    ], 0.06));
    B('wood', 0, back[0][3], -4.2, 3.4, 0.25, 1.4);
    w.vault([0, back[0][3] + 0.26, -4.2], { tier: 'safe', hp: 3, size: 1.1 });
    w.crate([-2.7, back[0][5], -4.2], 'rocket');
    T('diamond', 2.7, back[1][5], -4.2);
    coins(-2.7, back[0][2], -4.2, 4);
    T('amethyst', 2.7, back[1][2], -4.2);

    // The main tower, seven floors, with the crown on its roof.
    const main = tower(0, -0.6, 4.0, 3, [
      ['concrete', 2.0], ['concrete', 1.8], ['concrete', 1.7], ['wood', 1.7], ['wood', 1.7], ['glass', 1.7], ['wood', 1.6],
    ], 0.13);
    w.crate([0, 0, -0.6], 'bomb');
    T('ruby', -0.9, main[0], -0.6);
    T('ruby', 0.9, main[0], -0.6);
    w.vault([0, main[1], -0.6], { tier: 'safe', hp: 3 });
    w.crate([0, main[2], -0.6], 'quake');
    coins(-0.8, main[3], -0.6, 4);
    coins(0.8, main[3], -0.6, 4);
    T('star', 0, main[4], -0.6);
    T('emerald', 0, main[5], -0.6);
    w.vault([0, main[6], -0.6], { tier: 'crown', hp: 6 });

    // Front corners: two lighter towers.
    for (const sx of [-1, 1]) {
      const x = sx * 3.75;
      const tp = tower(x, 1.0, 2.5, 2.4, [['concrete', 1.6], ['wood', 1.6], ['wood', 1.6], ['glass', 1.6], ['wood', 1.6]]);
      if (sx < 0) {
        w.crate([x, 0, 1.0], 'drill');
        T('emerald', x, tp[1], 1.0);
        coins(x, tp[2], 1.0, 4);
        w.crate([x, tp[4], 1.0], 'heavy');
      } else {
        w.tnt([x, 0, 1.0]);
        w.tnt([x, tp[1], 1.0]);
        coins(x, tp[2], 1.0, 4);
        T('sapphire', x, tp[3], 1.0);
        w.crate([x, tp[4], 1.0], 'cluster');
      }
    }

    // Street kiosks to warm up on.
    for (const sx of [-1, 1]) {
      const x = sx * 1.3;
      B('wood', x - 0.35, 0, 3.0, 0.25, 0.9, 0.7);
      B('wood', x + 0.35, 0, 3.0, 0.25, 0.9, 0.7);
      B('clay', x, 0.902, 3.0, 1.2, 0.25, 0.9);
      coins(x, 1.16, 3.0, 3, 'silver');
    }
  },
};
