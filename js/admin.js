// Admin: dashboard (users, payments, AI usage, credits, show/hide tests) and the test editor.
(function () {
  const { $, $$, esc, ask, tell, toast, fmtDate, money, promptBox } = window.UI;
  const S = window.Supa;
  let ctx;

  async function route(parts, c) {
    ctx = c; ctx.view('page');
    if (parts[0] === 'edit' && parts[1]) return editor(decodeURIComponent(parts[1]));
    return dashboard();
  }

  // ---------------- Dashboard ----------------
  async function dashboard(search = '') {
    $('#page').innerHTML = ctx.header() + '<main class="wrap"><p class="muted">Loading…</p></main>'; ctx.bindHeader($('#page'));
    let stats, users, tests, payments, usage;
    try {
      [stats, users, tests, payments, usage] = await Promise.all([
        S.rpc('admin_stats'), S.rpc('admin_users', { p_search: search || null, p_limit: 200 }),
        S.select('tests', 'select=id,title,position,published,updated_at&order=position.asc'),
        S.select('payments', 'select=*&order=created_at.desc&limit=20'),
        S.select('ai_usage', 'select=id,user_id,kind,test_id,source,status,created_at,error&order=created_at.desc&limit=20'),
      ]);
    } catch (e) { $('#page main').innerHTML = `<p class="bad-t">${esc(e.message)}</p>`; return; }
    const email = Object.fromEntries(users.map((u) => [u.id, u.email]));
    const tile = (n, l) => `<div class="tile"><b>${n}</b><span>${l}</span></div>`;
    $('#page').innerHTML = ctx.header() + `<main class="wrap"><h1>Admin</h1>
      <div class="tiles">${tile(stats.users, 'users')}${tile(stats.users_7d, 'new this week')}${tile(stats.subscribers, 'subscribers')}
        ${tile(money(stats.revenue_cents), 'total revenue')}${tile(money(stats.revenue_30d_cents), 'last 30 days')}${tile(stats.attempts, 'test sections done')}
        ${tile(stats.ai_done, `AI scorings (${stats.ai_writing} W / ${stats.ai_speaking} S)`)}${tile(stats.ai_done_30d, 'AI scorings, 30 days')}${tile(stats.ai_refunded, 'AI failures refunded')}</div>

      <section class="card"><h3><span>Tests</span><button class="btn ghost sm" id="newTest">+ New test</button></h3>
      <div class="tblwrap"><table class="tbl"><tr><th>#</th><th>Title</th><th>Visible to users</th><th>Last edited</th><th></th></tr>
      ${tests.map((t) => `<tr><td>${t.position}</td><td>${esc(t.title)} <span class="muted small">${esc(t.id)}</span></td>
        <td><label class="switch"><input type="checkbox" data-pub="${esc(t.id)}" ${t.published ? 'checked' : ''}><span>${t.published ? 'Shown' : 'Hidden'}</span></label></td>
        <td class="muted small">${fmtDate(t.updated_at)}</td><td><a class="btn ghost sm" href="#/admin/edit/${encodeURIComponent(t.id)}">Edit</a></td></tr>`).join('')}</table></div></section>

      <section class="card"><h3><span>Users</span><form id="us" class="inline"><input name="q" placeholder="Search email" value="${esc(search)}"><button class="btn ghost sm">Search</button></form></h3>
      <div class="tblwrap"><table class="tbl"><tr><th>Email</th><th>Joined</th><th>Credits</th><th>Subscription</th><th>Sections</th><th>AI used</th><th>Paid</th><th></th></tr>
      ${users.map((u) => `<tr><td>${esc(u.email)}${u.is_admin ? ' <span class="pill ok">admin</span>' : ''}</td><td class="small">${fmtDate(u.created_at)}</td><td><b>${u.credits}</b></td>
        <td class="small">${u.sub_active ? 'until ' + fmtDate(u.sub_period_end) : '—'}</td><td>${u.attempts}</td><td>${u.ai_used}</td><td>${money(u.paid_cents)}</td>
        <td><button class="btn ghost sm" data-grant="${u.id}" data-email="${esc(u.email)}">Give credits</button></td></tr>`).join('')}</table></div></section>

      <section class="card"><h3>Recent payments</h3>${payments.length ? `<div class="tblwrap"><table class="tbl"><tr><th>When</th><th>User</th><th>Type</th><th>Amount</th><th>Stripe ref</th></tr>
      ${payments.map((p) => `<tr><td class="small">${fmtDate(p.created_at)}</td><td>${esc(email[p.user_id] || p.user_id || '')}</td><td>${p.kind === 'credits' ? p.credits + ' credits' : 'Subscription'}</td><td>${p.amount_cents != null ? money(p.amount_cents, p.currency) : ''}</td><td class="small muted">${esc(p.stripe_ref)}</td></tr>`).join('')}</table></div>` : '<p class="muted">No payments yet.</p>'}</section>

      <section class="card"><h3>Recent AI scorings</h3>${usage.length ? `<div class="tblwrap"><table class="tbl"><tr><th>When</th><th>User</th><th>Type</th><th>Test</th><th>Paid with</th><th>Status</th></tr>
      ${usage.map((u) => `<tr><td class="small">${fmtDate(u.created_at)}</td><td>${esc(email[u.user_id] || u.user_id)}</td><td>${u.kind}</td><td>${esc(u.test_id || '')}</td><td>${u.source}</td><td>${u.status === 'refunded' ? `<span class="pill bad" title="${esc(u.error || '')}">refunded</span>` : u.status}</td></tr>`).join('')}</table></div>` : '<p class="muted">No AI scorings yet.</p>'}</section>
      <p class="muted small">Full payment details and refunds: Stripe dashboard. Users and logins: Supabase dashboard → Authentication.</p></main>`;
    ctx.bindHeader($('#page'));
    $('#us').onsubmit = (e) => { e.preventDefault(); dashboard(new FormData(e.target).get('q')); };
    $$('[data-pub]').forEach((c) => (c.onchange = async () => {
      try { await S.update('tests', `id=eq.${encodeURIComponent(c.dataset.pub)}`, { published: c.checked }); c.nextElementSibling.textContent = c.checked ? 'Shown' : 'Hidden'; toast(c.checked ? 'Test is now visible' : 'Test hidden from users', 'ok'); ctx.loadTests(true); }
      catch (e) { c.checked = !c.checked; tell(e.message); }
    }));
    $$('[data-grant]').forEach((b) => (b.onclick = async () => {
      const v = await promptBox(`Give credits to ${b.dataset.email}`, [{ name: 'n', label: 'Number of credits (use a negative number to remove)', type: 'number', value: '5' }, { name: 'note', label: 'Note (optional)' }]);
      if (!v) return;
      const n = parseInt(v.n, 10); if (!n) return tell('Enter a number other than 0.');
      try { const c = await S.rpc('admin_grant_credits', { p_user: b.dataset.grant, p_amount: n, p_note: v.note || null }); toast(`${b.dataset.email} now has ${c} credits`, 'ok'); dashboard(search); }
      catch (e) { tell(e.message); }
    }));
    $('#newTest').onclick = async () => {
      const nextNo = Math.max(0, ...tests.map((t) => t.position)) + 1;
      const v = await promptBox('New test', [{ name: 'title', label: 'Title', value: `Practice Test ${nextNo}` }, { name: 'copy', label: 'Copy content from test id (e.g. t01)', value: tests[0] ? tests[0].id : '' }]);
      if (!v) return;
      let id = 't' + String(nextNo).padStart(2, '0'); while (tests.some((t) => t.id === id)) id += 'x';
      try {
        let data = blankTest();
        if (v.copy) { const r = await S.select('tests', `id=eq.${encodeURIComponent(v.copy)}&select=data`); if (r[0]) data = r[0].data; }
        data = { ...data, id, title: v.title };
        await S.insert('tests', { id, title: v.title, position: nextNo, published: false, data });
        location.hash = `#/admin/edit/${id}`;
      } catch (e) { tell(e.message); }
    };
  }

  function blankTest() {
    const q = () => ({ q: '', opts: ['', '', '', ''], ans: 0 }), b = () => ({ opts: ['', '', '', ''], ans: 0 });
    const part = (n, secs, counts) => ({ n, ctx: '', sections: counts.map((c) => ({ lines: [['Narrator', '']], qs: Array.from({ length: c }, q) })) });
    return {
      speakers: { Narrator: 'N', Woman: 'F', Man: 'M' },
      listening: { parts: [part(1, 3, [3, 3, 2]), part(2, 1, [5]), part(3, 1, [6]), part(4, 1, [5]), part(5, 1, [8]), part(6, 1, [6])] },
      reading: {
        P1: { passage: [''], qs: Array.from({ length: 6 }, q), resp: ['[7] [8] [9] [10] [11]'], blanks: Object.fromEntries([7, 8, 9, 10, 11].map((n) => [n, b()])) },
        P2: { diagram: '<div class="dg"><h3>Title</h3><table><tr><th>Item</th><th>Detail</th></tr></table></div>', email: ['[1] [2] [3] [4] [5]'], blanks: Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, b()])), qs: Array.from({ length: 3 }, q) },
        P3: { passage: ['A. ', 'B. ', 'C. ', 'D. '], stmts: Array.from({ length: 9 }, () => ({ s: '', ans: 'A' })), qs: [], blanks: {} },
        P4: { passage: [''], qs: Array.from({ length: 5 }, q), comment: ['[6] [7] [8] [9] [10]'], blanks: Object.fromEntries([6, 7, 8, 9, 10].map((n) => [n, b()])) },
      },
      writing: { t1: { title: '', info: '', task: 'Write an email in about 150-200 words. Your email should do the following things:', points: ['', '', ''], sample: '' }, t2: { title: '', info: '', options: ['', ''], sample: '' } },
      speaking: { t1: { text: '', sample: '' }, t2: { text: '', sample: '' }, t3: { scene: { bg: 'park', items: [] }, sample: '' }, t4: { text: 'In this picture, what do you think will most probably happen next?', scene: { bg: 'park', items: [] }, sample: '' },
        t5: { scenario: '', a: { name: '', desc: '' }, b: { name: '', desc: '' }, persuade: '', sample: '' }, t6: { situation: '', a: '', b: '', sample: '' }, t7: { q: '', sample: '' }, t8: { text: '', scene: { bg: 'plain', items: [] }, sample: '' } },
    };
  }

  // ---------------- Editor ----------------
  // A form generated from the test JSON, with friendly widgets for questions (pick the correct option) and script lines.
  const LABELS = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking', parts: 'Parts', sections: 'Sections', lines: 'Script lines', qs: 'Questions', ctx: 'Context shown before the part', passage: 'Passage paragraphs',
    resp: 'Response (use [7]…[11] for blanks)', email: 'Email (use [1]…[5] for blanks)', comment: 'Comment (use [6]…[10] for blanks)', blanks: 'Blanks', stmts: 'Statements (answer A–E)', diagram: 'Diagram (simple HTML: table, h3, p, b, ul)',
    P1: 'Part 1', P2: 'Part 2', P3: 'Part 3', P4: 'Part 4', t1: 'Task 1', t2: 'Task 2', t3: 'Task 3', t4: 'Task 4', t5: 'Task 5', t6: 'Task 6', t7: 'Task 7', t8: 'Task 8', speakers: 'Speakers (F = female, M = male, N = narrator)',
    points: 'Bullet points', options: 'Options', sample: 'Sample answer', scene: 'Picture (emoji, x %, y %, size)', items: 'Items', audio: 'Recorded audio URL (optional, replaces the device voice)' };
  const lab = (k) => LABELS[k] || (/^\d+$/.test(k) ? `#${+k + 1}` : k);

  function field(path, v, key) {
    const p = esc(JSON.stringify(path));
    if (typeof v === 'number') return `<input type="number" data-p="${p}" data-t="num" value="${v}">`;
    if (typeof v === 'boolean') return `<input type="checkbox" data-p="${p}" data-t="bool" ${v ? 'checked' : ''}>`;
    const long = String(v).length > 70 || ['sample', 'text', 'info', 'situation', 'scenario', 'diagram', 'q', 'task', 'persuade'].includes(key) || path.includes('passage') || path.includes('resp') || path.includes('email') || path.includes('comment');
    return long ? `<textarea data-p="${p}" rows="${Math.min(12, Math.max(2, Math.ceil(String(v).length / 90)))}">${esc(v)}</textarea>` : `<input data-p="${p}" value="${esc(v)}">`;
  }
  function isQ(v) { return v && typeof v === 'object' && Array.isArray(v.opts) && 'ans' in v; }
  function qWidget(path, v) {
    const p = (x) => esc(JSON.stringify([...path, ...x]));
    return `<div class="qw">${'q' in v ? `<label class="fld"><span>Question</span><textarea data-p="${p(['q'])}" rows="2">${esc(v.q)}</textarea></label>` : ''}
      ${v.opts.map((o, i) => `<div class="optrow"><input type="radio" name="${esc(path.join('.'))}" data-p="${p(['ans'])}" data-t="ans" value="${i}" ${v.ans === i ? 'checked' : ''} title="Correct answer"><input data-p="${p(['opts', i])}" value="${esc(o)}"></div>`).join('')}
      <div class="muted tiny">● = correct answer</div></div>`;
  }
  function tree(path, v, depth = 0) {
    const key = path[path.length - 1];
    if (isQ(v)) return qWidget(path, v);
    if (Array.isArray(v)) {
      if (key === 'lines') return `<div class="lines">${v.map((l, i) => `<div class="linerow"><input class="spk-in" data-p="${esc(JSON.stringify([...path, i, 0]))}" value="${esc(l[0])}"><textarea data-p="${esc(JSON.stringify([...path, i, 1]))}" rows="2">${esc(l[1])}</textarea><button class="x" data-del="${esc(JSON.stringify([...path, i]))}" title="Remove">✕</button></div>`).join('')}
        <button class="btn ghost sm" data-add="${esc(JSON.stringify(path))}" data-tpl='["Narrator",""]'>+ Line</button></div>`;
      const addable = ['passage', 'resp', 'email', 'comment', 'items', 'points'].includes(key);
      return `<div class="arr">${v.map((x, i) => `<div class="arr-item">${typeof x === 'object' && x !== null ? `<details ${depth < 2 ? '' : ''}><summary>${lab(String(i))}${x.q ? ': ' + esc(String(x.q).slice(0, 60)) : x.s ? ': ' + esc(String(x.s).slice(0, 60)) : ''}</summary>${tree([...path, i], x, depth + 1)}</details>` : field([...path, i], x, key)}
        ${addable ? `<button class="x" data-del="${esc(JSON.stringify([...path, i]))}" title="Remove">✕</button>` : ''}</div>`).join('')}
        ${addable ? `<button class="btn ghost sm" data-add="${esc(JSON.stringify(path))}" data-tpl='${key === 'items' ? '{"e":"🌳","x":50,"y":50,"s":40,"label":""}' : '""'}'>+ Add</button>` : ''}</div>`;
    }
    if (v && typeof v === 'object') {
      return Object.entries(v).map(([k, x]) => {
        if (k === 'id' && depth === 0) return '';
        const sub = [...path, k];
        if (x && typeof x === 'object') return `<details class="grp d${depth}" ${depth === 0 ? '' : ''}><summary>${esc(lab(k))}</summary><div class="grp-b">${tree(sub, x, depth + 1)}</div></details>`;
        return `<label class="fld"><span>${esc(lab(k))}</span>${field(sub, x, k)}</label>`;
      }).join('');
    }
    return field(path, v, key);
  }
  function getAt(o, path) { return path.reduce((a, k) => a[k], o); }
  function setAt(o, path, val) { const last = path[path.length - 1]; getAt(o, path.slice(0, -1))[last] = val; }

  async function editor(id) {
    $('#page').innerHTML = ctx.header() + '<main class="wrap"><p class="muted">Loading…</p></main>'; ctx.bindHeader($('#page'));
    let row;
    try { const r = await S.select('tests', `id=eq.${encodeURIComponent(id)}&select=*`); row = r[0]; if (!row) throw new Error('Test not found'); } catch (e) { return tell(e.message); }
    let data = JSON.parse(JSON.stringify(row.data)); let title = row.title, published = row.published, position = row.position; let dirty = false;
    const render = (open = new Set()) => {
      $('#page').innerHTML = ctx.header() + `<main class="wrap editor"><div class="ed-head"><a href="#/admin">← Admin</a><h1>Edit test</h1>
        <div class="ed-actions"><button class="btn ghost" id="raw">Raw JSON</button><button class="btn ghost" id="del">Delete</button><button class="btn primary" id="save">Save</button></div></div>
        <div class="card"><label class="fld"><span>Title</span><input id="ttitle" value="${esc(title)}"></label>
          <label class="fld inline"><span>Order</span><input id="tpos" type="number" value="${position}"></label>
          <label class="switch"><input type="checkbox" id="tpub" ${published ? 'checked' : ''}><span>Visible to users</span></label>
          <p class="small">Preview: ${['listening', 'reading', 'writing', 'speaking'].map((m) => `<button class="btn ghost sm" data-prev="${m}">${m}</button>`).join(' ')} <span class="muted">(uses unsaved changes, scores are not saved)</span></p></div>
        <div class="card ed-tree">${tree([], data)}</div></main>`;
      ctx.bindHeader($('#page'));
      $$('.ed-tree details').forEach((d, i) => { if (open.has(i)) d.open = true; });
      const root = $('.ed-tree');
      root.oninput = root.onchange = (e) => {
        const el = e.target; if (!el.dataset.p) return;
        const path = JSON.parse(el.dataset.p); const t = el.dataset.t;
        setAt(data, path, t === 'num' ? Number(el.value) : t === 'bool' ? el.checked : t === 'ans' ? Number(el.value) : el.value); dirty = true;
      };
      const openNow = () => new Set($$('.ed-tree details').map((d, i) => (d.open ? i : -1)).filter((i) => i >= 0));
      $$('[data-add]', root).forEach((b) => (b.onclick = () => { getAt(data, JSON.parse(b.dataset.add)).push(JSON.parse(b.dataset.tpl)); dirty = true; render(openNow()); }));
      $$('[data-del]', root).forEach((b) => (b.onclick = () => { const p = JSON.parse(b.dataset.del); getAt(data, p.slice(0, -1)).splice(p[p.length - 1], 1); dirty = true; render(openNow()); }));
      $('#ttitle').oninput = (e) => { title = e.target.value; dirty = true; };
      $('#tpos').oninput = (e) => { position = Number(e.target.value); dirty = true; };
      $('#tpub').onchange = (e) => { published = e.target.checked; dirty = true; };
      $$('[data-prev]').forEach((b) => (b.onclick = () => { const keep = openNow(); ctx.runTest(id, b.dataset.prev, { ...data, id, title: title + ' (preview)' }, true, () => { ctx.view('page'); render(keep); }); }));
      $('#save').onclick = async () => {
        const problems = validate(data); if (problems.length && !(await ask('Check these before saving:\n• ' + problems.slice(0, 8).join('\n• ') + '\n\nSave anyway?', 'Save anyway', 'Go back'))) return;
        try { await S.update('tests', `id=eq.${encodeURIComponent(id)}`, { title, published, position, data, updated_at: new Date().toISOString(), updated_by: S.user.id }); dirty = false; toast('Saved — users see the change now', 'ok'); ctx.loadTests(true); }
        catch (e) { tell(e.message); }
      };
      $('#del').onclick = async () => { if (!(await ask(`Delete "${title}" permanently? Users' scores for this test will also be deleted. Hiding it is usually better.`, 'Delete', 'Cancel'))) return; try { await S.remove('tests', `id=eq.${encodeURIComponent(id)}`); location.hash = '#/admin'; } catch (e) { tell(e.message); } };
      $('#raw').onclick = async () => {
        const v = await window.UI.modal(`<h3>Raw JSON</h3><textarea id="rawj" class="rawj">${esc(JSON.stringify(data, null, 1))}</textarea>`, [['Cancel', null, 'ghost'], ['Apply', (w) => $('#rawj', w).value, 'primary']]);
        if (v == null) return; try { data = JSON.parse(v); dirty = true; render(); } catch (e) { tell('Invalid JSON: ' + e.message); }
      };
    };
    render();
    window.onbeforeunload = () => (dirty ? 'You have unsaved changes.' : undefined);
  }

  function validate(d) {
    const out = [];
    const chk = (q, where) => { if (!q.opts || q.opts.some((o) => !String(o).trim())) out.push(`${where}: an option is empty`); if (!(q.ans >= 0 && q.ans < (q.opts || []).length)) out.push(`${where}: no correct answer`); if ('q' in q && !String(q.q).trim()) out.push(`${where}: question text is empty`); };
    (d.listening && d.listening.parts || []).forEach((P) => P.sections.forEach((S, si) => { S.qs.forEach((q, i) => chk(q, `Listening P${P.n} s${si + 1} Q${i + 1}`)); if (!S.audio && !S.lines.some((l) => String(l[1]).trim())) out.push(`Listening P${P.n} s${si + 1}: no script`); }));
    Object.entries(d.reading || {}).forEach(([k, P]) => {
      (P.qs || []).forEach((q, i) => chk(q, `Reading ${k} Q${i + 1}`)); Object.entries(P.blanks || {}).forEach(([n, b]) => chk(b, `Reading ${k} blank ${n}`));
      const txt = [...(P.resp || []), ...(P.email || []), ...(P.comment || [])].join(' '); const refs = (txt.match(/\[(\d+)\]/g) || []).map((x) => x.slice(1, -1));
      Object.keys(P.blanks || {}).forEach((n) => { if (!refs.includes(n)) out.push(`Reading ${k}: blank [${n}] not used in the text`); });
      (P.stmts || []).forEach((s, i) => { if (!'ABCDE'.includes(s.ans) || s.ans.length !== 1) out.push(`Reading ${k} statement ${i + 1}: answer must be A–E`); });
    });
    return out;
  }

  window.Admin = { route, blankTest, validate };
})();
