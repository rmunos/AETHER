/**
 * AETHER // Binaural beats carried by rich sounds (AudioWorklet frequency shifter)
 *
 * A mono sound goes in; the left ear gets it shifted down by b/2 Hz and the right ear shifted up by b/2 Hz
 * (single-sideband frequency shift with an IIR Hilbert pair). Every frequency component then differs by exactly b Hz
 * between the ears, so the whole sound (surf, breath, humming...) carries a binaural beat at b Hz, while each ear
 * alone hears the sound unchanged: the loudness envelope is the same, and a shift of a few hertz is inaudible on
 * noise. Binaural beats come from the components below about 1.5 kHz; the shift is harmless above.
 *
 * Hilbert pair: two chains of four second-order all-pass sections in z^-2 (coefficients a^2 of O. Niemitalo's
 * design), the first chain delayed by one sample; phase difference 90 deg +- 0.7 deg from 40 Hz to 16 kHz at
 * 48 kHz (unwanted sideband about 44 dB down). Below 40 Hz the pair loses accuracy and the unwanted sideband would
 * make each ear pulse slightly, so the input is first high-passed at 45 Hz (fourth order; the same in both ears).
 *
 * Loaded from a Blob URL like the other worklets. One input (mono), one stereo output; k-rate parameter 'beat' (Hz).
 */
(function (global) {
  'use strict';

  function aetherShiftWorklet() {
    const A1 = [0.6923878, 0.9360654322959, 0.988229522686, 0.9987488452737].map((a) => a * a);
    const A2 = [0.4021921162426, 0.856171088242, 0.9722909545651, 0.9952884791278].map((a) => a * a);
    const TAU = Math.PI * 2;

    class AetherShiftProcessor extends AudioWorkletProcessor {
      static get parameterDescriptors() {
        return [{ name: 'beat', defaultValue: 4, minValue: 0, maxValue: 40, automationRate: 'k-rate' }];
      }

      constructor() {
        super();
        this.fs = sampleRate;
        this.s1 = new Float64Array(16); // per section: x[n-1], x[n-2], y[n-1], y[n-2]
        this.s2 = new Float64Array(16);
        this.d1 = 0;
        this.ph = 0;
        // fourth-order high-pass at 45 Hz (two RBJ biquads, Q 0.54 and 1.31: Butterworth)
        this.hp = [0.5412, 1.3066].map((q) => {
          const w0 = (2 * Math.PI * 45) / this.fs;
          const al = Math.sin(w0) / (2 * q);
          const cs = Math.cos(w0);
          const a0 = 1 + al;
          return { b0: (1 + cs) / 2 / a0, b1: -(1 + cs) / a0, b2: (1 + cs) / 2 / a0, a1: (-2 * cs) / a0, a2: (1 - al) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
        });
      }

      process(inputs, outputs, parameters) {
        const out = outputs[0];
        const L = out[0];
        const R = out[1] || out[0];
        const n = L.length;
        const dph = (Math.PI * parameters.beat[0]) / this.fs; // phasor at b/2 Hz
        const inp = inputs[0] && inputs[0][0];
        const s1 = this.s1;
        const s2 = this.s2;
        let d1 = this.d1;
        let ph = this.ph;
        for (let i = 0; i < n; i++) {
          let x = (inp ? inp[i] : 0) + 1e-20; // the tiny offset keeps the filters out of denormal range
          for (let h = 0; h < 2; h++) {
            const f = this.hp[h];
            const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
            f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = y;
            x = y;
          }
          // chain 1 (then delayed by one sample)
          let v = x;
          for (let k = 0; k < 4; k++) {
            const o = 4 * k;
            const y = A1[k] * (v + s1[o + 3]) - s1[o + 1];
            s1[o + 1] = s1[o];
            s1[o] = v;
            s1[o + 3] = s1[o + 2];
            s1[o + 2] = y;
            v = y;
          }
          const Q = d1;
          d1 = v;
          // chain 2
          let u = x;
          for (let k = 0; k < 4; k++) {
            const o = 4 * k;
            const y = A2[k] * (u + s2[o + 3]) - s2[o + 1];
            s2[o + 1] = s2[o];
            s2[o] = u;
            s2[o + 3] = s2[o + 2];
            s2[o + 2] = y;
            u = y;
          }
          const I = u;
          ph += dph;
          if (ph > TAU) ph -= TAU;
          const c = Math.cos(ph);
          const s = Math.sin(ph);
          L[i] = I * c + Q * s;
          if (R !== L) R[i] = I * c - Q * s;
        }
        this.d1 = d1;
        this.ph = ph;
        return true;
      }
    }

    registerProcessor('aether-shift', AetherShiftProcessor);
  }

  const AetherShifter = {
    _url: null,
    /** Load the worklet into ctx (once) and create a shifter node: mono in, stereo out (left -b/2, right +b/2). */
    async create(ctx) {
      if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') throw new Error('AudioWorklet is not available');
      if (!AetherShifter._url) {
        const src = '(' + aetherShiftWorklet.toString() + ')();';
        AetherShifter._url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
      }
      if (!ctx.__aetherShiftLoaded) ctx.__aetherShiftLoaded = ctx.audioWorklet.addModule(AetherShifter._url);
      await ctx.__aetherShiftLoaded;
      const node = new AudioWorkletNode(ctx, 'aether-shift', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        processorOptions: { shift: true }
      });
      return { node, beat: node.parameters.get('beat') };
    },
    workletModule: aetherShiftWorklet
  };

  global.AetherShifter = AetherShifter;
})(typeof window !== 'undefined' ? window : globalThis);
