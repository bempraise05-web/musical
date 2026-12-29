// Page layout: tabs, instrument picker and sound mode
(() => {
  const $ = id => document.getElementById(id);

  // Tabs
  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + btn.dataset.tab));
      window.dispatchEvent(new Event('resize'));
    });
  });

  // Instrument picker
  const sel = $('instrumentSelect');
  Player.INSTRUMENTS.forEach(group => {
    const og = document.createElement('optgroup');
    og.label = group.family;
    group.items.forEach(it => {
      const o = document.createElement('option');
      o.value = it.value;
      o.textContent = it.label;
      og.appendChild(o);
    });
    sel.appendChild(og);
  });

  const status = $('soundStatus');
  function loadSelected() {
    const name = sel.value;
    status.textContent = `Loading ${Player.labelOf(name)}…`;
    status.className = 'status loading';
    Player.setInstrument(name).then(() => {
      if (sel.value !== name) return;
      if (Player.isFallback()) {
        status.textContent = `Couldn't download ${Player.labelOf(name)}, so a basic synth will play`;
        status.className = 'status warn';
      } else {
        status.textContent = `${Player.labelOf(name)} ready`;
        status.className = 'status ok';
      }
    }).catch(e => {
      status.textContent = e.message;
      status.className = 'status warn';
    });
  }
  sel.addEventListener('change', loadSelected);

  // Sound mode
  $('soundMode').addEventListener('change', e => Player.setMode(e.target.value));
  Player.setMode($('soundMode').value);

  // Settings summary + fold on phones
  const settings = $('settings');
  const toggle = $('settingsToggle');
  function summarize() {
    const inst = sel.options[sel.selectedIndex] ? Player.labelOf(sel.value) : '';
    const mode = { instrument: '', voice: ', singing', both: ' and voice' }[$('soundMode').value];
    $('settingsSummary').textContent =
      `Key ${$('keySelect').value}${$('modeSelect').value === 'minor' ? ' minor mode' : ''}, ${$('timeSig').value}, ${$('bpm').value} bpm, ${inst}${mode}`;
  }
  toggle.addEventListener('click', () => {
    const open = settings.classList.toggle('open');
    toggle.setAttribute('aria-expanded', open);
  });
  ['keySelect', 'modeSelect', 'dohOctave', 'timeSig', 'bpm', 'instrumentSelect', 'soundMode'].forEach(id => {
    $(id).addEventListener('change', summarize);
    $(id).addEventListener('input', summarize);
  });
  summarize();

  // Phones: guides start folded, hint says "tap", piano starts at middle C
  const small = window.matchMedia('(max-width: 820px)').matches;
  if (small) document.querySelectorAll('details.guide').forEach(d => d.removeAttribute('open'));

  // Guides step aside once someone knows the site: after use on 3 different days,
  // or when they press "Got it". A ? button next to the heading brings a guide back.
  const mem = {
    get: k => { try { return localStorage.getItem('n2s.' + k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem('n2s.' + k, v); } catch (e) { /* storage unavailable */ } }
  };
  const today = new Date().toISOString().slice(0, 10);
  let days = [];
  try { days = JSON.parse(mem.get('days') || '[]'); } catch (e) { days = []; }
  if (!days.includes(today)) { days.push(today); mem.set('days', JSON.stringify(days.slice(-10))); }
  const guidesOff = () => mem.get('guides') === 'off' || days.length >= 3;

  const guides = [...document.querySelectorAll('details.guide')];
  const helpBtns = [...document.querySelectorAll('.help-btn')];
  function applyGuides() {
    const off = guidesOff();
    guides.forEach(g => { g.hidden = off; });
    helpBtns.forEach(b => { b.hidden = !off; b.setAttribute('aria-expanded', 'false'); });
  }
  document.querySelectorAll('.guide-dismiss').forEach(btn => btn.addEventListener('click', () => {
    mem.set('guides', 'off');
    applyGuides();
  }));
  helpBtns.forEach(btn => btn.addEventListener('click', () => {
    const g = document.querySelector(`#${btn.dataset.help} details.guide`);
    const show = g.hidden;
    g.hidden = !show;
    g.open = show;
    btn.setAttribute('aria-expanded', String(show));
    if (show) g.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }));
  applyGuides();
  if (window.matchMedia('(hover: none)').matches) $('editorHint').textContent = 'Tap the staff to add a note';
  document.querySelector('.tab[data-tab="staff"]').addEventListener('click', () => {
    requestAnimationFrame(() => Editor.centerPiano());
  });

  loadSelected();
})();
