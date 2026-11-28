// fighters.js — the roster of Ember Clash.
// Every fighter is data: stats, palette, silhouette tags and a move table.
// Combat code reads this table, so a new fighter is a new object, not new logic.

export const FIGHTER_IDS = ['kestrel', 'granite', 'volt', 'mira'];

// Move frame data is in seconds. `range` is the reach in world pixels from the
// fighter's centre; `damage` is raw health; `meter` is meter gained on hit.
export const MOVE_TABLE = {
  jab:       { startup: 0.07, active: 0.06, recovery: 0.13, range: 74,  damage: 5,  meter: 7,  hitstop: 0.055, pushback: 60,  height: 'mid',  arc: 0.0 },
  kick:      { startup: 0.13, active: 0.07, recovery: 0.20, range: 102, damage: 9,  meter: 10, hitstop: 0.075, pushback: 130, height: 'mid',  arc: 0.0 },
  lowKick:   { startup: 0.11, active: 0.07, recovery: 0.22, range: 96,  damage: 8,  meter: 9,  hitstop: 0.070, pushback: 110, height: 'low',  arc: 0.0 },
  jumpKick:  { startup: 0.05, active: 0.20, recovery: 0.10, range: 84,  damage: 8,  meter: 9,  hitstop: 0.070, pushback: 120, height: 'mid',  arc: 0.0 },
  uppercut:  { startup: 0.16, active: 0.08, recovery: 0.26, range: 80,  damage: 12, meter: 13, hitstop: 0.095, pushback: 220, height: 'mid',  arc: -1.0, launch: true },
  sweep:     { startup: 0.15, active: 0.08, recovery: 0.30, range: 108, damage: 10, meter: 11, hitstop: 0.085, pushback: 150, height: 'low',  arc: 0.0, knockdown: true },
};

// Specials are per-fighter. `kind` selects the projectile / effect the combat
// layer spawns; `cost` is meter (0-100). Every special is a commitment: long
// startup, big payoff, punishable on whiff.
export const ROSTER = {
  kestrel: {
    id: 'kestrel',
    name: 'KESTREL',
    epithet: 'The Crimson Swift',
    quote: 'Speed is a promise the wind keeps.',
    speed: 330,        // walk px/s
    jumpVel: 980,      // px/s upward
    health: 100,
    power: 1.0,        // damage multiplier
    meterGain: 1.15,
    dashSpeed: 720,
    palette: {
      skin: '#e8b08a', cloth: '#c22e2e', clothDark: '#7d1a1a', trim: '#ffb347',
      accent: '#ff6a3d', hair: '#2b1a12', glow: '#ff8c42', boots: '#4a1f1f',
    },
    silhouette: 'slim',        // tall, narrow, scarf that streams behind
    stance: 'bounce',          // idle bob style
    special: {
      name: 'Ember Bolt', kind: 'fireball', cost: 50,
      startup: 0.22, recovery: 0.34, damage: 14, speed: 560,
      blurb: 'Hurls a burning ember that travels the whole stage.',
    },
    moves: { jab: 1.0, kick: 1.0, lowKick: 1.0, jumpKick: 1.0, uppercut: 0.9, sweep: 1.0 },
    taunt: 'Too slow.',
  },
  granite: {
    id: 'granite',
    name: 'GRANITE',
    epithet: 'The Stone Bulwark',
    quote: 'Mountains do not hurry. They arrive.',
    speed: 215,
    jumpVel: 820,
    health: 125,
    power: 1.25,
    meterGain: 0.9,
    dashSpeed: 480,
    palette: {
      skin: '#c9a184', cloth: '#2e6f6a', clothDark: '#17423f', trim: '#d8c58a',
      accent: '#7dd8c8', hair: '#3a2c22', glow: '#9be8d8', boots: '#22302e',
    },
    silhouette: 'broad',       // wide shoulders, heavy arms
    stance: 'planted',
    special: {
      name: 'Quake Slam', kind: 'shockwave', cost: 50,
      startup: 0.30, recovery: 0.40, damage: 18, speed: 420,
      blurb: 'Slams the ground; a shockwave rolls both ways along the floor.',
    },
    moves: { jab: 1.15, kick: 1.25, lowKick: 1.1, jumpKick: 1.1, uppercut: 1.35, sweep: 1.3 },
    taunt: 'Is that all?',
  },
  volt: {
    id: 'volt',
    name: 'VOLT',
    epithet: 'The Storm Dancer',
    quote: 'Catch lightning, if your hands are fast enough.',
    speed: 300,
    jumpVel: 940,
    health: 95,
    power: 1.05,
    meterGain: 1.1,
    dashSpeed: 900,
    palette: {
      skin: '#d9a06b', cloth: '#5b3fd4', clothDark: '#2f1d7d', trim: '#ffe14d',
      accent: '#b79bff', hair: '#f5f0ff', glow: '#c9b6ff', boots: '#241a4d',
    },
    silhouette: 'slim',
    stance: 'flicker',         // crackling idle, tiny teleports of the afterimage
    special: {
      name: 'Storm Dash', kind: 'dashstrike', cost: 50,
      startup: 0.12, recovery: 0.30, damage: 16, speed: 1150,
      blurb: 'Vanishes in a spark and reappears inside the opponent with a strike.',
    },
    moves: { jab: 0.95, kick: 1.05, lowKick: 0.95, jumpKick: 1.0, uppercut: 1.1, sweep: 0.95 },
    taunt: 'Blink and miss me.',
  },
  mira: {
    id: 'mira',
    name: 'MIRA',
    epithet: 'The Frost Duelist',
    quote: 'Winter does not argue. It simply stays.',
    speed: 295,
    jumpVel: 960,
    health: 100,
    power: 1.0,
    meterGain: 1.1,
    dashSpeed: 680,
    palette: {
      skin: '#f0d3c0', cloth: '#3d7ea6', clothDark: '#1d4a66', trim: '#dff4ff',
      accent: '#8fd8ff', hair: '#1c2733', glow: '#aee6ff', boots: '#16303f',
    },
    silhouette: 'balanced',
    stance: 'glide',
    special: {
      name: 'Frost Shard', kind: 'iceshard', cost: 50,
      startup: 0.18, recovery: 0.30, damage: 12, speed: 780,
      blurb: 'A piercing shard of ice that chills the foe, slowing their next move.',
    },
    moves: { jab: 1.0, kick: 1.0, lowKick: 1.05, jumpKick: 1.0, uppercut: 1.0, sweep: 1.05 },
    taunt: 'Stay cold.',
  },
};

