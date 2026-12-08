/**
 * AETHER // UI controller: controls, presets, guided sessions (morphing), background playback, canvas.
 */
document.addEventListener('DOMContentLoaded', () => {
  const engine = new window.ConsciousnessAudioEngine();
  const PRESETS = window.AETHER_PRESETS;
  const JOURNEYS = window.AETHER_JOURNEYS;
  const MODULES = window.ConsciousnessAudioEngine.MODULES;
  const $ = (id) => document.getElementById(id);
  const DEFAULTS = JSON.parse(JSON.stringify(engine.params));
  const STORAGE_KEY = 'aether_custom_config_v6';

  // ------------------------------------------------------------------ control table
  const pct = (v) => `${Math.round(v * 100)}%`;
  const CONTROLS = [
    ['breathIn', 'breath', 'inhaleSec', (v) => `${v} s`],
    ['breathHoldIn', 'breath', 'holdIn', (v) => `${v} s`],
    ['breathOut', 'breath', 'exhaleSec', (v) => `${v} s`],
    ['breathHoldOut', 'breath', 'holdOut', (v) => `${v} s`],
    ['reverbMix', 'global', 'reverbMix', pct],
    ['spatialGain', 'spatial', 'gain', pct],
    ['spatialSpeed', 'spatial', 'speed', (v) => `${v.toFixed(2)} Hz`],
    ['chaosGain', 'chaos', 'gain', pct],
    ['chaosR', 'chaos', 'r', (v) => `${v.toFixed(2)} (${v < 3.45 ? 'periodic' : v < 3.83 ? 'edge' : 'chaotic'})`],
    ['chaosRate', 'chaos', 'rate', (v) => v.toFixed(1)],
    ['chaosRegister', 'chaos', 'register', pct],
    ['chaosMorph', 'chaos', 'morph', pct],
    ['pacGain', 'pac', 'gain', pct],
    ['pacBaseFreq', 'pac', 'baseFreq', (v) => `${Math.round(v)} Hz`],
    ['pacTheta', 'pac', 'theta', (v) => `${v.toFixed(1)} Hz ${v < 4 ? 'δ' : v < 8 ? 'θ' : v < 13 ? 'α' : 'β'}`],
    ['pacHarmonics', 'pac', 'harmonics', pct],
    ['pacBreath', 'pac', 'breath', pct],
    ['fractalGain', 'fractal', 'gain', pct],
    ['fractalSpeed', 'fractal', 'speed', (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} oct/s`],
    ['fractalDepth', 'fractal', 'depth', pct],
    ['fractalCenter', 'fractal', 'center', (v) => `${Math.round(v)} Hz`],
    ['subGain', 'sub', 'gain', pct],
    ['subFreq', 'sub', 'freq', (v) => `${v.toFixed(1)} Hz`],
    ['subPulse', 'sub', 'pulse', (v) => `${v.toFixed(2)} Hz`],
    ['ganzfeldGain', 'ganzfeld', 'gain', pct],
    ['ganzfeldColor', 'ganzfeld', 'color', pct],
    ['ganzfeldSweep', 'ganzfeld', 'sweep', pct],
    ['asmrGain', 'asmr', 'gain', pct],
    ['asmrProximity', 'asmr', 'proximity', (v) => `${(0.12 + 1.3 * v).toFixed(2)} m`],
    ['asmrRate', 'asmr', 'rate', (v) => v.toFixed(1)],
    ['asmrResonance', 'asmr', 'resonance', pct],
    ['tranceGain', 'trance', 'gain', pct],
    ['tranceTempo', 'trance', 'tempo', (v) => `${v.toFixed(1)} beats/s`],
    ['tranceVariation', 'trance', 'variation', pct],
    ['tranceJourney', 'trance', 'journeyMin', (v) => `${Math.round(v)} min`],
    ['hugginsGain', 'huggins', 'gain', pct],
    ['hugginsNotes', 'huggins', 'notes', (v) => `${Math.round(v)}`]
  ];
  const SELECTS = [
    ['spatialTrajectory', 'spatial', 'trajectory'], ['spatialRebalMode', 'spatial', 'rebalMode'], ['spatialFlow', 'spatial', 'flow'],
    ['spatialPalette', 'spatial', 'palette'], ['spatialRenderer', 'spatial', 'renderer'], ['pacSound', 'pac', 'sound'],
    ['chaosPalette', 'chaos', 'palette'], ['chaosRhythm', 'chaos', 'rhythm'], ['chaosScale', 'chaos', 'scale'],
    ['subPattern', 'sub', 'pattern'], ['ganzfeldTexture', 'ganzfeld', 'texture'], ['asmrPalette', 'asmr', 'palette'], ['tranceInstrument', 'trance', 'instrument'], ['tranceForm', 'trance', 'form'], ['hugginsBed', 'huggins', 'bed'], ['hugginsGuide', 'huggins', 'guide']
  ];

  function setParam(mod, key, v) {
    if (mod === 'breath') { engine.setBreath(key, v); buildBreathShape(); return; }
    if (mod === 'global') { if (key === 'reverbMix') engine.setReverbMix(v); return; }
    if (mod === 'spatial' && key === 'fountainBreaths') engine.updateModule('spatial', 'spiralBreaths', v);
    engine.updateModule(mod, key, v);
  }
  function getParam(mod, key) {
    if (mod === 'breath') return engine.params.breath[key];
    if (mod === 'global') return engine.params[key];
    return engine.params[mod][key];
  }

  CONTROLS.forEach(([id, mod, key, fmt]) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('input', () => {
      const v = parseFloat(el.value);
      const out = $(id + 'Val');
      if (out) out.textContent = fmt(v);
      if (MODULES.includes(mod) && !engine.params[mod].enabled && key !== 'gain') setEnabled(mod, true);
      setParam(mod, key, v);
      cancelJourneyOnManual();
    });
  });
  SELECTS.forEach(([id, mod, key]) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('change', () => {
      if (!engine.params[mod].enabled) setEnabled(mod, true);
      setParam(mod, key, el.value);
      if (mod === 'spatial') { updateSpatialVisibility(); updateRendererUI(); }
      if (mod === 'pac') updatePacVisibility();
      if (mod === 'trance') updateTranceVisibility();
      cancelJourneyOnManual();
    });
  });
  MODULES.forEach((mod) => {
    const el = $(mod + 'Enabled');
    if (el) el.addEventListener('change', () => { setEnabled(mod, el.checked); cancelJourneyOnManual(); });
  });
  $('chaosSpace3d').addEventListener('change', (e) => engine.updateModule('chaos', 'space3d', e.target.checked));
  $('rootSelect').addEventListener('change', (e) => {
    engine.setRoot(parseFloat(e.target.value));
    syncUI(); // carrier, body tone and Shepard centre moved with the tonal centre
  });
  $('masterGain').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    $('masterGainVal').textContent = pct(v);
    engine.setMasterGain(v);
  });

  function setEnabled(mod, on) {
    const el = $(mod + 'Enabled');
    if (el) el.checked = on;
    const card = document.querySelector(`.module-card[data-module="${mod}"]`);
    if (card) card.classList.toggle('active-module', on);
    engine.updateModule(mod, 'enabled', on);
  }

  // ------------------------------------------------------------------ breath pacer shape
  // circle (no holds), triangle (one hold), square (box breathing); a dot follows the breath around it
  const SVGNS = 'http://www.w3.org/2000/svg';
  const STAGE_COL = { inhale: '#fbbf24', holdIn: '#94a3b8', exhale: '#a78bfa', holdOut: '#94a3b8' };
  let breathShape = null;
  function breathDur() {
    const b = engine.params.breath;
    if (engine.breath) return engine.breath.durations();
    return { inhale: b.inhaleSec || 5, holdIn: b.holdIn || 0, exhale: b.exhaleSec || 5, holdOut: b.holdOut || 0 };
  }
  function fmtS(v) { return `${Math.round(v * 10) / 10} s`; }
  function buildBreathShape() {
    const svg = $('breathShape');
    if (!svg) return;
    const d = breathDur();
    const hi = d.holdIn > 0.05, ho = d.holdOut > 0.05;
    const segs = [];
    const line = (stage, a, b, label, dur) => segs.push({ stage, label, dur, at: (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] });
    let name;
    if (!hi && !ho) {
      name = 'Circle: no holds';
      const cx = 120, cy = 100, r = 72;
      const fin = d.inhale / (d.inhale + d.exhale);
      // from the bottom, clockwise: up the left side (in), down the right side (out)
      const pt = (th) => [cx - r * Math.sin(th), cy + r * Math.cos(th)];
      segs.push({ stage: 'inhale', label: 'in', dur: d.inhale, at: (u) => pt(u * fin * 2 * Math.PI), arc: [0, fin] });
      segs.push({ stage: 'exhale', label: 'out', dur: d.exhale, at: (u) => pt((fin + u * (1 - fin)) * 2 * Math.PI), arc: [fin, 1] });
    } else if (hi && !ho) {
      name = 'Triangle: hold after breathing in';
      const A = [120, 172], B = [36, 32], C = [204, 32];
      line('inhale', A, B, 'in', d.inhale); line('holdIn', B, C, 'hold', d.holdIn); line('exhale', C, A, 'out', d.exhale);
    } else if (!hi && ho) {
      name = 'Triangle: hold after breathing out';
      const A = [36, 168], B = [120, 28], C = [204, 168];
      line('inhale', A, B, 'in', d.inhale); line('exhale', B, C, 'out', d.exhale); line('holdOut', C, A, 'hold', d.holdOut);
    } else {
      name = 'Square: box breathing';
      const A = [52, 166], B = [52, 34], C = [188, 34], D = [188, 166];
      line('inhale', A, B, 'in', d.inhale); line('holdIn', B, C, 'hold', d.holdIn); line('exhale', C, D, 'out', d.exhale); line('holdOut', D, A, 'hold', d.holdOut);
    }
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const el = (tag, attrs, text) => {
      const e = document.createElementNS(SVGNS, tag);
      Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
      if (text !== undefined) e.textContent = text;
      svg.appendChild(e);
      return e;
    };
    // centroid for the label offsets and the centre text
    const pts = [];
    segs.forEach((sg) => { for (let i = 0; i <= 12; i++) pts.push(sg.at(i / 12)); });
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    segs.forEach((sg) => {
      const n = 40;
      let dd = '';
      for (let i = 0; i <= n; i++) { const p = sg.at(i / n); dd += `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`; }
      sg.path = el('path', { d: dd, fill: 'none', stroke: STAGE_COL[sg.stage], 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0.45 });
      const m = sg.at(0.5);
      const vx = m[0] - cx, vy = m[1] - cy, vl = Math.hypot(vx, vy) || 1;
      el('text', { x: (m[0] + (vx / vl) * 30).toFixed(1), y: (m[1] + (vy / vl) * 18 + 4).toFixed(1), 'text-anchor': 'middle', class: 'breath-label', fill: STAGE_COL[sg.stage] }, `${sg.label} ${fmtS(sg.dur)}`);
    });
    const word = el('text', { x: cx.toFixed(1), y: (cy - 2).toFixed(1), 'text-anchor': 'middle', class: 'breath-word' }, '');
    const count = el('text', { x: cx.toFixed(1), y: (cy + 22).toFixed(1), 'text-anchor': 'middle', class: 'breath-count' }, '');
    const dot = el('circle', { r: 8, fill: '#f8fafc', class: 'breath-dot' });
    breathShape = { segs, word, count, dot };
    $('breathShapeName').textContent = name;
    updateBreathShape();
  }
  function updateBreathShape() {
    if (!breathShape) return;
    const tel = engine.telemetry;
    const stage = engine.isRunning && tel.breathStage ? tel.breathStage : 'inhale';
    const p = engine.isRunning && tel.breathP !== undefined ? tel.breathP : 0;
    const sg = breathShape.segs.find((x) => x.stage === stage) || breathShape.segs[0];
    const pos = sg.at(Math.max(0, Math.min(1, p)));
    breathShape.dot.setAttribute('cx', pos[0].toFixed(1));
    breathShape.dot.setAttribute('cy', pos[1].toFixed(1));
    breathShape.dot.setAttribute('fill', STAGE_COL[stage]);
    breathShape.segs.forEach((x) => x.path.setAttribute('opacity', x === sg ? 1 : 0.4));
    const words = { inhale: 'in', holdIn: 'hold', exhale: 'out', holdOut: 'hold' };
    breathShape.word.textContent = engine.isRunning ? words[stage] : '';
    breathShape.word.setAttribute('fill', STAGE_COL[stage]);
    breathShape.count.textContent = engine.isRunning ? `${Math.max(1, Math.ceil((1 - p) * sg.dur - 0.05))}` : '';
  }
  document.querySelectorAll('.breath-chip[data-breath]').forEach((b) => b.addEventListener('click', () => {
    const [i, hi, o, ho] = b.dataset.breath.split(',').map(Number);
    engine.setBreath('inhaleSec', i); engine.setBreath('holdIn', hi); engine.setBreath('exhaleSec', o); engine.setBreath('holdOut', ho);
    syncUI();
    buildBreathShape();
    cancelJourneyOnManual();
  }));

  function syncUI() {
    CONTROLS.forEach(([id, mod, key, fmt]) => {
      const el = $(id);
      const v = getParam(mod, key);
      if (!el || v === undefined || document.activeElement === el) return;
      el.value = v;
      const out = $(id + 'Val');
      if (out) out.textContent = fmt(Number(v));
    });
    SELECTS.forEach(([id, mod, key]) => {
      const el = $(id);
      if (el && engine.params[mod][key] !== undefined) el.value = engine.params[mod][key];
    });
    const b = engine.params.breath;
    const sig = [b.inhaleSec, b.holdIn, b.exhaleSec, b.holdOut].map((v) => Math.round((v || 0) * 10)).join(',');
    if (sig !== syncUI.breathSig) { syncUI.breathSig = sig; if (typeof buildBreathShape === 'function') buildBreathShape(); }
    MODULES.forEach((mod) => {
      const el = $(mod + 'Enabled');
      if (el) el.checked = !!engine.params[mod].enabled;
      const card = document.querySelector(`.module-card[data-module="${mod}"]`);
      if (card) card.classList.toggle('active-module', !!engine.params[mod].enabled);
    });
    $('chaosSpace3d').checked = engine.params.chaos.space3d !== false;
    updateRendererUI();
    $('rootSelect').value = String(engine.params.root);
    $('masterGain').value = engine.params.masterGain;
    $('masterGainVal').textContent = pct(engine.params.masterGain);
    updateSpatialVisibility();
    updatePacVisibility();
    updateTranceVisibility();
  }

  function earModelName(id) {
    const m = (window.AETHER_HRTF_INDEX || []).find((x) => x.id === id);
    return m ? m.name : id;
  }

  function updateRendererUI() {
    const sel = $('spatialRenderer');
    const opt = sel.querySelector('option[value="measured"]');
    const id = engine.params.spatial.earModel;
    opt.disabled = !id;
    opt.textContent = id ? `Measured ear model: ${earModelName(id)}` : 'Measured ear model (calibrate first)';
    sel.value = engine.params.spatial.renderer;
    if (engine.renderer) {
      const m = engine.renderer.mode;
      $('telemetryRenderer').textContent = m === 'measured' ? `EAR: ${earModelName(engine.renderer.earModel).toUpperCase()}` : m === 'structural' ? 'STRUCTURAL' : 'BROWSER HRTF';
    }
  }

  function applyEarModel(id) {
    engine.params.spatial.earModel = id || engine.params.spatial.earModel;
    if (id) {
      engine.renderer.earModel = id;
      engine.updateModule('spatial', 'earModel', id);
      engine.updateModule('spatial', 'renderer', 'measured');
    } else {
      engine.updateModule('spatial', 'renderer', 'structural');
    }
    syncUI();
  }

  function restoreRenderer(mode) {
    engine.updateModule('spatial', 'renderer', mode === 'measured' && engine.renderer.earModel ? 'measured' : mode);
    if (mode !== 'hrtf') engine.renderer.setMode(engine.params.spatial.renderer);
    syncUI();
  }

  function updateSpatialVisibility() {
    const traj = engine.params.spatial.trajectory;
    const hud = $('hudLeft');
    if (traj === 'manual' && !hud.textContent) hud.textContent = 'Drag on either view to move the source';
    if (traj !== 'manual') hud.textContent = '';
    document.querySelectorAll('.rebal-only').forEach((el) => { el.style.display = traj === 'rebal' ? '' : 'none'; });
    document.querySelectorAll('.free-only').forEach((el) => { el.style.display = ['orbit', 'vertical', 'sphere'].includes(traj) ? '' : 'none'; });
  }

  /** module 03: the carrier sets the tones and the humming pitch; chord richness only matters for the tones */
  function updatePacVisibility() {
    const s = engine.params.pac.sound || 'monroe';
    document.querySelectorAll('.pac-carrier').forEach((el) => { el.style.visibility = ['tones', 'monroe', 'hum'].includes(s) ? '' : 'hidden'; });
    document.querySelectorAll('.pac-tones').forEach((el) => { el.style.visibility = ['tones', 'monroe'].includes(s) ? '' : 'hidden'; });
  }

  function updateTranceVisibility() {
    const f = engine.params.trance.form || 'steady';
    document.querySelectorAll('.trance-journey').forEach((el) => { el.style.visibility = f === 'journey' ? '' : 'hidden'; });
    if (f === 'steady') $('tranceStatus').textContent = '';
  }

  // ------------------------------------------------------------------ presets & morphing
  function resolveConfig(presetKey, over) {
    const p = PRESETS[presetKey] || {};
    const cfg = { reverbMix: p.reverbMix !== undefined ? p.reverbMix : DEFAULTS.reverbMix, breath: Object.assign({}, DEFAULTS.breath, p.breath || {}) };
    MODULES.forEach((m) => {
      const listed = p[m];
      cfg[m] = Object.assign({}, DEFAULTS[m], listed || {}, { enabled: !!(listed && listed.enabled !== false) });
    });
    if (over) {
      Object.keys(over).forEach((k) => {
        if (typeof over[k] === 'object') cfg[k] = Object.assign({}, cfg[k], over[k]);
        else cfg[k] = over[k];
      });
    }
    cfg.spatial.spiralBreaths = cfg.spatial.fountainBreaths;
    // preset pitches are written for the 108 Hz tonal centre: keep their ratio to the chosen one
    const r = (engine.params.root || 108) / 108;
    const scale = (mod, key, lo, hi) => { if (cfg[mod] && cfg[mod][key]) cfg[mod][key] = Math.max(lo, Math.min(hi, +(cfg[mod][key] * r).toFixed(2))); };
    if (Math.abs(r - 1) > 1e-6) {
      scale('pac', 'baseFreq', 100, 500);
      scale('sub', 'freq', 24, 60);
      scale('fractal', 'center', 65, 528);
    }
    // listening setup chosen by the listener (renderer, ear model, cue strength) is not part of a preset
    ['renderer', 'earModel', 'cue', 'intensity', 'flow'].forEach((k) => { cfg.spatial[k] = engine.params.spatial[k]; });
    return cfg;
  }

  let morph = null;
  function morphTo(cfg, seconds) {
    if (!engine.ctx) {
      // engine not started yet: just set the parameters
      engine.params.reverbMix = cfg.reverbMix;
      Object.assign(engine.params.breath, cfg.breath);
      MODULES.forEach((m) => Object.assign(engine.params[m], cfg[m]));
      morph = null;
      return;
    }
    const start = JSON.parse(JSON.stringify(engine.params));
    // switch discrete parameters now; enable modules that fade in, at zero gain
    MODULES.forEach((m) => {
      const tgt = cfg[m];
      Object.keys(tgt).forEach((k) => {
        if (k === 'enabled' || k === 'manualPos') return;
        if (typeof tgt[k] !== 'number' && tgt[k] !== engine.params[m][k]) engine.updateModule(m, k, tgt[k]);
      });
      if (tgt.enabled && !engine.params[m].enabled) {
        start[m].gain = 0;
        engine.updateModule(m, 'gain', 0);
        setEnabled(m, true);
      }
    });
    morph = { t0: engine.ctx ? engine.ctx.currentTime : 0, T: Math.max(0.05, seconds), start, cfg, last: -1 };
    if (seconds <= 0.05) stepMorph(true);
  }

  function stepMorph(force) {
    if (!morph || !engine.ctx) return;
    const now = engine.ctx.currentTime;
    if (!force && now - morph.last < 0.1) return;
    morph.last = now;
    const u = Math.min(1, (now - morph.t0) / morph.T);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * u);
    const L = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a + (b - a) * e : b);
    const { start, cfg } = morph;
    engine.setReverbMix(L(start.reverbMix, cfg.reverbMix));
    Object.keys(cfg.breath).forEach((k) => engine.setBreath(k, L(start.breath[k], cfg.breath[k])));
    MODULES.forEach((m) => {
      const tgt = cfg[m];
      Object.keys(tgt).forEach((k) => {
        if (k === 'enabled' || k === 'manualPos' || typeof tgt[k] !== 'number') return;
        let v;
        if (k === 'gain' && !tgt.enabled) v = start[m].enabled ? L(start[m].gain, 0) : tgt.gain; // fade out only what is playing
        else v = L(start[m][k], tgt[k]);
        if (k === 'count' || k === 'fountainBreaths' || k === 'spiralBreaths') v = Math.round(v);
        if (engine.params[m][k] !== v) engine.updateModule(m, k, v);
      });
    });
    if (u >= 1) {
      MODULES.forEach((m) => {
        if (!cfg[m].enabled) {
          if (engine.params[m].enabled) setEnabled(m, false);
          engine.updateModule(m, 'gain', cfg[m].gain); // keep the preset level for when the module is switched on
        }
      });
      morph = null;
    }
    uiDirty = true;
  }

  function applyPreset(key, fade = 2.5) {
    const p = PRESETS[key];
    if (!p) return;
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.toggle('active', b.dataset.preset === key));
    $('mechTitle').textContent = p.mechTitle || '';
    $('mechText').textContent = p.mechText || '';
    $('telemetryState').textContent = p.title.replace(/^\d+\.\s*/, '').toUpperCase();
    morphTo(resolveConfig(key), engine.isRunning ? fade : 0);
    if (!engine.isRunning) { stepMorph(true); syncUI(); }
  }

  const grid = $('presetGrid');
  Object.entries(PRESETS).forEach(([key, p]) => {
    const b = document.createElement('button');
    b.className = 'preset-btn';
    b.dataset.preset = key;
    b.innerHTML = `<span class="preset-title"></span><span class="preset-desc"></span>`;
    b.querySelector('.preset-title').textContent = p.title;
    b.querySelector('.preset-desc').textContent = p.desc;
    b.addEventListener('click', async () => {
      unlockBackgroundAudio();
      cancelJourneyOnManual();
      if (!engine.isRunning) await toggleAudio();
      applyPreset(key);
    });
    grid.appendChild(b);
  });

  // save / restore
  try { if (localStorage.getItem(STORAGE_KEY)) $('restoreConfigBtn').disabled = false; } catch (_) { /* storage blocked */ }
  $('saveConfigBtn').addEventListener('click', () => {
    const snap = JSON.parse(JSON.stringify(engine.params));
    snap.spatial.manualPos = null;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snap)); } catch (_) { window.__aetherSaved = snap; }
    $('restoreConfigBtn').disabled = false;
    $('saveConfigBtn').textContent = '✓ Saved';
    setTimeout(() => { $('saveConfigBtn').textContent = '💾 Save'; }, 1500);
  });
  $('restoreConfigBtn').addEventListener('click', async () => {
    let snap = window.__aetherSaved || null;
    try { snap = JSON.parse(localStorage.getItem(STORAGE_KEY)) || snap; } catch (_) { /* ignore */ }
    if (!snap) return;
    if (!engine.isRunning) await toggleAudio();
    document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
    if (snap.root) engine.setRoot(snap.root);
    morphTo({ reverbMix: snap.reverbMix, breath: snap.breath, ...Object.fromEntries(MODULES.map((m) => [m, Object.assign({}, DEFAULTS[m], snap[m])])) }, 1.5);
    $('telemetryState').textContent = 'MY SETTINGS';
  });

  // solo
  let soloState = null;
  let soloMod = null;
  document.querySelectorAll('.btn-solo').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const mod = btn.dataset.solo;
      if (soloMod === mod) {
        MODULES.forEach((m) => setEnabled(m, soloState[m]));
        soloMod = null;
        soloState = null;
      } else {
        if (!soloState) soloState = Object.fromEntries(MODULES.map((m) => [m, !!engine.params[m].enabled]));
        MODULES.forEach((m) => setEnabled(m, m === mod));
        soloMod = mod;
      }
      document.querySelectorAll('.btn-solo').forEach((b) => {
        b.classList.toggle('active', b.dataset.solo === soloMod);
        b.textContent = b.dataset.solo === soloMod ? 'UNSOLO' : 'SOLO';
      });
    });
  });

  // ------------------------------------------------------------------ guided sessions
  let journey = null;
  function startJourney(id) {
    const j = JOURNEYS[id];
    if (!j) return;
    journey = { id, j, t0: engine.ctx.currentTime, idx: -1 };
    $('journeyBtn').textContent = '■ Stop session';
    journeyTick();
  }
  function stopJourney(msg) {
    journey = null;
    $('journeyBtn').textContent = '▶ Start session';
    $('journeyFill').style.width = '0%';
    $('journeyClock').textContent = '';
    if (msg) $('journeyStep').textContent = msg;
  }
  function cancelJourneyOnManual() {
    if (journey) stopJourney('Session stopped: you took over the controls.');
  }
  function journeyTick() {
    if (!journey || !engine.ctx) return;
    const t = engine.ctx.currentTime - journey.t0;
    const steps = journey.j.steps;
    const total = steps[steps.length - 1].at;
    let idx = 0;
    while (idx + 1 < steps.length && steps[idx + 1].at <= t) idx++;
    if (idx !== journey.idx) {
      journey.idx = idx;
      const s = steps[idx];
      $('journeyStep').textContent = s.label;
      if (s.end) {
        engine.setMasterGain(engine.params.masterGain); // keep slider value
        engine.masterGain.gain.setTargetAtTime(0.0001, engine.ctx.currentTime, 6);
        setTimeout(() => { if (engine.isRunning) toggleAudio(); }, 20000);
        stopJourney('Session complete. Take a moment before you get up.');
        return;
      }
      const cfg = resolveConfig(s.preset, s.over);
      $('telemetryState').textContent = journey.j.title.toUpperCase();
      morphTo(cfg, s.fade || 10);
    }
    $('journeyFill').style.width = `${Math.min(100, (t / total) * 100).toFixed(1)}%`;
    const m = Math.floor(t / 60), sec = Math.floor(t % 60);
    $('journeyClock').textContent = `${m}:${String(sec).padStart(2, '0')} / ${Math.round(total / 60)} min`;
  }
  $('journeyBtn').addEventListener('click', async () => {
    unlockBackgroundAudio();
    if (journey) { stopJourney('Session stopped.'); return; }
    if (!engine.isRunning) await toggleAudio();
    startJourney($('journeySelect').value);
  });

  // ------------------------------------------------------------------ audio power, background playback
  let wakeLock = null;
  async function acquireWakeLock() {
    if ('wakeLock' in navigator) {
      try { wakeLock = await navigator.wakeLock.request('screen'); } catch (_) { wakeLock = null; }
    }
  }
  function releaseWakeLock() {
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }
  let silentUrl = null;
  function silentWav() {
    if (silentUrl) return silentUrl;
    const sr = 8000, n = sr * 10, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    return silentUrl;
  }
  const bgAudio = $('bgAudioKeepAlive');
  function unlockBackgroundAudio() {
    if (!bgAudio) return;
    if (!bgAudio.src || bgAudio.src.indexOf('blob:') === -1) bgAudio.src = silentWav();
    if (bgAudio.paused) bgAudio.play().then(() => setBg('ACTIVE')).catch(() => setBg('TAP TO ENABLE'));
  }
  function setBg(t) { $('telemetryBgAudio').textContent = t; }
  let worker = null;
  try {
    const src = 'let t=null;onmessage=(e)=>{if(e.data==="start"&&!t)t=setInterval(()=>postMessage(0),50);else if(e.data==="stop"&&t){clearInterval(t);t=null;}};';
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'application/javascript' })));
    worker.onmessage = () => { if (document.hidden && engine.isRunning) { engine.tick(); appTick(); } };
  } catch (_) { worker = null; }
  function mediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      const art = new URL('icon-512.png', window.location.href).href;
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'AETHER', artist: 'Breath-paced 3D sound', album: 'Meditation', artwork: [{ src: art, sizes: '512x512', type: 'image/png' }] });
      navigator.mediaSession.setActionHandler('play', () => { if (!engine.isRunning) toggleAudio(); });
      navigator.mediaSession.setActionHandler('pause', () => { if (engine.isRunning) toggleAudio(); });
    } catch (_) { /* unsupported */ }
  }

  let earApplied = false;
  async function toggleAudio() {
    if (!engine.isRunning) {
      unlockBackgroundAudio();
      $('powerBtnText').textContent = 'STARTING…';
      await engine.start();
      if (worker) worker.postMessage('start');
      mediaSession();
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
      await acquireWakeLock();
      $('powerBtn').classList.add('active');
      $('powerBtn').setAttribute('aria-pressed', 'true');
      $('powerBtnText').textContent = 'PLAYING (PAUSE)';
      $('statusOrb').classList.add('live');
      if (!engine.renderer.workletAvailable) {
        $('spatialRenderer').querySelector('option[value="structural"]').disabled = true;
        $('calOpen').disabled = true;
      } else if (!earApplied) {
        earApplied = true;
        // the listener's calibrated choice, otherwise a measured ear model (the HUTUBS listener that represents
        // the largest group of the 93 measured people): measured ears externalise better than the modelled head
        // default ear model for everyone; a saved calibration is used only on index.html#calibrate
        const saved = location.hash === '#calibrate' ? window.AetherCalibration.loadSaved() : null;
        const fallback = (window.AETHER_HRTF_INDEX || []).find((m) => /^hutubs-/.test(m.id));
        const id = saved ? saved.id : fallback ? fallback.id : null;
        if (id) applyEarModel(id);
      }
      updateRendererUI();
    } else {
      engine.stop();
      releaseWakeLock();
      if (worker) worker.postMessage('stop');
      if (bgAudio) bgAudio.pause();
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
      setBg('STANDBY');
      $('powerBtn').classList.remove('active');
      $('powerBtn').setAttribute('aria-pressed', 'false');
      $('powerBtnText').textContent = 'RESUME AUDIO';
      $('statusOrb').classList.remove('live');
    }
  }
  $('powerBtn').addEventListener('click', () => { unlockBackgroundAudio(); toggleAudio(); });
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden && engine.isRunning) {
      if (engine.ctx.state === 'suspended') await engine.ctx.resume().catch(() => {});
      acquireWakeLock();
    }
  });
  document.addEventListener('touchstart', () => {
    if (engine.isRunning && engine.ctx && engine.ctx.state === 'suspended') engine.ctx.resume().catch(() => {});
  }, { passive: true });

  // ------------------------------------------------------------------ ear-model calibration
  const calibration = window.AetherCalibration.create(engine, {
    setEnabled,
    start: async () => { unlockBackgroundAudio(); if (!engine.isRunning) await toggleAudio(); },
    applyEarModel,
    restoreRenderer
  });
  $('calOpen').addEventListener('click', () => { cancelJourneyOnManual(); calibration.open(); });
  // ear-model choice and calibration are not needed for the REBAL effect: shown only with index.html#calibrate
  if (location.hash === '#calibrate') $('advanced3d').style.display = '';

  // ------------------------------------------------------------------ canvas
  const canvas = $('neuroCanvas');
  const viz = window.AetherVisualizer.create(canvas, engine);
  function resize() {
    const r = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = r.width * dpr;
    canvas.height = r.height * dpr;
    canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();
  document.querySelectorAll('.viz-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.viz-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      viz.setMode(tab.dataset.viz);
      $('hudLeft').style.display = tab.dataset.viz === 'spatial' ? '' : 'none';
    });
  });
  $('fullscreenBtn').addEventListener('click', () => {
    const el = $('canvasContainer');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().then(() => setTimeout(resize, 100)).catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => setTimeout(resize, 100));

  let dragging = false;
  function dragTo(e) {
    const r = canvas.getBoundingClientRect();
    const pk = viz.pick(e.clientX - r.left, e.clientY - r.top);
    const cur = engine.params.spatial.manualPos || engine.nodes.spatial.lastManual || { x: 0, y: 0, z: -1.6 };
    const pos = pk.view === 'back' ? { x: pk.a, y: pk.b, z: cur.z } : { x: cur.x, y: pk.b, z: -pk.a };
    pos.x = Math.max(-2.5, Math.min(2.5, pos.x));
    pos.y = Math.max(-2.2, Math.min(1.7, pos.y));
    pos.z = Math.max(-2.5, Math.min(2.5, pos.z));
    engine.params.spatial.manualPos = pos;
    const d = Math.hypot(pos.x, pos.y, pos.z);
    const az = Math.round((Math.atan2(pos.x, -pos.z) * 180) / Math.PI);
    const el = Math.round((Math.atan2(pos.y, Math.hypot(pos.x, pos.z)) * 180) / Math.PI);
    $('hudLeft').textContent = `azimuth ${az}° · elevation ${el}° · ${d.toFixed(2)} m`;
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (viz.mode !== 'spatial') return;
    if (engine.params.spatial.trajectory !== 'manual') {
      $('spatialTrajectory').value = 'manual';
      engine.updateModule('spatial', 'trajectory', 'manual');
      updateSpatialVisibility();
    }
    if (!engine.params.spatial.enabled) setEnabled('spatial', true);
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    dragTo(e);
  });
  canvas.addEventListener('pointermove', (e) => { if (dragging) dragTo(e); });
  const endDrag = () => { dragging = false; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // ------------------------------------------------------------------ main loop
  let uiDirty = false;
  let lastUi = 0;
  function appTick() {
    followPoll();
    journeyTick();
    stepMorph(false);
  }

  // ------------------------------------------------------------------ breath following (microphone)
  const follow = { on: false, stream: null, src: null, an: null, buf: null, sync: null, deviceId: null, sig: '' };
  const HEADSET = /bose|airpods|headset|hands-free|bluetooth|buds|beats|sony wh|jabra/i;
  async function followDevices() {
    const sel = $('followMic');
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    const cur = follow.stream && follow.stream.getAudioTracks()[0];
    const curId = cur && cur.getSettings ? cur.getSettings().deviceId : null;
    sel.innerHTML = '';
    devs.forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || `Microphone ${i + 1}`;
      if (d.deviceId === curId) o.selected = true;
      sel.appendChild(o);
    });
    sel.hidden = devs.length < 2;
    return { devs, label: cur ? cur.label : '' };
  }
  function followMsg(text, warn) {
    const st = $('followStatus');
    st.textContent = text;
    st.classList.toggle('warn', !!warn);
  }
  async function followStart() {
    const btn = $('followBtn');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      followMsg('This browser cannot use the microphone on this page.', true);
      return false;
    }
    btn.textContent = '🎙 Starting…';
    followMsg('Allow the microphone when your browser asks.');
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    if (follow.deviceId) audio.deviceId = { exact: follow.deviceId };
    // ask for the microphone at once (within the click) and start the sound if it is not playing
    let micP = navigator.mediaDevices.getUserMedia({ audio });
    micP.catch(() => {});
    if (!engine.isRunning) {
      try { await toggleAudio(); } catch (e) { console.warn('[AETHER] start', e); }
    }
    try {
      try {
        follow.stream = await micP;
      } catch (e) {
        if (e && e.name === 'OverconstrainedError' && follow.deviceId) { // the chosen microphone is gone
          follow.deviceId = null;
          delete audio.deviceId;
          micP = navigator.mediaDevices.getUserMedia({ audio });
          follow.stream = await micP;
        } else throw e;
      }
    } catch (e) {
      btn.textContent = '🎙 Follow my breath';
      const name = (e && e.name) || String(e);
      if (name === 'NotAllowedError' || name === 'SecurityError') followMsg('The microphone is blocked. Allow it for this site (the icon left of the address) and, on a Mac, in System Settings → Privacy & Security → Microphone, then click again.', true);
      else if (name === 'NotFoundError') followMsg('No microphone found.', true);
      else if (name === 'NotReadableError') followMsg('The microphone is busy or unavailable (another app may be using it).', true);
      else followMsg(`Microphone not available (${name}).`, true);
      return false;
    }
    const ctx = engine.ctx;
    follow.src = ctx.createMediaStreamSource(follow.stream);
    follow.an = ctx.createAnalyser();
    follow.an.fftSize = 2048;
    follow.an.smoothingTimeConstant = 0;
    follow.src.connect(follow.an); // analysis only: the microphone is never played back
    follow.buf = new Float32Array(follow.an.frequencyBinCount);
    follow.sync = new window.AetherBreath.BreathSync(engine.breath, engine.params.breath, { mode: $('followMode').value });
    follow.on = true;
    $('followBtn').classList.add('on');
    $('followBtn').textContent = '🎙 Following your breath (stop)';
    const { devs, label } = await followDevices();
    if (HEADSET.test(label)) {
      const alt = devs.find((d) => !HEADSET.test(d.label));
      $('followStatus').textContent = `Using "${label}": a headset microphone can switch Bluetooth headphones to mono.${alt ? ' Choose the computer microphone in the list.' : ''}`;
    }
    return true;
  }
  function followStop() {
    if (follow.stream) follow.stream.getTracks().forEach((t) => t.stop());
    if (follow.src) follow.src.disconnect();
    if (follow.sync) follow.sync.stop();
    follow.on = false;
    follow.stream = follow.src = follow.an = follow.sync = null;
    $('followBtn').classList.remove('on');
    $('followBtn').textContent = '🎙 Follow my breath';
    $('followLevel').style.width = '0%';
    $('followStatus').textContent = 'Breath following off: the pattern below sets the pace.';
    buildBreathShape();
  }
  function followPoll() {
    if (!follow.on || !follow.an) return;
    follow.an.getFloatFrequencyData(follow.buf);
    const binHz = engine.ctx.sampleRate / (2 * follow.buf.length);
    let e = 0;
    for (let k = Math.floor(300 / binHz); k <= Math.ceil(4000 / binHz) && k < follow.buf.length; k++) e += Math.pow(10, follow.buf[k] / 10);
    follow.sync.push(engine.ctx.currentTime, 10 * Math.log10(e + 1e-20));
  }
  function followUi() {
    if (!follow.on || !follow.sync) return;
    const st = follow.sync.status();
    $('followStatus').textContent = st.text;
    const fl = follow.sync.follower;
    $('followLevel').style.width = `${Math.round(Math.max(0, Math.min(1, fl.activity / 24)) * 100)}%`;
    $('followLevel').style.background = fl.active ? '#a78bfa' : '#fbbf24';
    $('followThresh').style.left = `${Math.round(Math.min(1, fl.on / 24) * 100)}%`;
    const d = engine.breath.durations();
    const sig = `${d.inhale.toFixed(1)},${d.exhale.toFixed(1)}`;
    if (sig !== follow.sig) { follow.sig = sig; buildBreathShape(); }
  }
  $('followBtn').addEventListener('click', () => { if (follow.on) followStop(); else followStart(); });
  $('followMode').addEventListener('change', (e) => { if (follow.sync) follow.sync.mode = e.target.value; });
  $('followMic').addEventListener('change', async (e) => {
    follow.deviceId = e.target.value;
    if (follow.on) { followStop(); await followStart(); }
  });
  function animate(nowMs) {
    requestAnimationFrame(animate);
    if (!document.hidden) {
      engine.tick();
      appTick();
    }
    const tel = engine.telemetry;
    if (engine.isRunning && engine.breath) {
      const d = engine.breath.durations();
      const names = { inhale: 'INHALE ▲', holdIn: 'HOLD', exhale: 'EXHALE ▼', holdOut: 'HOLD' };
      $('telemetryBreath').textContent = names[tel.breathStage] || '—';
      $('telemetryBreath').style.color = tel.breathStage === 'inhale' ? '#fbbf24' : tel.breathStage === 'exhale' ? '#a78bfa' : '#94a3b8';
      $('breathFill').style.width = `${Math.round(tel.breathLung * 100)}%`;
      const hold = (v) => (v > 0.05 ? ` · ${fmtS(v)} hold` : '');
      $('telemetryBreathTimes').textContent = `${fmtS(d.inhale)} in${hold(d.holdIn)} · ${fmtS(d.exhale)} out${hold(d.holdOut)}`;
    }
    updateBreathShape();
    followUi();
    if (engine.isRunning) {
      const hn = engine.telemetry.hiddenNote;
      $('hugginsNow').textContent = engine.params.huggins.enabled && hn ? `${hn.name} · ${Math.round(hn.f)} Hz${hn.guide > 0.01 ? ` · guide ${Math.round(20 * Math.log10(hn.guide))} dB` : ''}` : '—';
      if (engine.params.trance.enabled && engine.params.trance.form !== 'steady') $('tranceStatus').textContent = engine.telemetry.tranceStatus || '';
    }
    if (uiDirty && nowMs - lastUi > 250) { syncUI(); uiDirty = false; lastUi = nowMs; }
    viz.draw(nowMs);
  }

  applyPreset('rebalGateway', 0);
  syncUI();
  buildBreathShape();
  requestAnimationFrame(animate);
  window.__aether = { engine, applyPreset, resolveConfig, morphTo, startJourney, calibration, applyEarModel, follow, followStart, followStop };
});
