/**
 * AETHER // Singing voices (AudioWorklet)
 *
 * A small choir per stream, synthesised with a source-filter model of the human voice (Klatt 1980; Klatt & Klatt
 * 1990), not with oscillators and filters:
 *  - glottal source: KLGLOTT88 flow-derivative pulse per period (open quotient 0.56-0.66), band-limited at the
 *    glottal closure (polyBLEP), spectral tilt of a soft voice;
 *  - aspiration noise modulated by the glottal flow (breathiness);
 *  - a living pitch: per-period jitter (~0.3 %), slow drift of a few cents (Ornstein-Uhlenbeck), irregular vibrato
 *    (rate and depth wander; it fades in after each new note), a small scoop when a singer comes back in;
 *    per-period amplitude shimmer and slow loudness changes;
 *  - vocal tract: five formant resonators in cascade plus the antiresonance of the closed-lip hum, morphing between
 *    the vowels "mm" (0), "oo" (1), "oh" (2), "ah" (3); F1 is kept above the pitch, as trained singers do;
 *  - each stream is a small mixed group: a lead voice, a softer second voice in unison and a voice an octave below
 *    (an octave above for low notes) with a longer (shorter) vocal tract; every singer has their own formant
 *    details, open quotient, vibrato and pitch scatter, and now and then stops for a breath (never two singers of
 *    the same stream at once).
 *
 * The worklet source is serialised with Function.prototype.toString() and loaded from a Blob URL (as the binaural
 * renderer). Outputs: one mono output per stream (4). k-rate parameters per stream k: f0_k (Hz), vowel_k (0..3).
 * Messages: { type: 'active', mask: [bool x 4] }, { type: 'config', vib, breath, effort, singers, debug }.
 */
