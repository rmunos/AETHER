/**
 * AETHER // Modules 05-07
 *  05 Somatic sub-bass: 24-60 Hz with 2nd/3rd harmonics; steady, pulse, heartbeat or breath-coupled swell
 *  06 Sound textures: ocean surf paced by the breath (as in the Hemi-Sync tapes), pink-noise cavern with
 *     drifting vowel resonances, rain, wind
 *  07 Close-up & ritual: whisper, crackle, wood taps, frame drum, overtone chant — rendered binaurally close
 *     to the head (near-field cues) through renderer slots 9-11
 */
(function (global) {
  'use strict';
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const TAU = Math.PI * 2;

  function pinkBuffer(ctx, seconds, channels) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(channels, len, ctx.sampleRate);
    for (let ch = 0; ch < channels; ch++) {
      const d = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
      const fade = Math.floor(ctx.sampleRate * 0.05);
      for (let i = 0; i < fade; i++) d[i] = d[i] * (i / fade) + d[len - fade + i] * (1 - i / fade);
    }
    return buf;
  }

  // ==========================================================================================
  // 05 — Somatic sub-bass
  // ==========================================================================================
  class SomaticModule {
    constructor(engine) {
      this.engine = engine;
      this.ctx = engine.ctx;
      this.p = engine.params.sub;
      const ctx = this.ctx;
      this.bus = ctx.createGain();
      this.bus.gain.value = 0;
      this.bus.connect(engine.dryBus);
      this.lp1 = ctx.createBiquadFilter();
      this.lp2 = ctx.createBiquadFilter();
      [this.lp1, this.lp2].forEach((f) => { f.type = 'lowpass'; f.Q.value = 0.707; });
      this.pulse = ctx.createGain();
      this.pulse.gain.value = 0.85;
      this.lp1.connect(this.lp2);
      this.lp2.connect(this.pulse);
      this.pulse.connect(this.bus);
      // one oscillator carrying eight harmonics. On headphones the fundamental (24-60 Hz) is barely audible, so the
      // tone is carried by its harmonics (the ear restores the low pitch); Schroeder phases keep the peaks low, so
      // the tone can be loud without pushing the limiter
      const H = this.p.harm || [0.45, 0.6, 0.6, 0.55, 0.45, 0.35, 0.25, 0.18];
      const re = new Float32Array(H.length + 1);
      const im = new Float32Array(H.length + 1);
      H.forEach((a, k) => {
        const n = k + 1;
        const ph = (-Math.PI * n * (n - 1)) / H.length;
        re[n] = a * Math.sin(ph);
        im[n] = a * Math.cos(ph);
      });
      this.osc = ctx.createOscillator();
      this.osc.setPeriodicWave(ctx.createPeriodicWave(re, im)); // normalised: peak 1
      this.osc.connect(this.lp1);
      this.osc.start();
      this._retune(true);
    }

    _retune(immediate) {
      const now = this.ctx.currentTime;
      const tc = immediate ? 0.001 : 0.08;
      const f0 = this.p.freq;
      this.osc.frequency.setTargetAtTime(f0, now, tc);
      const cut = Math.min(340, f0 * 9.5);
      this.lp1.frequency.setTargetAtTime(cut, now, tc);
      this.lp2.frequency.setTargetAtTime(cut, now, tc);
    }

    update(key) {
      const now = this.ctx.currentTime;
      this.bus.gain.setTargetAtTime(this.p.enabled ? this.p.gain * 0.65 * (SUB_TRIM[this.p.pattern] || 1) : 0, now, 0.08);
      if (key === 'freq' || key === 'enabled') this._retune(false);
    }

    tick(now, elapsed, isBg, b) {
      const p = this.p;
      if (!p.enabled) return;
      let v = 0.85;
      if (p.pattern === 'pulse') {
        v = 0.55 + 0.45 * Math.sin(elapsed * p.pulse * TAU);
      } else if (p.pattern === 'heartbeat') {
        const bps = clamp(p.pulse, 0.6, 1.6); // beats per second (36-96 BPM)
        const ph = (elapsed * bps) % 1;
        // lub-dub with a little more sustain and lower peaks than before (v7.3): as loud, without pushing the limiter
        const lub = Math.exp(-ph / 0.1) * (ph < 0.45 ? 1 : 0);
        const dub = ph > 0.28 ? 0.7 * Math.exp(-(ph - 0.28) / 0.09) : 0;
        v = 0.2 + 0.8 * Math.max(lub, dub);
      } else if (p.pattern === 'breath') {
        const lung = b ? b.lung : 0.5;
        v = 0.3 + 0.7 * (1 - lung); // grows as you breathe out, softens as you breathe in
      }
      this.pulse.gain.setTargetAtTime(v, now, p.pattern === 'heartbeat' ? 0.008 : isBg ? 0.06 : 0.03);
    }
  }

  // ==========================================================================================
  // 06 — Sound textures
  // ==========================================================================================
  const VOWELS = [[300, 870], [500, 1000], [730, 1090], [530, 1840], [270, 2290]];
  function vowel(pos) {
    const n = VOWELS.length;
    const x = ((pos % n) + n) % n;
    const i = Math.floor(x), j = (i + 1) % n;
    const t = 0.5 - 0.5 * Math.cos((x - i) * Math.PI);
    return [VOWELS[i][0] + (VOWELS[j][0] - VOWELS[i][0]) * t, VOWELS[i][1] + (VOWELS[j][1] - VOWELS[i][1]) * t];
  }

// Level trim after the v6.5 reverb calibration: until v6.4 an over-loud hall/room reverb carried this module's loudness.
  const TEXTURE_TRIM = { surf: 2.74, cavern: 2.41, rain: 2.55, wind: 2.18 };
  const SUB_TRIM = { breath: 3.06, heartbeat: 6.6, pulse: 3.24, steady: 3.42 };
  const RITUAL_TRIM = { whisper: 0.219, throat: 0.26, shamanic: 2.6, crackle: 1.96, tapping: 0.862 };

  class TextureModule {
    constructor(engine) {
      this.engine = engine;
      this.ctx = engine.ctx;
      this.p = engine.params.ganzfeld;
      const ctx = this.ctx;
      this.bus = ctx.createGain();
      this.bus.gain.value = 0;
      this.bus.connect(engine.dryBus);
      this.revSend = ctx.createGain();
      this.revSend.gain.value = 0.5;
      this.bus.connect(this.revSend);
      this.revSend.connect(engine.reverbSendGain);
      this.noise = ctx.createBufferSource();
      this.noise.buffer = pinkBuffer(ctx, 8, 2);
      this.noise.loop = true;
      const split = ctx.createChannelSplitter(2);
      this.noise.connect(split);
      this.ch = [0, 1].map((c) => {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.value = 0.5;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 30;
        const g = ctx.createGain();
        g.gain.value = 0;
        const f1 = ctx.createBiquadFilter();
        f1.type = 'bandpass';
        const f2 = ctx.createBiquadFilter();
        f2.type = 'bandpass';
        const fg = ctx.createGain();
        fg.gain.value = 0;
        split.connect(hp, c);
        hp.connect(lp);
        lp.connect(g);
        split.connect(f1, c);
        split.connect(f2, c);
        f1.connect(fg);
        f2.connect(fg);
        return { lp, hp, g, f1, f2, fg };
      });
      const merger = ctx.createChannelMerger(2);
      this.ch.forEach((c, i) => { c.g.connect(merger, 0, i); c.fg.connect(merger, 0, i); });
      merger.connect(this.bus);
      this.noise.start();
      // rain drops: round-robin panners
      this.dropPans = [-0.8, -0.3, 0.3, 0.8].map((v) => {
        const pn = ctx.createStereoPanner();
        pn.pan.value = v;
        pn.connect(this.bus);
        return pn;
      });
      this.dropIdx = 0;
      this.nextDrop = 0;
    }

    update() {
      const now = this.ctx.currentTime;
      const trim = TEXTURE_TRIM[this.p.texture || 'surf'] || 5;
      this.bus.gain.setTargetAtTime(this.p.enabled ? this.p.gain * 0.6 * trim : 0, now, 0.1);
    }

    _drop(t) {
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      const f0 = 1800 + Math.random() * 3500;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.5, t + 0.03);
      const g = ctx.createGain();
      const lvl = 0.02 + 0.05 * Math.random() * Math.random();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(lvl, t + 0.001);
      g.gain.setTargetAtTime(0, t + 0.002, 0.012);
      o.connect(g);
      g.connect(this.dropPans[this.dropIdx]);
      this.dropIdx = (this.dropIdx + 1) % this.dropPans.length;
      o.start(t);
      o.stop(t + 0.1);
    }

    tick(now, elapsed, isBg, b) {
      const p = this.p;
      if (!p.enabled) return;
      const tex = p.texture || 'surf';
      const s = p.sweep;
      const dark = p.color; // 0 bright .. 1 dark
      const tc = isBg ? 0.08 : 0.05;
      const lung = b ? b.lung : 0.5;
      const ch = this.ch;
      if (tex === 'surf') {
        // one gentle wave per breath: it builds while you breathe in, rolls over softly at the start of the exhale
        // and washes out while you breathe out. Wave height h is continuous over the whole breath (no dip, no
        // sudden crash): level swings about 6 dB and the tone stays warm (low-pass at most ~2 kHz).
        const stage = b ? b.stage : 'exhale';
        const bp = b ? b.p : 0.5;
        const sm = (e0, e1, v) => { const u = clamp((v - e0) / (e1 - e0), 0, 1); return u * u * (3 - 2 * u); };
        ch.forEach((c, i) => {
          const lag = i ? 0.04 : 0; // the wave reaches the two ears slightly apart
          let h;
          if (stage === 'inhale') h = 0.2 + 0.5 * sm(0, 1, clamp(bp - lag, 0, 1));
          else if (stage === 'holdIn') h = 0.7;
          else if (stage === 'exhale') {
            const q = clamp(bp - lag, 0, 1);
            h = q < 0.3 ? 0.7 + 0.3 * sm(0, 0.3, q) : 0.2 + 0.8 * (1 - sm(0.3, 1, q));
          } else h = 0.2;
          let lvl = 0.3 + 0.55 * h;
          const cut = 500 + 1500 * Math.pow(h, 1.5);
          lvl *= 0.55 + 0.45 * s;
          c.g.gain.setTargetAtTime(lvl * 0.9, now, 0.12);
          c.lp.frequency.setTargetAtTime(cut * (1.25 - 0.6 * dark), now, 0.12);
          c.fg.gain.setTargetAtTime(0, now, tc);
        });
      } else if (tex === 'cavern') {
        const rate = 0.11 + s * 0.14;
        const [l1, l2] = vowel(elapsed * rate);
        const [r1, r2] = vowel(elapsed * rate * 0.77 + 2.3);
        const q = 2.5 + s * 9.5;
        [[l1, l2], [r1, r2]].forEach(([f1, f2], i) => {
          const c = ch[i];
          c.f1.frequency.setTargetAtTime(f1, now, 0.06);
          c.f2.frequency.setTargetAtTime(f2, now, 0.06);
          c.f1.Q.value = q;
          c.f2.Q.value = q;
          c.fg.gain.setTargetAtTime(s * 3.0, now, 0.1);
          c.g.gain.setTargetAtTime(0.75 * (1 - s * 0.8), now, 0.1);
          c.lp.frequency.setTargetAtTime(4500 * Math.pow(180 / 4500, dark), now, 0.1);
        });
      } else if (tex === 'rain') {
        ch.forEach((c, i) => {
          c.g.gain.setTargetAtTime(0.35 + 0.08 * Math.sin(elapsed * 0.13 + i), now, 0.2);
          c.lp.frequency.setTargetAtTime(7000 - 4000 * dark, now, 0.2);
          c.hp.frequency.setTargetAtTime(500, now, 0.2);
          c.fg.gain.setTargetAtTime(0, now, 0.1);
        });
        const rate = 8 + 50 * s;
        if (this.nextDrop < now) this.nextDrop = now;
        let guard = 0;
        while (this.nextDrop < now + 0.1 && guard++ < 20) {
          this._drop(this.nextDrop + 0.02);
          this.nextDrop += -Math.log(1 - Math.random() * 0.98) / rate;
        }
      } else { // wind
        ch.forEach((c, i) => {
          const gust = 0.5 + 0.3 * Math.sin(elapsed * 0.07 + i * 1.7) + 0.2 * Math.sin(elapsed * 0.19 + i);
          const g = (0.25 + 0.75 * gust * (0.4 + 0.6 * s));
          c.g.gain.setTargetAtTime(0.05, now, 0.2);
          c.f1.frequency.setTargetAtTime((250 + 900 * gust) * (1.2 - 0.6 * dark), now, 0.2);
          c.f1.Q.value = 2.2;
          c.f2.frequency.setTargetAtTime((700 + 1600 * gust) * (1.2 - 0.6 * dark), now, 0.2);
          c.f2.Q.value = 4;
          c.fg.gain.setTargetAtTime(g * 1.6, now, 0.2);
          c.lp.frequency.setTargetAtTime(1200, now, 0.2);
        });
      }
      if (tex !== 'rain') ch.forEach((c) => c.hp.frequency.setTargetAtTime(tex === 'surf' ? 40 : 30, now, 0.2));
    }
  }

  // ==========================================================================================
  // 07 — Close-up & ritual (binaural, near field)
  // ==========================================================================================
  class RitualModule {
    constructor(engine) {
      this.engine = engine;
      this.ctx = engine.ctx;
      this.p = engine.params.asmr;
      const ctx = this.ctx;
      const r = engine.renderer;
      this.slots = [9, 10, 11];
      this.inputs = this.slots.map((s) => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(r.input(s));
        return g;
      });
      this.noiseBuf = pinkBuffer(ctx, 4, 1);
      // continuous voice (whisper / overtone chant) -> slot 9
      this.voice = ctx.createGain();
      this.voice.connect(this.inputs[0]);
      this.wSrc = ctx.createBufferSource();
      this.wSrc.buffer = this.noiseBuf;
      this.wSrc.loop = true;
      this.wF1 = ctx.createBiquadFilter(); this.wF1.type = 'bandpass'; this.wF1.Q.value = 2;
      this.wF2 = ctx.createBiquadFilter(); this.wF2.type = 'bandpass'; this.wF2.Q.value = 2.4;
      this.wAir = ctx.createBiquadFilter(); this.wAir.type = 'bandpass'; this.wAir.Q.value = 1.2;
      this.wGain = ctx.createGain(); this.wGain.gain.value = 0;
      [this.wF1, this.wF2, this.wAir].forEach((f) => { this.wSrc.connect(f); f.connect(this.wGain); });
      this.wGain.connect(this.voice);
      this.wSrc.start();
      const root = engine.params.root;
      this.drone = ctx.createOscillator(); this.drone.type = 'sawtooth'; this.drone.frequency.value = root;
      this.droneSub = ctx.createOscillator(); this.droneSub.type = 'triangle'; this.droneSub.frequency.value = root / 2;
      this.bodyLP = ctx.createBiquadFilter(); this.bodyLP.type = 'lowpass'; this.bodyLP.frequency.value = 260; this.bodyLP.Q.value = 1.2;
      this.bodyG = ctx.createGain(); this.bodyG.gain.value = 0.42;
      this.ot = ctx.createBiquadFilter(); this.ot.type = 'bandpass'; this.ot.frequency.value = root * 6; this.ot.Q.value = 18;
      this.otG = ctx.createGain(); this.otG.gain.value = 3.2;
      this.whistle = ctx.createOscillator(); this.whistle.frequency.value = root * 6;
      this.whG = ctx.createGain(); this.whG.gain.value = 0.18;
      this.tGain = ctx.createGain(); this.tGain.gain.value = 0;
      this.drone.connect(this.ot); this.ot.connect(this.otG); this.otG.connect(this.tGain);
      this.drone.connect(this.bodyLP); this.droneSub.connect(this.bodyLP); this.bodyLP.connect(this.bodyG); this.bodyG.connect(this.tGain);
      this.whistle.connect(this.whG); this.whG.connect(this.tGain);
      this.tGain.connect(this.voice);
      [this.drone, this.droneSub, this.whistle].forEach((o) => o.start());
      this.next = 0;
      this.nextStep = 0;
      this.hIdx = 0;
      this.ear = false;
      this.evSlot = 1;
    }

    _dist() {
      return 0.12 + 1.3 * clamp(this.p.proximity, 0, 1);
    }

    update(key) {
      const now = this.ctx.currentTime;
      const g = this.p.enabled ? this.p.gain * (RITUAL_TRIM[this.p.palette] || 1.6) : 0;
      this.inputs.forEach((i) => i.gain.setTargetAtTime(g, now, 0.06));
      if (key === 'root') {
        const root = this.engine.params.root;
        this.drone.frequency.setTargetAtTime(root, now, 0.1);
        this.droneSub.frequency.setTargetAtTime(root / 2, now, 0.1);
      }
      if (key === 'palette') { this.next = 0; this.nextStep = 0; }
    }

    _place(slotIdx, az, el, d, t) {
      this.engine.renderer.setPosition(this.slots[slotIdx], d * Math.cos(el) * Math.sin(az), d * Math.sin(el), -d * Math.cos(el) * Math.cos(az), 0, t);
    }

    _eventSlot() {
      this.evSlot = this.evSlot === 1 ? 2 : 1;
      return this.evSlot;
    }

    _burst(dest, t, dur, f, q, lvl, shape = 1) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = f;
      flt.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(lvl, t + (shape ? 0.002 : dur * 0.5));
      g.gain.linearRampToValueAtTime(0, t + dur);
      src.connect(flt); flt.connect(g); g.connect(dest);
      src.start(t, Math.random() * 3, dur + 0.02);
    }

    _crackle(t, res) {
      const k = this._eventSlot();
      this._place(k, (Math.random() * 2 - 1) * Math.PI, (Math.random() - 0.3) * 0.8, this._dist(), t);
      const dest = this.inputs[k];
      this._burst(dest, t, 0.07 + Math.random() * 0.05, 1800 + res * 2600, 1.6, 0.3, 0);
      const n = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) this._burst(dest, t + i * (0.012 + Math.random() * 0.02), 0.012, 2400 + Math.random() * 3800 * (0.4 + res * 0.6), 2, 0.5 + Math.random() * 0.3);
    }

    _tap(t, res) {
      const ctx = this.ctx;
      const k = this._eventSlot();
      this.ear = !this.ear;
      const az = (this.ear ? -1 : 1) * (Math.PI / 2 + (Math.random() - 0.5) * 0.6);
      this._place(k, az, (Math.random() - 0.5) * 0.5, this._dist(), t);
      const dest = this.inputs[k];
      const offs = Math.random() < 0.35 ? [0, 0.065 + Math.random() * 0.025] : [0];
      offs.forEach((o, i) => {
        const t0 = t + o;
        const vel = i ? 0.68 : 1;
        const f = [480, 640, 820, 1080, 1320][Math.floor(Math.random() * 5)] * (0.9 + res * 0.25);
        const o1 = ctx.createOscillator(), g1 = ctx.createGain();
        o1.frequency.setValueAtTime(f * 1.18, t0);
        o1.frequency.exponentialRampToValueAtTime(f, t0 + 0.012);
        g1.gain.setValueAtTime(0.5 * vel, t0);
        g1.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065);
        o1.connect(g1); g1.connect(dest); o1.start(t0); o1.stop(t0 + 0.07);
        const o2 = ctx.createOscillator(), g2 = ctx.createGain();
        o2.type = 'triangle';
        o2.frequency.value = f * 2.32;
        g2.gain.setValueAtTime(0.25 * vel * (0.5 + res * 0.5), t0);
        g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.028);
        o2.connect(g2); g2.connect(dest); o2.start(t0); o2.stop(t0 + 0.032);
      });
    }

    _drum(t, res, beat) {
      const ctx = this.ctx;
      // frame drum in front-left / front-right, rattle on the opposite side
      const side = beat % 2 ? 1 : -1;
      this._place(1, side * 0.5, -0.1, Math.max(0.7, this._dist()), t);
      this._place(2, -side * 1.2, 0.2, Math.max(0.5, this._dist() * 0.8), t);
      const o = ctx.createOscillator(), b = ctx.createOscillator(), g = ctx.createGain(), bg = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.14);
      b.type = 'triangle'; b.frequency.setValueAtTime(184, t); b.frequency.exponentialRampToValueAtTime(92, t + 0.11);
      lp.type = 'lowpass'; lp.frequency.value = 300 + res * 300;
      g.gain.setValueAtTime(beat % 4 === 0 ? 1.0 : 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      bg.gain.setValueAtTime(0.45, t); bg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(lp); b.connect(bg); bg.connect(lp); lp.connect(g); g.connect(this.inputs[1]);
      o.start(t); b.start(t); o.stop(t + 0.24); b.stop(t + 0.14);
      this._burst(this.inputs[1], t, 0.012, 1200, 0.8, 0.25);
      this._burst(this.inputs[2], t + 0.08 + (Math.random() - 0.5) * 0.015, 0.05, 3200 + res * 2800, 1.4, 0.35 + res * 0.25);
    }

    tick(now, elapsed, isBg, b) {
      const p = this.p;
      if (!p.enabled) {
        if (!this._muted) {
          this.wGain.gain.setTargetAtTime(0, now, 0.05);
          this.tGain.gain.setTargetAtTime(0, now, 0.05);
          this._muted = true;
        }
        return;
      }
      this._muted = false;
      const pal = p.palette;
      const res = p.resonance;
      const tSched = now + 0.12;
      // continuous voice orbits slowly around the head at the chosen distance
      const orbit = elapsed * (pal === 'whisper' ? 0.16 : 0.07) * TAU;
      this._place(0, orbit, 0.05 * Math.sin(elapsed * 0.3), pal === 'throat' ? Math.max(0.6, this._dist() * 1.5) : this._dist(), tSched);
      if (pal === 'whisper') {
        this.tGain.gain.setTargetAtTime(0, now, 0.05);
        const syl = 0.55 + 0.45 * Math.sin(elapsed * 2.2) * Math.cos(elapsed * 3.7);
        const lung = b ? b.lung : 0.5;
        this.wGain.gain.setTargetAtTime((0.5 + 0.8 * lung) * syl * 0.8, now, 0.04);
        const v = vowel(elapsed * 0.42);
        this.wF1.frequency.setTargetAtTime(v[0] * 1.25, now, 0.06);
        this.wF2.frequency.setTargetAtTime(v[1] * 1.15, now, 0.06);
        this.wAir.frequency.setTargetAtTime(3200 + res * 3800, now, 0.05);
      } else if (pal === 'throat') {
        this.wGain.gain.setTargetAtTime(0.04, now, 0.05);
        this.tGain.gain.setTargetAtTime(0.75, now, 0.05);
        if (now >= this.nextStep) {
          const H = [6, 8, 9, 10, 12, 10, 9, 8];
          const h = H[this.hIdx % H.length];
          const f = this.engine.params.root * h;
          this.ot.frequency.setTargetAtTime(f, now, 0.08);
          this.ot.Q.setTargetAtTime(14 + res * 22, now, 0.08);
          this.whistle.frequency.setTargetAtTime(f, now, 0.08);
          this.whG.gain.setTargetAtTime(0.12 + res * 0.2, now, 0.08);
          this.hIdx = (this.hIdx + 1 + (Math.random() < 0.3 ? 1 : 0)) % H.length;
          this.nextStep = now + 1.4 + Math.random() * 1.4;
        }
      } else {
        this.wGain.gain.setTargetAtTime(0, now, 0.05);
        this.tGain.gain.setTargetAtTime(0, now, 0.05);
        if (pal === 'shamanic') {
          const period = 1 / clamp(p.rate, 1, 8);
          if (this.next < now) { this.next = now + 0.05; this.beat = 0; }
          while (this.next < now + 0.1) {
            this._drum(this.next, res, this.beat++);
            this.next += period;
          }
        } else if (now >= this.next) {
          if (pal === 'crackle') this._crackle(now + 0.03, res);
          else this._tap(now + 0.03, res);
          this.next = now + (1 / Math.max(0.5, p.rate)) * (0.6 + Math.random() * 0.8);
        }
      }
    }
  }


  // ==========================================================================================
  // 08 — Trance rhythm: a steady pulse (drum, drum and rattle, or bowls) that never repeats exactly
  // ==========================================================================================
  // Steady drumming at about 4 beats per second is used in shamanic traditions to induce trance (Harner 1980;
  // Maxfield 1990). The pulse stays steady; what varies, gently and all the time: micro-timing (correlated, as with
  // a human player), a slow tempo drift, accents and small phrase variations, and the sound of every stroke.
  // `variation` 0 = exactly repetitive, 1 = loose; default 0.35.
  const MEMBRANE = [1, 1.59, 2.14, 2.3, 2.65]; // modes of a circular membrane (ideal drum head)
  const MEMBRANE_TAU = [0.3, 0.2, 0.14, 0.12, 0.1]; // v7.3: longer ring (a fuller drum at the same peak level)
  const BOWL_NOTES = [2, 3, 2.5, 4]; // x tonal centre: octave, twelfth, major tenth, double octave (one chord)
  const BOWL_PATTERNS = [[0, 2, 1, 2], [0, 2, 1, 3], [0, 1, 2, 1], [0, 3, 1, 2]];
  const PHRASE_VARIANTS = ['accent3', 'accent13', 'flam', 'ghost', 'double'];
  const TRANCE_TRIM = { drum: 2.03, drumRattle: 1.71, bowls: 0.98 };
  // saturation drive (input scaling before the soft knee at 0.3; output scaled back by 1 / drive)
  const TRANCE_DRIVE = { drum: 0.9, drumRattle: 0.9, bowls: 0.25 };
  let SAT_CURVE = null;
  function satCurve() {
    const n = 4097;
    const c = new Float32Array(n);
    const a = 0.3;
    const cap = 0.6;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      const ax = Math.abs(x);
      c[i] = Math.sign(x) * (ax <= a ? ax : a + (cap - a) * Math.tanh((ax - a) / (cap - a)));
    }
    return c;
  }
  const gauss = () => {
    let u = 0;
    while (u === 0) u = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * Math.random());
  };

  class TranceModule {
    constructor(engine) {
      this.engine = engine;
      this.ctx = engine.ctx;
      this.p = engine.params.trance;
      const ctx = this.ctx;
      const r = engine.renderer;
      this.slots = [4, 5]; // free renderer slots (module 01 uses 0-3)
      this.outs = this.slots.map((s) => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(r.input(s));
        return g;
      });
      // soft saturation on each slot (as on tape): only the first milliseconds of a stroke reach the knee, so the
      // peaks come down without pumping and the drum sounds full at a level that does not push the master limiter
      this.drives = [];
      this.posts = [];
      this.inputs = this.outs.map((g) => {
        const drive = ctx.createGain();
        const sh = ctx.createWaveShaper();
        sh.curve = SAT_CURVE || (SAT_CURVE = satCurve());
        sh.oversample = '4x';
        const post = ctx.createGain();
        drive.connect(sh); sh.connect(post); post.connect(g);
        this.drives.push(drive);
        this.posts.push(post);
        return drive;
      });
      this.noiseBuf = pinkBuffer(ctx, 2, 1);
      this.rattleBufs = [0, 1, 2, 3, 4, 5].map(() => this._rattleBuffer());
      this.next = 0;
      this.beat = 0;
      this.jit = 0;
      this.variant = null;
      this.bowlPat = 0;
      this.lastPlace = 0;
      this.ph1 = Math.random() * TAU;
      this.ph2 = Math.random() * TAU;
      this.rot = Math.random() * TAU;
      this.log = []; // onset times of the main strokes (tests)
    }

    _rattleBuffer() {
      // seeds in a gourd: 10-18 tiny clicks spread over ~80 ms
      const ctx = this.ctx;
      const sr = ctx.sampleRate;
      const len = Math.floor(sr * 0.16);
      const buf = ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      const n = 10 + Math.floor(Math.random() * 9);
      for (let g = 0; g < n; g++) {
        const t0 = Math.max(0, Math.min(0.11, 0.035 + 0.022 * gauss()));
        const start = Math.floor(t0 * sr);
        const dur = Math.floor(sr * (0.0015 + 0.003 * Math.random()));
        const amp = 0.4 + 0.6 * Math.random();
        let prev = 0;
        for (let i = 0; i < dur && start + i < len; i++) {
          const w = Math.random() * 2 - 1;
          d[start + i] += amp * (w - prev) * Math.exp((-4 * i) / dur);
          prev = w;
        }
      }
      let pk = 0;
      for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(d[i]));
      for (let i = 0; i < len; i++) d[i] *= 0.6 / (pk + 1e-9);
      return buf;
    }

    _root() {
      return this.engine.params.root || 108;
    }

    update(key) {
      const now = this.ctx.currentTime;
      const inst = this.p.instrument || 'drumRattle';
      const g = this.p.enabled ? this.p.gain * (TRANCE_TRIM[inst] || 1) : 0;
      // a slow fade-in when the rhythm starts (no sudden first stroke)
      const tc = this.p.enabled && (key === 'enabled' || key === 'init' || key === 'instrument') ? 0.8 : 0.1;
      this.outs.forEach((o) => o.gain.setTargetAtTime(g, now, tc));
      const D = this.p.drive || TRANCE_DRIVE[inst] || 0.5;
      this.drives.forEach((d) => d.gain.setTargetAtTime(D, now, 0.05));
      this.posts.forEach((p) => p.gain.setTargetAtTime(1 / D, now, 0.05));
      if (key === 'instrument' || key === 'enabled') this.next = 0;
    }

    _tempo(elapsed, v) {
      const base = clamp(this.p.tempo || 4, 1, 6);
      const drift = 0.6 * Math.sin((TAU * elapsed) / 53 + this.ph1) + 0.4 * Math.sin((TAU * elapsed) / 31 + this.ph2);
      return base * (1 + 0.025 * v * drift);
    }

    _place(t, elapsed, inst) {
      if (t - this.lastPlace < 0.03) return;
      this.lastPlace = t;
      const r = this.engine.renderer;
      const put = (k, az, el, d) => r.setPosition(this.slots[k], d * Math.cos(el) * Math.sin(az), d * Math.sin(el), -d * Math.cos(el) * Math.cos(az), 0, t);
      if (inst === 'bowls') {
        // two bowls on opposite sides, turning slowly around you (one turn in 90 s)
        const a = this.rot + (TAU * elapsed) / 90;
        put(0, a + Math.PI / 2, 0.05, 1.5);
        put(1, a - Math.PI / 2, 0.05, 1.5);
      } else {
        // drum in front, swaying gently; rattle circling slowly around you (one turn in 64 s)
        put(0, 0.17 * Math.sin((TAU * elapsed) / 8.3), -0.15, 1.3);
        put(1, this.rot + (TAU * elapsed) / 64, 0.15, 0.9);
      }
    }

    _noise(dest, t, dur, f, q, lvl) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.value = f;
      flt.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(lvl, t + 0.002);
      g.gain.setTargetAtTime(0, t + 0.003, dur / 3);
      src.connect(flt); flt.connect(g); g.connect(dest);
      src.start(t, Math.random() * 1.5, dur * 3 + 0.02);
    }

    _drum(t, vel, v, grace) {
      const ctx = this.ctx;
      const f0 = 88 * (1 + gauss() * (0.004 + 0.018 * v)); // the head is struck at a slightly different place each time
      const edge = clamp(0.5 + gauss() * 0.12 * (0.25 + v), 0.2, 0.95); // centre (deep) .. edge (brighter)
      const out = ctx.createGain();
      out.connect(this.inputs[0]);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.5;
      lp.frequency.value = 900 + 2200 * (0.4 + 0.6 * vel) * (0.6 + 0.4 * edge);
      lp.connect(out);
      const amps = [1, 0.75 * edge, 0.6 * edge, 0.5 * edge, 0.4 * edge];
      MEMBRANE.forEach((m, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        const f = f0 * m;
        if (i === 0) {
          o.frequency.setValueAtTime(f * (1.2 + 0.15 * vel), t);
          o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
        } else {
          o.frequency.value = f;
        }
        const tau = MEMBRANE_TAU[i] * (0.92 + 0.16 * Math.random());
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(amps[i] * vel * (grace ? 0.8 : 1), t + 0.002);
        g.gain.setTargetAtTime(0, t + 0.002, tau);
        o.connect(g); g.connect(lp);
        o.start(t); o.stop(t + tau * 7 + 0.02);
      });
      // skin: the body of the stroke around 300-700 Hz; slap: the attack, 1.5-3.5 kHz
      this._noise(out, t, 0.1, 380 + 300 * edge, 1.1, 0.55 * vel);
      this._noise(out, t, 0.02, 1500 + 2000 * edge, 0.8, 0.35 * vel * (0.6 + edge));
    }

    _rattle(t, vel, v, k) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.rattleBufs[Math.floor(Math.random() * this.rattleBufs.length)];
      src.playbackRate.value = 1 + (Math.random() - 0.5) * (0.06 + 0.2 * v);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2200;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 8500;
      const g = ctx.createGain();
      g.gain.value = 0.42 * vel * (k % 2 ? 0.72 : 1) * (1 + gauss() * (0.04 + 0.12 * v));
      src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(this.inputs[1]);
      src.start(t);
    }

    _bowl(dest, t, f, vel, v) {
      const ctx = this.ctx;
      const out = ctx.createGain();
      out.gain.value = 0.2 * vel;
      out.connect(dest);
      const fn = f * (1 + gauss() * 0.0015 * v);
      // harmonic partials with a slow beating partner each (the shimmer of a bowl), soft mallet
      [[1, 1, 3.4, 0.7], [2, 0.28, 1.7, 1.0], [3, 0.08, 0.9, 1.3]].forEach(([h, a, tau, beat]) => {
        [0, beat].forEach((df, j) => {
          const o = ctx.createOscillator();
          o.frequency.value = fn * h + df;
          const g = ctx.createGain();
          const tt = tau * (0.9 + 0.2 * Math.random());
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(a * (j ? 0.55 : 1), t + 0.012);
          g.gain.setTargetAtTime(0, t + 0.012, tt);
          o.connect(g); g.connect(out);
          o.start(t); o.stop(t + tt * 7 + 0.05);
        });
      });
      this._noise(out, t, 0.02, 320, 0.7, 0.35);
    }

    _phrase(k, v) {
      // a new variant may start every 16 beats; most phrases keep the plain pattern
      if (k % 16 === 0) {
        this.variant = null;
        if (v > 0 && Math.random() < 0.8 * v) {
          this.variant = { type: PHRASE_VARIANTS[Math.floor(Math.random() * PHRASE_VARIANTS.length)], at: k + 4 + Math.floor(Math.random() * 12) };
        }
      }
      return this.variant;
    }

    _stroke(inst, t, k, v, period) {
      const g4 = k % 4;
      if (inst === 'bowls') {
        if (k % 16 === 0 && v > 0 && Math.random() < 0.6 * v) this.bowlPat = Math.floor(Math.random() * BOWL_PATTERNS.length);
        const extra = (g4 === 1 || g4 === 3) && Math.random() < 0.12 * v;
        if (!(g4 === 0 || g4 === 2 || extra)) return;
        const pat = BOWL_PATTERNS[this.bowlPat];
        const n = k >> 1;
        let idx = pat[n % pat.length];
        if (v > 0 && Math.random() < 0.08 * v) idx = Math.floor(Math.random() * BOWL_NOTES.length);
        const vel = clamp((g4 === 0 ? 1 : 0.82) * (extra ? 0.5 : 1) * (1 + gauss() * (0.02 + 0.08 * v)) * (this.velK || 1), 0.2, 1.1);
        this._bowl(this.inputs[n % 2], t, this._root() * BOWL_NOTES[idx], vel, v);
        return;
      }
      const ph = this._phrase(k, v);
      let vel = g4 === 0 ? 1 : 0.78;
      if (ph && ph.type === 'accent3') vel = g4 === 2 ? 0.95 : g4 === 0 ? 0.84 : 0.78;
      if (ph && ph.type === 'accent13') vel = g4 === 0 || g4 === 2 ? 0.95 : 0.76;
      if (ph && ph.type === 'ghost' && ph.at === k) vel = 0.35;
      vel = clamp(vel * (1 + gauss() * (0.02 + 0.09 * v)) * (this.velK || 1), 0.2, 1.1);
      this._drum(t, vel, v, false);
      if (ph && ph.type === 'flam' && ph.at === k) this._drum(t - 0.026, 0.45 * vel, v, true);
      if (ph && ph.type === 'double' && ph.at === k) this._drum(t + period / 2, 0.5 * vel, v, true);
      if (inst === 'drumRattle') this._rattle(t + 0.012 + Math.abs(gauss()) * (0.004 + 0.012 * v), vel, v, k);
    }

    /** a stroke of the endless form (Risset rhythm): short sounds so fast layers stay clear */
    _rStroke(inst, t, vel, v, k) {
      if (inst === 'bowls') {
        if (vel > 0.25) this._bowl(this.inputs[k % 2], t, this._root() * BOWL_NOTES[k % BOWL_NOTES.length], 0.7 * vel, v);
        return;
      }
      this._drum(t, clamp(vel, 0.05, 1.05), 0.5 * v, false);
      if (inst === 'drumRattle') this._rattle(t + 0.012, vel, v, k);
    }

    /**
     * Endless acceleration (Risset rhythm): four copies of the pulse at tempos an octave apart all accelerate together
     * (one octave of tempo per 40 s); each fades in when slow and out when fast (sin^2 over log-tempo), so the pulse
     * seems to speed up forever. All layers share one master phase scaled by powers of two, so their beats coincide.
     */
    _risset(now, v, inst) {
      const NL = 4;
      const center = clamp(this.p.tempo || 4, 1, 6);
      const Tmin = center / 4;
      const r = 1 / 40;
      const end = now + 0.15;
      if (this.rT === undefined || this.rT < now - 0.25) { this.rT = now + 0.1; this.rP = 0; this.rU = 0.5; }
      const step = 0.004;
      const q = 1 << (NL - 1);
      let guard = 0;
      while (this.rT < end && guard++ < 400) {
        const fr = this.rU - Math.floor(this.rU);
        const Rt = Tmin * Math.pow(2, fr);
        const P0 = this.rP, P1 = P0 + Rt * step;
        for (let k = Math.floor(P0 * q) + 1; k <= Math.floor(P1 * q); k++) {
          let vel = 0;
          for (let n = 0; n < NL; n++) if (k % (1 << (NL - 1 - n)) === 0) vel += Math.pow(Math.sin((Math.PI * (n + fr)) / NL), 2);
          vel *= 0.5;
          if (vel < 0.03) continue;
          const t = this.rT + ((k / q - P0) / (P1 - P0)) * step + 0.0015 * gauss() * (0.3 + v);
          this._rStroke(inst, Math.max(now + 0.005, t), vel, v, k);
          this.log.push(t);
          if (this.log.length > 400) this.log.shift();
        }
        this.rP = P1;
        const u0 = this.rU;
        this.rU += r * step;
        this.rT += step;
        if (Math.floor(this.rU) > Math.floor(u0)) this.rP /= 2; // every layer moves up one place
      }
      this.engine.telemetry.tranceStatus = 'endless acceleration';
    }

    tick(now, elapsed) {
      const p = this.p;
      if (!p.enabled) { this.formT = null; return; }
      const form = ['steady', 'journey', 'endless'].includes(p.form) ? p.form : 'steady';
      if (form !== this.formName) { this.formName = form; this.formT = null; this.next = 0; this.rT = undefined; }
      const dt = this.lastNow === undefined ? 0 : clamp(now - this.lastNow, 0, 0.25);
      this.lastNow = now;
      this.formT = this.formT === null ? 0 : this.formT + dt;
      const v = clamp(p.variation !== undefined ? p.variation : 0.35, 0, 1);
      const inst = p.instrument || 'drumRattle';
      this._place(now + 0.1, elapsed, inst);
      if (form === 'endless') { this._risset(now, v, inst); return; }
      if (this.next === 0 || this.next < now - 0.25) {
        this.next = now + 0.25;
        this.beat = 0;
        this.jit = 0;
      }
      // accelerating journey: from 40 % of the tempo to the full tempo over the journey, a final stroke, silence
      const A = clamp(p.journeyMin || 8, 2, 30) * 60;
      const S = 12;
      let guard = 0;
      while (this.next < now + 0.15 && guard++ < 16) {
        let period = 1 / this._tempo(elapsed, v);
        let velK = 1, jitK = 1, xr = 0;
        if (form === 'journey') {
          const ft = this.formT + (this.next - now);
          const total = A + S;
          const c = ft - total * Math.floor(ft / total);
          const cyc = Math.floor(ft / total);
          if (c >= A) {
            if (this.endCycle !== cyc) {
              this.endCycle = cyc;
              const tEnd = Math.max(now + 0.005, this.next - (c - A));
              if (inst === 'bowls') [0, 1, 2].forEach((n) => this._bowl(this.inputs[n % 2], tEnd + 0.02 * n, this._root() * BOWL_NOTES[n], 1.0, v));
              else { this._drum(tEnd, 1.15, 0, false); this._drum(tEnd + 0.012, 0.9, 0, true); }
            }
            this.next += total - c; // silence until the next journey
            this.beat = 0;
            this.engine.telemetry.tranceStatus = 'silence';
            continue;
          }
          const peak = clamp(p.tempo || 4, 1, 6);
          const start = peak / 2.5;
          xr = Math.min(1, c / (0.85 * A));
          period = 1 / (start * Math.pow(peak / start, Math.pow(xr, 1.6)));
          velK = (0.7 + 0.35 * xr) * Math.min(1, 0.3 + (0.7 * c) / 6);
          jitK = 1 - 0.6 * xr;
          const mm = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
          this.engine.telemetry.tranceStatus = `${xr < 1 ? 'accelerating' : 'peak'} ${mm(c)} / ${mm(A)} · ${(1 / period).toFixed(1)} beats/s`;
        } else this.engine.telemetry.tranceStatus = '';
        // correlated micro-timing (AR(1)), standard deviation 2 ms (v = 0.0) .. 12 ms (v = 1)
        this.jit = v > 0 ? 0.75 * this.jit + 0.66 * gauss() * (0.002 + 0.01 * v) * jitK : 0;
        const t = Math.max(now + 0.005, this.next + this.jit);
        this.velK = velK;
        this._stroke(inst, t, this.beat, v * jitK, period);
        if (form === 'journey' && inst === 'drumRattle' && xr > 0.55) this._rattle(t + period / 2, 0.5 * velK, v, this.beat + 1);
        this.log.push(t);
        if (this.log.length > 400) this.log.shift();
        this.next += period;
        this.beat++;
      }
    }
  }


  // ==========================================================================================
  // 09 — Melody between the ears (dichotic pitch)
  // ==========================================================================================
  // The same noise goes to both ears, except that the right ear's copy passes through a second-order all-pass filter:
  // its interaural phase turns by 2 pi across a narrow band (Huggins pitch; Cramer & Huggins 1958). Each ear alone
  // hears only the noise (identical magnitude spectra); both ears together hear a faint tone at the centre of the
  // band. Moving the band plays a melody that exists only in the head. With white noise 0-4 kHz and notes of
  // 520-1050 Hz, 49 untrained listeners recognised Huggins-pitch melodies 93 % of the time (Akeroyd, Moore & Moore
  // 2001); the beds here keep the noise strong around the notes (400-1000 Hz, pentatonic on the tonal centre). The
  // transition is about one critical band wide (Q = f / ERB(f)), like their 16 %. A guide tone (a real, soft tone on
  // the same notes) starts the melody and fades out over 45 s, so the ear learns where to listen. The layer is dry
  // (no reverb, no panning), so nothing mixes the ears.
  const HUG_RATIO = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];
  const HUG_TRIM = { surf: 0.487, white: 0.825, pink: 0.605 };
  const GUIDE_FADE = 45; // seconds

  function whiteBuffer(ctx, seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const F = Math.floor(ctx.sampleRate * 0.25);
    const g = new Float32Array(len + F);
    for (let i = 0; i < g.length; i++) g[i] = (Math.random() * 2 - 1) * 0.35;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = g[i];
    for (let i = 0; i < F; i++) { const t = i / F; d[i] = g[i] * Math.sqrt(t) + g[len + i] * Math.sqrt(1 - t); }
    return buf;
  }

  class HiddenMelodyModule {
    constructor(engine) {
      this.engine = engine;
      this.ctx = engine.ctx;
      this.p = engine.params.huggins;
      const ctx = this.ctx;
      this.bus = ctx.createGain();
      this.bus.gain.value = 0;
      this.bus.connect(engine.dryBus);
      const filt = (type, f, q, g) => {
        const b = ctx.createBiquadFilter();
        b.type = type;
        b.frequency.value = f;
        b.Q.value = q;
        if (g !== undefined) b.gain.value = g;
        return b;
      };
      // beds: pink (surf, soft noise) and white (clearest), shaped, then the same signal to both ears
      this.pinkSrc = ctx.createBufferSource();
      this.pinkSrc.buffer = pinkBuffer(ctx, 8, 1);
      this.pinkSrc.loop = true;
      this.whiteSrc = ctx.createBufferSource();
      this.whiteSrc.buffer = whiteBuffer(ctx, 8);
      this.whiteSrc.loop = true;
      this.pinkG = ctx.createGain();
      this.whiteG = ctx.createGain();
      this.pinkG.gain.value = 0;
      this.whiteG.gain.value = 0;
      this.pinkSrc.connect(this.pinkG);
      this.whiteSrc.connect(this.whiteG);
      this.pres = filt('peaking', 650, 0.7, 8); // presence around the notes
      this.hp = filt('highpass', 100, 0.7);
      this.lp = filt('lowpass', 3000, 0.5);
      this.bed = ctx.createGain();
      this.pinkG.connect(this.pres);
      this.whiteG.connect(this.pres);
      this.pres.connect(this.hp);
      this.hp.connect(this.lp);
      this.lp.connect(this.bed);
      this.ap = filt('allpass', 540, 6);
      const merger = ctx.createChannelMerger(2);
      this.bed.connect(merger, 0, 0); // left: the noise
      this.bed.connect(this.ap); // right: the same noise through the all-pass
      this.ap.connect(merger, 0, 1);
      merger.connect(this.bus);
      // guide tone: a soft real tone on the hidden notes, the same in both ears
      this.guide = ctx.createOscillator();
      this.guide.frequency.value = 540;
      this.guideG = ctx.createGain();
      this.guideG.gain.value = 0;
      this.guide.connect(this.guideG);
      this.guideG.connect(this.bus);
      this.pinkSrc.start();
      this.whiteSrc.start();
      this.guide.start();
      this.deg = 3;
      this.lastKey = null;
      this.guideT0 = null;
      this.lastNow = null;
      this.ageOn = 0;
      this._scale();
    }

    _scale() {
      const root = this.engine.params.root || 108;
      const out = [];
      for (let o = -1; o <= 4; o++) HUG_RATIO.forEach((r) => { const f = root * Math.pow(2, o) * r; if (f >= 400 && f <= 1000) out.push(f); });
      this.notes = out.sort((x, y) => x - y);
      this.deg = Math.min(this.deg, this.notes.length - 1);
    }

    _bed() {
      return ['surf', 'white', 'pink'].includes(this.p.bed) ? this.p.bed : 'surf';
    }

    _setNote(f, now, tc) {
      const erb = 24.7 * (4.37 * f / 1000 + 1);
      this.ap.frequency.setTargetAtTime(f, now, tc);
      this.ap.Q.setTargetAtTime(clamp(f / erb, 3, 9), now, tc);
      this.guide.frequency.setTargetAtTime(f, now, tc);
      const nm = global.AetherModules && global.AetherModules.noteName ? global.AetherModules.noteName(f) : '';
      this.engine.telemetry.hiddenNote = { f, name: nm, guide: this.guideLevel || 0 };
    }

    update(key) {
      const now = this.ctx.currentTime;
      const g = this.p.enabled ? this.p.gain * (HUG_TRIM[this._bed()] || 1.6) : 0;
      this.bus.gain.setTargetAtTime(g, now, key === 'enabled' ? 0.6 : 0.08);
      if (key === 'root' || key === 'init') { this._scale(); this.lastKey = null; }
      if (key === 'enabled' || key === 'guide') this.ageOn = 0; // the guide fades again from the start
    }

    tick(now, elapsed, isBg, b) {
      const p = this.p;
      const dt = this.lastNow === null ? 0 : clamp(now - this.lastNow, 0, 0.25);
      this.lastNow = now;
      if (!p.enabled) { this.ageOn = 0; return; }
      this.ageOn += dt;
      const bed = this._bed();
      const stage = b ? b.stage : 'inhale';
      const bp = b ? b.p : 0;
      const lung = b ? b.lung : 0.5;
      const T = (prm, v, tc = 0.2) => prm.setTargetAtTime(v, now, tc);
      T(this.pinkG.gain, bed === 'white' ? 0 : 1);
      T(this.whiteG.gain, bed === 'white' ? 1 : 0);
      T(this.pres.gain, bed === 'white' ? 0 : bed === 'surf' ? 8 : 5);
      T(this.lp.frequency, bed === 'white' ? 4000 : bed === 'surf' ? 2400 + 900 * lung : 3200);
      // surf: a gentle swell with the breath (about 2 dB), the same in both ears
      T(this.bed.gain, bed === 'surf' ? 0.8 + 0.2 * lung : 0.9);
      // guide tone, relative to the bed's noise in one critical band around the note (measured): 'fade' starts at
      // +8 dB (clearly heard) and falls by 20 dB over GUIDE_FADE seconds, to -12 dB (below the masked threshold, so
      // the final cut is inaudible); 'on' stays at 0 dB, about as strong as the hidden note, for comparison
      const mode = ['fade', 'off', 'on'].includes(p.guide) ? p.guide : 'fade';
      let gl = 0;
      if (mode === 'on') gl = 0.4;
      else if (mode === 'fade') gl = this.ageOn < GUIDE_FADE ? Math.pow(10, -this.ageOn / GUIDE_FADE) : 0;
      this.guideLevel = gl;
      T(this.guideG.gain, 0.168 * gl, 0.3);
      if (p.holdNote) { this._setNote(p.holdNote, now, 0.02); return; }
      // half the notes while breathing in (rising), half while breathing out (falling); holds keep the note
      const half = Math.max(1, Math.round(clamp(p.notes || 4, 2, 12) / 2));
      if (stage !== 'inhale' && stage !== 'exhale') return;
      const key = `${b ? b.cycle : 0}:${stage}:${Math.min(half - 1, Math.floor(bp * half))}`;
      if (key === this.lastKey) return;
      this.lastKey = key;
      const up = stage === 'inhale';
      const r = Math.random();
      const step = r < 0.75 ? (up ? 1 : -1) * (r < 0.25 ? 2 : 1) : up ? -1 : 1;
      this.deg = clamp(this.deg + step, 0, this.notes.length - 1);
      this._setNote(this.notes[this.deg], now, 0.04);
    }
  }

  global.AetherModules = Object.assign(global.AetherModules || {}, { SomaticModule, TextureModule, RitualModule, TranceModule, HiddenMelodyModule, vowel });
})(typeof window !== 'undefined' ? window : globalThis);
