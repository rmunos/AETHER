/**
 * AETHER // Breath following (microphone)
 *
 * BreathFollower turns a stream of microphone levels into breaths. The listener breathes in quietly through the
 * nose and out softly through the mouth ("haaa"): each exhale is a burst of breath noise above the room's floor.
 *  - level: energy in 200-2000 Hz (dB), smoothed (time constant 0.12 s);
 *  - floor: tracks the quietest level (falls at once, rises at 0.5 dB/s);
 *  - exhale: level more than `on` dB above the floor, ending when it stays below `on - 3` dB for 0.25 s;
 *    `on` adapts to the exhales heard (half the median peak, at least 5 dB), so a quieter nasal inhale is ignored;
 *  - estimates: exhale duration = median of the last 4 exhales; breath cycle = median of the last 4 intervals
 *    between exhale onsets; inhale = cycle - exhale.
 *
 * BreathSync locks the shared BreathClock to the follower: in 'follow' mode the clock takes the listener's
 * durations and its exhales start when the listener's do (phase corrections spread over about a second, so sounds
 * never jump); in 'lead' mode, once locked, the clock stays up to 8 % slower than the listener, moving step by step
 * towards the pattern set in the breath pacer (pacing and leading, as in hypnosis); if the listener stops following
 * for three breaths, it goes back to following.
 */
