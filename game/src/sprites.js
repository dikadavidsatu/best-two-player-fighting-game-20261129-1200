// sprites.js — every fighter is drawn procedurally on canvas, frame by frame.
// No image files ship in the game: silhouettes, palettes and poses are code,
// so each fighter reads as a different character at a glance (criterion 4)
// and the art can never be a copy of anyone else's.

import { MOVE_TABLE } from './fighters.js';

// Limb poses per animation state. Each pose is a set of joint angles in
// radians; the renderer interpolates between them for smooth motion.
const POSES = {
  idle:    { torso: 0.06, frontArm: -0.5, backArm: 0.5, frontLeg: 0.12, backLeg: -0.18, head: 0.0, lean: 0.04 },
  walkA:   { torso: 0.10, frontArm: -0.9, backArm: 0.9, frontLeg: 0.55, backLeg: -0.45, head: 0.0, lean: 0.10 },
  walkB:   { torso: 0.10, frontArm: 0.7, backArm: -0.8, frontLeg: -0.45, backLeg: 0.55, head: 0.0, lean: 0.10 },
  jump:    { torso: -0.08, frontArm: -1.6, backArm: 1.2, frontLeg: 0.9, backLeg: -0.7, head: -0.1, lean: -0.06 },
  crouch:  { torso: 0.42, frontArm: -0.3, backArm: 0.3, frontLeg: 1.15, backLeg: -0.9, head: 0.15, lean: 0.22 },
  block:   { torso: 0.14, frontArm: -1.9, backArm: -1.4, frontLeg: 0.35, backLeg: -0.35, head: 0.1, lean: -0.12 },
  jab:     { torso: 0.22, frontArm: -1.57, backArm: 0.9, frontLeg: 0.3, backLeg: -0.3, head: 0.0, lean: 0.22 },
  kick:    { torso: -0.12, frontArm: -1.2, backArm: 1.4, frontLeg: 1.45, backLeg: -0.5, head: -0.1, lean: -0.18 },
  lowKick: { torso: 0.35, frontArm: -0.6, backArm: 0.8, frontLeg: 1.5, backLeg: -1.1, head: 0.1, lean: 0.28 },
  uppercut:{ torso: -0.28, frontArm: -2.6, backArm: 1.8, frontLeg: 0.5, backLeg: -0.6, head: -0.2, lean: -0.25 },
  sweep:   { torso: 0.45, frontArm: -1.0, backArm: 1.2, frontLeg: 1.55, backLeg: -1.2, head: 0.15, lean: 0.3 },
  special: { torso: -0.2, frontArm: -1.57, backArm: 2.2, frontLeg: 0.45, backLeg: -0.5, head: -0.15, lean: -0.2 },
  hit:     { torso: -0.25, frontArm: 0.8, backArm: -0.9, frontLeg: -0.3, backLeg: 0.4, head: -0.25, lean: -0.3 },
  ko:      { torso: 1.35, frontArm: 0.4, backArm: -0.4, frontLeg: 0.25, backLeg: -0.2, head: 0.5, lean: 0.9 },
  win:     { torso: -0.15, frontArm: -2.9, backArm: -2.4, frontLeg: 0.15, backLeg: -0.25, head: -0.2, lean: -0.1 },
  taunt:   { torso: 0.0, frontArm: 1.4, backArm: 0.6, frontLeg: 0.1, backLeg: -0.15, head: 0.25, lean: 0.0 },
};

