// Music files in and out of the converter:
//   open MusicXML (.musicxml/.xml) and MIDI (.mid) files, or ABC / text files,
//   save the current music as MusicXML or MIDI, and the staff as a picture (PNG) or PDF.
const FileIO = (() => {
  const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const FIFTHS = { Cb: -7, Gb: -6, Db: -5, Ab: -4, Eb: -3, Bb: -2, F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7 };
  const BY_FIFTHS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
  const KEY_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const EPS = 1e-6;

  // ---------- Building a score from a timeline of notes ----------
  // src = { title, key, mode, time, parts: [{ name, notes: [{ start, dur, midi, letter?, acc?, octave?, lyric? }] }] }
  // start and dur are in quarter notes. Notes that cross a bar line are split and tied.
  function buildScore(src, dohOct) {
    const key = src.key || 'C';
    const time = src.time || { num: 4, den: 4 };
    const barQ = Solfa.measureQuarters(time);
    const K = Solfa.parseKey(key);
    const score = { title: src.title || '', key, mode: src.mode || 'major', time: { ...time }, parts: [] };
    const lastEnd = Math.max(0, ...src.parts.flatMap(p => p.notes.map(n => n.start + n.dur)));
    const bars = Math.max(1, Math.ceil(lastEnd / barQ - EPS));
    src.parts.forEach(p => {
      if (!p.notes.length) return;
      const measures = [];
      for (let b = 0; b < bars; b++) measures.push({ key, time: { ...time }, keyChange: false, timeChange: false, events: [] });
      const notes = p.notes.slice().sort((a, b) => a.start - b.start);
      let pos = 0;
      const rest = (from, to) => {
        let t = from;
        while (to - t > EPS) {
          const b = Math.floor(t / barQ + EPS);
          const end = Math.min(to, (b + 1) * barQ);
          measures[b].events.push({ type: 'rest', dur: end - t, tiedFrom: false });
          t = end;
        }
      };
      notes.forEach(n => {
        if (n.start < pos - EPS || n.dur <= EPS) return;
        rest(pos, n.start);
        const spell = n.letter ? { letter: n.letter, acc: n.acc, octave: n.octave } : Reverse.spellMidi(n.midi, K);
        let t = n.start;
        const to = n.start + n.dur;
        let first = true;
        while (to - t > EPS) {
          const b = Math.floor(t / barQ + EPS);
          const end = Math.min(to, (b + 1) * barQ);
          const ev = { type: 'note', letter: spell.letter, acc: spell.acc, octave: spell.octave, midi: n.midi, spelled: true, dur: end - t, key, tiedFrom: !first };
          if (first && n.lyric) ev.lyric = n.lyric;
          Object.assign(ev, Solfa.solfaOf(ev, K, dohOct));
          ev.label = ev.syl + (ev.so > 0 ? "'".repeat(ev.so) : '_'.repeat(-ev.so));
          measures[b].events.push(ev);
          first = false;
          t = end;
        }
        pos = to;
      });
      rest(pos, bars * barQ);
      const mids = notes.map(n => n.midi);
      const avg = mids.reduce((a, b) => a + b, 0) / mids.length;
      const clef = /^(b|bass)\b/i.test(p.name) ? 'bass' : /^(t|tenor)\b/i.test(p.name) ? 'treble8' : avg < 55 ? 'bass' : 'treble';
      score.parts.push({ name: p.name || `Part ${score.parts.length + 1}`, clef, measures });
    });
    return score;
  }

  // Guess a key (doh) from the notes when a file does not say
  function guessKey(notes) {
    const w = new Array(12).fill(0);
    notes.forEach(n => { w[((n.midi % 12) + 12) % 12] += n.dur; });
    let best = 0;
    let bestScore = -1;
    for (let k = 0; k < 12; k++) {
      const sc = [0, 2, 4, 5, 7, 9, 11].reduce((s, i) => s + w[(k + i) % 12], 0) + 0.5 * w[k] + 0.3 * w[(k + 7) % 12];
      if (sc > bestScore + EPS) { bestScore = sc; best = k; }
    }
    return KEY_NAMES[best];
  }

  // ---------- MusicXML in ----------
  function readMusicXML(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error("This file isn't readable MusicXML.");
    if (doc.querySelector('score-timewise')) throw new Error('This MusicXML file is in the "timewise" layout. Save it from your notation program as ordinary (partwise) MusicXML.');
    const kids = (el, name) => [...el.children].filter(c => c.tagName === name);
    const kid = (el, name) => kids(el, name)[0] || null;
    const txt = (el, name, def = '') => { const c = el && kid(el, name); return c ? c.textContent.trim() : def; };
    const names = {};
    doc.querySelectorAll('part-list > score-part').forEach(sp => { names[sp.getAttribute('id')] = txt(sp, 'part-name'); });
    const title = (doc.querySelector('work > work-title') || doc.querySelector('movement-title') || { textContent: '' }).textContent.trim();
    let key = null;
    let mode = 'major';
    let time = null;
    let bpm = null;
    const parts = [];
    doc.querySelectorAll('score-partwise > part').forEach(partEl => {
      let div = 1;
      let pos = 0;
      let mainVoice = null;
      let lastStart = 0;
      const notes = [];
      const tied = new Map();
      kids(partEl, 'measure').forEach(m => {
        [...m.children].forEach(el => {
          if (el.tagName === 'attributes') {
            div = +txt(el, 'divisions', div) || div;
            const k = kid(el, 'key');
            if (k && key == null) {
              const f = Math.max(-7, Math.min(7, +txt(k, 'fifths', '0')));
              key = BY_FIFTHS[f + 7];
              if (txt(k, 'mode') === 'minor') mode = 'minor';
            }
            const t = kid(el, 'time');
            if (t && !time) {
              const num = parseInt(txt(t, 'beats', '4'), 10);
              const den = parseInt(txt(t, 'beat-type', '4'), 10);
              if (num > 0 && den > 0) time = { num, den };
            }
          } else if (el.tagName === 'direction' && bpm == null) {
            const s = el.querySelector('sound[tempo]');
            if (s) bpm = Math.round(+s.getAttribute('tempo'));
          } else if (el.tagName === 'sound' && el.hasAttribute('tempo') && bpm == null) {
            bpm = Math.round(+el.getAttribute('tempo'));
          } else if (el.tagName === 'backup') {
            pos -= (+txt(el, 'duration', '0')) / div;
          } else if (el.tagName === 'forward') {
            pos += (+txt(el, 'duration', '0')) / div;
          } else if (el.tagName === 'note') {
            if (kid(el, 'grace')) return;
            const voice = txt(el, 'voice', '1');
            if (mainVoice == null) mainVoice = voice;
            const dur = (+txt(el, 'duration', '0')) / div;
            const chord = !!kid(el, 'chord');
            const start = chord ? lastStart : pos;
            if (!chord) { lastStart = pos; pos += dur; }
            if (voice !== mainVoice || chord || kid(el, 'rest')) return; // one line per part: the first voice, top of chords
            const p = kid(el, 'pitch');
            if (!p) return;
            const letter = txt(p, 'step', 'C').toUpperCase();
            const acc = Math.round(+txt(p, 'alter', '0'));
            const octave = parseInt(txt(p, 'octave', '4'), 10);
            const midi = (octave + 1) * 12 + LETTER_PC[letter] + acc;
            const ties = kids(el, 'tie').map(t => t.getAttribute('type'));
            const prev = tied.get(midi);
            if (ties.includes('stop') && prev && Math.abs(prev.start + prev.dur - start) < 1e-3) {
              prev.dur += dur;
              if (!ties.includes('start')) tied.delete(midi);
              return;
            }
            const n = { start, dur, midi, letter, acc, octave };
            const ly = kid(el, 'lyric');
            if (ly) {
              const syl = txt(ly, 'syllabic');
              const t = txt(ly, 'text');
              if (t) n.lyric = t + (syl === 'begin' || syl === 'middle' ? '-' : '');
            }
            notes.push(n);
            if (ties.includes('start')) tied.set(midi, n);
          }
        });
      });
      if (notes.length) parts.push({ name: names[partEl.getAttribute('id')] || '', notes });
    });
    if (!parts.length) throw new Error('No notes were found in this MusicXML file.');
    return { title, key: key || guessKey(parts.flatMap(p => p.notes)), mode, time: time || { num: 4, den: 4 }, bpm, parts };
  }

  // ---------- MIDI in ----------
  function readMIDI(buf) {
    const d = new DataView(buf);
    let i = 0;
    const str = n => { let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(d.getUint8(i + k)); i += n; return s; };
    const u32 = () => { const v = d.getUint32(i); i += 4; return v; };
    const u16 = () => { const v = d.getUint16(i); i += 2; return v; };
    const vlq = () => { let v = 0; let b; do { b = d.getUint8(i++); v = (v << 7) | (b & 127); } while (b & 128); return v; };
    if (str(4) !== 'MThd') throw new Error("This isn't a MIDI file.");
    const hl = u32();
    const hs = i;
    u16();
    const ntr = u16();
    const ppq = u16();
    if (ppq & 0x8000) throw new Error('This MIDI file uses a timing style (SMPTE) that is not supported.');
    i = hs + hl;
    let key = null;
    let mode = 'major';
    let time = null;
    let bpm = null;
    let title = '';
    const groups = new Map(); // "track:channel" -> { name, notes }
    for (let t = 0; t < ntr && i < d.byteLength; t++) {
      if (str(4) !== 'MTrk') break;
      const len = u32();
      const end = i + len;
      let tick = 0;
      let run = 0;
      let tname = '';
      const on = new Map();
      const lyrics = new Map();
      const trackGroups = [];
      while (i < end) {
        tick += vlq();
        let st = d.getUint8(i);
        if (st & 0x80) i++; else st = run;
        if (st === 0xFF) {
          const type = d.getUint8(i++);
          const l = vlq();
          const at = i;
          if (type === 0x05 || (type === 0x01 && t > 0)) {
            const s = new TextDecoder().decode(new Uint8Array(buf, at, l)).trim();
            if (s && !/^[@%]/.test(s) && !lyrics.has(tick)) lyrics.set(tick, s.replace(/[\\/]/g, ''));
          }
          if (type === 0x03) { tname = new TextDecoder().decode(new Uint8Array(buf, at, l)).trim(); if (t === 0 && !title) title = tname; }
          if (type === 0x51 && bpm == null) bpm = Math.round(60000000 / ((d.getUint8(at) << 16) | (d.getUint8(at + 1) << 8) | d.getUint8(at + 2)));
          if (type === 0x58 && !time) time = { num: d.getUint8(at), den: 2 ** d.getUint8(at + 1) };
          if (type === 0x59 && key == null) { key = BY_FIFTHS[Math.max(-7, Math.min(7, d.getInt8(at))) + 7]; if (d.getUint8(at + 1) === 1) mode = 'minor'; }
          i = at + l;
          continue;
        }
        if (st === 0xF0 || st === 0xF7) { i += vlq(); continue; }
        run = st;
        const ev = st & 0xF0;
        const ch = st & 0x0F;
        const a = d.getUint8(i++);
        const b = ev === 0xC0 || ev === 0xD0 ? 0 : d.getUint8(i++);
        if (ch === 9 || (ev !== 0x90 && ev !== 0x80)) continue; // channel 10 is drums
        const gk = t + ':' + ch;
        if (!groups.has(gk)) { groups.set(gk, { name: '', notes: [], order: groups.size }); trackGroups.push(groups.get(gk)); }
        const g = groups.get(gk);
        if (!g.name) g.name = tname;
        const nk = ch * 128 + a;
        if (ev === 0x90 && b > 0) {
          if (on.has(nk)) { const o = on.get(nk); o.n.dur = (tick - o.tick) / ppq; }
          const n = { start: tick / ppq, dur: 0, midi: a, tick };
          g.notes.push(n);
          on.set(nk, { n, tick });
        } else if (on.has(nk)) {
          const o = on.get(nk);
          o.n.dur = (tick - o.tick) / ppq;
          on.delete(nk);
        }
      }
      i = end;
      if (lyrics.size) trackGroups.forEach(g => g.notes.forEach(n => { if (lyrics.has(n.tick)) n.lyric = lyrics.get(n.tick); }));
    }
    const q = x => Math.round(x * 4) / 4; // to the nearest sixteenth
    const parts = [...groups.values()].filter(g => g.notes.length).sort((a, b) => a.order - b.order).map(g => {
      // One line per part: when notes overlap, keep the highest and shorten the one before
      const byStart = new Map();
      g.notes.forEach(n => {
        const s = q(n.start);
        const e = Math.max(s + 0.25, q(n.start + Math.max(n.dur, 0.05)));
        const cur = byStart.get(s);
        if (!cur || n.midi > cur.midi) byStart.set(s, { start: s, dur: e - s, midi: n.midi, lyric: n.lyric || (cur && cur.lyric) });
      });
      const notes = [...byStart.values()].sort((a, b) => a.start - b.start);
      notes.forEach((n, k) => { const nx = notes[k + 1]; if (nx && n.start + n.dur > nx.start) n.dur = nx.start - n.start; });
      notes.forEach(n => { if (!n.lyric) delete n.lyric; });
      return { name: g.name, notes: notes.filter(n => n.dur > EPS) };
    }).filter(p => p.notes.length);
    if (!parts.length) throw new Error('No melody notes were found in this MIDI file (drum tracks are skipped).');
    return { title, key: key || guessKey(parts.flatMap(p => p.notes)), mode, time: time || { num: 4, den: 4 }, bpm, parts };
  }

  // ---------- Opening a file ----------
  async function open(file, dohOct) {
    const name = file.name.toLowerCase();
    if (/\.mxl$/.test(name)) throw new Error('Compressed MusicXML (.mxl) can\'t be opened yet. In your notation program, export "Uncompressed MusicXML" (.musicxml or .xml).');
    if (/\.(mid|midi|kar)$/.test(name)) {
      const src = readMIDI(await file.arrayBuffer());
      return { score: buildScore(src, dohOct), bpm: src.bpm, kind: 'MIDI' };
    }
    const text = await file.text();
    if (/\.(musicxml|xml)$/.test(name) || /<score-(partwise|timewise)/.test(text.slice(0, 3000))) {
      const src = readMusicXML(text);
      return { score: buildScore(src, dohOct), bpm: src.bpm, kind: 'MusicXML' };
    }
    return { text, kind: /\.abc$/.test(name) || /^\s*X:/m.test(text) ? 'abc' : 'text' };
  }

  // ---------- Shared helpers for saving ----------
  // Joins tied notes back into single notes on one timeline per part
  function timeline(score) {
    return score.parts.map(p => {
      const notes = [];
      let t = 0;
      let last = null;
      p.measures.forEach(m => m.events.forEach(ev => {
        if (ev.type === 'note') {
          if (ev.tiedFrom && last && last.midi === ev.midi && Math.abs(last.start + last.dur - t) < EPS) last.dur += ev.dur;
          else { last = { start: t, dur: ev.dur, midi: ev.midi, lyric: ev.lyric || '' }; notes.push(last); }
        } else last = null;
        t += ev.dur;
      }));
      return { name: p.name, notes };
    });
  }
  const fifthsOf = doh => (doh in FIFTHS ? FIFTHS[doh] : 0);
  function download(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- MusicXML out ----------
  const TYPES = [[4, 'whole', 0], [3, 'half', 1], [2, 'half', 0], [1.5, 'quarter', 1], [1, 'quarter', 0], [0.75, 'eighth', 1], [0.5, 'eighth', 0],
    [0.375, '16th', 1], [0.25, '16th', 0], [0.1875, '32nd', 1], [0.125, '32nd', 0], [6, 'whole', 1]];
  const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function writeMusicXML(score, bpm) {
    const DIV = 48;
    const fifths = fifthsOf(score.key);
    const out = ['<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
      '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
      '<score-partwise version="3.1">',
      score.title ? `  <work><work-title>${xmlEsc(score.title)}</work-title></work>` : '',
      '  <identification><encoding><software>Solfa ⇄ Staff</software></encoding></identification>',
      '  <part-list>'];
    score.parts.forEach((p, i) => out.push(`    <score-part id="P${i + 1}"><part-name>${xmlEsc(p.name || 'Part ' + (i + 1))}</part-name></score-part>`));
    out.push('  </part-list>');
    score.parts.forEach((p, pi) => {
      out.push(`  <part id="P${pi + 1}">`);
      let prevLyric = '';
      p.measures.forEach((m, mi) => {
        out.push(`    <measure number="${mi + 1}">`);
        if (mi === 0 || m.keyChange || m.timeChange) {
          out.push('      <attributes>');
          if (mi === 0) out.push(`        <divisions>${DIV}</divisions>`);
          if (mi === 0 || m.keyChange) out.push(`        <key><fifths>${fifthsOf(m.key)}</fifths><mode>${score.mode === 'minor' ? 'minor' : 'major'}</mode></key>`);
          if (mi === 0 || m.timeChange) out.push(`        <time><beats>${m.time.num}</beats><beat-type>${m.time.den}</beat-type></time>`);
          if (mi === 0) {
            const clef = p.clef === 'bass' ? '<sign>F</sign><line>4</line>' : p.clef === 'treble8' ? '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change>' : '<sign>G</sign><line>2</line>';
            out.push(`        <clef>${clef}</clef>`);
          }
          out.push('      </attributes>');
          if (mi === 0 && pi === 0 && bpm) {
            out.push(`      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`);
          }
        }
        m.events.forEach((ev, ei) => {
          const dur = Math.max(1, Math.round(ev.dur * DIV));
          const ty = TYPES.find(([q]) => Math.abs(q - ev.dur) < 1e-3);
          const typeXml = ty ? `<type>${ty[1]}</type>${ty[2] ? '<dot/>' : ''}` : '';
          if (ev.type === 'rest') {
            const whole = m.events.length === 1;
            out.push(`      <note><rest${whole ? ' measure="yes"' : ''}/><duration>${dur}</duration><voice>1</voice>${whole ? '' : typeXml}</note>`);
            return;
          }
          const next = m.events[ei + 1] || (p.measures[mi + 1] && p.measures[mi + 1].events[0]);
          const tieStart = next && next.type === 'note' && next.tiedFrom && next.midi === ev.midi;
          let x = `      <note><pitch><step>${ev.letter}</step>${ev.acc ? `<alter>${ev.acc}</alter>` : ''}<octave>${ev.octave}</octave></pitch><duration>${dur}</duration>`;
          if (ev.tiedFrom) x += '<tie type="stop"/>';
          if (tieStart) x += '<tie type="start"/>';
          x += `<voice>1</voice>${typeXml}`;
          const nots = [];
          if (ev.tiedFrom) nots.push('<tied type="stop"/>');
          if (tieStart) nots.push('<tied type="start"/>');
          if (nots.length) x += `<notations>${nots.join('')}</notations>`;
          if (ev.lyric && !ev.tiedFrom) {
            const cont = ev.lyric.endsWith('-');
            const t = ev.lyric.replace(/-$/, '');
            const syl = prevLyric.endsWith('-') ? (cont ? 'middle' : 'end') : (cont ? 'begin' : 'single');
            x += `<lyric number="1"><syllabic>${syl}</syllabic><text>${xmlEsc(t)}</text></lyric>`;
            prevLyric = ev.lyric;
          }
          out.push(x + '</note>');
        });
        if (mi === p.measures.length - 1) out.push('      <barline location="right"><bar-style>light-heavy</bar-style></barline>');
        out.push('    </measure>');
      });
      out.push('  </part>');
    });
    out.push('</score-partwise>', '');
    return out.filter(l => l !== '').join('\n') + '\n';
  }

  // ---------- MIDI out ----------
  function writeMIDI(score, bpm, program = 0) {
    const PPQ = 480;
    const bytes = [];
    const vlq = n => { const s = [n & 127]; while ((n >>= 7)) s.unshift((n & 127) | 128); return s; };
    const text = (type, s) => { const b = [...new TextEncoder().encode(s)]; return [0xFF, type, ...vlq(b.length), ...b]; };
    const track = evs => {
      evs.sort((a, b) => a.t - b.t || a.o - b.o);
      const data = [];
      let last = 0;
      evs.forEach(e => { data.push(...vlq(e.t - last), ...e.d); last = e.t; });
      data.push(0, 0xFF, 0x2F, 0);
      return [0x4D, 0x54, 0x72, 0x6B, (data.length >>> 24) & 255, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255, ...data];
    };
    const parts = timeline(score);
    const us = Math.round(60000000 / (bpm || 90));
    const fifths = fifthsOf(score.key);
    const head = [
      { t: 0, o: 1, d: [0xFF, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] },
      { t: 0, o: 2, d: [0xFF, 0x58, 4, score.time.num, Math.round(Math.log2(score.time.den)), 24, 8] },
      { t: 0, o: 3, d: [0xFF, 0x59, 2, fifths & 255, score.mode === 'minor' ? 1 : 0] }
    ];
    if (score.title) head.push({ t: 0, o: 0, d: text(0x03, score.title) });
    const tracks = [track(head)];
    parts.forEach((p, i) => {
      const ch = i >= 9 ? i + 1 : i; // skip the drum channel
      const evs = [{ t: 0, o: 0, d: text(0x03, p.name || 'Part ' + (i + 1)) }, { t: 0, o: 1, d: [0xC0 | (ch & 15), program & 127] }];
      p.notes.forEach(n => {
        const s = Math.round(n.start * PPQ);
        const e = Math.round((n.start + n.dur) * PPQ);
        if (n.lyric) evs.push({ t: s, o: 2, d: text(0x05, n.lyric) });
        evs.push({ t: s, o: 3, d: [0x90 | (ch & 15), n.midi & 127, 90] });
        evs.push({ t: Math.max(s + 1, e - 1), o: 0, d: [0x80 | (ch & 15), n.midi & 127, 0] });
      });
      tracks.push(track(evs));
    });
    bytes.push(0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, (PPQ >> 8) & 255, PPQ & 255);
    tracks.forEach(t => bytes.push(...t));
    return new Uint8Array(bytes);
  }

  // ---------- Picture and PDF of the staff ----------
  async function staffCanvas(el, title, scale = 2) {
    const svgs = [...el.querySelectorAll('svg')];
    if (!svgs.length) throw new Error('There is no staff to save yet.');
    const pad = 32;
    const titleH = title ? 44 : 0;
    const imgs = await Promise.all(svgs.map(svg => new Promise((resolve, reject) => {
      const c = svg.cloneNode(true);
      const r = svg.getBoundingClientRect();
      const w = Math.ceil(r.width);
      const h = Math.ceil(r.height);
      c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      c.setAttribute('width', w);
      c.setAttribute('height', h);
      // Keep the look without the page's style sheet: plain colours, readable fonts
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      style.textContent = 'text{font-family:"Bricolage Grotesque",Arial,sans-serif} .solfa-hl,.hl{fill:inherit}';
      c.insertBefore(style, c.firstChild);
      c.querySelectorAll('.vf-hl, [class*="playing"]').forEach(n => n.classList.remove('vf-hl'));
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)], { type: 'image/svg+xml' }));
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve({ img, w, h }); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("The staff couldn't be turned into a picture.")); };
      img.src = url;
    })));
    const W = Math.max(...imgs.map(i => i.w)) + pad * 2;
    const H = imgs.reduce((s, i) => s + i.h, 0) + pad * 2 + titleH;
    const cv = document.createElement('canvas');
    cv.width = W * scale;
    cv.height = H * scale;
    const g = cv.getContext('2d');
    g.scale(scale, scale);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    if (title) {
      g.fillStyle = '#24313f';
      g.font = '700 22px "Bricolage Grotesque", Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText(title, W / 2, pad + 22);
    }
    let y = pad + titleH;
    imgs.forEach(({ img, w, h }) => { g.drawImage(img, pad, y, w, h); y += h; });
    return cv;
  }

  async function savePNG(el, title, filename) {
    const cv = await staffCanvas(el, title, 2);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    download(blob, filename);
  }

  let jsPdfLoading = null;
  function loadJsPDF() {
    if (window.jspdf) return Promise.resolve(window.jspdf);
    if (!jsPdfLoading) {
      jsPdfLoading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'js/vendor/jspdf.umd.min.js';
        s.onload = () => resolve(window.jspdf);
        s.onerror = () => { jsPdfLoading = null; reject(new Error("The PDF maker couldn't load. Reload the page and try again.")); };
        document.head.appendChild(s);
      });
    }
    return jsPdfLoading;
  }

  // A4 pages; the staff is split between systems where it can be
  async function savePDF(el, title, filename) {
    const [{ jsPDF }, cv] = await Promise.all([loadJsPDF(), staffCanvas(el, title, 2)]);
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    const margin = 28;
    const k = (pw - margin * 2) / cv.width;            // canvas px -> pt
    const sliceH = Math.floor((ph - margin * 2) / k);  // canvas px that fit on a page
    // Prefer cutting on a white row so a staff is not split in half
    const g = cv.getContext('2d');
    const blankRow = y => {
      const row = g.getImageData(0, y, cv.width, 1).data;
      for (let x = 0; x < row.length; x += 16) if (row[x] < 245) return false;
      return true;
    };
    let y = 0;
    let first = true;
    while (y < cv.height) {
      let h = Math.min(sliceH, cv.height - y);
      if (y + h < cv.height) {
        let cut = h;
        while (cut > sliceH * 0.5 && !blankRow(y + cut)) cut -= 4;
        if (cut > sliceH * 0.5) h = cut;
      }
      const part = document.createElement('canvas');
      part.width = cv.width;
      part.height = h;
      part.getContext('2d').drawImage(cv, 0, y, cv.width, h, 0, 0, cv.width, h);
      if (!first) pdf.addPage();
      pdf.addImage(part.toDataURL('image/jpeg', 0.9), 'JPEG', margin, margin, cv.width * k, h * k);
      first = false;
      y += h;
    }
    pdf.save(filename);
  }

  return { open, buildScore, readMusicXML, readMIDI, writeMusicXML, writeMIDI, savePNG, savePDF, download, timeline };
})();
if (typeof module !== 'undefined') module.exports = FileIO;
