// "Convert" tab: read the input in one notation, show the staff, write any other notation, play it
(() => {
  const $ = id => document.getElementById(id);
  const input = $('solfaInput');
  const output = $('convOutput');
  const fromSel = $('fromFmt');
  const toSel = $('toFmt');
  const keySel = $('keySelect');
  const modeSel = $('modeSelect');
  const octSel = $('dohOctave');
  const timeSel = $('timeSig');
  const bpmInput = $('bpm');
  const playBtn = $('playBtn');

  const EXAMPLES = [
    `Key: C
Time: 4/4
| d : d : s : s | l : l : s : - | f : f : m : m | r : r : d : - |
| s : s : f : f | m : m : r : - | s : s : f : f | m : m : r : - ||`,
    `Title: Praise example
Key: G
Time: 4/4
S: | m : m : f : s | s : f : m : - | r : m : f : m | r : - : d : - ||
w: Praise the Lord, all ye na-tions, sing his glo-ry, A-men
A: | d : d : r : m | m : r : d : - | t_ : d : r : d | t_ : - : d : - ||
w: Praise the Lord, all ye na-tions, sing his glo-ry, A-men
T: | s_ : s_ : l_ : d | d : l_ : s_ : - | s_ : s_ : l_ : s_ | s_ : f_ : m_ : - ||
B: | d_ : d_ : d_ : d_ | d_ : f__ : d_ : - | s__ : d_ : f__ : d_ | s__ : - : d__ : - ||`,
    `Key: F
Time: 6/8
| d : - : r : m : - : f | s : - : - : m : - : - | l : - : s : f : - : r | d : - : - : - : - : - ||`
  ];
  let exampleIdx = 0;
  let current = null;

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = {
    get: k => { try { return localStorage.getItem('n2s.' + k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem('n2s.' + k, v); } catch (e) { /* storage unavailable */ } }
  };

  // ---------- Format pickers ----------
  Formats.LIST.forEach(f => fromSel.add(new Option(f.name, f.id)));
  Formats.TARGETS.forEach(f => toSel.add(new Option(f.name, f.id)));
  fromSel.value = store.get('from') || 'solfa';
  toSel.value = store.get('to') || 'letters';

  function showFormatUI() {
    const from = Formats.byId(fromSel.value);
    const to = Formats.byId(toSel.value);
    $('inTitle').textContent = from.title;
    input.placeholder = from.placeholder;
    document.querySelectorAll('[data-guide]').forEach(g => {
      g.hidden = !g.dataset.guide.split(' ').includes(from.id);
    });
    $('outSheet').hidden = to.id === 'staff';
    $('outTitle').textContent = to.id === 'staff' ? '' : to.name;
  }

  function defaults() {
    return { key: keySel.value, mode: modeSel.value, time: Solfa.parseTime(timeSel.value), dohOct: +octSel.value };
  }

  function ensureOption(sel, value) {
    if (![...sel.options].some(o => o.value === value)) sel.add(new Option(value, value));
    sel.value = value;
  }

  // Key, time and tempo written in the music win over the settings bar, and update it
  function syncSettings(h) {
    if (h.key && h.key !== keySel.value) ensureOption(keySel, h.key);
    if (h.time) {
      const t = Solfa.timeStr(h.time);
      if (t !== timeSel.value) ensureOption(timeSel, t);
    }
    const mode = h.mode || (h.key ? 'major' : null);
    if (mode && mode !== modeSel.value) modeSel.value = mode;
    if (h.tempo) bpmInput.value = h.tempo;
  }

  function keyLabel(score) {
    if (score.mode === 'minor') return `${Solfa.relativeMinor(score.key)} minor (doh is ${score.key})`;
    return `${score.key} major (doh is ${score.key})`;
  }

  const heads = score => score.parts.flatMap(p => p.measures.flatMap(m => m.events.filter(e => e.type === 'note' && !e.tiedFrom)));

  // ---------- Convert ----------
  function convert() {
    const from = fromSel.value;
    const to = toSel.value;
    const { score, errors, headers } = Formats.read(from, input.value, defaults());
    syncSettings(headers);

    try {
      errors.push(...StaffRenderer.renderScore($('staff'), score).errors);
    } catch (e) {
      errors.push('Staff drawing error: ' + e.message);
    }

    const info = [];
    if (score.title) info.push(score.title);
    if (score.parts.length) {
      info.push(keyLabel(score), Solfa.timeStr(score.time));
      if (score.parts.length > 1) info.push(`${score.parts.length} parts`);
    }
    $('scoreInfo').textContent = info.join(', ');

    // Write the chosen notation, then read it back so its letters can light up too
    if (to !== 'staff') {
      output.value = score.parts.length ? Formats.write(to, score, { bpm: +bpmInput.value }) : '';
      const back = Formats.read(to, output.value, defaults()).score;
      SolfaView.update(output, back);
      const a = heads(score);
      const b = heads(back);
      a.forEach((ev, i) => { ev._sv2 = b[i] ? b[i]._sv : null; });
    }

    $('errors').innerHTML = errors.map(e => `<li>${esc(e)}</li>`).join('');
    SolfaView.update(input, score);
    current = score;
    store.set('input', input.value);
  }

  // When a setting changes and the music has a matching heading, rewrite that heading
  function setHeader(name, value) {
    if (fromSel.value === 'abc') {
      if (name === 'Time') input.value = input.value.replace(/^M:.*$/m, `M:${value}`);
      if (name === 'Key' || name === 'Mode') {
        const k = modeSel.value === 'minor' ? Solfa.relativeMinor(keySel.value) + 'm' : keySel.value;
        input.value = input.value.replace(/^K:.*$/m, `K:${k}`);
      }
      return;
    }
    const re = name === 'Key' ? /^[ \t]*(key|doh)\b.*$/im : new RegExp(`^[ \\t]*${name}\\b.*$`, 'im');
    if (re.test(input.value)) {
      input.value = value == null ? input.value.replace(new RegExp(re.source + '\\n?', 'im'), '') : input.value.replace(re, `${name}: ${value}`);
    } else if (value != null && name === 'Mode' && /^[ \t]*(key|doh)\b.*$/im.test(input.value)) {
      input.value = input.value.replace(/^([ \t]*(key|doh)\b.*)$/im, `$1\nMode: ${value}`);
    }
  }

  keySel.addEventListener('change', () => { setHeader('Key', keySel.value); convert(); });
  timeSel.addEventListener('change', () => { setHeader('Time', timeSel.value); convert(); });
  modeSel.addEventListener('change', () => { setHeader('Mode', modeSel.value === 'minor' ? 'minor' : null); convert(); });
  octSel.addEventListener('change', convert);

  // Changing "From" rewrites what is in the box into the new notation, so nothing is lost
  let lastFrom = fromSel.value;
  fromSel.addEventListener('change', () => {
    if (input.value.trim() && current && current.parts.length) {
      input.value = Formats.write(fromSel.value, current, { bpm: +bpmInput.value });
    }
    lastFrom = fromSel.value;
    store.set('from', fromSel.value);
    showFormatUI();
    convert();
  });
  toSel.addEventListener('change', () => { store.set('to', toSel.value); showFormatUI(); convert(); });

  function swap() {
    if (toSel.value === 'staff') return;
    const out = output.value;
    const from = fromSel.value;
    fromSel.value = toSel.value;
    toSel.value = from;
    lastFrom = fromSel.value;
    input.value = out;
    store.set('from', fromSel.value);
    store.set('to', toSel.value);
    showFormatUI();
    convert();
  }
  $('swapBtn').addEventListener('click', swap);
  $('useOutBtn').addEventListener('click', swap);

  $('copyOutBtn').addEventListener('click', () => {
    activity('copied', { to: toSel.value, title: current && current.title });
    navigator.clipboard.writeText(output.value).then(() => {
      $('copyOutBtn').textContent = 'Copied';
      setTimeout(() => { $('copyOutBtn').textContent = 'Copy'; }, 1500);
    });
  });
  $('downloadOutBtn').addEventListener('click', () => {
    const f = Formats.byId(toSel.value);
    const name = ((current && current.title) || 'music').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'music';
    activity('downloaded', { to: toSel.value, title: current && current.title });
    const blob = new Blob([output.value], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}-${f.id}.${f.ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  let timer;
  const debounced = () => { clearTimeout(timer); timer = setTimeout(convert, 300); };
  input.addEventListener('input', debounced);
  window.addEventListener('resize', debounced);

  $('convertBtn').addEventListener('click', convert);
  $('exampleBtn').addEventListener('click', () => {
    exampleIdx = (exampleIdx + 1) % EXAMPLES.length;
    const solfa = EXAMPLES[exampleIdx];
    input.value = fromSel.value === 'solfa' ? solfa : Formats.write(fromSel.value, Solfa.parse(solfa, defaults()).score, { bpm: +bpmInput.value });
    convert();
  });

  playBtn.addEventListener('click', async () => {
    convert();
    if (!current || !current.parts.length) return;
    playBtn.disabled = true;
    playBtn.textContent = 'Loading…';
    try {
      const bpm = Math.min(240, Math.max(30, +bpmInput.value || 90));
      const p = Player.play(current, bpm, () => { playBtn.textContent = '▶ Play'; }, Solfa.beatQuarters(current.time));
      await Player.load();
      playBtn.textContent = '♪ Playing';
      if (Player.isFallback()) {
        $('errors').innerHTML += '<li>The instrument sounds could not be downloaded, so a basic synth is playing instead.</li>';
      }
      await p;
    } catch (e) {
      $('errors').innerHTML += `<li>Sound problem: ${esc(e.message || e)}</li>`;
      playBtn.textContent = '▶ Play';
    }
    playBtn.disabled = false;
  });
  $('stopBtn').addEventListener('click', () => { Player.stop(); playBtn.textContent = '▶ Play'; });

  // Recorded in the person's history when they are signed in
  function activity(action, detail) {
    window.dispatchEvent(new CustomEvent('app:activity', { detail: { action, detail } }));
  }

  // Used by My songs to save and open songs
  // ---------- Files: open MusicXML / MIDI / ABC, save MusicXML, MIDI, picture, PDF ----------
  const fileName = ext => `${((current && current.title) || 'music').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'music'}.${ext}`;
  function say(msg, bad) {
    $('errors').innerHTML = `<li class="${bad ? '' : 'ok'}">${esc(msg)}</li>`;
  }
  $('openFileBtn').addEventListener('click', () => $('openFileInput').click());
  $('openFileInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const r = await FileIO.open(file, +octSel.value);
      if (r.text != null) {
        if (r.kind === 'abc' && fromSel.value !== 'abc') { fromSel.value = 'abc'; lastFrom = 'abc'; store.set('from', 'abc'); showFormatUI(); }
        input.value = r.text;
      } else {
        if (r.bpm) bpmInput.value = Math.min(240, Math.max(30, r.bpm));
        input.value = Formats.write(fromSel.value, r.score, { bpm: +bpmInput.value });
      }
      convert();
      activity('opened', { title: (current && current.title) || file.name, kind: r.kind });
      const parts = current ? current.parts.length : 0;
      if (r.score) say(`Opened ${file.name} (${r.kind}${parts > 1 ? `, ${parts} parts` : ''}). Check the music: only the top line of each part is kept, and the first key and time are used.`);
    } catch (err) {
      say(err.message || "This file couldn't be opened.", true);
    }
  });
  document.querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', async () => {
    convert();
    if (!current || !current.parts.length) { say('There is no music to save yet. Type or open some first.', true); return; }
    const kind = b.dataset.export;
    const bpm = Math.min(240, Math.max(30, +bpmInput.value || 90));
    const label = b.textContent;
    b.disabled = true;
    b.textContent = 'Saving…';
    try {
      if (kind === 'musicxml') FileIO.download(new Blob([FileIO.writeMusicXML(current, bpm)], { type: 'application/vnd.recordare.musicxml+xml' }), fileName('musicxml'));
      if (kind === 'midi') FileIO.download(new Blob([FileIO.writeMIDI(current, bpm)], { type: 'audio/midi' }), fileName('mid'));
      if (kind === 'png') await FileIO.savePNG($('staff'), current.title, fileName('png'));
      if (kind === 'pdf') await FileIO.savePDF($('staff'), current.title, fileName('pdf'));
      activity('downloaded', { to: kind, title: current.title });
    } catch (err) {
      say(err.message || "That file couldn't be made.", true);
    }
    b.disabled = false;
    b.textContent = label;
  }));

  window.Converter = {
    score: () => current,
    state: () => ({ content: input.value, format: fromSel.value, title: (current && current.title) || '' }),
    load: ({ format, content }) => {
      fromSel.value = format;
      lastFrom = format;
      store.set('from', format);
      showFormatUI();
      input.value = content;
      convert();
    }
  };

  showFormatUI();
  const saved = store.get('input');
  if (saved && saved.trim()) input.value = saved;
  else input.value = fromSel.value === 'solfa' ? EXAMPLES[0] : Formats.write(fromSel.value, Solfa.parse(EXAMPLES[0], defaults()).score);
  convert();
})();
