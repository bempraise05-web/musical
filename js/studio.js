// The surprise: type B E M on a computer to open a full-screen studio
// with a big piano, a guitar fretboard and saxophone pads.
const Studio = (() => {
  const INST = {
    piano: { label: 'Piano', sound: 'salamander', sustain: true,
      help: 'Click or press keys. Keyboard: A W S E D F T G Y H U J K O L P ; plays from middle C. Z and X move down or up an octave.' },
    guitar: { label: 'Guitar', sound: 'acoustic_guitar_steel', sustain: false,
      help: 'Click a string at any fret. The keyboard plays the same notes as on the piano.' },
    sax: { label: 'Saxophone', sound: 'alto_sax', sustain: true,
      help: 'Hold a pad to play the note. Bottom row: A S D F G H J. Top row: Q W E R T Y U I.' }
  };
  const PIANO_KEYS = 'awsedftgyhujkolp;';
  const SAX_KEYS = 'asdfghjqwertyui';
  const NAMES = { d: 'doh', r: 'ray', m: 'me', f: 'fah', s: 'soh', l: 'lah', t: 'te' };
  const BLACK = [1, 3, 6, 8, 10];

  let root, surface, display, help, createBox, playBox, current = 'piano', isOpen = false, shift = 0, mode = 'create';
  const down = new Map(); // pointer/key id -> { midi, elem }

  const $ = id => document.getElementById(id);
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function keyCtx() {
    return { key: Solfa.parseKey($('keySelect').value), dohOct: +$('dohOctave').value };
  }

  // ---------- Sound + display ----------
  function show(midi) {
    const c = keyCtx();
    const p = Reverse.spellMidi(midi, c.key);
    const syl = Reverse.toSolfa(p, c.key, c.dohOct);
    const base = syl.replace(/['_]/g, '');
    const acc = Solfa.accStr(p.acc).replace(/#/g, '♯').replace(/b/g, '♭');
    display.innerHTML = '';
    const note = el('span', 'st-note', p.letter + acc);
    note.appendChild(el('sub', null, String(p.octave)));
    display.appendChild(note);
    display.appendChild(el('span', 'st-syl', NAMES[base] ? `${syl}  ${NAMES[base]}` : syl));
  }

  function mark(midi, on, elem) {
    if (elem) { elem.classList.toggle('on', on); return; }
    surface.querySelectorAll(`[data-midi="${midi}"]`).forEach(e => e.classList.toggle('on', on));
  }

  function start(id, midi, elem) {
    if (down.has(id)) return;
    down.set(id, { midi, elem });
    const inst = INST[current];
    if (inst.sustain) Player.attack(inst.sound, midi);
    else Player.pluck(inst.sound, midi, 1.8);
    mark(midi, true, elem);
    show(midi);
  }

  function end(id) {
    const d = down.get(id);
    if (!d) return;
    down.delete(id);
    if (INST[current].sustain) Player.release(INST[current].sound, d.midi);
    mark(d.midi, false, d.elem);
  }

  function releaseAll() { [...down.keys()].forEach(end); }

  function bindPointer(e, midi) {
    e.addEventListener('pointerdown', ev => { ev.preventDefault(); start('p' + ev.pointerId, midi, e); });
    e.addEventListener('pointerenter', ev => { if (ev.buttons === 1 && ev.pointerType === 'mouse') start('p' + ev.pointerId, midi, e); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t =>
      e.addEventListener(t, ev => { const d = down.get('p' + ev.pointerId); if (d && d.elem === e) end('p' + ev.pointerId); }));
  }

  // ---------- Piano ----------
  function buildPiano() {
    const wrap = el('div', 'st-piano');
    const lo = 36, hi = 96; // C2 .. C7
    let whites = 0;
    for (let m = lo; m <= hi; m++) if (!BLACK.includes(m % 12)) whites++;
    const w = 100 / whites;
    let wi = 0;
    for (let m = lo; m <= hi; m++) {
      const black = BLACK.includes(m % 12);
      const k = el('div', 'st-key ' + (black ? 'black' : 'white'));
      k.dataset.midi = m;
      if (black) {
        k.style.left = (wi * w - w * 0.3) + '%';
        k.style.width = (w * 0.6) + '%';
      } else {
        k.style.left = (wi * w) + '%';
        k.style.width = w + '%';
        wi++;
      }
      k.appendChild(el('span', 'st-lab'));
      bindPointer(k, m);
      wrap.appendChild(k);
    }
    return wrap;
  }

  function labelPiano() {
    const base = 60 + 12 * shift;
    surface.querySelectorAll('.st-key').forEach(k => {
      const m = +k.dataset.midi;
      const i = m - base;
      const comp = i >= 0 && i < PIANO_KEYS.length ? PIANO_KEYS[i].toUpperCase() : '';
      const cName = m % 12 === 0 ? 'C' + (m / 12 - 1) : '';
      k.querySelector('.st-lab').textContent = [comp, cName].filter(Boolean).join('\n');
    });
  }

  // ---------- Guitar ----------
  function buildGuitar() {
    const OPEN = [64, 59, 55, 50, 45, 40]; // strings from high E (top) to low E
    const FRETS = 12;
    const board = el('div', 'st-guitar');
    const neck = el('div', 'st-neck');
    OPEN.forEach((open, si) => {
      const row = el('div', 'st-string');
      row.style.setProperty('--thick', (1 + si * 0.7) + 'px');
      for (let f = 0; f <= FRETS; f++) {
        const cell = el('button', 'st-fret' + (f === 0 ? ' open' : ''));
        cell.type = 'button';
        cell.dataset.midi = open + f;
        const p = Reverse.spellMidi(open + f, keyCtx().key);
        cell.appendChild(el('span', 'st-fn', p.letter + Solfa.accStr(p.acc).replace(/#/g, '♯').replace(/b/g, '♭')));
        cell.setAttribute('aria-label', `String ${si + 1}, fret ${f}`);
        bindPointer(cell, open + f);
        row.appendChild(cell);
      }
      neck.appendChild(row);
    });
    board.appendChild(neck);
    const marks = el('div', 'st-marks');
    for (let f = 0; f <= FRETS; f++) {
      const m = el('span', 'st-mark');
      m.textContent = f === 0 ? 'open' : f;
      if ([3, 5, 7, 9].includes(f)) m.classList.add('dot');
      if (f === 12) m.classList.add('dot', 'double');
      marks.appendChild(m);
    }
    board.appendChild(marks);
    return board;
  }

  // ---------- Saxophone ----------
  function buildSax() {
    const c = keyCtx();
    const wrap = el('div', 'st-sax');
    const rows = [el('div', 'st-row'), el('div', 'st-row')];
    let i = 0;
    [[0, [0, 1, 2, 3, 4, 5, 6]], [1, [0, 1, 2, 3, 4, 5, 6, 7]]].forEach(([oct, degs], r) => {
      degs.forEach(d => {
        const degree = d % 7;
        const octave = oct + (d === 7 ? 1 : 0);
        const midi = Solfa.pitch({ degree, shift: 0, octave }, c.key, c.dohOct).midi;
        const syl = 'drmfslt'[degree];
        const marks = octave > 0 ? "'".repeat(octave) : '';
        const pad = el('button', 'st-pad');
        pad.type = 'button';
        pad.dataset.midi = midi;
        pad.dataset.key = SAX_KEYS[i++];
        pad.appendChild(el('span', 'st-pad-syl', syl + marks));
        pad.appendChild(el('span', 'st-pad-name', NAMES[syl]));
        pad.appendChild(el('span', 'st-pad-key', pad.dataset.key.toUpperCase()));
        bindPointer(pad, midi);
        rows[r].appendChild(pad);
      });
    });
    wrap.appendChild(rows[1]);
    wrap.appendChild(rows[0]);
    return wrap;
  }

  // ---------- Switching ----------
  function setInstrument(name) {
    releaseAll();
    current = name;
    root.querySelectorAll('.st-tab').forEach(b => b.classList.toggle('active', b.dataset.inst === name));
    surface.innerHTML = '';
    surface.dataset.inst = name;
    surface.appendChild(name === 'piano' ? buildPiano() : name === 'guitar' ? buildGuitar() : buildSax());
    if (name === 'piano') labelPiano();
    help.textContent = INST[name].help;
    Player.preload(INST[name].sound);
  }

  function build() {
    root = el('div', 'studio');
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Studio');

    const top = el('div', 'st-top');
    const brand = el('div', 'st-brand');
    brand.appendChild(el('span', 'st-clef', '𝄞'));
    brand.appendChild(el('span', null, "Bem's studio"));
    top.appendChild(brand);

    // Create = full studio; Play = live instruments
    const modes = el('div', 'st-tabs st-modes');
    [['create', 'Create'], ['play', 'Play']].forEach(([key, label]) => {
      const b = el('button', 'st-tab st-mode', label);
      b.type = 'button';
      b.dataset.mode = key;
      b.addEventListener('click', () => setMode(key));
      modes.appendChild(b);
    });
    top.appendChild(modes);

    const tabs = el('div', 'st-tabs st-insts');
    Object.entries(INST).forEach(([key, inst]) => {
      const b = el('button', 'st-tab', inst.label);
      b.type = 'button';
      b.dataset.inst = key;
      b.addEventListener('click', () => setInstrument(key));
      tabs.appendChild(b);
    });
    top.appendChild(tabs);

    display = el('div', 'st-display');
    display.appendChild(el('span', 'st-syl', 'Play a note'));
    top.appendChild(display);

    const tourBtn = el('button', 'st-close st-tour', 'Tour');
    tourBtn.type = 'button';
    tourBtn.addEventListener('click', () => Tour.start('studio'));
    top.appendChild(tourBtn);

    const close = el('button', 'st-close', 'Close');
    close.type = 'button';
    close.addEventListener('click', closeStudio);
    top.appendChild(close);

    surface = el('div', 'st-surface');
    help = el('p', 'st-help');
    playBox = el('div', 'st-playbox');
    playBox.appendChild(surface);
    playBox.appendChild(help);
    createBox = el('div', 'st-create');
    root.appendChild(top);
    root.appendChild(createBox);
    root.appendChild(playBox);
    document.body.appendChild(root);

    // Leaving full screen (Esc, or a browser message) keeps the studio open; Close or a second Esc closes it
  }

  function setMode(m) {
    mode = m;
    releaseAll();
    root.dataset.mode = m;
    root.querySelectorAll('.st-mode').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
    createBox.hidden = m !== 'create';
    playBox.hidden = m !== 'play';
    if (m === 'create') DAW.open(createBox);
    else { DAW.close(); setInstrument(current); Object.values(INST).forEach(i => Player.preload(i.sound)); }
  }

  function openStudio() {
    if (!root) build();
    isOpen = true;
    root.hidden = false;
    document.body.classList.add('studio-open');
    shift = 0;
    setMode(mode);
    if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
    stayAwake(true);
  }

  function closeStudio() {
    DAW.close();
    stayAwake(false);
    releaseAll();
    isOpen = false;
    root.hidden = true;
    document.body.classList.remove('studio-open');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  // ---------- Keyboard ----------
  function keyMidi(ch) {
    if (current === 'sax') {
      const pad = surface.querySelector(`.st-pad[data-key="${CSS.escape(ch)}"]`);
      return pad ? +pad.dataset.midi : null;
    }
    const i = PIANO_KEYS.indexOf(ch);
    return i < 0 ? null : 60 + 12 * shift + i;
  }

  let typed = '';
  document.addEventListener('keydown', e => {
    if (isOpen) {
      if (e.key === 'Escape') { if (!root.querySelector('dialog[open]')) closeStudio(); return; }
      if (mode === 'create') { DAW.handleKey(e, true); return; }
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const ch = e.key.toLowerCase();
      if (current === 'piano' && (ch === 'z' || ch === 'x')) {
        releaseAll();
        shift = Math.max(-2, Math.min(2, shift + (ch === 'x' ? 1 : -1)));
        labelPiano();
        return;
      }
      const midi = keyMidi(ch);
      if (midi != null) {
        e.preventDefault();
        const elem = current === 'sax' ? surface.querySelector(`.st-pad[data-key="${CSS.escape(ch)}"]`) : null;
        start('k' + ch, midi, elem);
      }
      return;
    }
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key.length !== 1) return;
    typed = (typed + e.key.toUpperCase()).slice(-3);
    if (typed === 'BEM') { typed = ''; openStudio(); }
  });
  document.addEventListener('keyup', e => {
    if (!isOpen) return;
    if (mode === 'create') { DAW.handleKey(e, false); return; }
    end('k' + e.key.toLowerCase());
  });

  // Touchscreens: while playing, hold-to-right-click menus, pinch zoom and text selection
  // would pop up over the keys. Switch them off on the instruments and inside the studio.
  const PLAY_AREAS = '.studio, #piano, .piano-wrap';
  document.addEventListener('contextmenu', e => {
    if (e.target.closest(PLAY_AREAS) && !e.target.closest('input, textarea, select')) e.preventDefault();
  });
  document.addEventListener('selectstart', e => {
    if (e.target.closest && e.target.closest(PLAY_AREAS) && !e.target.closest('input, textarea')) e.preventDefault();
  });
  document.addEventListener('touchstart', e => {
    if (e.touches.length > 1 && e.target.closest(PLAY_AREAS)) e.preventDefault();
  }, { passive: false });
  document.addEventListener('touchmove', e => {
    if (e.touches.length > 1 && e.target.closest(PLAY_AREAS)) e.preventDefault();
  }, { passive: false });

  // Keep the screen awake while the studio is open
  let wakeLock = null;
  async function stayAwake(on) {
    try {
      if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
      else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (err) { wakeLock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (isOpen && document.visibilityState === 'visible') stayAwake(true); });

  // Phones have no keyboard: tap the treble clef in the header three times quickly
  let taps = [];
  const clef = document.querySelector('.masthead .clef');
  if (clef) {
    clef.style.cursor = 'pointer';
    clef.addEventListener('click', () => {
      const now = Date.now();
      taps = taps.filter(t => now - t < 900);
      taps.push(now);
      if (taps.length >= 3) { taps = []; openStudio(); }
    });
  }
  window.addEventListener('blur', () => { if (isOpen) releaseAll(); });

  return { open: openStudio, close: closeStudio };
})();
