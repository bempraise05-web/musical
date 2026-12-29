// Bem's Studio, Create mode: a multi-track studio in the browser.
// Tracks (any of 128 instruments, a drum kit, or recorded sounds from the library), a timeline, a piano roll with solfa,
// a drum step grid, live playing and recording (screen keys, computer keys, USB MIDI),
// loop, metronome with count-in, undo/redo, and projects saved on the device and to the account.
const DAW = (() => {
  const PPQ = 192;
  const LOW = 24;   // C1
  const HIGH = 96;  // C7
  const DRUMS = [
    { id: 'kick', name: 'Kick' },
    { id: 'snare', name: 'Snare' },
    { id: 'hihat', name: 'Hi-hat' },
    { id: 'openhat', name: 'Open hat' },
    { id: 'clap', name: 'Clap' },
    { id: 'tom1', name: 'Tom high' },
    { id: 'tom2', name: 'Tom mid' },
    { id: 'tom3', name: 'Tom low' },
    { id: 'crash', name: 'Crash' }
  ];
  const GM_DRUM = { 35: 0, 36: 0, 37: 4, 38: 1, 39: 4, 40: 1, 42: 2, 44: 2, 46: 3, 41: 7, 43: 7, 45: 6, 47: 6, 48: 5, 50: 5, 49: 8, 57: 8 };
  // Drum kits. The synth kits are made in the browser; the percussion kit uses library recordings (CC BY 3.0).
  const KITS = [['808', 'Synth 808'], ['punch', 'Synth punchy'], ['lofi', 'Synth soft'], ['hand', 'Hand percussion']];
  const SYNTH_KITS = {
    '808': { kick: ['C1', 0.08, 8, 0.9], snare: [2600, 0.2, 'G2'], hat: [0.06, 0.4], tom: ['G2', 'D2', 'A1'], tone: 1 },
    punch: { kick: ['E1', 0.03, 6, 0.4], snare: [1800, 0.14, 'D3'], hat: [0.035, 0.28], tom: ['A2', 'E2', 'B1'], tone: 1.4 },
    lofi: { kick: ['A0', 0.06, 5, 0.55], snare: [1200, 0.18, 'C3'], hat: [0.05, 0.3], tom: ['F2', 'C2', 'G1'], tone: 0.7 }
  };
  const HAND_KIT = { kick: 'drum_low_1', snare: 'snare_brush_1', hihat: 'shaker1', openhat: 'tambourine1', clap: 'Clap1',
    tom1: 'conga_1', tom2: 'conga_2', tom3: 'hand_drum_1', crash: 'crash_cymbal1' };
  const COLORS = ['#2bb5a0', '#9a88ee', '#ffb547', '#ef6f87', '#57a2ff', '#5ccf8f', '#d27be0', '#f2d15e'];
  const GRIDS = [[1, '1/4'], [0.5, '1/8'], [0.25, '1/16'], [1 / 3, '1/8 triplet'], [0.125, '1/32']];
  const LENGTHS = [[0, 'Same as grid'], [0.25, '1/16'], [0.5, '1/8'], [1, '1/4'], [2, '1/2'], [4, 'Whole']];
  const NAMES = { d: 'd', r: 'r', m: 'm', f: 'f', s: 's', l: 'l', t: 't' };
  const KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb'];
  const STORE = 'bemstudio.current';

  let P = null;                          // the project
  const ui = { track: null, note: null, view: 'notes', grid: 0.25, len: 0, pxBeat: 64, arrPx: 18, cursor: 0, oct: 0 };
  const st = { playing: false, recording: false, raf: 0 };
  const eng = { tracks: new Map(), master: null, metro: null, metroId: null, endId: null };
  const held = new Map();
  let undoStack = [];
  let redoStack = [];
  let root = null;
  const $ = sel => root.querySelector(sel);
  const uid = () => Math.random().toString(36).slice(2, 10);
  const barQ = () => (P.time.num * 4) / P.time.den;
  const total = () => P.bars * barQ();
  const selTrack = () => P.tracks.find(t => t.id === ui.track) || null;
  const noteName = m => ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

  // ---------- Project ----------
  function makeTrack(type, name, inst) {
    const i = P ? P.tracks.length : 0;
    return {
      id: uid(), type, name, inst: inst || 'salamander', kit: '808',
      color: COLORS[i % COLORS.length], vol: -6, pan: 0, mute: false, solo: false, notes: [], clips: []
    };
  }
  function newProject() {
    P = { name: 'Untitled song', bpm: 100, time: { num: 4, den: 4 }, key: 'C', bars: 16, loop: { on: false, start: 1, end: 4 }, metro: true, quantize: true, cloudId: null, tracks: [] };
    P.tracks.push(makeTrack('inst', 'Piano', 'salamander'));
    P.tracks.push(makeTrack('drums', 'Drums'));
    ui.track = P.tracks[0].id;
    ui.note = null;
    ui.clip = null;
    ui.cursor = 0;
    undoStack = [];
    redoStack = [];
  }
  // Older projects: give every track a clips list and move retired drum kits to a current one
  function tidy(p) {
    (p.tracks || []).forEach(t => {
      if (!Array.isArray(t.clips)) t.clips = [];
      if (!Array.isArray(t.notes)) t.notes = [];
      if (t.type === 'drums' && !KITS.some(([v]) => v === t.kit)) t.kit = '808';
    });
    return p;
  }
  const clipLen = c => (c.sec * P.bpm) / 60;
  const snapshot = () => JSON.stringify(P);
  function pushUndo() {
    undoStack.push(snapshot());
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
    refreshButtons();
  }
  function restore(json) {
    const keepTrack = ui.track;
    P = tidy(JSON.parse(json));
    if (!P.tracks.some(t => t.id === keepTrack)) ui.track = P.tracks[0] ? P.tracks[0].id : null;
    ui.note = null;
    changed(true);
  }
  function undo() { if (!undoStack.length) return; redoStack.push(snapshot()); restore(undoStack.pop()); }
  function redo() { if (!redoStack.length) return; undoStack.push(snapshot()); restore(redoStack.pop()); }

  let saveTimer = 0;
  let syncTimer = 0;
  // Something in the project changed: redraw, keep the sound in step, autosave on this device
  function changed(full) {
    if (full) renderAll(); else { drawArranger(); drawEditor(); }
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { if (eng.master) syncParts(); }, 60);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(STORE, snapshot()); } catch (e) { /* storage full or off */ } }, 800);
    refreshButtons();
  }

  // ---------- Sound engine ----------
  function ensureAudio() {
    if (eng.master) return;
    Tone.Transport.PPQ = PPQ;
    eng.master = new Tone.Channel(0).toDestination();
    eng.metro = new Tone.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.01 } }).toDestination();
    eng.metro.volume.value = -12;
  }

  function makeInst(name, e) {
    const cfg = Player.sampleConfig(name);
    let settled = false;
    const fallback = () => {
      if (settled) return;
      settled = true;
      try { e.inst && e.inst.dispose(); } catch (err) { /* already gone */ }
      e.inst = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'triangle' } }).connect(e.channel);
      e.ready = true;
      e.fallback = true;
      status(`${Player.labelOf(name)} couldn't download, so a basic synth is standing in.`);
    };
    const s = new Tone.Sampler({
      urls: cfg.urls, baseUrl: cfg.baseUrl, release: 1,
      onload: () => { if (settled) return; settled = true; e.ready = true; status(''); },
      onerror: fallback
    }).connect(e.channel);
    setTimeout(fallback, 15000);
    return s;
  }

  function makeKit(kit, e) {
    const parts = [];
    const add = x => { parts.push(x); return x; };
    const k = { dispose() { parts.forEach(x => { try { x.dispose(); } catch (err) { /* gone */ } }); } };
    const metal = (decay, vol) => {
      const m = add(new Tone.MetalSynth({ envelope: { attack: 0.001, decay, release: 0.05 }, harmonicity: 5.1, modulationIndex: 32, resonance: 4000, octaves: 1.5 }).connect(e.channel));
      m.volume.value = vol;
      return m;
    };
    const clapFilter = add(new Tone.Filter(1400, 'bandpass').connect(e.channel));
    k.clap = add(new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.16, sustain: 0 } }).connect(clapFilter));
    k.openhat = metal(0.35, -18);
    k.crash = metal(1.4, -18);
    k.hihat = metal(0.05, -16);
    if (kit === 'hand') {
      // Recorded hand percussion from the sound library
      k.samples = {};
      Object.entries(HAND_KIT).forEach(([id, f]) => {
        Sounds.get(f).then(b => { if (!k.gone) k.samples[id] = b; }).catch(() => { /* the synth voice stands in */ });
      });
    }
    const v = SYNTH_KITS[kit] || SYNTH_KITS['808'];
    const [kn, pd, oct, dec] = v.kick;
    k.kickNote = kn;
    k.kick = add(new Tone.MembraneSynth({ pitchDecay: pd, octaves: oct, envelope: { attack: 0.001, decay: dec, sustain: 0, release: 0.1 } }).connect(e.channel));
    const [hp, sd, body] = v.snare;
    const snHp = add(new Tone.Filter(hp, 'highpass').connect(e.channel));
    k.snareNoise = add(new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: sd, sustain: 0 } }).connect(snHp));
    k.snareBody = add(new Tone.MembraneSynth({ pitchDecay: 0.02, octaves: 2, envelope: { attack: 0.001, decay: 0.1, sustain: 0 } }).connect(e.channel));
    k.snareBody.volume.value = -8;
    k.snareNote = body;
    k.tom = add(new Tone.MembraneSynth({ pitchDecay: 0.05, octaves: 3, envelope: { attack: 0.001, decay: 0.4, sustain: 0 } }).connect(e.channel));
    k.tomNotes = v.tom;
    k.hihat.envelope.decay = v.hat[0];
    k.openhat.envelope.decay = v.hat[1];
    k.channel = e.channel;
    const oldDispose = k.dispose;
    k.dispose = () => { k.gone = true; oldDispose(); };
    e.ready = true;
    return k;
  }

  function engineFor(t) {
    ensureAudio();
    let e = eng.tracks.get(t.id);
    if (!e) {
      e = { channel: new Tone.Channel({ volume: t.vol, pan: t.pan }).connect(eng.master), inst: null, key: null, part: null, ready: false };
      eng.tracks.set(t.id, e);
    }
    const want = t.type === 'drums' ? 'kit:' + t.kit : t.type === 'audio' ? 'audio' : 'inst:' + t.inst;
    if (e.key !== want) {
      try { e.inst && e.inst.dispose(); } catch (err) { /* already gone */ }
      e.key = want;
      e.ready = false;
      e.fallback = false;
      if (t.type === 'audio') { e.inst = null; e.ready = true; }
      else e.inst = t.type === 'drums' ? makeKit(t.kit, e) : makeInst(t.inst, e);
    }
    if (!e.voices) e.voices = new Set();
    e.channel.volume.value = t.vol;
    e.channel.pan.value = t.pan;
    e.channel.mute = t.mute;
    e.channel.solo = t.solo;
    return e;
  }

  function hitDrum(e, idx, time, vel) {
    const d = DRUMS[idx];
    const k = e.inst;
    if (!d || !k || k.gone) return;
    const b = k.samples && k.samples[d.id];
    if (b) {
      const pl = new Tone.Player(b).connect(k.channel);
      pl.volume.value = Tone.gainToDb(Math.max(0.05, vel));
      pl.onstop = p => setTimeout(() => { try { p.dispose(); } catch (err) { /* gone */ } }, 50);
      pl.start(time);
      return;
    }
    switch (d.id) {
      case 'kick': k.kick.triggerAttackRelease(k.kickNote, '8n', time, vel); break;
      case 'snare': k.snareNoise.triggerAttackRelease('16n', time, vel); k.snareBody.triggerAttackRelease(k.snareNote, '16n', time, vel * 0.7); break;
      case 'hihat': k.hihat.triggerAttackRelease(500, '32n', time, vel * 0.8); break;
      case 'openhat': k.openhat.triggerAttackRelease(420, '8n', time, vel); break;
      case 'clap': k.clap.triggerAttackRelease('16n', time, vel); break;
      case 'tom1': k.tom.triggerAttackRelease(k.tomNotes[0], '8n', time, vel); break;
      case 'tom2': k.tom.triggerAttackRelease(k.tomNotes[1], '8n', time, vel); break;
      case 'tom3': k.tom.triggerAttackRelease(k.tomNotes[2], '8n', time, vel); break;
      default: k.crash.triggerAttackRelease(300, '2n', time, vel);
    }
  }

  function sound(t, p, seconds, time, vel) {
    const e = engineFor(t);
    if (t.type === 'drums') return hitDrum(e, p, time, vel);
    if (t.type === 'audio' || !e.ready) return;
    e.inst.triggerAttackRelease(Tone.Frequency(p, 'midi').toNote(), seconds, time, vel);
  }

  // Rebuild everything the transport plays from the project
  function syncParts() {
    ensureAudio();
    const ids = new Set(P.tracks.map(t => t.id));
    eng.tracks.forEach((e, id) => {
      if (!ids.has(id)) {
        if (e.part) e.part.dispose();
        try { e.inst && e.inst.dispose(); } catch (err) { /* already gone */ }
        e.channel.dispose();
        eng.tracks.delete(id);
      }
    });
    P.tracks.forEach(t => {
      const e = engineFor(t);
      if (e.part) e.part.dispose();
      if (t.type === 'audio') {
        t.clips.forEach(c => Sounds.get(c.f).then(() => drawArranger()).catch(() => status(`Couldn't download the sound "${Sounds.label(c.f)}".`)));
        e.part = new Tone.Part((time, ev) => startClip(t, ev.c, time, 0), t.clips.map(c => ({ time: `${Math.round(c.s * PPQ)}i`, c }))).start(0);
        return;
      }
      const events = t.notes.map(n => ({ time: `${Math.round(n.s * PPQ)}i`, n }));
      e.part = new Tone.Part((time, ev) => {
        sound(t, ev.n.p, Tone.Ticks(Math.max(1, Math.round(ev.n.d * PPQ))).toSeconds(), time, ev.n.v);
      }, events).start(0);
    });
    Tone.Transport.bpm.value = P.bpm;
    const bq = barQ();
    Tone.Transport.loop = !!P.loop.on;
    Tone.Transport.loopStart = `${Math.round((P.loop.start - 1) * bq * PPQ)}i`;
    Tone.Transport.loopEnd = `${Math.round(P.loop.end * bq * PPQ)}i`;
    if (eng.metroId != null) Tone.Transport.clear(eng.metroId);
    eng.metroId = Tone.Transport.scheduleRepeat(time => {
      if (!P.metro) return;
      const tick = Math.round(Tone.Transport.getTicksAtTime(time));
      const beatTicks = PPQ * (P.time.den === 8 && P.time.num % 3 === 0 ? 1.5 : 1);
      if (tick % Math.round(beatTicks) > 2) return;
      const accent = tick % Math.round(bq * PPQ) < 3;
      eng.metro.triggerAttackRelease(accent ? 'C7' : 'G6', 0.03, time);
    }, `${PPQ / 2}i`, 0);
    if (eng.endId != null) Tone.Transport.clear(eng.endId);
    eng.endId = Tone.Transport.schedule(time => {
      if (!P.loop.on) Tone.Draw.schedule(() => stop(), time);
    }, `${Math.round(total() * PPQ)}i`);
  }

  // Play one sound clip; offset (seconds) is used when playback starts in the middle of a clip
  function startClip(t, c, time, offset) {
    const b = Sounds.ready(c.f);
    if (!b) return;
    const e = engineFor(t);
    const pl = new Tone.Player(b).connect(e.channel);
    e.voices.add(pl);
    pl.onstop = p => { e.voices.delete(p); setTimeout(() => { try { p.dispose(); } catch (err) { /* gone */ } }, 50); };
    pl.start(time, offset);
  }
  function stopClips() {
    eng.tracks.forEach(e => { if (e.voices) e.voices.forEach(p => { try { p.stop(); } catch (err) { /* gone */ } }); });
  }

  async function play() {
    await Tone.start();
    syncParts();
    const startAt = Tone.now() + 0.05;
    Tone.Transport.start(startAt, `${Math.round(ui.cursor * PPQ)}i`);
    // Clips that began before the start point play from the middle
    P.tracks.forEach(t => {
      if (t.type !== 'audio') return;
      t.clips.forEach(c => {
        const into = ((ui.cursor - c.s) * 60) / P.bpm;
        if (into > 0.01 && into < c.sec) startClip(t, c, startAt, into);
      });
    });
    st.playing = true;
    tick();
    refreshButtons();
  }
  function pause() {
    Tone.Transport.pause();
    stopClips();
    st.playing = false;
    ui.cursor = Tone.Transport.ticks / PPQ;
    releaseAll();
    refreshButtons();
    drawPlayhead();
  }
  function stop() {
    Tone.Transport.stop();
    stopClips();
    st.playing = false;
    if (st.recording) endRecording();
    releaseAll();
    refreshButtons();
    drawPlayhead();
    drawEditor();
  }
  function releaseAll() {
    eng.tracks.forEach(e => { try { e.inst && e.inst.releaseAll && e.inst.releaseAll(); } catch (err) { /* fine */ } });
  }

  async function record() {
    if (st.recording) { endRecording(); return; }
    const t = selTrack();
    if (!t) { status('Pick a track to record on first.'); return; }
    if (t.type === 'audio') { status('Sound tracks hold clips from the library. Pick an instrument or drum track to record on.'); return; }
    await Tone.start();
    pushUndo();
    st.recording = true;
    refreshButtons();
    if (!st.playing) {
      syncParts();
      const spb = 60 / P.bpm;
      const count = Math.round(barQ());
      const now = Tone.now() + 0.1;
      for (let i = 0; i < count; i++) eng.metro.triggerAttackRelease(i === 0 ? 'C7' : 'G6', 0.03, now + i * spb);
      status(`Count-in: ${count} beats…`);
      Tone.Transport.start(now + count * spb, `${Math.round(ui.cursor * PPQ)}i`);
      setTimeout(() => status('Recording. Play the keys.'), count * spb * 1000);
      st.playing = true;
      tick();
    }
  }
  function endRecording() {
    st.recording = false;
    held.forEach((h, midi) => liveOff(midi));
    held.clear();
    status('');
    refreshButtons();
    changed();
  }

  // ---------- Live playing (screen keys, computer keys, MIDI keyboard) ----------
  function drumFor(midi) {
    if (GM_DRUM[midi] != null) return GM_DRUM[midi];
    const i = midi - 60;
    return i >= 0 && i < DRUMS.length ? i : -1;
  }
  const nowTicks = () => Tone.Transport.ticks;
  const recordingNow = () => st.recording && Tone.Transport.state === 'started' && Tone.Transport.seconds >= 0;

  function liveOn(midi, vel = 0.8) {
    const t = selTrack();
    if (!t || t.type === 'audio') return;
    Tone.start();
    const e = engineFor(t);
    if (t.type === 'drums') {
      const idx = drumFor(midi);
      if (idx < 0) return;
      hitDrum(e, idx, Tone.now(), vel);
      flashKey(midi, true);
      setTimeout(() => flashKey(midi, false), 120);
      if (recordingNow()) addRecorded(t, idx, nowTicks(), PPQ / 4, vel);
      return;
    }
    if (e.ready) e.inst.triggerAttack(Tone.Frequency(midi, 'midi').toNote(), Tone.now(), vel);
    flashKey(midi, true);
    if (recordingNow()) held.set(midi, { tick: nowTicks(), vel, t });
  }
  function liveOff(midi) {
    const t = selTrack();
    flashKey(midi, false);
    if (t && t.type !== 'drums') {
      const e = eng.tracks.get(t.id);
      if (e && e.ready) e.inst.triggerRelease(Tone.Frequency(midi, 'midi').toNote(), Tone.now());
    }
    const h = held.get(midi);
    if (!h) return;
    held.delete(midi);
    let d = nowTicks() - h.tick;
    if (d <= 0) d = Math.round(P.loop.end * barQ() * PPQ) - h.tick;
    addRecorded(h.t, midi, h.tick, Math.max(PPQ / 16, d), h.vel);
  }
  function addRecorded(t, p, sTicks, dTicks, v) {
    let s = sTicks / PPQ;
    let d = dTicks / PPQ;
    if (P.quantize) {
      const g = ui.grid;
      s = Math.round(s / g) * g;
      d = Math.max(g, Math.round(d / g) * g);
    }
    if (s >= total()) return;
    t.notes.push({ p, s, d: t.type === 'drums' ? ui.grid : d, v });
    drawArranger();
    drawEditor();
  }

  let midiOn = false;
  function connectMidi() {
    if (midiOn || !navigator.requestMIDIAccess) return;
    midiOn = true;
    navigator.requestMIDIAccess().then(access => {
      const hook = () => {
        let n = 0;
        access.inputs.forEach(input => {
          n++;
          input.onmidimessage = m => {
            const [stt, d1, d2] = m.data;
            const cmd = stt & 0xf0;
            if (cmd === 0x90 && d2 > 0) liveOn(d1, d2 / 127);
            else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) liveOff(d1);
          };
        });
        if (n) status(`MIDI keyboard connected (${n}).`);
      };
      hook();
      access.onstatechange = hook;
    }).catch(() => { /* no MIDI permission */ });
  }

  // ---------- Building the screen ----------
  function mount(container) {
    root = container;
    root.innerHTML = `
      <div class="d-transport">
        <div class="d-group">
          <button class="d-btn" data-act="stop" title="Stop (back to start)" aria-label="Stop">■</button>
          <button class="d-btn d-play" data-act="play" title="Play / pause (Space)" aria-label="Play">▶</button>
          <button class="d-btn d-rec" data-act="rec" title="Record onto the selected track" aria-label="Record">●</button>
          <span class="d-pos" aria-live="off">1 . 1</span>
        </div>
        <div class="d-group">
          <button class="d-toggle" data-act="loop" title="Loop the bars below">Loop</button>
          <label class="d-field d-small">from<input type="number" min="1" data-set="loopStart"></label>
          <label class="d-field d-small">to<input type="number" min="1" data-set="loopEnd"></label>
          <button class="d-toggle" data-act="metro" title="Metronome click">Click</button>
          <button class="d-toggle" data-act="quant" title="Snap recorded notes to the grid">Snap</button>
        </div>
        <div class="d-group">
          <label class="d-field">Tempo<input type="number" min="40" max="240" data-set="bpm"></label>
          <label class="d-field">Time<select data-set="time"><option>4/4</option><option>3/4</option><option>2/4</option><option>6/8</option><option>12/8</option></select></label>
          <label class="d-field">Key<select data-set="key">${KEYS.map(k => `<option>${k}</option>`).join('')}</select></label>
          <label class="d-field">Bars<input type="number" min="1" max="256" data-set="bars"></label>
        </div>
        <div class="d-group d-right">
          <button class="d-btn" data-act="undo" title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
          <button class="d-btn" data-act="redo" title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
          <input class="d-name" data-set="name" aria-label="Song name">
          <button class="d-text" data-act="save">Save</button>
          <button class="d-text" data-act="open">Open</button>
          <button class="d-text" data-act="new">New</button>
        </div>
      </div>
      <p class="d-status" role="status"></p>
      <div class="d-arranger">
        <div class="d-arr-scroll">
          <div class="d-arr-inner">
            <div class="d-heads"></div>
            <div class="d-lanes">
              <canvas class="d-ruler" height="26"></canvas>
              <canvas class="d-lanecv"></canvas>
              <div class="d-head-line"></div>
            </div>
          </div>
        </div>
        <div class="d-add">
          <button class="d-text" data-act="addInst">+ Instrument track</button>
          <button class="d-text" data-act="addDrums">+ Drum track</button>
          <button class="d-text d-sndbtn" data-act="sounds">♫ Sounds</button>
        </div>
      </div>
      <div class="d-editor">
        <div class="d-edbar">
          <strong class="d-edname"></strong>
          <div class="d-seg" role="tablist">
            <button data-view="notes" class="on">Notes</button>
            <button data-view="keys">Play keys</button>
          </div>
          <label class="d-field">Grid<select data-set="grid">${GRIDS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
          <label class="d-field d-lenf">Note<select data-set="len">${LENGTHS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
          <span class="d-zoom"><button class="d-btn" data-act="zoomOut" aria-label="Zoom out">−</button><button class="d-btn" data-act="zoomIn" aria-label="Zoom in">+</button></span>
          <span class="d-dup">Copy bars <input type="number" min="1" data-dup="a" value="1">–<input type="number" min="1" data-dup="b" value="4"> to bar <input type="number" min="1" data-dup="c" value="5"> <button class="d-text" data-act="dup">Copy</button></span>
          <button class="d-text" data-act="delNote">Delete note</button>
          <span class="d-clipmove" hidden>Move clip <button class="d-btn" data-act="clipL" aria-label="Move clip one beat earlier">◀</button><button class="d-btn" data-act="clipR" aria-label="Move clip one beat later">▶</button></span>
          <button class="d-text" data-act="delClip" hidden>Delete clip</button>
          <button class="d-text" data-act="clear">Clear track</button>
        </div>
        <div class="d-edbody">
          <div class="d-pr-scroll"><div class="d-pr-space"><canvas class="d-prcv"></canvas></div></div>
          <div class="d-keys" hidden></div>
          <div class="d-lib" hidden>
            <div class="d-lib-bar">
              <input class="d-lib-q" type="search" placeholder="Search sounds: bell, conga, rain…" aria-label="Search sounds">
              <select class="d-lib-cat" aria-label="Category"><option value="">All sounds</option></select>
            </div>
            <p class="d-lib-hint">Press ▶ to listen. Add puts the sound on this track at the orange line; drag clips on the timeline to move them, double-click a clip to remove it.</p>
            <ul class="d-lib-list"></ul>
            <p class="d-lib-credit">Sounds: OLPC Sound Library by the Berklee College of Music, CC BY 3.0.</p>
          </div>
        </div>
      </div>
      <dialog class="d-dialog d-ask">
        <p class="d-ask-text"></p>
        <div class="d-dlg-btns"><button class="d-text" value="no">Cancel</button><button class="d-text d-danger" value="yes">OK</button></div>
      </dialog>
      <dialog class="d-dialog d-projects">
        <h3>Your studio projects</h3>
        <ul class="d-list"></ul>
        <div class="d-dlg-btns"><button class="d-text" data-act="closeDlg">Close</button></div>
      </dialog>`;
    wire();
  }

  function wire() {
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      const T = selTrack();
      switch (act) {
        case 'play': st.playing ? pause() : play(); break;
        case 'stop': ui.cursor = 0; stop(); break;
        case 'rec': record(); break;
        case 'loop': pushUndo(); P.loop.on = !P.loop.on; changed(true); break;
        case 'metro': P.metro = !P.metro; changed(true); break;
        case 'quant': P.quantize = !P.quantize; changed(true); break;
        case 'undo': undo(); break;
        case 'redo': redo(); break;
        case 'addInst': pushUndo(); addTrack('inst'); break;
        case 'addDrums': pushUndo(); addTrack('drums'); break;
        case 'sounds': showSounds(); break;
        case 'clipL': case 'clipR':
          if (T && ui.clip) { pushUndo(); ui.clip.s = Math.max(0, ui.clip.s + (act === 'clipR' ? 1 : -1)); changed(); }
          break;
        case 'delClip': if (T && ui.clip) { pushUndo(); T.clips = T.clips.filter(c => c !== ui.clip); ui.clip = null; changed(); } break;
        case 'zoomIn': ui.pxBeat = Math.min(240, ui.pxBeat * 1.3); layoutEditor(); break;
        case 'zoomOut': ui.pxBeat = Math.max(16, ui.pxBeat / 1.3); layoutEditor(); break;
        case 'delNote': if (T && ui.note) { pushUndo(); T.notes = T.notes.filter(n => n !== ui.note); ui.note = null; changed(); } break;
        case 'clear':
          if (T && T.type === 'audio' && T.clips.length) ask(`Remove every clip on "${T.name}"?`, 'Clear track').then(ok => { if (ok) { pushUndo(); T.clips = []; ui.clip = null; changed(); } });
          else if (T && T.notes.length) ask(`Remove every note on "${T.name}"?`, 'Clear track').then(ok => { if (ok) { pushUndo(); T.notes = []; ui.note = null; changed(); } });
          break;
        case 'dup': duplicateBars(); break;
        case 'save': saveProject(); break;
        case 'open': openDialog(); break;
        case 'new': ask('Start a new song? Save this one first if you want to keep it.', 'Start new song').then(ok => { if (ok) { stop(); newProject(); changed(true); } }); break;
        case 'closeDlg': $('.d-projects').close(); break;
        default: break;
      }
    });
    root.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
      ui.view = b.dataset.view;
      root.querySelectorAll('[data-view]').forEach(x => x.classList.toggle('on', x === b));
      renderEditorShell();
    }));
    root.addEventListener('change', e => {
      const el = e.target;
      const k = el.dataset.set;
      if (!k) return;
      if (k === 'grid') { ui.grid = +el.value; drawEditor(); return; }
      if (k === 'len') { ui.len = +el.value; return; }
      pushUndo();
      if (k === 'bpm') P.bpm = Math.min(240, Math.max(40, +el.value || 100));
      if (k === 'bars') P.bars = Math.min(256, Math.max(1, Math.round(+el.value) || 16));
      if (k === 'key') P.key = el.value;
      if (k === 'name') P.name = el.value.trim() || 'Untitled song';
      if (k === 'time') { const [n, d] = el.value.split('/').map(Number); P.time = { num: n, den: d }; }
      if (k === 'loopStart') P.loop.start = Math.max(1, Math.round(+el.value) || 1);
      if (k === 'loopEnd') P.loop.end = Math.max(P.loop.start, Math.round(+el.value) || P.loop.start);
      changed(true);
    });

    // Timeline: click a lane to pick the track, click the ruler to move the start point
    const lane = $('.d-lanecv');
    const clipAt = (t, x) => t.clips.slice().reverse().find(c => x >= c.s * ui.arrPx && x <= (c.s + clipLen(c)) * ui.arrPx);
    lane.addEventListener('pointerdown', e => {
      const r = lane.getBoundingClientRect();
      const row = Math.floor((e.clientY - r.top) / ROW_H);
      const t = P.tracks[row];
      if (!t) return;
      const x = e.clientX - r.left;
      const c = t.type === 'audio' ? clipAt(t, x) : null;
      const switched = ui.track !== t.id;
      ui.track = t.id;
      ui.note = null;
      ui.clip = c || null;
      if (c) {
        lane.setPointerCapture(e.pointerId);
        ui.clipDrag = { c, t, grab: x / ui.arrPx - c.s, moved: false };
        e.preventDefault();
      }
      if (switched) renderAll(); else { drawArranger(); refreshClipButtons(); }
    });
    lane.addEventListener('pointermove', e => {
      const d = ui.clipDrag;
      if (!d) return;
      const r = lane.getBoundingClientRect();
      const beat = Math.max(0, Math.round(((e.clientX - r.left) / ui.arrPx - d.grab) * 4) / 4);
      if (beat === d.c.s) return;
      if (!d.moved) { pushUndo(); d.moved = true; }
      d.c.s = beat;
      drawArranger();
    });
    const endClipDrag = () => { if (ui.clipDrag && ui.clipDrag.moved) changed(); ui.clipDrag = null; };
    lane.addEventListener('pointerup', endClipDrag);
    lane.addEventListener('pointercancel', endClipDrag);
    lane.addEventListener('dblclick', e => {
      const r = lane.getBoundingClientRect();
      const t = P.tracks[Math.floor((e.clientY - r.top) / ROW_H)];
      const c = t && t.type === 'audio' ? clipAt(t, e.clientX - r.left) : null;
      if (!c) return;
      pushUndo();
      t.clips = t.clips.filter(x => x !== c);
      ui.clip = null;
      changed();
    });
    $('.d-ruler').addEventListener('pointerdown', e => {
      const r = e.target.getBoundingClientRect();
      const beat = Math.max(0, (e.clientX - r.left) / ui.arrPx);
      ui.cursor = Math.floor(beat / barQ()) * barQ();
      if (st.playing) Tone.Transport.ticks = Math.round(ui.cursor * PPQ);
      drawPlayhead();
      drawEditor();
    });

    const sc = $('.d-pr-scroll');
    sc.addEventListener('scroll', () => drawEditor());
    const cv = $('.d-prcv');
    cv.addEventListener('pointerdown', prDown);
    cv.addEventListener('pointermove', prMove);
    cv.addEventListener('pointerup', prUp);
    cv.addEventListener('pointercancel', prUp);
    cv.addEventListener('dblclick', prDouble);
    window.addEventListener('resize', () => { if (root && root.offsetParent) { layoutArranger(); layoutEditor(); } });
  }

  function addTrack(type) {
    const n = P.tracks.filter(t => t.type === type).length + 1;
    const t = makeTrack(type, type === 'drums' ? `Drums ${n}` : type === 'audio' ? `Sounds ${n}` : `Instrument ${n}`, type === 'inst' ? 'acoustic_grand_piano' : null);
    P.tracks.push(t);
    ui.track = t.id;
    ui.note = null;
    changed(true);
  }

  function duplicateBars() {
    const T = selTrack();
    if (!T) return;
    const q = barQ();
    const a = Math.max(1, +$('[data-dup="a"]').value || 1);
    const b = Math.max(a, +$('[data-dup="b"]').value || a);
    const c = Math.max(1, +$('[data-dup="c"]').value || b + 1);
    const from = (a - 1) * q;
    const to = b * q;
    const shift = (c - a) * q;
    if (T.type === 'audio') {
      const cc = T.clips.filter(x => x.s >= from - 1e-6 && x.s < to - 1e-6).map(x => ({ ...x, id: uid(), s: x.s + shift }));
      if (!cc.length) { status(`No clips start in bars ${a}–${b} on "${T.name}".`); return; }
      pushUndo();
      const endBar = c - 1 + (b - a + 1);
      if (endBar > P.bars) P.bars = endBar;
      T.clips = T.clips.filter(x => x.s < from + shift - 1e-6 || x.s >= to + shift - 1e-6).concat(cc);
      status(`Copied bars ${a}–${b} to bar ${c}.`);
      changed(true);
      return;
    }
    const copies = T.notes.filter(n => n.s >= from - 1e-6 && n.s < to - 1e-6).map(n => ({ ...n, s: n.s + shift }));
    if (!copies.length) { status(`No notes in bars ${a}–${b} on "${T.name}".`); return; }
    pushUndo();
    const end = c - 1 + (b - a + 1);
    if (end > P.bars) P.bars = end;
    const lo = from + shift;
    const hi = to + shift;
    T.notes = T.notes.filter(n => n.s < lo - 1e-6 || n.s >= hi - 1e-6).concat(copies);
    status(`Copied bars ${a}–${b} to bar ${c}.`);
    changed(true);
  }

  // ---------- Track headers ----------
  const ROW_H = 66;
  function renderHeads() {
    const heads = $('.d-heads');
    const instOptions = Player.INSTRUMENTS.map(g => `<optgroup label="${g.family}">${g.items.map(i => `<option value="${i.value}">${i.label}</option>`).join('')}</optgroup>`).join('');
    heads.innerHTML = '<div class="d-ruler-pad"></div>' + P.tracks.map(t => `
      <div class="d-head${t.id === ui.track ? ' sel' : ''}" data-id="${t.id}" style="--c:${t.color}">
        <div class="d-h1">
          <input class="d-tname" value="${t.name.replace(/"/g, '&quot;')}" aria-label="Track name">
          <button class="d-ms${t.mute ? ' on' : ''}" data-h="mute" title="Mute">M</button>
          <button class="d-ms${t.solo ? ' on' : ''}" data-h="solo" title="Solo">S</button>
          <button class="d-x" data-h="del" title="Delete track" aria-label="Delete track">✕</button>
        </div>
        <div class="d-h2">
          ${t.type === 'drums'
            ? `<select data-h="kit" aria-label="Drum kit">${KITS.map(([v, n]) => `<option value="${v}"${v === t.kit ? ' selected' : ''}>${n}</option>`).join('')}</select>`
            : t.type === 'audio'
              ? `<button class="d-h-snd" data-act="sounds" type="button">♫ ${t.clips.length} clip${t.clips.length === 1 ? '' : 's'}</button>`
              : `<select data-h="inst" aria-label="Instrument">${instOptions}</select>`}
          <input type="range" min="-40" max="6" step="1" value="${t.vol}" data-h="vol" title="Volume" aria-label="Volume">
          <input type="range" min="-1" max="1" step="0.1" value="${t.pan}" data-h="pan" title="Left / right" aria-label="Pan">
        </div>
      </div>`).join('');
    heads.querySelectorAll('.d-head').forEach(h => {
      const t = P.tracks.find(x => x.id === h.dataset.id);
      const sel = h.querySelector('[data-h="inst"]');
      if (sel) sel.value = t.inst;
      h.addEventListener('pointerdown', e => {
        if (ui.track !== t.id) {
          ui.track = t.id;
          ui.note = null;
          heads.querySelectorAll('.d-head').forEach(x => x.classList.toggle('sel', x === h));
          drawArranger();
          renderEditorShell();
        }
        if (e.target.matches('input[type=range]')) return;
      });
      h.querySelector('.d-tname').addEventListener('change', e => { pushUndo(); t.name = e.target.value.trim() || t.name; changed(); renderEditorShell(); });
      h.addEventListener('click', e => {
        const k = e.target.dataset.h;
        if (k === 'mute' || k === 'solo') { t[k] = !t[k]; e.target.classList.toggle('on', t[k]); engineFor(t); changed(); }
        if (k === 'del') {
          ask(`Delete the track "${t.name}"? You can undo this.`, 'Delete track').then(ok => {
            if (!ok) return;
            pushUndo();
            P.tracks = P.tracks.filter(x => x !== t);
            if (ui.track === t.id) ui.track = P.tracks[0] ? P.tracks[0].id : null;
            changed(true);
          });
        }
      });
      h.addEventListener('change', e => {
        const k = e.target.dataset.h;
        if (k === 'inst') { pushUndo(); t.inst = e.target.value; engineFor(t); status(`Loading ${Player.labelOf(t.inst)}…`); changed(); }
        if (k === 'kit') { pushUndo(); t.kit = e.target.value; engineFor(t); changed(); }
      });
      h.addEventListener('input', e => {
        const k = e.target.dataset.h;
        if (k === 'vol' || k === 'pan') { t[k] = +e.target.value; const en = eng.tracks.get(t.id); if (en) engineFor(t); clearTimeout(saveTimer); saveTimer = setTimeout(() => changed(), 300); }
      });
    });
  }

  // ---------- Timeline (arranger) ----------
  function setupCanvas(cv, w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return g;
  }

  function layoutArranger() {
    const w = Math.ceil(total() * ui.arrPx) + 40;
    const h = Math.max(ROW_H, P.tracks.length * ROW_H);
    $('.d-lanes').style.width = w + 'px';
    eng.ruler = setupCanvas($('.d-ruler'), w, 26);
    eng.lanes = setupCanvas($('.d-lanecv'), w, h);
    $('.d-head-line').style.height = (h + 26) + 'px';
    drawArranger();
  }

  function drawArranger() {
    if (!eng.lanes) return;
    const g = eng.lanes;
    const r = eng.ruler;
    const px = ui.arrPx;
    const bq = barQ();
    const w = Math.ceil(total() * px) + 40;
    const h = Math.max(ROW_H, P.tracks.length * ROW_H);
    // Ruler
    r.clearRect(0, 0, w, 26);
    r.fillStyle = '#123a32';
    r.fillRect(0, 0, w, 26);
    if (P.loop.on) {
      r.fillStyle = 'rgba(255,181,71,0.35)';
      r.fillRect((P.loop.start - 1) * bq * px, 0, (P.loop.end - P.loop.start + 1) * bq * px, 26);
    }
    r.fillStyle = 'rgba(255,255,255,0.75)';
    r.font = '600 11px system-ui, sans-serif';
    for (let b = 0; b < P.bars; b++) {
      const x = b * bq * px;
      r.fillRect(x, 14, 1, 12);
      if (px * bq >= 28 || b % 4 === 0) r.fillText(String(b + 1), x + 4, 12);
    }
    // Lanes
    g.clearRect(0, 0, w, h);
    P.tracks.forEach((t, i) => {
      const y = i * ROW_H;
      g.fillStyle = t.id === ui.track ? '#174a40' : (i % 2 ? '#0f302a' : '#113630');
      g.fillRect(0, y, w, ROW_H);
      g.fillStyle = 'rgba(255,255,255,0.07)';
      for (let b = 0; b <= P.bars; b++) g.fillRect(b * bq * px, y, 1, ROW_H);
      if (t.type === 'audio') { drawClips(g, t, y); return; }
      if (!t.notes.length) return;
      g.fillStyle = t.mute ? 'rgba(255,255,255,0.25)' : t.color;
      if (t.type === 'drums') {
        t.notes.forEach(n => g.fillRect(n.s * px, y + 6 + (n.p / DRUMS.length) * (ROW_H - 14), Math.max(2, n.d * px - 1), 4));
      } else {
        let lo = 127, hi = 0;
        t.notes.forEach(n => { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); });
        const span = Math.max(12, hi - lo);
        t.notes.forEach(n => {
          const ny = y + 6 + (1 - (n.p - lo) / span) * (ROW_H - 16);
          g.fillRect(n.s * px, ny, Math.max(2, n.d * px - 1), 4);
        });
      }
    });
    g.fillStyle = 'rgba(255,255,255,0.12)';
    for (let i = 1; i <= P.tracks.length; i++) g.fillRect(0, i * ROW_H - 1, w, 1);
    drawPlayhead();
  }

  function drawClips(g, t, y) {
    const px = ui.arrPx;
    t.clips.forEach(c => {
      const x = c.s * px;
      const w = Math.max(6, clipLen(c) * px - 1);
      const sel = c === ui.clip;
      g.fillStyle = t.mute ? 'rgba(255,255,255,0.15)' : t.color + (sel ? 'ff' : '55');
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y + 5, w, ROW_H - 10, 6); else g.rect(x, y + 5, w, ROW_H - 10);
      g.fill();
      if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
      const pk = Sounds.peaks(c.f, Math.max(8, Math.min(400, Math.round(w / 2))));
      const mid = y + ROW_H / 2 + 6;
      g.fillStyle = sel ? 'rgba(10,40,34,0.75)' : 'rgba(255,255,255,0.75)';
      if (pk) {
        const step = w / pk.length;
        for (let i = 0; i < pk.length; i++) {
          const hgt = Math.max(1, pk[i] * (ROW_H - 30));
          g.fillRect(x + i * step, mid - hgt / 2, Math.max(1, step - 0.5), hgt);
        }
      }
      g.save();
      g.beginPath();
      g.rect(x, y, w, ROW_H);
      g.clip();
      g.font = '600 11px system-ui, sans-serif';
      g.fillStyle = sel ? '#0a2822' : '#fff';
      g.fillText(Sounds.label(c.f), x + 6, y + 18);
      g.restore();
    });
  }

  function drawPlayhead() {
    if (!root) return;
    const beat = st.playing ? Tone.Transport.ticks / PPQ : ui.cursor;
    $('.d-head-line').style.transform = `translateX(${beat * ui.arrPx}px)`;
    const bq = barQ();
    const bar = Math.floor(beat / bq) + 1;
    const inBar = beat - (bar - 1) * bq;
    const beatLen = P.time.den === 8 && P.time.num % 3 === 0 ? 1.5 : 4 / P.time.den;
    $('.d-pos').textContent = `${bar} . ${Math.floor(inBar / beatLen) + 1}`;
  }

  function tick() {
    cancelAnimationFrame(st.raf);
    const loop = () => {
      if (!st.playing) return;
      drawPlayhead();
      const beat = Tone.Transport.ticks / PPQ;
      const sc = $('.d-pr-scroll');
      const keyW = ui.view === 'notes' ? keyWidth() : 0;
      const x = beat * ui.pxBeat;
      if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - keyW - 30) sc.scrollLeft = Math.max(0, x - 40);
      drawEditor();
      st.raf = requestAnimationFrame(loop);
    };
    st.raf = requestAnimationFrame(loop);
  }

  // ---------- Editor: piano roll and drum grid ----------
  const isDrums = () => { const t = selTrack(); return t && t.type === 'drums'; };
  const rowH = () => (isDrums() ? 30 : 16);
  const keyWidth = () => (isDrums() ? 92 : 70);
  const rows = () => (isDrums() ? DRUMS.length : HIGH - LOW + 1);
  const rowToPitch = r => (isDrums() ? r : HIGH - r);
  const pitchToRow = p => (isDrums() ? p : HIGH - p);

  function solfaOf(midi) {
    const key = Solfa.parseKey(P.key);
    const doh = Solfa.pitch({ degree: 0, shift: 0, octave: 0 }, key, 4).midi;
    const pc = (((midi - doh) % 12) + 12) % 12;
    return ['d', 'de', 'r', 'ma', 'm', 'f', 'fe', 's', 'se', 'l', 'ta', 't'][pc];
  }

  function renderEditorShell() {
    const t = selTrack();
    const audio = !!(t && t.type === 'audio');
    $('.d-edname').textContent = t ? t.name : 'No track';
    $('.d-lenf').hidden = !!(t && t.type !== 'inst');
    ['.d-seg', '[data-set="grid"]', '.d-zoom', '[data-act="delNote"]'].forEach(sel => {
      const el = $(sel);
      (el.closest('label') || el).hidden = audio;
    });
    $('.d-lib').hidden = !audio;
    refreshClipButtons();
    if (audio) {
      $('.d-pr-scroll').hidden = true;
      $('.d-keys').hidden = true;
      buildLibrary();
      return;
    }
    const keysView = ui.view === 'keys';
    $('.d-pr-scroll').hidden = keysView;
    $('.d-keys').hidden = !keysView;
    if (keysView) buildKeys(); else layoutEditor();
  }
  function refreshClipButtons() {
    const t = selTrack();
    const b = $('[data-act="delClip"]');
    b.hidden = !(t && t.type === 'audio');
    b.disabled = !ui.clip;
    $('.d-clipmove').hidden = b.hidden;
    $('.d-clipmove').querySelectorAll('button').forEach(x => { x.disabled = !ui.clip; });
  }

  // ---------- Sound library ----------
  function showSounds() {
    let t = selTrack();
    if (!t || t.type !== 'audio') {
      t = P.tracks.find(x => x.type === 'audio');
      if (!t) { pushUndo(); addTrack('audio'); return; }
      ui.track = t.id;
      ui.note = null;
      renderAll();
    }
    const q = $('.d-lib-q');
    if (window.matchMedia('(pointer: fine)').matches) q.focus({ preventScroll: true });
  }
  let libShown = 120;
  function buildLibrary() {
    const cat = $('.d-lib-cat');
    if (cat.options.length < 2) {
      Sounds.CATS.forEach(c => cat.add(new Option(`${c.name} (${c.files.length})`, c.name)));
      cat.addEventListener('change', () => { libShown = 120; buildLibrary(); });
      let qt = 0;
      $('.d-lib-q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { libShown = 120; buildLibrary(); }, 150); });
      $('.d-lib-list').addEventListener('click', libClick);
    }
    const found = Sounds.search($('.d-lib-q').value, cat.value);
    const list = $('.d-lib-list');
    list.innerHTML = found.slice(0, libShown).map(s => `
      <li data-f="${encodeURIComponent(s.file)}">
        <button class="d-lib-play" type="button" aria-label="Listen to ${s.label}">▶</button>
        <span class="d-lib-name">${s.label}<small>${s.cat}</small></span>
        <button class="d-text d-lib-add" type="button">Add</button>
      </li>`).join('') +
      (found.length > libShown ? `<li class="d-lib-more"><button class="d-text" type="button" data-more>Show more (${found.length - libShown} left)</button></li>` : '') +
      (found.length ? '' : '<li class="d-empty">No sounds match. Try another word, such as drum, bell, water or synth.</li>');
  }
  async function libClick(e) {
    if (e.target.closest('[data-more]')) { libShown += 200; buildLibrary(); return; }
    const li = e.target.closest('li[data-f]');
    if (!li) return;
    const f = decodeURIComponent(li.dataset.f);
    if (e.target.closest('.d-lib-play')) {
      const btn = e.target.closest('.d-lib-play');
      $('.d-lib-list').querySelectorAll('.d-lib-play.on').forEach(b => { b.classList.remove('on'); b.textContent = '▶'; });
      if (btn.dataset.playing) { delete btn.dataset.playing; Sounds.stopPreview(); return; }
      btn.classList.add('on');
      btn.textContent = '…';
      try {
        const sec = await Sounds.preview(f);
        btn.textContent = '■';
        btn.dataset.playing = '1';
        setTimeout(() => { if (btn.dataset.playing) { delete btn.dataset.playing; btn.classList.remove('on'); btn.textContent = '▶'; } }, sec * 1000 + 100);
      } catch (err) {
        btn.classList.remove('on');
        btn.textContent = '▶';
        status(`Couldn't download "${Sounds.label(f)}". Check the internet connection.`);
      }
      return;
    }
    if (e.target.closest('.d-lib-add')) addClip(f, e.target.closest('.d-lib-add'));
  }
  async function addClip(f, btn) {
    const t = selTrack();
    if (!t || t.type !== 'audio') return;
    if (btn) { btn.disabled = true; btn.textContent = 'Adding…'; }
    let b;
    try { await Tone.start(); b = await Sounds.get(f); } catch (err) {
      status(`Couldn't download "${Sounds.label(f)}". Check the internet connection.`);
      if (btn) { btn.disabled = false; btn.textContent = 'Add'; }
      return;
    }
    pushUndo();
    const at = st.playing ? Tone.Transport.ticks / PPQ : ui.cursor;
    const c = { id: uid(), f, s: Math.round(at * 4) / 4, sec: Math.round(b.duration * 1000) / 1000 };
    t.clips.push(c);
    ui.clip = c;
    const endBar = Math.ceil((c.s + clipLen(c)) / barQ());
    if (endBar > P.bars) P.bars = Math.min(256, endBar);
    changed(true);
    status(`Added "${Sounds.label(f)}" at bar ${Math.floor(c.s / barQ()) + 1}.`);
    if (btn) { btn.disabled = false; btn.textContent = 'Added ✓'; setTimeout(() => { btn.textContent = 'Add'; }, 1200); }
  }

  function layoutEditor() {
    if (ui.view !== 'notes') return;
    const sc = $('.d-pr-scroll');
    const w = keyWidth() + Math.ceil(total() * ui.pxBeat) + 20;
    const h = rows() * rowH();
    $('.d-pr-space').style.width = w + 'px';
    $('.d-pr-space').style.height = h + 'px';
    eng.pr = setupCanvas($('.d-prcv'), Math.max(50, sc.clientWidth), Math.max(50, Math.min(h, sc.clientHeight)));
    if (!eng.prScrolled && !isDrums()) {
      sc.scrollTop = Math.max(0, pitchToRow(76) * rowH() - 20);
      eng.prScrolled = true;
    }
    drawEditor();
  }

  function drawEditor() {
    if (!eng.pr || ui.view !== 'notes') return;
    const t = selTrack();
    const sc = $('.d-pr-scroll');
    const g = eng.pr;
    const W = parseFloat($('.d-prcv').style.width);
    const H = parseFloat($('.d-prcv').style.height);
    const ox = sc.scrollLeft;
    const oy = sc.scrollTop;
    const kw = keyWidth();
    const rh = rowH();
    const px = ui.pxBeat;
    const bq = barQ();
    const drums = isDrums();
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#0d2b25';
    g.fillRect(0, 0, W, H);
    const r0 = Math.floor(oy / rh);
    const r1 = Math.min(rows() - 1, Math.ceil((oy + H) / rh));
    // Row shading
    for (let r = r0; r <= r1; r++) {
      const y = r * rh - oy;
      const p = rowToPitch(r);
      const black = !drums && [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
      g.fillStyle = black ? '#0a231e' : (drums && r % 2 ? '#0f302a' : '#10332c');
      g.fillRect(kw, y, W - kw, rh);
      if (!drums && p % 12 === 0) { g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(kw, y + rh - 1, W - kw, 1); }
    }
    // Vertical grid
    const b0 = Math.floor(ox / px);
    const b1 = Math.ceil((ox + W - kw) / px);
    const step = ui.grid;
    for (let x = Math.floor(b0 / step) * step; x <= b1 && x <= total(); x += step) {
      const sx = kw + x * px - ox;
      const isBar = Math.abs(x / bq - Math.round(x / bq)) < 1e-6;
      const isBeat = Math.abs(x - Math.round(x)) < 1e-6;
      g.fillStyle = isBar ? 'rgba(255,255,255,0.28)' : isBeat ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)';
      g.fillRect(sx, 0, 1, H);
    }
    // End of song
    const endX = kw + total() * px - ox;
    if (endX < W) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(endX, 0, W - endX, H); }
    // Notes
    if (t) {
      t.notes.forEach(n => {
        const x = kw + n.s * px - ox;
        const w = Math.max(3, n.d * px - 1);
        const y = pitchToRow(n.p) * rh - oy;
        if (x + w < kw || x > W || y + rh < 0 || y > H) return;
        g.fillStyle = t.color;
        g.globalAlpha = 0.55 + 0.45 * (n.v == null ? 0.8 : n.v);
        g.fillRect(Math.max(kw, x), y + 1, w - Math.max(0, kw - x), rh - 2);
        g.globalAlpha = 1;
        if (n === ui.note) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(x + 1, y + 2, w - 2, rh - 4); }
        if (!drums && w > 26 && x >= kw) {
          g.fillStyle = 'rgba(0,0,0,0.65)';
          g.font = '600 10px system-ui, sans-serif';
          g.fillText(solfaOf(n.p), x + 4, y + rh - 4);
        }
      });
    }
    // Playhead
    const beat = st.playing ? Tone.Transport.ticks / PPQ : ui.cursor;
    const hx = kw + beat * px - ox;
    if (hx >= kw && hx <= W) { g.fillStyle = '#ffb547'; g.fillRect(hx, 0, 2, H); }
    // Keyboard / drum names column
    g.fillStyle = '#0b2620';
    g.fillRect(0, 0, kw, H);
    for (let r = r0; r <= r1; r++) {
      const y = r * rh - oy;
      const p = rowToPitch(r);
      if (drums) {
        g.fillStyle = r % 2 ? '#16443b' : '#1a4c42';
        g.fillRect(0, y, kw - 2, rh - 1);
        g.fillStyle = '#e8f4f1';
        g.font = '600 12px system-ui, sans-serif';
        g.fillText(DRUMS[r].name, 8, y + rh / 2 + 4);
      } else {
        const black = [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
        g.fillStyle = black ? '#1b1f1e' : '#f3f6f4';
        g.fillRect(0, y, kw - 2, rh - 1);
        g.fillStyle = black ? '#cfd8d4' : '#24313f';
        g.font = '600 9px system-ui, sans-serif';
        g.fillText(noteName(p), 4, y + rh - 4);
        g.fillStyle = black ? '#b9a9ff' : '#7a5fd6';
        g.fillText(solfaOf(p), kw - 22, y + rh - 4);
      }
    }
  }

  // Piano roll / drum grid mouse and touch
  let drag = null;
  function prPoint(e) {
    const cv = $('.d-prcv');
    const r = cv.getBoundingClientRect();
    const sc = $('.d-pr-scroll');
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const kw = keyWidth();
    const beat = (x - kw + sc.scrollLeft) / ui.pxBeat;
    const row = Math.floor((y + sc.scrollTop) / rowH());
    return { x, y, beat, row, pitch: rowToPitch(row), inKeys: x < kw };
  }
  function noteAt(pt) {
    const t = selTrack();
    if (!t) return null;
    for (let i = t.notes.length - 1; i >= 0; i--) {
      const n = t.notes[i];
      if (n.p === pt.pitch && pt.beat >= n.s && pt.beat <= n.s + n.d) return n;
    }
    return null;
  }
  const snap = b => Math.floor(b / ui.grid + 1e-6) * ui.grid;
  function preview(t, p) {
    Tone.start();
    const e = engineFor(t);
    if (t.type === 'drums') hitDrum(e, p, Tone.now(), 0.8);
    else if (e.ready) e.inst.triggerAttackRelease(Tone.Frequency(p, 'midi').toNote(), 0.25, Tone.now(), 0.7);
  }

  function prDown(e) {
    const t = selTrack();
    if (!t) return;
    const pt = prPoint(e);
    if (pt.row < 0 || pt.row >= rows()) return;
    e.target.setPointerCapture(e.pointerId);
    if (pt.inKeys) { preview(t, pt.pitch); return; }
    if (pt.beat < 0 || pt.beat >= total()) return;
    const hit = noteAt(pt);
    if (t.type === 'drums') {
      pushUndo();
      const s = snap(pt.beat);
      const adding = !hit;
      if (hit) t.notes = t.notes.filter(n => n !== hit);
      else { t.notes.push({ p: pt.pitch, s, d: ui.grid, v: 0.9 }); preview(t, pt.pitch); }
      drag = { mode: 'paint', adding, cells: new Set([`${pt.pitch}:${s}`]), last: { row: pt.row, s } };
      changed();
      return;
    }
    pushUndo();
    if (hit) {
      ui.note = hit;
      const endX = (hit.s + hit.d) * ui.pxBeat;
      const atEdge = (pt.beat * ui.pxBeat) > endX - 8 && hit.d * ui.pxBeat > 14;
      drag = { mode: atEdge ? 'resize' : 'move', n: hit, s0: hit.s, p0: hit.p, d0: hit.d, b0: pt.beat, row0: pt.row };
      if (!atEdge) preview(t, hit.p);
    } else {
      const s = snap(pt.beat);
      const n = { p: pt.pitch, s, d: ui.len || ui.grid, v: 0.8 };
      t.notes.push(n);
      ui.note = n;
      drag = { mode: 'draw', n, s0: s };
      preview(t, n.p);
    }
    changed();
  }
  function prMove(e) {
    if (!drag) return;
    const t = selTrack();
    const pt = prPoint(e);
    if (drag.mode === 'paint') {
      if (pt.row < 0 || pt.row >= rows() || pt.beat < 0 || pt.beat >= total()) return;
      const s = snap(pt.beat);
      // Fill every cell between the last one and this one, so fast drags don't skip
      const from = drag.last.row === pt.row ? drag.last.s : s;
      const lo = Math.min(from, s);
      const hi = Math.max(from, s);
      for (let x = lo; x <= hi + 1e-6; x += ui.grid) {
        const cell = Math.round(x / ui.grid) * ui.grid;
        const key = `${pt.pitch}:${cell}`;
        if (drag.cells.has(key)) continue;
        drag.cells.add(key);
        const hit = t.notes.find(n => n.p === pt.pitch && Math.abs(n.s - cell) < 1e-6);
        if (drag.adding && !hit) t.notes.push({ p: pt.pitch, s: cell, d: ui.grid, v: 0.9 });
        if (!drag.adding && hit) t.notes = t.notes.filter(n => n !== hit);
      }
      drag.last = { row: pt.row, s };
      drawEditor();
      return;
    }
    const n = drag.n;
    if (drag.mode === 'draw') {
      n.d = Math.max(ui.grid, Math.ceil((pt.beat - drag.s0) / ui.grid - 1e-6) * ui.grid);
    } else if (drag.mode === 'resize') {
      n.d = Math.max(ui.grid, Math.round((drag.d0 + pt.beat - drag.b0) / ui.grid) * ui.grid);
    } else {
      const ns = Math.max(0, Math.min(total() - n.d, Math.round((drag.s0 + pt.beat - drag.b0) / ui.grid) * ui.grid));
      const np = Math.max(LOW, Math.min(HIGH, drag.p0 - (pt.row - drag.row0)));
      if (np !== n.p) preview(t, np);
      n.s = ns;
      n.p = np;
    }
    drawEditor();
  }
  function prUp() {
    if (!drag) return;
    drag = null;
    changed();
  }
  function prDouble(e) {
    const t = selTrack();
    if (!t || t.type === 'drums') return;
    const hit = noteAt(prPoint(e));
    if (!hit) return;
    t.notes = t.notes.filter(n => n !== hit);
    ui.note = null;
    changed();
  }

  // ---------- "Play keys" view: on-screen keyboard or drum pads ----------
  function buildKeys() {
    const box = $('.d-keys');
    const t = selTrack();
    box.innerHTML = '';
    if (!t) return;
    if (t.type === 'drums') {
      box.className = 'd-keys d-pads';
      DRUMS.forEach((d, i) => {
        const b = document.createElement('button');
        b.className = 'd-pad';
        b.dataset.midi = 60 + i;
        b.innerHTML = `<span>${d.name}</span><small>${'AWSEDFTGY'[i]}</small>`;
        bindKey(b, 60 + i);
        box.appendChild(b);
      });
      return;
    }
    box.className = 'd-keys d-piano';
    const base = 48 + 12 * ui.oct;
    const keys = document.createElement('div');
    keys.className = 'd-kb';
    const BLACK = [1, 3, 6, 8, 10];
    let whites = 0;
    for (let m = base; m <= base + 24; m++) if (!BLACK.includes(m % 12)) whites++;
    const w = 100 / whites;
    let wi = 0;
    for (let m = base; m <= base + 24; m++) {
      const black = BLACK.includes(m % 12);
      const k = document.createElement('div');
      k.className = 'd-k ' + (black ? 'b' : 'w');
      k.dataset.midi = m;
      if (black) { k.style.left = (wi * w - w * 0.3) + '%'; k.style.width = (w * 0.6) + '%'; }
      else { k.style.left = (wi * w) + '%'; k.style.width = w + '%'; wi++; k.innerHTML = `<span>${solfaOf(m)}</span>${m % 12 === 0 ? `<small>${noteName(m)}</small>` : ''}`; }
      bindKey(k, m);
      keys.appendChild(k);
    }
    const oct = document.createElement('div');
    oct.className = 'd-octs';
    oct.innerHTML = `<button class="d-btn" data-o="-1" aria-label="Octave down">−</button><span>Octave ${4 + ui.oct - 1}–${4 + ui.oct + 1}</span><button class="d-btn" data-o="1" aria-label="Octave up">+</button>`;
    oct.addEventListener('click', e => { const o = e.target.dataset.o; if (o) { ui.oct = Math.max(-2, Math.min(2, ui.oct + +o)); buildKeys(); } });
    box.appendChild(oct);
    box.appendChild(keys);
  }
  function bindKey(el, midi) {
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); liveOn(midi, 0.8); });
    ['pointerup', 'pointercancel'].forEach(t => el.addEventListener(t, () => liveOff(midi)));
  }
  function flashKey(midi, on) {
    if (!root) return;
    root.querySelectorAll(`.d-keys [data-midi="${midi}"]`).forEach(k => k.classList.toggle('on', on));
  }

  // ---------- Confirm box (inside the studio, so full screen stays on) ----------
  function ask(text, okLabel) {
    const dlg = $('.d-ask');
    $('.d-ask-text').textContent = text;
    dlg.querySelector('[value="yes"]').textContent = okLabel || 'OK';
    return new Promise(resolve => {
      const done = v => { dlg.close(); dlg.onclick = null; dlg.oncancel = null; resolve(v); };
      dlg.onclick = e => { const b = e.target.closest('button[value]'); if (b) done(b.value === 'yes'); };
      dlg.oncancel = e => { e.preventDefault(); done(false); };
      dlg.showModal();
      dlg.querySelector('[value="no"]').focus();
    });
  }

  // ---------- Saving ----------
  async function saveProject() {
    try { localStorage.setItem(STORE, snapshot()); } catch (e) { /* storage off */ }
    const db = typeof Auth !== 'undefined' ? Auth.client : null;
    if (!db || !Auth.user) { status('Saved on this device. Sign in to keep projects in your account.'); return; }
    status('Saving to your account…');
    const row = { name: P.name, data: JSON.parse(snapshot()) };
    const q = P.cloudId
      ? db.from('projects').update(row).eq('id', P.cloudId).select('id').single()
      : db.from('projects').insert(row).select('id').single();
    const { data, error } = await q;
    if (error) { status("Couldn't save to your account: " + error.message); return; }
    P.cloudId = data.id;
    try { localStorage.setItem(STORE, snapshot()); } catch (e) { /* storage off */ }
    status(`Saved "${P.name}" to your account.`);
    window.dispatchEvent(new CustomEvent('app:activity', { detail: { action: 'saved', detail: { title: P.name, kind: 'studio' } } }));
  }

  async function openDialog() {
    const dlg = $('.d-projects');
    const list = $('.d-list');
    const db = typeof Auth !== 'undefined' ? Auth.client : null;
    if (!db || !Auth.user) { list.innerHTML = '<li class="d-empty">Sign in to see projects saved to your account. Your latest song on this device opens automatically.</li>'; dlg.showModal(); return; }
    list.innerHTML = '<li class="d-empty">Loading…</li>';
    dlg.showModal();
    const { data, error } = await db.from('projects').select('id,name,updated_at').order('updated_at', { ascending: false });
    if (error) { list.innerHTML = `<li class="d-empty">Couldn't load: ${error.message}</li>`; return; }
    if (!data.length) { list.innerHTML = '<li class="d-empty">No saved projects yet. Press Save to keep this one.</li>'; return; }
    list.innerHTML = data.map(p => `<li><button class="d-proj" data-id="${p.id}"><b></b><small>${new Date(p.updated_at).toLocaleString()}</small></button><button class="d-x" data-del="${p.id}" aria-label="Delete project">✕</button></li>`).join('');
    list.querySelectorAll('.d-proj').forEach((b, i) => { b.querySelector('b').textContent = data[i].name; });
    list.onclick = async e => {
      const openId = e.target.closest('[data-id]');
      const delId = e.target.closest('[data-del]');
      if (openId) {
        const { data: row, error: err } = await db.from('projects').select('id,data').eq('id', openId.dataset.id).single();
        if (err) { status("Couldn't open: " + err.message); return; }
        stop();
        P = tidy(row.data);
        P.cloudId = row.id;
        ui.track = P.tracks[0] ? P.tracks[0].id : null;
        undoStack = [];
        redoStack = [];
        dlg.close();
        changed(true);
        status(`Opened "${P.name}".`);
      } else if (delId) {
        if (!(await ask('Delete this project from your account? This cannot be undone.', 'Delete project'))) return;
        const { error: err } = await db.from('projects').delete().eq('id', delId.dataset.del);
        if (err) { status("Couldn't delete: " + err.message); return; }
        if (P.cloudId === delId.dataset.del) P.cloudId = null;
        delId.closest('li').remove();
      }
    };
  }

  // ---------- Screen refresh ----------
  let statusTimer = 0;
  function status(text) {
    if (!root) return;
    const el = $('.d-status');
    el.textContent = text || '';
    clearTimeout(statusTimer);
    if (text) statusTimer = setTimeout(() => { el.textContent = ''; }, 5000);
  }
  function refreshButtons() {
    if (!root) return;
    const set = (sel, on) => { const b = $(sel); if (b) b.classList.toggle('on', !!on); };
    $('.d-play').textContent = st.playing ? '❚❚' : '▶';
    $('.d-play').setAttribute('aria-label', st.playing ? 'Pause' : 'Play');
    set('.d-rec', st.recording);
    set('[data-act="loop"]', P.loop.on);
    set('[data-act="metro"]', P.metro);
    set('[data-act="quant"]', P.quantize);
    $('[data-act="undo"]').disabled = !undoStack.length;
    $('[data-act="redo"]').disabled = !redoStack.length;
  }
  function fillFields() {
    const v = (k, val) => { const el = $(`[data-set="${k}"]`); if (el && document.activeElement !== el) el.value = val; };
    v('bpm', P.bpm);
    v('time', `${P.time.num}/${P.time.den}`);
    v('key', P.key);
    v('bars', P.bars);
    v('name', P.name);
    v('loopStart', P.loop.start);
    v('loopEnd', P.loop.end);
    v('grid', String(ui.grid));
    v('len', String(ui.len));
  }
  function renderAll() {
    if (!root) return;
    fillFields();
    renderHeads();
    layoutArranger();
    renderEditorShell();
    refreshButtons();
  }

  // ---------- Opening, closing and keys ----------
  function open(container) {
    if (!root) mount(container);
    if (!P) {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { saved = null; }
      if (saved && saved.tracks) { P = tidy(saved); ui.track = P.tracks[0] ? P.tracks[0].id : null; } else newProject();
    }
    connectMidi();
    requestAnimationFrame(renderAll);
  }
  function close() { if (P) stop(); }

  const COMPUTER_KEYS = 'awsedftgyhujkolp;';
  function handleKey(e, down) {
    if (!root || e.target.matches('input, select, textarea')) return false;
    if (down && e.code === 'Space') { e.preventDefault(); st.playing ? pause() : play(); return true; }
    if (down && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return true; }
    if (down && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return true; }
    if (down && (e.key === 'Delete' || e.key === 'Backspace') && ui.clip) {
      const t = selTrack();
      if (t && t.type === 'audio') { pushUndo(); t.clips = t.clips.filter(c => c !== ui.clip); ui.clip = null; changed(); return true; }
    }
    if (down && (e.key === 'Delete' || e.key === 'Backspace') && ui.note) {
      const t = selTrack();
      pushUndo();
      t.notes = t.notes.filter(n => n !== ui.note);
      ui.note = null;
      changed();
      return true;
    }
    if (down && e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) { record(); return true; }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const ch = e.key.toLowerCase();
    if (down && (ch === 'z' || ch === 'x')) { ui.oct = Math.max(-2, Math.min(2, ui.oct + (ch === 'x' ? 1 : -1))); if (ui.view === 'keys') buildKeys(); status(`Keyboard octave ${4 + ui.oct}`); return true; }
    const i = COMPUTER_KEYS.indexOf(ch);
    if (i < 0) return false;
    e.preventDefault();
    const t = selTrack();
    const midi = t && t.type === 'drums' ? 60 + i : 60 + 12 * ui.oct + i;
    if (down) { if (!e.repeat) liveOn(midi, 0.8); } else liveOff(midi);
    return true;
  }

  return { open, close, handleKey, mount };
})();
