// combat.js — the fighting itself: movement, hit resolution, projectiles,
// particles and the juice (hitstop, shake, damage numbers, combos).
// Everything here is pure game logic over the fighter states in fighters.js.

import { MOVE_TABLE, moveDamage } from './fighters.js';

export const WORLD = {
  left: 70,
  right: 1210,
  floor: 620,
  gravity: 2600,
};

export const ROUND_TIME = 60;

// A projectile in flight: fireball, ice shard, shockwave, dash strike.
export class Projectile {
  constructor(owner, kind, x, y, dir, speed, damage) {
    this.owner = owner;
    this.kind = kind;
    this.x = x;
    this.y = y;
    this.dir = dir;
    this.speed = speed;
    this.damage = damage;
    this.r = kind === 'shockwave' ? 26 : 16;
    this.life = 2.2;
    this.t = 0;
    this.dead = false;
  }

  update(dt) {
    this.t += dt;
    this.life -= dt;
    this.x += this.dir * this.speed * dt;
    if (this.kind === 'shockwave') this.y = WORLD.floor - 14 + Math.sin(this.t * 18) * 3;
    if (this.x < 20 || this.x > 1260 || this.life <= 0) this.dead = true;
  }
}

// A floating damage number / callout ("COUNTER!", "12", "CHIP").
export class FloatText {
  constructor(x, y, text, color, size = 26) {
    this.x = x; this.y = y; this.text = text; this.color = color;
    this.size = size; this.t = 0; this.life = 0.9;
  }
  update(dt) { this.t += dt; this.y -= 46 * dt; }
  get dead() { return this.t >= this.life; }
}

// One particle of a burst: sparks, embers, ice shards, dust.
export class Particle {
  constructor(x, y, vx, vy, life, size, color, grav = 0) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.life = life; this.maxLife = life; this.size = size;
    this.color = color; this.grav = grav;
  }
  update(dt) {
    this.vy += this.grav * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.life -= dt;
  }
  get dead() { return this.life <= 0; }
}

export class Combat {
  constructor(onEvent) {
    this.onEvent = onEvent; // (name, payload) — sound + announcement hooks
    this.projectiles = [];
    this.particles = [];
    this.texts = [];
    this.sparks = []; // {x, y, t, kind}
    this.hitstop = 0; // global freeze timer
    this.shake = 0;   // screen shake magnitude
    this.shakeT = 0;
  }

  reset() {
    this.projectiles = [];
    this.particles = [];
    this.texts = [];
    this.sparks = [];
    this.hitstop = 0;
    this.shake = 0;
  }

  // --- geometry helpers ---------------------------------------------------

  bodyBox(f) {
    const w = f.def.silhouette === 'broad' ? 62 : 48;
    const h = f.crouching ? 96 : 150;
    return { x: f.x - w / 2, y: f.y - h, w, h };
  }

  // The attack's reach box while it is in its active frames.
  attackBox(f) {
    const mv = MOVE_TABLE[f.move];
    if (!mv || f.moveT < mv.startup || f.moveT > mv.startup + mv.active) return null;
    const reach = mv.range * (f.def.moves[f.move] ?? 1) * 0.9 + 20;
    const yTop = f.move === 'lowKick' || f.move === 'sweep' ? f.y - 46 : f.y - 118;
    const yBot = f.move === 'lowKick' || f.move === 'sweep' ? f.y - 6 : f.y - 52;
    return {
      x: f.facing === 1 ? f.x : f.x - reach,
      y: yTop,
      w: reach,
      h: yBot - yTop,
      height: mv.height,
    };
  }

  boxesOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  // --- starting an attack ---------------------------------------------------

  tryAttack(f, moveKey, sfx) {
    if (f.state === 'ko' || f.state === 'hit' || f.state === 'blockstun') return false;
    if (f.state === 'attack' || f.state === 'special') return false;
    if (f.airborne && moveKey !== 'jumpKick') return false;
    if (!f.airborne && moveKey === 'jumpKick') return false;
    f.state = 'attack';
    f.stateT = 0;
    f.move = moveKey;
    f.moveT = 0;
    f.moveHasHit = false;
    f.attackId++;
    f.vx = 0;
    if (sfx) sfx();
    return true;
  }

