// Staff click editor + on-screen piano -> tonic solfa
const Editor = (() => {
  const $ = id => document.getElementById(id);
  const notes = []; // { type: 'note'|'rest', dur, letter, acc, octave, midi, label }
  let staves = [];
  let lastScore = null;
  const TOP_LINE = 38; // diatonic index of F5 (top line of treble staff)
  const MIN_D = 19, MAX_D = 47; // A2 .. C7

  function ctx() {
    const time = Solfa.parseTime($('timeSig').value);
    return {
      keyName: $('keySelect').value,
      key: Solfa.parseKey($('keySelect').value),
      mode: $('modeSelect').value,
      dohOct: +$('dohOctave').value,
      time,
      barQ: Solfa.measureQuarters(time)
    };
  }

  // The entered notes as a one-part score, split into bars
  function buildScore(c) {
    const measures = [];
    const newBar = () => { const m = { key: c.keyName, time: c.time, events: [] }; measures.push(m); return m; };
    let bar = newBar();
    let pos = 0;
    notes.forEach(n => {
      let remaining = n.dur;
      let first = true;
      while (remaining > 1e-6) {
        if (pos >= c.barQ - 1e-6) { bar = newBar(); pos = 0; }
        const take = Math.min(remaining, c.barQ - pos);
        bar.events.push({ type: n.type, dur: take, tiedFrom: !first && n.type === 'note', label: n.label });
        remaining -= take;
        pos += take;
        first = false;
      }
    });
    return { title: '', key: c.keyName, mode: c.mode, time: c.time, parts: [{ name: 'Melody', measures }] };
  }

  function refresh() {
    const c = ctx();
    notes.forEach(n => { if (n.type === 'note') n.label = Reverse.toSolfa(n, c.key, c.dohOct); });
    $('editorMsg').textContent = '';
    const text = notes.length ? Solfa.write(buildScore(c)) : '';
    $('solfaOutput').value = text;
    // Read our own solfa back, so this tab follows exactly the same rules as the other one
    const defaults = { key: c.keyName, mode: c.mode, time: c.time, dohOct: c.dohOct };
    lastScore = text ? Solfa.parse(text, defaults).score
      : { key: c.keyName, mode: c.mode, time: c.time, parts: [{ name: 'Melody', clef: 'treble', measures: [{ key: c.keyName, time: c.time, events: [] }] }] };
    lastScore.parts.forEach(p => { p.clef = 'treble'; });
    try {
      const res = StaffRenderer.renderScore($('editorStaff'), lastScore);
      staves = res.staves;
      if (res.errors.length) $('editorMsg').textContent = res.errors.join(' • ');
    } catch (e) {
      $('editorMsg').textContent = 'Staff drawing error: ' + e.message;
    }
    SolfaView.update($('solfaOutput'), lastScore);
    const box = $('editorStaffBox');
    box.scrollTop = box.scrollHeight;
  }

  function pitchAt(evt) {
    const svg = $('editorStaff').querySelector('svg');
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    const x = evt.clientX - r.left;
    const y = evt.clientY - r.top;
    const st = staves.find(s =>
      y >= s.getYForLine(-4) && y <= s.getYForLine(8) &&
      x >= s.getX() && x <= s.getX() + s.getWidth()
    );
    if (!st) return null;
    const half = st.getSpacingBetweenLines() / 2;
    const step = Math.round((y - st.getYForLine(0)) / half);
    const d = TOP_LINE - step;
    if (d < MIN_D || d > MAX_D) return null;
    const letter = Solfa.LETTERS[((d % 7) + 7) % 7];
    const octave = Math.floor(d / 7);
    const c = ctx();
    const mode = $('accMode').value;
    const acc = mode === 'key' ? Reverse.keyAccidentals(c.key)[letter] : +mode;
    const midi = (octave + 1) * 12 + Reverse.LETTER_PC[letter] + acc;
    return { letter, acc, octave, midi };
  }

  function label(p) {
    const c = ctx();
    const acc = Solfa.accStr(p.acc).replace(/#/g, '♯').replace(/b/g, '♭');
    return `${p.letter}${acc}${p.octave} (${Reverse.toSolfa(p, c.key, c.dohOct)})`;
  }

  function sylOf(p) {
    const c = ctx();
    return Reverse.toSolfa(p, c.key, c.dohOct).replace(/['_]/g, '');
  }

  function addNote(p) {
    notes.push({ type: 'note', dur: +$('durSelect').value, ...p });
    refresh();
  }

  function buildPiano() {
    const el = $('piano');
    const BLACK = [1, 3, 6, 8, 10];
    const W = window.matchMedia('(max-width: 640px)').matches ? 36 : 40;
    const BW = Math.round(W * 0.6);
    let white = 0;
    for (let m = 48; m <= 84; m++) {
      const k = document.createElement('div');
      const isBlack = BLACK.includes(m % 12);
      k.className = 'key ' + (isBlack ? 'black' : 'white');
      k.dataset.midi = m;
      if (isBlack) {
        k.style.left = (white * W - BW / 2) + 'px';
        k.style.width = BW + 'px';
      } else {
        k.style.left = (white * W) + 'px';
        k.style.width = W + 'px';
        if (m % 12 === 0) k.textContent = 'C' + (m / 12 - 1);
        white++;
      }
      k.addEventListener('pointerdown', e => {
        e.preventDefault();
        k.classList.add('down');
        const p = Reverse.spellMidi(m, ctx().key);
        Player.playNote(m, sylOf(p));
        addNote(p);
      });
      ['pointerup', 'pointerleave'].forEach(t => k.addEventListener(t, () => k.classList.remove('down')));
      el.appendChild(k);
    }
    el.style.width = white * W + 'px';
    pianoW = W;
  }

  // Scroll the piano so middle C (C4) is near the left edge on small screens
  let pianoW = 40;
  function centerPiano() {
    const wrap = $('piano').parentElement;
    if (wrap.scrollWidth > wrap.clientWidth) wrap.scrollLeft = 7 * pianoW - 10;
  }

  function init() {
    const staffEl = $('editorStaff');
    staffEl.addEventListener('mousemove', e => {
      const p = pitchAt(e);
      $('editorHint').textContent = p ? 'Click to add: ' + label(p) : 'Point at the staff to add a note';
    });
    staffEl.addEventListener('click', e => {
      const p = pitchAt(e);
      if (!p) return;
      Player.playNote(p.midi, sylOf(p));
      addNote(p);
    });

    $('restBtn').addEventListener('click', () => { notes.push({ type: 'rest', dur: +$('durSelect').value }); refresh(); });
    $('undoBtn').addEventListener('click', () => { notes.pop(); refresh(); });
    $('clearBtn').addEventListener('click', () => { notes.length = 0; refresh(); });
    $('editorPlayBtn').addEventListener('click', () => {
      const bpm = Math.min(240, Math.max(30, +$('bpm').value || 90));
      Player.play(lastScore, bpm, null, Solfa.beatQuarters(lastScore.time)).catch(err => { $('editorMsg').textContent = 'Sound problem: ' + err; });
    });
    $('editorStopBtn').addEventListener('click', () => Player.stop());
    $('copySolfaBtn').addEventListener('click', () => {
      navigator.clipboard.writeText($('solfaOutput').value).then(() => {
        $('editorMsg').textContent = 'Solfa copied.';
      });
    });
    $('useSolfaBtn').addEventListener('click', () => {
      const input = $('solfaInput');
      const from = $('fromFmt');
      if (from.value !== 'solfa') { from.value = 'solfa'; from.dispatchEvent(new Event('change')); }
      input.value = $('solfaOutput').value;
      document.querySelector('.tab[data-tab="solfa"]').click();
      input.dispatchEvent(new Event('input'));
      input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    ['keySelect', 'modeSelect', 'dohOctave', 'timeSig'].forEach(id => $(id).addEventListener('change', refresh));
    let t;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(refresh, 300); });

    buildPiano();
    refresh();
  }

  init();
  return { notes, refresh, centerPiano };
})();