function lerpPose(a, b, t) {
  const out = {};
  for (const k of Object.keys(a)) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

// Pick the pose for a fighter's current state, with walk-cycle and idle-bob
// phase folded in. Returns a pose object plus a vertical bob in pixels.
export function poseFor(fighter) {
  const def = fighter.def;
  const t = fighter.stateT;
  let pose;
  let bob = 0;
  switch (fighter.state) {
    case 'walk': {
      const ph = fighter.walkPhase % (Math.PI * 2);
      const k = (Math.sin(ph) + 1) / 2;
      pose = lerpPose(POSES.walkA, POSES.walkB, k);
      bob = Math.abs(Math.sin(ph)) * -3;
      break;
    }
    case 'jump':
      pose = POSES.jump;
      break;
    case 'attack': {
      const mv = MOVE_TABLE[fighter.move] || MOVE_TABLE.jab;
      const total = mv.startup + mv.active + mv.recovery;
      const p = Math.min(1, fighter.moveT / total);
      const wind = p < mv.startup / total ? p / (mv.startup / total) : 1;
      const strike = fighter.moveT >= mv.startup && fighter.moveT <= mv.startup + mv.active;
      const base = POSES[fighter.move] || POSES.jab;
      const idle = POSES.idle;
      // Wind up from idle, snap to the strike pose, ease back.
      const w = strike ? 1 : (p < mv.startup / total ? wind * 0.7 : 1 - (p - (mv.startup + mv.active) / total) / (mv.recovery / total) * 0.8);
      pose = lerpPose(idle, base, Math.max(0, Math.min(1, w)));
      break;
    }
    case 'special':
      pose = POSES.special;
      break;
    case 'block':
      pose = POSES.block;
      break;
    case 'hit':
    case 'blockstun':
      pose = POSES.hit;
      break;
    case 'ko':
      pose = POSES.ko;
      break;
    case 'win':
      pose = POSES.win;
      bob = Math.abs(Math.sin(t * 6)) * -6;
      break;
    case 'taunt':
      pose = POSES.taunt;
      break;
    case 'dash':
      pose = lerpPose(POSES.walkA, POSES.walkB, 0.5);
      pose.lean = 0.35;
      break;
    default: {
      // Idle: breathe, with a per-fighter stance flavour.
      const ph = fighter.idlePhase + t * 2.2;
      const breathe = Math.sin(ph) * 0.05;
      pose = { ...POSES.idle, torso: POSES.idle.torso + breathe };
      if (def.stance === 'bounce') bob = Math.sin(ph) * -4;
      if (def.stance === 'flicker') bob = (Math.sin(ph * 3) > 0.92 ? -3 : 0);
      if (def.stance === 'glide') bob = Math.sin(ph * 0.8) * -2;
      break;
    }
  }
  if (fighter.crouching && fighter.state !== 'attack') pose = lerpPose(pose, POSES.crouch, 0.85);
  return { pose, bob };
}

// Draw one fighter at (x, y) = feet position, facing `facing` (1 right, -1 left).
// `scale` lets the versus screen draw larger portraits; `ghost` draws a
// translucent afterimage (Volt's dash, KO fade).
export function drawFighter(ctx, fighter, opts = {}) {
  const { scale = 1, ghost = 0, shadowOnly = false } = opts;
  const def = fighter.def;
  const pal = def.palette;
  const { pose, bob } = poseFor(fighter);
  const facing = fighter.facing;
  const x = fighter.x;
  const y = fighter.y + bob * scale;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * scale, scale);
  if (ghost > 0) ctx.globalAlpha = ghost;

  const broad = def.silhouette === 'broad';
  const slim = def.silhouette === 'slim';
  const hipW = broad ? 30 : slim ? 20 : 25;
  const shoulderW = broad ? 34 : slim ? 22 : 27;
  const limbW = broad ? 13 : 9;

  // Ground shadow (drawn in world space, before the flip, so it stays put).
  if (!shadowOnly) {
    ctx.save();
    ctx.scale(facing, 1);
    const shW = 52 + (fighter.airborne ? -fighter.y * 0 : 0);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 4, shW, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (shadowOnly) { ctx.restore(); return; }

  const flash = fighter.flash > 0;
  const body = flash ? '#ffffff' : pal.cloth;
  const dark = flash ? '#ffe9e9' : pal.clothDark;
  const skin = flash ? '#ffffff' : pal.skin;

  // Back leg
  drawLimb(ctx, -hipW * 0.4, -52, pose.backLeg, 46, limbW, dark, true);
  // Back arm
  drawLimb(ctx, -shoulderW * 0.4, -118, pose.backArm, 44, limbW - 1, dark, false);
  // Torso: gi top with belt and trim
  ctx.save();
  ctx.translate(0, -118);
  ctx.rotate(pose.torso + pose.lean);
  ctx.fillStyle = body;
  roundRect(ctx, -shoulderW, -8, shoulderW * 2, 66, 10);
  ctx.fill();
  ctx.fillStyle = pal.trim;
  ctx.fillRect(-shoulderW, 44, shoulderW * 2, 6); // belt
  ctx.fillStyle = dark;
  ctx.fillRect(-shoulderW, 50, shoulderW * 2, 8);
  // Chest emblem: a small diamond in the accent colour.
  ctx.fillStyle = flash ? '#fff' : pal.accent;
  ctx.save();
  ctx.translate(4, 16);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-7, -7, 14, 14);
  ctx.restore();
  ctx.restore();
  // Front leg
  drawLimb(ctx, hipW * 0.4, -52, pose.frontLeg, 46, limbW, pal.boots, true);
  // Front arm (the striking arm is drawn last so it reads over the body)
  drawLimb(ctx, shoulderW * 0.4, -118, pose.frontArm, 48, limbW, skin, false);
  // Head with hair / headband, distinct per fighter
  ctx.save();
  ctx.translate(6, -142);
  ctx.rotate(pose.head);
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  drawHair(ctx, def, pal);
  // Eyes: a determined slit facing forward.
  ctx.fillStyle = '#14100c';
  ctx.fillRect(6, -3, 6, 3);
  ctx.restore();

  // Kestrel's streaming scarf, Granite's shoulder plates, Volt's crackle,
  // Mira's frost shawl — silhouette tags that read at a glance.
  if (def.id === 'kestrel') {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8, -132);
    const wave = Math.sin(fighter.idlePhase + fighter.stateT * 5) * 8;
    ctx.quadraticCurveTo(-34, -128 + wave, -58 - Math.abs(fighter.vx) * 0.05, -118 + wave);
    ctx.stroke();
  }
  if (def.id === 'granite') {
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.arc(-shoulderW * 0.6, -122, 13, 0, Math.PI * 2);
    ctx.arc(shoulderW * 0.6, -122, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.trim;
    ctx.beginPath();
    ctx.arc(-shoulderW * 0.6, -124, 5, 0, Math.PI * 2);
    ctx.arc(shoulderW * 0.6, -124, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (def.id === 'volt') {
    ctx.strokeStyle = 'rgba(255,225,77,0.9)';
    ctx.lineWidth = 2;
    const t = fighter.stateT * 9 + fighter.idlePhase;
    for (let i = 0; i < 3; i++) {
      const a = t + i * 2.1;
      const r = 26 + (i % 2) * 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.4, -118 + Math.sin(a) * r * 0.7);
      ctx.lineTo(Math.cos(a + 0.5) * r * 0.7, -118 + Math.sin(a + 0.5) * r * 0.7);
      ctx.lineTo(Math.cos(a + 1.0) * r * 0.4, -118 + Math.sin(a + 1.0) * r * 0.7);
      ctx.stroke();
    }
  }
  if (def.id === 'mira') {
    ctx.fillStyle = 'rgba(223,244,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(-20, -118);
    ctx.quadraticCurveTo(-34, -96, -26, -58);
    ctx.quadraticCurveTo(-10, -78, -4, -60);
    ctx.closePath();
    ctx.fill();
  }

  // Meter-full aura: a glow ring under the fighter when a special is ready.
  if (fighter.meter >= 50 && fighter.state !== 'ko') {
    ctx.save();
    ctx.globalAlpha = 0.25 + 0.15 * Math.sin(fighter.stateT * 6);
    ctx.strokeStyle = pal.glow;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -70, 46, 78, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawHair(ctx, def, pal) {
  ctx.fillStyle = pal.hair;
  if (def.id === 'kestrel') {
    // Topknot + headband tails.
    ctx.beginPath();
    ctx.arc(-2, -8, 13, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(2, -16, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.accent;
    ctx.fillRect(-14, -6, 28, 4);
  } else if (def.id === 'granite') {
    // Close crop with a stone-grey band.
    ctx.beginPath();
    ctx.arc(0, -4, 14, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    ctx.fillStyle = pal.trim;
    ctx.fillRect(-14, -8, 28, 3);
  } else if (def.id === 'volt') {
    // Wild white spikes.
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (1 + i / 5.4);
      const px = Math.cos(a) * 14;
      const py = -4 + Math.sin(a) * 12;
      ctx.moveTo(px * 0.7, py * 0.6);
      ctx.lineTo(px * 1.5, py * 1.5 - 8);
      ctx.lineTo(px * 1.2, py);
    }
    ctx.fill();
  } else {
    // Mira: long dark hair down the back.
    ctx.beginPath();
    ctx.arc(0, -6, 14, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-15, -6, 8, 26);
  }
}

function drawLimb(ctx, ox, oy, angle, len, w, color, isLeg) {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, len);
  ctx.stroke();
  // Foot or fist cap.
  ctx.beginPath();
  ctx.arc(0, len, w * 0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A hit spark: starburst + shards, drawn at the impact point. `kind`
// colours it (fire, ice, lightning, stone).
export function drawSpark(ctx, x, y, t, kind) {
  const colors = {
    fire: ['#ffd23d', '#ff6a3d', '#fff3c4'],
    ice: ['#aee6ff', '#5fb8e8', '#ffffff'],
    volt: ['#ffe14d', '#b79bff', '#ffffff'],
    stone: ['#d8c58a', '#9be8d8', '#ffffff'],
    hit: ['#ffe14d', '#ff9a3d', '#ffffff'],
  };
  const c = colors[kind] || colors.hit;
  const life = Math.max(0, 1 - t / 0.28);
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = life;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + t * 6;
    const r = 10 + (1 - life) * 34;
    ctx.strokeStyle = c[i % 3];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 4, Math.sin(a) * 4);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    ctx.stroke();
  }
  ctx.fillStyle = c[2];
  ctx.beginPath();
  ctx.arc(0, 0, 6 * life + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
