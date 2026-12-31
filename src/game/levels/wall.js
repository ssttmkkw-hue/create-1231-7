// The Great Wall: a tall brick wall between two stone towers with a boulder
// on each. Behind it are a busy courtyard and a five-storey keep stacked with
// crates, barrels and gold.
import { kit } from './kit.js';

export default {
  id: 'wall',
  icon: 'wall',
  card: ['#f08a5d', '#b83b5e'],
  bounds: { w: 10.8, h: 12.2, d: 8 },
  aimZ: 2.5,
  theme: {
    sky: ['#4aa3ff', '#cfeaff', '#eaf6ff'],
    ground: { tex: 'grass', color: '#8fcf6a' },
    pad: '#b9d99a',
    hills: ['#7fc266', '#69b257'],
    sun: { color: '#fff3d6', intensity: 2.7, pos: [-10, 24, 16] },
    music: 'castle',
  },
  build(w) {
    const { B, wall, ring, storey, table, gold, pot, barrel, boulder } = kit(w);

    // Front wall. The gate in the middle is planks: the weak spot.
    const top = wall({
      x: 0, z: 2, cols: 10, rows: 16,
      types: (row, u) => (row < 6 && Math.abs(u) < 0.9 ? 'wood' : 'clay'),
    });
    for (let i = -4; i <= 4; i += 2) B('clay', i * 0.8 + 0.4, top, 2, 0.8, 0.4, 0.5);
    for (const x of [-2.8, -1.2, 1.2, 2.8]) pot(x, top, 2);

    // Corner towers, each with a boulder waiting on top.
    for (const sx of [-1, 1]) {
      const x = sx * 4.75;
      const t = ring({ x, z: 2, rows: 19 });
      B('wood', x, t, 2, 1.5, 0.16, 1.5);
      boulder(x, t + 0.17, 2, 0.5);
    }

    // Courtyard.
    let y = table(-2.6, 0, 0.2);
    w.chest([-2.6, y, 0.2], 'bomb');
    y = table(2.6, 0, 0.2);
    w.chest([2.6, y, 0.2], 'drill');
    barrel(-0.5, 0, 0.3);
    barrel(0.5, 0, 0.3);
    barrel(0, 0.81, 0.3);
    w.tnt([-1.5, 0, -0.3]);
    w.tnt([1.5, 0, -0.3]);
    for (const x of [-3.7, 3.7]) { pot(x, 0, 0.4, '#5aa6d9'); pot(x, 0, -0.3, '#5aa6d9'); }

    // The keep: five storeys, every one loaded.
    const z = -2.6;
    y = storey({ x: 0, y: 0, z, w: 3.8, d: 2.6, h: 1.9, post: 'stone', t: 0.5 });
    gold(-0.9, y, z, 2);
    gold(0.9, y, z, 2);
    pot(0, y, z);
    y = storey({ x: 0, y, z, w: 3.5, d: 2.5, h: 1.7, post: 'stone', t: 0.46 });
    w.chest([0, y, z], 'rocket');
    barrel(-1.0, y, z);
    barrel(1.0, y, z);
    y = storey({ x: 0, y, z, w: 3.2, d: 2.4, h: 1.6 });
    w.tnt([0, y, z]);
    pot(-0.9, y, z);
    pot(0.9, y, z);
    y = storey({ x: 0, y, z, w: 2.9, d: 2.3, h: 1.6 });
    w.chest([0, y, z], ['cluster', 'quake'], { tier: 'chest' });
    y = storey({ x: 0, y, z, w: 2.6, d: 2.2, h: 1.4, glass: true });
    gold(0, y, z, 3);
    pot(-0.8, y, z, '#5aa6d9');
    pot(0.8, y, z, '#5aa6d9');
  },
};
