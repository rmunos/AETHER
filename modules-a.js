/**
 * AETHER // Modules 02-04
 *  02 Edge-of-chaos melody (logistic map + Hénon attractor, anti-repetition motif memory, events placed in 3-D)
 *  03 Binaural beat & θ–γ shimmer (every partial pair beats at the same rate; breath-coupled swell)
 *  04 Shepard–Risset horizon (8 voices exactly one octave apart, raised-cosine spectral envelope)
 */
(function (global) {
  'use strict';
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const TAU = Math.PI * 2;
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const noteName = (f) => {
    const m = Math.round(69 + 12 * Math.log2(f / 440));
    return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  };

  // ==========================================================================================
  // 02 — Edge of chaos
  // ==========================================================================================
  const SCALES = {
    pentatonic: [0, 2, 4, 7, 9],
    dorian: [0, 2, 3, 5, 7, 9, 10],
    lydian: [0, 2, 4, 6, 7, 9, 11],
    phrygian: [0, 1, 4, 5, 7, 8, 10],
    chromatic12: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  };
  const ARCHETYPES = ['metallic', 'liquid', 'plucked', 'subglitch', 'breath'];

// Level trim after the v6.5 reverb calibration: until v6.4 an over-loud hall/room reverb carried this module's loudness.
  const CHAOS_TRIM = 7.2;
  const SHEPARD_TRIM = 4.06;
  // equal loudness at equal slider level (measured with ISO 532-1 loudness; see tests/loudness.py)
  const HYBRID_TRIM = 0.84;
  const ARCH_TRIM = { metallic: 0.299, liquid: 0.699, plucked: 0.649, subglitch: 2.61, breath: 0.702 };
  const PAC_OUT = { monroe: 0.263, gamelan: 0.508, waves: 0.31, breath: 0.332, hum: 1.19, air: 0.372, tones: 1.45 };

  class ChaosModule {
    constructor(engine) {
      this.engine = engine;
      this.ctx = engine.ctx;
      this.p = engine.params.chaos;
      const ctx = this.ctx;
      this.bus = ctx.createGain(); // stereo (non-3-D) path
      this.bus.gain.value = 0;
      this.bus.connect(engine.dryBus);
      this.bus.connect(engine.reverbSendGain);
      this.hallSend = ctx.createGain(); // 3-D path also feeds the hall a little
      this.hallSend.gain.value = 0.35;
      this.hallSend.connect(engine.reverbSendGain);
      this.slots = [6, 7, 8];
      this.slotIdx = 0;
      this.slotGain = this.slots.map((s) => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(engine.renderer.input(s));
        g.connect(this.hallSend);
        return g;
      });
      // warm source wave (all harmonics, ~10 dB per octave) instead of a buzzy sawtooth
      const nh = 40, re = new Float32Array(nh + 1), im = new Float32Array(nh + 1);
      for (let h = 1; h <= nh; h++) im[h] = Math.pow(h, -1.6);
      this.warmWave = ctx.createPeriodicWave(re, im);
      const len = Math.floor(ctx.sampleRate * 0.15);
      this.burst = ctx.createBuffer(1, len, ctx.sampleRate);
      const bd = this.burst.getChannelData(0);
      for (let i = 0; i < len; i++) bd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.018));
      this.next = 0;
      this.hx = 0.21; this.hy = 0.15;
      this.aval = 0; this.avalStep = 0;
      this.poly = [0, 0, 0]; this.stream = 0; this.elastic = 0;
      this.motif = [0, 7, 4, 12, 9];
      this.motifStep = 0;
      this.last = 0;
      this.noteUse = {};
      this.bigram = {};
    }

    _gainTarget() {
      return this.p.enabled ? this.p.gain : 0;
    }

    update(key) {
      const now = this.ctx.currentTime;
      const g = this._gainTarget();
      const ct = CHAOS_TRIM * (this.p.palette === 'hybrid' ? HYBRID_TRIM : 1); // the mix of timbres is denser
      this.bus.gain.setTargetAtTime(this.p.space3d ? 0 : g * 0.5 * ct, now, 0.05);
      this.slotGain.forEach((sg) => sg.gain.setTargetAtTime(this.p.space3d ? g * 0.9 * ct : 0, now, 0.05));
      if (key === 'enabled' && this.p.enabled) this.next = 0;
    }

    _pool() {
      const sc = SCALES[this.p.scale] || SCALES.pentatonic;
      const reg = this.p.register !== undefined ? this.p.register : 0.45;
      const lo = Math.round(-12 + reg * 30);
      const hi = lo + Math.round(22 + this.p.morph * 18);
      const pool = [];
      for (let n = lo; n <= hi; n++) if (sc.includes(((n % 12) + 12) % 12)) pool.push(n);
      return pool.length ? pool : [0];
    }

    _selectNote(x, y) {
      const pool = this._pool();
      const r = this.p.r;
      Object.keys(this.noteUse).forEach((k) => { this.noteUse[k] *= 0.88; if (this.noteUse[k] < 0.05) delete this.noteUse[k]; });
      Object.keys(this.bigram).forEach((k) => { this.bigram[k] *= 0.85; if (this.bigram[k] < 0.05) delete this.bigram[k]; });
      this.motifStep = (this.motifStep + 1) % this.motif.length;
      let cand = this.motif[this.motifStep];
      if (!pool.includes(cand)) { cand = pool[Math.floor(x * pool.length) % pool.length]; this.motif[this.motifStep] = cand; }
      const chaosNorm = clamp((r - 2.8) / 1.19, 0, 1);
      const maxRep = 3.2 - chaosNorm * 2.2;
      let mutated = false;
      if ((this.bigram[`${this.last}>${cand}`] || 0) > maxRep || (this.noteUse[cand] || 0) > maxRep + 0.6 || cand === this.last || (x > 1 - chaosNorm * 0.55 && y > 0.45)) {
        mutated = true;
        let best = pool[0], bestS = -Infinity;
        const target = (x * 0.65 + y * 0.35 + this.motifStep * 0.19) % 1;
        pool.forEach((m, i) => {
          if (m === this.last && pool.length > 1) return;
          const pos = i / Math.max(1, pool.length - 1);
          const iv = Math.abs(m - this.last);
          const cons = [2, 3, 4, 5, 7, 8, 9, 12, 14, 16, 19, 24].includes(iv) ? 0.25 : 0;
          const sc = (1 - Math.abs(pos - target)) * 1.4 + cons - (this.noteUse[m] || 0) * 1.35 - (this.bigram[`${this.last}>${m}`] || 0) * 2.1;
          if (sc > bestS) { bestS = sc; best = m; }
        });
        cand = best;
        this.motif[this.motifStep] = cand;
        if (y > 0.78 && chaosNorm > 0.5) {
          const tl = 4 + Math.floor(x * 4);
          while (this.motif.length < tl) this.motif.push(pool[Math.floor((x + y) * pool.length) % pool.length]);
          if (this.motif.length > tl) { this.motif.length = tl; this.motifStep %= tl; }
        }
      }
      this.noteUse[cand] = (this.noteUse[cand] || 0) + 1;
      this.bigram[`${this.last}>${cand}`] = (this.bigram[`${this.last}>${cand}`] || 0) + 1;
      this.last = cand;
      return { n: cand, mutated };
    }

    _interval(now, x) {
      const base = 1 / Math.max(0.3, this.p.rate);
      switch (this.p.rhythm) {
        case 'lorenz': {
          const sub = [0.25, 0.333, 0.5, 0.75, 1, 1.5, 2];
          return Math.max(0.05, base * sub[Math.floor(((x + Math.abs(this.hy)) * 3.7) % sub.length)]);
        }
        case 'polyrhythm': {
          const ratios = [1, 1.618034, 2.33333];
          let min = Infinity, s = 0;
          for (let i = 0; i < 3; i++) {
            if (this.poly[i] <= now) this.poly[i] = now + base * ratios[i];
            if (this.poly[i] < min) { min = this.poly[i]; s = i; }
          }
          this.stream = s;
          const dt = Math.max(0.04, min - now);
          this.poly[s] = min + base * ratios[s];
          return dt;
        }
        case 'elastic': {
          this.elastic = (this.elastic + 0.14) % TAU;
          return Math.max(0.042, base * (0.12 + 2.2 * Math.pow(0.55 - 0.45 * Math.cos(this.elastic), 1.85)));
        }
        case 'stochastic':
          return Math.max(0.05, base * (0.25 + x * 1.5));
        default: // avalanche
          if (this.aval > 0) {
            this.aval--;
            this.avalStep++;
            const f = x > 0.5 ? Math.pow(0.82, this.avalStep) : Math.pow(1.18, this.avalStep);
            return clamp(base * 0.28 * f, 0.05, 0.24);
          }
          this.aval = 2 + Math.floor(x * 5.5);
          this.avalStep = 0;
          return base * (1.6 + ((x * 1.618) % 1) * 2.8);
      }
    }

    _dest(x, y) {
      if (!this.p.space3d) {
        const pan = this.ctx.createStereoPanner();
        pan.pan.value = clamp((y * 2 - 1) * 0.9, -0.95, 0.95);
        pan.connect(this.bus);
        return pan;
      }
      // place the event on a sphere: azimuth from the Hénon state, elevation from the logistic state
      const i = this.slotIdx;
      this.slotIdx = (this.slotIdx + 1) % this.slots.length;
      const az = (y * 2 - 1) * Math.PI;
      const el = (x - 0.5) * 1.6;
      const d = 1.4 + 1.2 * ((x + y) % 1);
      const t = this.ctx.currentTime + 0.02;
      const r = this.engine.renderer;
      r.setPosition(this.slots[i], d * Math.cos(el) * Math.sin(az), d * Math.sin(el), -d * Math.cos(el) * Math.cos(az), 0, t);
      const g = this.ctx.createGain();
      g.connect(this.slotGain[i]);
      return g;
    }

    _trigger(now) {
      const ctx = this.ctx;
      const p = this.p;
      let x = this.engine.telemetry.lastChaosX;
      x = p.r * x * (1 - x);
      if (x <= 0.001 || x >= 0.999) x = 0.314159;
      this.engine.telemetry.lastChaosX = x;
      const nx = 1 - 1.28 * this.hx * this.hx + this.hy;
      this.hy = clamp(0.32 * this.hx, -1.5, 1.5);
      this.hx = clamp(nx, -1.5, 1.5);
      const y = ((this.hx + 1.5) / 3 + x * 0.618) % 1;
      const tel = this.engine.telemetry;
      const bin = Math.min(15, Math.floor(x * 16));
      const tot = tel.chaosBins.reduce((a, b) => a + b, 0);
      const surprise = -Math.log2(tel.chaosBins[bin] / tot);
      for (let i = 0; i < 16; i++) tel.chaosBins[i] *= 0.96;
      tel.chaosBins[bin] += 1;
      tel.bayesianSurprise = tel.bayesianSurprise * 0.7 + surprise * 0.3;

      const arch = p.palette === 'hybrid' ? ARCHETYPES[Math.floor(((x * 5 + y * 3) * 1.7) % 5)] : p.palette;
      const sel = this._selectNote(x, y);
      let n = sel.n;
      if (p.rhythm === 'polyrhythm') n += (this.stream - 1) * 12;
      const root = this.engine.params.root;
      let f = root * Math.pow(2, n / 12);
      const dest = this._dest(x, y);
      const env = ctx.createGain();
      const trim = ctx.createGain();
      trim.gain.value = ARCH_TRIM[arch] || 1;
      trim.connect(dest);
      env.connect(trim);
      const morph = p.morph;
      let end = now + 1;
      if (arch === 'metallic') {
        const car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain();
        // soft FM bell: integer ratios only and a low modulation index (harmonic, round, not metallic)
        const ratio = [1, 2, 1, 2, 3][Math.floor((y * 10) % 5)];
        car.frequency.value = f;
        mod.frequency.value = f * ratio;
        const dec = 1.0 + (1 - x) * 1.8;
        mg.gain.setValueAtTime(f * (0.15 + morph * 0.7), now);
        mg.gain.exponentialRampToValueAtTime(f * 0.01, now + dec * 0.5);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.2, now + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dec);
        mod.connect(mg); mg.connect(car.frequency); car.connect(env);
        car.start(now); mod.start(now); end = now + dec + 0.05; car.stop(end); mod.stop(end);
      } else if (arch === 'plucked') {
        const src = ctx.createBufferSource();
        src.buffer = this.burst;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = f;
        const m1 = ctx.createBiquadFilter(), m2 = ctx.createBiquadFilter();
        m1.type = 'bandpass'; m1.frequency.value = f; m1.Q.value = 14 + morph * 16;
        m2.type = 'bandpass'; m2.frequency.value = Math.min(9000, f * (y > 0.5 ? 2 : 3)); m2.Q.value = 12 + morph * 12;
        const atk = 0.004 + (1 - morph) * 0.015, dec = 0.35 + y * 0.7;
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.3, now + atk);
        env.gain.exponentialRampToValueAtTime(0.0001, now + atk + dec);
        src.connect(m1); src.connect(m2); osc.connect(m1); m1.connect(env); m2.connect(env);
        src.start(now); osc.start(now); end = now + atk + dec + 0.05; osc.stop(end);
      } else if (arch === 'subglitch') {
        const sub = ctx.createOscillator(), tone = ctx.createOscillator(), ce = ctx.createGain();
        while (f > root * 0.75) f /= 2;
        while (f < root * 0.37) f *= 2;
        const dec = 0.5 + (1 - x) * 0.6;
        sub.frequency.setValueAtTime(f * 2, now);
        sub.frequency.exponentialRampToValueAtTime(f, now + 0.07);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.34, now + 0.01);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dec);
        // two octaves above the drop, short and soft: gives the note definition on small headphones
        tone.frequency.value = f * 4;
        ce.gain.setValueAtTime(0.0001, now);
        ce.gain.linearRampToValueAtTime(0.05, now + 0.008);
        ce.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        sub.connect(env); tone.connect(ce); ce.connect(trim);
        sub.start(now); tone.start(now); end = now + dec + 0.05; sub.stop(end); tone.stop(now + 0.2);
      } else if (arch === 'breath') {
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), fm = ctx.createBiquadFilter();
        o1.setPeriodicWave(this.warmWave); o1.frequency.value = f;
        o2.frequency.value = f * (y > 0.5 ? 1.5 : 2);
        fm.type = 'bandpass'; fm.Q.value = 2.5 + morph * 3;
        fm.frequency.setValueAtTime(Math.min(4800, f * 2), now);
        fm.frequency.exponentialRampToValueAtTime(Math.min(6400, f * 4), now + 0.6);
        const sw = 0.35 + (1 - x) * 0.5, rel = 0.25 + y * 0.3;
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(0.2, now + sw);
        env.gain.exponentialRampToValueAtTime(0.0001, now + sw + rel);
        o1.connect(fm); o2.connect(fm); fm.connect(env);
        o1.start(now); o2.start(now); end = now + sw + rel + 0.05; o1.stop(end); o2.stop(end);
      } else { // liquid
        const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter();
        o1.setPeriodicWave(this.warmWave); o2.type = 'sine';
        const grace = morph > 0.5 ? (y > 0.5 ? -2 : 2) : 0;
        o1.frequency.setValueAtTime(f * Math.pow(2, grace / 12), now);
        o1.frequency.exponentialRampToValueAtTime(f, now + 0.07);
        o2.frequency.value = f * 2;
        f1.type = 'bandpass'; f1.Q.value = 3.5 + morph * 4;
        f1.frequency.setValueAtTime(320 + x * 1400, now);
        f1.frequency.exponentialRampToValueAtTime(480 + y * 1900, now + 0.35);
        f2.type = 'bandpass'; f2.Q.value = 6; f2.frequency.value = 900 + (1 - x) * 2100;
        const atk = 0.012 + (1 - morph) * 0.025, dec = 0.3 + (1 - x) * 0.5;
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.22, now + atk);
        env.gain.exponentialRampToValueAtTime(0.0001, now + atk + dec);
        o1.connect(f1); o2.connect(f1); o1.connect(f2); f1.connect(env); f2.connect(env);
        o1.start(now); o2.start(now); end = now + atk + dec + 0.05; o1.stop(end); o2.stop(end);
      }
      tel.recentDroplets.push({ x, y, freq: f, noteName: noteName(f), mutated: sel.mutated, archetype: arch, surprise, birth: performance.now() });
      if (tel.recentDroplets.length > 55) tel.recentDroplets.shift();
    }

    tick(now) {
      if (!this.p.enabled || !this.engine.isRunning) return;
      if (now >= this.next) {
        this._trigger(now + 0.01);
        this.next = now + this._interval(now, this.engine.telemetry.lastChaosX);
      }
    }
  }

  // ==========================================================================================
  // 03 — Binaural beat
  // ==========================================================================================
  // Each ear gets a steady chord: tone k is at c*m_k - b/2 in the left ear and c*m_k + b/2 in the right ear, so every
  // pair differs by exactly b Hz. Nothing in either ear alone varies at b: the beat exists only when both ears hear
  // their chord (binaural integration). Binaural beats are clearest for carriers of about 200-500 Hz (Licklider et al.
  // 1950; Oster 1973): the chord spans c, 1.5c, 2c, 2.5c with c = 216 Hz (2 x the tonal centre) by default.
  // The module goes to the dry bus only: a reverb or a stereo panner would mix the ears and make the beat acoustic.
  const BEAT_MULT = [1, 1.5, 2, 2.5];
  const BEAT_WEIGHT = [1, 0.85, 0.7, 0.55];
  // Rich sounds can carry the beat too (Monroe's recordings mixed the beats with pink noise and surf): ocean waves,
  // soft pink noise, breathing or humming are mixed in mono and sent through the frequency shifter
  // (beat-texture.js): left ear -b/2, right ear +b/2, so every component of the sound beats at b between the ears.
  const PAC_SOUNDS = ['tones', 'waves', 'air', 'breath', 'hum', 'monroe', 'gamelan'];
  const PAC_TRIM = { waves: 3.6, air: 1.8, breath: 3.3, hum: 5.8, gamelan: 0.6 }; // loudness about 1 dB below the tones (measured, K-weighted)
  // Gamelan between the ears: in Balinese gamelan, paired metallophones are tuned a few hertz apart so that every
  // note shimmers (ombak). Here the gamelan is played once, in mono, through the frequency shifter: the left ear gets
  // the lower partner, the right ear the higher one, so the shimmer is a binaural beat at the chosen rate and each ear
  // alone hears clean notes. Notes: major pentatonic on the tonal centre (just ratios), a slow core melody (pokok, 8
  // notes per breath), interlocking figuration (kotekan, 4 notes per pokok note), a gong at the start of each exhale.
  const GAM_RATIO = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];
  const GAM_N = 32; // figuration notes per breath

  /** mono pink noise (Kellet filter) that loops without a seam */
  function pinkMono(ctx, seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const F = Math.floor(ctx.sampleRate * 0.25);
    const g = new Float32Array(len + F);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < g.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      g[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
    }
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = g[i];
    for (let i = 0; i < F; i++) {
      const t = i / F;
      d[i] = g[i] * t + g[len + i] * (1 - t); // the end flows into the start
    }
    return buf;
  }

  class BinauralBeatModule {
    constructor(engine) {
      this.engine = engine;
      this.ctx = engine.ctx;
      this.p = engine.params.pac;
      const ctx = this.ctx;
      this.binBus = ctx.createGain();
      this.binBus.gain.value = 0;
      this.binBus.connect(engine.dryBus);
      const merger = ctx.createChannelMerger(2);
      merger.connect(this.binBus);
      this.swell = [ctx.createGain(), ctx.createGain()];
      this.oscs = [[], []];
      this.gains = [[], []];
      for (let ch = 0; ch < 2; ch++) {
        this.swell[ch].connect(merger, 0, ch);
        for (let k = 0; k < BEAT_MULT.length; k++) {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          g.gain.value = 0;
          o.connect(g);
          g.connect(this.swell[ch]);
          o.start();
          this.oscs[ch].push(o);
          this.gains[ch].push(g);
        }
      }
      // ---- rich sounds through the frequency shifter
      this.shifter = engine.beatShifter || null;
      this.richIn = ctx.createGain();
      if (this.shifter) {
        this.richIn.connect(this.shifter.node);
        this.shifter.node.connect(this.binBus);
      } else {
        this.richIn.connect(this.binBus); // without AudioWorklet the rich sounds play without the beat
      }
      const filt = (type, f, q, g) => {
        const bq = ctx.createBiquadFilter();
        bq.type = type;
        bq.frequency.value = f;
        bq.Q.value = q;
        if (g !== undefined) bq.gain.value = g;
        return bq;
      };
      const amp = (v) => {
        const gn = ctx.createGain();
        gn.gain.value = v;
        return gn;
      };
      this.noise = ctx.createBufferSource();
      this.noise.buffer = pinkMono(ctx, 10);
      this.noise.loop = true;
      // ocean waves: low-passed noise, one gentle wave per breath
      this.wLP = filt('lowpass', 900, 0.5);
      this.wG = amp(0);
      this.noise.connect(this.wLP);
      this.wLP.connect(this.wG);
      this.wG.connect(this.richIn);
      // soft pink noise (the "pink sound" of the Hemi-Sync recordings), slightly warm
      this.aLP = filt('lowpass', 2800, 0.5);
      this.aPk = filt('peaking', 380, 0.8, 3);
      this.aG = amp(0);
      this.noise.connect(this.aLP);
      this.aLP.connect(this.aPk);
      this.aPk.connect(this.aG);
      this.aG.connect(this.richIn);
      // breathing: a deep, slow breath with chest and throat resonances
      this.bF = [filt('bandpass', 320, 1.0), filt('bandpass', 650, 1.4), filt('bandpass', 1150, 1.8)];
      this.bFG = [amp(1), amp(0.8), amp(0.45)];
      this.bG = amp(0);
      this.bF.forEach((f, i) => {
        this.noise.connect(f);
        f.connect(this.bFG[i]);
        this.bFG[i].connect(this.bG);
      });
      this.bG.connect(this.richIn);
      // humming: the singing-voice model (lead, second voice, octave voice) humming an octave below the carrier
      this.hum = engine.humVoice || null;
      this.hG = amp(0);
      if (this.hum) {
        this.hum.node.connect(this.hG, 0, 0);
        this.hum.config({ vib: 3, breath: 0.25, effort: 0.15, singers: 3 });
      }
      this.hG.connect(this.richIn);
      this.humOn = false;
      this.humOffT = 0;
      // gamelan (one-shot bars and gongs, mono, through the shifter)
      this.gamG = amp(0);
      this.gamG.connect(this.richIn);
      this.gamBus = amp(1);
      this.gamBus.connect(this.gamG);
      this.gLast = null;
      this.gCycle = null;
      this.gDeg = 2;
      this.pokok = [0, 0, 0, 0, 0, 0, 0, 0];
      this.noise.start();
      this._retune(true);
    }

    _gNote(d, oct) {
      const root = this.engine.params.root || 108;
      return root * Math.pow(2, oct + Math.floor(d / 5)) * GAM_RATIO[((d % 5) + 5) % 5];
    }

    /** metallophone bar: partials 1, ~4 and ~10 (tuned bar, soft mallet), no beating inside one ear */
    _gBar(t, f, vel, tau, bright) {
      const ctx = this.ctx;
      const out = ctx.createGain();
      out.gain.value = vel;
      out.connect(this.gamBus);
      [[1, 1, tau], [3.98, 0.16 * bright, tau * 0.25], [9.9, 0.04 * bright, tau * 0.08]].forEach(([m, a, tt]) => {
        const fm = f * m;
        if (fm > 7000 || a <= 0) return;
        const o = ctx.createOscillator();
        o.frequency.value = fm;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(a, t + 0.003);
        g.gain.setTargetAtTime(0, t + 0.003, tt);
        o.connect(g); g.connect(out);
        o.start(t); o.stop(t + 0.003 + tt * 7);
      });
      const src = ctx.createBufferSource();
      src.buffer = this.noise.buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.06 * bright, t);
      ng.gain.setTargetAtTime(0, t + 0.002, 0.004);
      src.connect(bp); bp.connect(ng); ng.connect(out);
      src.start(t, Math.random() * 8, 0.05);
    }

    _gGong(t, f, vel) {
      const ctx = this.ctx;
      const out = ctx.createGain();
      out.gain.value = vel;
      out.connect(this.gamBus);
      [[1, 1, 7], [2, 0.35, 3.5], [3, 0.12, 1.8], [4.2, 0.05, 0.8]].forEach(([m, a, tt], i) => {
        const o = ctx.createOscillator();
        if (i === 0) {
          o.frequency.setValueAtTime(f * 1.012, t);
          o.frequency.exponentialRampToValueAtTime(f, t + 0.25);
        } else o.frequency.value = f * m;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(a, t + 0.02);
        g.gain.setTargetAtTime(0, t + 0.02, tt);
        o.connect(g); g.connect(out);
        o.start(t); o.stop(t + 0.02 + tt * 7);
      });
    }

    /** a new core melody for one breath: a random walk on the scale, the gong tone (root or octave) at the exhale */
    _gPokok(gongIdx) {
      const P = [];
      let d = this.gDeg;
      for (let i = 0; i < 8; i++) {
        const st = [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)];
        d = clamp(d + st, 0, 7);
        P.push(d);
      }
      P[gongIdx] = Math.abs(P[gongIdx] - 5) < Math.abs(P[gongIdx]) ? 5 : 0;
      this.gDeg = P[7];
      this.pokok = P;
    }

    _gamelanTick(now) {
      const br = this.engine.breath;
      if (!br) return;
      const d = br.durations();
      const cyc = d.cycle;
      const ph = br.phaseAt(now);
      const jNow = Math.floor(ph * GAM_N);
      const jEnd = Math.floor((ph + 0.15 / cyc) * GAM_N);
      if (this.gLast === null || this.gLast < jNow - 2 || this.gLast > jEnd + GAM_N) this.gLast = jNow;
      const gongPos = Math.round(((d.inhale + d.holdIn) / cyc) * GAM_N) % GAM_N;
      const noteDur = cyc / GAM_N;
      for (let j = this.gLast + 1; j <= jEnd; j++) {
        const t = Math.max(now + 0.005, now + (j / GAM_N - ph) * cyc);
        const pos = ((j % GAM_N) + GAM_N) % GAM_N;
        const cycle = Math.floor(j / GAM_N);
        if (this.gCycle !== cycle) { this.gCycle = cycle; this._gPokok(Math.floor(gongPos / 4)); }
        const pi = Math.floor(pos / 4), s = pos % 4;
        const p = this.pokok[pi], q = this.pokok[(pi + 1) % 8];
        const jit = 0.002 * (Math.random() - 0.5);
        if (pos === gongPos) this._gGong(t, this._gNote(0, 0), 0.9);
        if (pos === 0) this._gGong(t, this._gNote(0, 1), 0.3);
        if (s === 0) this._gBar(t + jit, this._gNote(p, 1), 0.75, 2.2, 0.6);
        // interlocking figuration (norot): the pokok note and its upper neighbour, sometimes anticipating the next
        const fig = this.figAnt && s >= 2 ? q : s % 2 === 0 ? p + 1 : p;
        if (s === 0) this.figAnt = q !== p && Math.random() < 0.4;
        const vel = (s === 0 ? 0.62 : 0.48) * (1 + 0.08 * (Math.random() - 0.5));
        this._gBar(t + jit, this._gNote(fig, 2), vel, Math.min(0.9, 3 * noteDur), 0.8);
      }
      this.gLast = Math.max(this.gLast, jEnd);
    }

    _sound() {
      return PAC_SOUNDS.includes(this.p.sound) ? this.p.sound : 'monroe';
    }

    /** the humming choir runs only while it is heard (switched off 0.8 s after it fades) */
    _humTick(now) {
      if (!this.hum) return;
      const want = !!(this.p.enabled && this._sound() === 'hum');
      if (want) {
        this.humOffT = 0;
        if (!this.humOn) {
          this.humOn = true;
          this.hum.setActive([true, false, false, false]);
        }
      } else if (this.humOn) {
        if (!this.humOffT) this.humOffT = now + 0.8;
        else if (now >= this.humOffT) {
          this.humOn = false;
          this.humOffT = 0;
          this.hum.setActive([false, false, false, false]);
        }
      }
    }

    _retune(immediate) {
      const now = this.ctx.currentTime;
      const tc = immediate ? 0.001 : 0.05;
      const c = this.p.baseFreq || 2 * this.engine.params.root;
      if (this.hum) this.hum.f0[0].setTargetAtTime(clamp(c / 2, 70, 250), now, tc);
      const half = (this.p.theta || 6) / 2;
      const h = clamp(this.p.harmonics !== undefined ? this.p.harmonics : 0.8, 0, 1);
      const w = BEAT_WEIGHT.map((x, k) => (k === 0 ? x : x * h));
      const norm = 0.55 / Math.sqrt(w.reduce((a, x) => a + x * x, 0)); // about -8 dB rms per ear at full level
      for (let k = 0; k < BEAT_MULT.length; k++) {
        const f = c * BEAT_MULT[k];
        this.oscs[0][k].frequency.setTargetAtTime(f - half, now, tc);
        this.oscs[1][k].frequency.setTargetAtTime(f + half, now, tc);
        this.gains[0][k].gain.setTargetAtTime(w[k] * norm, now, tc);
        this.gains[1][k].gain.setTargetAtTime(w[k] * norm, now, tc);
      }
    }

    update(key) {
      const now = this.ctx.currentTime;
      const on = this.p.enabled;
      this.binBus.gain.setTargetAtTime(on ? this.p.gain * (PAC_OUT[this._sound()] || 1) : 0, now, 0.08);
      if (['baseFreq', 'theta', 'harmonics', 'enabled', 'root', 'init'].includes(key)) this._retune(false);
    }

    tick(now, elapsed, isBg, b) {
      const p = this.p;
      const tel = this.engine.telemetry;
      tel.gammaEnvelope = 0;
      tel.pacIndex = 0;
      this._humTick(now);
      if (!p.enabled) return;
      const snd = this._sound();
      const layered = snd === 'monroe';
      const lung = b ? b.lung : 0.5;
      const stage = b ? b.stage : 'exhale';
      const bp = b ? b.p : 0.5;
      const bd = clamp(p.breath || 0, 0, 1);
      const tc = isBg ? 0.06 : 0.03;
      const T = (prm, v, t = 0.12) => prm.setTargetAtTime(v, now, t);
      if (this.shifter) T(this.shifter.beat, clamp(p.theta || 6, 0.5, 30), 0.05);
      // pure tones; breath swell: the same slow level change in both ears, at the breath rate (far below the beat)
      const toneLvl = snd === 'tones' ? 1 : layered ? 0.5 : 0;
      T(this.gamG.gain, (snd === 'gamelan' ? 1 : 0) * PAC_TRIM.gamelan, 0.1);
      if (snd === 'gamelan') this._gamelanTick(now);
      else this.gLast = null;
      const swell = (1 - bd * 0.25 + bd * 0.25 * lung) * toneLvl;
      this.swell[0].gain.setTargetAtTime(swell, now, tc);
      this.swell[1].gain.setTargetAtTime(swell, now, tc);
      // ocean waves: the wave builds on the inhale, rolls over softly and washes out on the exhale
      const sm = (e0, e1, v) => { const u = clamp((v - e0) / (e1 - e0), 0, 1); return u * u * (3 - 2 * u); };
      let h;
      if (stage === 'inhale') h = 0.2 + 0.5 * sm(0, 1, bp);
      else if (stage === 'holdIn') h = 0.7;
      else if (stage === 'exhale') h = bp < 0.3 ? 0.7 + 0.3 * sm(0, 0.3, bp) : 0.2 + 0.8 * (1 - sm(0.3, 1, bp));
      else h = 0.2;
      const wLvl = snd === 'waves' ? 1 : layered ? 0.8 : 0;
      T(this.wG.gain, wLvl * PAC_TRIM.waves * (0.3 + 0.55 * h));
      T(this.wLP.frequency, 500 + 1500 * Math.pow(h, 1.5));
      // soft pink noise: steady, breathing slightly
      const aLvl = snd === 'air' ? 1 : layered ? 0.4 : 0;
      T(this.aG.gain, aLvl * PAC_TRIM.air * (1 - bd * 0.2 + bd * 0.2 * lung));
      // breathing: a deep "haa" on the exhale, a softer, higher "hhh" on the inhale
      let be;
      if (stage === 'inhale') be = 0.35 + 0.5 * Math.sin(Math.PI * bp);
      else if (stage === 'exhale') be = 0.4 + 0.6 * Math.sin(Math.PI * Math.min(1, bp * 1.15));
      else be = 0.08;
      const ih = stage === 'inhale';
      T(this.bG.gain, (snd === 'breath' ? 1 : 0) * PAC_TRIM.breath * be, 0.1);
      T(this.bF[0].frequency, ih ? 420 : 320);
      T(this.bF[1].frequency, ih ? 900 : 650);
      T(this.bF[2].frequency, ih ? 1700 : 1150);
      // humming: swells through the exhale, softer while breathing in (the singers breathe in turn)
      T(this.hG.gain, (snd === 'hum' ? 1 : 0) * PAC_TRIM.hum * (0.45 + 0.55 * (1 - lung)), 0.15);
      if (this.hum && this.humOn) this.hum.vowel[0].setTargetAtTime(0.05 + 0.6 * (1 - lung), now, 0.2);
      tel.thetaPhase = (elapsed * p.theta * TAU) % TAU;
    }
  }

  // ==========================================================================================
  // 04 — Shepard–Risset horizon
  // ==========================================================================================
  const SHEPARD_VOICES = 8; // octaves spanned (3 chord notes per octave)
  const CHORD_SEMIS = [0, 12 * Math.log2(5 / 4), 12 * Math.log2(3 / 2), 12]; // root, just major third, fifth, octave

  class ShepardModule {
    constructor(engine) {
      this.engine = engine;
      this.ctx = engine.ctx;
      this.p = engine.params.fractal;
      const ctx = this.ctx;
      this.bus = ctx.createGain();
      this.bus.gain.value = 0;
      this.bus.connect(engine.dryBus);
      this.bus.connect(engine.reverbSendGain);
      this.offset = 0; // position of the glissando, in octaves
      this.voices = [];
      engine.telemetry.shepardVoices = [];
      for (let i = 0; i < SHEPARD_VOICES; i++) {
        const v = { i };
        v.pan = ctx.createStereoPanner();
        v.pan.connect(this.bus);
        v.parts = [1, 1.25, 1.5].map(() => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          g.gain.value = 0;
          o.connect(g);
          g.connect(v.pan);
          o.start();
          return { o, g };
        });
        this.voices.push(v);
        engine.telemetry.shepardVoices.push({ octavePos: i / SHEPARD_VOICES, freq: 0, amp: 0, ripple: 0 });
      }
      this.lastT = this.ctx.currentTime;
    }

    update() {
      const now = this.ctx.currentTime;
      this.bus.gain.setTargetAtTime(this.p.enabled ? this.p.gain * 0.5 * SHEPARD_TRIM : 0, now, 0.08);
    }

    tick(now, elapsed, isBg) {
      const p = this.p;
      const dt = Math.min(0.1, now - this.lastT);
      this.lastT = now;
      if (!p.enabled) return;
      // Harmonic staircase: the notes of the major triad of the tonal centre (root, third, fifth; just ratios 1,
      // 5/4, 3/2) in every octave, under a fixed raised-cosine envelope. Every few seconds all of them step up (or
      // down) to the next chord note with a short glide, so the chord rises forever without arriving and every
      // note always belongs to the chord (Shepard's discrete scale, here on chord notes; steps < 6 semitones keep
      // the direction unambiguous).
      const N = SHEPARD_VOICES;
      const SLOTS = 3 * N;
      const sp = p.speed || 0;
      const dir = sp < 0 ? -1 : 1;
      const stepsPerSec = Math.max(0.005, Math.abs(sp)) * 3;
      this.tau = (this.tau || 0) + stepsPerSec * dt;
      const period = 1 / stepsPerSec;
      const glideFrac = Math.min(0.4, 1.2 / period);
      const k0 = Math.floor(this.tau);
      const u = this.tau - k0;
      const x = u < 1 - glideFrac ? 0 : (u - (1 - glideFrac)) / glideFrac;
      const g = x * x * (3 - 2 * x);
      const offset = dir * (k0 + g);
      const root = this.engine.params.root || 108;
      // spectral centre snapped to an octave of the tonal centre (so the chord stays in tune with the other modules)
      const centerOct = Math.round(Math.log2((p.center || root * 2) / root));
      const fLow = (root * Math.pow(2, centerOct)) / Math.pow(2, N / 2);
      const depth = p.depth;
      const tc = isBg ? 0.06 : 0.03;
      const sm = (e0, e1, v) => { const q = clamp((v - e0) / (e1 - e0), 0, 1); return q * q * (3 - 2 * q); };
      for (let j = 0; j < SLOTS; j++) {
        const v = this.voices[Math.floor(j / 3)];
        const pt = v.parts[j % 3];
        const P = ((((j + offset) % SLOTS) + SLOTS) % SLOTS);
        const oct = Math.floor(P / 3);
        const r = P - 3 * oct;
        const d = Math.min(2, Math.floor(r));
        const semis = 12 * oct + CHORD_SEMIS[d] + (r - d) * (CHORD_SEMIS[d + 1] - CHORD_SEMIS[d]);
        const pos = semis / (12 * N); // 0..1 over the log-frequency range
        const f = fLow * Math.pow(2, semis / 12);
        const bell = 0.5 - 0.5 * Math.cos(pos * TAU);
        // slow, irregular swells of each note (harmonic bloom)
        const rate = 0.18 * Math.pow(2, pos * 3);
        const ph = elapsed * rate * TAU + j * 0.785;
        const w = 0.5 + 0.5 * (0.52 * Math.sin(ph) + 0.26 * Math.sin(2 * ph + 0.8) + 0.14 * Math.sin(4 * ph + 1.9) + 0.08 * Math.sin(8 * ph + 0.4));
        // open voicing: thirds and fifths only where they are not rough (close intervals are rough in the bass)
        const cls0 = (((j + dir * k0) % 3) + 3) % 3; // chord note of this slot before the current step
        const cls1 = (((cls0 + dir) % 3) + 3) % 3;
        const cw = (c) => (c === 0 ? 1 : c === 2 ? sm(170, 340, f) : sm(300, 520, f));
        const a = bell * ((1 - g) * cw(cls0) + g * cw(cls1)) * (1 - depth * 0.6 + depth * 0.6 * Math.pow(w, 1.8)) * 0.12;
        pt.o.frequency.setTargetAtTime(Math.min(9000, f), now, tc);
        pt.g.gain.setTargetAtTime(a, now, tc);
        if (j % 3 === 0) {
          const tv = this.engine.telemetry.shepardVoices[j / 3];
          tv.octavePos = pos;
          tv.freq = f;
          tv.amp = a / 0.1;
          tv.ripple = depth * (2 * w - 1);
        }
      }
      this.voices.forEach((v, i) => v.pan.pan.setTargetAtTime(Math.sin((i / N) * TAU + elapsed * 0.05) * 0.6, now, 0.1));
    }
  }

  global.AetherModules = Object.assign(global.AetherModules || {}, { ChaosModule, BinauralBeatModule, ShepardModule, SCALES, noteName });
})(typeof window !== 'undefined' ? window : globalThis);
