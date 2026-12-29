// Playback: 128 General MIDI instruments (Tone.js samplers) + a singing solfa voice
const Player = (() => {
  const SALAMANDER = 'salamander';

  const GM = [
    'acoustic_grand_piano', 'bright_acoustic_piano', 'electric_grand_piano', 'honkytonk_piano', 'electric_piano_1', 'electric_piano_2', 'harpsichord', 'clavinet',
    'celesta', 'glockenspiel', 'music_box', 'vibraphone', 'marimba', 'xylophone', 'tubular_bells', 'dulcimer',
    'drawbar_organ', 'percussive_organ', 'rock_organ', 'church_organ', 'reed_organ', 'accordion', 'harmonica', 'tango_accordion',
    'acoustic_guitar_nylon', 'acoustic_guitar_steel', 'electric_guitar_jazz', 'electric_guitar_clean', 'electric_guitar_muted', 'overdriven_guitar', 'distortion_guitar', 'guitar_harmonics',
    'acoustic_bass', 'electric_bass_finger', 'electric_bass_pick', 'fretless_bass', 'slap_bass_1', 'slap_bass_2', 'synth_bass_1', 'synth_bass_2',
    'violin', 'viola', 'cello', 'contrabass', 'tremolo_strings', 'pizzicato_strings', 'orchestral_harp', 'timpani',
    'string_ensemble_1', 'string_ensemble_2', 'synth_strings_1', 'synth_strings_2', 'choir_aahs', 'voice_oohs', 'synth_choir', 'orchestra_hit',
    'trumpet', 'trombone', 'tuba', 'muted_trumpet', 'french_horn', 'brass_section', 'synth_brass_1', 'synth_brass_2',
    'soprano_sax', 'alto_sax', 'tenor_sax', 'baritone_sax', 'oboe', 'english_horn', 'bassoon', 'clarinet',
    'piccolo', 'flute', 'recorder', 'pan_flute', 'blown_bottle', 'shakuhachi', 'whistle', 'ocarina',
    'lead_1_square', 'lead_2_sawtooth', 'lead_3_calliope', 'lead_4_chiff', 'lead_5_charang', 'lead_6_voice', 'lead_7_fifths', 'lead_8_bass__lead',
    'pad_1_new_age', 'pad_2_warm', 'pad_3_polysynth', 'pad_4_choir', 'pad_5_bowed', 'pad_6_metallic', 'pad_7_halo', 'pad_8_sweep',
    'fx_1_rain', 'fx_2_soundtrack', 'fx_3_crystal', 'fx_4_atmosphere', 'fx_5_brightness', 'fx_6_goblins', 'fx_7_echoes', 'fx_8_scifi',
    'sitar', 'banjo', 'shamisen', 'koto', 'kalimba', 'bagpipe', 'fiddle', 'shanai',
    'tinkle_bell', 'agogo', 'steel_drums', 'woodblock', 'taiko_drum', 'melodic_tom', 'synth_drum', 'reverse_cymbal',
    'guitar_fret_noise', 'breath_noise', 'seashore', 'bird_tweet', 'telephone_ring', 'helicopter', 'applause', 'gunshot'
  ];
  const FAMILIES = ['Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble & choir', 'Brass',
    'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'World', 'Percussive', 'Sound effects'];

  const nice = n => n.replace(/__/g, ' ').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

  const INSTRUMENTS = FAMILIES.map((family, f) => ({
    family,
    items: GM.slice(f * 8, f * 8 + 8).map(v => ({ value: v, label: nice(v) }))
  }));
  INSTRUMENTS[0].items.unshift({ value: SALAMANDER, label: 'Grand Piano (best quality)' });

  const labelOf = v => (v === SALAMANDER ? 'Grand Piano' : nice(v));

  const cache = {};
  let current = SALAMANDER;
  let mode = 'instrument'; // 'instrument' | 'voice' | 'both'
  let active = null;
  let synth = null;

  function fallbackSynth() {
    if (!synth) {
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.8 }
      }).toDestination();
    }
    return synth;
  }

  // Where an instrument's recorded notes live
  function sampleConfig(name) {
    const urls = {};
    if (name === SALAMANDER) {
      for (let o = 1; o <= 7; o++) ['C', 'D#', 'F#', 'A'].forEach(n => { urls[n + o] = n.replace('#', 's') + o + '.mp3'; });
      return { urls, baseUrl: 'https://tonejs.github.io/audio/salamander/' };
    }
    for (let o = 1; o <= 7; o++) ['C', 'Eb', 'Gb', 'A'].forEach(n => { urls[n + o] = n + o + '.mp3'; });
    return { urls, baseUrl: `https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/${name}-mp3/` };
  }

  function loadInstrument(name) {
    if (typeof Tone === 'undefined') {
      return Promise.reject(new Error('The sound library (Tone.js) did not load. Check your internet connection and refresh.'));
    }
    if (cache[name]) return cache[name];
    cache[name] = new Promise(resolve => {
      let done = false;
      const finish = (inst, fallback) => { if (done) return; done = true; resolve({ inst, fallback }); };
      const { urls, baseUrl } = sampleConfig(name);
      try {
        const s = new Tone.Sampler({
          urls,
          baseUrl,
          release: 1,
          onload: () => finish(s, false),
          onerror: () => { s.dispose(); finish(fallbackSynth(), true); }
        }).toDestination();
        setTimeout(() => { if (!done) { s.dispose(); finish(fallbackSynth(), true); } }, 15000);
      } catch (e) {
        finish(fallbackSynth(), true);
      }
    });
    return cache[name];
  }

  function load() {
    const name = current;
    return loadInstrument(name).then(r => { if (name === current) active = r; return r.inst; });
  }

  // Singing voice lives in voice.js
  const Voice = SingingVoice;

  const sylOf = ev => ev.syl || (ev.label || '').replace(/['’_]/g, '');

  // input: a score ({ parts }) or a list of bars; bpm counts beats of beatQ quarter notes
  async function play(input, bpm, onDone, beatQ = 1) {
    await Tone.start();
    const inst = mode === 'voice' ? null : await load();
    stop();

    const spb = 60 / bpm / beatQ; // seconds per quarter note
    const lanes = input.parts ? input.parts.map(p => p.measures.map(m => m.events)) : [input];
    const notes = [];
    let t = 0;
    lanes.forEach(bars => {
      const lane = [];
      let pos = 0;
      bars.forEach(bar => bar.forEach(ev => {
        if (ev.type === 'note') {
          if (ev.tiedFrom && lane.length) {
            lane[lane.length - 1].dur += ev.dur;
            lane[lane.length - 1].evs.push(ev);
          } else {
            const prev = lane[lane.length - 1];
            const joined = prev && Math.abs(prev.start + prev.dur - pos) < 1e-6;
            lane.push({ midi: ev.midi, syl: sylOf(ev), start: pos, dur: ev.dur, prev: joined ? prev.midi : null, evs: [ev] });
          }
        }
        pos += ev.dur;
      }));
      t = Math.max(t, pos);
      notes.push(...lane);
    });

    notes.forEach(n => {
      Tone.Transport.schedule(time => {
        if (inst) inst.triggerAttackRelease(Tone.Frequency(n.midi, 'midi').toNote(), n.dur * spb, time);
        if (mode !== 'instrument' && n.syl) Voice.sing(n.syl, n.midi, time, n.dur * spb, n.prev);
        Tone.Draw.schedule(() => {
          n.els = n.evs.flatMap(elementsOf);
          n.els.forEach(el => el.classList.add('playing'));
          const first = n.els[0];
          if (first && first.scrollIntoView) first.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }, time);
        Tone.Draw.schedule(() => {
          (n.els || []).forEach(el => el.classList.remove('playing'));
        }, time + Math.max(0.05, n.dur * spb - 0.03));
      }, n.start * spb);
    });
    Tone.Transport.schedule(() => {
      Tone.Draw.schedule(() => { stop(); if (onDone) onDone(); }, Tone.now());
    }, t * spb + 0.5);

    Tone.Transport.start('+0.1');
  }

  // Page elements that show a note: staff note(s), letter name, piano key
  function elementsOf(ev) {
    const out = [];
    (ev._vf || []).forEach(sn => {
      let el = null;
      try { el = sn.getSVGElement ? sn.getSVGElement() : null; } catch (e) { el = null; }
      if (!el) el = document.getElementById('vf-' + sn.getAttribute('id'));
      if (el) out.push(el);
    });
    if (ev._lt) out.push(ev._lt);
    if (ev._lbl) out.push(ev._lbl);
    if (ev._sv) out.push(ev._sv);
    if (ev._sv2) out.push(ev._sv2);
    document.querySelectorAll(`.key[data-midi="${ev.midi}"]`).forEach(k => out.push(k));
    return out;
  }

  function clearHighlights() {
    document.querySelectorAll('.playing').forEach(el => el.classList.remove('playing'));
  }

  async function playNote(midi, syl) {
    await Tone.start();
    const time = Tone.now() + 0.02;
    if (mode !== 'voice') {
      const inst = await load();
      inst.triggerAttackRelease(Tone.Frequency(midi, 'midi').toNote(), 0.6, time);
    }
    if (mode !== 'instrument' && syl) Voice.sing(syl, midi, time, 0.6);
  }

  function stop() {
    if (typeof Tone === 'undefined') return;
    Tone.Transport.stop();
    Tone.Transport.cancel();
    if (active && active.inst) active.inst.releaseAll();
    Voice.stopAll();
    clearHighlights();
  }

  // Studio helpers: press and hold (piano, sax) and pluck (guitar), kept in order
  let queue = Promise.resolve();
  const enqueue = fn => { queue = queue.then(fn).catch(() => {}); };
  const noteOf = midi => Tone.Frequency(midi, 'midi').toNote();
  function attack(name, midi) {
    Tone.start();
    enqueue(async () => { const { inst } = await loadInstrument(name); inst.triggerAttack(noteOf(midi)); });
  }
  function release(name, midi) {
    enqueue(async () => { const { inst } = await loadInstrument(name); inst.triggerRelease(noteOf(midi)); });
  }
  function pluck(name, midi, seconds) {
    Tone.start();
    enqueue(async () => { const { inst } = await loadInstrument(name); inst.triggerAttackRelease(noteOf(midi), seconds); });
  }
  function preload(name) { return loadInstrument(name); }

  function setInstrument(name) { current = name; active = null; return load(); }
  function setMode(m) { mode = m; }

  return {
    play, stop, load, playNote, setInstrument, setMode, attack, release, pluck, preload,
    isFallback: () => !!(active && active.fallback),
    INSTRUMENTS, labelOf, sampleConfig
  };
})();