// The two stages. `floor` is the ground line in world pixels; `hazard` is
// flavour text shown on the versus screen.
export const STAGES = [
  {
    id: 'dojo',
    name: 'Ember Dojo',
    sub: 'Sunset over the old training hall',
    sky: ['#2b1030', '#7a2d1e', '#e07b39'],
    sun: { x: 0.72, y: 0.30, r: 64, color: '#ffd9a0' },
    floor: 620,
    accent: '#ff8c42',
  },
  {
    id: 'rooftop',
    name: 'Neon Rooftop',
    sub: 'Rain on the city, lights below',
    sky: ['#0a0e24', '#1b2350', '#3a2a6e'],
    sun: { x: 0.24, y: 0.22, r: 42, color: '#e8ecff' },
    floor: 620,
    accent: '#7dd8ff',
  },
];

// A fresh fighter runtime state. Positions are world coordinates; the stage
// floor is y = 620 and the playfield spans x in [70, 1210].
export function makeFighterState(def, side, x) {
  return {
    def,
    side,                    // -1 faces right (P1), +1 faces left (P2)
    x, y: STAGES[0].floor,   // feet position
    vx: 0, vy: 0,
    facing: side === -1 ? 1 : -1,
    health: def.health,
    maxHealth: def.health,
    meter: 0,
    roundsWon: 0,
    state: 'idle',           // idle|walk|jump|attack|block|hit|blockstun|ko|win|dash|special|taunt
    stateT: 0,               // time in current state
    move: null,              // active move key
    moveT: 0,                // time inside the move
    moveHasHit: false,
    attackId: 0,             // increments per attack, so one swing hits once
    blocking: false,
    crouching: false,
    airborne: false,
    hitstun: 0,
    blockstun: 0,
    freeze: 0,               // hitstop timer (self)
    combo: 0,                // consecutive hits landed by this fighter
    comboTimer: 0,
    chill: 0,                // seconds of slow (Mira's shard)
    invuln: 0,               // brief spawn protection after a round starts
    flash: 0,                // white hit flash timer
    dashDir: 0,
    dashT: 0,
    lastTap: { dir: 0, t: -9 },
    walkPhase: 0,
    idlePhase: Math.random() * 6.28,
  };
}

// Damage of a move for a fighter, with counter-hit and power applied.
export function moveDamage(fighter, moveKey, counter) {
  const base = MOVE_TABLE[moveKey];
  const mult = fighter.def.moves[moveKey] ?? 1;
  let dmg = base.damage * fighter.def.power * mult;
  if (counter) dmg *= 1.25;
  return Math.round(dmg);
}

export function specialCost(fighter) {
  return fighter.def.special.cost;
}