  trySpecial(f, sfx) {
    if (f.state === 'ko' || f.state === 'hit' || f.state === 'blockstun') return false;
    if (f.state === 'attack' || f.state === 'special') return false;
    if (f.meter < f.def.special.cost) {
      this.texts.push(new FloatText(f.x, f.y - 190, 'NEED METER', '#9fb4c8', 18));
      return false;
    }
    f.meter -= f.def.special.cost;
    f.state = 'special';
    f.stateT = 0;
    f.move = 'special';
    f.moveT = 0;
    f.moveHasHit = false;
    f.attackId++;
    f.vx = 0;
    if (sfx) sfx();
    return true;
  }

  // Spawn the special's effect once its startup completes.
  fireSpecial(f) {
    const sp = f.def.special;
    const dir = f.facing;
    if (sp.kind === 'fireball' || sp.kind === 'iceshard') {
      const y = f.y - 108;
      this.projectiles.push(new Projectile(f, sp.kind, f.x + dir * 52, y, dir, sp.speed, sp.damage));
      this.burst(f.x + dir * 60, y, 10, sp.kind === 'fireball' ? '#ff6a3d' : '#8fd8ff', 160);
    } else if (sp.kind === 'shockwave') {
      this.projectiles.push(new Projectile(f, 'shockwave', f.x + dir * 60, WORLD.floor - 14, dir, sp.speed, sp.damage));
      this.projectiles.push(new Projectile(f, 'shockwave', f.x - dir * 60, WORLD.floor - 14, -dir, sp.speed, sp.damage));
      this.shake = Math.max(this.shake, 10);
      this.burst(f.x, WORLD.floor - 10, 16, '#9be8d8', 220);
    } else if (sp.kind === 'dashstrike') {
      // Volt blinks forward through the air; the strike lands on arrival.
      const target = f.x + dir * 340;
      this.burst(f.x, f.y - 90, 14, '#ffe14d', 260);
      f.x = Math.max(WORLD.left + 30, Math.min(WORLD.right - 30, target));
      f.dashStrike = { t: 0, hit: false };
      this.burst(f.x, f.y - 90, 14, '#b79bff', 260);
      this.onEvent('zap', {});
    }
  }

