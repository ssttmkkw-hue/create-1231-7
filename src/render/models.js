// Procedural geometry for every object in the game. Nothing is loaded from
// disk: blocks, coins, gems, chests and props are all built here, with
// rounded edges and bevels so they read as manufactured toy pieces.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GEM_COLORS } from '../core/materials.js';

const V2 = (x, y) => new THREE.Vector2(x, y);

export class Models {
  constructor(lib) {
    this.lib = lib;
    this.geos = new Map();
  }

  geo(key, make) {
    let g = this.geos.get(key);
    if (!g) {
      g = make();
      this.geos.set(key, g);
    }
    return g;
  }

  mesh(geometry, material, shadows = true) {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = shadows;
    m.receiveShadow = shadows;
    return m;
  }

  // seg: smoothness of the rounded edges (1 is plenty for a small brick).
  box(sx, sy, sz, bevel, seg = 3) {
    const r = bevel ?? Math.min(0.06, Math.min(sx, sy, sz) * 0.22);
    const key = `box|${sx.toFixed(3)}|${sy.toFixed(3)}|${sz.toFixed(3)}|${r.toFixed(3)}|${seg}`;
    return this.geo(key, () => new RoundedBoxGeometry(sx, sy, sz, seg, r));
  }

  // Cylinder along Y with softened rims.
  cyl(r, h, seg = 28) {
    const key = `cyl|${r.toFixed(3)}|${h.toFixed(3)}|${seg}`;
    return this.geo(key, () => {
      const b = Math.min(0.05, r * 0.2, h * 0.2);
      const hh = h / 2;
      const pts = [
        V2(0, -hh), V2(r - b, -hh), V2(r - b * 0.3, -hh + b * 0.3), V2(r, -hh + b),
        V2(r, hh - b), V2(r - b * 0.3, hh - b * 0.3), V2(r - b, hh), V2(0, hh),
      ];
      return new THREE.LatheGeometry(pts, seg);
    });
  }

