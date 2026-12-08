/**
 * AETHER // Binaural renderer (back-end of Module 01 and of every spatialised sound)
 *
 * Head-centred coordinates in metres: +x = right ear, +y = up (towards the crown), -z = in front of the nose.
 *
 * Two renderers share one interface:
 *
 *  1. "structural" (default) — a physically based binaural model running in an AudioWorklet:
 *     - per-ear propagation delay + spherical-head delay (Woodworth / Brown & Duda 1998), computed from the
 *       full 3-D direction (lateral angle), with smooth fractional (cubic) delay lines;
 *     - Brown & Duda one-pole / one-zero head-shadow filter per ear: frequency-dependent ILD
 *       (≈ +6 dB on the near ear and down to −20 dB on the far ear at high frequencies, none at low frequencies);
 *     - near-field per-ear distance law (large broadband ILD only for sources close to one ear);
 *     - parametric pinna notches N1 / N2 that move with the polar (elevation) angle, following measured
 *       median-plane HRTF notch trajectories (N1 ≈ 6 kHz below the horizon, 7 kHz in front, 9-10 kHz at
 *       +45°, fading out towards the zenith; Raykar et al. 2005, Iida et al. 2007); rear folded onto front;
 *     - shoulder reflection for raised sources (comb below 2 kHz that depends on elevation);
 *     - direction-dependent "directional band" EQ (Blauert): front ≈ 4 kHz, overhead ≈ 8 kHz, rear ≈ 1 kHz
 *       plus a rear pinna shadow and a torso shadow for low sources, scaled by an adjustable cue strength;
 *     - six first-order image-source early reflections (shoebox room), each with its own ITD / ILD, then
 *       diffused per ear by four all-pass filters (smears each reflection over ~20 ms, so moving sources
 *       do not get the sweeping comb-filter colour of discrete echoes, i.e. a metallic flanging);
 *     - an "interior" path (inside the head / body: diotic, dry) cross-faded per source;
 *     - a mono reverb send (late reverb = native ConvolverNode owned by the engine).
 *
 *  2. "measured" — the same worklet, but the head shadow, pinna and torso cues come from a measured ear model
 *     (HUTUBS listeners or MIT KEMAR, see hrtf/): minimum-phase FIRs rebuilt in the browser from smoothed
 *     directional transfer functions, bilinear interpolation on a 10° grid, cross-faded per 32-sample block;
 *     interaural delay from the spherical-head model with the listener's fitted head radius.
 *  3. "hrtf" — the browser's measured-HRTF PannerNode, kept as a fallback and for A/B listening.
 *
 * The worklet source is serialised with Function.prototype.toString() and loaded from a Blob URL, so the
 * renderer also works when index.html is opened from file://.
 */