  burst(x, y, n, color, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      this.particles.push(new Particle(
        x, y, Math.cos(a) * v, Math.sin(a) * v - 60,
        0.35 + Math.random() * 0.4, 2 + Math.random() * 3.5, color, 500,
      ));
    }
  }

  dust(x, y, n = 6) {
    for (let i = 0; i < n; i++) {
      this.particles.push(new Particle(
        x + (Math.random() - 0.5) * 30, y - 2,
        (Math.random() - 0.5) * 120, -20 - Math.random() * 50,
        0.4 + Math.random() * 0.3, 2 + Math.random() * 3, '#cbb59a', 260,
      ));
    }
  }

  // --- landing a hit ---------------------------------------------------------

  applyHit(att, vic, baseDamage, kind, opts = {}) {
    const counter = vic.state === 'attack' && vic.moveT < (MOVE_TABLE[vic.move]?.startup ?? 0);
    const dmg = Math.round(baseDamage * (counter ? 1.25 : 1));
    const blocked = vic.blocking && !vic.airborne && vic.facing === -att.facing;
    const chip = blocked ? 1 : 0;
    const dealt = blocked ? chip : dmg;

    vic.health = Math.max(0, vic.health - dealt);
    vic.flash = 0.12;
    att.combo = (att.comboTimer > 0 ? att.combo : 0) + 1;
    att.comboTimer = 2.2;
    att.meter = Math.min(100, att.meter + (MOVE_TABLE[att.move]?.meter ?? 8) * att.def.meterGain);
    vic.meter = Math.min(100, vic.meter + 4 * vic.def.meterGain);

    const hx = vic.x - att.facing * 26;
    const hy = vic.y - 105;
    this.sparks.push({ x: hx, y: hy, t: 0, kind: blocked ? 'hit' : kind });
    this.burst(hx, hy, blocked ? 6 : 14, blocked ? '#9fb4c8' : '#ffcf3d', blocked ? 140 : 300);
    this.texts.push(new FloatText(hx, hy - 30, String(dealt), blocked ? '#9fb4c8' : '#ffffff', blocked ? 18 : 26));
    if (counter && !blocked) {
      this.texts.push(new FloatText(vic.x, vic.y - 200, 'COUNTER!', '#ffe14d', 30));
      this.onEvent('counter', {});
    }
    if (att.combo >= 2 && !blocked) {
      this.texts.push(new FloatText(att.x, att.y - 210, `${att.combo} HITS`, '#ff9a3d', 22));
    }

    // Hitstop freezes both fighters; the attacker freezes a touch less so
    // the next input still comes out on time.
    const stop = opts.hitstop ?? 0.07;
    this.hitstop = Math.max(this.hitstop, stop);
    att.freeze = stop * 0.6;
    vic.freeze = stop;
    this.shake = Math.max(this.shake, blocked ? 3 : 7 + dmg * 0.25);
    this.shakeT = 0.22;

    if (blocked) {
      vic.state = 'blockstun';
      vic.stateT = 0;
      vic.blockstun = 0.22;
      vic.vx = att.facing * 90;
      this.onEvent('block', {});
    } else {
      vic.state = 'hit';
      vic.stateT = 0;
      vic.hitstun = 0.28 + dmg * 0.012;
      vic.vx = att.facing * (opts.pushback ?? 160);
      if (opts.launch) vic.vy = -620;
      if (opts.knockdown) { vic.hitstun = 0.7; vic.vy = -380; }
      this.onEvent(dmg >= 12 ? 'kick' : 'punch', {});
    }
    if (vic.health <= 0) {
      vic.state = 'ko';
      vic.stateT = 0;
      vic.vy = -420;
      vic.vx = att.facing * 240;
      this.onEvent('ko', {});
    }
    return { dealt, blocked, counter };
  }

  // --- per-frame update -------------------------------------------------------

  update(dt, a, b) {
    // Hitstop: the world freezes but the timer keeps running.
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      for (const s of this.sparks) s.t += dt;
      return;
    }
    this.shakeT = Math.max(0, this.shakeT - dt);
    if (this.shakeT <= 0) this.shake = 0;

    for (const f of [a, b]) {
      f.stateT += dt;
      f.flash = Math.max(0, f.flash - dt);
      f.invuln = Math.max(0, f.invuln - dt);
      f.chill = Math.max(0, f.chill - dt);
      f.freeze = Math.max(0, f.freeze - dt);
      f.comboTimer = Math.max(0, f.comboTimer - dt);
      if (f.comboTimer <= 0) f.combo = 0;
      if (f.dashStrike) {
        f.dashStrike.t += dt;
        if (f.dashStrike.t > 0.12 && !f.dashStrike.hit) {
          f.dashStrike.hit = true;
          const vic = f === a ? b : a;
          const dx = Math.abs(vic.x - f.x);
          if (dx < 130 && Math.abs(vic.y - f.y) < 170) {
            this.applyHit(f, vic, f.def.special.damage, 'volt', { hitstop: 0.09, pushback: 260 });
          }
        }
        if (f.dashStrike.t > 0.4) f.dashStrike = null;
      }
    }

    this.updateFighter(dt, a, b);
    this.updateFighter(dt, b, a);
    this.separate(a, b);
    this.updateProjectiles(dt, a, b);

    for (const p of this.particles) p.update(dt);
    this.particles = this.particles.filter((p) => !p.dead);
    for (const t of this.texts) t.update(dt);
    this.texts = this.texts.filter((t) => !t.dead);
    for (const s of this.sparks) s.t += dt;
    this.sparks = this.sparks.filter((s) => s.t < 0.3);
  }

  updateFighter(dt, f, opp) {
    if (f.freeze > 0) return;
    const slow = f.chill > 0 ? 0.65 : 1;

    // Facing: always turn toward the opponent while standing.
    if (f.state !== 'ko' && f.state !== 'hit' && f.state !== 'blockstun') {
      f.facing = opp.x >= f.x ? 1 : -1;
    }

    // State timers.
    if (f.state === 'hit' && f.stateT >= f.hitstun) { f.state = 'idle'; f.stateT = 0; f.vx = 0; }
    if (f.state === 'blockstun' && f.stateT >= f.blockstun) { f.state = 'idle'; f.stateT = 0; f.vx = 0; }
    if (f.state === 'dash' && f.stateT >= 0.16) { f.state = 'idle'; f.stateT = 0; f.vx = 0; }

    if (f.state === 'attack' || f.state === 'special') {
      f.moveT += dt;
      const mv = f.move === 'special' ? f.def.special : MOVE_TABLE[f.move];
      const total = f.move === 'special'
        ? mv.startup + 0.05 + mv.recovery
        : mv.startup + mv.active + mv.recovery;
      if (f.move === 'special' && !f.moveHasHit && f.moveT >= mv.startup) {
        f.moveHasHit = true;
        this.fireSpecial(f);
      }
      if (f.moveT >= total) {
        f.state = 'idle'; f.stateT = 0; f.move = null; f.moveT = 0;
      }
      // A strike that connects: resolve it once, in its active window.
      if (f.move !== 'special' && !f.moveHasHit) {
        const box = this.attackBox(f);
        if (box && this.boxesOverlap(box, this.bodyBox(opp))) {
          f.moveHasHit = true;
          const mv2 = MOVE_TABLE[f.move];
          this.applyHit(f, opp, moveDamage(f, f.move, false), f.def.id === 'mira' ? 'ice' : f.def.id === 'volt' ? 'volt' : f.def.id === 'granite' ? 'stone' : 'fire', {
            hitstop: mv2.hitstop,
            pushback: mv2.pushback,
            launch: !!mv2.launch,
            knockdown: !!mv2.knockdown,
          });
          if (f.def.id === 'mira' && f.move === 'kick') opp.chill = Math.max(opp.chill, 1.2);
        }
      }
    }

    // Gravity and floor.
    if (f.airborne || f.vy !== 0) {
      f.vy += WORLD.gravity * dt;
      f.y += f.vy * dt;
      if (f.y >= WORLD.floor) {
        f.y = WORLD.floor;
        f.vy = 0;
        f.airborne = false;
        if (f.state === 'jump') { f.state = 'idle'; f.stateT = 0; this.dust(f.x, WORLD.floor, 5); }
        if (f.state === 'ko') { f.vx *= 0.4; }
      }
    }

    // Horizontal motion.
    if (f.state === 'walk') {
      f.x += f.vx * slow * dt;
      f.walkPhase += dt * 9;
      if (Math.abs(f.vx) > 0 && Math.random() < dt * 6) this.dust(f.x - f.facing * 20, WORLD.floor, 1);
    } else if (f.state === 'dash') {
      f.x += f.vx * dt;
    } else {
      f.x += f.vx * dt;
      f.vx *= Math.pow(0.0001, dt); // friction
      if (Math.abs(f.vx) < 5) f.vx = 0;
    }
    f.x = Math.max(WORLD.left, Math.min(WORLD.right, f.x));
  }

  // Push the fighters apart when their bodies overlap.
  separate(a, b) {
    const min = 56;
    const dx = b.x - a.x;
    if (Math.abs(dx) < min && Math.abs(a.y - b.y) < 120) {
      const push = (min - Math.abs(dx)) / 2;
      const dir = dx >= 0 ? 1 : -1;
      a.x = Math.max(WORLD.left, a.x - push * dir);
      b.x = Math.min(WORLD.right, b.x + push * dir);
    }
  }

  updateProjectiles(dt, a, b) {
    for (const p of this.projectiles) {
      p.update(dt);
      if (p.dead) continue;
      // Projectiles cancel each other on contact.
      for (const q of this.projectiles) {
        if (q !== p && !q.dead && Math.abs(q.x - p.x) < 30 && Math.abs(q.y - p.y) < 40) {
          p.dead = true; q.dead = true;
          this.burst(p.x, p.y, 12, '#ffffff', 240);
          this.onEvent('block', {});
        }
      }
      if (p.dead) continue;
      const vic = p.owner === a ? b : a;
      const box = this.bodyBox(vic);
      const inX = p.x > box.x - p.r && p.x < box.x + box.w + p.r;
      const inY = p.y > box.y - 10 && p.y < box.y + box.h + 10;
      if (inX && inY) {
        p.dead = true;
        const blocked = vic.blocking && !vic.airborne && vic.facing === -p.dir;
        if (blocked) {
          vic.health = Math.max(0, vic.health - 1);
          vic.state = 'blockstun'; vic.stateT = 0; vic.blockstun = 0.18;
          this.texts.push(new FloatText(vic.x, vic.y - 190, 'CHIP', '#9fb4c8', 16));
          this.onEvent('block', {});
        } else {
          const before = vic.meter;
          this.applyHit(p.owner, vic, p.damage, p.kind === 'iceshard' ? 'ice' : p.kind === 'fireball' ? 'fire' : 'stone', { hitstop: 0.08, pushback: 200 });
          if (p.kind === 'iceshard') vic.chill = Math.max(vic.chill, 2.0);
          if (vic.meter === before) vic.meter = Math.min(100, vic.meter + 4);
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => !p.dead);
  }
}
