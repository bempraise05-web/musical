// My songs (save, open, delete), Profile and history. Data lives in Supabase,
// and row-level security keeps each person's songs private to them.
const Library = (() => {
  const $ = id => document.getElementById(id);
  const db = Auth.client;
  const FORMAT_NAMES = { solfa: 'Solfa', letters: 'Letters', numbers: 'Numbers', abc: 'ABC' };
  const ACTION_TEXT = {
    saved: 'Saved', opened: 'Opened', copied: 'Copied', downloaded: 'Downloaded', deleted: 'Deleted', scanned: 'Scanned'
  };
  let songs = [];
  let currentSong = null; // { id, title } of the song open in Convert

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const when = iso => {
    const d = new Date(iso);
    const days = Math.floor((Date.now() - d) / 86400000);
    if (days < 1) return 'Today, ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (days < 2) return 'Yesterday';
    if (days < 7) return `${days} days ago`;
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  };

  // ---------- Panels ----------
  function showPanel(name) {
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + name));
    window.dispatchEvent(new Event('resize'));
    if (name === 'songs') loadSongs();
    if (name === 'profile') loadProfile();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function needsAccount(el) {
    if (db && Auth.user) return false;
    if (el) el.textContent = 'Saving needs sign-in, which is switched off until Supabase is connected.';
    return true;
  }

  // ---------- History ----------
  function log(action, detail) {
    if (!db || !Auth.user) return;
    db.from('activity').insert({ action, detail: detail || null }).then(({ error }) => {
      if (error) console.warn('History not saved:', error.message);
    });
  }

  // ---------- Songs ----------
  async function loadSongs() {
    const list = $('songList');
    if (needsAccount($('songsEmpty'))) { $('songsEmpty').hidden = false; list.innerHTML = ''; return; }
    list.innerHTML = '<li class="loading">Loading your songs…</li>';
    const { data, error } = await db.from('songs').select('id,title,format,updated_at').order('updated_at', { ascending: false });
    if (error) { list.innerHTML = `<li class="error">Couldn't load your songs: ${esc(error.message)}</li>`; return; }
    songs = data;
    renderSongs();
  }

  function renderSongs() {
    const q = $('songSearch').value.trim().toLowerCase();
    const shown = songs.filter(s => !q || s.title.toLowerCase().includes(q));
    $('songsCount').textContent = songs.length ? `${songs.length} saved` : '';
    $('songsEmpty').textContent = songs.length ? 'No songs match your search.' : 'No saved songs yet. Convert something, then press Save.';
    $('songsEmpty').hidden = shown.length > 0;
    $('songList').innerHTML = shown.map(s => `
      <li class="song" data-id="${s.id}">
        <button class="song-open" type="button" data-act="open">
          <span class="song-title">${esc(s.title)}</span>
          <span class="song-meta"><span class="badge">${FORMAT_NAMES[s.format] || s.format}</span> ${when(s.updated_at)}</span>
        </button>
        <button class="song-del" type="button" data-act="delete" aria-label="Delete ${esc(s.title)}" title="Delete">✕</button>
      </li>`).join('');
  }

  async function openSong(id) {
    const { data, error } = await db.from('songs').select('id,title,format,content').eq('id', id).single();
    if (error) { alert("Couldn't open that song: " + error.message); return; }
    currentSong = { id: data.id, title: data.title };
    Converter.load({ format: data.format, content: data.content });
    showPanel('solfa');
    log('opened', { title: data.title });
  }

  async function deleteSong(id) {
    const s = songs.find(x => x.id === id);
    if (!s || !confirm(`Delete "${s.title}"? This can't be undone.`)) return;
    const { error } = await db.from('songs').delete().eq('id', id);
    if (error) { alert("Couldn't delete: " + error.message); return; }
    if (currentSong && currentSong.id === id) currentSong = null;
    songs = songs.filter(x => x.id !== id);
    renderSongs();
    log('deleted', { title: s.title });
  }

  // ---------- Save dialog ----------
  function openSave() {
    const dlg = $('saveDialog');
    const st = Converter.state();
    $('saveMsg').textContent = '';
    if (!st.content.trim()) { flash('Type or paste some music first.'); return; }
    if (needsAccount(null)) { flash('Saving needs sign-in, which is switched off until Supabase is connected.'); return; }
    $('saveTitle').value = (currentSong && currentSong.title) || st.title || '';
    $('saveNewBtn').hidden = !currentSong;
    $('saveConfirm').textContent = currentSong ? 'Save changes' : 'Save';
    dlg.showModal();
    $('saveTitle').focus();
  }

  async function doSave(asNew) {
    const st = Converter.state();
    const title = $('saveTitle').value.trim() || st.title || 'Untitled';
    const row = { title, format: st.format, content: st.content };
    $('saveMsg').textContent = 'Saving…';
    const q = currentSong && !asNew
      ? db.from('songs').update(row).eq('id', currentSong.id).select('id,title').single()
      : db.from('songs').insert(row).select('id,title').single();
    const { data, error } = await q;
    if (error) { $('saveMsg').textContent = "Couldn't save: " + error.message; return; }
    currentSong = { id: data.id, title: data.title };
    $('saveDialog').close();
    flash(`Saved "${data.title}" to My songs.`);
    log('saved', { title: data.title, format: st.format });
  }

  function flash(text) {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(flash.t);
    flash.t = setTimeout(() => { el.hidden = true; }, 3000);
  }

  // ---------- Profile ----------
  async function loadProfile() {
    const u = Auth.user;
    if (!db || !u) {
      $('profName').value = '';
      $('profEmail').value = '';
      $('profMsg').textContent = 'Profiles need sign-in, which is switched off until Supabase is connected.';
      $('historyList').innerHTML = '';
      return;
    }
    $('profEmail').value = u.email || '';
    $('profSince').textContent = new Date(u.created_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
    $('profMsg').textContent = '';
    const [prof, count, hist] = await Promise.all([
      db.from('profiles').select('full_name').eq('id', u.id).maybeSingle(),
      db.from('songs').select('id', { count: 'exact', head: true }),
      db.from('activity').select('action,detail,created_at').order('created_at', { ascending: false }).limit(30)
    ]);
    $('profName').value = (prof.data && prof.data.full_name) || '';
    $('profSongs').textContent = count.count != null ? count.count : '–';
    const rows = hist.data || [];
    $('historyList').innerHTML = rows.length
      ? rows.map(h => {
        const d = h.detail || {};
        const what = d.title ? `"${esc(d.title)}"` : d.to ? `as ${esc(FORMAT_NAMES[d.to] || d.to)}` : '';
        return `<li><span class="h-act">${ACTION_TEXT[h.action] || esc(h.action)}</span> ${what}<span class="h-when">${when(h.created_at)}</span></li>`;
      }).join('')
      : '<li class="empty">Nothing yet. Your saves, downloads and copies will show here.</li>';
  }

  async function saveName(e) {
    e.preventDefault();
    if (!db || !Auth.user) return;
    const full_name = $('profName').value.trim();
    if (!full_name) { $('profMsg').textContent = 'Enter your name.'; return; }
    const [{ error }] = await Promise.all([
      db.from('profiles').update({ full_name }).eq('id', Auth.user.id),
      db.auth.updateUser({ data: { full_name } })
    ]);
    $('profMsg').textContent = error ? "Couldn't save: " + error.message : 'Saved.';
  }

  // ---------- Wiring ----------
  function init() {
    document.querySelectorAll('[data-panel]').forEach(b => b.addEventListener('click', () => { Auth.closeMenu(); showPanel(b.dataset.panel); }));
    document.querySelector('.tab[data-tab="songs"]').addEventListener('click', loadSongs);
    $('songSearch').addEventListener('input', renderSongs);
    $('songList').addEventListener('click', e => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.closest('.song').dataset.id;
      if (btn.dataset.act === 'open') openSong(id); else deleteSong(id);
    });
    $('saveBtn').addEventListener('click', openSave);
    $('saveForm').addEventListener('submit', e => {
      e.preventDefault();
      doSave(e.submitter && e.submitter.value === 'new');
    });
    $('saveCancel').addEventListener('click', () => $('saveDialog').close());
    $('profileForm').addEventListener('submit', saveName);
    window.addEventListener('app:activity', e => log(e.detail.action, e.detail.detail));
    Auth.onChange(u => { if (!u) { songs = []; currentSong = null; } });
  }

  init();
  return { showPanel, log };
})();
