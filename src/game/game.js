// The conductor: runs the fixed-step loop, turns a ShotCommand into a physical
// ball, decides what breaks, and hands out points, items and vault prizes.
import * as THREE from 'three';
import { RAPIER, FIXED_DT, GRAVITY, GROUP } from '../core/physics.js';
import { MaterialLib } from '../core/materials.js';
import { Models } from '../render/models.js';
import { CameraRig } from '../render/cameraRig.js';
import { AimGuide } from '../render/aimGuide.js';
import { Effects } from '../fx/effects.js';
import { World, FIELD, RARITY } from './world.js';
import { BALLS, ballMesh } from './balls.js';
import { Match, MODES, awardTitles } from './match.js';
import { LEVELS } from './levels/index.js';
import { t } from '../i18n.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _v = new THREE.Vector3();
const _u = new THREE.Vector3();

const CHIP_POINTS = 30; // per point of vault health
const TOPPLE_POINTS = 3; // per brick knocked out of place
const SUPPLY = ['bomb', 'cluster', 'rocket', 'quake', 'drill', 'golden'];

export class Game {
  constructor(stage, audio, ui) {
    this.stage = stage;
    this.audio = audio;
    this.ui = ui;
    this.rig = new CameraRig(stage.camera);
    this.fx = new Effects(stage);
    this.guide = new AimGuide(stage.scene);
    this.world = null;
    this.match = null;
    this.level = null;
    this.phase = 'menu';
    this.aim = { x: 0, y: 3, pull: 0, active: false, armed: false };
    this.ballType = 'classic';
    this.settings = { slowmo: true, shake: true };
    this.timeScale = 1;
    this.slowUntil = 0;
    this.clock = 0;
    this.acc = 0;
    this.last = performance.now();
    this.shot = null;
    this.sounds = [];
    this.lastCollectSound = 0;
    this.twinkleT = 0;
    this.pendingBlasts = [];
    this.frame = this.frame.bind(this);
    requestAnimationFrame(this.frame);
  }

  // --- level lifecycle ----------------------------------------------------

  unloadLevel() {
    this.fx.clear();
    this.shot = null;
    this.pendingBlasts = [];
    if (this.world) {
      this.world.dispose();
      this.models.dispose();
      this.lib.dispose();
      this.world = null;
    }
  }

  loadLevel(id) {
    this.unloadLevel();
    const def = LEVELS.find((a) => a.id === id) ?? LEVELS[0];
    this.level = def;
    this.lib = new MaterialLib();
    this.models = new Models(this.lib);
    const w = new World(this.stage.scene, this.lib, this.models);
    def.build(w);
    w.finishBuild();
    this.stage.applyTheme(def.theme, this.lib);
    w.settle(def.settle ?? 120);
    w.onImpact = (a, b, rel) => this.onImpact(a, b, rel);
    this.world = w;
    this.frameCamera();
    this.audio.setTheme(def.theme.music ?? 'menu');
    this.aim.x = 0;
    this.aim.y = def.bounds.h * 0.4;
    return w;
  }

  frameCamera(snap = true) {
    if (!this.level) return;
    const m = this.ui.margins();
    this.rig.setMargins(m.top, m.bottom);
    this.rig.frame(this.level.bounds, snap);
  }

  showMenuBackdrop() {
    this.phase = 'menu';
    this.match = null;
    if (!this.world) this.loadLevel(LEVELS[0].id);
    this.guide.setAiming(false);
    this.audio.setTheme('menu');
  }

  startMatch({ mode, levelId, names }) {
    this.loadLevel(levelId);
    this.match = new Match({ mode, levelId, names });
    for (const p of this.match.players) if (!p.name) p.name = t('playerN', { n: p.index + 1 });
    this.ballType = 'classic';
    this.phase = 'aim';
    this.guide.setAiming(true);
    this.ui.startMatch(this.match, this.level);
    this.frameCamera();
    this.ui.turn(this.match, true);
    this.audio.turn();
  }

  // Practice: rebuild the current level without touching scores.
  resetLevel() {
    if (!this.match) return;
    this.loadLevel(this.level.id);
    this.phase = 'aim';
    this.guide.setAiming(true);
    this.ui.toast(t('rebuilt'));
  }

  switchLevel(id) {
    if (!this.match) return;
    this.loadLevel(id);
    this.match.levelId = id;
    this.phase = 'aim';
    this.guide.setAiming(true);
    this.ui.startMatch(this.match, this.level);
  }

  quitToMenu() {
    this.match = null;
    this.phase = 'menu';
    this.guide.setAiming(false);
    this.audio.roll(0);
    this.audio.setTheme('menu');
  }

  // --- aiming -------------------------------------------------------------

  selectBall(type) {
    if (this.phase !== 'aim' || !this.match) return;
    if (this.match.ballCount(type) <= 0) return;
    this.ballType = type;
    this.audio.click();
    this.ui.tray(this.match, this.ballType);
  }

  // The crosshair moves on a vertical plane at the front of the level.
  aimLimits() {
    const b = this.level.bounds;
    return { x: b.w / 2 + 0.5, y0: 0.45, y1: b.h + 0.6 };
  }

