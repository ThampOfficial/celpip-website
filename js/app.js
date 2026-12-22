// App shell: routing, sign-in, home + score history, pricing, account.
(function () {
  const { $, $$, esc, ask, tell, toast, fmtDate, money, promptBox } = window.UI;
  const C = window.CELPIP_CONFIG || {};
  const S = window.Supa;
  const state = { tests: null, attempts: [], status: null };
  const MODS = [['listening', 'Listening'], ['reading', 'Reading'], ['writing', 'Writing'], ['speaking', 'Speaking']];
  const views = ['auth', 'home', 'test', 'page'];
  function view(v) { views.forEach((x) => $('#' + x).classList.toggle('hidden', x !== v)); document.body.dataset.view = v; }

  // ---------- data ----------
  async function loadTests(force) {
    if (state.tests && !force) return state.tests;
    state.tests = await S.select('tests', 'select=id,title,position,published&order=position.asc');
    return state.tests;
  }
  async function loadTest(id) { const r = await S.select('tests', `id=eq.${encodeURIComponent(id)}&select=*`); if (!r.length) throw new Error('Test not found.'); return r[0]; }
  async function loadAttempts() { state.attempts = await S.select('attempts', `user_id=eq.${S.user.id}&select=id,test_id,module,score,total,level,created_at&order=created_at.desc&limit=500`); return state.attempts; }
  async function loadStatus() { try { state.status = await S.rpc('my_ai_status'); } catch (e) { state.status = null; } return state.status; }

  // ---------- header ----------
  function header() {
    const st = state.status || {};
    const badge = st.sub_active ? '<span class="badge sub">Unlimited AI</span>' : `<span class="badge">${st.credits || 0} AI credit${st.credits === 1 ? '' : 's'}</span>`;
    return `<header class="top"><a href="#/" class="logo">CELPIP<span>Mock</span></a><nav>
      <a href="#/">Tests</a><a href="#/pricing">Pricing</a><a href="#/account">Account ${badge}</a>
      ${st.is_admin ? '<a href="#/admin">Admin</a>' : ''}<button class="linkbtn" id="signout">Sign out</button></nav></header>`;
  }
  function bindHeader(root) { const b = $('#signout', root); if (b) b.onclick = async () => { await S.signOut(); state.tests = null; location.hash = '#/login'; }; }

  // ---------- auth ----------
  function authView(mode = 'login', msg = '') {
    view('auth');
    const titles = { login: 'Sign in', signup: 'Create your free account', forgot: 'Reset your password', reset: 'Choose a new password' };
    const f = (n, t, ph, ac) => `<label class="fld"><span>${ph}</span><input name="${n}" type="${t}" autocomplete="${ac}" required></label>`;
    $('#auth').innerHTML = `<div class="auth-card"><div class="logo big">CELPIP<span>Mock</span></div>
      <p class="muted">Realistic CELPIP-General practice tests. Free to use — AI scoring for Writing and Speaking is optional.</p>
      <h2>${titles[mode]}</h2>${msg ? `<p class="note">${esc(msg)}</p>` : ''}
      <form id="af">${mode === 'reset' ? f('password', 'password', 'New password (at least 6 characters)', 'new-password')
        : f('email', 'email', 'Email', 'email') + (mode === 'forgot' ? '' : f('password', 'password', 'Password' + (mode === 'signup' ? ' (at least 6 characters)' : ''), mode === 'signup' ? 'new-password' : 'current-password'))}
      <button class="btn primary wide" type="submit">${{ login: 'Sign in', signup: 'Create account', forgot: 'Send reset link', reset: 'Save password' }[mode]}</button></form>
      ${mode === 'login' || mode === 'signup' ? `${C.GOOGLE_LOGIN === false ? '' : '<div class="or">or</div><button class="btn ghost wide" id="g">Continue with Google</button>'}` : ''}
      <p class="small">${mode === 'login' ? '<a href="#/signup">Create a free account</a> · <a href="#/forgot">Forgot password?</a>' : mode === 'reset' ? '' : '<a href="#/login">Back to sign in</a>'}</p>
      <p class="tiny muted">CELPIP® is a registered trademark of Paragon Testing Enterprises. This site is not affiliated with or endorsed by Paragon. All practice questions are original.</p></div>`;
    const g = $('#g'); if (g) g.onclick = () => S.google();
    $('#af').onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target)); const btn = $('button[type=submit]', e.target); btn.disabled = true;
      try {
        if (mode === 'login') { await S.signIn(d.email, d.password); location.hash = '#/'; route(); }
        else if (mode === 'signup') {
          if (d.password.length < 6) throw new Error('Password must be at least 6 characters.');
          const r = await S.signUp(d.email, d.password);
          if (r.signedIn) { location.hash = '#/'; route(); } else authView('login', 'Check your email and click the confirmation link, then sign in.');
        } else if (mode === 'forgot') { await S.recover(d.email); authView('login', 'If that email has an account, a reset link is on its way.'); }
        else if (mode === 'reset') { await S.updatePassword(d.password); toast('Password updated'); location.hash = '#/'; route(); }
      } catch (err) { btn.disabled = false; tell(/Invalid login/i.test(err.message) ? 'Wrong email or password.' : err.message); }
    };
  }

  // ---------- home ----------
  function historyHTML(all) {
    const rows = state.attempts;
    if (!rows.length) return `<section class="card hist"><h3>📊 Score history</h3><p class="muted">Finish a test section and your results will appear here, on every device you sign in on.</p></section>`;
    const title = Object.fromEntries((state.tests || []).map((t) => [t.id, t.title]));
    const list = all ? rows : rows.slice(0, 5);
    return `<section class="card hist"><h3><span>📊 Score history</span>${rows.length > 5 ? `<button class="linkbtn" id="histMore">${all ? 'Show less' : `Show all (${rows.length})`}</button>` : ''}</h3>
      <div class="tblwrap"><table class="tbl"><tr><th>Test</th><th>Section</th><th>Score</th><th>Level</th><th>When</th></tr>
      ${list.map((a, i) => `<tr class="${i === 0 && state.justDone ? 'new' : ''}"><td>${esc(title[a.test_id] || a.test_id)}</td><td>${esc(a.module[0].toUpperCase() + a.module.slice(1))}</td>
        <td>${a.score != null ? `<b>${a.score}/${a.total}</b>` : '<span class="muted">Completed</span>'}</td><td>${a.level ? `~${esc(a.level)} <span class="muted small">(est.)</span>` : '—'}</td><td class="muted">${fmtDate(a.created_at)}</td></tr>`).join('')}
      </table></div></section>`;
  }
  async function home() {
    view('home');
    $('#home').innerHTML = header() + '<main class="wrap"><p class="muted">Loading…</p></main>';
    bindHeader($('#home'));
    try { await Promise.all([loadTests(), loadAttempts(), loadStatus()]); } catch (e) { return fail(e); }
    let showAll = false;
    const render = () => {
      if (document.body.dataset.view !== 'home' || !S.session) return;
      const last = {}; state.attempts.forEach((a) => { const k = a.test_id + ':' + a.module; if (!last[k]) last[k] = a; });
      $('#home').innerHTML = header() + `<main class="wrap">${historyHTML(showAll)}
        <div class="note">Pick a test and a section. Timing works like the real test: when time runs out you move on automatically.
          <label class="inline"><input type="checkbox" id="optTimer" ${localStorage.getItem('celpip.timer') === 'off' ? '' : 'checked'}> Real test timing</label></div>
        <div class="setgrid">${(state.tests || []).map((t) => `<div class="set ${t.published ? '' : 'hiddenset'}"><h2>${esc(t.title)}${t.published ? '' : ' <span class="pill bad">Hidden</span>'}</h2><div class="mods">
          ${MODS.map(([k, lab]) => { const a = last[t.id + ':' + k]; return `<button class="mod ${a ? 'done' : ''}" data-t="${t.id}" data-m="${k}">${lab}${a ? `<small>${a.score != null ? a.score + '/' + a.total : '✓'}</small>` : ''}</button>`; }).join('')}
          </div></div>`).join('') || '<p class="muted">No tests yet.</p>'}</div>
        ${state.attempts.length ? '<p class="right"><button class="linkbtn danger" id="clearHist">Clear my score history</button></p>' : ''}</main>`;
      bindHeader($('#home'));
      $$('.mod').forEach((b) => (b.onclick = () => (location.hash = `#/test/${b.dataset.t}/${b.dataset.m}`)));
      $('#optTimer').onchange = (e) => localStorage.setItem('celpip.timer', e.target.checked ? 'on' : 'off');
      const m = $('#histMore'); if (m) m.onclick = () => { showAll = !showAll; render(); };
      const c = $('#clearHist'); if (c) c.onclick = async () => { if (!(await ask('Delete all of your saved scores? This cannot be undone.', 'Delete', 'Cancel'))) return; await S.remove('attempts', `user_id=eq.${S.user.id}`); state.attempts = []; render(); };
    };
    render(); state.justDone = false;
  }

  // ---------- test ----------
  async function runTest(id, mod, data, preview, onExit) {
    if (!['listening', 'reading', 'writing', 'speaking'].includes(mod)) return (location.hash = '#/');
    let test = data;
    if (!test) { try { const row = await loadTest(id); test = { ...row.data, id: row.id, title: row.title }; } catch (e) { return fail(e); } }
    view('test');
    window.Exam.start(test, mod, {
      preview,
      exit: () => { if (preview) { onExit && onExit(); } else { location.hash = '#/'; } },
      save: async (a) => {
        try { await S.insert('attempts', { user_id: S.user.id, test_id: test.id, ...a }); state.justDone = true; }
        catch (e) { toast('Could not save your score: ' + e.message, 'bad'); }
      },
      aiScore: async (p) => {
        try { const r = await S.fn('ai-score', p); loadStatus(); return r; }
        catch (e) { const err = new Error(e.message); err.code = e.code || (e.status === 402 ? 'NO_CREDITS' : ''); throw err; }
      },
      aiStatus: () => loadStatus(),
      openPricing: () => window.open(location.pathname + '#/pricing', '_blank'),
    });
  }

  // ---------- pricing ----------
  async function pricing() {
    view('page'); await loadStatus();
    const st = state.status || {}, P = C.PRICES || {};
    $('#page').innerHTML = header() + `<main class="wrap narrow"><h1>Pricing</h1>
      <p>All practice tests, timers, automatic scoring for Listening and Reading, sample answers and your score history are <b>free</b>.
      Pay only if you want AI feedback on your Writing and Speaking.</p>
      <p class="muted small">1 AI scoring = detailed feedback on one Writing task or one Speaking task: an estimated CELPIP level for each rating dimension, strengths, corrections and an improved version of your answer.</p>
      <div class="plans">
        <div class="plan"><h3>Free</h3><div class="price">$0</div><ul><li>All ${state.tests ? state.tests.length : 10} full practice tests</li><li>Listening & Reading scores</li><li>Sample answers</li><li>Score history on all devices</li></ul><button class="btn ghost wide" disabled>Your current plan</button></div>
        <div class="plan"><h3>Credit pack</h3><div class="price">${esc(P.credits || '$4.99')}</div><div class="muted">${esc(P.creditsCount || 10)} AI scorings, no expiry</div><ul><li>Use any time</li><li>Writing or Speaking tasks</li><li>One-time payment</li></ul><button class="btn primary wide" data-plan="credits">Buy ${esc(P.creditsCount || 10)} credits</button></div>
        <div class="plan best"><h3>Unlimited</h3><div class="price">${esc(P.sub || '$9.99')}<small>/month</small></div><div class="muted">Unlimited AI scoring*</div><ul><li>Best for daily practice</li><li>Cancel any time</li><li>Access until the end of the paid month</li></ul>
          ${st.sub_active ? `<button class="btn ghost wide" id="manage">${st.sub_cancel_at_end ? 'Cancelled · ' : 'Active · '}Manage subscription</button>` : '<button class="btn primary wide" data-plan="sub">Subscribe</button>'}</div>
      </div><p class="tiny muted">*Fair use: up to ${esc(st.cap || 200)} AI scorings per 30 days. Prices in CAD. Payments are processed securely by Stripe.</p></main>`;
    bindHeader($('#page'));
    $$('[data-plan]').forEach((b) => (b.onclick = async () => {
      b.disabled = true; b.textContent = 'Opening secure checkout…';
      try { const r = await S.fn('create-checkout', { plan: b.dataset.plan }); location.href = r.url; }
      catch (e) { b.disabled = false; b.textContent = 'Try again'; tell(e.message); }
    }));
    const m = $('#manage'); if (m) m.onclick = portal;
  }
  async function portal() {
    try { const r = await S.fn('customer-portal', {}); location.href = r.url; } catch (e) { tell(e.message); }
  }

  // ---------- account ----------
  async function account(params) {
    view('page');
    if (params.get('paid')) toast(params.get('paid') === 'sub' ? 'Thank you! Your subscription is being activated.' : 'Thank you! Your credits are being added.', 'ok');
    await loadStatus();
    // The webhook can take a few seconds after Stripe redirects back.
    if (params.get('paid')) setTimeout(async () => { await loadStatus(); if (location.hash.startsWith('#/account')) renderAcc(); }, 4000);
    let reports = [], payments = [];
    try { [reports, payments] = await Promise.all([S.select('ai_usage', `user_id=eq.${S.user.id}&status=eq.done&select=id,kind,test_id,created_at,result&order=created_at.desc&limit=50`), S.select('payments', `user_id=eq.${S.user.id}&select=*&order=created_at.desc`)]); } catch (e) {}
    function renderAcc() {
      const st = state.status || {};
      $('#page').innerHTML = header() + `<main class="wrap narrow"><h1>Your account</h1>
        <section class="card"><p><b>Email:</b> ${esc(S.user && S.user.email)}</p>
        <p><b>AI credits:</b> ${st.credits || 0} &nbsp; <a href="#/pricing">Buy more</a></p>
        <p><b>Subscription:</b> ${st.sub_active ? `Unlimited AI until ${fmtDate(st.sub_period_end)}${st.sub_cancel_at_end || st.sub_status === 'canceled' ? ' (cancelled — will not renew)' : ' (renews automatically)'} · used ${st.used_30d}/${st.cap} in the last 30 days` : 'None'}</p>
        ${payments.length || st.sub_active ? '<button class="btn ghost" id="manage">Manage billing & receipts</button>' : ''}
        <button class="btn ghost" id="pw">Change password</button></section>
        <section class="card"><h3>AI feedback reports</h3>${reports.length ? reports.map((r) => `<details class="rep"><summary>${fmtDate(r.created_at)} · ${esc(r.kind)} · ${esc(r.test_id || '')} · level <b>${esc(r.result && r.result.overall)}</b></summary>${window.Exam.reportHTML(r.result)}</details>`).join('') : '<p class="muted">No AI reports yet.</p>'}</section>
        ${payments.length ? `<section class="card"><h3>Payments</h3><table class="tbl">${payments.map((p) => `<tr><td>${fmtDate(p.created_at)}</td><td>${p.kind === 'credits' ? `${p.credits} credits` : 'Subscription'}</td><td>${p.amount_cents != null ? money(p.amount_cents, p.currency) : ''}</td></tr>`).join('')}</table></section>` : ''}
        </main>`;
      bindHeader($('#page'));
      const m = $('#manage'); if (m) m.onclick = portal;
      $('#pw').onclick = async () => { const v = await promptBox('Change password', [{ name: 'pw', label: 'New password (at least 6 characters)', type: 'password' }]); if (!v) return; if (v.pw.length < 6) return tell('Password must be at least 6 characters.'); try { await S.updatePassword(v.pw); toast('Password updated', 'ok'); } catch (e) { tell(e.message); } };
    }
    renderAcc();
  }

  function fail(e) {
    if (e && e.code === 'NOT_SIGNED_IN') { location.hash = '#/login'; return; }
    view('page'); $('#page').innerHTML = header() + `<main class="wrap narrow"><h1>Something went wrong</h1><p>${esc(e && e.message)}</p><p><a href="#/">Back to tests</a></p></main>`; bindHeader($('#page'));
  }

  // ---------- router ----------
  async function route() {
    if (!S.configured()) { view('page'); $('#page').innerHTML = '<main class="wrap narrow"><h1>Setup needed</h1><p>Add your Supabase URL and anon key to <code>js/config.js</code>. See SETUP.md.</p></main>'; return; }
    const [path, qs] = location.hash.replace(/^#/, '').split('?'); const params = new URLSearchParams(qs || '');
    const parts = path.split('/').filter(Boolean);
    window.Speech && window.Speech.cancel();
    if (['login', 'signup', 'forgot'].includes(parts[0])) { if (S.session) { location.hash = '#/'; return; } return authView(parts[0]); }
    if (!S.session) { return authView('login'); }
    if (parts[0] === 'reset') return authView('reset');
    if (parts[0] === 'test') return runTest(parts[1], parts[2]);
    if (parts[0] === 'pricing') return pricing();
    if (parts[0] === 'account') return account(params);
    if (parts[0] === 'admin') { await loadStatus(); if (!state.status || !state.status.is_admin) return (location.hash = '#/'); return window.Admin.route(parts.slice(1), { header, bindHeader, view, runTest, state, loadTests }); }
    return home();
  }
  window.App = { route, state, runTest };

  window.addEventListener('hashchange', () => { if (document.body.dataset.view === 'test') window.Exam.stop(); route(); });
  // Warn before closing or reloading the page in the middle of a test.
  window.addEventListener('beforeunload', (e) => { if (document.body.dataset.view === 'test') { e.preventDefault(); e.returnValue = ''; } });
  (async () => {
    try { const t = await S.handleRedirect(); if (t === 'recovery') { location.hash = '#/reset'; } }
    catch (e) { tell(e.message, 'Sign-in problem'); }
    route();
  })();
})();
