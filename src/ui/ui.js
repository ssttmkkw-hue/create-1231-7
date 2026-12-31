// DOM interface: title screen, HUD, health labels, announcements, settings and
// the match summary.
import * as THREE from 'three';
import { BALLS, BALL_ORDER, ballChip } from '../game/balls.js';
import { MODES, FINAL_MULT } from '../game/match.js';
import { LEVELS } from '../game/levels/index.js';
import { t, getLang, setLang, applyStatic } from '../i18n.js';

const $ = (id) => document.getElementById(id);
const _p = new THREE.Vector3();

const ICONS = {
  wall: '<path d="M4 14h18v8H4zM26 14h18v8H26zM4 26h8v8H4zM16 26h16v8H16zM36 26h8v8h-8zM4 38h18v6H4zM26 38h18v6H26z"/><path d="M4 4h6v6H4zM16 4h6v6h-6zM28 4h6v6h-6zM40 4h4v6h-4z"/>',
  tower: '<path d="M14 44V6h20v38zM18 10v6h5v-6zm7 0v6h5v-6zM18 20v6h5v-6zm7 0v6h5v-6zM18 30v6h5v-6zm7 0v6h5v-6z" fill-rule="evenodd"/>',
  fort: '<path d="M4 44V18h6v-6h4v6h6v-6h4v6h4v-6h4v6h6v-6h4v6h2v26H30V32a6 6 0 0 0-12 0v12z"/>',
  pyramid: '<path d="M24 4l22 40H2z"/>',
};

export class UI {
  constructor() {
    this.game = null;
    this.choice = { mode: 'duel', level: LEVELS[0].id };
    this.shown = [0, 0];
    this.bannerQueue = [];
    this.bannerBusy = 0;
    this.hints = { aim: false };
    this.trayOrder = [];
    this.labelEls = new Map();
    try {
      const s = JSON.parse(localStorage.getItem('brickboom.menu') ?? '{}');
      if (MODES[s.mode]) this.choice.mode = s.mode;
      if (LEVELS.some((a) => a.id === s.level)) this.choice.level = s.level;
      if (s.names) { $('name-0').value = s.names[0] ?? ''; $('name-1').value = s.names[1] ?? ''; }
    } catch { /* storage unavailable */ }
    applyStatic();
  }

  bind(game, stage, audio) {
    this.game = game;
    this.stage = stage;
    this.audio = audio;

    const modes = $('mode-list');
    for (const id of Object.keys(MODES)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mode';
      b.setAttribute('role', 'radio');
      b.dataset.id = id;
      b.onclick = () => { audio.unlock(); audio.click(); this.choice.mode = id; this.refreshMenu(); };
      modes.append(b);
    }
    const levels = $('level-list');
    for (const a of LEVELS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'arena';
      b.setAttribute('role', 'radio');
      b.dataset.id = a.id;
      b.style.background = `linear-gradient(150deg, ${a.card[0]}, ${a.card[1]})`;
      b.onclick = () => {
        audio.unlock();
        audio.click();
        if (this.choice.level !== a.id) {
          this.choice.level = a.id;
          game.loadLevel(a.id);
          game.showMenuBackdrop();
        }
        this.refreshMenu();
      };
      levels.append(b);
    }

    $('play').onclick = () => { audio.unlock(); audio.click(); this.startFromMenu(); };
    const toggleLang = () => { audio.click(); setLang(getLang() === 'zh' ? 'en' : 'zh'); this.relabel(); };
    $('btn-lang').onclick = toggleLang;
    $('btn-lang2').onclick = toggleLang;
    $('btn-settings').onclick = () => { audio.click(); $('settings').hidden = false; };
    $('btn-close-settings').onclick = () => { audio.click(); $('settings').hidden = true; };
    $('btn-help').onclick = () => { audio.click(); $('help').hidden = false; };
    $('btn-close-help').onclick = () => { audio.click(); $('help').hidden = true; };
    $('btn-quit').onclick = () => { $('settings').hidden = true; this.toMenu(); };
    $('btn-reset').onclick = () => { audio.click(); game.resetLevel(); };
    $('btn-level').onclick = () => {
      audio.click();
      const i = LEVELS.findIndex((a) => a.id === game.level.id);
      game.switchLevel(LEVELS[(i + 1) % LEVELS.length].id);
    };
    $('btn-again').onclick = () => { $('summary').hidden = true; this.startFromMenu(); };
    $('btn-menu').onclick = () => { $('summary').hidden = true; this.toMenu(); };
    for (const id of ['settings', 'help']) {
      $(id).addEventListener('pointerdown', (e) => { if (e.target === $(id)) $(id).hidden = true; });
    }

    $('vol-sfx').value = Math.round(audio.sfxVolume * 100);
    $('vol-music').value = Math.round(audio.musicVolume * 100);
    const vol = () => audio.setVolumes($('vol-sfx').value / 100, $('vol-music').value / 100);
    $('vol-sfx').oninput = vol;
    $('vol-music').oninput = vol;
    $('vol-sfx').onchange = () => { audio.unlock(); audio.collect(0); };
    $('quality').value = stage.quality;
    $('quality').onchange = () => { stage.autoDowngrade = false; stage.setQuality($('quality').value); };
    stage.onQualityChange = (q, auto) => {
      $('quality').value = q;
      if (auto) this.toast(t('lowered'));
    };
    $('opt-slowmo').onchange = () => { game.settings.slowmo = $('opt-slowmo').checked; };
    $('opt-shake').onchange = () => { game.settings.shake = $('opt-shake').checked; };
    $('aim-style').value = game.controls.style;
    $('aim-style').onchange = () => game.controls.setStyle($('aim-style').value);
    addEventListener('resize', () => game.frameCamera(false));
    this.refreshMenu();
  }

