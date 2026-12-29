// Staff/pitch -> tonic solfa conversion helpers
const Reverse = (() => {
  const LETTERS = Solfa.LETTERS;
  const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const NAMES = {
    '0': ['d', 'r', 'm', 'f', 's', 'l', 't'],
    '1': ['de', 're', null, 'fe', 'se', 'le', null],
    '-1': [null, 'ra', 'ma', null, 'sa', 'la', 'ta']
  };
  const PC_SYL = ['d', 'de', 'r', 'ma', 'm', 'f', 'fe', 's', 'se', 'l', 'ta', 't'];

  const mod12 = n => ((n % 12) + 12) % 12;
  const dohMidi = (key, dohOct) => (dohOct + 1) * 12 + LETTER_PC[key.letter] + key.acc;

  // Accidental of each letter in the key signature, e.g. G major -> { F: 1, others: 0 }
  function keyAccidentals(key) {
    const map = {};
    for (let d = 0; d < 7; d++) {
      const p = Solfa.pitch({ degree: d, shift: 0, octave: 0 }, key, 4);
      map[p.letter] = p.acc;
    }
    return map;
  }

  function spell(midi, letter, acc) {
    const octave = Math.round((midi - acc - LETTER_PC[letter]) / 12) - 1;
    return { midi, letter, acc, octave };
  }

  // MIDI number -> staff spelling that suits the key
  function spellMidi(midi, key) {
    const pc = mod12(midi);
    for (let d = 0; d < 7; d++) {
      const p = Solfa.pitch({ degree: d, shift: 0, octave: 0 }, key, 4);
      if (mod12(p.midi) === pc) return spell(midi, p.letter, p.acc);
    }
    const flats = key.acc < 0 || key.letter === 'F';
    const SH = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
    const FL = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];
    const [l, a] = (flats ? FL : SH)[pc];
    return spell(midi, l, a);
  }

  // Spelled note -> solfa syllable with octave marks (d' up, d_ down)
  function toSolfa(n, key, dohOct) {
    const deg = (LETTERS.indexOf(n.letter) - key.letterIdx + 7) % 7;
    const base = Solfa.pitch({ degree: deg, shift: 0, octave: 0 }, key, dohOct);
    const shift = n.acc - base.acc;
    let syl = NAMES[String(shift)] && NAMES[String(shift)][deg];
    let rel;
    if (syl) {
      rel = Math.round((n.midi - base.midi - shift) / 12);
    } else {
      const semis = n.midi - dohMidi(key, dohOct);
      syl = PC_SYL[mod12(semis)];
      rel = Math.floor(semis / 12);
    }
    return syl + (rel > 0 ? "'".repeat(rel) : '_'.repeat(-rel));
  }

  // Notes [{type, syl, dur}] -> Curwen solfa text
  function toText(events, beatsPerBar) {
    const slots = [];
    events.forEach(ev => {
      const n = Math.round(ev.dur * 4);
      for (let i = 0; i < n; i++) {
        if (ev.type === 'rest') slots.push({ kind: 'rest' });
        else slots.push(i === 0 ? { kind: 'start', tok: ev.syl } : { kind: 'hold' });
      }
    });
    if (!slots.length) return '';

    const perBar = beatsPerBar * 4;
    const bars = [];
    for (let b = 0; b < slots.length; b += perBar) {
      const barSlots = slots.slice(b, b + perBar);
      const beats = [];
      for (let k = 0; k < barSlots.length; k += 4) beats.push(beatText(barSlots.slice(k, k + 4)));
      bars.push(beats.join(' : '));
    }
    return '| ' + bars.join(' | ') + ' ||';
  }

  const tok = s => (s.kind === 'start' ? s.tok : s.kind === 'hold' ? '-' : '');

  function beatText(s) {
    while (s.length < 4) s.push({ kind: 'rest' });
    const a = i => s[i].kind === 'hold' || (s[i].kind === 'rest' && s[i - 1].kind === 'rest');
    if (a(1) && a(2) && a(3)) return tok(s[0]);
    if (a(1) && a(3)) return `${tok(s[0])} . ${tok(s[2])}`;
    if (a(1) && a(2)) return `${tok(s[0])} .,${tok(s[3])}`;
    return `${tok(s[0])} , ${tok(s[1])} . ${tok(s[2])} , ${tok(s[3])}`;
  }

  return { keyAccidentals, spellMidi, toSolfa, toText, LETTER_PC };
})();
