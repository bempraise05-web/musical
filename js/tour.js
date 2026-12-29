// Guided tours: highlight one part of the screen at a time and explain it.
// Open with "Show me around" in the header (or "Tour" inside Bem's Studio). Esc or ✕ ends a tour.
const Tour = (() => {
  const q = s => document.querySelector(s);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const tab = name => () => { const b = q(`.tab[data-tab="${name}"]`); if (b) b.click(); };
  const small = () => window.matchMedia('(max-width: 820px)').matches;
  const openSettings = () => { if (small() && !q('#settings').classList.contains('open')) q('#settingsToggle').click(); };
  const closeSettings = () => { if (small() && q('#settings').classList.contains('open')) q('#settingsToggle').click(); };
  const openStudio = () => { if (q('.studio') && !q('.studio').hidden) return; Studio.open(); };
  const studioMode = m => () => { openStudio(); const b = q(`.st-mode[data-mode="${m}"]`); if (b && !b.classList.contains('active')) b.click(); };
  const daw = s => `.st-create ${s}`;

  const TOURS = {
    convert: {
      name: 'The converter',
      steps: [
        { before: tab('solfa'), sel: '.hub-bar', title: 'Pick what you have and what you want', text: 'From is the notation you will type or paste. To is what you want it turned into: tonic solfa, letter names, numbered notation, ABC, or staff notation only.' },
        { sel: '#swapBtn', title: 'Swap', text: 'Turns the result into your new input and flips From and To, so you can convert back the other way.' },
        { sel: '#solfaInput', title: 'Type or paste your music here', text: 'The page converts as you type. Headings like Key: G or Time: 6/8, voice parts like S: A: T: B:, and words on a w: line are all understood.' },
        { sel: '.guide-wide, .title-row .help-btn', title: 'Typing guide', text: 'Shows how to write notes, beats and rests for the notation you chose. After a few visits it hides itself; the round ? button brings it back.' },
        { sel: '#outSheet', title: 'Your converted music', text: 'Copy it, download it as a file, or press Use as input to keep working from it.' },
        { sel: '#panel-solfa .score', title: 'Staff notation', text: 'Every conversion is drawn on the staff too, with the solfa under each note and the words under that.' },
        { sel: '.export-row', title: 'Save as a file', text: 'MusicXML opens in notation programs, MIDI in music apps and keyboards, Picture gives a PNG of the staff, and PDF a page you can print.' },
        { sel: '#playBtn', title: 'Play it', text: 'Hear the music. Each note lights up on the staff and in both text boxes as it plays.' },
        { sel: '#openFileBtn', title: 'Open a music file', text: 'Bring in a MusicXML file from MuseScore, Sibelius or Finale, a MIDI file, or an ABC or text file. It is written out in the notation you chose under From.' },
        { sel: '#saveBtn', title: 'Save to My songs', text: 'Keeps this song in your account so you can open it later on any device.' },
        { before: openSettings, sel: small() ? '#settings' : '.settings-inner', title: 'Settings for every tab', text: 'Key and mode (major doh or minor lah), time, tempo, the instrument that plays, and whether you hear the instrument, a singing voice, or both.' },
        { before: closeSettings, sel: '#errors', title: 'Messages', text: 'If something in your music could not be read, it is explained here, with the bar it is in.' }
      ]
    },
    draw: {
      name: 'Draw and play notes',
      steps: [
        { before: tab('staff'), sel: '#panel-staff .controls', title: 'Choose before you add', text: 'Pick how long the next note is, and whether it is sharp, flat, natural, or follows the key signature.' },
        { sel: '#editorStaffBox', title: 'Click the staff', text: 'Click or tap a line or space to add a note there. The note is spoken and drawn with its solfa underneath.' },
        { sel: '.piano-dock', title: 'Or play the piano', text: 'Each key you press is added as the next note, using the length you chose.' },
        { sel: '#panel-staff .buttons', title: 'Play, rest, undo, clear', text: 'Hear what you wrote, add a rest, take back the last note, or start again.' },
        { sel: '#solfaOutput', title: 'Your solfa, written for you', text: 'Everything you add is turned into tonic solfa here, with beats and bars.' },
        { sel: '#useSolfaBtn', title: 'Open in Convert', text: 'Sends this solfa to the Convert tab, where you can turn it into any other notation.' }
      ]
    },
    library: {
      name: 'My songs and profile',
      steps: [
        { before: tab('songs'), sel: '#panel-songs .sheet', title: 'My songs', text: 'Every song you save appears here. Tap one to open it in Convert, use ✕ to delete it, or search by title.' },
        { sel: '#accountBtn', title: 'Your account', text: 'Your initials. Tap for My songs, Profile and history, and Sign out.' },
        { before: () => { const b = q('[data-panel="profile"]'); if (b) b.click(); }, sel: '#profileForm', title: 'Profile', text: 'Change the name shown on your account.' },
        { sel: '#historyList', title: 'History', text: 'A record of what you saved, opened, copied and downloaded, newest first.' },
        { sel: '.site-foot', title: 'Credits', text: 'Who made the sounds and tools this site uses, and their licences.' }
      ]
    },
    studio: {
      name: "Bem's Studio",
      hidden: true,
      steps: [
        { before: studioMode('create'), sel: '.st-modes', title: 'Create and Play', text: 'Create is the full studio for building songs. Play gives you a big piano, guitar and saxophone to play live.' },
        { sel: daw('.d-transport .d-group:nth-child(1)'), title: 'Stop, play, record', text: 'Space plays and pauses. Record (or the R key) counts you in for one bar, then records what you play onto the selected track.' },
        { sel: daw('.d-transport .d-group:nth-child(2)'), title: 'Loop, click and snap', text: 'Loop repeats the bars you choose. Click is the metronome. Snap lines up recorded notes with the grid.' },
        { sel: daw('.d-transport .d-group:nth-child(3)'), title: 'Song settings', text: 'Tempo, time signature, the key (used for the solfa labels) and how many bars long the song is.' },
        { sel: daw('.d-transport .d-group:nth-child(4)'), title: 'Undo, name, save', text: 'Undo and redo any change. Name your song, save it to your account, open a saved one, or start a new one.' },
        { sel: daw('.d-heads'), title: 'Tracks', text: 'Each row is a track: its name, instrument or kit, M to mute, S to hear it alone, volume and left-right balance.' },
        { sel: daw('.d-add'), title: 'Add tracks', text: 'Add as many instrument, drum and sound tracks as you need.' },
        { sel: daw('.d-ruler'), title: 'Timeline', text: 'Bar numbers. Click one to start playing from there. The orange line shows where you are.' },
        { sel: daw('.d-edbar'), title: 'Editor tools', text: 'Switch between Notes and Play keys, set the grid and note length, zoom, copy bars, and delete or clear notes.' },
        { sel: daw('.d-editor'), title: 'Write the music', text: 'Piano roll: click to add a note, drag to lengthen or move it, double-click to delete. The keys on the left show letter names and solfa. On a drum track, click or drag across the grid to paint a beat.' },
        { sel: daw('.d-sndbtn'), title: 'Sounds', text: 'Opens a sound track and the library of about 2,400 recorded sounds: drums, bells, voices, water, machines and more. Listen first, then add them to the song.' },
        { sel: daw('.d-seg [data-view="keys"]'), title: 'Play keys', text: 'An on-screen keyboard or drum pads. Your computer keys (A W S E D F…) and a USB MIDI keyboard play the selected track too.' },
        { sel: '.st-tour', title: 'Come back any time', text: 'Press Tour to see this again. Close or Esc leaves the studio.' }
      ]
    }
  };

  let tour = null;
  let idx = 0;
  let target = null;
  let ui = null;
  let raf = 0;

  function build() {
    ui = {
      block: document.createElement('div'),
      spot: document.createElement('div'),
      card: document.createElement('div')
    };
    ui.block.className = 'tour-block';
    ui.spot.className = 'tour-spot';
    ui.card.className = 'tour-card';
    ui.card.setAttribute('role', 'dialog');
    ui.card.setAttribute('aria-live', 'polite');
    ui.card.innerHTML = `
      <div class="tour-top"><span class="tour-count"></span><button class="tour-x" type="button" aria-label="End tour">✕</button></div>
      <h3 class="tour-title"></h3>
      <p class="tour-text"></p>
      <div class="tour-btns"><button class="tour-back" type="button">Back</button><button class="tour-next" type="button">Next</button></div>`;
    document.body.append(ui.block, ui.spot, ui.card);
    ui.card.querySelector('.tour-x').addEventListener('click', end);
    ui.card.querySelector('.tour-back').addEventListener('click', () => go(idx - 1, -1));
    ui.card.querySelector('.tour-next').addEventListener('click', () => (idx >= tour.steps.length - 1 ? end() : go(idx + 1, 1)));
    ui.block.addEventListener('click', e => e.stopPropagation());
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    document.addEventListener('keydown', e => {
      if (!tour) return;
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); end(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); ui.card.querySelector('.tour-next').click(); }
      else if (e.key === 'ArrowLeft') { e.stopPropagation(); e.preventDefault(); if (idx > 0) go(idx - 1, -1); }
      else e.stopPropagation();
    }, true);
  }

  const visible = el => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  async function go(n, dir) {
    if (n < 0 || n >= tour.steps.length) { end(); return; }
    idx = n;
    const step = tour.steps[n];
    // In full screen only the full-screen element is drawn, so the tour has to live inside it
    const host = document.fullscreenElement || document.body;
    if (ui.card.parentNode !== host) host.append(ui.block, ui.spot, ui.card);
    ui.card.classList.add('moving');
    if (step.before) { try { step.before(); } catch (e) { /* keep going */ } await wait(320); }
    target = step.sel.split(',').map(s => q(s.trim())).find(visible) || null;
    if (!target) { go(n + dir, dir); return; }
    target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    await wait(260);
    ui.card.querySelector('.tour-count').textContent = `${n + 1} of ${tour.steps.length}`;
    ui.card.querySelector('.tour-title').textContent = step.title;
    ui.card.querySelector('.tour-text').textContent = step.text;
    ui.card.querySelector('.tour-back').hidden = n === 0;
    ui.card.querySelector('.tour-next').textContent = n === tour.steps.length - 1 ? 'Done' : 'Next';
    place();
    ui.card.classList.remove('moving');
    ui.card.querySelector('.tour-next').focus({ preventScroll: true });
  }

  function place() {
    if (!tour || !target) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const r = target.getBoundingClientRect();
      const pad = 6;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const top = Math.max(4, r.top - pad);
      const left = Math.max(4, r.left - pad);
      const w = Math.min(vw - 8, r.right + pad) - left;
      const h = Math.min(vh - 8, r.bottom + pad) - top;
      Object.assign(ui.spot.style, { top: top + 'px', left: left + 'px', width: w + 'px', height: h + 'px' });
      const card = ui.card;
      if (vw < 640) {
        // Phones: dock the card at the top or bottom, away from the highlight
        const below = top + h / 2 < vh / 2;
        Object.assign(card.style, { left: '12px', right: '12px', width: 'auto', top: below ? 'auto' : '12px', bottom: below ? '12px' : 'auto' });
        return;
      }
      const cw = Math.min(360, vw - 24);
      const ch = card.offsetHeight || 170;
      let ct = top + h + 12;
      if (ct + ch > vh - 12) ct = top - ch - 12;
      if (ct < 12) ct = Math.min(vh - ch - 12, Math.max(12, top + 12));
      let cl = left + w / 2 - cw / 2;
      cl = Math.max(12, Math.min(vw - cw - 12, cl));
      Object.assign(card.style, { width: cw + 'px', left: cl + 'px', top: ct + 'px', right: 'auto', bottom: 'auto' });
    });
  }

  function start(name) {
    if (!ui) build();
    tour = TOURS[name];
    if (!tour) return;
    closeMenu();
    document.body.classList.add('touring');
    ui.block.hidden = ui.spot.hidden = ui.card.hidden = false;
    go(0, 1);
  }

  function end() {
    tour = null;
    target = null;
    document.body.classList.remove('touring');
    if (ui) ui.block.hidden = ui.spot.hidden = ui.card.hidden = true;
  }

  // Header button and menu
  function closeMenu() {
    const m = q('#tourMenu');
    if (m) m.hidden = true;
    const b = q('#tourBtn');
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function initMenu() {
    const btn = q('#tourBtn');
    const menu = q('#tourMenu');
    if (!btn || !menu) return;
    menu.innerHTML = Object.entries(TOURS).filter(([, t]) => !t.hidden)
      .map(([k, t]) => `<button type="button" role="menuitem" data-tour="${k}">${t.name}</button>`).join('');
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });
    menu.addEventListener('click', e => { const b = e.target.closest('[data-tour]'); if (b) start(b.dataset.tour); });
    document.addEventListener('click', e => { if (!e.target.closest('#tourMenu, #tourBtn')) closeMenu(); });
  }
  initMenu();

  return { start, end, get active() { return !!tour; } };
})();