  launchOrigin(out = new THREE.Vector3()) {
    return out.set(0, FIELD.launchY + 0.45, FIELD.launchZ);
  }

  // Velocity that carries a ball from the sling through the aim point. Shots
  // are always fired at the ball's full speed, on the flatter of the two arcs.
  launchVelocity(x, y, type, out = new THREE.Vector3()) {
    const def = BALLS[type];
    const o = this.launchOrigin(_u);
    const dx = x - o.x, dz = this.level.aimZ - o.z, h = y - o.y;
    const d = Math.hypot(dx, dz);
    const v = def.speed;
    let theta;
    if (def.straight) theta = Math.atan2(h, d);
    else {
      const g = GRAVITY;
      const disc = v ** 4 - g * (g * d * d + 2 * h * v * v);
      theta = disc <= 0 ? Math.PI / 4 : Math.atan((v * v - Math.sqrt(disc)) / (g * d));
    }
    const ch = Math.cos(theta) * v;
    return out.set((dx / d) * ch, Math.sin(theta) * v, (dz / d) * ch);
  }

  launch() {
    if (this.phase !== 'aim' || !this.match) return;
    this.executeShot({ ball: this.ballType, x: this.aim.x, y: this.aim.y });
  }

  /** Plays a ShotCommand. All input (local now, remote later) ends up here. */
  executeShot(cmd) {
    const m = this.match, w = this.world;
    if (m.ballCount(cmd.ball) <= 0) cmd.ball = 'classic';
    m.consume(cmd.ball);
    this.aim.x = cmd.x;
    this.aim.y = cmd.y;
    const def = BALLS[cmd.ball];
    const vel = this.launchVelocity(cmd.x, cmd.y, cmd.ball);
    const pos = this.launchOrigin().addScaledVector(_v.copy(vel).normalize(), 0.5);
    if (pos.y < def.r + 0.05) pos.y = def.r + 0.05;

    for (const e of w.dynamic) if (e.alive) e.moved = false;
    for (const e of w.labelled) {
      if (!e.alive) continue;
      if (e.vault) { e.vault.shotDmg = 0; e.vault.fell = false; }
      else if (e.armor) e.armor.shotDmg = 0;
    }
    w.labelled = w.labelled.filter((e) => e.alive);

    this.shot = {
      cmd, t: 0, balls: [], points: 0, smashed: 0, toppled: 0, calm: 0, player: m.current,
      mult: (cmd.ball === 'golden' ? 2 : 1) * m.roundMult, dmgCap: def.dmg, recent: [], slowUsed: false,
      accPts: 0, accPos: new THREE.Vector3(), accT: 0, vaults: 0, items: 0, blasts: 0,
    };
    const ball = this.spawnBall(cmd.ball, pos, vel);
    ball.body.setAngvel({ x: -8, y: 0, z: 0 }, true);
    this.audio.resetCombo();
    this.audio.launch(1, def.r > 0.45 ? 1.8 : 1);
    this.fx.impact(pos, 0.4, '#ffffff');
    this.phase = 'flight';
    this.guide.setAiming(false);
    this.ui.flight();
  }

  spawnBall(type, pos, vel, o = {}) {
    const def = BALLS[type];
    const r = o.r ?? def.r;
    const ent = this.world.add({
      kind: 'ball', mat: 'wood', mesh: ballMesh(type, r), p: [pos.x, pos.y, pos.z], size: r, ccd: true,
      shapes: [{ t: 'ball', r }], density: def.density, friction: 0.5, restitution: 0.2,
      linDamp: 0.02, angDamp: 0.5, group: GROUP.BALL, gravityScale: def.straight && !o.sub ? 0 : 1,
      data: {
        ballType: type, def, r, fired: false, born: this.world.time, restT: 0, spent: false,
        sub: !!o.sub, pierce: def.pierce ?? 0, splitDone: !!o.sub, shocks: def.shocks ?? 0, shockAt: -1, hitAt: -1,
      },
    });
    ent.phys = { ...ent.phys, sound: def.sound };
    ent.body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
    ent.vel.copy(vel);
    ent.velPrev.copy(vel);
    this.shot?.balls.push(ent);
    return ent;
  }

  // --- simulation ---------------------------------------------------------