(function (global) {
  'use strict';
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

  class BreathFollower {
    constructor(opts = {}) {
      this.onExhale = opts.onExhale || null;
      this.reset();
    }

    reset() {
      this.lvl = null;
      this.floor = null;
      this.t = null;
      this.active = false;
      this.below = 0;
      this.start = 0;
      this.peak = 0;
      this.peaks = [];
      this.exhales = []; // { start, end, peak }
      this.onsets = [];
      this.lastOnset = -1e9;
      this.est = null;
      this.state = 'listening';
      this.activity = 0;
    }

    get on() {
      return this.peaks.length ? Math.max(5, 0.5 * median(this.peaks)) : 8;
    }

    /** one frame: time t (s), band level in dB */
    push(t, db) {
      const dt = this.t === null ? 0.05 : clamp(t - this.t, 0, 0.5);
      this.t = t;
      if (!Number.isFinite(db) || db < -140) return this.activity; // no signal yet (the input is starting)
      const a = 1 - Math.exp(-dt / 0.12);
      this.lvl = this.lvl === null ? db : this.lvl + a * (db - this.lvl);
      // the floor falls at once and rises slowly (fast if it is implausibly far below the level)
      const rise = this.floor !== null && this.lvl - this.floor > 30 ? 10 : 0.5;
      this.floor = this.floor === null ? this.lvl : Math.min(this.floor + rise * dt, this.lvl);
      const A = this.lvl - this.floor;
      this.activity = A;
      const on = this.on;
      if (!this.active) {
        if (A > on && t - this.lastOnset > 1.2) {
          this.active = true;
          this.start = t - 0.1; // the smoothing delays the crossing by about 0.1 s
          this.peak = A;
          this.below = 0;
        }
      } else {
        this.peak = Math.max(this.peak, A);
        this.below = A < on - 3 ? this.below + dt : 0;
        if (t - this.start > 15) { this.active = false; return A; } // a steady noise, not a breath: the floor will follow
        if (this.below >= 0.25) {
          this.active = false;
          const end = t - this.below + 0.25; // the level falls below the threshold a little before the end
          const dur = end - this.start;
          if (dur >= 0.6 && dur <= 15) this._exhale(this.start, end, this.peak);
        }
      }
      if (this.est && t - this.lastOnset > 2.5 * this.est.cycle + 2) this.state = 'lost';
      return A;
    }

    _exhale(start, end, peak) {
      this.peaks.push(peak);
      if (this.peaks.length > 8) this.peaks.shift();
      this.exhales.push({ start, end, peak });
      if (this.exhales.length > 8) this.exhales.shift();
      if (this.onsets.length) {
        const iv = start - this.onsets[this.onsets.length - 1];
        if (iv < 2 || iv > 30) this.onsets.length = 0; // a gap or a false start: begin again
      }
      this.onsets.push(start);
      if (this.onsets.length > 6) this.onsets.shift();
      this.lastOnset = start;
      const iv = this.onsets.slice(1).map((x, i) => x - this.onsets[i]).slice(-4);
      const ex = this.exhales.slice(-4).map((e) => e.end - e.start);
      if (iv.length >= 2) {
        const cycle = median(iv);
        const exhale = clamp(median(ex), 1, cycle - 1);
        this.est = { cycle, exhale, inhale: cycle - exhale };
        this.state = 'following';
      }
      if (this.onExhale) this.onExhale(start, end);
    }
  }

  class BreathSync {
    /** clock: BreathClock; params: the breath pacer settings (target pattern); opts.mode: 'follow' | 'lead' */
    constructor(clock, params, opts = {}) {
      this.clock = clock;
      this.params = params;
      this.mode = opts.mode || 'lead';
      this.follower = new BreathFollower({ onExhale: (t0) => this._onExhale(t0) });
      this.guide = null;
      this.locked = 0;
      this.misses = 0;
      this.lastErr = 0;
    }

    target() {
      const p = this.params;
      return { inhale: clamp(p.inhaleSec || 5, 1, 20), exhale: clamp(p.exhaleSec || 5, 1, 20) };
    }

    _onExhale(t0) {
      const f = this.follower;
      const e = f.est;
      if (!e) return;
      // the guide's durations
      let g = { inhale: e.inhale, exhale: e.exhale };
      if (this.mode === 'lead' && this.locked >= 3) {
        const tg = this.target();
        const prev = this.guide || g;
        const step = (cur, meas, tgt) => (tgt > meas ? clamp(Math.min(tgt, Math.max(cur, meas) * 1.03), meas, meas * 1.08) : meas);
        g = { inhale: step(prev.inhale, e.inhale, tg.inhale), exhale: step(prev.exhale, e.exhale, tg.exhale) };
      }
      this.guide = g;
      this.clock.override = { inhale: g.inhale, holdIn: 0, exhale: g.exhale, holdOut: 0, cycle: g.inhale + g.exhale };
      // phase: the clock's exhale should start when the listener's does
      const d = this.clock.durations();
      const want = d.inhale / d.cycle;
      const have = this.clock.phaseAt(t0);
      let err = want - (have - Math.floor(have));
      err -= Math.round(err);
      this.lastErr = err;
      const gain = this.mode === 'lead' && this.locked >= 3 ? 0.4 : 0.8;
      this.clock.nudge(gain * err);
      if (Math.abs(err) < 0.12) { this.locked++; this.misses = 0; } else if (++this.misses >= 3) { this.locked = 0; this.misses = 0; }
    }

    /** frame from the microphone analysis */
    push(t, db) {
      this.follower.push(t, db);
      if (this.follower.state === 'lost' && this.clock.override) { this.clock.override = null; this.guide = null; this.locked = 0; }
    }

    stop() {
      this.clock.override = null;
      this.guide = null;
    }

    status() {
      const f = this.follower;
      const fmt = (x) => `${(Math.round(x * 10) / 10).toFixed(1)} s`;
      if (f.state === 'listening') return { text: 'listening… breathe out softly through the mouth', state: 'listening' };
      if (f.state === 'lost') return { text: 'lost your breath, listening again', state: 'lost' };
      const e = f.est;
      let text = `you: in ${fmt(e.inhale)} · out ${fmt(e.exhale)}`;
      if (this.mode === 'lead' && this.guide && this.locked >= 3) text += ` → leading: in ${fmt(this.guide.inhale)} · out ${fmt(this.guide.exhale)}`;
      else text += ' · following';
      return { text, state: 'following' };
    }
  }

  global.AetherBreath = { BreathFollower, BreathSync };
})(typeof window !== 'undefined' ? window : globalThis);
