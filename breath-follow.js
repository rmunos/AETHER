/**
 * AETHER // Breath following (microphone)
 *
 * BreathFollower turns a stream of microphone levels into breaths. The listener breathes in quietly through the
 * nose and out softly through the mouth ("haaa"): each exhale is a burst of breath noise above the room's floor.
 *  - level: energy in 300-4000 Hz (dB, where breath noise stands out from room rumble), smoothed (0.12 s);
 *  - floor: tracks the quietest level (falls at once, rises at 0.5 dB/s);
 *  - breath sound: level more than `on` dB above the floor, ending when it stays below `on - 1.5` dB for 0.25 s;
 *    `on` adapts to the listener: before anything is heard, half of the loudest level in the last 10 s (3-8 dB);
 *    then 40 % of the loudest breath sound of the last 30 s (2.5-10 dB);
 *  - exhales are the louder breath sounds (peak at least 0.6 x the loudest of the last 30 s), so a quieter nasal
 *    inhale is ignored; earlier sounds are re-classified as louder ones arrive;
 *  - estimates (from the second exhale on): exhale duration = median of the last 4 exhales; breath cycle =
 *    median of the last 4 intervals between exhale onsets; inhale = cycle - exhale.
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
      this.bursts = []; // every breath sound heard: { start, end, peak }
      this.exhales = []; // the louder ones (mouth exhales)
      this.onsets = [];
      this.lastOnset = -1e9;
      this.est = null;
      this.state = 'listening';
      this.activity = 0;
      this.recent = []; // [t, activity] over the last 10 s
    }

    /** loudest breath sound in the last 30 s (dB above the room) */
    _maxPeak() {
      let mx = 0;
      for (const b of this.bursts) if (b.end > this.t - 30) mx = Math.max(mx, b.peak);
      return mx;
    }

    /** detection threshold: low enough for soft breathing, adapted to the listener */
    get on() {
      const mx = this._maxPeak();
      if (mx > 0) return clamp(0.4 * mx, 2.5, 10);
      let r = 0;
      for (const [, a] of this.recent) r = Math.max(r, a);
      return clamp(0.5 * r, 3, 8);
    }

    /** loudest breath heard over the last 3 s (dB above the room) */
    get recentPeak() {
      let mx = 0;
      for (const [t, a] of this.recent) if (t > this.t - 3) mx = Math.max(mx, a);
      return mx;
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
      this.recent.push([t, A]);
      while (this.recent.length && this.recent[0][0] < t - 10) this.recent.shift();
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
        this.below = A < on - 1.5 ? this.below + dt : 0;
        if (t - this.start > 15) { this.active = false; return A; } // a steady noise, not a breath
        if (this.below >= 0.25) {
          this.active = false;
          const end = t - this.below + 0.25; // the level falls below the threshold a little before the end
          const dur = end - this.start;
          if (dur >= 0.5 && dur <= 15) this._burst(this.start, end, this.peak);
        }
      }
      if (this.est && t - this.lastOnset > 2.5 * this.est.cycle + 2) this.state = 'lost';
      return A;
    }

    /**
     * A breath sound ended. Exhales are the louder sounds: those within 4.4 dB (x 0.6) of the loudest in the
     * last 30 s. Earlier sounds are re-classified each time, so a first inhale heard before any exhale is dropped
     * once the louder exhales appear.
     */
    _burst(start, end, peak) {
      this.bursts.push({ start, end, peak });
      if (this.bursts.length > 16) this.bursts.shift();
      const mx = this._maxPeak();
      const ex = this.bursts.filter((b) => b.peak >= 0.6 * mx);
      const isExhale = peak >= 0.6 * mx;
      // exhale onsets: drop intervals that are too short or too long (a gap: begin again)
      const on = [];
      ex.forEach((b) => {
        if (on.length && (b.start - on[on.length - 1] < 2 || b.start - on[on.length - 1] > 30)) on.length = 0;
        on.push(b.start);
      });
      this.onsets = on.slice(-6);
      this.exhales = ex.slice(-8);
      if (!isExhale) return;
      this.lastOnset = start;
      const iv = this.onsets.slice(1).map((x, i) => x - this.onsets[i]).slice(-4);
      const durs = this.exhales.slice(-4).map((e) => e.end - e.start);
      if (iv.length >= 1) {
        const cycle = median(iv);
        const exhale = clamp(median(durs), 1, cycle - 1);
        this.est = { cycle, exhale, inhale: cycle - exhale };
        this.state = 'following';
      } else if (this.state === 'lost') { // breathing again after a gap: measure afresh
        this.est = null;
        this.state = 'listening';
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
      if (f.state === 'listening') {
        const n = f.onsets.length;
        const heard = `breath heard ${f.recentPeak.toFixed(0)} dB above the room, exhale counted above ${f.on.toFixed(0)} dB`;
        return { text: n ? `exhale ${n} of 2 caught… (${heard})` : `listening… breathe out softly through the mouth (${heard})`, state: 'listening' };
      }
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