  // Re-applies every piece of text after a language switch.
  relabel() {
    this.refreshMenu();
    const g = this.game;
    if (g.match) {
      $('status-title').textContent = t(`level.${g.level.id}`);
      this.status(g.match);
      this.tray(g.match, g.ballType);
    }
  }

  refreshMenu() {
    for (const b of $('mode-list').children) {
      b.setAttribute('aria-checked', b.dataset.id === this.choice.mode);
      b.innerHTML = `<b>${t(`mode.${b.dataset.id}`)}</b><small>${t(`mode.${b.dataset.id}.blurb`)}</small>`;
    }
    for (const b of $('level-list').children) {
      b.setAttribute('aria-checked', b.dataset.id === this.choice.level);
      const lv = LEVELS.find((a) => a.id === b.dataset.id);
      b.innerHTML = `<svg viewBox="0 0 48 48" fill="rgba(255,255,255,0.9)" aria-hidden="true">${ICONS[lv.icon]}</svg><b>${t(`level.${lv.id}`)}</b>`;
    }
    $('level-blurb').textContent = t(`level.${this.choice.level}.blurb`);
  }

  showMenu() {
    $('menu').hidden = false;
    $('hud').hidden = true;
    $('summary').hidden = true;
    this.clearLabels();
    if (this.game.level?.id !== this.choice.level) this.game.loadLevel(this.choice.level);
    this.game.showMenuBackdrop();
    this.game.frameCamera();
    this.refreshMenu();
  }

  toMenu() {
    this.game.quitToMenu();
    this.showMenu();
  }

  startFromMenu() {
    const names = [$('name-0').value.trim(), $('name-1').value.trim()];
    try {
      localStorage.setItem('brickboom.menu', JSON.stringify({ ...this.choice, names }));
    } catch { /* storage unavailable */ }
    $('menu').hidden = true;
    this.game.startMatch({ mode: this.choice.mode, levelId: this.choice.level, names });
  }

  // Share of the screen height covered by the HUD, for framing the camera.
  margins() {
    const h = innerHeight || 800;
    const hud = !$('hud').hidden;
    const top = hud ? $('topbar').getBoundingClientRect().bottom : 90;
    const bottom = hud ? h - $('bottom').getBoundingClientRect().top : 150;
    return { top: Math.min(0.3, (top + 14) / h), bottom: Math.min(0.4, (Math.max(bottom, 120) + 10) / h) };
  }

  // --- HUD ----------------------------------------------------------------

  startMatch(match, level) {
    $('hud').hidden = false;
    $('hud').classList.remove('flight');
    this.shown = [match.players[0].score, match.players[1].score];
    for (const i of [0, 1]) {
      $(`card-${i}`).querySelector('.pname').textContent = match.players[i].name;
      $(`card-${i}`).querySelector('.pscore').textContent = match.players[i].score;
    }
    $('status-title').textContent = t(`level.${level.id}`);
    const practice = match.mode === 'practice';
    $('btn-reset').hidden = !practice;
    $('btn-level').hidden = !practice;
    $('banner').replaceChildren();
    this.bannerQueue = [];
    this.clearLabels();
    this.tray(match, this.game.ballType);
    this.status(match);
    if (!this.hints.aim) this.hint(t('hintAim'));
  }

  status(match) {
    const sub = $('status-sub');
    if (match.mode === 'duel') {
      sub.textContent = match.isFinalRound && !match.over ? t('finalBadge') : t('round', { r: Math.min(match.round, match.rounds), n: match.rounds });
      sub.classList.toggle('final', match.isFinalRound && !match.over);
    } else {
      sub.textContent = t('practiceBadge');
      sub.classList.remove('final');
    }
    for (const i of [0, 1]) {
      const card = $(`card-${i}`);
      card.classList.toggle('active', match.current === i && !match.over);
      const el = card.querySelector('.pshots');
      el.textContent = match.mode === 'duel' ? t('shotsLeft', { n: match.shotsLeft(i) }) : t('freePlay');
    }
  }

