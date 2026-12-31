// The conductor: runs the fixed-step loop, turns a ShotCommand into a physical
// ball, decides what breaks, and scores the destruction.
import * as THREE from 'three';
import { RAPIER, FIXED_DT, GRAVITY, GROUP } from '../core/physics.js';
import { MaterialLib } from '../core/materials.js';
import { Models } from '../render/models.js';
import { CameraRig } from '../render/cameraRig.js';
import { AimGuide } from '../render/aimGuide.js';
import { Effects } from '../fx/effects.js';
import { World, FIELD } from './world.js';
import { BALLS, ballMesh } from './balls.js';
import { Match, MODES, awardTitles } from './match.js';
import { LEVELS } from './levels/index.js';
import { t } from '../i18n.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _v = new THREE.Vector3();
const _u = new THREE.Vector3();

// Bonus for the number of pieces one shot brings down: [pieces, bonus, text key].
const COMBO = [[110, 500, 'combo4'], [70, 250, 'combo3'], [40, 120, 'combo2'], [20, 50, 'combo1']];
// Storeys brought down by one shot: 100, 300, 600, 1000, 1500, 2100, then 250 more each.
const floorBonus = (n) => (n <= 6 ? 100 * (n * (n + 1)) / 2 : 2100 + (n - 6) * 250);
const BLAST_BONUS = 30; // per powder keg set off
const SUPPLY = ['bomb', 'cluster', 'rocket', 'quake', 'drill', 'golden'];
// How much harder than a plain ball each of these hits a chest.
const CHEST_K = { heavy: 1.6, drill: 1.6, meteor: 3 };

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
    this.stepMs = 0;
    this.iters = 8;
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
    this.levelBricks = w.brickCount;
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

  // How much of the building is still where it was built, 0..1.
  standing() {
    let n = 0;
    for (const e of this.world.dynamic) if (e.alive && e.kind === 'brick' && !e.counted) n++;
    return n / Math.max(1, this.levelBricks);
  }

  // Duel: once a building is as good as flattened the match moves on to the
  // next one, so there is always something big to bring down.
  advanceLevel() {
    const i = LEVELS.findIndex((l) => l.id === this.level.id);
    const next = LEVELS[(i + 1) % LEVELS.length];
    this.ui.curtain();
    this.loadLevel(next.id);
    this.match.levelId = next.id;
    this.match.levels = (this.match.levels ?? 1) + 1;
    this.ui.level(this.level);
    this.announce(t('newLevel', { level: t(`level.${next.id}`) }), 'big');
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

    // Anything that shifted between shots no longer counts for anyone.
    for (const e of w.dynamic) {
      if (e.alive && e.kind === 'brick' && !e.counted && e.rest && e.p1.distanceToSquared(e.rest) > 0.3) e.counted = true;
    }
    this.shot = {
      cmd, t: 0, balls: [], points: 0, blocks: 0, calm: 0, player: m.current,
      mult: (cmd.ball === 'golden' ? 2 : 1) * m.roundMult, recent: [], slowUsed: false,
      accPts: 0, accPos: new THREE.Vector3(), accT: 0, items: 0, blasts: 0,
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
    // On a slow device a big collapse gets a lighter solver rather than a
    // slideshow; precision returns as soon as the rubble calms down.
    const c0 = performance.now();
    w.step();
    this.stepMs += (performance.now() - c0 - this.stepMs) * 0.1;
    const iters = this.stepMs > 11 ? 4 : this.stepMs < 6 ? 8 : 0;
    if (iters && iters !== this.iters) w.physics.world.numSolverIterations = this.iters = iters;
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
      if (e.kind === 'ball') {
        this.updateBall(e, t0);
        continue;
      }
      if (!e.awake) continue;
      // Anything knocked out of place counts as destroyed, once.
      if (e.kind === 'brick' && !e.counted && e.rest && p.distanceToSquared(e.rest) > 0.3) this.count(e);
      const sp = e.vel.lengthSq();
      if (sp > 2) {
        fast++;
        if (sp > 5) { cx += p.x; cy += p.y; cz += p.z; cn++; }
      }
    }

    if (!shot) return;
    // Bank points in batches so the screen is not flooded with numbers.
    if (shot.accPts && t0 - shot.accT > 0.25) this.flushPoints();
    // Cinematic slow motion when a lot gives way at once.
    while (shot.recent.length && shot.recent[0] < shot.t - 0.45) shot.recent.shift();
    if (!shot.slowUsed && shot.recent.length >= 16 && this.settings.slowmo) {
      shot.slowUsed = true;
      this.slowUntil = this.clock + 1.3;
      this.audio.whoosh(false);
    }
    // Lean the camera towards the action.
    if (cn >= 4) this.rig.setAction(_v.set(cx / cn, cy / cn, cz / cn), 0.2);
    else {
      const lead = shot.balls.find((b) => b.alive && !b.spent);
      if (lead) this.rig.setAction(lead.p1, 0.15);
    }

    const live = shot.balls.some((b) => b.alive && !b.spent);
    if (!live && fast <= 3 && pending === 0) shot.calm += FIXED_DT;
    else shot.calm = 0;
    if ((shot.calm > 0.5 && shot.t > 1.0 && !this.fx.busy) || shot.t > 8.5) this.resolveShot();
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
        this.spawnBall('split', p.clone().addScaledVector(_v.set(d.z, 0, -d.x).normalize(), -a * 2), d, { r: 0.3, sub: true });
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

    // Gold and chests glint so the good stuff is easy to spot.
    this.twinkleT -= real;
    if (this.twinkleT <= 0) {
      this.twinkleT = 0.08;
      const list = w.dynamic;
      for (let k = 0; k < 6; k++) {
        const e = list[Math.floor(Math.random() * list.length)];
        if (e?.alive && (e.kind === 'chest' || e.brick?.type === 'gold')) {
          this.fx.twinkle(_v.copy(e.p1).setY(e.p1.y + e.size * 0.6), '#fff3b0');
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
    } else {
      this.guide.idle(real, this.match?.active.color);
      if (this.phase === 'resolve') {
        this.resolveT -= real;
        if (this.resolveT <= 0 && !this.fx.busy) this.nextTurn();
      }
    }
  }

  // --- contacts -----------------------------------------------------------

  onImpact(a, b, rel) {
    const ma = a.mass, mb = b.mass;
    if (rel > 2.2) {
      const meff = ma === Infinity ? mb : mb === Infinity ? ma : (ma * mb) / (ma + mb);
      const light = ma <= mb ? a : b;
      const strength = clamp(rel / 18, 0, 1) * clamp(0.4 + Math.sqrt(meff) * 0.9, 0.3, 1.2);
      this.audio.impact(light.phys.sound, strength, light.size);
      if (rel > 5 && meff > 0.08) {
        _v.copy(light.p1);
        if (a.kind === 'ground' || b.kind === 'ground') _v.y = 0.05;
        this.fx.impact(_v, clamp((rel * meff) / 3, 0.05, 1), light.brick?.def.dust ?? '#e9dcc6');
      }
      if (rel * meff > 3) this.rig.shake(clamp((rel * meff) / 50, 0, 0.25));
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
        let smash = 0.5;
        if (byBall) smash = y.pierce > 0 || !y.def.pierce ? y.def.smash : 1;
        const def = x.brick.def;
        // A fast ball punches the bricks around the point of impact inwards.
        if (byBall && y.shocks > 0 && rel > 9 && this.world.time - y.shockAt > 0.1) this.shock(y);
        if (x.alive && jolt * smash > def.tough) this.damageBrick(x, jolt * smash > def.tough * 2 ? 2 : 1, byBall ? y : null);
        break;
      }
      case 'chest': {
        const amount = byBall ? rel * 0.9 * (CHEST_K[y.ballType] ?? 1) : jolt;
        if (amount > 4) this.damageChest(x, amount);
        break;
      }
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

  // The punch of a solid ball: everything around the impact is thrown inwards,
  // so one good hit opens a real hole and whatever rested on it comes down.
  shock(ball) {
    const w = this.world, def = ball.def;
    ball.shocks--;
    ball.shockAt = w.time;
    const R = def.shock;
    const p = ball.p1;
    const dir = _u.copy(ball.velPrev).normalize();
    // Strong enough to tear a brick out from under the weight of a wall.
    const kick = Math.min(ball.velPrev.length(), 28) * 1.1;
    const mref = def.punch ?? 0.2;
    for (const e of [...w.dynamic]) {
      if (!e.alive || e.kind === 'ball') continue;
      const d = e.p1.distanceTo(p);
      if (d > R + e.size * 0.5) continue;
      if (e.kind === 'chest') { this.damageChest(e, 6 * (CHEST_K[ball.ballType] ?? 1)); continue; }
      if (e.kind === 'tnt') { if (!e.fuse && d < R * 0.7) this.lightFuse(e, 0.08); continue; }
      // Fragile things nearby simply shatter.
      if (e.kind === 'brick' && e.brick.def.tough < 4 && d < R) { this.damageBrick(e, 1, null); continue; }
      // A fixed punch per piece: light bricks fly, heavy masonry only shifts.
      const dv = Math.min(kick * 1.15, (kick * mref) / e.mass);
      const k = Math.pow(Math.max(0, 1 - d / (R + e.size * 0.5)), 0.7) * dv * e.mass;
      _v.subVectors(e.p1, p).normalize().multiplyScalar(0.3).addScaledVector(dir, 0.9);
      e.body.applyImpulse({ x: _v.x * k, y: (_v.y + 0.15) * k, z: _v.z * k }, true);
    }
    this.fx.ring(p, '#ffffff', R * 1.1, 0.3);
    this.fx.impact(p, 1, '#f3e9d8');
    this.rig.shake(0.2 + R * 0.12);
  }

  // Blow a ball up where it is.
  detonate(ball) {
    if (ball.fired || !ball.alive) return;
    ball.fired = true;
    const p = ball.p1.clone();
    this.world.remove(ball);
    this.explode(p, ball.def.blast, ball.sub ? 12 : 32);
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

  // An explosion pulverises what is at its heart and throws the rest outwards.
  // power is how hard it hits a chest.
  explode(p, R, power) {
    const w = this.world, shot = this.shot;
    const core = R * 0.42;
    for (const e of [...w.dynamic]) {
      if (!e.alive || e.kind === 'ball') continue;
      const d = e.p1.distanceTo(p);
      if (d > R + e.size * 0.5) continue;
      const k = Math.max(0, 1 - d / (R + e.size * 0.5));
      switch (e.kind) {
        case 'brick':
          if (d < core) this.damageBrick(e, 2, null);
          else if (e.brick.def.tough < 4) this.damageBrick(e, 1, null);
          break;
        case 'chest':
          this.damageChest(e, power * (0.4 + 0.6 * k));
          break;
        case 'tnt':
          if (!e.fuse) this.lightFuse(e, 0.1 + d * 0.05);
          break;
        default:
      }
      if (!e.alive) continue;
      _v.subVectors(e.p1, p);
      _v.y = Math.abs(_v.y) * 0.6 + 0.5;
      _v.normalize().multiplyScalar(Math.min(26, R * 9) * Math.pow(k, 0.8) * Math.min(1, Math.sqrt(0.6 / e.mass)) * e.mass);
      e.body.applyImpulse({ x: _v.x, y: _v.y, z: _v.z }, true);
      e.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * e.mass * 0.6, y: 0, z: (Math.random() - 0.5) * e.mass * 0.6 }, true);
    }
    this.fx.fireball(p, R);
    this.fx.chunks(p, '#3b3f4a', 8, 9, 0.14, 0.3);
    this.rig.shake(0.3 + R * 0.12);
    this.audio.blast(R / 3.5);
    if (shot) {
      shot.blasts++;
      for (let i = 0; i < 5; i++) shot.recent.push(shot.t);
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
        this.explode(p, 2.4, 22);
        this.special(BLAST_BONUS, p, 'uncommon');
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
      const k = (1 - d / R) * (0.6 + Math.min(1.6, e.p1.y * 0.2));
      const a = Math.random() * Math.PI * 2;
      const m = Math.min(e.mass, 4);
      e.body.applyImpulse({ x: Math.cos(a) * 3.4 * k * m, y: (0.8 + Math.random() * 1.4) * k * m, z: Math.sin(a) * 3.4 * k * m }, true);
    }
    this.fx.ring(_v.copy(p).setY(0.1), '#cdb3ff', R, 0.7);
    this.fx.ring(_v.copy(p).setY(0.1), '#ffffff', R * 0.6, 0.5);
    this.rig.shake(0.8);
    this.audio.boom();
    this.audio.blast(0.4);
    if (this.shot) for (let i = 0; i < 16; i++) this.shot.recent.push(this.shot.t);
    this.announce(t('quake'), 'small');
  }

  // --- destruction and score ----------------------------------------------

  // The score is the destruction: every piece knocked out of place or smashed
  // counts once, for whoever's shot it is.
  count(e) {
    if (e.counted) return;
    e.counted = true;
    const shot = this.shot, m = this.match;
    if (!shot || !m || this.phase !== 'flight') return;
    const def = e.brick.def;
    shot.blocks++;
    shot.recent.push(shot.t);
    m.active.stats.blocks++;
    if (def.special) {
      this.special(def.score, e.p1, 'rare');
      this.fx.spark(e.p1, e.brick.type === 'gold' ? '#ffe27a' : '#ffffff', 8, 3.5, 0.35);
      const at = Math.max(this.clock, this.lastCollectSound + 0.07);
      this.lastCollectSound = at;
      this.sounds.push({ at, fn: () => this.audio.collect(1) });
      return;
    }
    const value = def.score * shot.mult;
    m.award(value);
    shot.points += value;
    if (!shot.accPts) shot.accT = this.world.time;
    shot.accPts += value;
    shot.accPos.copy(e.p1);
  }

  flushPoints() {
    const shot = this.shot;
    if (!shot?.accPts) return;
    this.ui.floatAt(shot.accPos, `+${shot.accPts}`, shot.accPts >= 150 ? 'rare' : 'common', this.stage);
    this.ui.bump(shot.player);
    shot.accPts = 0;
  }

  // Bonus points shown straight away with their own label.
  special(n, pos, cls = 'rare') {
    const shot = this.shot, m = this.match;
    if (!m || !shot || this.phase !== 'flight') return 0;
    const value = n * shot.mult;
    m.award(value);
    shot.points += value;
    this.ui.floatAt(pos, `+${value}`, cls, this.stage);
    this.ui.bump(m.current);
    return value;
  }

  damageBrick(e, n, ball) {
    const b = e.brick;
    if (b.hp === Infinity) return;
    b.hp -= n;
    if (b.hp > 0) {
      // Cracked but standing: darken it so the damage shows.
      e.batch?.tint(e.bi, new THREE.Color(e.color).multiplyScalar(0.62));
      this.fx.chunks(e.p1, e.color, 3, 3, 0.1, 0.25);
      this.audio.crumble(b.type);
      return;
    }
    const p = e.p1;
    const vol = e.prop ? 0.2 : e.dims[0] * e.dims[1] * e.dims[2];
    const glassy = b.type === 'glass' || b.type === 'pot';
    this.fx.chunks(p, e.color, clamp(Math.round(4 + vol * 8), 4, 9), 4.5, clamp(0.12 + vol * 0.2, 0.12, 0.3), Math.min(0.45, e.size * 0.6));
    this.fx.impact(p, 0.4, b.def.dust);
    this.audio.crumble(glassy ? 'glass' : b.type === 'barrel' ? 'wood' : b.type, vol > 0.6);
    this.count(e);
    this.world.remove(e);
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

  // Chests have no visible health. They take a beating from balls, blasts and
  // falls, show their wear as cracks, and finally burst open.
  damageChest(e, amount) {
    const c = e.chest;
    if (!e.alive || this.world.time - (c.hitAt ?? -1) < 0.05) return;
    c.hitAt = this.world.time;
    c.hp -= amount;
    if (c.crackMat) c.crackMat.opacity = Math.min(1, (1 - Math.max(0, c.hp) / c.max) * 1.3);
    if (c.hp > 0) {
      this.fx.chunks(e.p1, '#c98f55', 4, 4, 0.12, 0.3);
      this.fx.spark(e.p1, '#ffe9b0', 6, 3, 0.3, 0.4);
      this.audio.impact('wood', 1, 0.3);
      return;
    }
    this.openChest(e);
  }

  openChest(e) {
    const m = this.match;
    const c = e.chest;
    const p = e.p1.clone();
    this.world.remove(e);
    this.fx.chunks(p, c.tier === 'chest' ? '#8a4f2a' : '#c98f55', c.tier === 'chest' ? 16 : 9, 5.5, 0.2, 0.35);
    this.fx.burst(p, [BALLS[c.items[0]].color, '#ffe27a', '#ffffff'], c.tier === 'chest' ? 44 : 22, 6.5);
    this.audio.crumble('wood', c.tier === 'chest');
    if (!m || this.phase === 'menu') return;
    this.audio.itemGet();
    if (c.tier === 'chest') {
      this.fx.confetti(p, 40);
      this.audio.jackpot();
    }
    const names = c.items.map((id) => t(`ball.${id}`));
    if (m.mode !== 'practice') {
      for (const id of c.items) m.grantBall(id);
      this.ui.tray(m, this.ballType, c.items[0]);
    }
    if (this.shot) this.shot.items += c.items.length;
    c.items.forEach((id, i) => this.ui.floatAt(_v.copy(p).setY(p.y + 0.5 + i * 0.7), `+ ${t(`ball.${id}`)}`, 'epic', this.stage));
    this.announce(t('gotItem', { name: m.active.name, item: names.join(t('listSep')) }), c.tier === 'chest' ? 'big' : 'nice');
    if (c.tier === 'chest') m.active.stats.moments.push(t('momentChest', { item: names.join(t('listSep')) }));
  }

  outOfBounds(e) {
    const w = this.world;
    switch (e.kind) {
      case 'brick':
        this.count(e);
        w.remove(e);
        break;
      case 'chest':
        e.p1.x = clamp(e.p1.x, -FIELD.halfX, FIELD.halfX);
        e.p1.z = clamp(e.p1.z, FIELD.zBack, FIELD.zFront);
        e.p1.y = Math.max(0.5, e.p1.y);
        this.openChest(e);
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
    const shot = this.shot, m = this.match, w = this.world, lv = this.level;
    for (const b of shot.balls) {
      if (!b.alive) continue;
      b.keepMesh = true;
      w.remove(b);
      this.fx.vanish(b.mesh, 0.3);
    }
    this.flushPoints();
    this.rig.setAction(null);
    const me = m.active, st = me.stats;

    // Whole storeys brought down: the more in one shot, the bigger the bonus.
    let floors = 0;
    for (const f of w.floors) {
      if (f.done) continue;
      let down = 0;
      for (const e of f.pieces) if (!e.alive || (e.rest && e.rest.y - e.p1.y > 0.6)) down++;
      if (down >= f.pieces.length * 0.6) { f.done = true; floors++; }
    }
    if (floors) {
      const bonus = floorBonus(floors) * shot.mult;
      m.award(bonus);
      shot.points += bonus;
      st.floors += floors;
      st.bestFloors = Math.max(st.bestFloors, floors);
      this.announce(t(floors > 1 ? 'floorsN' : 'floor1', { n: floors, pts: bonus }), floors > 1 ? 'big' : 'nice');
      if (floors >= 2) st.moments.push(t('momentFloors', { n: floors }));
      this.ui.bump(m.current);
    }
    // And a bonus for sheer volume.
    const tier = COMBO.find((c) => shot.blocks >= c[0]);
    if (tier) {
      const bonus = tier[1] * shot.mult;
      m.award(bonus);
      shot.points += bonus;
      this.announce(t(tier[2], { n: shot.blocks, pts: bonus }), tier[0] >= 40 ? 'big' : 'nice');
      this.ui.bump(m.current);
    }
    st.bestShot = Math.max(st.bestShot, shot.points);
    st.bestBlocks = Math.max(st.bestBlocks, shot.blocks);
    if (shot.blocks >= 60) st.moments.push(t('momentBlocks', { n: shot.blocks }));
    else if (shot.points >= 600) st.moments.push(t('momentShot', { n: shot.points }));

    // Sweep up the rubble on the ground, so what still stands is a clear
    // target for the next shot. Wreckage caught up in the building stays.
    let puffs = 0;
    for (const e of [...w.dynamic]) {
      if (!e.alive || e.kind !== 'brick' || !e.counted) continue;
      const p = e.p1;
      if (p.y > e.size + 0.3) continue;
      if (puffs++ < 14) this.fx.impact(p, 0.3, e.brick.def.dust);
      e.keepMesh = !e.batch;
      w.remove(e);
      if (!e.batch && e.mesh) this.fx.vanish(e.mesh, 0.35);
    }
    void lv;

    this.lastShot = { t: shot.t, points: shot.points, blocks: shot.blocks, floors };
    this.ui.shotResult(shot.points, shot.mult, shot.blocks);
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
    // A flattened building is replaced; the final round always gets a decent one.
    if (m.mode === 'duel') {
      const left = this.standing();
      if (left < 0.3 || (m.isFinalRound && m.current === 0 && left < 0.6)) this.advanceLevel();
    }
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

  // A sturdy crate lands in front of the level. One ordinary hit will not
  // open it, so the first shot at it may only soften it up for the other side.
  supplyDrop() {
    const w = this.world, b = this.level.bounds;
    const item = SUPPLY[Math.floor(Math.random() * SUPPLY.length)];
    const x = (Math.random() - 0.5) * b.w * 0.7;
    const z = this.level.aimZ + 2.0 + Math.random() * 1.2;
    const hit = w.physics.castRay({ x, y: 30, z }, { x: 0, y: -1, z: 0 }, 40);
    const y = hit ? 30 - hit.toi : 0;
    const c = w.chest([x, y + 2.5, z], item, { hp: 26, linDamp: 2.2 });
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
