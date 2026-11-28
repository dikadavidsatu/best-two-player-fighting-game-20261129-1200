// main.js — boot and the frame loop for Ember Clash.
// Reads ?shot=<scene> for the deterministic screenshot scenes the maker
// uses (start / play / special / end), sizes the canvas to its 1280x720
// world, and runs the game at a fixed 60 Hz step with a real-time cap.

import { Game, SCREEN } from './game.js';
import { SoundEngine } from './audio.js';
import { Input } from './input.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const muted = params.get('mute') === '1';

const sound = new SoundEngine();
const input = new Input();
input.attach();
input.onFirstGesture = () => sound.unlock();

const game = new Game(canvas, sound, input);
if (muted) sound.muted = true;

// Fit the 1280x720 world into the window, letterboxed, crisp.
function resize() {
  const scale = Math.min(window.innerWidth / SCREEN.W, window.innerHeight / SCREEN.H);
  canvas.width = SCREEN.W;
  canvas.height = SCREEN.H;
  canvas.style.width = `${Math.floor(SCREEN.W * scale)}px`;
  canvas.style.height = `${Math.floor(SCREEN.H * scale)}px`;
}
window.addEventListener('resize', resize);
resize();

// Screenshot scenes: stage the game, then let it run a few frames so the
// particles, sparks and poses settle before the capture.
if (shot) {
  game.applyShot(shot);
  // In shot mode the intro banner is suppressed and the scene is frozen
  // mid-action by the scene setup itself; keep the loop running so embers,
  // rain and idle bob stay alive in the render.
}

let last = performance.now();
let acc = 0;
const STEP = 1 / 60;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  let guard = 0;
  while (acc >= STEP && guard < 4) {
    game.update(STEP);
    acc -= STEP;
    guard++;
  }
  game.draw();
  // Screen-reader status: announce the state for players who cannot see it.
  const label = game.state === 'fight'
    ? `Round ${game.round}, ${Math.ceil(game.timer)} seconds left`
    : game.state;
  if (statusEl.textContent !== label) statusEl.textContent = label;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Expose the game for debugging and for the screenshot harness.
window.__emberClash = game;
