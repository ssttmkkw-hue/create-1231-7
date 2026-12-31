// The destructible world. A World owns one Rapier simulation plus the Three.js
// objects that mirror it. Levels are built from bricks (drawn in instanced
// batches), loose props (barrels, pots, boulders), item chests, powder kegs,
// ropes, and a register of storeys for the collapse bonus.
import * as THREE from 'three';
import { Physics, RAPIER, GROUP, groups, FIXED_DT } from '../core/physics.js';
import { PHYS, WOOD_TINTS } from '../core/materials.js';
import { BrickBatch } from '../render/brickBatch.js';
import { crateTexture } from './balls.js';

// Playing field. The launcher stands at +Z and fires towards -Z.
export const FIELD = { halfX: 16, zBack: -13, zFront: 22, launchZ: 13, launchY: 1.15 };

// Brick materials. `tough` is the sudden change of speed (m/s) a brick can
// take before it loses a point of health; this is independent of its size.
export const BRICK = {
  glass: { phys: 'glass', look: 'pane', tough: 3, hp: 1, score: 5, colors: ['#9fe3ff', '#b6ecff', '#8fd8f7'], dust: '#e8fbff' },
  wood: { phys: 'wood', look: 'wood', tough: 6, hp: 1, score: 5, colors: WOOD_TINTS, dust: '#ecd9b6' },
  clay: { phys: 'clay', look: 'clay', tough: 6, hp: 1, score: 5, colors: ['#d9694a', '#cf5f43', '#e07a55', '#c85a40', '#dd7050'], dust: '#f0b9a4' },
  sand: { phys: 'sand', look: 'sand', tough: 6, hp: 1, score: 5, colors: ['#e9c87a', '#e2bd6c', '#efd28a', '#dcb663'], dust: '#f5e3b3' },
  stone: { phys: 'stone', look: 'stone', tough: 14, hp: 2, score: 8, colors: ['#cfc8ba', '#c4bcad', '#d8d2c6'], dust: '#d5cfc3' },
  concrete: { phys: 'concrete', look: 'concrete', tough: 13, hp: 2, score: 8, colors: ['#b9bec6', '#aeb4bd', '#c4c9d0'], dust: '#d8dbe0' },
  gold: { phys: 'gold', look: 'gold', tough: Infinity, hp: Infinity, score: 30, special: true, colors: ['#ffcf40', '#ffd95e'], dust: '#fff3b0' },
  // Props: built like bricks, but with their own shape and model.
  barrel: { phys: 'wood', tough: 7, hp: 1, score: 5, colors: ['#a9682f'], dust: '#ecd9b6' },
  pot: { phys: 'glass', tough: 2.5, hp: 1, score: 15, special: true, colors: ['#e0784a'], dust: '#f6c9a8' },
  boulder: { phys: 'stone', tough: Infinity, hp: Infinity, score: 8, colors: ['#9a958c'], dust: '#d5cfc3' },
  steel: { phys: 'steel', look: 'steel', tough: Infinity, hp: Infinity, score: 0, colors: ['#7d8794', '#727c89'], dust: '#f4f4f4' },
};

const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

const quatOf = (o) => {
  if (o.q) return o.q;
  _e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ');
  return new THREE.Quaternion().setFromEuler(_e);
};

let nextId = 1;

export class World {
  constructor(scene, lib, models) {
    this.scene = scene;
    this.lib = lib;
    this.models = models;
    this.physics = new Physics();
    this.root = new THREE.Group();
    scene.add(this.root);
    this.entities = new Set();
    this.dynamic = [];
    this.batches = new Map();
    this.pending = [];
    this.floors = []; // groups of pieces that count as one storey
    this.ropes = [];
    this.time = 0;
    this.settling = false;
    this.seed = 12345;
    this.onImpact = null; // (a, b, relSpeed)
    this.brickCount = 0;

    this.add({
      kind: 'ground', type: 'fixed', mat: 'felt',
      p: [0, -1, (FIELD.zBack + FIELD.zFront) / 2], shapes: [{ t: 'box', h: [FIELD.halfX + 6, 1, (FIELD.zFront - FIELD.zBack) / 2 + 6] }],
    });
  }

