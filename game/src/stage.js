// stage.js — the two arenas of Ember Clash.
// Each stage is drawn in layers (sky gradient, sun/moon, far silhouette,
// near silhouette, floor) plus ambient particles (embers in the dojo, rain
// on the rooftop). Nothing is an image: the stage never fights the sprites.

import { STAGES } from './fighters.js';

export class StageRenderer {
  constructor(stageDef) {
    this.def = stageDef;
    this.t = 0;
    this.particles = [];
    const count = stageDef.id === 'dojo' ? 46 : 90;
    for (let i = 0; i < count; i++) this.particles.push(this.spawnParticle(true));
  }

  setStage(stageDef) {
    this.def = stageDef;
    this.particles = [];
    const count = stageDef.id === 'dojo' ? 46 : 90;
    for (let i = 0; i < count; i++) this.particles.push(this.spawnParticle(true));
  }

  spawnParticle(anywhere) {
    const d = this.def;
    if (d.id === 'dojo') {
      return {
        kind: 'ember',
        x: 60 + Math.random() * 1160,
        y: anywhere ? 120 + Math.random() * 480 : 640 + Math.random() * 20,
        vx: (Math.random() - 0.5) * 12,
        vy: -(18 + Math.random() * 42),
        size: 1.5 + Math.random() * 3,
        life: 2 + Math.random() * 4,
        hue: 20 + Math.random() * 30,
      };
    }
    return {
      kind: 'rain',
      x: Math.random() * 1280,
      y: anywhere ? Math.random() * 620 : -10,
      vx: -90,
      vy: 620 + Math.random() * 160,
      size: 10 + Math.random() * 14,
      life: 2,
      hue: 210,
    };
  }

