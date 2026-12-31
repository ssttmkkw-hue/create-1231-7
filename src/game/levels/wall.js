// The Great Wall: a tall brick wall between two stone towers. Behind it sit the
// item crates and a safe; the crown vault looks down from the keep at the back.
import { kit } from './kit.js';

export default {
  id: 'wall',
  icon: 'wall',
  card: ['#f08a5d', '#b83b5e'],
  bounds: { w: 11, h: 12.4, d: 8 },
  aimZ: 2.4,
  theme: {
    sky: ['#4aa3ff', '#cfeaff', '#eaf6ff'],
    ground: { tex: 'grass', color: '#8fcf6a' },
    pad: '#b9d99a',
    hills: ['#7fc266', '#69b257'],
    sun: { color: '#fff3d6', intensity: 2.7, pos: [-10, 24, 16] },
    music: 'castle',
  },
  build(w) {
    const { B, wall, stack, storey, T, coins } = kit(w);

    // Front wall. The gate in the middle is planks: the weak spot.
    const top = wall({
      x: 0, z: 2, cols: 7, rows: 13, type: 'clay',
      types: (row, u) => (row < 5 && Math.abs(u) < 0.7 ? 'wood' : 'clay'),
    });
    for (let i = -3; i <= 3; i += 2) B('clay', i * 1.2, top, 2, 0.6, 0.6, 0.6);
    coins(-2.4, top, 2, 3);
    coins(2.4, top, 2, 3);

    // Corner towers.
    for (const sx of [-1, 1]) {
      const t = stack({ x: sx * 4.85, z: 2, rows: 17, type: 'stone' });
      B('wood', sx * 4.85, t, 2, 1.5, 0.2, 1.5);
      T(sx < 0 ? 'ruby' : 'sapphire', sx * 4.85, t + 0.2, 2);
    }

    // Courtyard: crates on tables, a safe, a powder store.
    const table = (x, z, item) => {
      for (const k of [-0.45, 0.45]) B('wood', x + k, 0, z, 0.3, 1.0, 0.9);
      B('wood', x, 1.002, z, 1.5, 0.2, 1.1);
      w.crate([x, 1.21, z], item);
    };
    table(-2.9, 0, 'bomb');
    table(2.9, 0, 'drill');
    w.vault([0, 0, 0], { tier: 'safe', hp: 3 });
    w.tnt([-1.3, 0, -0.2]);
    w.tnt([1.3, 0, -0.2]);

    // The keep: five storeys, with the crown on the roof above the wall.
    let y = 0;
    const z = -2.6;
    y = storey({ x: 0, y, z, w: 3.8, d: 2.6, h: 2.0, pillar: 'stone', slab: 'wood', t: 0.6 });
    T('emerald', 0, y, z);
    y = storey({ x: 0, y, z, w: 3.5, d: 2.5, h: 1.9, pillar: 'stone', slab: 'wood', t: 0.55 });
    coins(-0.7, y, z, 3);
    coins(0.7, y, z, 3);
    y = storey({ x: 0, y, z, w: 3.2, d: 2.4, h: 1.8, pillar: 'wood', slab: 'wood' });
    w.crate([0, y, z], 'rocket');
    y = storey({ x: 0, y, z, w: 2.9, d: 2.3, h: 1.7, pillar: 'wood', slab: 'wood' });
    T('star', 0, y, z);
    y = storey({ x: 0, y, z, w: 2.6, d: 2.2, h: 1.5, pillar: 'glass', slab: 'wood' });
    w.vault([0, y, z], { tier: 'crown', hp: 6 });
  },
};