  sphere(r, seg = 32) {
    return this.geo(`sph|${r.toFixed(3)}|${seg}`, () => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)));
  }

  cone(r, h, seg = 24) {
    return this.geo(`cone|${r.toFixed(3)}|${h.toFixed(3)}|${seg}`, () => new THREE.ConeGeometry(r, h, seg));
  }

  // --- treasure -----------------------------------------------------------

  coin(kind) {
    const g = this.geo('coin', () => {
      const r = 0.17, t = 0.035;
      const pts = [
        V2(0, -t * 0.6), V2(r * 0.72, -t * 0.6), V2(r * 0.8, -t), V2(r - 0.01, -t), V2(r, -t + 0.01),
        V2(r, t - 0.01), V2(r - 0.01, t), V2(r * 0.8, t), V2(r * 0.72, t * 0.6), V2(0, t * 0.6),
      ];
      return new THREE.LatheGeometry(pts, 24);
    });
    const color = kind === 'silver' ? '#dfe6ee' : '#ffc93a';
    const m = this.mesh(g, this.lib.get('coin', color));
    const star = this.mesh(this.starGeo(0.085, 0.022), this.lib.get('coin', kind === 'silver' ? '#f5f8fb' : '#ffe27a'), false);
    star.rotation.x = -Math.PI / 2;
    star.position.y = 0.012;
    m.add(star);
    const star2 = star.clone();
    star2.rotation.x = Math.PI / 2;
    star2.position.y = -0.012;
    m.add(star2);
    return m;
  }

  gemGeo(cut) {
    return this.geo(`gem|${cut}`, () => {
      let g;
      if (cut === 'round') {
        g = new THREE.LatheGeometry([V2(0, -0.19), V2(0.2, 0.03), V2(0.13, 0.13), V2(0, 0.13)], 8);
      } else if (cut === 'emerald') {
        g = new THREE.LatheGeometry([V2(0, -0.15), V2(0.2, -0.02), V2(0.2, 0.06), V2(0.12, 0.14), V2(0, 0.14)], 6);
        g.scale(1.1, 1, 0.8);
      } else if (cut === 'diamond') {
        g = new THREE.LatheGeometry([V2(0, -0.27), V2(0.27, 0.04), V2(0.17, 0.16), V2(0, 0.16)], 10);
      } else {
        g = new THREE.OctahedronGeometry(0.2, 0);
        g.scale(0.85, 1.15, 0.85);
      }
      g = g.toNonIndexed();
      g.computeVertexNormals();
      return g;
    });
  }

  gem(kind) {
    const cut = { ruby: 'round', emerald: 'emerald', sapphire: 'octa', amethyst: 'round', topaz: 'octa', diamond: 'diamond' }[kind] ?? 'round';
    const g = this.gemGeo(cut);
    return this.mesh(g, this.lib.get('gem', GEM_COLORS[kind] ?? '#ffffff'));
  }

  // Hull points for a gem's collider.
  gemHull(mesh) {
    return new Float32Array(mesh.geometry.attributes.position.array);
  }

  starGeo(r, depth) {
    return this.geo(`star|${r}|${depth}`, () => {
      const s = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 ? r * 0.48 : r;
        const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
        const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
        if (i === 0) s.moveTo(x, y);
        else s.lineTo(x, y);
      }
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, {
        depth, bevelEnabled: true, bevelThickness: depth * 0.5, bevelSize: r * 0.08, bevelSegments: 2,
      });
      g.translate(0, 0, -depth / 2);
      return g;
    });
  }

  star() {
    const m = this.mesh(this.starGeo(0.26, 0.09), this.lib.get('gold', '#ffe14d', { emissiveIntensity: 3 }));
    return m;
  }

  goldBrick(sx = 0.62, sy = 0.24, sz = 0.3) {
    return this.mesh(this.box(sx, sy, sz, 0.05), this.lib.get('gold', '#ffcf40'));
  }

  capsule(color) {
    const g = new THREE.Group();
    const top = this.mesh(
      this.geo('capTop', () => new THREE.SphereGeometry(0.23, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)),
      this.lib.get('plastic', color));
    const bottom = this.mesh(
      this.geo('capBot', () => new THREE.SphereGeometry(0.23, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)),
      this.lib.get('plastic', '#ffffff'));
    const band = this.mesh(
      this.geo('capBand', () => new THREE.TorusGeometry(0.232, 0.018, 8, 28)),
      this.lib.get('gold', '#ffd24a'), false);
    band.rotation.x = Math.PI / 2;
    g.add(top, bottom, band);
    return g;
  }

  mysteryBox() {
    const mat = this.lib.custom('mystery', () => new THREE.MeshPhysicalMaterial({
      map: this.lib.texture('question'), roughness: 0.3, clearcoat: 0.8,
      emissive: new THREE.Color('#ff9a2e'), emissiveIntensity: 0.25,
    }));
    return this.mesh(this.box(0.52, 0.52, 0.52, 0.07), mat);
  }

  // Treasure chest: a banded wooden body with a domed lid on a pivot, so the
  // lid can swing open. Returns the group plus the lid pivot.
  chest(tier = 'wood') {
    const W = 0.95, H = 0.42, D = 0.62;
    const woodColor = tier === 'royal' ? '#7a3b8f' : tier === 'jackpot' ? '#b8372e' : '#a9682f';
    const bandMat = this.lib.get(tier === 'wood' ? 'metal' : 'gold', tier === 'wood' ? '#c9a548' : '#ffd24a');
    const wood = this.lib.get('wood', woodColor);
    const g = new THREE.Group();
    const body = this.mesh(this.box(W, H, D, 0.04), wood);
    body.position.y = -0.14;
    g.add(body);
    for (const x of [-W * 0.32, W * 0.32]) {
      const band = this.mesh(this.box(0.09, H + 0.02, D + 0.03, 0.015), bandMat);
      band.position.set(x, -0.14, 0);
      g.add(band);
    }
    const trim = this.mesh(this.box(W + 0.03, 0.06, D + 0.03, 0.02), bandMat);
    trim.position.y = 0.05;
    g.add(trim);

    const lid = new THREE.Group();
    lid.position.set(0, 0.08, -D / 2);
    const dome = this.mesh(
      this.geo('chestLid', () => {
        const c = new THREE.CylinderGeometry(D / 2, D / 2, W, 20, 1, false, 0, Math.PI);
        c.rotateZ(Math.PI / 2);
        c.rotateX(-Math.PI / 2);
        return c;
      }), wood);
    dome.scale.y = 0.72;
    dome.position.set(0, 0, D / 2);
    lid.add(dome);
    for (const x of [-W * 0.32, W * 0.32]) {
      const band = this.mesh(
        this.geo('chestLidBand', () => {
          const c = new THREE.CylinderGeometry(D / 2 + 0.015, D / 2 + 0.015, 0.09, 20, 1, false, 0, Math.PI);
          c.rotateZ(Math.PI / 2);
          c.rotateX(-Math.PI / 2);
          return c;
        }), bandMat);
      band.scale.y = 0.72;
      band.position.set(x, 0, D / 2);
      lid.add(band);
    }
    const lock = this.mesh(this.box(0.14, 0.18, 0.06, 0.02), this.lib.get('gold', '#ffd24a'));
    lock.position.set(0, -0.02, D + 0.02);
    lid.add(lock);
    g.add(lid);

    // Warm glow that appears once the chest is open.
    const glow = new THREE.PointLight('#ffcf5a', 0, 4, 2);
    glow.position.y = 0.2;
    g.add(glow);
    return { group: g, lid, glow, size: [W, 0.7, D] };
  }

  jar(r, h, look) {
    const g = this.geo(`jar|${r}|${h}`, () => {
      const t = 0.05;
      const pts = [
        V2(0, 0), V2(r, 0), V2(r, h * 0.82), V2(r * 0.82, h * 0.95), V2(r * 0.86, h),
        V2(r * 0.86 - t, h), V2(r * 0.82 - t, h * 0.94), V2(r - t, h * 0.8), V2(r - t, t), V2(0, t),
      ];
      return new THREE.LatheGeometry(pts, 28);
    });
    if (look === 'gold') {
      const urn = this.mesh(g, this.lib.get('gold', '#f5b83a', { side: THREE.DoubleSide }));
      for (const y of [h * 0.2, h * 0.7]) {
        const band = this.mesh(this.geo(`urnBand|${r}`, () => new THREE.TorusGeometry(r + 0.01, 0.035, 8, 32)), this.lib.get('gem', '#2fe08a'), false);
        band.rotation.x = Math.PI / 2;
        band.position.y = y;
        urn.add(band);
      }
      return urn;
    }
    const m = this.mesh(g, this.lib.get('glass', '#bfeaff'), false);
    m.castShadow = true;
    m.renderOrder = 2;
    return m;
  }

  barrel(r, h) {
    const g = new THREE.Group();
    const body = this.mesh(
      this.geo(`barrel|${r}|${h}`, () => {
        const hh = h / 2;
        const pts = [];
        pts.push(V2(0, -hh));
        for (let i = 0; i <= 8; i++) {
          const t = i / 8;
          pts.push(V2(r * (0.84 + 0.16 * Math.sin(t * Math.PI)), -hh + t * h));
        }
        pts.push(V2(0, hh));
        return new THREE.LatheGeometry(pts, 20);
      }), this.lib.get('wood', '#b9783f'));
    g.add(body);
    for (const y of [-h * 0.28, h * 0.28]) {
      const hoop = this.mesh(
        this.geo(`hoop|${r}`, () => new THREE.TorusGeometry(r * 0.965, 0.03, 6, 24)),
        this.lib.get('metal', '#77808c'), false);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = y;
      g.add(hoop);
    }
    return g;
  }

  // --- targets ------------------------------------------------------------

  // Crack overlay drawn once and shared; opacity is set per vault.
  crackTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.strokeStyle = 'rgba(20,16,24,0.95)';
    ctx.lineCap = 'round';
    let s = 4711;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let k = 0; k < 7; k++) {
      let x = 128 + (r() - 0.5) * 60, y = 128 + (r() - 0.5) * 60;
      let a = r() * Math.PI * 2;
      ctx.lineWidth = 5;
      for (let i = 0; i < 9; i++) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        a += (r() - 0.5) * 1.3;
        x += Math.cos(a) * (14 + r() * 18);
        y += Math.sin(a) * (14 + r() * 18);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.lineWidth = Math.max(1.2, ctx.lineWidth * 0.82);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // A safe ('safe') or the crown vault ('crown'). Returns the group and the
  // crack overlay material so damage can be shown.
  vault(tier, S) {
    const g = new THREE.Group();
    const crown = tier === 'crown';
    const body = this.mesh(this.box(S, S, S, 0.09), crown ? this.lib.get('gold', '#ffc933') : this.lib.get('steel', '#5f6b7c'));
    g.add(body);
    const trim = crown ? this.lib.get('gem', '#ff3355') : this.lib.get('gold', '#ffd24a');
    // Door plate and dial on the two faces players see most.
    for (const [z, ry] of [[S / 2, 0], [-S / 2, Math.PI]]) {
      const plate = this.mesh(this.box(S * 0.72, S * 0.72, 0.06, 0.02), crown ? this.lib.get('gold', '#ffe27a') : this.lib.get('steel', '#7c8899'), false);
      plate.position.z = z;
      const dial = this.mesh(this.geo(`dial|${S}`, () => new THREE.TorusGeometry(S * 0.17, S * 0.045, 8, 24)), trim, false);
      dial.position.z = z + (z > 0 ? 0.05 : -0.05);
      dial.rotation.y = ry;
      g.add(plate, dial);
    }
    if (crown) {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = this.mesh(this.geo(`spike|${S}`, () => new THREE.ConeGeometry(S * 0.11, S * 0.34, 4)), this.lib.get('gold', '#ffe27a'), false);
        spike.position.set(Math.cos(a) * S * 0.32, S / 2 + S * 0.15, Math.sin(a) * S * 0.32);
        const jewel = this.mesh(this.geo(`jewel|${S}`, () => new THREE.OctahedronGeometry(S * 0.07)), trim, false);
        jewel.position.set(Math.cos(a) * S * 0.32, S / 2 + S * 0.36, Math.sin(a) * S * 0.32);
        g.add(spike, jewel);
      }
    }
    const crackMat = new THREE.MeshBasicMaterial({ map: this.lib.custom('crackTex', () => this.crackTexture()), transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const crack = new THREE.Mesh(this.geo(`crack|${S}`, () => new THREE.BoxGeometry(S * 1.012, S * 1.012, S * 1.012)), crackMat);
    crack.userData.ownMaterial = true;
    crack.renderOrder = 2;
    g.add(crack);
    return { group: g, crackMat };
  }

  // Wooden crate with the item's pictogram on every face.
  pot(r, h, color = '#e0784a') {
    const g = this.geo(`pot|${r}|${h}`, () => {
      const hh = h / 2;
      const pts = [V2(0, -hh), V2(r * 0.55, -hh), V2(r, -hh * 0.2), V2(r * 0.9, hh * 0.45), V2(r * 0.5, hh * 0.75), V2(r * 0.62, hh), V2(r * 0.5, hh), V2(0, hh * 0.9)];
      return new THREE.LatheGeometry(pts, 18);
    });
    return this.mesh(g, this.lib.custom(`pot|${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.55 })));
  }
  // A faceted rock. It sits on one of its flat faces, so it stays put until
  // something really shoves it, and then tumbles.
  boulder(r) {
    const g = this.geo(`boulder|${r}`, () => {
      const geo = new THREE.DodecahedronGeometry(r, 0);
      geo.rotateX(Math.atan2((1 + Math.sqrt(5)) / 2, 1));
      geo.computeVertexNormals();
      return geo;
    });
    return this.mesh(g, this.lib.get('stone', '#9a958c'));
  }
  // An iron-bound treasure chest with a crack overlay that shows wear.
  bigChest() {
    const W = 1.2, H = 0.9, D = 0.84;
    const g = new THREE.Group();
    const wood = this.lib.get('wood', '#8a4f2a');
    const gold = this.lib.get('gold', '#ffcf40');
    const iron = this.lib.get('steel', '#4a4f5c');
    const body = this.mesh(this.box(W, H * 0.62, D, 0.05), wood);
    body.position.y = -H * 0.19;
    g.add(body);
    const lid = this.mesh(
      this.geo('bigChestLid', () => {
        const c = new THREE.CylinderGeometry(D / 2, D / 2, W, 20, 1, false, 0, Math.PI);
        c.rotateZ(Math.PI / 2);
        c.rotateX(-Math.PI / 2);
        return c;
      }), wood);
    lid.scale.y = 0.62;
    lid.position.y = H * 0.12;
    g.add(lid);
    for (const x of [-W * 0.34, W * 0.34]) {
      const band = this.mesh(this.box(0.12, H * 0.64, D + 0.04, 0.02), iron);
      band.position.set(x, -H * 0.19, 0);
      g.add(band);
      const top = this.mesh(
        this.geo('bigChestBand', () => {
          const c = new THREE.CylinderGeometry(D / 2 + 0.02, D / 2 + 0.02, 0.12, 20, 1, false, 0, Math.PI);
          c.rotateZ(Math.PI / 2);
          c.rotateX(-Math.PI / 2);
          return c;
        }), iron);
      top.scale.y = 0.62;
      top.position.set(x, H * 0.12, 0);
      g.add(top);
    }
    const trim = this.mesh(this.box(W + 0.04, 0.08, D + 0.04, 0.02), gold);
    trim.position.y = H * 0.12;
    g.add(trim);
    const lock = this.mesh(this.box(0.2, 0.26, 0.08, 0.03), gold);
    lock.position.set(0, H * 0.06, D / 2 + 0.03);
    g.add(lock);
    const crackMat = new THREE.MeshBasicMaterial({ map: this.crackTexture(), transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const cracks = new THREE.Mesh(this.box(W + 0.02, H * 0.64 + 0.02, D + 0.02, 0.05), crackMat);
    cracks.position.y = -H * 0.19;
    cracks.userData.ownMaterial = true;
    g.add(cracks);
    return { group: g, crackMat };
  }
  crate(texture, S = 0.8) {
    const mat = this.lib.custom(`crate|${texture.uuid}`, () => new THREE.MeshPhysicalMaterial({ map: texture, roughness: 0.55, clearcoat: 0.3 }));
    return this.mesh(this.box(S, S, S, 0.05), mat);
  }

  tnt(r = 0.4, h = 0.9) {
    const g = new THREE.Group();
    g.add(this.mesh(this.cyl(r, h, 20), this.lib.get('plastic', '#e23b3b')));
    for (const y of [-h * 0.3, h * 0.3]) {
      const band = this.mesh(this.geo(`tntband|${r}`, () => new THREE.TorusGeometry(r * 1.005, 0.035, 6, 24)), this.lib.get('plastic', '#ffd84a'), false);
      band.rotation.x = Math.PI / 2;
      band.position.y = y;
      g.add(band);
    }
    const cap = this.mesh(this.cyl(r * 0.25, 0.12, 12), this.lib.get('steel', '#3b3f4a'), false);
    cap.position.y = h / 2 + 0.04;
    g.add(cap);
    return g;
  }

  dispose() {
    for (const g of this.geos.values()) g.dispose();
    this.geos.clear();
  }
}
