// The launch platform: a stone-and-timber dais carrying a big carved
// slingshot, dressed in the colour of whoever's turn it is. Also the ball
// waiting in the pouch, the dotted flight preview and its impact marker.
import * as THREE from 'three';
import { GRAVITY } from '../core/physics.js';
import { FIELD } from '../game/world.js';
import { BALLS, ballMesh } from '../game/balls.js';

const DOTS = 30;
const _m = new THREE.Matrix4();
const _n = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const DECK = 0.4; // height of the platform's top surface

export class AimGuide {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const Y = FIELD.launchY, Z = FIELD.launchZ;
    const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
    const stone = std('#b9b4aa', { roughness: 0.9 });
    const stoneDark = std('#8f8a82', { roughness: 0.95 });
    const deck = std('#b9793f', { roughness: 0.55 });
    const wood = std('#7a4a25', { roughness: 0.5 });
    const woodLight = std('#a8693a', { roughness: 0.5 });
    const brass = std('#f2c14e', { roughness: 0.3, metalness: 0.85 });
    const leather = std('#4a2f22', { roughness: 0.85 });
    // Everything that wears the player's colour shares this material.
    this.teamMat = std('#ffffff', { roughness: 0.45, emissive: '#000000', emissiveIntensity: 0.35 });

    // --- the dais -----------------------------------------------------------
    const plat = new THREE.Group();
    plat.position.set(0, 0, Z);
    const add = (geo, mat, x, y, z, parent = plat) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    add(new THREE.CylinderGeometry(1.62, 1.78, 0.2, 8), stoneDark, 0, 0.1, 0).rotation.y = Math.PI / 8;
    add(new THREE.CylinderGeometry(1.36, 1.5, 0.14, 32), stone, 0, 0.27, 0);
    add(new THREE.CylinderGeometry(1.18, 1.18, 0.07, 32), deck, 0, DECK - 0.035, 0);
    // Plank lines on the deck.
    for (let i = -3; i <= 3; i++) {
      const len = 2 * Math.sqrt(1.16 * 1.16 - (i * 0.32) ** 2);
      add(new THREE.BoxGeometry(0.03, 0.012, len), wood, i * 0.32 + 0.16, DECK + 0.002, 0);
    }
    // A band in the player's colour with brass studs.
    const band = add(new THREE.TorusGeometry(1.4, 0.07, 10, 48), this.teamMat, 0, 0.3, 0);
    band.rotation.x = Math.PI / 2;
    const studGeo = new THREE.SphereGeometry(0.075, 10, 8);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      add(studGeo, brass, Math.cos(a) * 1.52, 0.22, Math.sin(a) * 1.52);
    }
    // Two pennants behind the sling.
    this.flags = [];
    for (const k of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.035, 0.045, 1.9, 8), wood, k * 1.12, DECK + 0.95, 0.62);
      add(new THREE.SphereGeometry(0.075, 10, 8), brass, k * 1.12, DECK + 1.93, 0.62);
      const shape = new THREE.Shape();
      shape.moveTo(0, 0); shape.lineTo(0.62, -0.2); shape.lineTo(0, -0.42); shape.closePath();
      const flag = new THREE.Mesh(new THREE.ShapeGeometry(shape), this.teamMat);
      flag.material.side = THREE.DoubleSide;
      flag.position.set(k * 1.12, DECK + 1.84, 0.62);
      flag.userData.k = k;
      plat.add(flag);
      this.flags.push(flag);
    }
    // A little pile of spare shot.
    for (const [x, y, z] of [[-0.86, 0.19, -0.42], [-0.62, 0.19, -0.62], [-0.9, 0.19, -0.7], [-0.8, 0.5, -0.58]]) {
      const b = ballMesh('classic', 0.19);
      b.position.set(x, DECK + y, z);
      b.rotation.set(x * 3, y * 5, z * 4);
      plat.add(b);
    }
    this.group.add(plat);

    // --- the slingshot ------------------------------------------------------
    // It turns to face wherever the shot is going.
    this.sling = new THREE.Group();
    this.sling.position.set(0, 0, Z);
    const S = this.sling;
    add(new THREE.CylinderGeometry(0.36, 0.44, 0.16, 20), wood, 0, DECK + 0.08, 0, S);
    add(new THREE.TorusGeometry(0.37, 0.04, 8, 24), brass, 0, DECK + 0.16, 0, S).rotation.x = Math.PI / 2;
    const stemTop = Y - 0.2;
    add(new THREE.CylinderGeometry(0.15, 0.21, stemTop - DECK, 14), woodLight, 0, (stemTop + DECK) / 2, 0, S);
    for (const y of [DECK + 0.3, stemTop - 0.08]) add(new THREE.TorusGeometry(0.19, 0.035, 8, 20), brass, 0, y, 0, S).rotation.x = Math.PI / 2;
    this.localTips = [];
    for (const k of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, stemTop - 0.1, 0), new THREE.Vector3(k * 0.3, stemTop + 0.12, 0),
        new THREE.Vector3(k * 0.6, stemTop + 0.5, 0), new THREE.Vector3(k * 0.72, Y + 0.45, 0),
      ]);
      S.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.105, 10), woodLight));
      add(new THREE.SphereGeometry(0.14, 12, 10), brass, k * 0.72, Y + 0.5, 0, S);
      add(new THREE.TorusGeometry(0.115, 0.03, 8, 16), this.teamMat, k * 0.68, Y + 0.3, 0, S).rotation.x = Math.PI / 2;
      this.localTips.push(new THREE.Vector3(k * 0.72, Y + 0.42, 0));
    }
    add(new THREE.SphereGeometry(0.2, 14, 10), wood, 0, stemTop - 0.08, 0, S);
    this.group.add(S);
    this.tips = [new THREE.Vector3(), new THREE.Vector3()];
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    // Elastic bands and the leather pouch.
    const bandMat = std('#8c2f1f', { roughness: 0.7 });
    this.bands = [0, 1].map(() => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 8), bandMat);
      b.castShadow = true;
      this.group.add(b);
      return b;
    });
    this.pouch = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, Math.PI * 0.8, Math.PI * 0.2), leather);
    this.pouch.material.side = THREE.DoubleSide;
    this.group.add(this.pouch);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(1.86, 2.04, 64),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(0, 0.03, Z);
    this.group.add(this.ring);

    this.dotMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false });
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 10, 8), this.dotMat, DOTS);
    this.dots.frustumCulled = false;
    this.dots.renderOrder = 4;
    this.group.add(this.dots);

    // Impact marker: a ring with a dot, always facing the camera.
    this.hit = new THREE.Group();
    const hm = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    const dark = new THREE.MeshBasicMaterial({ color: '#232744', transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.96, 40), dark);
    const outer = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.86, 40), hm);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), dark);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), hm);
    rim.renderOrder = core.renderOrder = 6;
    outer.renderOrder = inner.renderOrder = 7;
    this.hit.add(rim, outer, core, inner);
    this.hitMat = hm;
    this.group.add(this.hit);

    this.ball = null;
    this.ballType = null;
    this.time = 0;
    this.yaw = 0;
    this.restPos = new THREE.Vector3(0, Y + 0.45, Z);
    this.setColor('#ff7a59');
    this.dress(0, this.restPos, 0.3);
  }

  setColor(color) {
    if (this.color === color || !color) return;
    this.color = color;
    this.teamMat.color.set(color);
    this.teamMat.emissive.set(color);
    this.ring.material.color.set(color);
  }

  setBall(type) {
    if (this.ballType === type) return;
    if (this.ball) this.group.remove(this.ball);
    this.ballType = type;
    this.ball = ballMesh(type);
    this.ball.visible = !!this.aiming;
    this.group.add(this.ball);
  }

  // Turns the fork, waves the flags, and strings the bands to the pouch.
  dress(dt, pouchPos, r) {
    this.time += dt;
    this.sling.rotation.y = this.yaw;
    this.sling.updateMatrixWorld();
    for (let i = 0; i < 2; i++) this.tips[i].copy(this.localTips[i]).applyMatrix4(this.sling.matrixWorld);
    for (const f of this.flags) f.rotation.y = Math.sin(this.time * 2.4 + f.userData.k) * 0.35 - 0.2;
    for (let i = 0; i < 2; i++) {
      const b = this.bands[i];
      _a.copy(this.tips[i]);
      _b.copy(pouchPos);
      const len = _a.distanceTo(_b);
      b.position.copy(_a).add(_b).multiplyScalar(0.5);
      b.scale.set(1, len, 1);
      b.quaternion.setFromUnitVectors(UP, _b.sub(_a).normalize());
    }
    this.pouch.position.copy(pouchPos);
    this.pouch.scale.setScalar(r * 1.04);
  }

  // Between shots: the sling rests and swings back to face the level.
  idle(dt, color) {
    this.setColor(color);
    this.yaw *= Math.exp(-dt * 4);
    this.ring.material.opacity = 0.35;
    this.pouch.quaternion.setFromUnitVectors(UP, _n.set(0, 0, -1));
    this.dress(dt, this.restPos, 0.3);
  }

  // origin: where the ball leaves the sling; vel: launch velocity.
  update(dt, { origin, vel, type, color, active, pull, physics, camera }) {
    this.setColor(color);
    this.setBall(type);
    const def = BALLS[type];
    const r = def.r;
    const speed = vel.length();
    _n.copy(vel).multiplyScalar(1 / speed);
    this.yaw = Math.atan2(-_n.x, -_n.z);
    // The ball sits in the pouch, pulled back along the launch line.
    const back = active ? 0.25 + pull * 1.25 : 0.1 + Math.sin(this.time * 2.2) * 0.03;
    this.ball.position.copy(origin).addScaledVector(_n, -back);
    this.ball.rotation.y += dt * 0.8;
    this.pouch.quaternion.setFromUnitVectors(UP, _n);
    this.dress(dt, this.ball.position, r);
    this.ring.scale.setScalar((1 + Math.sin(this.time * 4) * 0.03) * (active ? 1.08 : 1));
    this.ring.material.opacity = active ? 0.95 : 0.6;

    // Flight preview, stopped at the first thing in the way.
    const g = def.straight ? 0 : GRAVITY;
    let px = origin.x, py = origin.y, pz = origin.z;
    let shown = 0, hitPoint = null;
    const step = 0.03;
    this.dotMat.opacity = active ? 0.95 : 0.55;
    this.dotMat.color.set(active ? '#ffffff' : color);
    for (let i = 1; i <= 70 && shown < DOTS; i++) {
      const t = i * step;
      const nx = origin.x + vel.x * t, ny = origin.y + vel.y * t - 0.5 * g * t * t, nz = origin.z + vel.z * t;
      _s.set(nx - px, ny - py, nz - pz);
      const len = _s.length();
      _s.multiplyScalar(1 / len);
      const hit = physics?.castRay({ x: px, y: py, z: pz }, { x: _s.x, y: _s.y, z: _s.z }, len + r * 0.5);
      if (hit && hit.entity) {
        hitPoint = _a.set(px + _s.x * hit.toi, py + _s.y * hit.toi, pz + _s.z * hit.toi);
        break;
      }
      if (ny < 0.05 || nz < FIELD.zBack - 2) { hitPoint = _a.set(nx, Math.max(0.05, ny), nz); break; }
      px = nx; py = ny; pz = nz;
      if (i % 2 === 0) {
        _s.setScalar((active ? 1.5 : 1.1) + 0.35 * Math.sin(this.time * 7 - shown * 0.6));
        _m.compose(_b.set(nx, ny, nz), _q, _s);
        this.dots.setMatrixAt(shown++, _m);
      }
    }
    this.dots.count = shown;
    this.dots.instanceMatrix.needsUpdate = true;
    if (hitPoint) {
      this.hit.visible = true;
      this.hit.position.copy(hitPoint);
      this.hit.quaternion.copy(camera.quaternion);
      this.hit.scale.setScalar((1 + Math.sin(this.time * 8) * 0.1) * (active ? 1 : 0.8));
      this.hitMat.color.set(active ? '#ffffff' : color);
      this.hitMat.opacity = active ? 0.95 : 0.7;
    } else this.hit.visible = false;
  }

  setVisible(v) {
    this.group.visible = v;
  }

  // The platform stays on screen during a flight; only the aids hide.
  setAiming(v) {
    this.dots.visible = v;
    this.hit.visible = v && this.hit.visible;
    if (this.ball) this.ball.visible = v;
    this.aiming = v;
  }
}
