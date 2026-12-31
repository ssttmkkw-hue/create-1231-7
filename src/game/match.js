// Match state: players, rounds, scores and ball inventories. This module has
// no rendering or physics in it, and a shot is a plain ShotCommand object, so
// the same state could later be driven over a network.

export const MODES = {
  duel: { rounds: 6 },
  practice: {},
};

export const PLAYER_COLORS = ['#ff7a59', '#3fa9f5'];
export const FINAL_MULT = 2;

/**
 * @typedef {Object} ShotCommand
 * @property {string} ball  ball id from BALLS
 * @property {number} x     aim point across the level (metres)
 * @property {number} y     aim point height (metres)
 */

function newStats() {
  return {
    shots: 0, bestShot: 0, smashed: 0, bestSmash: 0, vaults: 0, steals: 0, chips: 0, items: 0, treasures: 0, blasts: 0, moments: [],
  };
}

export class Match {
  constructor({ mode, levelId, names }) {
    this.mode = mode;
    this.levelId = levelId;
    this.rounds = mode === 'duel' ? MODES.duel.rounds : Infinity;
    this.turn = 0;
    this.current = 0;
    this.over = false;
    this.players = [0, 1].map((i) => ({
      index: i,
      name: names?.[i] || '',
      color: PLAYER_COLORS[i],
      score: 0,
      inventory: mode === 'practice' ? {} : { heavy: 1, split: 1 },
      stats: newStats(),
    }));
  }

  get active() {
    return this.players[this.current];
  }

  get other() {
    return this.players[1 - this.current];
  }

  // Rounds count from 1; each round is one shot per player.
  get round() {
    return Math.floor(this.turn / 2) + 1;
  }

  get isFinalRound() {
    return this.mode === 'duel' && this.round >= this.rounds;
  }

  // Points scored in the final round count double.
  get roundMult() {
    return this.isFinalRound ? FINAL_MULT : 1;
  }

  shotsLeft(i) {
    if (this.mode !== 'duel') return Infinity;
    const taken = Math.floor((this.turn + (i === 0 ? 1 : 0)) / 2);
    return this.rounds - taken;
  }

  ballCount(type, i = this.current) {
    if (type === 'classic' || this.mode === 'practice') return Infinity;
    return this.players[i].inventory[type] ?? 0;
  }

  consume(type) {
    if (type === 'classic' || this.mode === 'practice') return;
    const inv = this.active.inventory;
    inv[type] = Math.max(0, (inv[type] ?? 0) - 1);
  }

  grantBall(type, i = this.current) {
    const inv = this.players[i].inventory;
    inv[type] = (inv[type] ?? 0) + 1;
    this.players[i].stats.items++;
  }

  award(points, i = this.current) {
    this.players[i].score += points;
  }

  // The player who is behind, or null when level.
  trailing() {
    const [a, b] = this.players;
    return a.score === b.score ? null : a.score < b.score ? a : b;
  }

  // Called once a shot has fully played out. Returns true when the match ends.
  endShot() {
    this.active.stats.shots++;
    this.turn++;
    // Remember who led going into the final round, for the summary.
    if (this.mode === 'duel' && this.turn === (this.rounds - 1) * 2) this.leaderBeforeFinal = this.winner()?.index ?? -1;
    this.current = this.turn % 2;
    if (this.mode === 'duel' && this.turn >= this.rounds * 2) this.over = true;
    return this.over;
  }

  winner() {
    const [a, b] = this.players;
    return a.score === b.score ? null : a.score > b.score ? a : b;
  }

  toJSON() {
    return {
      mode: this.mode, levelId: this.levelId, turn: this.turn, current: this.current, over: this.over,
      players: this.players.map((p) => ({ name: p.name, score: p.score, inventory: { ...p.inventory } })),
    };
  }
}

// Titles for the end screen, as i18n keys plus a value. Both players always
// get at least one.
export function awardTitles(match) {
  const [a, b] = match.players;
  const titles = [[], []];
  const give = (key, title, min = 1) => {
    const va = a.stats[key], vb = b.stats[key];
    if (Math.max(va, vb) < min) return;
    if (va >= vb) titles[0].push({ title, v: va });
    if (vb >= va) titles[1].push({ title, v: vb });
  };
  give('bestSmash', 'wrecker', 8);
  give('vaults', 'cracker');
  give('steals', 'thief');
  give('chips', 'opener', 2);
  give('bestShot', 'bigshot', 100);
  give('items', 'collector', 2);
  give('blasts', 'bomber', 2);
  for (const i of [0, 1]) {
    if (!titles[i].length) titles[i].push({ title: 'sport', v: match.players[i].stats.smashed });
  }
  return titles;
}
