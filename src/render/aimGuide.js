// The slingshot, the ball waiting in it, and the dotted flight preview with
// its impact marker.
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

export class AimGuide {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const wood = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.6 });
    const band = new THREE.MeshStandardMaterial({ color: '#3b2a22', roughness: 0.8 });

    // A chunky Y-shaped slingshot.
    const Y = FIELD.launchY, Z = FIELD.launchZ;
    this.sling = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, Y - 0.25, 12), wood);
    stem.position.set(0, (Y - 0.25) / 2, Z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.14, 20), wood);
    base.position.set(0, 0.07, Z);
    this.sling.add(stem, base);
    this.tips = [];
    for (const k of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 1.0, 10), wood);
      arm.position.set(k * 0.38, Y - 0.25 + 0.38, Z);
      arm.rotation.z = -k * 0.75;
      this.sling.add(arm);
      this.tips.push(new THREE.Vector3(k * 0.7, Y + 0.45, Z));
    }
    this.sling.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(this.sling);

    // Elastic bands: unit cylinders stretched between the tips and the ball.
    this.bands = [0, 1].map(() => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6), band);
      this.group.add(b);
      return b;
    });

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.0, 48),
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
  }

  setBall(type) {
    if (this.ballType === type) return;
    if (this.ball) this.group.remove(this.ball);
    this.ballType = type;
    this.ball = ballMesh(type);
    this.group.add(this.ball);
  }

  // origin: where the ball leaves the sling; vel: launch velocity.
  update(dt, { origin, vel, type, color, active, pull, physics, camera }) {
    this.time += dt;
    this.setBall(type);
    const def = BALLS[type];
    const r = def.r;
    const speed = vel.length();
    _n.copy(vel).multiplyScalar(1 / speed);
    // The ball is drawn pulled back along the launch line.
    const back = active ? 0.25 + pull * 1.15 : 0.1 + Math.sin(this.time * 2.2) * 0.03;
    this.ball.position.copy(origin).addScaledVector(_n, -back);
    this.ball.rotation.y += dt * 0.8;
    for (let i = 0; i < 2; i++) {
      const b = this.bands[i];
      _a.copy(this.tips[i]);
      _b.copy(this.ball.position);
      const len = _a.distanceTo(_b);
      b.position.copy(_a).add(_b).multiplyScalar(0.5);
      b.scale.set(1, len, 1);
      b.quaternion.setFromUnitVectors(UP, _b.sub(_a).normalize());
    }
    this.ring.material.color.set(color);
    this.ring.scale.setScalar((1 + Math.sin(this.time * 4) * 0.04) * (active ? 1.15 : 1));
    this.ring.material.opacity = active ? 0.95 : 0.5;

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

  // The slingshot stays on screen during a flight; only the aids hide.
  setAiming(v) {
    this.dots.visible = v;
    this.hit.visible = v && this.hit.visible;
    if (this.ball) this.ball.visible = v;
    for (const b of this.bands) b.visible = v;
    this.ring.visible = v;
    this.aiming = v;
  }
}