(function (global) {
  'use strict';

  function aetherVoiceWorklet() {
    const TAU = Math.PI * 2;
    const NS = 4; // streams
    const MAX_SINGERS = 3;
    // vowel targets (F1..F5 Hz, bandwidths Hz, nasal antiresonance amount); adult voices, sung
    const VOWELS = [
      { F: [270, 1050, 2300, 3000, 3700], B: [80, 400, 500, 600, 700], nz: 1 }, // "mm" (hum, lips closed)
      { F: [310, 870, 2250, 3300, 3800], B: [60, 80, 110, 150, 200], nz: 0 }, // "oo"
      { F: [480, 840, 2450, 3300, 3800], B: [70, 80, 110, 150, 200], nz: 0 }, // "oh"
      { F: [730, 1100, 2450, 3300, 3800], B: [90, 100, 120, 150, 200], nz: 0 } // "ah"
    ];
    const LOGF = VOWELS.map((v) => v.F.map(Math.log));
    const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
    let spare = null;
    const randn = () => {
      if (spare !== null) {
        const s = spare;
        spare = null;
        return s;
      }
      let u = 0;
      while (u === 0) u = Math.random();
      const r = Math.sqrt(-2 * Math.log(u));
      const a = TAU * Math.random();
      spare = r * Math.sin(a);
      return r * Math.cos(a);
    };

    // roles in a stream: lead, second voice (unison, softer), octave voice
    const ROLE_GAIN = [1.0, 0.8, 0.85];

    class Singer {
      constructor(v, fs) {
        this.fs = fs;
        this.role = v % 3;
        this.baseScale = [1.0, 1.03, 1.0][this.role] * (1 + 0.015 * randn()); // vocal-tract length
        this.fInd = [0, 1, 2, 3, 4].map(() => 1 + 0.02 * randn()); // individual formant details
        this.vowelOff = 0.12 * randn();
        this.oq = 0.56 + 0.1 * Math.random();
        this.vibMu = 4.9 + 0.7 * Math.random();
        this.vibRate = this.vibMu;
        this.vibPh = Math.random() * TAU;
        this.vibMod = 1;
        this.vibOn = 1;
        this.drift = 5 * randn(); // cents
        this.ampDb = 0;
        this.scoop = 0; // cents
        this.f0 = 0;
        this.target = 0;
        this.glideTau = 0.07 + 0.07 * Math.random();
        this.u = Math.random();
        this.du = 0;
        this.amp = 1;
        this.prev = 0;
        this.lp = 0;
        this.nx1 = 0;
        this.ny1 = 0;
        this.y = new Float64Array(10);
        this.c = new Float64Array(15);
        this.z = new Float64Array(3);
        this.zx1 = 0;
        this.zx2 = 0;
        this.nasal = 0;
        this.alpha = 0.8;
        this.gain = 1;
        this.breathIn = 4 + 8 * Math.random() + 3 * v; // s until the next breath
        this.bState = 0; // 0 singing, 1 fading out, 2 breathing, 3 coming back
        this.bT = 0;
        this.bDur = 0.7;
        this.bGain = 1;
        this.periods = null; // debug: period lengths
      }

      block(target, vowel, dt, P, othersBreathing) {
        // the octave voice sings an octave below (above for low notes), with a longer (shorter) vocal tract
        let oct = 1;
        this.scale = this.baseScale;
        if (this.role === 2) {
          oct = target >= 150 ? 0.5 : 2;
          this.scale = this.baseScale * (oct < 1 ? 0.88 : 1.12);
        }
        target *= oct;
        if (this.f0 === 0) {
          this.f0 = target;
          this.target = target;
        }
        if (Math.abs(Math.log(target / this.target)) > 0.01) this.vibOn = 0; // a new note: straight tone first
        this.target = target;
        this.f0 += (this.target - this.f0) * (1 - Math.exp(-dt / this.glideTau));
        const ou = (x, mu, tau, sigma) => x + ((mu - x) * dt) / tau + sigma * Math.sqrt((2 * dt) / tau) * randn();
        this.drift = ou(this.drift, 0, 2.0, 5);
        this.ampDb = ou(this.ampDb, 0, 1.0, 0.7);
        this.vibRate = ou(this.vibRate, this.vibMu, 3.0, 0.2);
        this.vibMod = clamp(ou(this.vibMod, 1, 1.2, 0.3), 0.3, 1.7);
        this.vibOn = Math.min(1, this.vibOn + dt / 0.9);
        this.scoop *= Math.exp(-dt / 0.12);
        // staggered breathing
        if (this.bState === 0) {
          this.breathIn -= dt;
          if (this.breathIn <= 0) {
            if (othersBreathing || P.singers < 2) this.breathIn = P.singers < 2 ? 1e9 : 1 + 2 * Math.random();
            else {
              this.bState = 1;
              this.bT = 0;
              this.bDur = 0.5 + 0.5 * Math.random();
            }
          }
        } else {
          this.bT += dt;
          if (this.bState === 1) {
            this.bGain = Math.max(0, 1 - this.bT / 0.25);
            if (this.bT >= 0.25) { this.bState = 2; this.bT = 0; }
          } else if (this.bState === 2) {
            this.bGain = 0;
            if (this.bT >= this.bDur) { this.bState = 3; this.bT = 0; this.vibOn = 0; this.scoop = -25; }
          } else {
            this.bGain = Math.min(1, this.bT / 0.35);
            if (this.bT >= 0.35) { this.bState = 0; this.bGain = 1; this.breathIn = 8 + 7 * Math.random(); }
          }
        }
        // vocal tract
        const vw = clamp(vowel + this.vowelOff, 0, 3);
        const i0 = Math.min(2, Math.floor(vw));
        const fr = vw - i0;
        const fs = this.fs;
        for (let k = 0; k < 5; k++) {
          let F = Math.exp(LOGF[i0][k] + (LOGF[i0 + 1][k] - LOGF[i0][k]) * fr) * this.scale * this.fInd[k];
          const B = VOWELS[i0].B[k] + (VOWELS[i0 + 1].B[k] - VOWELS[i0].B[k]) * fr;
          if (k === 0) F = Math.max(F, 1.12 * this.f0);
          F = Math.min(F, 0.45 * fs);
          const r = Math.exp((-Math.PI * B) / fs);
          const C = -r * r;
          const Bc = 2 * r * Math.cos((TAU * F) / fs);
          this.c[3 * k] = 1 - Bc - C;
          this.c[3 * k + 1] = Bc;
          this.c[3 * k + 2] = C;
        }
        this.nasal = VOWELS[i0].nz + (VOWELS[i0 + 1].nz - VOWELS[i0].nz) * fr;
        {
          const F = 1100 * this.scale;
          const r = Math.exp((-Math.PI * 220) / fs);
          const C = -r * r;
          const Bc = 2 * r * Math.cos((TAU * F) / fs);
          const A = 1 - Bc - C;
          this.z[0] = 1 / A;
          this.z[1] = -Bc / A;
          this.z[2] = -C / A;
        }
        this.alpha = 0.86 - 0.5 * P.effort; // spectral tilt: a soft voice is darker
        this.alpha += (0.95 - this.alpha) * 0.6 * this.nasal; // and the closed-lip hum darker still
        this.gain = ROLE_GAIN[this.role] * Math.pow(10, this.ampDb / 20) * this.bGain;
      }

      render(out, n, P) {
        if (this.gain <= 1e-4 && this.bState === 2) {
          // keep time running while the singer breathes
          this.u = (this.u + n * this.du) % 1;
          return;
        }
        const fs = this.fs;
        const c = this.c;
        const y = this.y;
        const z = this.z;
        const oq = this.oq;
        const alpha = this.alpha;
        const nasal = this.nasal;
        const D0 = 27 / (4 * oq);
        const aspK = P.breath * 9 * (1 - 0.85 * nasal); // no breath noise through closed lips
        const g = this.gain * P.outGain;
        const vibDepth = P.vib * this.vibMod * this.vibOn;
        let u = this.u;
        let du = this.du || this.f0 / fs;
        let amp = this.amp;
        let prev = this.prev;
        let lp = this.lp;
        let nx1 = this.nx1;
        let ny1 = this.ny1;
        let zx1 = this.zx1;
        let zx2 = this.zx2;
        for (let i = 0; i < n; i++) {
          const uPrev = u;
          u += du;
          let s = 0;
          if (uPrev < oq && u >= oq) {
            // glottal closure inside this sample: band-limit the step of the flow derivative (polyBLEP)
            const d = (u - oq) / du;
            const D = amp * D0;
            s += D * (-(1 - d) * (1 - d) * 0.5);
            prev += D * (d * d * 0.5);
          }
          if (u >= 1) {
            u -= 1;
            // a new glottal period: pitch (drift, vibrato, scoop, jitter) and amplitude (shimmer)
            const T = 1 / Math.max(20, du * fs);
            this.vibPh += TAU * this.vibRate * T;
            if (this.vibPh > TAU) this.vibPh -= TAU;
            const cents = this.drift + this.scoop + vibDepth * Math.sin(this.vibPh) + P.jitter * randn();
            const f = this.f0 * Math.pow(2, cents / 1200);
            du = f / fs;
            amp = Math.sqrt(200 / f) * Math.exp(0.035 * randn());
            if (this.periods) {
              this.periods.push(1 / f);
              if (this.periods.length > 4000) this.periods.shift();
            }
          }
          let flow = 0;
          if (u < oq) {
            const x = u / oq;
            s += amp * D0 * (2 * x - 3 * x * x);
            flow = 6.75 * x * x * (1 - x);
          }
          const gs = prev;
          prev = s;
          lp = (1 - alpha) * gs + alpha * lp; // spectral tilt
          // aspiration: high-passed white noise, stronger while the glottis is open
          const w = 2 * Math.random() - 1;
          const hp = 0.96 * (ny1 + w - nx1);
          nx1 = w;
          ny1 = hp;
          let src = lp + hp * aspK * amp * (0.35 + 0.65 * flow);
          if (nasal > 0.001) {
            const zy = z[0] * src + z[1] * zx1 + z[2] * zx2;
            zx2 = zx1;
            zx1 = src;
            src += nasal * (zy - src);
          }
          // cascade of five formant resonators
          let v = src;
          let yk = c[0] * v + c[1] * y[0] + c[2] * y[1]; y[1] = y[0]; y[0] = yk; v = yk;
          yk = c[3] * v + c[4] * y[2] + c[5] * y[3]; y[3] = y[2]; y[2] = yk; v = yk;
          yk = c[6] * v + c[7] * y[4] + c[8] * y[5]; y[5] = y[4]; y[4] = yk; v = yk;
          yk = c[9] * v + c[10] * y[6] + c[11] * y[7]; y[7] = y[6]; y[6] = yk; v = yk;
          yk = c[12] * v + c[13] * y[8] + c[14] * y[9]; y[9] = y[8]; y[8] = yk; v = yk;
          out[i] += v * g;
        }
        this.u = u;
        this.du = du;
        this.amp = amp;
        this.prev = prev;
        this.lp = lp;
        this.nx1 = nx1;
        this.ny1 = ny1;
        this.zx1 = zx1;
        this.zx2 = zx2;
      }
    }

    class AetherVoiceProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        const d = [];
        for (let k = 0; k < NS; k++) {
          d.push({ name: 'f0_' + k, defaultValue: 216, minValue: 40, maxValue: 1200, automationRate: 'k-rate' });
          d.push({ name: 'vowel_' + k, defaultValue: 1.5, minValue: 0, maxValue: 3, automationRate: 'k-rate' });
        }
        return d;
      }

      constructor() {
        super();
        this.fs = sampleRate;
        this.streams = [];
        for (let k = 0; k < NS; k++) {
          const row = [];
          for (let v = 0; v < MAX_SINGERS; v++) row.push(new Singer(v, this.fs));
          this.streams.push(row);
        }
        this.active = [false, false, false, false];
        // vib: mean vibrato depth (cents); breath: aspiration (0..1); effort: 0 soft .. 1 bright
        this.P = { vib: 11, breath: 0.4, effort: 0.3, singers: MAX_SINGERS, jitter: 5, outGain: 0.012 };
        this.port.onmessage = (e) => {
          const m = e.data || {};
          if (m.type === 'active' && Array.isArray(m.mask)) this.active = m.mask.slice(0, NS).map(Boolean);
          else if (m.type === 'config') {
            ['vib', 'breath', 'effort', 'jitter', 'outGain'].forEach((k) => { if (typeof m[k] === 'number') this.P[k] = m[k]; });
            if (typeof m.singers === 'number') this.P.singers = clamp(Math.round(m.singers), 1, MAX_SINGERS);
            if (m.debug) this.streams.forEach((row) => row.forEach((s) => { s.periods = []; }));
          }
        };
      }

      process(inputs, outputs, parameters) {
        const P = this.P;
        for (let k = 0; k < NS; k++) {
          const o = outputs[k] && outputs[k][0];
          if (!o) continue;
          o.fill(0);
          if (!this.active[k]) continue;
          const n = o.length;
          const dt = n / this.fs;
          const f0 = parameters['f0_' + k][0];
          const vowel = parameters['vowel_' + k][0];
          const row = this.streams[k];
          const gainNorm = 1 / Math.sqrt(P.singers);
          for (let v = 0; v < P.singers; v++) {
            const s = row[v];
            let others = false;
            for (let j = 0; j < P.singers; j++) if (j !== v && row[j].bState !== 0) others = true;
            s.block(f0, vowel, dt, P, others);
            s.render(o, n, P);
          }
          if (gainNorm !== 1) for (let i = 0; i < n; i++) o[i] *= gainNorm;
        }
        return true;
      }
    }

    registerProcessor('aether-voice', AetherVoiceProcessor);
  }

  const AetherVoice = {
    _url: null,
    /** Load the worklet into ctx and create the choir node (4 mono outputs, one per stream). */
    async create(ctx) {
      if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') throw new Error('AudioWorklet is not available');
      if (!AetherVoice._url) {
        const src = '(' + aetherVoiceWorklet.toString() + ')();';
        AetherVoice._url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
      }
      if (!ctx.__aetherVoiceLoaded) ctx.__aetherVoiceLoaded = ctx.audioWorklet.addModule(AetherVoice._url);
      await ctx.__aetherVoiceLoaded;
      const node = new AudioWorkletNode(ctx, 'aether-voice', {
        numberOfInputs: 0,
        numberOfOutputs: 4,
        outputChannelCount: [1, 1, 1, 1],
        processorOptions: { voice: true }
      });
      return {
        node,
        f0: [0, 1, 2, 3].map((k) => node.parameters.get('f0_' + k)),
        vowel: [0, 1, 2, 3].map((k) => node.parameters.get('vowel_' + k)),
        setActive(mask) { node.port.postMessage({ type: 'active', mask }); },
        config(c) { node.port.postMessage(Object.assign({ type: 'config' }, c)); }
      };
    },
    workletModule: aetherVoiceWorklet
  };

  global.AetherVoice = AetherVoice;
})(typeof window !== 'undefined' ? window : globalThis);