  update(dt) {
    this.t += dt;
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.kind === 'ember') {
        p.vx += Math.sin(this.t * 2 + p.y * 0.02) * 8 * dt;
        if (p.life <= 0 || p.y < 90) Object.assign(p, this.spawnParticle(false));
      } else {
        if (p.y > 640) Object.assign(p, this.spawnParticle(false));
      }
    }
  }

  draw(ctx, shakeX, shakeY) {
    const d = this.def;
    const W = 1280, H = 720;
    ctx.save();
    ctx.translate(shakeX, shakeY);

    // Sky.
    const sky = ctx.createLinearGradient(0, 0, 0, d.floor);
    sky.addColorStop(0, d.sky[0]);
    sky.addColorStop(0.55, d.sky[1]);
    sky.addColorStop(1, d.sky[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(-20, -20, W + 40, d.floor + 20);

    // Sun / moon with a soft halo.
    const sun = d.sun;
    const halo = ctx.createRadialGradient(sun.x * W, sun.y * H, 4, sun.x * W, sun.y * H, sun.r * 3.4);
    halo.addColorStop(0, sun.color);
    halo.addColorStop(0.25, sun.color + '55');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, d.floor);
    ctx.fillStyle = sun.color;
    ctx.beginPath();
    ctx.arc(sun.x * W, sun.y * H, sun.r, 0, Math.PI * 2);
    ctx.fill();

    if (d.id === 'dojo') this.drawDojo(ctx, W, H);
    else this.drawRooftop(ctx, W, H);

    // Floor: wooden boards in the dojo, wet concrete on the roof.
    const floorGrad = ctx.createLinearGradient(0, d.floor, 0, H);
    if (d.id === 'dojo') {
      floorGrad.addColorStop(0, '#6b4423');
      floorGrad.addColorStop(1, '#2e1c0e');
    } else {
      floorGrad.addColorStop(0, '#232a4a');
      floorGrad.addColorStop(1, '#0c0f22');
    }
    ctx.fillStyle = floorGrad;
    ctx.fillRect(-20, d.floor, W + 40, H - d.floor);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 0; x < W; x += 86) ctx.fillRect(x, d.floor + 2, 2, H - d.floor - 2);
    // Horizon glow line where the fighters stand.
    ctx.fillStyle = d.accent + '44';
    ctx.fillRect(-20, d.floor - 2, W + 40, 3);

    // Ambient particles.
    for (const p of this.particles) {
      if (p.kind === 'ember') {
        ctx.fillStyle = `hsla(${p.hue}, 95%, 60%, ${Math.min(1, p.life)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(180,210,255,0.35)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.vx * 0.02, p.y + p.size);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawDojo(ctx, W, H) {
    const floor = this.def.floor;
    // Far mountains.
    ctx.fillStyle = '#4a1f33';
    ctx.beginPath();
    ctx.moveTo(0, floor);
    ctx.lineTo(180, 330); ctx.lineTo(360, 470); ctx.lineTo(560, 350);
    ctx.lineTo(760, 480); ctx.lineTo(980, 360); ctx.lineTo(1180, 470);
    ctx.lineTo(1280, 400); ctx.lineTo(1280, floor); ctx.closePath();
    ctx.fill();
    // The hall: columns and a tiled roof line.
    ctx.fillStyle = '#1d0f14';
    ctx.fillRect(0, 250, W, 18);
    ctx.fillStyle = '#3a1c22';
    ctx.beginPath();
    ctx.moveTo(-20, 250); ctx.lineTo(640, 150); ctx.lineTo(1300, 250);
    ctx.lineTo(1300, 268); ctx.lineTo(640, 172); ctx.lineTo(-20, 268);
    ctx.closePath();
    ctx.fill();
    for (const cx of [90, 330, 950, 1190]) {
      ctx.fillStyle = '#241318';
      ctx.fillRect(cx - 16, 268, 32, floor - 268);
      ctx.fillStyle = '#5a2c2c';
      ctx.fillRect(cx - 20, 268, 40, 10);
      ctx.fillRect(cx - 20, floor - 12, 40, 12);
    }
    // Paper lanterns swaying gently.
    for (const lx of [210, 640, 1070]) {
      const sway = Math.sin(this.t * 0.9 + lx) * 4;
      ctx.strokeStyle = '#1d0f14';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(lx, 268); ctx.lineTo(lx + sway, 330); ctx.stroke();
      const glow = ctx.createRadialGradient(lx + sway, 352, 4, lx + sway, 352, 46);
      glow.addColorStop(0, 'rgba(255,170,80,0.75)');
      glow.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(lx + sway - 48, 304, 96, 96);
      ctx.fillStyle = '#ff9a4d';
      ctx.beginPath();
      ctx.ellipse(lx + sway, 352, 20, 26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c22e2e';
      ctx.fillRect(lx + sway - 20, 340, 40, 5);
      ctx.fillRect(lx + sway - 20, 360, 40, 5);
    }
    // Braziers flanking the arena, flames flickering.
    for (const bx of [150, 1130]) this.drawBrazier(ctx, bx, floor);
  }

  drawBrazier(ctx, x, floor) {
    const fl = Math.sin(this.t * 11 + x) * 4 + Math.sin(this.t * 23 + x * 2) * 2;
    ctx.fillStyle = '#3a2a1c';
    ctx.fillRect(x - 22, floor - 34, 44, 34);
    ctx.fillStyle = '#241a10';
    ctx.fillRect(x - 28, floor - 40, 56, 8);
    const flame = ctx.createRadialGradient(x, floor - 52, 2, x, floor - 52, 34);
    flame.addColorStop(0, 'rgba(255,220,120,0.9)');
    flame.addColorStop(0.5, 'rgba(255,120,40,0.55)');
    flame.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.ellipse(x, floor - 52 + fl * 0.4, 16 + fl * 0.3, 26 - fl * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  drawRooftop(ctx, W, H) {
    const floor = this.def.floor;
    // City skyline, two depths, windows lit.
    ctx.fillStyle = '#141a38';
    for (let i = 0; i < 14; i++) {
      const bx = i * 96 - 20;
      const bh = 120 + ((i * 53) % 180);
      ctx.fillRect(bx, floor - bh, 78, bh);
    }
    ctx.fillStyle = '#0d1128';
    for (let i = 0; i < 10; i++) {
      const bx = i * 140 + 30;
      const bh = 200 + ((i * 97) % 160);
      ctx.fillRect(bx, floor - bh, 104, bh);
      // Antenna blinking light.
      if (i % 3 === 0) {
        ctx.fillStyle = Math.sin(this.t * 2 + i) > 0 ? '#ff5d5d' : '#5d1010';
        ctx.beginPath();
        ctx.arc(bx + 52, floor - bh - 8, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0d1128';
      }
    }
    // Lit windows.
    for (let i = 0; i < 120; i++) {
      const wx = (i * 97) % 1260 + 10;
      const wy = 300 + ((i * 61) % 260);
      const lit = ((i * 7) % 5) < 2;
      ctx.fillStyle = lit ? `rgba(255,214,120,${0.5 + ((i * 13) % 10) / 20})` : 'rgba(120,160,255,0.16)';
      ctx.fillRect(wx, wy, 10, 14);
    }
    // Neon sign on the roof edge.
    const neon = ['#ff5da2', '#7dd8ff', '#ffe14d'][Math.floor(this.t / 2) % 3];
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = neon;
    ctx.lineWidth = 3;
    ctx.shadowColor = neon;
    ctx.shadowBlur = 18;
    ctx.strokeRect(560, 470, 160, 44);
    ctx.font = 'bold 26px sans-serif';
    ctx.fillStyle = neon;
    ctx.textAlign = 'center';
    ctx.fillText('FIGHT', 640, 502);
    ctx.restore();
    // Puddles reflecting the neon.
    ctx.fillStyle = 'rgba(125,216,255,0.10)';
    ctx.beginPath();
    ctx.ellipse(340, floor + 46, 120, 10, 0, 0, Math.PI * 2);
    ctx.ellipse(940, floor + 60, 150, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    // AC unit and vent props at the edges.
    ctx.fillStyle = '#1a2040';
    ctx.fillRect(40, floor - 52, 90, 52);
    ctx.fillRect(1150, floor - 44, 80, 44);
    ctx.fillStyle = '#2c3560';
    ctx.fillRect(48, floor - 44, 74, 6);
    ctx.fillRect(48, floor - 30, 74, 6);
  }
}

export function stageById(id) {
  return STAGES.find((s) => s.id === id) || STAGES[0];
}
