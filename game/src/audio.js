// audio.js — every sound in Ember Clash is synthesised live with WebAudio.
// No audio files ship in the game, so there is nothing to download and the
// whole soundtrack is a few hundred lines of oscillators and noise.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.muted = false;
    this.musicOn = false;
    this.musicTimer = null;
    this.step = 0;
    this.unlocked = false;
  }

  // Browsers require a user gesture before audio starts; call from any key
  // or click handler. Safe to call repeatedly.
  unlock() {
    if (this.unlocked) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.9;
      this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.16;
      this.musicGain.connect(this.master);
      this.unlocked = true;
    } catch (e) {
      this.unlocked = false;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  // --- primitive voices -------------------------------------------------

  tone(freq, dur, type, vol, slideTo, when = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.now() + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.sfxGain);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  noise(dur, vol, filterFreq, type = 'bandpass', when = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.now() + when;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type; filt.frequency.value = filterFreq; filt.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt); filt.connect(g); g.connect(this.sfxGain);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }

  // --- named game sounds --------------------------------------------------

  punch() { this.noise(0.09, 0.7, 900); this.tone(160, 0.10, 'sine', 0.8, 60); }
  kick() { this.noise(0.13, 0.8, 500); this.tone(110, 0.14, 'sine', 0.9, 45); }
  whiff() { this.noise(0.10, 0.25, 1800, 'highpass'); }
  block() { this.tone(1180, 0.08, 'square', 0.18, 900); this.noise(0.06, 0.3, 3200, 'highpass'); }
  jump() { this.tone(280, 0.12, 'sine', 0.25, 520); }
  dash() { this.noise(0.12, 0.3, 2400, 'bandpass'); }
  fireball() { this.noise(0.35, 0.5, 700); this.tone(320, 0.35, 'sawtooth', 0.16, 90); }
  shockwave() { this.tone(70, 0.4, 'sine', 1.0, 30); this.noise(0.3, 0.6, 300, 'lowpass'); }
  freeze() { this.tone(1400, 0.3, 'triangle', 0.25, 2200); this.noise(0.25, 0.2, 5000, 'highpass'); }
  zap() { this.noise(0.12, 0.6, 4000, 'highpass'); this.tone(900, 0.12, 'sawtooth', 0.2, 180); }
  ko() {
    this.tone(90, 0.7, 'sine', 1.0, 28);
    this.noise(0.5, 0.9, 240, 'lowpass');
    this.tone(440, 0.5, 'square', 0.12, 110, 0.05);
  }
  roundBell() { this.tone(1244, 0.5, 'sine', 0.35); this.tone(1866, 0.4, 'sine', 0.15, null, 0.02); }
  select() { this.tone(660, 0.07, 'square', 0.2); this.tone(880, 0.09, 'square', 0.2, null, 0.07); }
  confirm() { this.tone(523, 0.1, 'square', 0.22); this.tone(784, 0.14, 'square', 0.22, null, 0.1); }
  counter() { this.tone(1568, 0.16, 'square', 0.2, 1200); this.noise(0.1, 0.4, 3000, 'highpass'); }
  meterFull() { this.tone(880, 0.12, 'triangle', 0.3, 1760); }
  crowd() { this.noise(0.9, 0.16, 800, 'bandpass'); }

  // --- music: a 16-step loop, bass + hats + a sparse lead ----------------
  // A-minor pentatonic drive at 132 BPM. Scheduled step by step so it stays
  // in time without a lookahead scheduler; good enough for a menu loop.
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    this.step = 0;
    const stepDur = 60 / 132 / 4;
    const bass = [55, 0, 55, 0, 65.4, 0, 55, 0, 49, 0, 49, 0, 58.3, 0, 73.4, 0];
    const lead = [220, 0, 0, 261.6, 0, 0, 329.6, 0, 0, 392, 0, 329.6, 0, 261.6, 0, 0];
    const tick = () => {
      if (!this.musicOn || !this.ctx || this.muted) {
        if (this.musicOn) this.musicTimer = setTimeout(tick, stepDur * 1000);
        return;
      }
      const i = this.step % 16;
      const b = bass[i];
      if (b) this.musicTone(b, stepDur * 1.8, 'triangle', 0.5);
      if (i % 4 === 2) this.musicTone(880 + (i % 8) * 40, stepDur, 'sine', 0.10);
      const l = lead[i];
      if (l && this.step > 32) this.musicTone(l, stepDur * 1.4, 'square', 0.05);
      if (i % 2 === 0) this.musicHat();
      this.step++;
      this.musicTimer = setTimeout(tick, stepDur * 1000);
    };
    tick();
  }

  musicTone(freq, dur, type, vol) {
    if (!this.ctx) return;
    const t0 = this.now();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.musicGain);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  musicHat() {
    if (!this.ctx) return;
    const t0 = this.now();
    const len = Math.floor(this.ctx.sampleRate * 0.03);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 6000;
    const g = this.ctx.createGain(); g.gain.value = 0.12;
    src.connect(f); f.connect(g); g.connect(this.musicGain);
    src.start(t0);
  }

  stopMusic() {
    this.musicOn = false;
    if (this.musicTimer) clearTimeout(this.musicTimer);
    this.musicTimer = null;
  }
}