  rand() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  // --- core entity plumbing -----------------------------------------------

  add(o) {
    const phys = PHYS[o.mat ?? 'wood'];
    const type = o.type ?? 'dynamic';
    const q = quatOf(o);
    let desc = type === 'fixed' ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic();
    desc = desc.setTranslation(o.p[0], o.p[1], o.p[2]).setRotation(q);
    if (type === 'dynamic') {
      desc = desc.setLinearDamping(o.linDamp ?? 0.03).setAngularDamping(o.angDamp ?? 0.1);
      if (o.ccd) desc = desc.setCcdEnabled(true);
      if (o.gravityScale !== undefined) desc = desc.setGravityScale(o.gravityScale);
    }
    const body = this.physics.world.createRigidBody(desc);
    const member = o.group ?? (type === 'dynamic' ? GROUP.BLOCK : GROUP.STATIC);
    const ent = {
      id: nextId++, kind: o.kind ?? 'block', mat: o.mat ?? 'wood', phys, body, mesh: o.mesh ?? null,
      type, dynamic: type !== 'fixed', alive: true, awake: true, dirty: true,
      p0: new THREE.Vector3(...o.p), p1: new THREE.Vector3(...o.p),
      q0: q.clone(), q1: q.clone(),
      vel: new THREE.Vector3(), velPrev: new THREE.Vector3(),
      rest: null, moved: false, size: o.size ?? 0.4, member,
    };
    for (const s of o.shapes) {
      let cd;
      if (s.t === 'box') cd = RAPIER.ColliderDesc.cuboid(s.h[0], s.h[1], s.h[2]);
      else if (s.t === 'cyl') cd = RAPIER.ColliderDesc.cylinder(s.hh, s.r);
      else if (s.t === 'rcyl') cd = RAPIER.ColliderDesc.roundCylinder(s.hh, s.r, s.round);
      else if (s.t === 'ball') cd = RAPIER.ColliderDesc.ball(s.r);
      else if (s.t === 'hull') cd = RAPIER.ColliderDesc.convexHull(s.pts) ?? RAPIER.ColliderDesc.ball(0.18);
      if (s.p) cd = cd.setTranslation(s.p[0], s.p[1], s.p[2]);
      cd = cd
        .setDensity(o.density ?? phys.density)
        .setFriction(o.friction ?? phys.friction)
        .setRestitution(o.restitution ?? phys.restitution)
        .setCollisionGroups(groups(member, o.filter ?? 0xffff));
      if (type === 'dynamic') cd = cd.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      const col = this.physics.world.createCollider(cd, body);
      this.physics.owners.set(col.handle, ent);
    }
    ent.mass = type === 'dynamic' ? body.mass() : Infinity;
    if (o.mesh) {
      o.mesh.position.copy(ent.p1);
      o.mesh.quaternion.copy(q);
      this.root.add(o.mesh);
    }
    if (o.data) Object.assign(ent, o.data);
    this.entities.add(ent);
    if (ent.dynamic) this.dynamic.push(ent);
    return ent;
  }

  remove(ent) {
    if (!ent.alive) return;
    ent.alive = false;
    const b = ent.body;
    for (let i = 0; i < b.numColliders(); i++) this.physics.owners.delete(b.collider(i).handle);
    this.physics.world.removeRigidBody(b);
    if (ent.batch) ent.batch.hide(ent.bi);
    if (ent.mesh && !ent.keepMesh) this.root.remove(ent.mesh);
    this.entities.delete(ent);
    if (ent.kind === 'brick') this.brickCount--;
  }

