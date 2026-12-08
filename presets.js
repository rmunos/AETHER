/**
 * AETHER // Presets and guided sessions
 * A preset lists the modules it uses; every module it does not list is switched off.
 */
(function (global) {
  'use strict';

  const PRESETS = {
    rebalGateway: {
      title: '1. REBAL, air',
      desc: 'Two streams of breath, left and right, the left one darker and the right one brighter. Straight up through the body and the head on the inhale; out of the crown, over and down around you on the exhale. Fountain, then spiral, then the sustained balloon.',
      mechTitle: 'REBAL (Resonant Energy Balloon), Monroe Gateway Experience, Discovery #3',
      mechText: 'Breathe with the sound. INHALE: the energy climbs straight up from the soles through your body and your head. EXHALE: it leaves the crown upwards like a fountain, arcs over, flows down around the outside of your body, curls under the feet and re-enters through the soles. After six breaths (5 s in, 5 s out) the flow becomes a spiral that winds down around you and coils back up; then the balloon is sustained. The two streams use the same type of sound (air, water, voice or harp: choose it in module 01), the left one lower and the right one higher, so you can tell them apart and follow each as it flows down beside you; in the spiral they circle around you. The sounds keep their pitch wherever they are: what moves is their position.',
      reverbMix: 0.3,
      breath: { inhaleSec: 5, holdIn: 0, exhaleSec: 5, holdOut: 0 },
      spatial: { enabled: true, trajectory: 'rebal', rebalMode: 'program', palette: 'breath', count: 2, gain: 0.69, distance: 1.9, turns: 1.25, room: 0.45, innerSwirl: 0, fountainBreaths: 6, spiralBreaths: 6 },
      pac: { enabled: true, gain: 0.12, harmonics: 0.8, theta: 4.0, breath: 0.7, baseFreq: 216, sound: 'monroe' },
      sub: { enabled: true, pattern: 'breath', gain: 0.18, freq: 27 }
    },
    rebalWaves: {
      title: '2. REBAL, water',
      desc: 'Each breath is a wave: it swells as it rises up the body, breaks out of the crown and washes down around you, then flows back in at the soles. Two streams: deep water on the left, bright bubbling water on the right.',
      mechTitle: 'REBAL as water waves',
      mechText: 'The same REBAL flow carried by water: the wave gathers while you breathe in, breaks over your head when you breathe out and pours down around you, with bubbling foam that the ears can follow in space. Water is broadband and full of tiny transients, which gives the ears clear direction cues.',
      reverbMix: 0.32,
      breath: { inhaleSec: 5, holdIn: 0, exhaleSec: 5, holdOut: 0 },
      spatial: { enabled: true, trajectory: 'rebal', rebalMode: 'program', palette: 'waves', count: 2, gain: 0.71, distance: 1.9, turns: 1.25, room: 0.5, innerSwirl: 0, fountainBreaths: 6, spiralBreaths: 6 },
      pac: { enabled: true, gain: 0.11, harmonics: 0.8, theta: 4.0, breath: 0.7, baseFreq: 216, sound: 'air' },
      sub: { enabled: true, pattern: 'breath', gain: 0.17, freq: 27 }
    },
    rebalChoir: {
      title: '3. REBAL spiral, voice',
      desc: 'Two hummed voices a fifth apart, the lower on the left and the higher on the right, wind down around you and rise back up through the body. Slower breathing (5 / min).',
      mechTitle: 'Spiral REBAL with resonant voices',
      mechText: 'The voices recall the Gateway "resonant tuning" hum. Each holds its note of a major chord, so only their positions move: they spiral down around you on the exhale and coil back up the body on the inhale.',
      reverbMix: 0.42,
      breath: { inhaleSec: 4.5, holdIn: 1, exhaleSec: 6.5, holdOut: 0 },
      spatial: { enabled: true, trajectory: 'rebal', rebalMode: 'spiral', palette: 'choir', count: 2, gain: 0.79, distance: 2.1, turns: 1.5, room: 0.55 },
      pac: { enabled: true, gain: 0.19, harmonics: 0.8, theta: 5.0, breath: 0.8, baseFreq: 216, sound: 'monroe' },
      sub: { enabled: true, pattern: 'breath', gain: 0.28, freq: 27 }
    },
    rebalHarp: {
      title: '4. REBAL, harp',
      desc: 'Two harps playing the same chord, the left one an octave lower than the right: clear note onsets that are easy to follow in space.',
      mechTitle: 'REBAL traced by harp notes',
      mechText: 'Each stream plays chord notes in a free order along its path; the onsets make the streams easy to follow in space and the notes always agree with each other. Breathe with the sound: straight up through the body on the inhale, out of the crown and down around you on the exhale.',
      reverbMix: 0.38,
      breath: { inhaleSec: 5, holdIn: 0, exhaleSec: 5, holdOut: 0 },
      spatial: { enabled: true, trajectory: 'rebal', rebalMode: 'program', palette: 'harp', count: 2, gain: 0.73, distance: 1.9, turns: 1.25, room: 0.45, fountainBreaths: 6, spiralBreaths: 6 },
      pac: { enabled: true, gain: 0.15, harmonics: 0.8, theta: 4.0, breath: 0.7, baseFreq: 216, sound: 'monroe' },
      sub: { enabled: true, pattern: 'breath', gain: 0.19, freq: 27 }
    },
    surfBowls: {
      title: '5. Breath-paced surf & bowls',
      desc: 'Ocean surf breaking once per breath, warm bowls wandering slowly around you, a soft heartbeat.',
      mechTitle: 'Slow paced breathing (≈ 6 breaths / min)',
      mechText: 'Breathing at about six breaths per minute with a longer exhale is the classic "resonance" breathing rate. The surf draws back on the inhale and breaks on the exhale, so you can follow it without counting.',
      reverbMix: 0.4,
      breath: { inhaleSec: 4.5, holdIn: 0, exhaleSec: 6.5, holdOut: 0 },
      spatial: { enabled: true, trajectory: 'sphere', palette: 'bowl', count: 3, gain: 0.58, speed: 0.04, distance: 2.2, room: 0.55 },
      ganzfeld: { enabled: true, texture: 'surf', gain: 0.32, color: 0.55, sweep: 0.7 },
      sub: { enabled: true, pattern: 'heartbeat', gain: 0.25, freq: 32, pulse: 0.9 }
    },
    edgeOfChaos: {
      title: '6. Edge of chaos (quiet the narrative)',
      desc: 'A melody that never quite repeats, scattered in 3D, over water droplets and a drifting cavern.',
      mechTitle: 'Unpredictable but structured sound',
      mechText: 'Near r ≈ 3.7 the logistic map produces short motifs that mutate before they can loop. Attention keeps tracking the sound without settling into prediction or inner dialogue. Each note is placed at its own point in space.',
      reverbMix: 0.5,
      spatial: { enabled: true, trajectory: 'sphere', palette: 'water', count: 3, gain: 0.46, speed: 0.06, distance: 2.4, room: 0.55 },
      chaos: { enabled: true, palette: 'hybrid', rhythm: 'avalanche', scale: 'pentatonic', gain: 0.51, r: 3.74, rate: 2.6, register: 0.45, morph: 0.6, space3d: true },
      ganzfeld: { enabled: true, texture: 'cavern', gain: 0.21, color: 0.55, sweep: 0.6 }
    },
    lucidTheta: {
      title: '7. Theta beat on waves (Monroe style)',
      desc: '6 Hz binaural beat carried by ocean waves, soft pink noise and tones, as in the Monroe recordings; breath streams orbiting at ear level.',
      mechTitle: 'A binaural beat on rich sounds',
      mechText: 'Waves, pink noise and tones play in one ear and, shifted by 6 Hz, in the other, so every part of the sound beats between the ears; each ear alone hears ordinary waves. 6 Hz lies in the theta range associated with drowsy, image-rich states. Evidence that binaural beats entrain brain rhythms is mixed; treat it as a texture that many people find helpful for letting go.',
      reverbMix: 0.45,
      spatial: { enabled: true, trajectory: 'orbit', palette: 'breath', count: 2, gain: 0.40, speed: 0.05, distance: 1.6, room: 0.5 },
      pac: { enabled: true, gain: 0.48, harmonics: 0.8, theta: 6.0, breath: 0.75, baseFreq: 216, sound: 'monroe' },
      sub: { enabled: true, pattern: 'breath', gain: 0.24, freq: 27 }
    },
    horizon: {
      title: '8. Endless horizon',
      desc: 'An endlessly rising staircase on the notes of one chord (Shepard–Risset), soft chimes far away, a slow pulse.',
      mechTitle: 'Shepard–Risset paradox, in harmony',
      mechText: 'The notes of one chord, in every octave, step upwards forever under a fixed spectral envelope, so the sound rises without arriving while staying consonant. Combined with distant, wandering chimes it opens a sense of space and suspends the feeling of linear time.',
      reverbMix: 0.65,
      spatial: { enabled: true, trajectory: 'sphere', palette: 'chimes', count: 3, gain: 0.42, speed: 0.04, distance: 3.0, room: 0.7 },
      fractal: { enabled: true, gain: 0.51, speed: 0.05, depth: 0.7, center: 216 },
      sub: { enabled: true, pattern: 'pulse', gain: 0.25, freq: 27, pulse: 0.5 }
    },
    grounding: {
      title: '9. Somatic grounding',
      desc: 'Low heartbeat felt in the body, bowls circling at ear level, surf, a slow delta beat.',
      mechTitle: 'Body-focused low frequencies',
      mechText: 'A 30 Hz tone with harmonics, shaped as a slow heartbeat, gives the attention something to rest on in the body while the bowls circle around you.',
      reverbMix: 0.4,
      breath: { inhaleSec: 5, holdIn: 0, exhaleSec: 7, holdOut: 0 },
      spatial: { enabled: true, trajectory: 'orbit', palette: 'bowl', count: 2, gain: 0.43, speed: 0.04, distance: 1.5, room: 0.45 },
      pac: { enabled: true, gain: 0.22, harmonics: 0.8, theta: 3.0, breath: 0.85, baseFreq: 216, sound: 'tones' },
      ganzfeld: { enabled: true, texture: 'surf', gain: 0.20, color: 0.75, sweep: 0.5 },
      sub: { enabled: true, pattern: 'heartbeat', gain: 0.37, freq: 30, pulse: 0.85 }
    },
    ganzfeld: {
      title: '10. Sonic void (Ganzfeld)',
      desc: 'Uniform decorrelated noise with slowly drifting vowel resonances, faint voices looping over your head.',
      mechTitle: 'Auditory Ganzfeld',
      mechText: 'A uniform, featureless sound field (usually paired with diffuse light over closed eyes) removes external anchors; after a few minutes many people notice spontaneous imagery.',
      reverbMix: 0.7,
      spatial: { enabled: true, trajectory: 'vertical', palette: 'choir', count: 2, gain: 0.31, speed: 0.03, distance: 2.4, room: 0.65 },
      pac: { enabled: true, gain: 0.31, harmonics: 0.8, theta: 4.5, breath: 0.6, baseFreq: 216, sound: 'tones' },
      ganzfeld: { enabled: true, texture: 'cavern', gain: 0.62, color: 0.65, sweep: 0.8 }
    },
    shamanic: {
      title: '11. Shamanic drum journey',
      desc: 'Frame drum and rattle at 4 beats / s: steady, but never exactly the same. The drum sways in front of you, the rattle circles slowly around you; resonant voices wander far away.',
      mechTitle: 'Rhythmic drumming at about 4 beats per second',
      mechText: 'Steady drumming in this range is used in many traditions for journeying (Harner; Maxfield). The pulse never quite repeats: tiny timing shifts as with a human drummer, wandering accents, every stroke slightly different, which keeps the mind from tuning it out while the rhythm carries you.',
      reverbMix: 0.38,
      spatial: { enabled: true, trajectory: 'sphere', palette: 'choir', count: 2, gain: 0.44, speed: 0.04, distance: 2.4, room: 0.5 },
      trance: { enabled: true, instrument: 'drumRattle', gain: 0.75, tempo: 4.0, variation: 0.35 },
      sub: { enabled: true, pattern: 'breath', gain: 0.31, freq: 27 }
    },
    tranceBowls: {
      title: '12. Trance bowls',
      desc: 'Singing bowls struck in a slow, almost repeating pattern, two bowls turning around you, a gentle surf.',
      mechTitle: 'Repetition with small variations',
      mechText: 'A short pattern of bowl notes repeats at 2 strikes per second with small changes in timing, order and strength, so it is hypnotic without becoming mechanical. All notes belong to one chord on the tonal centre.',
      reverbMix: 0.45,
      breath: { inhaleSec: 5, holdIn: 0, exhaleSec: 6, holdOut: 0 },
      trance: { enabled: true, instrument: 'bowls', gain: 0.59, tempo: 4.0, variation: 0.35 },
      ganzfeld: { enabled: true, texture: 'surf', gain: 0.27, color: 0.65, sweep: 0.5 },
      sub: { enabled: true, pattern: 'breath', gain: 0.21, freq: 27 }
    },
    gamelanBinaural: {
      title: '13. Gamelan between the ears',
      desc: 'A gamelan whose shimmer is a 5 Hz binaural beat: paired metallophones and a gong, a slow melody and fast interlocking figures, one cycle per breath. One earphone: clean notes; both: the shimmer.',
      mechTitle: 'Ombak, the shimmer of Balinese gamelan, made binaural',
      mechText: 'Balinese metallophones are made in pairs tuned a few hertz apart, so every note shimmers (ombak). Here each partner sounds in one ear: the shimmer arises only in your head, at 5 Hz. The gong sounds as you start to breathe out; the melody stays on the notes of the tonal centre.',
      reverbMix: 0.35,
      breath: { inhaleSec: 5, holdIn: 0, exhaleSec: 6, holdOut: 0 },
      pac: { enabled: true, gain: 0.82, harmonics: 0.8, theta: 5.0, breath: 0.5, baseFreq: 216, sound: 'gamelan' },
      sub: { enabled: true, pattern: 'breath', gain: 0.30, freq: 27 }
    },
    hiddenMelody: {
      title: '14. Melody between the ears',
      desc: 'Surf in both ears and a faint melody that exists only inside your head: it rises as you breathe in and falls as you breathe out. One earphone: only surf.',
      mechTitle: 'Dichotic (Huggins) pitch',
      mechText: 'The surf is identical in both ears except for a narrow band whose phase is turned in one ear. Neither ear receives a tone, but the brain, comparing the ears, hears one at the centre of the band. A soft real tone plays the same notes for the first 45 seconds and fades away: keep following the notes when it is gone. In a classic experiment, untrained listeners recognised such hidden melodies 93 % of the time.',
      reverbMix: 0.25,
      breath: { inhaleSec: 5, holdIn: 0, exhaleSec: 6, holdOut: 0 },
      huggins: { enabled: true, gain: 0.67, bed: 'surf', notes: 4, guide: 'fade' },
      sub: { enabled: true, pattern: 'breath', gain: 0.22, freq: 27 }
    },
    drumJourney: {
      title: '15. Accelerating drum journey',
      desc: 'Frame drum and rattle that start slowly and accelerate over 8 minutes to a fast, intense pulse, stop on a last stroke, and leave a silence. Then it starts again.',
      mechTitle: 'Acceleration, then silence',
      mechText: 'Many trance practices (Sufi dhikr, Balinese kecak, shamanic drumming) build the rhythm up over many minutes and then stop suddenly; the silence that follows is often the strongest moment. Let the drum carry you; when it stops, stay with the silence.',
      reverbMix: 0.35,
      trance: { enabled: true, instrument: 'drumRattle', gain: 0.83, tempo: 6, variation: 0.3, form: 'journey', journeyMin: 8 },
      sub: { enabled: true, pattern: 'breath', gain: 0.28, freq: 27 }
    },
    closeUp: {
      title: '16. Close-up whisper & droplets',
      desc: 'A whisper circling close to your head, droplets orbiting at arm\u2019s length.',
      mechTitle: 'Near-field binaural cues',
      mechText: 'Sources close to one ear produce a large level difference between the ears even at low frequencies, which is heard as intimate and very close; many people feel tingles along the scalp.',
      reverbMix: 0.2,
      spatial: { enabled: true, trajectory: 'orbit', palette: 'water', count: 2, gain: 0.35, speed: 0.07, distance: 0.8, room: 0.2 },
      asmr: { enabled: true, palette: 'whisper', gain: 0.32, proximity: 0.1, rate: 3, resonance: 0.6 }
    },
    locTest: {
      title: '17. Localisation check',
      desc: 'Noise bursts at fixed named points (front, right, behind, left, above, below...). Use it to check what you hear.',
      mechTitle: 'Check what you hear',
      mechText: 'The canvas shows where each burst is rendered. Left/right is easy for everyone; front/back and up/down depend on how well generic ear cues fit your own ears. The app exaggerates these cues (muffled behind and below, stronger left/right).',
      reverbMix: 0.15,
      spatial: { enabled: true, trajectory: 'test', palette: 'breath', count: 1, gain: 0.77, distance: 1.6, room: 0.4 }
    }
  };

  // Guided sessions: each step morphs every module towards its target over `fade` seconds.
  const JOURNEYS = {
    rebalSession: {
      title: 'REBAL session',
      steps: [
        { at: 0, fade: 8, label: 'Settle. Let the surf set your breathing: in as the wave draws back, out as it breaks.', preset: 'surfBowls', over: { spatial: { gain: 0.32 }, sub: { pattern: 'breath', gain: 0.22 } } },
        { at: 150, fade: 20, label: 'Resonant tuning. Hum softly with the voices on each exhale if you like.', preset: 'rebalChoir', over: { spatial: { trajectory: 'orbit', speed: 0.03, count: 3 }, breath: { inhaleSec: 4.5, holdIn: 0, exhaleSec: 5.5 } } },
        { at: 300, fade: 12, label: 'REBAL fountain. Inhale straight up through the body and the head; exhale out of the crown, down around you, in at the soles.', preset: 'rebalGateway', over: { spatial: { rebalMode: 'fountain' } } },
        { at: 480, fade: 10, label: 'REBAL spiral. Wind the energy down around you, coil it back up inside.', preset: 'rebalGateway', over: { spatial: { rebalMode: 'spiral' } } },
        { at: 660, fade: 25, label: 'Sustain the balloon. Let the breath slow down; rest inside the field.', preset: 'rebalGateway', over: { spatial: { rebalMode: 'balloon', gain: 0.55 }, breath: { inhaleSec: 6, exhaleSec: 6 }, pac: { theta: 4.0, gain: 0.26 } } },
        { at: 1020, fade: 40, label: 'Return. The beat rises to alpha; feel your body, wriggle your fingers.', preset: 'horizon', over: { fractal: { speed: 0.02, gain: 0.30 }, pac: { enabled: true, theta: 10, gain: 0.25, harmonics: 0.8, baseFreq: 216, breath: 0.5 } } },
        { at: 1200, end: true, label: 'End of session.' }
      ]
    },
    deepRelax: {
      title: 'Deep relaxation',
      steps: [
        { at: 0, fade: 8, label: 'Surf and bowls. Lengthen the exhale.', preset: 'surfBowls' },
        { at: 240, fade: 30, label: 'Heartbeat slows; the bowls come closer.', preset: 'grounding', over: { sub: { pulse: 0.8 } } },
        { at: 540, fade: 40, label: 'Slow theta; let the body become heavy and still.', preset: 'lucidTheta', over: { pac: { theta: 4.5 }, spatial: { gain: 0.32 } } },
        { at: 780, fade: 40, label: 'Return gently.', preset: 'surfBowls', over: { spatial: { gain: 0.36 } } },
        { at: 900, end: true, label: 'End of session.' }
      ]
    },
    expansion: {
      title: 'Expansion',
      steps: [
        { at: 0, fade: 8, label: 'Settle with the surf.', preset: 'surfBowls', over: { spatial: { gain: 0.32 } } },
        { at: 120, fade: 12, label: 'Build the energy balloon.', preset: 'rebalGateway' },
        { at: 600, fade: 40, label: 'Open outwards: the endless horizon.', preset: 'horizon' },
        { at: 900, fade: 40, label: 'Open space: notes appear anywhere around you.', preset: 'edgeOfChaos', over: { chaos: { rate: 1.6 } } },
        { at: 1140, fade: 40, label: 'Void: let images come.', preset: 'ganzfeld' },
        { at: 1440, fade: 40, label: 'Return to the body.', preset: 'grounding', over: { pac: { theta: 9 } } },
        { at: 1680, end: true, label: 'End of session.' }
      ]
    }
  };

  global.AETHER_PRESETS = PRESETS;
  global.AETHER_JOURNEYS = JOURNEYS;
})(typeof window !== 'undefined' ? window : globalThis);
