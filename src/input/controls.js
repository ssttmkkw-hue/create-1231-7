// Input. One gesture does everything: press anywhere, pull back like a
// slingshot, let go to fire. There is no camera control to learn.
//
//   slingshot style: pull down to aim higher, pull left to aim right
//   direct style:    drag and the crosshair follows your finger's movement

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Controls {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.game = game;
    this.drag = null;
    this.keys = new Set();
    this.style = 'sling';
    try { this.style = localStorage.getItem('brickboom.aim') === 'direct' ? 'direct' : 'sling'; } catch { /* storage unavailable */ }

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e, false));
    canvas.addEventListener('pointercancel', (e) => this.up(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => this.key(e, true));
    addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => { this.keys.clear(); this.cancel(); });
  }

  setStyle(style) {
    this.style = style;
    try { localStorage.setItem('brickboom.aim', style); } catch { /* storage unavailable */ }
  }

  // Pixels of pull that cover the whole aiming range.
  ranges() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return { px: Math.min(w * 0.36, 250), py: Math.min(h * 0.27, 250) };
  }

  down(e) {
    const g = this.game;
    g.audio.unlock();
    if (g.phase !== 'aim' || this.drag) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ax: g.aim.x, ay: g.aim.y, far: false };
    g.aim.active = true;
    g.aim.pull = 0;
    this.move(e);
  }

  move(e) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const g = this.game;
    const { px, py } = this.ranges();
    const lim = g.aimLimits();
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const len = Math.hypot(dx, dy);
    if (len > 14) d.far = true;
    if (this.style === 'sling') {
      g.aim.x = clamp((-dx / px) * lim.x, -lim.x, lim.x);
      g.aim.y = clamp(lim.y0 + (dy / py) * (lim.y1 - lim.y0), lim.y0, lim.y1);
      g.aim.pull = clamp(len / py, 0, 1);
    } else {
      g.aim.x = clamp(d.ax + (dx / px) * lim.x, -lim.x, lim.x);
      g.aim.y = clamp(d.ay - (dy / py) * (lim.y1 - lim.y0), lim.y0, lim.y1);
      g.aim.pull = clamp(len / py, 0.25, 1);
    }
    // A pull that comes back to where it started is a way to cancel.
    g.aim.armed = d.far && len > 22;
  }

  cancel() {
    if (!this.drag) return;
    this.drag = null;
    this.game.aim.active = false;
    this.game.aim.armed = false;
  }

  up(e, cancelled) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const g = this.game;
    const fire = !cancelled && g.aim.armed;
    this.drag = null;
    g.aim.active = false;
    g.aim.armed = false;
    if (fire) {
      g.ui.hintDone('aim');
      g.launch();
    }
  }

  key(e, down) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const g = this.game;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (down && !e.repeat) {
      if (k >= '1' && k <= '9') g.ui.selectIndex(Number(k) - 1);
      else if (k === '0') g.ui.selectIndex(9);
      else if ((k === ' ' || k === 'Enter') && g.phase === 'aim' && !this.drag) {
        e.preventDefault();
        g.audio.unlock();
        g.ui.hintDone('aim');
        g.launch();
      }
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
    if (down) this.keys.add(k);
    else this.keys.delete(k);
  }

  update(dt) {
    const g = this.game;
    if (g.phase !== 'aim' || this.drag) return;
    const lim = g.aimLimits();
    const k = this.keys;
    const sx = (k.has('ArrowRight') || k.has('d') ? 1 : 0) - (k.has('ArrowLeft') || k.has('a') ? 1 : 0);
    const sy = (k.has('ArrowUp') || k.has('w') ? 1 : 0) - (k.has('ArrowDown') || k.has('s') ? 1 : 0);
    if (sx || sy) {
      g.aim.x = clamp(g.aim.x + sx * dt * lim.x * 0.9, -lim.x, lim.x);
      g.aim.y = clamp(g.aim.y + sy * dt * (lim.y1 - lim.y0) * 0.7, lim.y0, lim.y1);
    }
  }
}

