// Sign-in: everyone signs in (email + password, or Google) before using the site.
// Uses Supabase Auth. If js/config.js is not filled in yet, the site runs in test mode
// with sign-in switched off, so it can still be tried locally.
const Auth = (() => {
  const $ = id => document.getElementById(id);
  const cfg = window.APP_CONFIG || {};
  const filled = v => typeof v === 'string' && v && !/PASTE_/.test(v);
  const configured = filled(cfg.supabaseUrl) && filled(cfg.supabaseAnonKey);
  const client = configured && window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;

  let user = null;
  const listeners = [];
  const gate = $('authGate');
  const form = $('authForm');
  const submitBtn = $('authSubmit');
  const here = () => window.location.origin + window.location.pathname;

  const VIEWS = {
    signin: { title: 'Welcome back', lede: 'Sign in to convert, play and save your music.', submit: 'Sign in' },
    signup: { title: 'Create your account', lede: 'It takes a minute. Then convert, play and keep all your songs.', submit: 'Create account' },
    forgot: { title: 'Reset your password', lede: "Enter your email and we'll send you a link to choose a new password.", submit: 'Send reset link' },
    reset: { title: 'Choose a new password', lede: 'Use at least 8 characters.', submit: 'Save new password' },
    check: { title: 'Check your email', lede: '', submit: '' }
  };

  function setView(v, lede) {
    gate.dataset.view = v;
    $('gateTitle').textContent = VIEWS[v].title;
    $('gateLede').textContent = lede || VIEWS[v].lede;
    submitBtn.textContent = VIEWS[v].submit;
    gate.querySelectorAll('[data-for]').forEach(el => { el.hidden = !el.dataset.for.split(' ').includes(v); });
    $('authPassword').autocomplete = v === 'signin' ? 'current-password' : 'new-password';
    msg('');
  }

  function msg(text, kind) {
    const el = $('authMsg');
    el.textContent = text;
    el.className = 'auth-msg' + (kind ? ' ' + kind : '');
  }

  function showGate(view, lede) {
    document.body.classList.add('gated');
    gate.hidden = false;
    setView(view, lede);
  }
  function hideGate() {
    document.body.classList.remove('gated');
    gate.hidden = true;
  }

  // Supabase's messages, in plain words
  function friendly(m) {
    const s = String(m || '');
    if (/invalid login credentials/i.test(s)) return "That email and password don't match. Try again, or reset your password.";
    if (/already registered|already exists/i.test(s)) return 'There is already an account with this email. Sign in instead.';
    if (/email not confirmed/i.test(s)) return 'Please confirm your email first. Open the link we sent you.';
    if (/password should be at least|weak password/i.test(s)) return 'Choose a longer password: at least 8 characters.';
    if (/rate limit|too many/i.test(s)) return 'Too many tries. Wait a minute, then try again.';
    if (/failed to fetch|network/i.test(s)) return "Can't reach the sign-in service. Check your internet connection.";
    if (/provider is not enabled/i.test(s)) return 'Google sign-in is not switched on yet. Use email for now.';
    return s || 'Something went wrong. Please try again.';
  }

  async function submit(e) {
    e.preventDefault();
    const v = gate.dataset.view;
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    const name = $('authName').value.trim();
    if (v !== 'reset' && !/^\S+@\S+\.\S+$/.test(email)) { msg('Enter a valid email address.', 'error'); return; }
    if ((v === 'signup' || v === 'reset') && password.length < 8) { msg('Choose a password with at least 8 characters.', 'error'); return; }
    if (v === 'signup' && !name) { msg('Enter your name.', 'error'); return; }
    if (v === 'signin' && !password) { msg('Enter your password.', 'error'); return; }

    submitBtn.disabled = true;
    try {
      if (v === 'signin') {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (v === 'signup') {
        const { data, error } = await client.auth.signUp({
          email, password, options: { data: { full_name: name }, emailRedirectTo: here() }
        });
        if (error) throw error;
        if (!data.session) setView('check', `We sent a link to ${email}. Open it to finish creating your account.`);
      } else if (v === 'forgot') {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: here() });
        if (error) throw error;
        setView('check', `If ${email} has an account, a reset link is on its way.`);
      } else if (v === 'reset') {
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        hideGate();
      }
    } catch (err) {
      msg(friendly(err.message), 'error');
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function google() {
    msg('');
    const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } });
    if (error) msg(friendly(error.message), 'error');
  }

  // ---------- Account button and menu ----------
  function initials(u) {
    const n = (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || u.email || '?';
    return n.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  }
  function renderAccount() {
    const btn = $('accountBtn');
    btn.hidden = !user;
    if (!user) { $('accountMenu').hidden = true; return; }
    btn.textContent = initials(user);
    $('amName').textContent = (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || 'Your account';
    $('amEmail').textContent = user.email || '';
  }
  function toggleMenu(open) {
    const menu = $('accountMenu');
    const show = open == null ? menu.hidden : open;
    menu.hidden = !show;
    $('accountBtn').setAttribute('aria-expanded', String(show));
  }

  function setUser(u) {
    user = u;
    renderAccount();
    listeners.forEach(f => f(user));
  }

  function init() {
    form.addEventListener('submit', submit);
    gate.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => setView(b.dataset.go)));
    $('googleBtn').addEventListener('click', google);
    $('accountBtn').addEventListener('click', e => { e.stopPropagation(); toggleMenu(); });
    document.addEventListener('click', e => { if (!e.target.closest('#accountMenu')) toggleMenu(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') toggleMenu(false); });
    $('signOutBtn').addEventListener('click', async () => { toggleMenu(false); if (client) await client.auth.signOut(); });

    if (!configured) {
      // Test mode: sign-in switched off until Supabase is connected
      hideGate();
      $('devBanner').hidden = false;
      return;
    }
    if (!client) {
      showGate('signin');
      msg("Can't reach the sign-in service. Check your internet connection and refresh.", 'error');
      return;
    }

    client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') { setUser(session ? session.user : null); showGate('reset'); return; }
      const u = session ? session.user : null;
      if (u) hideGate(); else if (gate.hidden || gate.dataset.view !== 'check') showGate('signin');
      if ((u && u.id) !== (user && user.id)) setUser(u);
    });
    client.auth.getSession().then(({ data }) => {
      const u = data.session ? data.session.user : null;
      if (u) hideGate(); else showGate(gate.dataset.view === 'check' ? 'check' : 'signin');
      setUser(u);
    });
  }

  init();
  return {
    client,
    configured,
    get user() { return user; },
    onChange(f) { listeners.push(f); if (user) f(user); },
    closeMenu: () => toggleMenu(false)
  };
})();
