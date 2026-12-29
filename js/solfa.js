// Tonic solfa: music theory helpers, the score model, a reader (text -> score)
// and a writer (score -> text).
//
// Score model
//   score = { title, key, mode, time:{num,den}, parts:[part] }
//   part  = { name, clef: 'treble'|'treble8'|'bass', measures:[measure] }
//   measure = { key, time, keyChange, timeChange, events:[event] }
//   event = { type:'note'|'rest', dur (in quarter notes), tiedFrom,
//             syl, degree, shift, so (solfa octave), label, lyric, src:[start,end],
//             midi, letter, acc, octave (staff octave), key }
//
// Text format
//   Title: Abide with me        Key: G   (or Doh is G / Key: E minor)
//   Time: 6/8                   Mode: minor
//   S: | d : r . m | f : - |    (part lines: S:, A:, T:, B:, or any name)
//   w: Glo-ry to God            (lyrics for the line above; _ skips a note)
//   Lines with no part name belong to a single melody.
const Solfa = (() => {
  const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const MAJOR = [0, 2, 4, 5, 7, 9, 11];

  // syllable -> [scale degree 0-6, chromatic shift]
  const SYL = {
    d: [0, 0], r: [1, 0], m: [2, 0], f: [3, 0], s: [4, 0], l: [5, 0], t: [6, 0],
    de: [0, 1], di: [0, 1], re: [1, 1], ri: [1, 1], fe: [3, 1], fi: [3, 1], ba: [3, 1],
    se: [4, 1], si: [4, 1], le: [5, 1], li: [5, 1],
    ra: [1, -1], ma: [2, -1], sa: [4, -1], la: [5, -1], ta: [6, -1]
  };
  const UP = { "'": 1, '’': 1, '¹': 1, '²': 2 };
  const DOWN = { '_': 1, '₁': 1, '₂': 2, ',': 0 };

  // ---------- Theory helpers ----------
  function parseKey(key) {
    const letter = key[0].toUpperCase();
    const mod = key.slice(1);
    const acc = mod === '#' ? 1 : mod === 'b' ? -1 : 0;
    return { letter, letterIdx: LETTERS.indexOf(letter), acc, name: key };
  }

  function accStr(acc) {
    return { '-2': 'bb', '-1': 'b', '0': '', '1': '#', '2': '##' }[String(acc)] || '';
  }

  function parseNote(tok) {
    const m = tok.match(/^([a-z]{1,2})(['’¹²_₁₂]*)$/i);
    if (!m) return null;
    const syl = m[1].toLowerCase();
    if (!SYL[syl]) return null;
    let octave = 0;
    for (const ch of m[2]) octave += UP[ch] || -(DOWN[ch] || 0);
    const [degree, shift] = SYL[syl];
    return { syl, degree, shift, octave };
  }

  // Solfa note {degree, shift, octave} in a key -> MIDI number and staff spelling
  function pitch(n, key, dohOct) {
    const dohMidi = (dohOct + 1) * 12 + LETTER_PC[key.letter] + key.acc;
    const midi = dohMidi + MAJOR[n.degree] + n.shift + 12 * n.octave;
    const steps = key.letterIdx + n.degree;
    const letter = LETTERS[steps % 7];
    const letterOct = dohOct + n.octave + Math.floor(steps / 7);
    const natural = (letterOct + 1) * 12 + LETTER_PC[letter];
    return { midi, letter, acc: midi - natural, octave: letterOct };
  }

  // "G", "Bb", "doh is G", "E minor", "Em" -> { doh: 'G', mode }
  function parseKeyName(v) {
    const m = String(v).trim().match(/([A-Ga-g])\s*([#b♯♭]?)\s*(m(?:in(?:or)?)?|maj(?:or)?)?\b/);
    if (!m) return null;
    const letter = m[1].toUpperCase();
    const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
    const minor = !!m[3] && /^m(in)?/i.test(m[3]) && !/^maj/i.test(m[3]);
    if (!minor) return { doh: letter + accStr(acc), mode: null };
    // minor tonic -> relative major doh (up a minor third)
    const li = (LETTERS.indexOf(letter) + 2) % 7;
    const dl = LETTERS[li];
    let a = (LETTER_PC[letter] + acc + 3 - LETTER_PC[dl]) % 12;
    if (a > 6) a -= 12;
    if (a < -6) a += 12;
    return { doh: dl + accStr(a), mode: 'minor' };
  }

  function parseTime(v) {
    const s = String(v).trim();
    if (/^c$/i.test(s)) return { num: 4, den: 4 };
    if (/^c\|$/i.test(s)) return { num: 2, den: 2 };
    const m = s.match(/(\d+)\s*\/\s*(\d+)/);
    return m ? { num: +m[1], den: +m[2] } : null;
  }

  const timeStr = t => `${t.num}/${t.den}`;
  const measureQuarters = t => (t.num * 4) / t.den;
  const isCompound = t => t.den === 8 && t.num % 3 === 0 && t.num > 3;
  // Quarter notes per counted beat (for tempo): dotted quarter in 6/8, quarter in 4/4
  const beatQuarters = t => (isCompound(t) ? 1.5 : 4 / t.den);
  // Name of the minor key whose lah is the doh key's sixth degree
  function relativeMinor(doh) {
    const k = parseKey(doh);
    const p = pitch({ degree: 5, shift: 0, octave: 0 }, k, 4);
    return p.letter + accStr(p.acc);
  }

  // ---------- Reader ----------
  function splitOff(str, base, seps) {
    const out = [];
    let start = 0;
    for (let i = 0; i <= str.length; i++) {
      if (i === str.length || seps.includes(str[i])) {
        out.push({ t: str.slice(start, i), o: base + start });
        start = i + 1;
      }
    }
    return out;
  }

  function slotsOf(p) {
    const i = p.t.indexOf('.,');
    if (i >= 0) return [{ t: p.t.slice(0, i), o: p.o, f: 0.75 }, { t: p.t.slice(i + 2), o: p.o + i + 2, f: 0.25 }];
    const out = [];
    const halves = splitOff(p.t, p.o, '.');
    halves.forEach(h => {
      const qs = splitOff(h.t, h.o, ',');
      qs.forEach(q => out.push({ t: q.t, o: q.o, f: 1 / halves.length / qs.length }));
    });
    return out;
  }

  const DIRECTIVE = /^\s*(title|key|doh(?:\s*is)?|time|mode)\s*[:=]?\s*(.+?)\s*$/i;
  const LYRIC = /^\s*(?:w|words|lyrics)\s*:\s?(.*)$/i;
  const PART_BAR = /^\s*([A-Za-z][\w ]{0,15}?)\s*:\s*(?=\|)/;
  const PART_VOICE = /^\s*(S|A|T|B|Soprano|Alto|Tenor|Bass|Melody)\s*:\s*/; // capital letter, so "s : m" stays music
  const PART = { test: l => PART_BAR.test(l) || PART_VOICE.test(l), match: l => l.match(PART_BAR) || l.match(PART_VOICE) };

  // defaults: { key, mode, time:{num,den}, dohOct }
  // kind: 'solfa' (d r m), 'letters' (C4 D4) or 'numbers' (1 2 3); all share the rhythm marks
  function parse(text, defaults, kind = 'solfa') {
    const errors = [];
    const headers = {};
    const state = { key: defaults.key, time: { ...defaults.time } };
    const score = { title: '', key: defaults.key, mode: defaults.mode || 'major', time: { ...defaults.time }, parts: [] };
    const parts = new Map();
    let started = false;
    let lastLine = null;

    const getPart = name => {
      if (!parts.has(name)) {
        const p = { name, measures: [], last: null };
        parts.set(name, p);
        score.parts.push(p);
      }
      return parts.get(name);
    };

    const lines = text.replace(/\r/g, '').split('\n');
    let lineStart = 0;
    lines.forEach((line, ln) => {
      const base = lineStart;
      lineStart += line.length + 1;
      if (!line.trim()) return;

      const lyr = line.match(LYRIC);
      if (lyr) {
        if (!lastLine) { errors.push(`Line ${ln + 1}: words need a line of notes above them`); return; }
        attachLyrics(lastLine.heads, lyr[1]);
        return;
      }

      const dir = !PART.test(line) && line.match(DIRECTIVE);
      if (dir && !/[|]/.test(line)) {
        const kind = dir[1].toLowerCase();
        const val = dir[2];
        if (kind === 'title') { score.title = val; headers.title = val; return; }
        if (kind === 'mode') {
          const minor = /min|lah/i.test(val);
          if (!started) { score.mode = minor ? 'minor' : 'major'; headers.mode = score.mode; }
          return;
        }
        if (kind === 'time') {
          const t = parseTime(val);
          if (!t) { errors.push(`Line ${ln + 1}: "${val}" is not a time like 4/4 or 6/8`); return; }
          state.time = t;
          if (!started) { score.time = { ...t }; headers.time = t; }
          return;
        }
        const k = parseKeyName(val);
        if (!k) { errors.push(`Line ${ln + 1}: "${val}" is not a key like G, Bb or E minor`); return; }
        state.key = k.doh;
        if (!started) {
          score.key = k.doh;
          headers.key = k.doh;
          if (k.mode) { score.mode = k.mode; headers.mode = k.mode; }
        }
        return;
      }

      let name = 'Melody';
      let content = line;
      let cBase = base;
      const pm = PART.match(line);
      if (pm) {
        name = pm[1].trim();
        content = line.slice(pm[0].length);
        cBase = base + pm[0].length;
      } else if (!/[|:]/.test(line)) {
        errors.push(`Line ${ln + 1} was not understood. Bars need | and beats need :`);
        return;
      }
      started = true;
      const part = getPart(name);
      lastLine = { heads: [] };
      parseMusic(part, content, cBase, state, lastLine.heads, errors, kind);
    });

    score.parts.forEach(p => { delete p.last; p.clef = chooseClef(p); });
    // Bar length check (first and last bars may be short)
    score.parts.forEach(p => p.measures.forEach((m, i) => {
      const total = m.events.reduce((s, e) => s + e.dur, 0);
      const want = measureQuarters(m.time);
      if (Math.abs(total - want) > 1e-6 && i !== 0 && i !== p.measures.length - 1) {
        const label = score.parts.length > 1 ? `${p.name} bar ${i + 1}` : `Bar ${i + 1}`;
        errors.push(`${label} is ${+(total / (4 / m.time.den)).toFixed(2)} pulses long; ${timeStr(m.time)} needs ${m.time.num}`);
      }
    }));
    if (score.parts.length) computePitches(score, defaults.dohOct);
    return { score, errors, headers };
  }

  function parseMusic(part, str, base, state, heads, errors, kind) {
    splitOff(str, base, '|').forEach(seg => {
      if (!seg.t.trim()) return;
      const prev = part.measures[part.measures.length - 1];
      const measure = {
        key: state.key,
        time: { ...state.time },
        keyChange: !!prev && prev.key !== state.key,
        timeChange: !!prev && timeStr(prev.time) !== timeStr(state.time),
        events: []
      };
      part.measures.push(measure);
      const bi = part.measures.length;

      const pulses = splitOff(seg.t, seg.o, ':!');
      const T = state.time;
      let pulseQ = 4 / T.den;
      if (isCompound(T) && pulses.length === T.num / 3) pulseQ *= 3; // written in dotted beats

      pulses.forEach(p => slotsOf(p).forEach(s => {
        const raw = s.t;
        const tok = raw.trim();
        const start = s.o + (raw.length - raw.trimStart().length);
        const dur = s.f * pulseQ;
        const rest = () => {
          const r = { type: 'rest', dur, tiedFrom: false };
          measure.events.push(r);
          part.last = r;
          r._m = measure;
          return r;
        };

        if (tok === '-' || tok === '–') {
          const last = part.last;
          if (!last) return rest();
          if (last._m === measure) { last.dur += dur; return; }
          const c = { ...last, dur, tiedFrom: last.type === 'note', lyric: undefined, src: null, _m: measure };
          measure.events.push(c);
          part.last = c;
          return;
        }
        if (tok === '') return rest();

        const n = readToken(tok, kind, part);
        if (!n) {
          errors.push(`${part.name === 'Melody' ? 'Bar' : part.name + ' bar'} ${bi}: "${tok}" is not ${NOUN[kind]}`);
          const r = rest();
          r.badToken = true;
          r.src = [start, start + tok.length];
          return;
        }
        const ev = {
          type: 'note', ...n,
          label: tok, dur, tiedFrom: false, key: state.key, src: [start, start + tok.length], _m: measure
        };
        measure.events.push(ev);
        heads.push(ev);
        part.last = ev;
      }));
    });
  }

  const NOUN = { solfa: 'a solfa note', letters: 'a letter name like C4 or F#4', numbers: 'a number note like 1, #4 or 5\'' };

  // One note token -> its fields. Solfa and numbers give scale degrees; letters give a spelling.
  function readToken(tok, kind, part) {
    if (kind === 'letters') {
      const m = tok.match(/^([A-Ga-g])(##|bb|#|b|♯|♭)?(-?\d)?$/);
      if (!m) return null;
      const acc = !m[2] ? 0 : /^(#|♯)$/.test(m[2]) ? 1 : m[2] === '##' ? 2 : m[2] === 'bb' ? -2 : -1;
      const octave = m[3] != null ? +m[3] : (part.lastOct != null ? part.lastOct : 4);
      part.lastOct = octave;
      return { letter: m[1].toUpperCase(), acc, octave, spelled: true };
    }
    if (kind === 'numbers') {
      const m = tok.match(/^([#b♯♭]?)([1-7])(['’¹²_₁₂]*)$/);
      if (!m) return null;
      let so = 0;
      for (const ch of m[3]) so += UP[ch] || -(DOWN[ch] || 0);
      const shift = !m[1] ? 0 : /^(#|♯)$/.test(m[1]) ? 1 : -1;
      return { degree: +m[2] - 1, shift, so };
    }
    const n = parseNote(tok);
    return n ? { syl: n.syl, degree: n.degree, shift: n.shift, so: n.octave } : null;
  }

  // Spelled note (letter, acc, midi) in a key -> solfa syllable, degree, shift, octave mark
  const SYL_NAMES = {
    '0': ['d', 'r', 'm', 'f', 's', 'l', 't'],
    '1': ['de', 're', null, 'fe', 'se', 'le', null],
    '-1': [null, 'ra', 'ma', null, 'sa', 'la', 'ta']
  };
  const PC_SOLFA = [['d', 0, 0], ['de', 0, 1], ['r', 1, 0], ['ma', 2, -1], ['m', 2, 0], ['f', 3, 0],
    ['fe', 3, 1], ['s', 4, 0], ['se', 4, 1], ['l', 5, 0], ['ta', 6, -1], ['t', 6, 0]];
  function solfaOf(n, key, dohOct) {
    const deg = (LETTERS.indexOf(n.letter) - key.letterIdx + 7) % 7;
    const base = pitch({ degree: deg, shift: 0, octave: 0 }, key, dohOct);
    const shift = n.acc - base.acc;
    const syl = SYL_NAMES[String(shift)] && SYL_NAMES[String(shift)][deg];
    if (syl) return { syl, degree: deg, shift, so: Math.round((n.midi - base.midi - shift) / 12) };
    const doh = pitch({ degree: 0, shift: 0, octave: 0 }, key, dohOct).midi;
    const semis = n.midi - doh;
    const [s2, d2, sh2] = PC_SOLFA[((semis % 12) + 12) % 12];
    return { syl: s2, degree: d2, shift: sh2, so: Math.round((semis - MAJOR[d2] - sh2) / 12) };
  }

  function attachLyrics(heads, text) {
    const syll = [];
    text.trim().split(/\s+/).filter(Boolean).forEach(w => {
      if (w === '_' || w === '*') { syll.push(null); return; }
      const pieces = w.split(/(?<=-)/); // keep the hyphen on the first syllable
      pieces.forEach(p => syll.push(p));
    });
    syll.forEach((s, i) => { if (heads[i] && s) heads[i].lyric = s; });
  }

  function chooseClef(part) {
    if (/^b/i.test(part.name)) return 'bass';
    if (/^t/i.test(part.name)) return 'treble8';
    return 'treble';
  }

  function computePitches(score, dohOct) {
    score.parts.forEach(part => {
      const notes = [];
      part.measures.forEach(m => m.events.forEach(ev => {
        delete ev._m;
        if (ev.type !== 'note') return;
        const key = parseKey(ev.key);
        if (ev.spelled) {
          ev.midi = (ev.octave + 1) * 12 + LETTER_PC[ev.letter] + ev.acc;
          Object.assign(ev, solfaOf(ev, key, dohOct));
        } else {
          Object.assign(ev, pitch({ degree: ev.degree, shift: ev.shift, octave: ev.so }, key, dohOct));
          if (!ev.syl) ev.syl = SYL_NAMES[String(ev.shift)][ev.degree] || PC_SOLFA[((MAJOR[ev.degree] + ev.shift) % 12 + 12) % 12][0];
        }
        ev.label = ev.syl + marks(ev.so);
        notes.push(ev.midi);
      }));
      // Unnamed parts: pick bass clef for low melodies
      if (part.clef === 'treble' && notes.length) {
        const avg = notes.reduce((a, b) => a + b, 0) / notes.length;
        if (avg < 55) part.clef = 'bass';
      }
    });
  }

  // ---------- Writer ----------
  const marks = so => (so > 0 ? "'".repeat(so) : '_'.repeat(-so));
  function tokenOf(ev, kind) {
    if (kind === 'letters' && ev.letter) return ev.letter + accStr(ev.acc) + ev.octave;
    if (kind === 'numbers' && ev.degree != null) return (ev.shift > 0 ? '#' : ev.shift < 0 ? 'b' : '') + (ev.degree + 1) + marks(ev.so || 0);
    return ev.syl ? ev.syl + marks(ev.so || 0) : ev.label;
  }

  function beatText(s) {
    while (s.length < 4) s.push({ kind: 'rest' });
    const tok = x => (x.kind === 'start' ? x.tok : x.kind === 'hold' ? '-' : '');
    const a = i => s[i].kind === 'hold' || (s[i].kind === 'rest' && s[i - 1].kind === 'rest');
    if (a(1) && a(2) && a(3)) return tok(s[0]);
    if (a(1) && a(3)) return `${tok(s[0])} . ${tok(s[2])}`;
    if (a(1) && a(2)) return `${tok(s[0])} .,${tok(s[3])}`;
    return `${tok(s[0])} , ${tok(s[1])} . ${tok(s[2])} , ${tok(s[3])}`;
  }

  function writeMeasure(m, kind) {
    const slotQ = 4 / m.time.den / 4;
    const slots = [];
    m.events.forEach(ev => {
      const n = Math.max(1, Math.round(ev.dur / slotQ));
      for (let i = 0; i < n; i++) {
        if (ev.type === 'rest') slots.push({ kind: 'rest' });
        else if (i === 0 && !ev.tiedFrom) slots.push({ kind: 'start', tok: tokenOf(ev, kind) });
        else slots.push({ kind: 'hold' });
      }
    });
    const beats = [];
    for (let k = 0; k < slots.length; k += 4) beats.push(beatText(slots.slice(k, k + 4)));
    return beats.join(' : ');
  }

  function lyricLine(events) {
    const words = [];
    let any = false;
    events.forEach(ev => {
      if (ev.type !== 'note' || ev.tiedFrom) return;
      const s = ev.lyric || '_';
      if (ev.lyric) any = true;
      if (ev.lyric && words.length && words[words.length - 1].endsWith('-')) words[words.length - 1] += s;
      else words.push(s);
    });
    while (words.length && words[words.length - 1] === '_') words.pop();
    return any ? 'w: ' + words.join(' ') : null;
  }

  function write(score, barsPerLine, kind = 'solfa') {
    const out = [];
    if (score.title) out.push(`Title: ${score.title}`);
    out.push(`Key: ${score.key}`);
    if (score.mode === 'minor') out.push('Mode: minor');
    out.push(`Time: ${timeStr(score.time)}`);
    const per = barsPerLine || (measureQuarters(score.time) > 4 ? 2 : 4);
    const multi = score.parts.length > 1;
    const n = Math.max(0, ...score.parts.map(p => p.measures.length));
    let a = 0;
    while (a < n) {
      let b = Math.min(n, a + per);
      for (let i = a + 1; i < b; i++) {
        const m = score.parts[0].measures[i];
        if (m && (m.keyChange || m.timeChange)) { b = i; break; }
      }
      const first = score.parts[0].measures[a];
      if (a > 0 && first) {
        if (first.keyChange) out.push(`Key: ${first.key}`);
        if (first.timeChange) out.push(`Time: ${timeStr(first.time)}`);
      }
      score.parts.forEach(p => {
        const ms = p.measures.slice(a, b);
        if (!ms.length) return;
        const prefix = multi ? `${p.name}: ` : '';
        out.push(`${prefix}| ${ms.map(m => writeMeasure(m, kind)).join(' | ')} ${b >= n ? '||' : '|'}`);
        const ly = lyricLine(ms.flatMap(m => m.events));
        if (ly) out.push(ly);
      });
      a = b;
    }
    return out.join('\n');
  }

  return {
    LETTERS, LETTER_PC, MAJOR,
    parse, write, solfaOf, parseKey, parseKeyName, parseTime, parseNote, pitch, accStr,
    timeStr, measureQuarters, beatQuarters, isCompound, relativeMinor
  };
})();

if (typeof module !== 'undefined') module.exports = Solfa;
