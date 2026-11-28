// input.js — keyboard input for two players on one keyboard, plus the
// buffered-input layer that makes moves "come out when you mean them"
// (criterion 3): presses during hitstop or recovery are held for 120 ms and
// fire the moment the fighter is free again. Double-taps dash.
//
// Player 1: WASD to move, F punch, G kick, H special, S block/crouch.
// Player 2: arrows to move, J punch, K kick, L special, Down block/crouch.
// Both: Enter confirms menus, Esc pauses, M mutes, R restarts a finished match.
//
// Frame discipline: `poll()` runs once per frame and turns edge presses into
// queued actions; `endFrame()` clears the edge set at the end of the frame,
// so menu code that runs after `poll()` still sees this frame's presses.

export const KEYS_P1 = {
  left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
  punch: ['KeyF'], kick: ['KeyG'], special: ['KeyH'],
};
export const KEYS_P2 = {
  left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
  punch: ['KeyJ'], kick: ['KeyK'], special: ['KeyL'],
};

const BUFFER_WINDOW = 0.12; // seconds a pressed attack stays queued
const DASH_WINDOW = 0.28;   // seconds between two taps to dash

export class Input {
  constructor() {
    this.down = new Set();       // currently held codes
    this.pressed = new Set();    // codes pressed since last endFrame (edge)
    this.buffer = [];            // {player, action, t} queued attacks
    this.dashQueue = { 1: 0, 2: 0 }; // dash direction detected this frame
    this.time = 0;
    this._taps = { 1: { dir: 0, t: -9 }, 2: { dir: 0, t: -9 } };
    this.onFirstGesture = null;
    this._gestured = false;
  }

  attach() {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  detach() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
  }

  _onKeyDown = (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (!this._gestured) {
      this._gestured = true;
      if (this.onFirstGesture) this.onFirstGesture();
    }
    if (e.repeat) return;
    this.down.add(e.code);
    this.pressed.add(e.code);
  };

  _onKeyUp = (e) => {
    this.down.delete(e.code);
  };

  _onBlur = () => {
    this.down.clear();
    this.pressed.clear();
  };

  // Call once per frame with the frame's dt, before the game reads input.
  update(dt) {
    this.time += dt;
    this.buffer = this.buffer.filter((b) => this.time - b.t <= BUFFER_WINDOW);
  }

  // Turn this frame's edge presses into queued attacks and dash detections.
  // Does NOT clear `pressed`: menu code reads it later in the same frame.
  poll() {
    this.dashQueue = { 1: 0, 2: 0 };
    for (const code of this.pressed) {
      for (const [player, map] of [[1, KEYS_P1], [2, KEYS_P2]]) {
        for (const [action, codes] of Object.entries(map)) {
          if (!codes.includes(code)) continue;
          if (action === 'punch' || action === 'kick' || action === 'special') {
            this.buffer.push({ player, action, t: this.time });
          }
          if (action === 'left' || action === 'right') {
            const dir = action === 'left' ? -1 : 1;
            const tap = this._taps[player];
            if (tap.dir === dir && this.time - tap.t <= DASH_WINDOW) {
              this.dashQueue[player] = dir;
              tap.dir = 0;
              tap.t = -9;
            } else {
              tap.dir = dir;
              tap.t = this.time;
            }
          }
        }
      }
    }
  }

  // End of frame: forget the edge presses.
  endFrame() {
    this.pressed.clear();
  }

  // Held direction for a player: -1, 0 or 1, from the movement keys.
  axis(player) {
    const map = player === 1 ? KEYS_P1 : KEYS_P2;
    const left = map.left.some((c) => this.down.has(c));
    const right = map.right.some((c) => this.down.has(c));
    return (right ? 1 : 0) - (left ? 1 : 0);
  }

  held(player, action) {
    const map = player === 1 ? KEYS_P1 : KEYS_P2;
    return map[action].some((c) => this.down.has(c));
  }

  // The oldest buffered attack for a player, or null. Consumes it.
  takeBuffered(player) {
    const i = this.buffer.findIndex((b) => b.player === player);
    if (i === -1) return null;
    return this.buffer.splice(i, 1)[0];
  }

  // A dash detected this frame for a player: -1, 1 or 0. Consumes it.
  takeDash(player) {
    const d = this.dashQueue[player] || 0;
    this.dashQueue[player] = 0;
    return d;
  }

  // Menu keys: true once per press (consumes the edge).
  menuPressed(code) {
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }
}