(function (global) {
  'use strict';

  const MAX_SOURCES = 13;

  // ===========================================================================================
  // AudioWorklet module (runs in AudioWorkletGlobalScope — must not reference anything outside)
  // ===========================================================================================
  function aetherBinauralWorklet() {
    const MAX_SOURCES = 13;
    const C = 343; // speed of sound, m/s
    const SUB = 32; // control-rate sub-block (samples)
    const MAX_TAPS = 160; // measured-HRTF FIR length limit
    // early-reflection diffusers: four all-pass filters per ear, mutually prime delays (samples at 44.1 kHz)
    const AP_DELAYS = [[113, 199, 307, 421], [127, 181, 331, 409]];
    const AP_G = 0.55;
    const SHOULDER_LP_HZ = 3000; // the shoulder reflection only carries low-frequency elevation cues
    const BUF = 8192; // delay line per source (power of two)
    const MASK = BUF - 1;
    const PI = Math.PI;
    const HALF_PI = PI / 2;

    // Pinna notch N1 (frequency in Hz, depth in dB) versus polar angle (degrees, -90 below .. +90 above,
    // rear hemisphere folded onto the front). Piecewise-linear fit of measured median-plane notch tracks.
    const N1_POL = [-90, -45, 0, 30, 45, 60, 75, 90];
    const N1_HZ = [5600, 6200, 7000, 8400, 9400, 10500, 11200, 11500];
    const N1_DB = [-14, -15, -15, -12, -8, -4, -1, 0];
    const N2_RATIO = 1.45;
    // Brown & Duda head-shadow parameters
    const ALPHA_MIN = 0.1;
    const THETA_MIN = (150 * PI) / 180;

    // Control vector (per source), linearly interpolated per sample between sub-block targets.
    const K_DL = 0, K_DR = 1; // direct delays (samples)
    const K_AL = 2, K_AR = 3; // direct amplitudes
    const K_HL = 4, K_HR = 5; // head-shadow alpha
    const K_TD = 6, K_TG = 7; // shoulder reflection delay (relative) and gain
    const K_EXT = 8, K_INT = 9; // exterior / interior weights
    const K_IDL = 10, K_IDR = 11, K_IGL = 12, K_IGR = 13; // interior path delays & gains
    const K_SD = 14, K_SG = 15; // reverb send delay & gain
    const K_ER = 16; // 6 reflections x (delayL, delayR, gainL, gainR) -> 16..39
    const N_ER = 6;
    const NCTRL = K_ER + 4 * N_ER;

    // Mono, direction-dependent EQ chain (gains / notch frequencies recomputed per sub-block)
    const EQ_DEFS = [
      { type: 'peak', f: 4000, q: 1.1 }, // frontal band (Blauert)
      { type: 'peak', f: 8000, q: 1.8 }, // overhead band (Blauert)
      { type: 'peak', f: 1000, q: 0.9 }, // rear band (Blauert)
      { type: 'hshelf', f: 3000, q: 0.707 }, // rear pinna shadow / torso shadow
      { type: 'peak', f: 7000, q: 3.5, dyn: true }, // pinna notch N1 (frequency follows elevation)
      { type: 'peak', f: 10150, q: 4.5, dyn: true } // pinna notch N2
    ];
    const N_EQ = EQ_DEFS.length;

    const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
    const smooth = (e0, e1, v) => {
      const t = clamp((v - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    };

    // Spherical-head delay for an ear seeing the source at incidence angle th (0 = on the ear axis),
    // offset by a/c so that it is never negative. ITD = (a/c)(lat + sin lat)  (Woodworth).
    function headDelaySec(th, a) {
      return ((th < HALF_PI ? -Math.cos(th) : th - HALF_PI) + 1) * (a / C);
    }
    function hsAlpha(th) {
      return 1 + ALPHA_MIN / 2 + (1 - ALPHA_MIN / 2) * Math.cos((th / THETA_MIN) * PI);
    }
    // Magnitude of the head-shadow filter near 2 kHz: broadband ILD used for the reflections.
    function hsBroadband(alpha) {
      return Math.sqrt((1 + 2.56 * alpha * alpha) / 3.56);
    }

    function interp(xs, ys, v) {
      if (v <= xs[0]) return ys[0];
      for (let i = 1; i < xs.length; i++) {
        if (v <= xs[i]) {
          const t = (v - xs[i - 1]) / (xs[i] - xs[i - 1]);
          return ys[i - 1] + (ys[i] - ys[i - 1]) * t;
        }
      }
      return ys[ys.length - 1];
    }

    function rdCubic(buf, w, d) {
      const rp = w - d;
      const i = Math.floor(rp);
      const f = rp - i;
      const xm1 = buf[(i - 1) & MASK];
      const x0 = buf[i & MASK];
      const x1 = buf[(i + 1) & MASK];
      const x2 = buf[(i + 2) & MASK];
      const c1 = 0.5 * (x1 - xm1);
      const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
      const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
      return ((c3 * f + c2) * f + c1) * f + x0;
    }
    function rdLin(buf, w, d) {
      const rp = w - d;
      const i = Math.floor(rp);
      const f = rp - i;
      const a = buf[i & MASK];
      return a + (buf[(i + 1) & MASK] - a) * f;
    }

    class Source {
      constructor() {
        this.buf = new Float32Array(BUF);
        this.w = 0;
        this.cur = new Float64Array(NCTRL);
        this.tgt = new Float64Array(NCTRL);
        this.step = new Float64Array(NCTRL);
        this.eqGain = new Float64Array(N_EQ);
        this.eqFreq = new Float64Array(N_EQ);
        this.eqCoef = new Float64Array(5 * N_EQ);
        this.eqState = new Float64Array(2 * N_EQ);
        this.hs = new Float64Array(4);
        this.erLp = new Float64Array(2);
        this.shLp = new Float64Array(2);
        this.silent = 1e9;
        this.snap = true;
        // measured-HRTF state: input histories (double length, so the last taps are contiguous) and FIRs
        this.xL = new Float32Array(2 * MAX_TAPS);
        this.xR = new Float32Array(2 * MAX_TAPS);
        this.xp = 0;
        this.hCL = new Float32Array(MAX_TAPS);
        this.hCR = new Float32Array(MAX_TAPS);
        this.hPL = new Float32Array(MAX_TAPS);
        this.hPR = new Float32Array(MAX_TAPS);
        this.az = 0;
        this.el = 0;
        this.hAz = 1e9;
        this.hEl = 1e9;
        this.hSet = null;
      }
    }

    class AetherBinauralProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        const d = [];
        for (let i = 0; i < MAX_SOURCES; i++) {
          d.push({ name: 'x' + i, defaultValue: 0, automationRate: 'a-rate' });
          d.push({ name: 'y' + i, defaultValue: 0, automationRate: 'a-rate' });
          d.push({ name: 'z' + i, defaultValue: -1.5, automationRate: 'a-rate' });
          d.push({ name: 'w' + i, defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' });
        }
        return d;
      }

      constructor(options) {
        super();
        const o = (options && options.processorOptions) || {};
        this.fs = sampleRate;
        this.n = Math.max(1, Math.min(MAX_SOURCES, o.sources || MAX_SOURCES));
        this.cfg = {
          headRadius: 0.0875, cue: 1, pinna: 1, torso: 1, er: 1, reverb: 0.35, exaggerate: 0,
          roomSize: 1, refDist: 1, minDist: 0.4, shoulder: 0.17
        };
        if (o.cfg) Object.assign(this.cfg, o.cfg);
        this.names = [];
        this.src = [];
        for (let i = 0; i < this.n; i++) {
          this.names.push(['x' + i, 'y' + i, 'z' + i, 'w' + i]);
          this.src.push(new Source());
        }
        this.sets = {};
        this.set = null; // active measured ear model (null = structural cues)
        this.structRadius = this.cfg.headRadius;
        this._derive();
        this.port.onmessage = (e) => {
          const m = e.data || {};
          if (m.type === 'config' && m.cfg) {
            Object.assign(this.cfg, m.cfg);
            if (!this.set) this.structRadius = this.cfg.headRadius;
            this._derive();
          } else if (m.type === 'hrtf' && m.id && m.set) {
            this.sets[m.id] = m.set;
            if (this.set && this.setId === m.id) this._useSet(m.id); // rebuilt (e.g. new cue strength)
          } else if (m.type === 'useHrtf') {
            this._useSet(m.id);
          }
        };
      }

      _useSet(id) {
        const set = id ? this.sets[id] : null;
        this.set = set || null;
        this.setId = set ? id : null;
        this.cfg.headRadius = set && set.headRadius ? set.headRadius : this.structRadius;
        this._derive();
        for (const st of this.src) { st.hAz = 1e9; st.hSet = null; }
      }

      _interp(set, az, el, oL, oR) {
        const T = set.taps;
        let ef = (el - set.elMin) / set.elStep;
        ef = ef < 0 ? 0 : ef > set.nEl - 1 ? set.nEl - 1 : ef;
        const e0 = Math.min(set.nEl - 2, Math.floor(ef));
        const te = ef - e0;
        const af = ((((az % 360) + 360) % 360) / set.azStep);
        const a0 = Math.floor(af) % set.nAz;
        const ta = af - Math.floor(af);
        const a1 = (a0 + 1) % set.nAz;
        const w00 = (1 - te) * (1 - ta), w01 = (1 - te) * ta, w10 = te * (1 - ta), w11 = te * ta;
        const n2 = 2 * T;
        const i00 = (e0 * set.nAz + a0) * n2, i01 = (e0 * set.nAz + a1) * n2;
        const i10 = ((e0 + 1) * set.nAz + a0) * n2, i11 = ((e0 + 1) * set.nAz + a1) * n2;
        const d = set.data;
        for (let k = 0; k < T; k++) {
          oL[k] = w00 * d[i00 + k] + w01 * d[i01 + k] + w10 * d[i10 + k] + w11 * d[i11 + k];
          oR[k] = w00 * d[i00 + T + k] + w01 * d[i01 + T + k] + w10 * d[i10 + T + k] + w11 * d[i11 + T + k];
        }
      }

      _derive() {
        const c = this.cfg;
        const fs = this.fs;
        this.HK = 2 * fs;
        this.HB = (2 * C) / c.headRadius;
        this.HN = 1 / (this.HK + this.HB);
        this.HA1 = (this.HB - this.HK) * this.HN;
        const s = Math.max(0.4, c.roomSize);
        this.room = { xl: -3.2 * s, xr: 3.2 * s, yf: -2.6 * s, yc: 2.0 * s, zf: -3.6 * s, zb: 3.0 * s };
        this.refl = [0.55, 0.7, 0.65, 0.65, 0.65, 0.65]; // floor, ceiling, left, right, front, back
        this.erLpK = 1 - Math.exp((-2 * PI * 5200) / fs);
        this.shK = 1 - Math.exp((-2 * PI * SHOULDER_LP_HZ) / fs);
        if (!this.ap) {
          this.ap = AP_DELAYS.map((ear) => ear.map((d) => {
            const D = Math.max(8, Math.round((d * fs) / 44100));
            return { D, buf: new Float32Array(D), p: 0 };
          }));
          this.erBus = [new Float32Array(128), new Float32Array(128)];
        }
        this.eqTrig = EQ_DEFS.map((e) => {
          const w0 = (2 * PI * Math.min(e.f, fs * 0.45)) / fs;
          return { type: e.type, cw: Math.cos(w0), sw: Math.sin(w0), q: e.q, dyn: !!e.dyn };
        });
      }

      _controls(x, y, z, wv, out, st) {
        const c = this.cfg;
        const fs = this.fs;
        const a = c.headRadius;
        const kS = fs / C;
        const d = Math.sqrt(x * x + y * y + z * z);
        const dc = d > 0.05 ? d : 0.05;
        const ux = x / dc, uy = y / dc, uz = z / dc;
        if (d > 0.02) {
          st.az = (Math.atan2(-ux, -uz) * 180) / PI; // SOFA convention: counter-clockwise, 90 = left
          st.el = (Math.asin(clamp(uy, -1, 1)) * 180) / PI;
        }

        // ---- interaural cues (direct path)
        const thR = Math.acos(clamp(ux, -1, 1));
        const thL = PI - thR;
        const base = 3 + d * kS;
        out[K_DL] = base + headDelaySec(thL, a) * fs;
        out[K_DR] = base + headDelaySec(thR, a) * fs;
        const G = c.refDist / Math.max(d, c.minDist);
        const rR = Math.sqrt((x - a) * (x - a) + y * y + z * z);
        const rL = Math.sqrt((x + a) * (x + a) + y * y + z * z);
        out[K_AL] = G * clamp(dc / Math.max(rL, 0.02), 0.3, 2.5);
        out[K_AR] = G * clamp(dc / Math.max(rR, 0.02), 0.3, 2.5);
        // 8D-style exaggeration: extra broadband level difference between the ears (up to +-9 dB per ear at 90 deg)
        const X = c.exaggerate || 0;
        if (X > 0) {
          const ild = X * 9 * clamp(ux, -1, 1);
          out[K_AL] *= Math.pow(10, -ild / 20);
          out[K_AR] *= Math.pow(10, ild / 20);
        }
        out[K_HL] = hsAlpha(thL);
        out[K_HR] = hsAlpha(thR);

        // ---- pinna notches: interaural-polar angle, rear hemisphere folded onto the front
        const lat = Math.asin(clamp(ux, -1, 1));
        let pol = Math.atan2(uy, -uz);
        if (pol > HALF_PI) pol = PI - pol;
        else if (pol < -HALF_PI) pol = -PI - pol;
        const polDeg = (pol * 180) / PI;
        const latFade = Math.sqrt(Math.max(0, Math.cos(lat))); // elevation cues weaken near the interaural axis
        const n1 = interp(N1_POL, N1_HZ, polDeg);
        const n1db = interp(N1_POL, N1_DB, polDeg) * c.pinna * latFade;

        // ---- shoulder reflection (horizontal plane `shoulder` metres below the ears)
        const el = Math.asin(clamp(uy, -1, 1));
        const yi = -2 * c.shoulder - y;
        const dImg = Math.sqrt(x * x + yi * yi + z * z);
        out[K_TD] = Math.max(0.5, (dImg - dc) * kS);
        out[K_TG] = c.torso * 0.3 * smooth(0.25, 0.85, el);

        // ---- interior rendering weights (0 = outside, 1 = inside the head / body)
        const wi = clamp(wv, 0, 1);
        out[K_EXT] = Math.cos(wi * HALF_PI);
        out[K_INT] = Math.sin(wi * HALF_PI);
        const lo = clamp(x / 0.15, -1, 1) * 0.6;
        out[K_IDL] = base + (1 + Math.max(0, lo) * 1.2) * (a / C) * fs;
        out[K_IDR] = base + (1 + Math.max(0, -lo) * 1.2) * (a / C) * fs;
        const pan = (lo + 1) * PI * 0.25;
        out[K_IGL] = 0.8 * Math.SQRT2 * Math.cos(pan);
        out[K_IGR] = 0.8 * Math.SQRT2 * Math.sin(pan);

        // ---- reverb send: constant with distance, so the direct-to-reverberant ratio falls naturally
        out[K_SD] = base;
        out[K_SG] = c.reverb * (out[K_EXT] * out[K_EXT] + 0.15 * out[K_INT] * out[K_INT]);

        // ---- first-order early reflections (image sources in a shoebox room)
        const r = this.room;
        const sx = clamp(x, r.xl + 0.05, r.xr - 0.05);
        const sy = clamp(y, r.yf + 0.05, r.yc - 0.05);
        const sz = clamp(z, r.zf + 0.05, r.zb - 0.05);
        const er = c.er;
        for (let k = 0; k < N_ER; k++) {
          let ix = sx, iy = sy, iz = sz;
          if (k === 0) iy = 2 * r.yf - sy;
          else if (k === 1) iy = 2 * r.yc - sy;
          else if (k === 2) ix = 2 * r.xl - sx;
          else if (k === 3) ix = 2 * r.xr - sx;
          else if (k === 4) iz = 2 * r.zf - sz;
          else iz = 2 * r.zb - sz;
          const di = Math.sqrt(ix * ix + iy * iy + iz * iz);
          const tR = Math.acos(clamp(ix / di, -1, 1));
          const tL = PI - tR;
          const o = K_ER + k * 4;
          const b = 3 + di * kS;
          out[o] = b + headDelaySec(tL, a) * fs;
          out[o + 1] = b + headDelaySec(tR, a) * fs;
          const g = er * this.refl[k] * (c.refDist / Math.max(di, c.minDist));
          out[o + 2] = g * hsBroadband(hsAlpha(tL));
          out[o + 3] = g * hsBroadband(hsAlpha(tR));
        }

        // ---- direction-dependent spectral cues on the mono source (Blauert directional bands)
        const horiz = Math.cos(el);
        const caz = horiz > 1e-4 ? -uz / horiz : 0; // cos(azimuth): +1 front, -1 back
        const upW = smooth(0.17, 1.2, el); // ~10° .. 70°
        const downW = smooth(0.17, 1.05, -el); // ~-10° .. -60°
        const h2 = horiz * horiz;
        const frontW = Math.max(0, caz) * h2;
        const backW = Math.max(0, -caz) * h2;
        const S = this.set ? 0 : 1; // modelled spectral cues only without a measured ear model
        const cue = c.cue * S;
        const g = st.eqGain;
        const fq = st.eqFreq;
        // + 8D-style exaggeration (both renderers): brighter in front and above, muffled behind and below
        g[0] = cue * (3.5 * frontW - 1.5 * backW) + X * (2.5 * frontW - 2.0 * backW);
        g[1] = cue * (6.0 * upW - 2.0 * downW) + X * (4.0 * upW - 3.0 * downW);
        g[2] = cue * 3.0 * backW + X * 1.5 * backW;
        g[3] = cue * (-4.0 * backW - 9.0 * downW) + X * (-8.0 * backW - 8.0 * downW);
        g[4] = n1db * S;
        fq[4] = n1;
        g[5] = n1db * S * 0.45 * (1 - smooth(20, 55, polDeg));
        // inside the head there is no outside direction: fade the direction-dependent colouring with the interior
        // weight (also avoids a jump when a source on the vertical axis passes ear level)
        const extW = out[K_EXT];
        for (let q = 0; q < N_EQ; q++) g[q] *= extW;
        fq[5] = Math.min(n1 * N2_RATIO, 0.45 * fs);
      }

      _eqCoeffs(st) {
        const g = st.eqGain;
        const cf = st.eqCoef;
        for (let k = 0; k < N_EQ; k++) {
          const t = this.eqTrig[k];
          const A = Math.pow(10, g[k] / 40);
          let cw = t.cw, sw = t.sw;
          if (t.dyn) {
            const w0 = (2 * PI * st.eqFreq[k]) / this.fs;
            cw = Math.cos(w0);
            sw = Math.sin(w0);
          }
          let b0, b1, b2, a0, a1, a2;
          if (t.type === 'peak') {
            const al = sw / (2 * t.q);
            b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A;
            a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A;
          } else {
            const al = (sw / 2) * Math.SQRT2;
            const sA = Math.sqrt(A);
            b0 = A * (A + 1 + (A - 1) * cw + 2 * sA * al);
            b1 = -2 * A * (A - 1 + (A + 1) * cw);
            b2 = A * (A + 1 + (A - 1) * cw - 2 * sA * al);
            a0 = A + 1 - (A - 1) * cw + 2 * sA * al;
            a1 = 2 * (A - 1 - (A + 1) * cw);
            a2 = A + 1 - (A - 1) * cw - 2 * sA * al;
          }
          const o = k * 5;
          cf[o] = b0 / a0; cf[o + 1] = b1 / a0; cf[o + 2] = b2 / a0; cf[o + 3] = a1 / a0; cf[o + 4] = a2 / a0;
        }
      }

      process(inputs, outputs, parameters) {
        const o0 = outputs[0];
        if (!o0 || !o0.length) return true;
        const oL = o0[0];
        const oR = o0.length > 1 ? o0[1] : o0[0];
        const send = outputs.length > 1 && outputs[1].length ? outputs[1][0] : null;
        const N = oL.length;
        oL.fill(0);
        if (oR !== oL) oR.fill(0);
        if (send) send.fill(0);
        if (this.erBus[0].length !== N) this.erBus = [new Float32Array(N), new Float32Array(N)];
        const busL = this.erBus[0], busR = this.erBus[1];
        busL.fill(0);
        busR.fill(0);
        this.erUsed = false;
        for (let i = 0; i < this.n; i++) {
          const st = this.src[i];
          const chans = inputs[i];
          const inp = chans && chans.length ? chans[0] : null;
          let active = false;
          if (inp) {
            for (let j = 0; j < N; j++) {
              if (inp[j] !== 0) { active = true; break; }
            }
          }
          if (active) st.silent = 0;
          else st.silent += N;
          if (st.silent > BUF) { st.snap = true; continue; } // delay line fully flushed: skip
          this._render(st, i, active ? inp : null, parameters, oL, oR, send, N);
        }
        if (this.erUsed || this.erTail > 0) {
          this.erTail = this.erUsed ? 4096 : this.erTail - N; // let the diffusers ring out
          this._diffuse(busL, 0, N);
          this._diffuse(busR, 1, N);
          for (let j = 0; j < N; j++) { oL[j] += busL[j]; oR[j] += busR[j]; }
        }
        return true;
      }

      _diffuse(x, ear, N) {
        const g = AP_G;
        for (const ap of this.ap[ear]) {
          const buf = ap.buf, D = ap.D;
          let p = ap.p;
          for (let j = 0; j < N; j++) {
            const vd = buf[p];
            const v = x[j] + g * vd; // v[n] = x[n] + g v[n-D]
            x[j] = vd - g * v; // y[n] = -g v[n] + v[n-D]  (all-pass)
            buf[p] = v;
            p = p + 1 === D ? 0 : p + 1;
          }
          ap.p = p;
        }
      }

      _render(st, i, inp, P, oL, oR, send, N) {
        const nm = this.names[i];
        const px = P[nm[0]], py = P[nm[1]], pz = P[nm[2]], pw = P[nm[3]];
        const cur = st.cur, tgt = st.tgt, stp = st.step, buf = st.buf;
        const cf = st.eqCoef, es = st.eqState, hs = st.hs, el = st.erLp, sh = st.shLp;
        const shK = this.shK;
        const busL = this.erBus[0], busR = this.erBus[1];
        if (this.cfg.er > 0.0005) this.erUsed = true;
        const HK = this.HK, HB = this.HB, HN = this.HN, HA1 = this.HA1;
        const c = this.cfg;
        const erOn = c.er > 0.0005;
        const set = this.set;
        const eqOn = (!set && (c.cue > 0.0005 || c.pinna > 0.0005)) || (c.exaggerate || 0) > 0.0005;
        const erK = this.erLpK;
        const T = set ? set.taps : 0;
        const xL = st.xL, xR = st.xR, hCL = st.hCL, hCR = st.hCR, hPL = st.hPL, hPR = st.hPR;
        let xp = st.xp;
        let w = st.w;
        for (let s0 = 0; s0 < N; s0 += SUB) {
          const s1 = s0 + SUB < N ? s0 + SUB : N;
          const len = s1 - s0;
          const idx = s1 - 1;
          const x = px.length > 1 ? px[idx] : px[0];
          const y = py.length > 1 ? py[idx] : py[0];
          const z = pz.length > 1 ? pz[idx] : pz[0];
          const wv = pw.length > 1 ? pw[idx] : pw[0];
          this._controls(x, y, z, wv, tgt, st);
          if (eqOn) this._eqCoeffs(st);
          let xf = false;
          if (set) {
            if (st.hSet !== set) {
              this._interp(set, st.az, st.el, hCL, hCR);
              hPL.set(hCL); hPR.set(hCR);
              st.hSet = set; st.hAz = st.az; st.hEl = st.el;
              if (st.xp >= T) { st.xp = 0; xp = 0; }
            } else if (Math.abs(st.az - st.hAz) > 0.05 || Math.abs(st.el - st.hEl) > 0.05) {
              hPL.set(hCL); hPR.set(hCR);
              this._interp(set, st.az, st.el, hCL, hCR);
              st.hAz = st.az; st.hEl = st.el;
              xf = true;
            }
          }
          if (st.snap) {
            cur.set(tgt);
            st.snap = false;
            if (set) { hPL.set(hCL); hPR.set(hCR); xf = false; }
          }
          const inv = 1 / len;
          for (let k = 0; k < NCTRL; k++) stp[k] = (tgt[k] - cur[k]) * inv;
          for (let j = s0; j < s1; j++) {
            for (let k = 0; k < NCTRL; k++) cur[k] += stp[k];
            let v = inp ? inp[j] : 0;
            if (eqOn) {
              for (let q = 0; q < N_EQ; q++) {
                const o = q * 5, so = q * 2;
                const yv = cf[o] * v + es[so];
                es[so] = cf[o + 1] * v - cf[o + 3] * yv + es[so + 1];
                es[so + 1] = cf[o + 2] * v - cf[o + 4] * yv;
                v = yv;
              }
            }
            buf[w] = v;

            // direct path + shoulder reflection, per ear
            const dL = cur[K_DL], dR = cur[K_DR];
            let sL = rdCubic(buf, w, dL);
            let sR = rdCubic(buf, w, dR);
            let yL, yR;
            if (set) {
              // measured ear model: per-ear minimum-phase FIR on the delayed signal (cross-faded on changes)
              xL[xp] = sL; xL[xp + T] = sL;
              xR[xp] = sR; xR[xp + T] = sR;
              const b = xp + T;
              let cL = 0, cR = 0;
              if (xf) {
                let pL = 0, pR = 0;
                for (let k = 0; k < T; k++) {
                  const vl = xL[b - k], vr = xR[b - k];
                  cL += hCL[k] * vl; pL += hPL[k] * vl;
                  cR += hCR[k] * vr; pR += hPR[k] * vr;
                }
                const al = (j - s0 + 1) / len;
                cL = pL + (cL - pL) * al;
                cR = pR + (cR - pR) * al;
              } else {
                for (let k = 0; k < T; k++) {
                  cL += hCL[k] * xL[b - k];
                  cR += hCR[k] * xR[b - k];
                }
              }
              xp = xp + 1 === T ? 0 : xp + 1;
              yL = cL;
              yR = cR;
            } else {
              const tg = cur[K_TG];
              if (tg > 1e-4) {
                const td = cur[K_TD];
                sh[0] += shK * (rdLin(buf, w, dL + td) - sh[0]);
                sh[1] += shK * (rdLin(buf, w, dR + td) - sh[1]);
                sL += tg * sh[0];
                sR += tg * sh[1];
              }
              // head shadow: H(s) = (alpha s + beta) / (s + beta), beta = 2c/a (bilinear transform)
              const aL = cur[K_HL], aR = cur[K_HR];
              yL = (aL * HK + HB) * HN * sL + (HB - aL * HK) * HN * hs[0] - HA1 * hs[1];
              hs[0] = sL; hs[1] = yL;
              yR = (aR * HK + HB) * HN * sR + (HB - aR * HK) * HN * hs[2] - HA1 * hs[3];
              hs[2] = sR; hs[3] = yR;
            }
            const ext = cur[K_EXT];
            let outLv = yL * cur[K_AL] * ext;
            let outRv = yR * cur[K_AR] * ext;

            // early reflections
            if (erOn) {
              let eL = 0, eR = 0;
              for (let k = 0; k < N_ER; k++) {
                const o = K_ER + k * 4;
                eL += cur[o + 2] * rdLin(buf, w, cur[o]);
                eR += cur[o + 3] * rdLin(buf, w, cur[o + 1]);
              }
              el[0] += erK * (eL - el[0]);
              el[1] += erK * (eR - el[1]);
              busL[j] += el[0] * ext; // diffused after all sources are summed (see process)
              busR[j] += el[1] * ext;
            }

            // interior path (time-aligned with the direct path, so cross-fades do not comb-filter)
            const iw = cur[K_INT];
            if (iw > 1e-4) {
              outLv += iw * cur[K_IGL] * rdLin(buf, w, cur[K_IDL]);
              outRv += iw * cur[K_IGR] * rdLin(buf, w, cur[K_IDR]);
            }

            oL[j] += outLv;
            oR[j] += outRv;
            if (send) send[j] += cur[K_SG] * rdLin(buf, w, cur[K_SD]);
            w = (w + 1) & MASK;
          }
        }
        st.w = w;
        st.xp = xp;
      }
    }

    registerProcessor('aether-binaural', AetherBinauralProcessor);
  }

  // ===========================================================================================
  // Measured ear models: decode the compact magnitude sets of hrtf/*.js into minimum-phase FIRs
  // ===========================================================================================
  const MEASURED_GAIN = 0.78; // level match with the structural model (measured by tests/test-measured.js)

  function fftInPlace(re, im, inverse) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = ((inverse ? 2 : -2) * Math.PI) / len;
      const wr = Math.cos(ang), wi = Math.sin(ang);
      const h = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let j = 0; j < h; j++) {
          const a = i + j, b = a + h;
          const vr = re[b] * cr - im[b] * ci;
          const vi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - vr; im[b] = im[a] - vi;
          re[a] += vr; im[a] += vi;
          const t = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = t;
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }

  function decodeBase64(b64) {
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  /**
   * Build minimum-phase FIRs at sample rate fs from a compact ear model.
   * k scales the fine spectral structure (deviation from a ~1-octave smoothed curve): 1 = as measured,
   * > 1 = exaggerated pinna cues (spectral contrast enhancement), < 1 = flattened. Broad level differences
   * (head shadow, interaural level difference) stay as measured.
   */
  function buildHrirSet(raw, fs, k = 1) {
    const g = raw.grid;
    const nb = raw.bands.n;
    const nDir = g.nEl * g.nAz;
    if (!raw._q) raw._q = decodeBase64(raw.data);
    const q = raw._q;
    const N = 512;
    const half = N / 2;
    const taps = Math.min(160, Math.max(48, Math.round(0.00145 * fs)));
    const fade = Math.max(4, Math.round(taps * 0.25));
    const lfMin = Math.log2(raw.bands.fmin), lfMax = Math.log2(raw.bands.fmax);
    const binPos = new Float64Array(half + 1); // fractional band index of each FFT bin
    for (let b = 0; b <= half; b++) {
      const f = Math.max(1, (b * fs) / N);
      binPos[b] = Math.max(0, Math.min(nb - 1, ((Math.log2(f) - lfMin) / (lfMax - lfMin)) * (nb - 1)));
    }
    const out = new Float32Array(nDir * 2 * taps);
    const db = new Float64Array(nb);
    const sm = new Float64Array(nb);
    const re = new Float64Array(N), im = new Float64Array(N);
    let power = 0;
    const R = 5; // +-5 bands ~ +-0.5 octave
    for (let d = 0; d < nDir; d++) {
      for (let ear = 0; ear < 2; ear++) {
        const off = (d * 2 + ear) * nb;
        for (let i = 0; i < nb; i++) db[i] = raw.q.offset + q[off + i] * raw.q.step;
        if (k !== 1) {
          for (let i = 0; i < nb; i++) {
            let acc = 0, wsum = 0;
            for (let j = Math.max(0, i - R); j <= Math.min(nb - 1, i + R); j++) {
              const wt = 1 - Math.abs(j - i) / (R + 1);
              acc += wt * db[j];
              wsum += wt;
            }
            sm[i] = acc / wsum;
          }
          for (let i = 0; i < nb; i++) db[i] = sm[i] + k * (db[i] - sm[i]);
        }
        for (let b = 0; b <= half; b++) {
          const x = binPos[b];
          const i0 = Math.min(nb - 2, Math.floor(x));
          const t = x - i0;
          const v = ((db[i0] * (1 - t) + db[i0 + 1] * t) * Math.LN10) / 20; // natural log of the magnitude
          re[b] = v; im[b] = 0;
          if (b > 0 && b < half) { re[N - b] = v; im[N - b] = 0; }
        }
        // real cepstrum, folded to the causal side -> minimum-phase log spectrum -> impulse response
        fftInPlace(re, im, true);
        for (let n = 1; n < half; n++) { re[n] *= 2; im[n] = 0; }
        for (let n = half + 1; n < N; n++) { re[n] = 0; im[n] = 0; }
        im[0] = 0; im[half] = 0;
        fftInPlace(re, im, false);
        for (let b = 0; b < N; b++) {
          const m = Math.exp(re[b]);
          const ph = im[b];
          re[b] = m * Math.cos(ph);
          im[b] = m * Math.sin(ph);
        }
        fftInPlace(re, im, true);
        const o = (d * 2 + ear) * taps;
        for (let n = 0; n < taps; n++) {
          let v = re[n];
          if (n >= taps - fade) v *= 0.5 + 0.5 * Math.cos((Math.PI * (n - (taps - fade) + 1)) / (fade + 1));
          out[o + n] = v;
          power += v * v;
        }
      }
    }
    // equal average power over all directions and both ears, times the level-match gain
    const scale = MEASURED_GAIN / Math.sqrt(power / (nDir * 2));
    for (let i = 0; i < out.length; i++) out[i] *= scale;
    return { taps, nAz: g.nAz, nEl: g.nEl, azStep: g.azStep, elMin: g.elMin, elStep: g.elStep, headRadius: raw.headRadius, data: out };
  }

  const scriptCache = {};
  function loadScript(src) {
    if (!scriptCache[src]) {
      scriptCache[src] = new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        el.onload = () => resolve();
        el.onerror = () => { delete scriptCache[src]; reject(new Error('cannot load ' + src)); };
        document.head.appendChild(el);
      });
    }
    return scriptCache[src];
  }

  async function loadEarModelData(id, base = 'hrtf/') {
    global.AETHER_HRTF = global.AETHER_HRTF || {};
    if (!global.AETHER_HRTF[id]) await loadScript(`${base}${id}.js`);
    if (!global.AETHER_HRTF[id]) throw new Error('ear model not found: ' + id);
    return global.AETHER_HRTF[id];
  }

  // ===========================================================================================
  // Main-thread wrapper
  // ===========================================================================================
  const DEFAULT_CFG = {
    headRadius: 0.0875, cue: 1, pinna: 1, torso: 1, er: 1, reverb: 0.35, exaggerate: 0,
    roomSize: 1, refDist: 1, minDist: 0.4, shoulder: 0.17
  };

  class BinauralRenderer {
    constructor(ctx, opts = {}) {
      this.ctx = ctx;
      this.maxSources = Math.max(1, Math.min(MAX_SOURCES, opts.sources || MAX_SOURCES));
      this.cfg = Object.assign({}, DEFAULT_CFG, opts.cfg || {});
      this.output = ctx.createGain(); // stereo binaural output
      this.reverbSend = ctx.createGain(); // mono send for the late reverb
      this.slots = [];
      for (let i = 0; i < this.maxSources; i++) {
        const input = ctx.createGain();
        input.channelCount = 1;
        input.channelCountMode = 'explicit';
        input.channelInterpretation = 'speakers';
        this.slots.push({ input, primed: false, lastT: 0, last: { x: 0, y: 0, z: -1.5, w: 0 } });
      }
      this.node = null;
      this.params = [];
      this.hrtf = null;
      this.mode = 'none';
      this.workletAvailable = false;
      this.earModel = null; // id of the measured ear model used in 'measured' mode
      this.earK = 1; // fine-structure scaling of the measured cues
      this.builtKey = {}; // id -> 'fs:k' of the version sent to the worklet
      this.loading = {};
      this.base = opts.base || 'hrtf/';
    }

    /** Load (if needed), build at the context rate and send an ear model to the worklet. */
    async prepareEarModel(id, k = this.earK) {
      if (!this.workletAvailable) throw new Error('measured ear models need AudioWorklet');
      const key = `${this.ctx.sampleRate}:${k.toFixed(3)}`;
      if (this.builtKey[id] === key) return;
      const pendingKey = id + '|' + key;
      if (!this.loading[pendingKey]) {
        this.loading[pendingKey] = (async () => {
          const raw = await loadEarModelData(id, this.base);
          const set = buildHrirSet(raw, this.ctx.sampleRate, k);
          this.node.port.postMessage({ type: 'hrtf', id, set });
          this.builtKey[id] = key;
        })().finally(() => { delete this.loading[pendingKey]; });
      }
      await this.loading[pendingKey];
    }

    /** Use a measured ear model (id) or the structural model (null) inside the worklet. */
    async useEarModel(id) {
      if (id) await this.prepareEarModel(id);
      if (this.node) this.node.port.postMessage({ type: 'useHrtf', id: id || null });
      if (id) this.earModel = id;
      this.activeEar = id || null;
    }

    /** Change the cue strength of the measured model (rebuilds the active set). */
    async setEarCue(k) {
      this.earK = Math.max(0, Math.min(2.5, k));
      if (this.mode === 'measured' && this.earModel) await this.prepareEarModel(this.earModel, this.earK);
    }

    /** Drop the scheduled future positions of slot i (before scheduling a new sequence of test bursts). */
    cancelSlot(i) {
      const s = this.slots[i];
      if (!s) return;
      const now = this.ctx.currentTime;
      let prms = [];
      if (this.mode !== 'hrtf' && this.params[i]) {
        const p = this.params[i];
        prms = [p.x, p.y, p.z, p.w];
      } else if (this.hrtf) {
        const h = this.hrtf.slots[i];
        prms = [h.panner.positionX, h.panner.positionY, h.panner.positionZ, h.extG.gain, h.intG.gain].filter(Boolean);
      }
      prms.forEach((prm) => prm.cancelScheduledValues(now));
      s.lastT = now;
    }

    /** Jump slot i to a position at audio time t (no glide), e.g. for test bursts. */
    jumpTo(i, x, y, z, w = 0, t) {
      const s = this.slots[i];
      if (!s) return;
      const at = Math.max(this.ctx.currentTime, t || 0);
      if (this.mode !== 'hrtf' && this.params[i]) {
        const p = this.params[i];
        p.x.setValueAtTime(x, at); p.y.setValueAtTime(y, at); p.z.setValueAtTime(z, at); p.w.setValueAtTime(w, at);
      } else if (this.hrtf) {
        const pn = this.hrtf.slots[i].panner;
        if (pn.positionX) { pn.positionX.setValueAtTime(x, at); pn.positionY.setValueAtTime(y, at); pn.positionZ.setValueAtTime(z, at); }
        else if (pn.setPosition) pn.setPosition(x, y, z);
        this.hrtf.slots[i].extG.gain.setValueAtTime(1, at);
        this.hrtf.slots[i].intG.gain.setValueAtTime(0, at);
      }
      s.primed = true;
      s.lastT = at;
      s.last = { x, y, z, w };
    }

    async init() {
      try {
        if (!this.ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
          throw new Error('AudioWorklet is not available');
        }
        if (!BinauralRenderer._moduleUrl) {
          const src = '(' + aetherBinauralWorklet.toString() + ')();';
          BinauralRenderer._moduleUrl = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
        }
        await this.ctx.audioWorklet.addModule(BinauralRenderer._moduleUrl);
        this.node = new AudioWorkletNode(this.ctx, 'aether-binaural', {
          numberOfInputs: this.maxSources,
          numberOfOutputs: 2,
          outputChannelCount: [2, 1],
          channelCount: 1,
          channelCountMode: 'explicit',
          channelInterpretation: 'speakers',
          processorOptions: { sources: this.maxSources, cfg: this.cfg }
        });
        this.node.connect(this.output, 0);
        this.node.connect(this.reverbSend, 1);
        for (let i = 0; i < this.maxSources; i++) {
          this.params.push({
            x: this.node.parameters.get('x' + i),
            y: this.node.parameters.get('y' + i),
            z: this.node.parameters.get('z' + i),
            w: this.node.parameters.get('w' + i)
          });
        }
        this.workletAvailable = true;
      } catch (err) {
        console.warn('[AETHER] structural binaural renderer unavailable; using the browser HRTF panner.', err);
        this.workletAvailable = false;
      }
      this.setMode(this.workletAvailable ? 'structural' : 'hrtf');
      return this;
    }

    input(i) {
      return this.slots[i] ? this.slots[i].input : null;
    }

    _buildHrtf() {
      if (this.hrtf) return;
      const ctx = this.ctx;
      const out = ctx.createGain();
      out.connect(this.output);
      const send = ctx.createGain();
      send.gain.value = this.cfg.reverb;
      send.connect(this.reverbSend);
      const slots = this.slots.map(() => {
        const extG = ctx.createGain();
        const panner = ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = 1;
        panner.rolloffFactor = 1;
        panner.maxDistance = 50;
        const intG = ctx.createGain();
        intG.gain.value = 0;
        extG.connect(panner);
        panner.connect(out);
        intG.connect(out);
        return { extG, panner, intG };
      });
      this.hrtf = { out, send, slots };
    }

    setMode(mode) {
      if ((mode === 'structural' || mode === 'measured') && !this.workletAvailable) mode = 'hrtf';
      if (mode === 'measured' && !this.earModel) mode = 'structural';
      if (mode !== 'structural' && mode !== 'hrtf' && mode !== 'measured') mode = this.workletAvailable ? 'structural' : 'hrtf';
      const isWorklet = (m) => m === 'structural' || m === 'measured';
      if (isWorklet(mode)) this.useEarModel(mode === 'measured' ? this.earModel : null).catch((e) => console.warn('[AETHER] ear model', e));
      if (mode === this.mode) return this.mode;
      if (isWorklet(mode) && isWorklet(this.mode)) { this.mode = mode; return mode; }
      if (mode === 'hrtf') this._buildHrtf();
      this.slots.forEach((s, i) => {
        try { s.input.disconnect(); } catch (_) { /* not connected */ }
        if (isWorklet(mode)) {
          s.input.connect(this.node, 0, i);
        } else {
          const h = this.hrtf.slots[i];
          s.input.connect(h.extG);
          s.input.connect(h.intG);
          s.input.connect(this.hrtf.send);
        }
        s.primed = false;
      });
      this.mode = mode;
      // re-apply the last known positions immediately
      this.slots.forEach((s, i) => this.setPosition(i, s.last.x, s.last.y, s.last.z, s.last.w));
      return mode;
    }

    setConfig(cfg) {
      Object.assign(this.cfg, cfg || {});
      if (this.node) this.node.port.postMessage({ type: 'config', cfg: this.cfg });
      if (this.hrtf) this.hrtf.send.gain.setTargetAtTime(this.cfg.reverb, this.ctx.currentTime, 0.05);
    }

    /** Make the next setPosition of slot i jump instead of gliding. */
    unprime(i) {
      if (i === undefined) this.slots.forEach((s) => { s.primed = false; });
      else if (this.slots[i]) this.slots[i].primed = false;
    }

    /**
     * Schedule the position of slot i to be (x, y, z) with interior weight w at audio time t.
     * Successive calls build a piecewise-linear trajectory (call with t = now + lookahead).
     */
    setPosition(i, x, y, z, w = 0, t) {
      const s = this.slots[i];
      if (!s) return;
      const now = this.ctx.currentTime;
      if (t === undefined || t < now) t = now;
      const jump = !s.primed;
      if (!jump && t <= s.lastT + 0.002) return;
      const ramp = (prm, v) => {
        if (!prm) return;
        if (jump) {
          prm.cancelScheduledValues(now);
          prm.setValueAtTime(v, now);
        } else {
          prm.linearRampToValueAtTime(v, t);
        }
      };
      if ((this.mode === 'structural' || this.mode === 'measured') && this.params[i]) {
        const p = this.params[i];
        ramp(p.x, x); ramp(p.y, y); ramp(p.z, z); ramp(p.w, Math.max(0, Math.min(1, w)));
      } else if (this.mode === 'hrtf' && this.hrtf) {
        const h = this.hrtf.slots[i];
        const pn = h.panner;
        let px = x, py = y, pz = z;
        const d = Math.sqrt(x * x + y * y + z * z);
        if (d < 0.2) {
          const k = 0.2 / Math.max(1e-6, d);
          if (d < 1e-6) { px = 0; py = 0; pz = -0.2; } else { px *= k; py *= k; pz *= k; }
        }
        const wi = Math.max(0, Math.min(1, w));
        if (pn.positionX) {
          ramp(pn.positionX, px); ramp(pn.positionY, py); ramp(pn.positionZ, pz);
        } else if (pn.setPosition) {
          pn.setPosition(px, py, pz);
        }
        ramp(h.extG.gain, Math.cos(wi * Math.PI / 2));
        ramp(h.intG.gain, 0.8 * Math.sin(wi * Math.PI / 2));
      }
      s.primed = true;
      s.lastT = t;
      s.last = { x, y, z, w };
    }
  }

  global.AetherBinaural = {
    BinauralRenderer,
    MAX_SOURCES,
    DEFAULT_CFG,
    MEASURED_GAIN,
    buildHrirSet,
    loadEarModelData,
    workletModule: aetherBinauralWorklet
  };
})(typeof window !== 'undefined' ? window : globalThis);
