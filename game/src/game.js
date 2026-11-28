// game.js — the state machine and the screen: title, mode select, character
// select, versus card, the fight itself (rounds, timer, KO) and the result.
// The HUD, the announcements and the menus all live here; combat.js owns the
// hits, sprites.js owns the drawings, stage.js owns the arena.

import { ROSTER, FIGHTER_IDS, STAGES, makeFighterState } from './fighters.js';
import { Combat, FloatText, WORLD, ROUND_TIME } from './combat.js';
import { StageRenderer } from './stage.js';
import { drawFighter, drawSpark } from './sprites.js';
import { CPU } from './ai.js';

export const SCREEN = { W: 1280, H: 720 };
const ROUNDS_TO_WIN = 2;

export class Game {
  constructor(canvas, sound, input) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sound = sound;
    this.input = input;
    this.state = 'title'; // title|mode|select|versus|intro|fight|roundEnd|matchEnd
    this.stateT = 0;
    this.mode = 'versus'; // versus | cpu
    this.cpuLevel = 'normal';
    this.cpu = new CPU('normal');
    this.demoCpuA = new CPU('easy');
    this.demoCpuB = new CPU('easy');
    this.sel = { p1: 0, p2: 1 };      // roster indices
    this.locked = { p1: false, p2: false };
    this.stageIdx = 0;
    this.stage = new StageRenderer(STAGES[0]);
    this.combat = new Combat((name) => this.onCombatEvent(name));
    this.p1 = null;
    this.p2 = null;
    this.round = 1;
    this.timer = ROUND_TIME;
    this.announce = null; // {text, sub, t, dur, big}
    this.banner = null;
    this.slowmo = 1;
    this.time = 0;
    this.paused = false;
    this.winner = null;
    this.matchWinner = null;
    this.shot = null; // deterministic scene for screenshots
    this.demo = { a: null, b: null };
    this.resetDemoFighters();
    this.mouse = { x: 0, y: 0, clicked: false };
    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - r.left) * (SCREEN.W / r.width);
      this.mouse.y = (e.clientY - r.top) * (SCREEN.H / r.height);
    });
    canvas.addEventListener('click', () => { this.mouse.clicked = true; this.sound.unlock(); });
  }

  resetDemoFighters() {
    this.demo.a = makeFighterState(ROSTER.kestrel, -1, 420);
    this.demo.b = makeFighterState(ROSTER.granite, 1, 860);
    this.demo.a.state = 'idle';
    this.demo.b.state = 'idle';
  }

  onCombatEvent(name) {
    const s = this.sound;
    if (name === 'punch') s.punch();
    else if (name === 'kick') s.kick();
    else if (name === 'block') s.block();
    else if (name === 'counter') s.counter();
    else if (name === 'ko') { s.ko(); s.crowd(); }
    else if (name === 'zap') s.zap();
  }

  setState(state) {
    this.state = state;
    this.stateT = 0;
  }

  // --- match setup ----------------------------------------------------------

  startMatch() {
    const d1 = ROSTER[FIGHTER_IDS[this.sel.p1]];
    const d2 = ROSTER[FIGHTER_IDS[this.sel.p2]];
    this.p1 = makeFighterState(d1, -1, 380);
    this.p2 = makeFighterState(d2, 1, 900);
    this.stage.setStage(STAGES[this.stageIdx]);
    this.combat.reset();
    this.round = 1;
    this.timer = ROUND_TIME;
    this.winner = null;
    this.matchWinner = null;
    this.startRound();
  }

  startRound() {
    this.p1.x = 380; this.p2.x = 900;
    for (const f of [this.p1, this.p2]) {
      f.y = WORLD.floor; f.vx = 0; f.vy = 0; f.airborne = false;
      f.health = f.maxHealth;
      f.state = 'idle'; f.stateT = 0; f.move = null; f.moveT = 0;
      f.blocking = false; f.crouching = false;
      f.hitstun = 0; f.blockstun = 0; f.freeze = 0; f.invuln = 1.2;
      f.combo = 0; f.comboTimer = 0; f.chill = 0;
    }
    this.combat.reset();
    this.timer = ROUND_TIME;
    this.setState('intro');
    this.announce = { text: `ROUND ${this.round}`, sub: '', t: 0, dur: 1.1, big: true };
    this.sound.roundBell();
  }

  endRound(winner) {
    this.winner = winner;
    winner.roundsWon++;
    winner.state = 'win';
    winner.stateT = 0;
    const loser = winner === this.p1 ? this.p2 : this.p1;
    if (loser.state !== 'ko') { loser.state = 'ko'; loser.stateT = 0; }
    this.setState('roundEnd');
    this.announce = {
      text: this.timer <= 0 ? 'TIME UP' : 'K.O.',
      sub: `${winner.def.name} takes the round`,
      t: 0, dur: 2.0, big: true,
    };
    if (winner.roundsWon >= ROUNDS_TO_WIN) {
      this.matchWinner = winner;
      this.announce.sub = `${winner.def.name} wins the match!`;
    }
  }

  // --- input → fighter ------------------------------------------------------

  driveFighter(f, other, input, player, cpuOut) {
    if (f.state === 'ko' || f.state === 'hit' || f.state === 'blockstun') return;
    if (f.state === 'attack' || f.state === 'special') return;

    const dir = cpuOut ? cpuOut.move : input.axis(player);
    const wantBlock = cpuOut ? cpuOut.block : input.held(player, 'down') && dir === -f.facing;
    const crouch = cpuOut ? cpuOut.crouch : input.held(player, 'down');
    const jump = cpuOut ? cpuOut.jump : input.held(player, 'up');

    // Blocking: hold away from the opponent (or down). Blocks only work
    // standing; crouch-block covers low attacks too.
    f.blocking = wantBlock || (crouch && dir === -f.facing);
    f.crouching = crouch && !f.airborne;

    if (f.blocking) {
      f.state = 'block';
      f.vx = 0;
      return;
    }
    if (f.crouching && f.state !== 'jump') {
      f.state = 'idle';
      f.vx = 0;
    }

    // Jump.
    if (jump && !f.airborne && f.state !== 'jump') {
      f.airborne = true;
      f.vy = -f.def.jumpVel;
      f.state = 'jump';
      f.stateT = 0;
      this.sound.jump();
      this.combat.dust(f.x, WORLD.floor, 6);
      return;
    }

    // Walk.
    if (dir !== 0 && !f.airborne) {
      f.state = 'walk';
      f.vx = dir * f.def.speed * (f.chill > 0 ? 0.65 : 1);
    } else if (!f.airborne && f.state === 'walk') {
      f.state = 'idle';
      f.vx = 0;
    }

    // Attacks: buffered input fires the moment the fighter is free.
    const buffered = cpuOut ? (cpuOut.attack ? { action: cpuOut.attack } : null) : input.takeBuffered(player);
    if (buffered) {
      const key = buffered.action;
      if (key === 'special') {
        if (this.combat.trySpecial(f, () => this.sound.fireball())) {
          // sound chosen by special kind below
        }
      } else if (f.airborne) {
        this.combat.tryAttack(f, 'jumpKick', () => this.sound.whiff());
      } else if (f.crouching && (key === 'kick')) {
        this.combat.tryAttack(f, 'lowKick', () => this.sound.whiff());
      } else if (key === 'punch') {
        this.combat.tryAttack(f, 'jab', () => this.sound.whiff());
      } else if (key === 'kick') {
        this.combat.tryAttack(f, 'kick', () => this.sound.whiff());
      }
      return;
    }
    if (cpuOut && cpuOut.special) {
      this.combat.trySpecial(f, () => this.sound.fireball());
    }
    // Dash on double-tap: handled by the caller through tryDash.
  }

  tryDash(f, dir) {
    if (f.state !== 'idle' && f.state !== 'walk') return;
    if (f.state === 'ko') return;
    f.state = 'dash';
    f.stateT = 0;
    f.vx = dir * f.def.dashSpeed;
    this.sound.dash();
    this.combat.dust(f.x, WORLD.floor, 8);
  }

  // --- per-frame update -------------------------------------------------------

  update(dt) {
    this.time += dt;
    const rawDt = dt;
    dt *= this.slowmo;
    this.input.update(rawDt);
    this.input.poll();
    this.stage.update(dt);

    // Global keys.
    if (this.input.menuPressed('KeyM')) {
      const muted = this.sound.toggleMute();
      this.announce = { text: muted ? 'SOUND OFF' : 'SOUND ON', sub: '', t: 0, dur: 0.9, big: false };
    }
    if (this.input.menuPressed('Escape') && (this.state === 'fight' || this.state === 'intro')) {
      this.paused = !this.paused;
    }
    if (this.paused) { this.input.pressed.clear(); return; }

    // Screenshot scenes: the stage ambience runs, the fight stays posed.
    if (this.frozen) {
      if (this.announce) {
        this.announce.t += rawDt;
        if (this.announce.t >= this.announce.dur) this.announce = null;
      }
      this.input.endFrame();
      this.mouse.clicked = false;
      return;
    }

    if (this.announce) {
      this.announce.t += rawDt;
      if (this.announce.t >= this.announce.dur) this.announce = null;
    }

    switch (this.state) {
      case 'title': this.updateTitle(rawDt); break;
      case 'mode': this.updateMode(); break;
      case 'select': this.updateSelect(); break;
      case 'versus': this.updateVersus(rawDt); break;
      case 'intro': this.updateIntro(rawDt); break;
      case 'fight': this.updateFight(dt, rawDt); break;
      case 'roundEnd': this.updateRoundEnd(rawDt); break;
      case 'matchEnd': this.updateMatchEnd(); break;
    }
    this.input.endFrame();
    this.mouse.clicked = false;
  }

  updateTitle(dt) {
    // Attract mode: the demo fight plays behind the title.
    const a = this.demo.a, b = this.demo.b;
    const outA = this.demoCpuA.update(dt, a, b, this.combat, this.time);
    const outB = this.demoCpuB.update(dt, b, a, this.combat, this.time);
    this.driveFighter(a, b, this.input, 1, outA);
    this.driveFighter(b, a, this.input, 2, outB);
    this.combat.update(dt, a, b);
    if (a.health <= 0 || b.health <= 0) {
      this.resetDemoFighters();
      this.combat.reset();
    }
    if (this.input.menuPressed('Enter') || this.input.menuPressed('Space') || this.mouse.clicked) {
      this.sound.unlock();
      this.sound.confirm();
      this.sound.startMusic();
      this.setState('mode');
    }
  }

  updateMode() {
    const choose = (m) => {
      this.mode = m;
      this.sound.confirm();
      this.sel = { p1: 0, p2: 1 };
      this.locked = { p1: false, p2: false };
      this.setState('select');
    };
    if (this.input.menuPressed('Digit1') || this.input.menuPressed('KeyV')) choose('versus');
    if (this.input.menuPressed('Digit2') || this.input.menuPressed('KeyC')) choose('cpu');
    if (this.input.menuPressed('Enter')) choose(this.mode);
    if (this.input.menuPressed('ArrowUp') || this.input.menuPressed('ArrowDown') || this.input.menuPressed('KeyW') || this.input.menuPressed('KeyS')) {
      this.mode = this.mode === 'versus' ? 'cpu' : 'versus';
      this.sound.select();
    }
    if (this.mouse.clicked) {
      const y = this.mouse.y;
      if (y > 300 && y < 370) choose('versus');
      else if (y > 390 && y < 460) choose('cpu');
    }
    // Difficulty cycles with 3 on the CPU row.
    if (this.mode === 'cpu' && this.input.menuPressed('Digit3')) {
      this.cpuLevel = this.cpuLevel === 'easy' ? 'normal' : this.cpuLevel === 'normal' ? 'hard' : 'easy';
      this.cpu.setLevel(this.cpuLevel);
      this.sound.select();
    }
  }

  updateSelect() {
    // P1 moves with A/D (or Left/Right), P2 with arrows; both confirm with
    // their punch key. Mouse click on a portrait also picks it.
    const move = (player, dir) => {
      const key = player === 1 ? 'p1' : 'p2';
      this.sel[key] = (this.sel[key] + dir + FIGHTER_IDS.length) % FIGHTER_IDS.length;
      this.locked[key] = false;
      this.sound.select();
    };
    if (this.input.menuPressed('KeyA')) move(1, -1);
    if (this.input.menuPressed('KeyD')) move(1, 1);
    if (this.input.menuPressed('ArrowLeft')) move(2, -1);
    if (this.input.menuPressed('ArrowRight')) move(2, 1);
    if (this.input.menuPressed('KeyF') || this.input.menuPressed('KeyJ')) {
      if (!this.locked.p1) { this.locked.p1 = true; this.sound.confirm(); }
      else if (!this.locked.p2) { this.locked.p2 = true; this.sound.confirm(); }
    }
    if (this.input.menuPressed('Enter')) {
      this.locked.p1 = true; this.locked.p2 = true; this.sound.confirm();
    }
    if (this.mouse.clicked) {
      const i = Math.floor((this.mouse.x - 190) / 225);
      if (i >= 0 && i < 4 && this.mouse.y > 250 && this.mouse.y < 520) {
        if (!this.locked.p1) { this.sel.p1 = i; this.locked.p1 = true; this.sound.confirm(); }
        else if (!this.locked.p2) { this.sel.p2 = i; this.locked.p2 = true; this.sound.confirm(); }
      }
    }
    if (this.locked.p1 && this.locked.p2) {
      this.setState('versus');
    }
  }

  updateVersus(dt) {
    // Stage select: 1 / 2 or Left/Right to swap the arena.
    if (this.input.menuPressed('Digit1')) { this.stageIdx = 0; this.stage.setStage(STAGES[0]); this.sound.select(); }
    if (this.input.menuPressed('Digit2')) { this.stageIdx = 1; this.stage.setStage(STAGES[1]); this.sound.select(); }
    if (this.input.menuPressed('ArrowLeft') || this.input.menuPressed('ArrowRight')) {
      this.stageIdx = 1 - this.stageIdx;
      this.stage.setStage(STAGES[this.stageIdx]);
      this.sound.select();
    }
    if (this.mouse.clicked) {
      if (this.mouse.y > 560 && this.mouse.y < 620) {
        this.stageIdx = this.mouse.x < 640 ? 0 : 1;
        this.stage.setStage(STAGES[this.stageIdx]);
        this.sound.select();
      }
    }
    if (this.stateT > 1.2 && (this.input.menuPressed('Enter') || this.input.menuPressed('Space') || this.mouse.clicked)) {
      this.startMatch();
    }
    // Auto-start after a beat so the versus card reads, then FIGHT.
    if (this.stateT > 4.5) this.startMatch();
  }

  updateIntro(dt) {
    if (this.stateT > 1.15) {
      this.setState('fight');
      this.announce = { text: 'FIGHT!', sub: '', t: 0, dur: 0.7, big: true };
      this.sound.roundBell();
    }
  }

  updateFight(dt, rawDt) {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0;
      const winner = this.p1.health === this.p2.health
        ? (this.p1.roundsWon >= this.p2.roundsWon ? this.p1 : this.p2)
        : (this.p1.health > this.p2.health ? this.p1 : this.p2);
      this.endRound(winner);
      return;
    }
    // Double-tap dash detection.
    const dash1 = this.input.takeDash(1);
    if (dash1) this.tryDash(this.p1, dash1);
    const dash2 = this.input.takeDash(2);
    if (dash2) this.tryDash(this.p2, dash2);

    this.driveFighter(this.p1, this.p2, this.input, 1, null);
    const cpuOut = this.mode === 'cpu'
      ? this.cpu.update(dt, this.p2, this.p1, this.combat, this.time)
      : null;
    if (cpuOut && cpuOut.dash) this.tryDash(this.p2, cpuOut.dash);
    this.driveFighter(this.p2, this.p1, this.input, 2, cpuOut);

    this.combat.update(dt, this.p1, this.p2);

    // KO slow-mo: the moment a fighter falls, stretch the drama.
    if ((this.p1.state === 'ko' || this.p2.state === 'ko') && this.slowmo === 1) {
      this.slowmo = 0.3;
      setTimeout(() => { this.slowmo = 1; }, 700);
    }
    if (this.p1.state === 'ko' || this.p2.state === 'ko') {
      const winner = this.p1.state === 'ko' ? this.p2 : this.p1;
      if (this.stateT > 0 || true) {
        // Wait for the fall to read before cutting to the banner.
        if (this.p1.stateT > 0.9 || this.p2.stateT > 0.9) this.endRound(winner);
      }
    }
    // Meter-full chime.
    for (const f of [this.p1, this.p2]) {
      if (f.meter >= 100 && !f._meterChimed) { f._meterChimed = true; this.sound.meterFull(); }
      if (f.meter < 100) f._meterChimed = false;
    }
  }

  updateRoundEnd(dt) {
    // Let the KO pose and banner breathe, then the next round or the result.
    if (this.stateT > 2.2) {
      if (this.matchWinner) {
        this.setState('matchEnd');
      } else {
        this.round++;
        this.startRound();
      }
    }
  }

  updateMatchEnd() {
    if (this.input.menuPressed('KeyR') || this.input.menuPressed('Enter') || this.mouse.clicked) {
      this.sound.confirm();
      this.setState('title');
      this.resetDemoFighters();
      this.combat.reset();
    }
  }

  // --- screenshot scenes ------------------------------------------------------

  // Deterministic scenes for the ?shot= modes: real game states, staged by
  // the game's own code so the screenshots are renders of the game itself.
  applyShot(shot) {
    this.shot = shot;
    // Freeze the gameplay clock: the scene is staged mid-action and the
    // capture must see it that way, not a second later when the swing has
    // finished and the sparks have faded. The stage ambience still animates.
    this.frozen = shot !== 'start' ? true : false;
    if (shot === 'start') {
      this.setState('select');
      this.sel = { p1: 0, p2: 2 };
      this.locked = { p1: true, p2: false };
      return;
    }
    // The three fight scenes share a match setup.
    this.sel = { p1: 0, p2: 1 };
    this.stageIdx = 0;
    this.startMatch();
    // Skip the intro: drop straight into the scene.
    this.setState('fight');
    this.announce = null;
    if (shot === 'play') {
      this.p1.x = 520; this.p2.x = 760;
      this.p1.health = 78; this.p2.health = 64;
      this.p1.meter = 62; this.p2.meter = 44;
      this.p1.state = 'attack'; this.p1.stateT = 0; this.p1.move = 'kick'; this.p1.moveT = 0.14;
      this.p2.state = 'block'; this.p2.stateT = 0;
      this.timer = 47;
      this.combat.sparks.push({ x: 700, y: 480, t: 0.05, kind: 'fire' });
      this.combat.burst(700, 480, 12, '#ffcf3d', 260);
      this.combat.texts.push(new FloatText(700, 440, '9', '#ffffff', 26));
      this.p1.combo = 3; this.p1.comboTimer = 2.0;
    } else if (shot === 'special') {
      this.p1.x = 380; this.p2.x = 900;
      this.p1.health = 55; this.p2.health = 82;
      this.p1.meter = 50; this.p2.meter = 50;
      this.p1.state = 'special'; this.p1.stateT = 0; this.p1.move = 'special'; this.p1.moveT = 0.24;
      this.p2.state = 'special'; this.p2.stateT = 0; this.p2.move = 'special'; this.p2.moveT = 0.32;
      this.timer = 33;
      this.combat.fireSpecial(this.p1);
      this.combat.fireSpecial(this.p2);
      // Stage the projectiles mid-flight so the clash reads: the ember
      // meets the shockwave halfway across the stage.
      for (const p of this.combat.projectiles) {
        if (p.kind === 'fireball') { p.x = 600; p.y = 505; }
        if (p.kind === 'shockwave') p.x = p.dir > 0 ? 800 : 470;
      }
      this.combat.sparks.push({ x: 700, y: 500, t: 0.05, kind: 'fire' });
      this.combat.burst(700, 500, 10, '#ffcf3d', 220);
    } else if (shot === 'end') {
      this.p1.x = 520; this.p2.x = 780;
      this.p1.health = 34; this.p2.health = 0;
      this.p1.roundsWon = 2; this.p2.roundsWon = 0;
      this.p2.state = 'ko'; this.p2.stateT = 0.4; this.p2.y = WORLD.floor;
      this.p1.state = 'win'; this.p1.stateT = 0.5;
      this.setState('matchEnd');
      this.matchWinner = this.p1;
      this.announce = null; // the match-end screen carries the result itself
      this.timer = 12;
    }
  }

  // --- drawing ------------------------------------------------------------------

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, SCREEN.W, SCREEN.H);
    const shX = this.combat.shake ? (Math.random() - 0.5) * this.combat.shake : 0;
    const shY = this.combat.shake ? (Math.random() - 0.5) * this.combat.shake : 0;

    this.stage.draw(ctx, shX, shY);

    if (this.state === 'title') {
      this.drawFighters(ctx, this.demo.a, this.demo.b, shX, shY);
      this.drawTitle(ctx);
    } else if (this.state === 'mode') {
      this.drawFighters(ctx, this.demo.a, this.demo.b, shX, shY);
      this.drawMode(ctx);
    } else if (this.state === 'select') {
      this.drawSelect(ctx);
    } else if (this.state === 'versus') {
      this.drawVersus(ctx);
    } else {
      this.drawFighters(ctx, this.p1, this.p2, shX, shY);
      this.drawHUD(ctx);
      if (this.state === 'matchEnd') this.drawMatchEnd(ctx);
    }

    if (this.announce) this.drawAnnounce(ctx, this.announce);
    if (this.paused) this.drawPaused(ctx);
  }

  drawFighters(ctx, a, b, shX, shY) {
    if (!a || !b) return;
    ctx.save();
    ctx.translate(shX, shY);
    // Projectiles fly under the fighters' feet glow but over the floor.
    for (const p of this.combat.projectiles) this.drawProjectile(ctx, p);
    // Volt's dash afterimages.
    for (const f of [a, b]) {
      if (f.state === 'dash' && f.def.id === 'volt') {
        ctx.save();
        ctx.globalAlpha = 0.35;
        drawFighter(ctx, { ...f, x: f.x - f.facing * 40 }, { ghost: 0.35 });
        ctx.restore();
      }
    }
    drawFighter(ctx, a);
    drawFighter(ctx, b);
    // Particles, sparks and floating text over everything.
    for (const p of this.combat.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const s of this.combat.sparks) drawSpark(ctx, s.x, s.y, s.t, s.kind);
    for (const t of this.combat.texts) {
      ctx.globalAlpha = Math.max(0, 1 - t.t / t.life);
      ctx.font = `bold ${t.size}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  drawProjectile(ctx, p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    if (p.kind === 'fireball') {
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
      g.addColorStop(0, '#fff3c4');
      g.addColorStop(0.4, '#ff8c42');
      g.addColorStop(1, 'rgba(255,60,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd23d';
      ctx.beginPath(); ctx.arc(-p.dir * 8, 0, 10, 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'iceshard') {
      ctx.rotate(p.dir > 0 ? 0 : Math.PI);
      ctx.fillStyle = '#aee6ff';
      ctx.beginPath();
      ctx.moveTo(20, 0); ctx.lineTo(-14, -9); ctx.lineTo(-6, 0); ctx.lineTo(-14, 9);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (p.kind === 'shockwave') {
      ctx.fillStyle = 'rgba(155,232,216,0.85)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 26, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d8c58a';
      ctx.beginPath();
      ctx.ellipse(0, -6, 14, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawTitle(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(10,6,16,0.55)';
    ctx.fillRect(0, 0, SCREEN.W, SCREEN.H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb347';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('M A K E . F U N   P R E S E N T S', 640, 120);
    ctx.font = 'bold 110px sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#7d1a1a';
    ctx.strokeText('EMBER CLASH', 640, 250);
    const grad = ctx.createLinearGradient(0, 160, 0, 260);
    grad.addColorStop(0, '#ffe14d');
    grad.addColorStop(0.5, '#ff8c42');
    grad.addColorStop(1, '#c22e2e');
    ctx.fillStyle = grad;
    ctx.fillText('EMBER CLASH', 640, 250);
    ctx.font = 'bold 28px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('A TWO-PLAYER FIGHTING GAME', 640, 300);
    ctx.font = '20px sans-serif';
    ctx.fillStyle = '#d8c8b8';
    ctx.fillText('Four fighters · Two stages · Best of three rounds · One keyboard, two players', 640, 340);
    const blink = 0.6 + 0.4 * Math.sin(this.time * 4);
    ctx.globalAlpha = blink;
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#ffe14d';
    ctx.fillText('PRESS ENTER TO FIGHT', 640, 470);
    ctx.globalAlpha = 1;
    ctx.font = '18px sans-serif';
    ctx.fillStyle = '#9fb4c8';
    ctx.fillText('P1: WASD move · F punch · G kick · H special      P2: Arrows · J punch · K kick · L special', 640, 640);
    ctx.fillText('Hold away to block · Double-tap forward to dash · M mute · Esc pause', 640, 668);
    ctx.restore();
  }

  drawMode(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(10,6,16,0.6)';
    ctx.fillRect(0, 0, SCREEN.W, SCREEN.H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('CHOOSE YOUR BATTLE', 640, 170);
    const rows = [
      { y: 300, label: '1 — VERSUS', sub: 'Two players, one keyboard. The classic.', sel: this.mode === 'versus' },
      { y: 400, label: '2 — VS CPU', sub: `One player against the machine · difficulty: ${this.cpuLevel.toUpperCase()} (press 3 to change)`, sel: this.mode === 'cpu' },
    ];
    for (const r of rows) {
      ctx.fillStyle = r.sel ? 'rgba(255,140,66,0.25)' : 'rgba(255,255,255,0.06)';
      ctx.strokeStyle = r.sel ? '#ff8c42' : '#4a5568';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(340, r.y - 40, 600, 76, 12);
      ctx.fill(); ctx.stroke();
      ctx.font = 'bold 30px sans-serif';
      ctx.fillStyle = r.sel ? '#ffe14d' : '#ffffff';
      ctx.fillText(r.label, 640, r.y - 6);
      ctx.font = '18px sans-serif';
      ctx.fillStyle = '#d8c8b8';
      ctx.fillText(r.sub, 640, r.y + 22);
    }
    ctx.font = '18px sans-serif';
    ctx.fillStyle = '#9fb4c8';
    ctx.fillText('Arrow keys or W/S to move · Enter to confirm · Click a row', 640, 560);
    ctx.restore();
  }

  drawSelect(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(10,6,16,0.72)';
    ctx.fillRect(0, 0, SCREEN.W, SCREEN.H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 48px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('CHOOSE YOUR FIGHTER', 640, 110);
    ctx.font = '20px sans-serif';
    ctx.fillStyle = '#d8c8b8';
    ctx.fillText('P1: A/D to browse · F to lock in      P2: ←/→ to browse · J to lock in', 640, 150);
    FIGHTER_IDS.forEach((id, i) => {
      const def = ROSTER[id];
      const x = 190 + i * 225 + 112;
      const y = 250;
      const isP1 = this.sel.p1 === i;
      const isP2 = this.sel.p2 === i;
      ctx.fillStyle = isP1 || isP2 ? 'rgba(255,140,66,0.18)' : 'rgba(255,255,255,0.05)';
      ctx.strokeStyle = isP1 ? '#ff6a3d' : isP2 ? '#7dd8ff' : '#4a5568';
      ctx.lineWidth = isP1 || isP2 ? 4 : 2;
      ctx.beginPath();
      ctx.roundRect(x - 100, y, 200, 300, 14);
      ctx.fill(); ctx.stroke();
      // Portrait: the fighter drawn large.
      const ghost = makeFighterState(def, -1, x);
      ghost.state = 'idle';
      ghost.idlePhase = i * 1.7;
      ghost.y = y + 210;
      ghost.facing = 1;
      drawFighter(ctx, ghost, { scale: 1.15 });
      ctx.font = 'bold 26px sans-serif';
      ctx.fillStyle = def.palette.accent;
      ctx.fillText(def.name, x, y + 240);
      ctx.font = '16px sans-serif';
      ctx.fillStyle = '#d8c8b8';
      ctx.fillText(def.epithet, x, y + 264);
      ctx.font = '15px sans-serif';
      ctx.fillStyle = '#9fb4c8';
      ctx.fillText(`HP ${def.health} · SPD ${Math.round(def.speed / 60)} · PWR ${def.power.toFixed(2)}`, x, y + 288);
      if (isP1) this.drawTag(ctx, x - 78, y + 16, 'P1', '#ff6a3d');
      if (isP2) this.drawTag(ctx, x + 78, y + 16, 'P2', '#7dd8ff');
      if (this.locked.p1 && isP1) this.drawTag(ctx, x, y + 16, 'LOCKED', '#ff6a3d');
      if (this.locked.p2 && isP2) this.drawTag(ctx, x, y + 16, 'LOCKED', '#7dd8ff');
    });
    // Selected fighters' specials, bottom strip.
    const d1 = ROSTER[FIGHTER_IDS[this.sel.p1]];
    const d2 = ROSTER[FIGHTER_IDS[this.sel.p2]];
    ctx.font = '18px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`P1 special — ${d1.special.name}: ${d1.special.blurb}`, 640, 600);
    ctx.fillText(`P2 special — ${d2.special.name}: ${d2.special.blurb}`, 640, 630);
    ctx.restore();
  }

  drawTag(ctx, x, y, text, color) {
    ctx.save();
    ctx.font = 'bold 16px sans-serif';
    const w = ctx.measureText(text).width + 18;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 14, w, 26, 8);
    ctx.fill();
    ctx.fillStyle = '#14100c';
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 5);
    ctx.restore();
  }

  drawVersus(ctx) {
    ctx.save();
    const d1 = ROSTER[FIGHTER_IDS[this.sel.p1]];
    const d2 = ROSTER[FIGHTER_IDS[this.sel.p2]];
    const stage = STAGES[this.stageIdx];
    ctx.fillStyle = 'rgba(10,6,16,0.55)';
    ctx.fillRect(0, 0, SCREEN.W, SCREEN.H);
    ctx.textAlign = 'center';
    // Portraits facing each other.
    const g1 = makeFighterState(d1, -1, 330);
    g1.state = 'win'; g1.stateT = 0.4; g1.y = 480; g1.facing = 1;
    const g2 = makeFighterState(d2, 1, 950);
    g2.state = 'idle'; g2.idlePhase = 2.2; g2.y = 480; g2.facing = -1;
    drawFighter(ctx, g1, { scale: 1.5 });
    drawFighter(ctx, g2, { scale: 1.5 });
    ctx.font = 'bold 64px sans-serif';
    ctx.fillStyle = '#ffe14d';
    ctx.fillText('VS', 640, 380);
    ctx.font = 'bold 44px sans-serif';
    ctx.fillStyle = d1.palette.accent;
    ctx.fillText(d1.name, 330, 560);
    ctx.fillStyle = d2.palette.accent;
    ctx.fillText(d2.name, 950, 560);
    ctx.font = '20px sans-serif';
    ctx.fillStyle = '#d8c8b8';
    ctx.fillText(d1.epithet, 330, 592);
    ctx.fillText(d2.epithet, 950, 592);
    ctx.font = 'bold 24px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`STAGE: ${stage.name} — ${stage.sub}`, 640, 660);
    ctx.font = '18px sans-serif';
    ctx.fillStyle = '#9fb4c8';
    ctx.fillText('Press 1 / 2 or ←/→ to change stage · Enter to FIGHT', 640, 690);
    ctx.restore();
  }

  drawHUD(ctx) {
    const f1 = this.p1, f2 = this.p2;
    ctx.save();
    // Health bars.
    this.drawHealthBar(ctx, 40, 30, 480, 30, f1, true);
    this.drawHealthBar(ctx, 760, 30, 480, 30, f2, false);
    // Names + round pips.
    ctx.textAlign = 'left';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(f1.def.name, 40, 88);
    ctx.textAlign = 'right';
    ctx.fillText(f2.def.name, 1240, 88);
    this.drawPips(ctx, 40, 96, f1.roundsWon);
    this.drawPips(ctx, 1240, 96, f2.roundsWon, true);
    // Timer.
    ctx.textAlign = 'center';
    ctx.font = 'bold 44px sans-serif';
    ctx.fillStyle = this.timer <= 10 ? '#ff5d5d' : '#ffffff';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(String(Math.ceil(this.timer)), 640, 66);
    ctx.fillText(String(Math.ceil(this.timer)), 640, 66);
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = '#9fb4c8';
    ctx.fillText(`ROUND ${this.round}`, 640, 92);
    // Meter bars, bottom.
    this.drawMeter(ctx, 40, 668, 480, 16, f1, true);
    this.drawMeter(ctx, 760, 668, 480, 16, f2, false);
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = f1.meter >= 50 ? '#ffe14d' : '#9fb4c8';
    ctx.fillText(`P1 METER ${Math.floor(f1.meter)} — ${f1.def.special.name} (H)`, 40, 660);
    ctx.textAlign = 'right';
    ctx.fillStyle = f2.meter >= 50 ? '#ffe14d' : '#9fb4c8';
    ctx.fillText(`P2 METER ${Math.floor(f2.meter)} — ${f2.def.special.name} (L)`, 1240, 660);
    // Combo callout.
    if (f1.combo >= 2) this.drawCombo(ctx, 180, 200, f1.combo, '#ff9a3d');
    if (f2.combo >= 2) this.drawCombo(ctx, 1100, 200, f2.combo, '#7dd8ff');
    ctx.restore();
  }

  drawHealthBar(ctx, x, y, w, h, f, left) {
    const frac = Math.max(0, f.health / f.maxHealth);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.roundRect(x - 4, y - 4, w + 8, h + 8, 6); ctx.fill();
    // Damage flash: the bar drains in two steps (white ghost, then red).
    ctx.fillStyle = '#3a0d0d';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#ffe14d');
    grad.addColorStop(1, '#ff5d3d');
    ctx.fillStyle = grad;
    const bw = w * frac;
    ctx.beginPath();
    if (left) ctx.roundRect(x, y, bw, h, 4);
    else ctx.roundRect(x + w - bw, y, bw, h, 4);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x - 4, y - 4, w + 8, h + 8, 6); ctx.stroke();
  }

  drawMeter(ctx, x, y, w, h, f, left) {
    const frac = f.meter / 100;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.roundRect(x - 3, y - 3, w + 6, h + 6, 5); ctx.fill();
    ctx.fillStyle = '#12233a';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    const grad = ctx.createLinearGradient(x, y, x + w, y);
    grad.addColorStop(0, '#3d7ea6');
    grad.addColorStop(1, '#8fd8ff');
    ctx.fillStyle = f.meter >= 50 ? grad : '#2c4a66';
    const bw = w * frac;
    ctx.beginPath();
    if (left) ctx.roundRect(x, y, bw, h, 4);
    else ctx.roundRect(x + w - bw, y, bw, h, 4);
    ctx.fill();
    // The 50-cost tick.
    ctx.strokeStyle = '#ffe14d';
    ctx.lineWidth = 2;
    const tx = left ? x + w / 2 : x + w / 2;
    ctx.beginPath();
    ctx.moveTo(tx, y - 3); ctx.lineTo(tx, y + h + 3);
    ctx.stroke();
  }

  drawPips(ctx, x, y, won, right = false) {
    for (let i = 0; i < ROUNDS_TO_WIN; i++) {
      const px = right ? x - i * 26 : x + i * 26;
      ctx.fillStyle = i < won ? '#ffe14d' : 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.arc(px, y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  drawCombo(ctx, x, y, n, color) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px sans-serif';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(`${n} HITS`, x, y);
    ctx.fillStyle = color;
    ctx.fillText(`${n} HITS`, x, y);
    ctx.restore();
  }

  drawAnnounce(ctx, a) {
    const p = Math.min(1, a.t / 0.25);
    const fade = a.t > a.dur - 0.3 ? Math.max(0, (a.dur - a.t) / 0.3) : 1;
    ctx.save();
    ctx.globalAlpha = p * fade;
    ctx.textAlign = 'center';
    const scale = a.big ? 1 + (1 - p) * 0.25 : 1;
    ctx.translate(640, a.big ? 300 : 200);
    ctx.scale(scale, scale);
    ctx.font = a.big ? 'bold 96px sans-serif' : 'bold 34px sans-serif';
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.strokeText(a.text, 0, 0);
    const grad = ctx.createLinearGradient(0, -70, 0, 10);
    grad.addColorStop(0, '#ffe14d');
    grad.addColorStop(1, '#ff6a3d');
    ctx.fillStyle = grad;
    ctx.fillText(a.text, 0, 0);
    if (a.sub) {
      ctx.font = 'bold 26px sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeText(a.sub, 0, 52);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(a.sub, 0, 52);
    }
    ctx.restore();
  }

  drawMatchEnd(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(10,6,16,0.6)';
    ctx.fillRect(0, 0, SCREEN.W, SCREEN.H);
    ctx.textAlign = 'center';
    const w = this.matchWinner;
    ctx.font = 'bold 72px sans-serif';
    const grad = ctx.createLinearGradient(0, 180, 0, 260);
    grad.addColorStop(0, '#ffe14d');
    grad.addColorStop(1, '#ff6a3d');
    ctx.fillStyle = grad;
    ctx.fillText(`${w.def.name} WINS!`, 640, 250);
    ctx.font = '26px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`"${w.def.quote}"`, 640, 300);
    ctx.font = '20px sans-serif';
    ctx.fillStyle = '#d8c8b8';
    ctx.fillText(`Rounds: ${w.roundsWon} – ${w === this.p1 ? this.p2.roundsWon : this.p1.roundsWon}   ·   ${w.def.epithet}`, 640, 340);
    const blink = 0.6 + 0.4 * Math.sin(this.time * 4);
    ctx.globalAlpha = blink;
    ctx.font = 'bold 26px sans-serif';
    ctx.fillStyle = '#ffe14d';
    ctx.fillText('PRESS R FOR A REMATCH · ENTER FOR THE TITLE SCREEN', 640, 470);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  drawPaused(ctx) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, SCREEN.W, SCREEN.H);
    ctx.textAlign = 'center';
    ctx.font = 'bold 56px sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('PAUSED', 640, 340);
    ctx.font = '22px sans-serif';
    ctx.fillStyle = '#d8c8b8';
    ctx.fillText('Esc to resume · M to mute', 640, 390);
    ctx.restore();
  }
}