  // Detach the physics body but keep the mesh (used by collect animations).
  detach(ent) {
    ent.keepMesh = true;
    this.remove(ent);
  }

  step() {
    this.time += FIXED_DT;
    const dyn = this.dynamic;
    let dead = 0;
    for (let i = 0; i < dyn.length; i++) {
      const e = dyn[i];
      if (!e.alive) { dead++; continue; }
      if (e.body.isSleeping()) {
        if (e.awake) {
          e.awake = false;
          e.dirty = true;
          e.p0.copy(e.p1);
          e.q0.copy(e.q1);
          e.vel.set(0, 0, 0);
          e.velPrev.set(0, 0, 0);
        }
        continue;
      }
      e.awake = true;
      e.p0.copy(e.p1);
      e.q0.copy(e.q1);
      e.velPrev.copy(e.vel);
    }
    if (dead > 60) this.dynamic = dyn.filter((e) => e.alive);
    this.physics.step((a, b) => this._contact(a, b));
    for (const e of this.dynamic) {
      if (!e.alive || !e.awake) continue;
      const t = e.body.translation();
      const r = e.body.rotation();
      const v = e.body.linvel();
      e.p1.set(t.x, t.y, t.z);
      e.q1.set(r.x, r.y, r.z, r.w);
      e.vel.set(v.x, v.y, v.z);
    }
  }

  _contact(a, b) {
    if (this.settling) return;
    const rel = _v.subVectors(a.velPrev, b.velPrev).length();
    if (rel < 0.8) return;
    this.onImpact?.(a, b, rel);
  }

  // Draws every moving object between its last two physics states.
  render(alpha) {
    for (const e of this.dynamic) {
      if (!e.alive) continue;
      if (e.batch) {
        if (e.awake) {
          e.batch.set(e.bi, _p.lerpVectors(e.p0, e.p1, alpha), _q.slerpQuaternions(e.q0, e.q1, alpha));
        } else if (e.dirty) {
          e.batch.set(e.bi, e.p1, e.q1);
          e.dirty = false;
        }
      } else if (e.mesh) {
        if (e.awake) {
          e.mesh.position.lerpVectors(e.p0, e.p1, alpha);
          e.mesh.quaternion.slerpQuaternions(e.q0, e.q1, alpha);
        } else if (e.dirty) {
          e.mesh.position.copy(e.p1);
          e.mesh.quaternion.copy(e.q1);
          e.dirty = false;
        }
      }
    }
    for (const b of this.batches.values()) b.flush();
    for (const r of this.ropes) {
      if (!r.mesh.visible) continue;
      if (!r.a.alive || !r.b.alive) { r.mesh.visible = false; continue; }
      const pa = r.a.batch || !r.a.mesh ? _p.copy(r.la).applyQuaternion(r.a.q1).add(r.a.p1) : _p.copy(r.la).applyQuaternion(r.a.mesh.quaternion).add(r.a.mesh.position);
      const pb = _v.copy(r.lb).applyQuaternion(r.b.mesh.quaternion).add(r.b.mesh.position);
      const len = pa.distanceTo(pb);
      r.mesh.position.copy(pa).add(pb).multiplyScalar(0.5);
      r.mesh.scale.set(1, Math.max(0.01, len), 1);
      r.mesh.quaternion.setFromUnitVectors(UP, pb.sub(pa).normalize());
    }
  }