  turn(match, first = false) {
    $('hud').classList.remove('flight');
    $('combo').classList.remove('on');
    this.status(match);
    this.tray(match, this.game.ballType);
    const p = match.active;
    const el = document.createElement('div');
    el.className = `t p${p.index}`;
    el.textContent = t(first ? 'goesFirst' : 'yourTurn', { name: p.name });
    $('turncard').replaceChildren(el);
    el.addEventListener('animationend', () => el.remove());
  }

  flight() {
    $('hud').classList.add('flight');
    $('hint').textContent = '';
  }

  // Builds the row of ball chips. flash: a ball id to animate as newly won.
  tray(match, selected, flash) {
    const tray = $('tray');
    const have = BALL_ORDER.filter((b) => match.ballCount(b) > 0);
    this.trayOrder = have;
    tray.replaceChildren(...have.map((id) => {
      const n = match.ballCount(id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ballchip${flash === id ? ' new' : ''}`;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', id === selected);
      b.innerHTML = `<span class="sw" style="background-image:url(${ballChip(id)})"></span>${t(`ball.${id}`)}${Number.isFinite(n) ? `<span class="n">${n}</span>` : ''}`;
      b.onclick = () => this.game.selectBall(id);
      return b;
    }));
    $('ballinfo').innerHTML = `<b>${t(`ball.${selected}`)}</b> ${t(`ball.${selected}.hint`)}`;
    tray.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    void BALLS;
  }

  selectIndex(i) {
    const id = this.trayOrder[i];
    if (id) this.game.selectBall(id);
  }

  hint(text) {
    $('hint').textContent = text;
  }

  hintDone(key) {
    if (this.hints[key]) return;
    this.hints[key] = true;
    $('hint').textContent = '';
  }

  // Screen-space centre of a player's score card, in normalised device coords.
  cardNDC(i) {
    const r = $(`card-${i}`).getBoundingClientRect();
    return { x: ((r.left + r.width / 2) / innerWidth) * 2 - 1, y: -(((r.top + r.height * 0.6) / innerHeight) * 2 - 1) };
  }

  bump(i) {
    const c = $(`card-${i}`);
    c.classList.remove('bump');
    void c.offsetWidth;
    c.classList.add('bump');
  }

  floatAt(pos, text, cls, stage) {
    _p.copy(pos).project(stage.camera);
    if (_p.z > 1) return;
    const el = document.createElement('div');
    el.className = `float ${cls ?? ''}`;
    el.textContent = text;
    const jitter = () => (Math.random() - 0.5) * 30;
    const x = Math.max(40, Math.min(innerWidth - 40, (_p.x * 0.5 + 0.5) * innerWidth + jitter()));
    el.style.left = `${x}px`;
    el.style.top = `${(-_p.y * 0.5 + 0.5) * innerHeight + jitter()}px`;
    const box = $('floats');
    if (box.childElementCount > 30) box.firstElementChild.remove();
    box.append(el);
    el.addEventListener('animationend', () => el.remove());
  }

  banner(text, tone = 'small') {
    if (this.bannerQueue.some((b) => b.text === text) || (this.lastBanner === text && this.bannerBusy > 0.6)) return;
    if (this.bannerQueue.length >= 3) {
      const drop = this.bannerQueue.findIndex((b) => b.tone === 'small');
      if (drop >= 0) this.bannerQueue.splice(drop, 1);
      else if (tone !== 'big') return;
    }
    this.bannerQueue.push({ text, tone });
  }

  shotResult(points, mult) {
    if (points > 0) this.banner(t(mult > 1 ? 'shotDouble' : 'shotPoints', { n: points }), 'small');
  }

  toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('on'), 2200);
  }

  // --- health labels over vaults and armoured crates ----------------------

  clearLabels() {
    for (const el of this.labelEls.values()) el.remove();
    this.labelEls.clear();
  }

  labelPulse(ent) {
    const el = this.labelEls.get(ent.id);
    if (!el) return;
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  }

  updateLabels(game) {
    const list = game.world?.labelled ?? [];
    const seen = new Set();
    const show = game.match && game.phase !== 'menu';
    if (show) {
      for (const e of list) {
        if (!e.alive) continue;
        const h = e.vault ?? e.armor;
        seen.add(e.id);
        let el = this.labelEls.get(e.id);
        if (!el) {
          el = document.createElement('div');
          el.className = `hp ${e.vault?.tier ?? 'crateh'}`;
          $('labels').append(el);
          this.labelEls.set(e.id, el);
          el.dataset.hp = '';
        }
        if (el.dataset.hp !== String(h.hp)) {
          el.dataset.hp = String(h.hp);
          el.innerHTML = `<i></i>`.repeat(h.hp) + `<i class="off"></i>`.repeat(h.max - h.hp);
        }
        const m = e.mesh.position;
        _p.set(m.x, m.y + (h.size ?? 0.8) * 0.5 + 0.75, m.z).project(game.stage.camera);
        el.style.transform = `translate(-50%, -50%) translate(${((_p.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-_p.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px)`;
        el.style.display = _p.z > 1 ? 'none' : '';
      }
    }
    for (const [id, el] of this.labelEls) {
      if (!seen.has(id)) { el.remove(); this.labelEls.delete(id); }
    }
  }

  summary(match, titles, level) {
    $('hud').classList.remove('flight');
    $('combo').classList.remove('on');
    this.status(match);
    this.tray(match, 'classic');
    const [a, b] = match.players;
    const w = match.winner();
    let title, sub;
    if (w) {
      const lose = w === a ? b : a;
      const gap = Math.abs(a.score - b.score);
      title = t('wins', { name: w.name });
      sub = gap <= 60 ? t('close', { n: gap }) : match.leaderBeforeFinal === lose.index ? t('comeback', { name: w.name }) : t('solid', { name: w.name });
    } else {
      title = t('tie');
      sub = t('tieSub');
    }
    $('sum-eyebrow').textContent = t('sumDuel', { level: t(`level.${level.id}`) });
    $('sum-title').textContent = title;
    $('sum-sub').textContent = sub;
    $('sum-players').replaceChildren(...match.players.map((p, i) => {
      const el = document.createElement('div');
      el.className = `sum-player p${i}`;
      const who = document.createElement('div');
      who.className = 'who';
      const nm = document.createElement('b');
      nm.textContent = p.name;
      const sc = document.createElement('span');
      sc.textContent = p.score;
      who.append(nm, sc);
      el.append(who);
      for (const tt of titles[i].slice(0, 3)) {
        const badge = document.createElement('div');
        badge.className = 'title-badge';
        const tb = document.createElement('b');
        tb.textContent = t(`title.${tt.title}`);
        const ts = document.createElement('small');
        ts.textContent = t(`title.${tt.title}.d`, { v: tt.v });
        badge.append(tb, ts);
        el.append(badge);
      }
      return el;
    }));
    const moments = match.players.flatMap((p) => p.stats.moments.slice(-2).map((m) => `${p.name} ${m}`));
    $('sum-moments').textContent = moments.length ? t('moments') + moments.join(' · ') : '';
    setTimeout(() => { $('summary').hidden = false; }, 1300);
  }

  // Called every frame by the game loop.
  frame(dt, game) {
    this.updateLabels(game);
    const m = game.match;
    if (!m) return;
    for (const i of [0, 1]) {
      const target = m.players[i].score;
      if (this.shown[i] !== target) {
        const d = target - this.shown[i];
        this.shown[i] += Math.sign(d) * Math.max(1, Math.ceil(Math.abs(d) * dt * 7));
        if (Math.sign(target - this.shown[i]) !== Math.sign(d)) this.shown[i] = target;
        $(`card-${i}`).querySelector('.pscore').textContent = this.shown[i];
      }
    }
    // Live wrecking counter while a shot plays out.
    const shot = game.shot;
    const combo = $('combo');
    if (shot && game.phase === 'flight' && shot.smashed >= 3) {
      if (this.comboN !== shot.smashed) {
        this.comboN = shot.smashed;
        combo.firstElementChild.textContent = `×${shot.smashed}`;
        combo.lastElementChild.textContent = `+${shot.points}`;
        combo.classList.add('on');
        combo.classList.remove('pop');
        void combo.offsetWidth;
        combo.classList.add('pop');
      }
    } else if (game.phase !== 'resolve') {
      combo.classList.remove('on');
      this.comboN = 0;
    }
    if (game.phase === 'aim') {
      const want = game.aim.active ? t('hintCancel') : this.hints.aim ? '' : t('hintAim');
      if ($('hint').textContent !== want) $('hint').textContent = want;
    }

    this.bannerBusy -= dt;
    if (this.bannerBusy <= 0 && this.bannerQueue.length) {
      const b = this.bannerQueue.shift();
      const el = document.createElement('div');
      el.className = `b ${b.tone}`;
      el.textContent = b.text;
      $('banner').append(el);
      el.addEventListener('animationend', () => el.remove());
      this.lastBanner = b.text;
      this.bannerBusy = b.tone === 'small' ? 0.75 : 1.15;
    }
  }
}

export { FINAL_MULT };
