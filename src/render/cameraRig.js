// A fixed camera behind the launcher. It is framed once per level so that the
// whole structure and the slingshot fit between the HUD and the ball tray on
// any screen shape; during a shot it only leans gently towards the action.
import * as THREE from 'three';
import { FIELD } from '../game/world.js';

const _t = new THREE.Vector3();
const _o = new THREE.Vector3();

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.basePos = new THREE.Vector3(0, 8, 30);
    this.baseLook = new THREE.Vector3(0, 4, 0);
    this.pos = this.basePos.clone();
    this.look = this.baseLook.clone();
    this.action = null;
    this.actionW = 0;
    this.trauma = 0;
    this.shakeEnabled = true;
    this.bounds = { w: 12, h: 8, d: 6 };
    this.margins = { top: 0.2, bottom: 0.36 };
    this.time = 0;
  }

  // Fraction of the screen height covered by HUD at the top and bottom.
  setMargins(top, bottom) {
    this.margins = { top, bottom };
  }

  // Finds the closest camera position from which the level fits the screen.
  frame(bounds = this.bounds, snap = true) {
    this.bounds = bounds;
    const cam = this.camera;
    const el = 0.2;
    const look = new THREE.Vector3(0, bounds.h * 0.42, 0);
    const hw = bounds.w / 2 + 0.6, front = bounds.d / 2;
    const pts = [
      [-hw, 0, front], [hw, 0, front], [-hw, bounds.h + 0.8, front], [hw, bounds.h + 0.8, front],
      [-hw, bounds.h + 0.8, -front], [hw, bounds.h + 0.8, -front],
      [-1.3, 0, FIELD.launchZ + 1.2], [1.3, 0, FIELD.launchZ + 1.2], [0, FIELD.launchY + 1.0, FIELD.launchZ],
    ];
    const yTop = 1 - 2 * this.margins.top, yBot = -1 + 2 * this.margins.bottom;
    // Walk the camera back until some height of the look-at point puts every
    // corner of the level, and the slingshot, between the HUD and the tray.
    let D = FIELD.launchZ + 4;
    search: for (; D < 90; D += 0.5) {
      for (let ly = bounds.h * 0.7; ly >= -3; ly -= 0.25) {
        look.set(0, ly, 0);
        cam.position.set(0, bounds.h * 0.42 + Math.sin(el) * D, Math.cos(el) * D);
        cam.lookAt(look);
        cam.updateMatrixWorld();
        let ok = true;
        for (const p of pts) {
          _t.set(p[0], p[1], p[2]).project(cam);
          if (Math.abs(_t.x) > 0.97 || _t.y > yTop || _t.y < yBot) { ok = false; break; }
        }
        if (ok) break search;
      }
    }
    look.y = Math.max(look.y, -3);
    this.basePos.set(0, bounds.h * 0.42 + Math.sin(el) * D, Math.cos(el) * D);
    this.baseLook.copy(look);
    if (snap) {
      this.pos.copy(this.basePos);
      this.look.copy(this.baseLook);
    }
  }

  shake(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  // Lean towards a point of interest (or back to the aim view with null).
  setAction(point, weight = 0.25) {
    if (!point) { this.action = null; return; }
    this.action = (this.action ?? new THREE.Vector3()).copy(point);
    this.actionW = weight;
  }

  update(dt) {
    this.time += dt;
    const k = 1 - Math.exp(-dt * 3.2);
    const look = _t.copy(this.baseLook);
    const pos = _o.copy(this.basePos);
    if (this.action) {
      look.lerp(this.action, this.actionW);
      // Push in a little, along the view direction.
      pos.lerp(this.action, this.actionW * 0.35);
    }
    this.pos.lerp(pos, k);
    this.look.lerp(look, k);
    this.camera.position.copy(this.pos);
    if (this.trauma > 0 && this.shakeEnabled) {
      const s = this.trauma * this.trauma * 0.7;
      this.camera.position.x += Math.sin(this.time * 71) * s;
      this.camera.position.y += Math.sin(this.time * 93 + 1.3) * s;
    }
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.camera.lookAt(this.look);
  }
}