  // Creates the instanced meshes once every brick of the level is known.
  finishBuild() {
    const groupsByKey = new Map();
    for (const e of this.pending) {
      const key = `${e.brick.type}|${e.dims.join('x')}`;
      if (!groupsByKey.has(key)) groupsByKey.set(key, []);
      groupsByKey.get(key).push(e);
    }
    for (const [key, list] of groupsByKey) {
      const first = list[0];
      const def = BRICK[first.brick.type];
      const [sx, sy, sz] = first.dims;
      const geo = this.models.box(sx, sy, sz, Math.min(0.05, Math.min(sx, sy, sz) * 0.16), 1);
      const batch = new BrickBatch(geo, this.lib.get(def.look, '#ffffff'), list.length);
      if (def.look === 'pane') batch.mesh.renderOrder = 1;
      for (const e of list) {
        e.batch = batch;
        e.bi = batch.add(e.color);
        batch.set(e.bi, e.p1, e.q1);
      }
      this.batches.set(key, batch);
      this.root.add(batch.mesh);
    }
    this.pending = [];
  }

  // Lets a freshly built level come to rest, then records where everything sits.
  settle(steps = 120) {
    this.settling = true;
    for (let i = 0; i < steps; i++) this.step();
    this.settling = false;
    for (const e of this.dynamic) {
      if (!e.alive) continue;
      e.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      e.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      e.body.sleep();
      e.rest = e.p1.clone();
      e.dirty = true;
    }
    this.time = 0;
  }

  dispose() {
    this.scene.remove(this.root);
    for (const b of this.batches.values()) b.dispose();
    this.batches.clear();
    this.root.traverse((o) => {
      if (o.userData.ownGeometry) o.geometry.dispose();
      if (o.userData.ownMaterial) o.material.dispose();
    });
    this.physics.dispose();
    this.entities.clear();
    this.dynamic = [];
    this.floors = [];
    this.ropes = [];
  }

  // --- building blocks ----------------------------------------------------

  // A breakable brick. p is the centre, s the full size.
  brick(type, p, s, o = {}) {
    const def = BRICK[type];
    const color = o.c ?? def.colors[Math.floor(this.rand() * def.colors.length)];
    const ent = this.add({
      ...o, kind: 'brick', mat: def.phys, p, size: Math.max(s[0], s[1], s[2]) * 0.5,
      shapes: [{ t: 'box', h: [s[0] / 2, s[1] / 2, s[2] / 2] }],
      data: { brick: { type, hp: o.hp ?? def.hp, def }, dims: s, color, ...(o.data ?? {}) },
    });
    this.pending.push(ent);
    this.brickCount++;
    return ent;
  }

  fixedBox(p, s, o = {}) {
    const mesh = this.models.mesh(this.models.box(s[0], s[1], s[2], o.bevel), this.lib.get(o.look ?? o.mat ?? 'stone', o.c ?? '#b9b2a4'));
    return this.add({ ...o, kind: 'static', type: 'fixed', mat: o.mat ?? 'stone', mesh, p, size: Math.max(...s) / 2, shapes: [{ t: 'box', h: [s[0] / 2, s[1] / 2, s[2] / 2] }] });
  }

  // Purely decorative mesh (no physics).
  decor(mesh, p, o = {}) {
    mesh.position.set(...p);
    if (o.ry) mesh.rotation.y = o.ry;
    if (o.rx) mesh.rotation.x = o.rx;
    if (o.rz) mesh.rotation.z = o.rz;
    if (o.scale) mesh.scale.setScalar(o.scale);
    if (o.shadow === false) mesh.castShadow = false;
    this.root.add(mesh);
    return mesh;
  }