  frame(now) {
    requestAnimationFrame(this.frame);
    const real = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.clock += real;
    const target = this.clock < this.slowUntil ? 0.3 : 1;
    this.timeScale += (target - this.timeScale) * (1 - Math.exp(-real * 9));
    const dt = real * this.timeScale;

    if (this.world) {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < 4) {
        this.fixedStep();
        this.acc -= FIXED_DT;
        steps++;
      }
      if (steps === 4) this.acc = 0;
      this.world.render(this.acc / FIXED_DT);
      this.frameUpdate(dt, real);
    }
    this.controls?.update(real);
    this.rig.shakeEnabled = this.settings.shake;
    this.rig.update(real);
    this.fx.update(dt, this.stage.camera);
    while (this.sounds.length && this.sounds[0].at <= this.clock) this.sounds.shift().fn();
    this.ui.frame(real, this);
    this.stage.render(real, this.clock);
  }

  fixedStep() {
    const w = this.world;
    w.step();
    const t0 = w.time;
    const shot = this.phase === 'flight' ? this.shot : null;
    if (shot) shot.t += FIXED_DT;
    let fast = 0, pending = 0, cx = 0, cy = 0, cz = 0, cn = 0;

    // Delayed explosions (TNT chains, cluster bomblets).
    if (this.pendingBlasts.length) {
      const due = this.pendingBlasts.filter((b) => b.at <= t0);
      if (due.length) {
        this.pendingBlasts = this.pendingBlasts.filter((b) => b.at > t0);
        for (const b of due) b.fn();
      }
      pending += this.pendingBlasts.length;
    }

    for (const e of w.dynamic) {
      if (!e.alive) continue;
      const p = e.p1;
      if (p.y < -3 || Math.abs(p.x) > FIELD.halfX + 1.5 || p.z < FIELD.zBack - 1.5 || p.z > FIELD.zFront + 1) {
        this.outOfBounds(e);
        continue;
      }
      switch (e.kind) {
        case 'treasure':
          if (this.updateTreasure(e, t0)) pending++;
          break;
        case 'ball':
          this.updateBall(e, t0);
          continue;
        default:
      }
      if (!e.awake) continue;
      if (shot && !e.moved && e.rest && p.distanceToSquared(e.rest) > 0.16) e.moved = true;
      const sp = e.vel.lengthSq();
      if (sp > 2) {
        fast++;
        if (sp > 5) { cx += p.x; cy += p.y; cz += p.z; cn++; }
      }
    }

    if (!shot) return;
    // Bank brick points in batches so the screen is not flooded with numbers.
    if (shot.accPts && t0 - shot.accT > 0.22) this.flushPoints();
    // Cinematic slow motion when a lot gives way at once.
    while (shot.recent.length && shot.recent[0] < shot.t - 0.45) shot.recent.shift();
    if (!shot.slowUsed && shot.recent.length >= 10 && this.settings.slowmo) {
      shot.slowUsed = true;
      this.slowUntil = this.clock + 1.3;
      this.audio.whoosh(false);
    }
    // Lean the camera towards the action.
    if (cn >= 4) this.rig.setAction(_v.set(cx / cn, cy / cn, cz / cn), 0.22);
    else {
      const lead = shot.balls.find((b) => b.alive && !b.spent);
      if (lead) this.rig.setAction(lead.p1, 0.16);
    }

    const live = shot.balls.some((b) => b.alive && !b.spent);
    if (!live && fast <= 2 && pending === 0) shot.calm += FIXED_DT;
    else shot.calm = 0;
    if ((shot.calm > 0.5 && shot.t > 1.0 && !this.fx.busy) || shot.t > 8) this.resolveShot();
  }

  updateTreasure(e, time) {
    if (!e.loose) {
      if (e.awake && e.rest && e.p1.distanceToSquared(e.rest) > 0.8) {
        e.loose = true;
        e.looseAt = time;
      }
      return false;
    }
    if (time - e.looseAt > (e.touched ? 0.08 : 0.55)) this.collect(e);
    return true;
  }

  updateBall(b, time) {
    const w = this.world;
    const sp = b.vel.length();
    if (sp < 1.2) b.restT += FIXED_DT;
    else b.restT = 0;
    const age = time - b.born;
    // A ball is done once it stops, or a couple of seconds after its first hit.
    if (!b.spent && (b.restT > 0.3 || age > 5 || (b.hitAt >= 0 && time - b.hitAt > 2.2))) b.spent = true;

    // The triple ball fans out on its own just before it reaches the level.
    if (b.ballType === 'split' && !b.splitDone && b.p1.z < this.level.aimZ + 5) {
      b.splitDone = true;
      const v = b.vel.clone();
      const p = b.p1.clone();
      w.remove(b);
      for (const a of [-0.14, 0, 0.14]) {
        const d = v.clone().applyAxisAngle(_u.set(0, 1, 0), a);
        this.spawnBall('split', p.clone().addScaledVector(_v.set(d.z, 0, -d.x).normalize(), -a * 2), d, { r: 0.28, sub: true });
      }
      this.fx.burst(p, ['#7bd65a', '#ffffff'], 16, 4);
      this.audio.split();
      return;
    }
    // Bomblets from a cluster shot go off on their own after a moment.
    if (b.sub && b.ballType === 'cluster' && !b.fired && age > 0.9) this.detonate(b);
    // A rocket that flies clean through explodes when it runs out of level.
    if (b.def.straight && !b.sub && !b.fired && (age > 2.2 || b.p1.z < FIELD.zBack + 1)) this.detonate(b);
    // Spent balls fade away so they do not clutter the rubble.
    if (b.spent && !b.fading) {
      b.fading = true;
      b.keepMesh = true;
      w.remove(b);
      this.fx.vanish(b.mesh, 0.3);
    }
  }

  // Per-frame cosmetics that do not need the fixed step.
  frameUpdate(dt, real) {
    const w = this.world;
    if (this.shot && this.phase === 'flight') {
      for (const b of this.shot.balls) {
        if (!b.alive) continue;
        if (b.vel.lengthSq() > 9) this.fx.trail(b.mesh.position, b.def.trail, 0.3 + b.r * 1.1);
      }
    }

    // Treasure and vaults glint so targets stay easy to spot.
    this.twinkleT -= real;
    if (this.twinkleT <= 0) {
      this.twinkleT = 0.1;
      const list = w.dynamic;
      for (let k = 0; k < 3; k++) {
        const e = list[Math.floor(Math.random() * list.length)];
        if (e?.alive && (e.kind === 'treasure' || e.kind === 'vault' || e.kind === 'crate')) {
          this.fx.twinkle(_v.copy(e.p1).setY(e.p1.y + e.size * 0.6), e.color ?? '#fff3b0');
        }
      }
    }

    if (this.phase === 'aim' && this.match) {
      const origin = this.launchOrigin(_u);
      this.guide.update(real, {
        origin, vel: this.launchVelocity(this.aim.x, this.aim.y, this.ballType), type: this.ballType,
        color: this.match.active.color, active: this.aim.active, pull: this.aim.pull,
        physics: w.physics, camera: this.stage.camera,
      });
    } else if (this.phase === 'resolve') {
      this.resolveT -= real;
      if (this.resolveT <= 0 && !this.fx.busy) this.nextTurn();
    }
  }

  // --- contacts -----------------------------------------------------------

  onImpact(a, b, rel) {
    const ma = a.mass, mb = b.mass;
    if (rel > 2.2) {
      const meff = ma === Infinity ? mb : mb === Infinity ? ma : (ma * mb) / (ma + mb);
      const light = ma <= mb ? a : b;
      const strength = clamp(rel / 18, 0, 1) * clamp(0.4 + Math.sqrt(meff) * 0.7, 0.3, 1.2);
      this.audio.impact(light.phys.sound, strength, light.size);
      if (rel > 5 && meff > 0.15) {
        _v.copy(light.p1);
        if (a.kind === 'ground' || b.kind === 'ground') _v.y = 0.05;
        this.fx.impact(_v, clamp((rel * meff) / 6, 0.05, 1), light.brick?.def.dust ?? '#e9dcc6');
      }
      if (rel * meff > 4) this.rig.shake(clamp((rel * meff) / 60, 0, 0.25));
    }
    this.hit(a, b, rel);
    this.hit(b, a, rel);
  }

  // What happens to x when y runs into it at relative speed rel.
  hit(x, y, rel) {
    if (!x.alive) return;
    const byBall = y.kind === 'ball';
    // The jolt x feels: its own sudden change of speed.
    const jolt = y.mass === Infinity ? rel : (rel * y.mass) / (x.mass + y.mass);
    switch (x.kind) {
      case 'brick': {
        // Bricks are much better at surviving a fall or a knock from another
        // brick than a hit from a ball, so collapses leave rubble behind.
        let smash = 0.7;
        if (byBall) smash = y.pierce > 0 || !y.def.pierce ? y.def.smash : 1;
        const def = x.brick.def;
        // A fast ball sends a shock through the bricks around the point of impact.
        if (byBall && y.shocks > 0 && rel > 9 && this.world.time - y.shockAt > 0.1) this.shock(y);
        if (x.alive && jolt * smash > def.tough) this.damageBrick(x, jolt * smash > def.tough * 2 ? 2 : 1, byBall ? y : null);
        break;
      }
      case 'vault':
        if (byBall && rel > 5) this.damageVault(x, y.sub ? 1 : y.def.dmg);
        else if (!byBall && jolt > 9 && !x.vault.fell) { x.vault.fell = true; this.damageVault(x, 1, true); }
        break;
      case 'crate':
        if ((byBall && rel > 3) || jolt > 13) this.damageCrate(x, byBall ? y.def.dmg : 1);
        break;
      case 'tnt':
        if (((byBall && rel > 3) || jolt > 6) && !x.fuse) this.lightFuse(x, 0.06);
        break;
      case 'ball':
        if (x.hitAt < 0) {
          // After its first hit a ball loses its legs quickly.
          x.hitAt = this.world.time;
          x.body.setLinearDamping(0.5);
        }
        this.ballHit(x, y, rel);
        break;
      default:
    }
  }

  ballHit(ball, other, rel) {
    if (other.kind === 'treasure') {
      other.touched = true;
      if (!other.loose) { other.loose = true; other.looseAt = this.world.time; }
      return;
    }
    if (ball.fired || rel < 2 || !this.shot || other.kind === 'ball') return;
    switch (ball.ballType) {
      case 'bomb':
      case 'rocket':
        this.detonate(ball);
        break;
      case 'cluster':
        if (ball.sub) this.detonate(ball);
        else this.scatter(ball);
        break;
      case 'quake':
        ball.fired = true;
        this.quake(ball.p1.clone());
        break;
      default:
    }
  }

  // The punch of a solid ball: bricks around the impact crack and fly inwards,
  // so one good hit opens a real hole and whatever rested on it comes down.
  shock(ball) {
    const w = this.world, def = ball.def;
    ball.shocks--;
    ball.shockAt = w.time;
    const R = ball.sub ? def.shock : def.shock;
    const p = ball.p1;
    const dir = _u.copy(ball.velPrev).normalize();
    const speed = ball.velPrev.length();
    for (const e of [...w.dynamic]) {
      if (!e.alive) continue;
      // A vault right next to the impact feels it too.
      if (e.kind === 'vault' && e.p1.distanceTo(p) < R + e.size) { this.damageVault(e, def.dmg); continue; }
      if (e.kind !== 'brick') continue;
      const d = e.p1.distanceTo(p);
      if (d > R + e.size * 0.5) continue;
      if (e.brick.def.tough <= def.shockTough && d < R) this.damageBrick(e, 1, null);
      if (!e.alive) continue;
      const k = (1 - d / (R + e.size)) * Math.min(e.mass, 2.5) * speed * 0.16;
      e.body.applyImpulse({ x: dir.x * k, y: dir.y * k + k * 0.25, z: dir.z * k }, true);
    }
    this.fx.ring(p, '#ffffff', R * 1.1, 0.3);
    this.rig.shake(0.2 + R * 0.12);
  }

  // Blow a ball up where it is.
  detonate(ball) {
    if (ball.fired || !ball.alive) return;
    ball.fired = true;
    const p = ball.p1.clone();
    const R = ball.sub ? ball.def.blast : ball.def.blast;
    this.world.remove(ball);
    this.explode(p, R, ball.sub ? 1 : ball.def.dmg);
  }

  // Cluster ball: bursts into bomblets that go off one after another.
  scatter(ball) {
    ball.fired = true;
    const p = ball.p1.clone();
    const v = ball.velPrev.clone().multiplyScalar(0.35);
    this.world.remove(ball);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random();
      const d = new THREE.Vector3(Math.cos(a) * 5 + v.x, 4 + Math.random() * 3, Math.sin(a) * 3 + v.z);
      const b = this.spawnBall('cluster', p.clone().add(_v.set(Math.cos(a) * 0.3, 0.2, Math.sin(a) * 0.3)), d, { r: 0.17, sub: true });
      b.born = this.world.time - Math.random() * 0.35;
    }
    this.fx.burst(p, ['#ff6fae', '#ffffff'], 20, 5);
    this.audio.split();
  }

  explode(p, R, dmg) {
    const w = this.world, shot = this.shot;
    const core = R * 0.5, mid = R * 0.82;
    for (const e of [...w.dynamic]) {
      if (!e.alive || e.kind === 'ball') continue;
      const d = Math.max(0, e.p1.distanceTo(p) - (e.kind === 'vault' ? e.size : 0));
      if (d > R) continue;
      const k = 1 - d / R;
      switch (e.kind) {
        case 'brick':
          if (d < core) this.damageBrick(e, 2, null);
          else if (d < mid) this.damageBrick(e, 1, null);
          break;
        case 'vault':
          this.damageVault(e, dmg);
          break;
        case 'crate':
          this.damageCrate(e, dmg);
          break;
        case 'tnt':
          if (!e.fuse) this.lightFuse(e, 0.1 + d * 0.05);
          break;
        case 'treasure':
          if (!e.loose) { e.loose = true; e.looseAt = w.time; }
          break;
        default:
      }
      if (!e.alive) continue;
      _v.subVectors(e.p1, p);
      _v.y = Math.abs(_v.y) * 0.6 + 0.5;
      _v.normalize().multiplyScalar(R * 4.2 * k * Math.min(e.mass, 3));
      e.body.applyImpulse({ x: _v.x, y: _v.y, z: _v.z }, true);
    }
    this.fx.fireball(p, R);
    this.fx.chunks(p, '#3b3f4a', 8, 9, 0.16, 0.3);
    this.rig.shake(0.3 + R * 0.12);
    this.audio.blast(R / 3.5);
    if (shot) {
      shot.blasts++;
      for (let i = 0; i < 4; i++) shot.recent.push(shot.t);
    }
    if (this.match) this.match.active.stats.blasts++;
  }

  lightFuse(e, delay) {
    e.fuse = 1;
    this.fx.spark(e.p1, '#fff1c4', 8, 3, 0.3, 0.3);
    this.pendingBlasts.push({
      at: this.world.time + delay,
      fn: () => {
        if (!e.alive) return;
        const p = e.p1.clone();
        this.world.remove(e);
        this.explode(p, 3.0, 2);
      },
    });
  }

  // Shakes everything nearby; tall things suffer most.
  quake(p) {
    const w = this.world;
    const R = 9;
    for (const e of w.dynamic) {
      if (!e.alive || e.kind === 'ball') continue;
      const d = Math.hypot(e.p1.x - p.x, e.p1.z - p.z);
      if (d > R) continue;
      const k = (1 - d / R) * (0.6 + Math.min(1.4, e.p1.y * 0.18));
      const a = Math.random() * Math.PI * 2;
      const m = Math.min(e.mass, 4);
      e.body.applyImpulse({ x: Math.cos(a) * 4.2 * k * m, y: (0.8 + Math.random() * 1.4) * k * m, z: Math.sin(a) * 4.2 * k * m }, true);
      if (e.kind === 'vault' && d < 4) this.damageVault(e, 1);
    }
    this.fx.ring(_v.copy(p).setY(0.1), '#cdb3ff', R, 0.7);
    this.fx.ring(_v.copy(p).setY(0.1), '#ffffff', R * 0.6, 0.5);
    this.rig.shake(0.8);
    this.audio.boom();
    this.audio.blast(0.4);
    if (this.shot) for (let i = 0; i < 10; i++) this.shot.recent.push(this.shot.t);
    this.announce(t('quake'), 'small');
  }

  // --- damage and rewards -------------------------------------------------

  damageBrick(e, n, ball) {
    const b = e.brick;
    if (b.hp === Infinity) return;
    b.hp -= n;
    if (b.hp > 0) {
      // Cracked but standing: darken it so the damage shows.
      e.batch?.tint(e.bi, new THREE.Color(e.color).multiplyScalar(0.62));
      this.fx.chunks(e.p1, e.color, 3, 3, 0.12, 0.3);
      this.audio.crumble(b.type);
      return;
    }
    const p = e.p1;
    const vol = e.dims[0] * e.dims[1] * e.dims[2];
    this.fx.chunks(p, e.color, clamp(Math.round(4 + vol * 5), 4, 9), 4.5, clamp(0.16 + vol * 0.12, 0.16, 0.32), Math.min(0.5, e.size * 0.6));
    this.fx.impact(p, 0.5, b.def.dust);
    this.audio.crumble(b.type, vol > 1);
    const shot = this.shot;
    this.world.remove(e);
    if (shot) {
      shot.smashed++;
      shot.recent.push(shot.t);
      this.addPoints(b.def.score, p);
    }
    if (this.match) this.match.active.stats.smashed++;
    // The ball ploughs on, a little slower.
    if (ball?.alive) {
      if (ball.def.pierce) {
        if (ball.pierce > 0) ball.pierce--;
        else return;
      }
      const keep = ball.def.keep;
      const v = ball.velPrev;
      ball.body.setLinvel({ x: v.x * keep, y: v.y * keep, z: v.z * keep }, true);
      ball.velPrev.multiplyScalar(keep);
    }
  }

  // Points from bricks: counted at once, shown in batches.
  addPoints(n, pos) {
    const shot = this.shot, m = this.match;
    if (!m) return;
    const value = n * (shot?.mult ?? 1);
    m.award(value);
    if (!shot) return;
    shot.points += value;
    if (!shot.accPts) shot.accT = this.world.time;
    shot.accPts += value;
    shot.accPos.copy(pos);
  }

  flushPoints() {
    const shot = this.shot;
    if (!shot?.accPts) return;
    this.ui.floatAt(shot.accPos, `+${shot.accPts}`, shot.accPts >= 100 ? 'rare' : 'common', this.stage);
    this.ui.bump(shot.player);
    shot.accPts = 0;
  }

  // A scored event shown straight away with its own label.
  scoreEvent(n, pos, cls = 'rare') {
    const shot = this.shot, m = this.match;
    if (!m) return 0;
    const value = n * (shot?.mult ?? 1);
    m.award(value);
    if (shot) shot.points += value;
    this.ui.floatAt(pos, `+${value}`, cls, this.stage);
    this.ui.bump(m.current);
    return value;
  }

  damageVault(e, n, fall = false) {
    const v = e.vault, shot = this.shot, m = this.match;
    if (!e.alive || v.hp <= 0) return;
    // One shot can only take so much off a vault, however many pieces hit it.
    const cap = Math.max(shot?.dmgCap ?? 1, fall ? 1 : 0, shot?.blasts ? 2 : 0);
    n = Math.min(n, cap - v.shotDmg, v.hp);
    if (n <= 0) return;
    v.shotDmg += n;
    v.hp -= n;
    if (m) {
      v.by[m.current] += n;
      m.active.stats.chips += n;
    }
    const top = _v.copy(e.p1).setY(e.p1.y + v.size * 0.7).clone();
    this.fx.spark(e.p1, v.tier === 'crown' ? '#ffe27a' : '#dfe8f5', 14, 5, 0.35, 0.5);
    this.fx.chunks(e.p1, v.tier === 'crown' ? '#ffc933' : '#7c8899', 4, 4, 0.14, v.size * 0.5);
    this.rig.shake(0.25);
    v.crackMat.opacity = Math.min(1, (1 - v.hp / v.max) * 1.25);
    this.ui.labelPulse(e);
    if (v.hp > 0) {
      this.audio.clang(false);
      this.scoreEvent(CHIP_POINTS * n, top, 'uncommon');
      return;
    }
    this.breakVault(e, top);
  }

  breakVault(e, top) {
    const v = e.vault, m = this.match, shot = this.shot;
    const crown = v.tier === 'crown';
    const p = e.p1.clone();
    this.audio.clang(true);
    this.audio.jackpot();
    this.fx.chunks(p, crown ? '#ffc933' : '#7c8899', 18, 7, 0.3, v.size * 0.5);
    this.fx.burst(p, ['#ffd24a', '#fff3b0', '#ffffff'], 46, 8);
    this.fx.confetti(p, crown ? 90 : 50);
    this.rig.shake(0.6);
    if (this.settings.slowmo) this.slowUntil = this.clock + (crown ? 1.8 : 1.2);
    this.world.vaults = this.world.vaults.filter((x) => x !== e);
    this.world.remove(e);
    // A handful of real coins spills out as well.
    for (let i = 0; i < (crown ? 8 : 5); i++) {
      const c = this.world.treasure('silver', [p.x, p.y + 0.2, p.z], { loose: true, rx: Math.random() * 3 });
      c.body.setLinvel({ x: (Math.random() - 0.5) * 6, y: 5 + Math.random() * 4, z: (Math.random() - 0.5) * 4 + 1.5 }, true);
      c.body.setAngvel({ x: (Math.random() - 0.5) * 16, y: 0, z: (Math.random() - 0.5) * 16 }, true);
    }
    if (!m) return;
    const value = this.scoreEvent(v.prize, top, 'legendary');
    if (shot) shot.vaults++;
    const me = m.active, pal = m.other;
    const stolen = m.mode === 'duel' && v.by[pal.index] > v.by[me.index];
    const what = t(crown ? 'theCrown' : 'theSafe');
    if (stolen) {
      me.stats.steals++;
      this.announce(t('stolen', { name: me.name, what }), 'big');
      me.stats.moments.push(t('momentSteal', { what, pal: pal.name, n: value }));
    } else {
      me.stats.vaults++;
      this.announce(t(crown ? 'crownBroken' : 'safeBroken', { name: me.name }), 'big');
      me.stats.moments.push(t('momentVault', { what, n: value }));
    }
  }

  damageCrate(e, n) {
    if (!e.alive) return;
    if (e.armor) {
      const cap = this.shot?.dmgCap ?? 1;
      n = Math.min(n, cap - (e.armor.shotDmg ?? 0), e.armor.hp);
      if (n <= 0) return;
      e.armor.shotDmg = (e.armor.shotDmg ?? 0) + n;
      e.armor.hp -= n;
      this.ui.labelPulse(e);
      if (e.armor.hp > 0) {
        this.audio.impact('wood', 1, 0.3);
        this.fx.chunks(e.p1, '#c98f55', 5, 4, 0.14, 0.3);
        this.scoreEvent(CHIP_POINTS, _v.copy(e.p1).setY(e.p1.y + 0.7).clone(), 'uncommon');
        return;
      }
    }
    this.breakCrate(e);
  }

  breakCrate(e) {
    const m = this.match;
    const p = e.p1.clone();
    const item = e.item;
    this.world.remove(e);
    this.fx.chunks(p, '#c98f55', 10, 5, 0.2, 0.35);
    this.fx.burst(p, [BALLS[item].color, '#ffffff'], 24, 6);
    this.audio.crumble('wood');
    if (!m) return;
    this.audio.itemGet();
    if (m.mode !== 'practice') {
      m.grantBall(item);
      this.ui.tray(m, this.ballType, item);
    }
    if (this.shot) this.shot.items++;
    this.ui.floatAt(p, `+ ${t(`ball.${item}`)}`, 'epic', this.stage);
    this.announce(t('gotItem', { name: m.active.name, item: t(`ball.${item}`) }), 'nice');
  }

  collect(e) {
    if (!e.alive) return;
    const m = this.match;
    const tr = e.t;
    const shot = this.shot;
    const pos = e.mesh.position.clone();
    this.world.detach(e);
    if (!m) { this.fx.vanish(e.mesh); return; }
    const value = tr.value * (shot?.mult ?? 1);
    const idx = m.current;
    m.award(value);
    m.active.stats.treasures++;
    if (shot) shot.points += value;
    this.fx.collect(e.mesh, () => this.ui.cardNDC(idx), () => this.ui.bump(idx), Math.random() * 0.2);
    this.fx.spark(pos, e.color, tr.rarity >= 1 ? 12 : 5, 3.5, 0.35);
    this.ui.floatAt(pos, `+${value}`, RARITY[tr.rarity], this.stage);
    const at = Math.max(this.clock, this.lastCollectSound + 0.06);
    this.lastCollectSound = at;
    this.sounds.push({ at, fn: () => this.audio.collect(tr.rarity) });
  }

  outOfBounds(e) {
    const w = this.world;
    const edge = _v.copy(e.p1);
    edge.x = clamp(edge.x, -FIELD.halfX, FIELD.halfX);
    edge.z = clamp(edge.z, FIELD.zBack, FIELD.zFront);
    edge.y = Math.max(0.5, edge.y);
    switch (e.kind) {
      case 'treasure':
        e.mesh.position.copy(edge);
        this.collect(e);
        break;
      case 'brick':
        if (e.brick.hp !== Infinity && this.shot) {
          this.shot.smashed++;
          this.addPoints(e.brick.def.score, edge);
        }
        w.remove(e);
        break;
      case 'vault':
        e.vault.hp = 0;
        this.breakVault(e, edge.clone());
        break;
      case 'crate':
        e.p1.copy(edge);
        this.breakCrate(e);
        break;
      case 'tnt':
        w.remove(e);
        break;
      default:
        w.remove(e);
    }
  }

  announce(text, tone = 'small') {
    this.ui.banner(text, tone);
    this.audio.announce(tone);
  }

  // --- turn flow ----------------------------------------------------------

  resolveShot() {
    const shot = this.shot, m = this.match, w = this.world;
    for (const e of [...w.dynamic]) {
      if (e.alive && e.kind === 'treasure' && e.loose) this.collect(e);
    }
    for (const b of shot.balls) {
      if (!b.alive) continue;
      b.keepMesh = true;
      w.remove(b);
      this.fx.vanish(b.mesh, 0.3);
    }
    this.flushPoints();
    // Bricks knocked out of place count too, once each.
    let n = 0, sx = 0, sy = 0, sz = 0;
    for (const e of w.dynamic) {
      if (!e.alive || e.kind !== 'brick' || e.toppled || !e.rest) continue;
      if (e.p1.distanceToSquared(e.rest) > 1.0) {
        e.toppled = true;
        n++;
        sx += e.p1.x; sy += e.p1.y; sz += e.p1.z;
      }
    }
    if (n) {
      shot.toppled = n;
      const value = n * TOPPLE_POINTS * shot.mult;
      m.award(value);
      shot.points += value;
      this.ui.floatAt(_v.set(sx / n, sy / n + 1, sz / n), t('toppled', { n, pts: value }), 'uncommon', this.stage);
      this.ui.bump(m.current);
    }
    this.rig.setAction(null);

    const me = m.active;
    const st = me.stats;
    st.bestShot = Math.max(st.bestShot, shot.points);
    st.bestSmash = Math.max(st.bestSmash, shot.smashed + shot.toppled);
    const wreck = shot.smashed + shot.toppled;
    if (!shot.vaults) {
      if (wreck >= 45) this.announce(t('wreck3'), 'big');
      else if (wreck >= 25) this.announce(t('wreck2'), 'big');
      else if (wreck >= 12) this.announce(t('wreck1'), 'nice');
    }
    if (shot.points >= 300) st.moments.push(t('momentShot', { n: shot.points }));
    this.lastShot = { t: shot.t, points: shot.points, smashed: shot.smashed, toppled: shot.toppled };
    this.ui.shotResult(shot.points, shot.mult, wreck);
    this.phase = 'resolve';
    this.resolveT = shot.points > 0 ? 1.4 : 1.0;
  }

  nextTurn() {
    const m = this.match;
    const over = m.endShot();
    this.shot = null;
    if (over) {
      this.endMatch();
      return;
    }
    if (m.ballCount(this.ballType) <= 0) this.ballType = 'classic';
    // Start of a new round: supply drops and the final-round twist.
    if (m.mode === 'duel' && m.current === 0) {
      const r = m.round;
      if (m.isFinalRound) {
        this.announce(t('finalRound'), 'big');
        const under = m.trailing();
        if (under) {
          m.grantBall('meteor', under.index);
          this.ui.banner(t('underdog', { name: under.name, item: t('ball.meteor') }), 'nice');
        }
      } else if (r === 3 || r === 5) {
        this.supplyDrop();
      }
    }
    this.phase = 'aim';
    this.guide.setAiming(true);
    this.ui.turn(m);
    this.audio.turn();
  }

  // An armoured crate lands in front of the level. It takes two hits, so the
  // first shot at it only opens it up for whoever shoots next.
  supplyDrop() {
    const w = this.world, b = this.level.bounds;
    const item = SUPPLY[Math.floor(Math.random() * SUPPLY.length)];
    const x = (Math.random() - 0.5) * b.w * 0.7;
    const z = this.level.aimZ + 2.2 + Math.random() * 1.5;
    const hit = w.physics.castRay({ x, y: 30, z }, { x: 0, y: -1, z: 0 }, 40);
    const y = hit ? 30 - hit.toi : 0;
    const c = w.crate([x, y + 2.5, z], item, { linDamp: 2.2 });
    c.armor = { hp: 2, max: 2 };
    w.labelled.push(c);
    c.rest = new THREE.Vector3(x, y + 0.4, z);
    this.fx.ring(_v.set(x, y + 0.1, z), '#ffffff', 2, 0.8);
    this.audio.whoosh(false);
    this.announce(t('supply', { item: t(`ball.${item}`) }), 'nice');
  }

  endMatch() {
    this.phase = 'over';
    this.guide.setAiming(false);
    this.audio.fanfare(true);
    this.fx.confetti(new THREE.Vector3(0, this.level.bounds.h * 0.6, 4), 140);
    this.ui.summary(this.match, awardTitles(this.match), this.level);
  }
}

export { MODES, LEVELS, RAPIER };
