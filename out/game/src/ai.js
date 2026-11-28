// ai.js — the CPU opponent for single-player and the attract-mode demo.
// A small state machine, not a scripted replay: it reads spacing, reacts to
// the player's state, and its mistakes are tuned per difficulty so a match
// against it feels like a sparring partner, not a wall or a punching bag.
//
// Difficulties:
//   easy   — slow reactions, walks into range, rarely blocks, no combos.
//   normal — blocks sometimes, punishes whiffs, uses specials when metered.
//   hard   — tight spacing, punishes on reaction, anti-airs, meter discipline.

import { MOVE_TABLE } from './fighters.js';

const DIFFICULTY = {
  easy:   { react: 0.55, aggression: 0.35, blockChance: 0.12, specialUse: 0.25, mistake: 0.30, walkSpeed: 0.75 },
  normal: { react: 0.32, aggression: 0.55, blockChance: 0.35, specialUse: 0.55, mistake: 0.14, walkSpeed: 0.9 },
  hard:   { react: 0.16, aggression: 0.75, blockChance: 0.6,  specialUse: 0.8,  mistake: 0.05, walkSpeed: 1.0 },
};

export class CPU {
  constructor(level = 'normal') {
    this.cfg = DIFFICULTY[level] || DIFFICULTY.normal;
    this.level = level;
    this.thinkT = 0;
    this.plan = null;      // {kind, until}
    this.planT = 0;
    this.holdDir = 0;
    this.wantBlock = false;
    this.wantCrouch = false;
    this.queued = null;    // attack key to attempt when free
    this.idleUntil = 0;
  }

  setLevel(level) {
    this.cfg = DIFFICULTY[level] || DIFFICULTY.normal;
    this.level = level;
  }

  // Decide what the CPU wants this frame. Returns an object the game loop
  // translates into movement and attacks:
  //   { move: -1|0|1, jump: bool, crouch: bool, block: bool, attack: key|null, special: bool, dash: -1|0|1 }
  update(dt, me, foe, combat, now) {
    const cfg = this.cfg;
    const out = { move: 0, jump: false, crouch: false, block: false, attack: null, special: false, dash: 0 };
    if (me.state === 'ko' || me.state === 'hit' || me.state === 'blockstun' || me.state === 'attack' || me.state === 'special') {
      return out;
    }
    this.thinkT -= dt;
    this.planT -= dt;

    const dist = Math.abs(foe.x - me.x);
    const dirTo = foe.x > me.x ? 1 : -1;
    const foeAttacking = foe.state === 'attack' || foe.state === 'special';
    const foeMove = foe.move ? MOVE_TABLE[foe.move] : null;
    const foeInStartup = foeAttacking && foe.moveT < (foeMove?.startup ?? 0);
    const foeInRange = foeAttacking && dist < (foeMove?.range ?? 0) + 40;

    // A fresh decision every reaction window.
    if (this.thinkT <= 0) {
      this.thinkT = cfg.react * (0.7 + Math.random() * 0.6);
      this.plan = null;
      this.queued = null;
      this.wantBlock = false;
      this.wantCrouch = false;

      // Mistakes: sometimes the CPU just walks the wrong way or idles.
      if (Math.random() < cfg.mistake) {
        this.plan = { kind: 'idle', until: 0.4 + Math.random() * 0.4 };
      } else if (foeAttacking && foeInRange && Math.random() < cfg.blockChance) {
        // Block the incoming strike, then punish if it whiffs.
        this.wantBlock = true;
        this.plan = { kind: 'block', until: 0.3 };
      } else if (foeAttacking && foeInStartup && dist < 140 && Math.random() < cfg.aggression) {
        // Counter-hit: strike first while they wind up.
        this.queued = Math.random() < 0.5 ? 'jab' : 'kick';
      } else if (foe.airborne && dist < 170 && Math.random() < cfg.aggression * 0.8) {
        // Anti-air: uppercut a jumping opponent.
        this.queued = 'uppercut';
      } else if (me.meter >= 50 && dist > 260 && dist < 700 && Math.random() < cfg.specialUse) {
        out.special = true;
        this.plan = { kind: 'idle', until: 0.5 };
      } else if (dist > 130) {
        // Close the gap, sometimes with a dash.
        this.plan = { kind: 'approach', until: 0.5 + Math.random() * 0.4 };
        if (dist > 420 && Math.random() < 0.3) out.dash = dirTo;
      } else if (dist <= 130) {
        // In range: pick a strike. Kicks outrange jabs; sweeps catch crouchers.
        const r = Math.random();
        if (r < cfg.aggression * 0.5) this.queued = dist > 90 ? 'kick' : 'jab';
        else if (r < cfg.aggression * 0.7) this.queued = 'lowKick';
        else if (r < cfg.aggression * 0.85) this.queued = 'sweep';
        else this.plan = { kind: 'retreat', until: 0.35 };
        // Occasionally jump in with an air kick.
        if (Math.random() < 0.12) out.jump = true;
      }
      // Back off if the foe is cornering us and we are low on health.
      if (me.health < 30 && dist < 120 && Math.random() < 0.4) {
        this.plan = { kind: 'retreat', until: 0.5 };
      }
    }

    // Execute the current plan.
    if (this.plan) {
      if (this.plan.kind === 'approach') out.move = dirTo;
      else if (this.plan.kind === 'retreat') out.move = -dirTo;
      else if (this.plan.kind === 'block') out.block = true;
      if (this.planT <= 0 && this.plan.kind !== 'idle') this.plan = null;
    }
    if (this.queued) {
      out.attack = this.queued;
      this.queued = null;
    }
    // Hold block while the opponent's active frames are out.
    if (this.wantBlock && foeAttacking && foe.moveT < (foeMove?.startup ?? 0) + (foeMove?.active ?? 0)) {
      out.block = true;
    }
    // Face the foe: movement is relative to the fighter's facing.
    out.move *= 1;
    return out;
  }
}

// A demo brain for the attract mode: two CPUs fight behind the title screen.
// Same class, lower stakes — both use 'easy' so the demo looks lively
// without one side steamrolling the other.
export function makeDemoCPU() {
  return new CPU('easy');
}
