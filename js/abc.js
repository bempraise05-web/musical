// ABC notation reader and writer (abcnotation.com standard, the parts used for songs and hymns).
// Reads: X: T: M: L: Q: K: V: w: fields, notes with ^ _ = accidentals and ' , octaves,
// durations (2, /2, 3/2), rests z x Z, ties -, broken rhythm > <, chords [CEG] (top note),
// tuplets (3, inline [K:] [M:] changes. Writes the same.
const ABC = (() => {
  const { LETTERS, LETTER_PC, MAJOR } = Solfa;
  const ACC_MARK = { '^^': 2, '^': 1, '=': 0, '_': -1, '__': -2 };
  const MARK_OF = { 2: '^^', 1: '^', 0: '=', '-1': '_', '-2': '__' };
  const MODE_DEG = { maj: 0, ion: 0, dor: 1, phr: 2, lyd: 3, mix: 4, min: 5, m: 5, aeo: 5, loc: 6 };

  function keySig(doh) {
    const k = Solfa.parseKey(doh);
    const map = {};
    for (let d = 0; d < 7; d++) {
      const p = Solfa.pitch({ degree: d, shift: 0, octave: 0 }, k, 4);
      map[p.letter] = p.acc;
    }
    return map;
  }

  // "G", "Em", "F#m", "Bb", "D dorian", "A minor" -> { doh, mode }
  function parseK(v) {
    const m = v.trim().match(/^([A-Ga-g])([#b]?)\s*([A-Za-z]*)/);
    if (!m) return null;
    const letter = m[1].toUpperCase();
    const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    const word = m[3].toLowerCase();
    let deg = 0;
    if (word) {
      const key = ['maj', 'ion', 'mix', 'min', 'aeo', 'dor', 'phr', 'lyd', 'loc'].find(k => word.startsWith(k)) || (word === 'm' ? 'm' : null);
      if (key) deg = MODE_DEG[key];
    }
    const li = (LETTERS.indexOf(letter) - deg + 7) % 7;
    const dl = LETTERS[li];
    let a = (LETTER_PC[letter] + acc - MAJOR[deg] - LETTER_PC[dl]) % 12;
    if (a > 6) a -= 12;
    if (a < -6) a += 12;
    return { doh: dl + Solfa.accStr(a), mode: deg === 5 ? 'minor' : 'major' };
  }

  function mult(a, sl, b) {
    let x = a ? +a : 1;
    if (sl) x /= b ? +b : Math.pow(2, sl.length);
    return x;
  }

  function lyricsTo(heads, text) {
    const syl = [];
    text.replace(/\|/g, ' ').trim().split(/\s+/).filter(Boolean).forEach(w => {
      if (w === '*' || w === '_') { syl.push(null); return; }
      w.split(/(?<=-)/).forEach(p => { if (p !== '-') syl.push(p.replace(/~/g, ' ').replace(/_/g, '')); });
    });
    syl.forEach((s, i) => { if (heads[i] && s) heads[i].lyric = s; });
  }

  // ---------- Reader ----------
  function parse(text, defaults) {
    const errors = [];
    const headers = {};
    const score = { title: '', key: defaults.key, mode: defaults.mode || 'major', time: { ...defaults.time }, parts: [] };
    const st = { key: defaults.key, time: { ...defaults.time }, L: null };
    const voices = new Map();
    let cur = null;
    let inBody = false;
    let lastHeads = null;

    const getVoice = (id, name) => {
      if (!voices.has(id)) {
        const v = { name: name || id, measures: [], open: null, barAcc: {}, tie: false, last: null, clefHint: null };
        voices.set(id, v);
        score.parts.push(v);
      }
      return voices.get(id);
    };
    const Lq = () => {
      const L = st.L || (st.time.num / st.time.den < 0.75 ? 1 / 16 : 1 / 8);
      return L * 4;
    };

    function field(letter, value) {
      const v = value.trim();
      switch (letter) {
        case 'T': if (!score.title) { score.title = v; headers.title = v; } break;
        case 'M': {
          const t = Solfa.parseTime(v);
          if (!t) break;
          st.time = t;
          if (!inBody) { score.time = { ...t }; headers.time = t; }
          break;
        }
        case 'L': { const m = v.match(/(\d+)\s*\/\s*(\d+)/); if (m) st.L = +m[1] / +m[2]; break; }
        case 'Q': { const m = v.match(/(\d+)\s*$/); if (m) headers.tempo = +m[1]; break; }
        case 'K': {
          const k = /^none/i.test(v) ? { doh: 'C', mode: 'major' } : parseK(v);
          if (!k) { if (v) errors.push(`K:${v} is not a key ABC understands`); break; }
          st.key = k.doh;
          if (!inBody) {
            score.key = k.doh; score.mode = k.mode;
            headers.key = k.doh; headers.mode = k.mode;
            inBody = true;
          }
          const cm = v.match(/clef\s*=\s*(\w+)/i);
          if (cm && cur) cur.clefHint = /bass/i.test(cm[1]) ? 'bass' : null;
          break;
        }
        case 'V': {
          const id = v.split(/\s+/)[0];
          if (!id) break;
          const nm = v.match(/(?:nm|name)\s*=\s*"([^"]*)"/i);
          cur = getVoice(id, /^\d+$/.test(id) && nm ? nm[1] : id);
          if (nm) cur.longName = nm[1];
          const cm = v.match(/clef\s*=\s*([\w-]+)/i);
          if (cm) cur.clefHint = /bass/i.test(cm[1]) ? 'bass' : /-8|8vb/.test(cm[1]) ? 'treble8' : 'treble';
          break;
        }
        default: break;
      }
    }

    function openMeasure(v) {
      if (v.open) return v.open;
      const prev = v.measures[v.measures.length - 1];
      v.open = {
        key: st.key, time: { ...st.time }, events: [],
        keyChange: !!prev && prev.key !== st.key,
        timeChange: !!prev && Solfa.timeStr(prev.time) !== Solfa.timeStr(st.time)
      };
      v.measures.push(v.open);
      return v.open;
    }
    function closeBar(v) { v.open = null; v.barAcc = {}; }
    function add(v, ev) { openMeasure(v).events.push(ev); v.last = ev; }

    function parseLine(v, line, base) {
      const heads = [];
      let i = 0;
      let broken = 1;
      let tup = null;
      let warned = false;
      const n = line.length;

      const applyDur = d => {
        let x = d * broken;
        broken = 1;
        if (tup) { x *= tup.f; if (--tup.left <= 0) tup = null; }
        return x;
      };

      const noteAt = j => line.slice(j).match(/^(\^\^|\^|__|_|=)?([A-Ga-g])([',]*)(\d*)(\/*)(\d*)/);
      const makeNote = (m, start, len, durMul) => {
        const L = m[2].toUpperCase();
        let oct = m[2] === L ? 4 : 5;
        for (const ch of m[3]) oct += ch === "'" ? 1 : -1;
        const pk = L + oct;
        let acc;
        if (m[1]) { acc = ACC_MARK[m[1]]; v.barAcc[pk] = acc; }
        else if (pk in v.barAcc) acc = v.barAcc[pk];
        else acc = keySig(st.key)[L];
        const midi = (oct + 1) * 12 + LETTER_PC[L] + acc;
        return {
          type: 'note', letter: L, acc, octave: oct, midi, spelled: true,
          dur: durMul * Lq(), key: st.key, tiedFrom: false, src: [base + start, base + start + len]
        };
      };
      const place = ev => {
        ev.dur = applyDur(ev.dur);
        if (v.tie && v.last && v.last.type === 'note' && v.last.midi === ev.midi) {
          ev.tiedFrom = true;
          ev.src = null;
        } else {
          heads.push(ev);
        }
        v.tie = false;
        add(v, ev);
      };

      while (i < n) {
        const ch = line[i];
        const rest = line.slice(i);
        if (ch === ' ' || ch === '\t' || ch === '`' || ch === '\\') { i++; continue; }
        if (ch === '%') break;
        if (ch === '"' || ch === '!' || ch === '+' || ch === '{') {
          const close = ch === '{' ? '}' : ch;
          const j = line.indexOf(close, i + 1);
          i = j < 0 ? n : j + 1;
          continue;
        }
        if (ch === '[' && /^\[[A-Za-z]:/.test(rest)) {
          const j = line.indexOf(']', i);
          const inner = line.slice(i + 1, j < 0 ? n : j);
          field(inner[0], inner.slice(2));
          if (inner[0] === 'V') v = cur;
          i = j < 0 ? n : j + 1;
          continue;
        }
        const bar = rest.match(/^(?:[|:\]]|\[(?=[|\d]))+[\d,\-]*/);
        if (bar) { closeBar(v); i += bar[0].length; continue; }
        if (ch === '(') {
          const t = rest.match(/^\((\d)(?::(\d)?)?(?::(\d))?/);
          if (t) {
            const p = +t[1];
            const q = t[2] ? +t[2] : ({ 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }[p] || 2);
            tup = { f: q / p, left: t[3] ? +t[3] : p };
            i += t[0].length;
          } else i++;
          continue;
        }
        if (ch === ')') { i++; continue; }
        if (ch === '-') { if (v.last && v.last.type === 'note') v.tie = true; i++; continue; }
        if (ch === '>' || ch === '<') {
          let k = 0;
          while (line[i + k] === ch) k++;
          const big = 2 - Math.pow(0.5, k);
          const small = Math.pow(0.5, k);
          if (v.last) v.last.dur *= ch === '>' ? big : small;
          broken = ch === '>' ? small : big;
          i += k;
          continue;
        }
        if (ch === '[') {
          // Chord: keep the highest note
          const j = line.indexOf(']', i);
          if (j < 0) { i++; continue; }
          let best = null;
          let k = i + 1;
          while (k < j) {
            const m = noteAt(k);
            if (!m) { k++; continue; }
            const ev = makeNote(m, k, m[0].length, mult(m[4], m[5], m[6]));
            if (!best || ev.midi > best.midi) best = ev;
            k += m[0].length;
          }
          const after = line.slice(j + 1).match(/^(\d*)(\/*)(\d*)/);
          if (best) {
            best.dur *= mult(after[1], after[2], after[3]);
            best.src = [base + i, base + j + 1 + after[0].length];
            place(best);
          }
          i = j + 1 + after[0].length;
          continue;
        }
        const m = noteAt(i);
        if (m) { place(makeNote(m, i, m[0].length, mult(m[4], m[5], m[6]))); i += m[0].length; continue; }
        const r = rest.match(/^([zx])(\d*)(\/*)(\d*)/);
        if (r) {
          const ev = { type: 'rest', dur: applyDur(mult(r[2], r[3], r[4]) * Lq()), tiedFrom: false };
          v.tie = false;
          add(v, ev);
          i += r[0].length;
          continue;
        }
        const Z = rest.match(/^Z(\d*)/);
        if (Z) {
          const bars = Z[1] ? +Z[1] : 1;
          for (let b = 0; b < bars; b++) {
            add(v, { type: 'rest', dur: Solfa.measureQuarters(st.time), tiedFrom: false });
            if (b < bars - 1) closeBar(v);
          }
          i += Z[0].length;
          continue;
        }
        if ('.~HLMOPSTuvJR'.includes(ch)) { i++; continue; }
        if (!warned) { errors.push(`"${ch}" was skipped; it isn't ABC music`); warned = true; }
        i++;
      }
      return heads;
    }

    const lines = text.replace(/\r/g, '').split('\n');
    let lineStart = 0;
    lines.forEach(line => {
      const base = lineStart;
      lineStart += line.length + 1;
      const clean = line.replace(/(^|[^\\])%.*$/, '$1');
      if (!clean.trim()) return;
      const f = clean.match(/^([A-Za-z]):(.*)$/);
      if (f && !/^[A-Ga-g]:\|/.test(clean)) {
        const L = f[1];
        if (L === 'w') { if (lastHeads) lyricsTo(lastHeads, f[2]); return; }
        if ('TMLQKVXCOZNSBDHRAPGIrsUmW'.includes(L)) { field(L, f[2]); return; }
      }
      inBody = true;
      if (!cur) cur = getVoice('Melody');
      lastHeads = parseLine(cur, clean, base);
    });

    score.parts = score.parts.filter(p => p.measures.some(m => m.events.length));
    score.parts.forEach(p => {
      p.measures = p.measures.filter(m => m.events.length);
      const mids = [];
      p.measures.forEach(m => m.events.forEach(ev => {
        if (ev.type !== 'note') return;
        Object.assign(ev, Solfa.solfaOf(ev, Solfa.parseKey(ev.key), defaults.dohOct));
        ev.label = ev.syl + (ev.so > 0 ? "'".repeat(ev.so) : '_'.repeat(-ev.so));
        mids.push(ev.midi);
      }));
      const avg = mids.length ? mids.reduce((a, b) => a + b, 0) / mids.length : 60;
      p.clef = p.clefHint || (/^b/i.test(p.name) ? 'bass' : /^t/i.test(p.name) ? 'treble8' : avg < 55 ? 'bass' : 'treble');
      ['open', 'barAcc', 'tie', 'last', 'clefHint'].forEach(k => delete p[k]);
      p.measures.forEach((m, i) => {
        const total = m.events.reduce((s, e) => s + e.dur, 0);
        if (Math.abs(total - Solfa.measureQuarters(m.time)) > 1e-6 && i !== 0 && i !== p.measures.length - 1) {
          errors.push(`${score.parts.length > 1 ? p.name + ' bar' : 'Bar'} ${i + 1} doesn't fill a ${Solfa.timeStr(m.time)} bar`);
        }
      });
    });
    if (!score.parts.length && text.trim()) errors.push('No notes found. ABC needs a K: line before the music.');
    return { score, errors, headers };
  }

  // ---------- Writer ----------
  function durStr(u) {
    if (Math.abs(u - 1) < 1e-9) return '';
    for (const d of [1, 2, 4, 8, 16, 3, 6, 12]) {
      const n = u * d;
      if (Math.abs(n - Math.round(n)) < 1e-6) {
        const k = Math.round(n);
        if (d === 1) return String(k);
        if (k === 1) return d === 2 ? '/' : '/' + d;
        return `${k}/${d}`;
      }
    }
    return String(+u.toFixed(3));
  }

  function noteName(ev) {
    return ev.octave >= 5 ? ev.letter.toLowerCase() + "'".repeat(ev.octave - 5) : ev.letter + ','.repeat(Math.max(0, 4 - ev.octave));
  }

  const keyText = (doh, mode) => (mode === 'minor' ? Solfa.relativeMinor(doh) + 'm' : doh);
  const voiceId = (p, i) => (p.name.replace(/\s+/g, '') || 'V' + (i + 1));

  function write(score, opts = {}) {
    const Lq = 0.5; // L:1/8
    const out = ['X:1', `T:${score.title || 'Untitled'}`, `M:${Solfa.timeStr(score.time)}`, 'L:1/8'];
    if (opts.bpm) out.push(Solfa.isCompound(score.time) ? `Q:3/8=${opts.bpm}` : `Q:1/${score.time.den}=${opts.bpm}`);
    const multi = score.parts.length > 1;
    if (multi) {
      score.parts.forEach((p, i) => {
        const clef = p.clef === 'bass' ? ' clef=bass' : p.clef === 'treble8' ? ' clef=treble-8' : '';
        out.push(`V:${voiceId(p, i)} name="${p.longName || p.name}"${clef}`);
      });
    }
    out.push(`K:${keyText(score.key, score.mode)}`);
    const per = Solfa.measureQuarters(score.time) > 4 ? 2 : 4;

    score.parts.forEach((p, pi) => {
      if (multi) out.push(`V:${voiceId(p, pi)}`);
      const flat = p.measures.flatMap(m => m.events);
      let idx = 0;
      for (let a = 0; a < p.measures.length; a += per) {
        const chunk = p.measures.slice(a, a + per);
        const bars = chunk.map((m, ci) => {
          const sig = keySig(m.key);
          const barAcc = {};
          let pre = '';
          if (a + ci > 0 && m.keyChange) pre += `[K:${keyText(m.key, score.mode)}] `;
          if (a + ci > 0 && m.timeChange) pre += `[M:${Solfa.timeStr(m.time)}] `;
          return pre + m.events.map(ev => {
            const next = flat[++idx];
            const d = durStr(ev.dur / Lq);
            if (ev.type === 'rest') return 'z' + d;
            const pk = ev.letter + ev.octave;
            const expected = pk in barAcc ? barAcc[pk] : sig[ev.letter];
            let s = '';
            if (ev.acc !== expected) { s += MARK_OF[ev.acc]; barAcc[pk] = ev.acc; }
            s += noteName(ev) + d;
            if (next && next.tiedFrom) s += '-';
            return s;
          }).join(' ');
        });
        const last = a + per >= p.measures.length;
        out.push(bars.join(' | ') + (last ? ' |]' : ' |'));
        const heads = chunk.flatMap(m => m.events).filter(e => e.type === 'note' && !e.tiedFrom);
        if (heads.some(h => h.lyric)) {
          const words = [];
          heads.forEach(h => {
            const s = h.lyric || '*';
            if (h.lyric && words.length && words[words.length - 1].endsWith('-')) words[words.length - 1] += s;
            else words.push(s);
          });
          while (words.length && words[words.length - 1] === '*') words.pop();
          out.push('w: ' + words.join(' '));
        }
      }
    });
    return out.join('\n');
  }

  return { parse, write };
})();

if (typeof module !== 'undefined') module.exports = ABC;