  // A prop that behaves like a brick (it can be knocked over, smashed and
  // counted) but has its own shape: 'barrel', 'pot' or 'boulder'.
  // p is the centre of its base.
  prop(type, p, o = {}) {
    const def = BRICK[type];
    let mesh, shapes, h, size, extra = {};
    if (type === 'barrel') {
      const r = o.r ?? 0.34; h = o.h ?? 0.8;
      mesh = this.models.barrel(r, h);
      shapes = [{ t: 'cyl', hh: h / 2, r }];
      size = Math.max(r, h / 2);
      extra = { angDamp: 0.5, density: 0.45 };
    } else if (type === 'pot') {
      const r = o.r ?? 0.24; h = o.h ?? 0.5;
      mesh = this.models.pot(r, h, o.c);
      shapes = [{ t: 'cyl', hh: h / 2, r }];
      size = Math.max(r, h / 2);
      extra = { angDamp: 0.6, density: 0.5 };
    } else {
      const r = o.r ?? 0.5; h = r * 1.589; // a dodecahedron resting on a face
      mesh = this.models.boulder(r);
      shapes = [{ t: 'hull', pts: new Float32Array(mesh.geometry.attributes.position.array) }];
      size = r * 0.9;
      extra = { angDamp: 0.15, density: 1.5, friction: 0.8 };
    }
    const ent = this.add({
      ...extra, ...o, kind: 'brick', mat: def.phys, mesh, p: [p[0], p[1] + h / 2, p[2]], size, shapes, group: GROUP.SOLID,
      data: { brick: { type, hp: def.hp, def }, dims: [size, size, size], color: def.colors[0], prop: type },
    });
    this.brickCount++;
    return ent;
  }

  // A container that gives its items to whoever breaks it open. It has no
  // visible health: it gives way when it has taken enough of a beating,
  // whether from balls, blasts, or a long fall with the floor it stood on.
  // tier: 'crate' (one item, flimsy) | 'chest' (iron-bound, holds more)
  chest(p, items, o = {}) {
    const tier = o.tier ?? 'crate';
    items = Array.isArray(items) ? items : [items];
    let mesh, half, crackMat = null;
    if (tier === 'crate') {
      const S = 0.7;
      const tex = this.lib.custom(`crateTex|${items[0]}`, () => crateTexture(items[0]));
      mesh = this.models.crate(tex, S);
      half = [S / 2, S / 2, S / 2];
    } else {
      const m = this.models.bigChest();
      mesh = m.group;
      crackMat = m.crackMat;
      half = [0.6, 0.45, 0.42];
    }
    const hp = o.hp ?? (tier === 'crate' ? 8 : 48);
    return this.add({
      kind: 'chest', mat: tier === 'crate' ? 'wood' : 'metal', mesh, p: [p[0], p[1] + half[1], p[2]], size: half[0], group: GROUP.SOLID,
      shapes: [{ t: 'box', h: half }], density: tier === 'crate' ? 0.5 : 0.8, angDamp: 0.4, linDamp: o.linDamp ?? 0.05,
      data: { chest: { tier, items, hp, max: hp, crackMat } },
    });
  }

  tnt(p, o = {}) {
    const r = 0.32, h = 0.72;
    return this.add({
      kind: 'tnt', mat: 'plastic', mesh: this.models.tnt(r, h), p: [p[0], p[1] + h / 2, p[2]], size: 0.4, group: GROUP.SOLID,
      shapes: [{ t: 'cyl', hh: h / 2, r }], density: 0.6, angDamp: 0.6, restitution: 0.05, ...o,
      data: { fuse: 0 },
    });
  }

  // Hangs entity b from entity a on a rope. la / lb are the attachment points
  // in each body's own frame. If either end is destroyed the rope goes too.
  hang(a, la, b, lb, length) {
    const jd = RAPIER.JointData.rope(length, { x: la[0], y: la[1], z: la[2] }, { x: lb[0], y: lb[1], z: lb[2] });
    this.physics.world.createImpulseJoint(jd, a.body, b.body, true);
    const mesh = new THREE.Mesh(this.models.geo('rope', () => new THREE.CylinderGeometry(0.035, 0.035, 1, 6)), this.lib.get('wood', '#5a4636'));
    mesh.castShadow = true;
    this.root.add(mesh);
    this.ropes.push({ a, b, la: new THREE.Vector3(...la), lb: new THREE.Vector3(...lb), mesh });
  }

  // Registers a storey: when most of these pieces come down in one shot the
  // shooter earns a collapse bonus.
  floor(pieces) {
    this.floors.push({ pieces, done: false });
  }
}
