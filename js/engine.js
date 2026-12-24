// CELPIP-style exam engine: Listening, Reading, Writing, Speaking.
// Exam.start(test, module, hooks) — hooks: exit(), save(attempt), aiScore(payload), aiStatus(), openPricing(), preview
(function () {
  const { $, $$, esc, sanitize, ask, tell, scoreBand, scene, toast } = window.UI;
  let H = {}, T = null, cleanup = [], timerId = null;

  // ---------- shell ----------
  const strict = () => { try { return localStorage.getItem('celpip.timer') !== 'off'; } catch (e) { return true; } };
  function shell(title) { $('#tTitle').textContent = title; }
  function setNext(label, fn, enabled = true) { const b = $('#tNext'); b.textContent = label || 'Next'; b.onclick = fn; b.disabled = !enabled; b.classList.toggle('hidden', !fn); }
  function setBack(fn) { const b = $('#tBack'); b.classList.toggle('hidden', !fn); b.onclick = fn; }
  function info(t) { $('#tInfo').textContent = t || ''; }
  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } $('#tTimer').innerHTML = ''; }
  function fmtLeft(sec) { sec = Math.max(0, Math.ceil(sec)); if (sec >= 60) { const m = Math.ceil(sec / 60); return `<b>${m} minute${m > 1 ? 's' : ''}</b>`; } return `<b>${sec} second${sec === 1 ? '' : 's'}</b>`; }
  function countdown(seconds, onEnd, label = 'Time remaining:') {
    stopTimer();
    const end = Date.now() + seconds * 1000, s = strict();
    const tick = () => {
      const left = (end - Date.now()) / 1000;
      $('#tTimer').innerHTML = s ? `${label} ${fmtLeft(left)}` : '<span class="muted">Timer off</span>';
      if (left <= 0 && s) { stopTimer(); onEnd && onEnd(); }
    };
    tick(); timerId = setInterval(tick, 500);
  }
  function body(html) { const b = $('#tBody'); b.innerHTML = html; b.scrollTop = 0; $$('.pane', b).forEach((p) => (p.scrollTop = 0)); return b; }
  function runCleanup() { stopTimer(); cleanup.forEach((f) => { try { f(); } catch (e) {} }); cleanup = []; }
  async function exit(force) {
    if (!force && !(await ask('Leave this test? Answers in this section will not be saved.', 'Leave', 'Stay'))) return;
    runCleanup(); H.exit && H.exit();
  }
  const testName = () => T.title;

  function start(test, module, hooks) {
    runCleanup(); H = hooks || {}; T = test;
    setBack(null); setNext('Next', null); stopTimer(); info(H.preview ? 'Preview (not saved)' : '');
    $('#tExit').onclick = () => exit(false);
    ({ reading: Reading, writing: Writing, speaking: Speaking, listening: Listening })[module](test[module]);
  }
  function save(attempt) { if (!H.preview && H.save) H.save(attempt); }

  // ---------- dropdown helpers ----------
  function dd(key, item, val, review) {
    let h = `<select class="dd${review ? (val === item.ans ? ' ok' : ' bad') : ''}" data-k="${key}" ${review ? 'disabled' : ''} aria-label="Answer ${esc(item.n || '')}"><option value=""></option>`;
    item.opts.forEach((o, i) => (h += `<option value="${i}" ${String(val) === String(i) ? 'selected' : ''}>${esc(o)}</option>`));
    h += '</select>';
    if (review && val !== item.ans) h += `<span class="fix">✓ ${esc(item.opts[item.ans])}</span>`;
    return h;
  }
  function bindDD(root, ans) { $$('select.dd', root).forEach((s) => (s.onchange = () => { ans[s.dataset.k] = s.value === '' ? undefined : +s.value; })); }

  // ======================= READING =======================
  const RPARTS = [
    { k: 'P1', name: 'Reading Part 1: Reading Correspondence', min: 11 },
    { k: 'P2', name: 'Reading Part 2: Reading to Apply a Diagram', min: 9.5 },
    { k: 'P3', name: 'Reading Part 3: Reading for Information', min: 10 },
    { k: 'P4', name: 'Reading Part 4: Reading for Viewpoints', min: 13 },
  ];
  const LETTERS = ['A', 'B', 'C', 'D', 'E'];
  function readingItems(k, P) {
    const items = [];
    if (k === 'P3') (P.stmts || []).forEach((s, i) => items.push({ key: 's' + (i + 1), n: i + 1, q: s.s, opts: ['A', 'B', 'C', 'D', 'E'], ans: LETTERS.indexOf(s.ans) }));
    else {
      const qStart = k === 'P2' ? 6 : 1;
      (P.qs || []).forEach((q, i) => items.push({ key: 'q' + (qStart + i), n: qStart + i, q: q.q, opts: q.opts, ans: q.ans }));
      Object.entries(P.blanks || {}).forEach(([n, b]) => items.push({ key: 'b' + n, n: +n, opts: b.opts, ans: b.ans, blank: true }));
    }
    return items;
  }
  function paras(list, letters) { return (list || []).map((p) => `<p>${letters ? esc(p).replace(/^([A-E]\.)/, '<span class="lab">$1</span>') : esc(p)}</p>`).join(''); }
  function blanks(list, items, ans, review) {
    const by = Object.fromEntries(items.filter((i) => i.blank).map((i) => [String(i.n), i]));
    return (list || []).map((p) => '<p>' + esc(p).replace(/\[(\d+)\]/g, (m, n) => by[n] ? `<span class="num">${n}.</span>${dd(by[n].key, by[n], ans[by[n].key], review)}` : m) + '</p>').join('');
  }
  function qList(items, ans, review) {
    return items.filter((i) => !i.blank).map((i) => `<div class="q"><div class="qt"><span class="num">${i.n}.</span>${esc(i.q)}</div>${dd(i.key, i, ans[i.key], review)}</div>`).join('');
  }
  function readingScreen(k, P, items, ans, review) {
    let left = '', right = '';
    const I = (t) => `<div class="inst">${t}</div>`;
    if (k === 'P1') {
      left = I('Read the following message.') + `<div class="passage">${paras(P.passage)}</div>`;
      right = I('Using the drop-down menu (▼), choose the best option according to the information given in the message.') + qList(items, ans, review)
        + `<div class="inst mt">Here is a response to the message. Complete the response by filling in the blanks. Select the best choice for each blank from the drop-down menu (▼).</div><div class="blanktext">${blanks(P.resp, items, ans, review)}</div>`;
    } else if (k === 'P2') {
      left = I('Read the following information.') + `<div class="diagram">${sanitize(P.diagram)}</div>`;
      right = I('Read the following email message about the information on the left. Complete the email by filling in the blanks. Select the best choice for each blank from the drop-down menu (▼).')
        + `<div class="blanktext">${blanks(P.email, items, ans, review)}</div><div class="inst mt">Using the drop-down menu (▼), choose the best option.</div>` + qList(items, ans, review);
    } else if (k === 'P3') {
      left = I('Read the following passage.') + `<div class="passage">${paras(P.passage, true)}</div>`;
      right = I('Decide which paragraph, A to D, has the information given in each statement below. Select E if the information is not given in any of the paragraphs.')
        + items.map((i) => `<div class="q">${dd(i.key, i, ans[i.key], review)} <span class="num">${i.n}.</span>${esc(i.q)}</div>`).join('');
    } else {
      left = I('Read the following article from a website.') + `<div class="passage">${paras(P.passage)}</div>`;
      right = I('Using the drop-down menu (▼), choose the best option according to the information given on the website.') + qList(items, ans, review)
        + `<div class="inst mt">The following is a comment by a visitor to the website page. Complete the comment by choosing the best option to fill in each blank.</div><div class="blanktext">${blanks(P.comment, items, ans, review)}</div>`;
    }
    return `<div class="pane l">${left}</div><div class="pane r">${right}</div>`;
  }
  function Reading(R) {
    const ans = { P1: {}, P2: {}, P3: {}, P4: {} };
    const items = Object.fromEntries(RPARTS.map((p) => [p.k, readingItems(p.k, R[p.k] || {})]));
    function intro() {
      stopTimer(); shell(`${testName()} - Reading`);
      body(`<div class="center"><div class="card"><div class="inst">Reading Test Instructions</div><ul>
        <li>The Reading Test has 4 parts and 38 questions. It takes about 55–60 minutes.</li>
        <li>Each part has its own time limit (11, 9.5, 10 and 13 minutes). When time runs out, you move to the next part automatically.</li>
        <li>Choose your answers from the drop-down menus (▼). You cannot go back to a part after you leave it.</li></ul>
        <p class="muted">Click NEXT to begin.</p></div></div>`);
      setNext('Next', () => go(0));
    }
    function go(i) {
      const P = RPARTS[i], d = R[P.k] || {}, a = ans[P.k];
      shell(`${testName()} - ${P.name}`); info(`Part ${i + 1} of 4`);
      bindDD(body(readingScreen(P.k, d, items[P.k], a, false)), a);
      const nxt = () => (i < 3 ? go(i + 1) : results());
      countdown(P.min * 60, nxt);
      setNext('Next', async () => {
        const miss = items[P.k].filter((it) => a[it.key] === undefined).length;
        if (miss && !(await ask(`You have ${miss} unanswered question${miss > 1 ? 's' : ''}. Go to the next part anyway?`, 'Next part', 'Stay'))) return;
        nxt();
      });
    }
    let saved = false;
    function results() {
      stopTimer(); shell(`${testName()} - Reading Results`); info('');
      let tot = 0, got = 0, rows = '';
      RPARTS.forEach((P, i) => {
        let g = 0; items[P.k].forEach((it) => { if (ans[P.k][it.key] === it.ans) g++; });
        tot += items[P.k].length; got += g;
        rows += `<tr><td>${P.name}</td><td>${g} / ${items[P.k].length}</td><td><button class="btn ghost sm" data-rv="${i}">Review answers</button></td></tr>`;
      });
      if (!saved) { saved = true; save({ module: 'reading', score: got, total: tot, level: scoreBand(got, tot, 'reading'), detail: { answers: ans } }); }
      const b = body(`<div class="center"><div class="card"><h2>Reading results</h2><div class="big">${got} / ${tot}</div>
        <div class="muted">Estimated CELPIP level: <b>${scoreBand(got, tot, 'reading')}</b> <small>(estimate based on Paragon's approximate chart, not an official result)</small></div>
        <table class="tbl"><tr><th>Part</th><th>Score</th><th></th></tr>${rows}</table></div></div>`);
      $$('[data-rv]', b).forEach((x) => (x.onclick = () => review(+x.dataset.rv)));
      setNext('Done', () => exit(true)); setBack(null);
    }
    function review(i) {
      const P = RPARTS[i]; stopTimer(); shell(`Answers · ${P.name}`);
      body(readingScreen(P.k, R[P.k] || {}, items[P.k], ans[P.k], true));
      setNext(i < 3 ? 'Next part' : 'Results', () => (i < 3 ? review(i + 1) : results()));
      setBack(() => results());
    }
    intro();
  }

  // ======================= LISTENING =======================
  const LNAMES = ['Listening to Problem Solving', 'Listening to a Daily Life Conversation', 'Listening for Information', 'Listening to a News Item', 'Listening to a Discussion', 'Listening for Viewpoints'];
  function Listening(L) {
    const ans = {}; let ctrl = null, audio = null, castMap = {};
    cleanup.push(() => { ctrl && ctrl.cancel(); window.Speech.cancel(); if (audio) { audio.pause(); audio.src = ''; } });
    // Build a flat list of screens.
    const flat = []; let qno = 0; const allQ = [];
    (L.parts || []).forEach((P, pi) => {
      const name = `Listening Part ${P.n}: ${LNAMES[P.n - 1]}`;
      flat.push({ pi, name, kind: 'intro', P });
      const grouped = P.n >= 4; let qi = 0; const total = P.sections.reduce((s, x) => s + x.qs.length, 0);
      P.sections.forEach((S, si) => {
        flat.push({ pi, name, kind: 'audio', S, P, si });
        if (grouped) { const qs = S.qs.map((q) => ({ q, key: `${pi}:${++qi}`, n: qi })); qs.forEach((x) => allQ.push({ ...x, P })); flat.push({ pi, name, kind: 'qset', qs, P }); }
        else S.qs.forEach((q) => { const x = { q, key: `${pi}:${++qi}`, n: qi, of: total }; allQ.push({ ...x, P }); flat.push({ pi, name, kind: 'q', ...x, P }); });
      });
    });
    const player = (label) => `<div class="lis-player"><span class="pl">🔊</span><div class="pb"><i id="lbar"></i></div><span class="tm" id="ltm">${esc(label || '')}</span></div>`;
    function play(lines, src, onEnd) {
      const bar = () => $('#lbar'), tm = () => $('#ltm');
      src = src || (window.Recorded && window.Recorded.url(lines));
      if (src) {
        audio = audio || new Audio(); audio.src = src;
        audio.ontimeupdate = () => { if (bar() && audio.duration) bar().style.width = (audio.currentTime / audio.duration) * 100 + '%'; };
        audio.onended = onEnd; const p = audio.play(); if (p && p.catch) p.catch(() => { if (tm()) tm().textContent = 'Tap 🔊 to play'; const pb = $('.lis-player .pl'); if (pb) pb.onclick = () => audio.play(); });
        ctrl = { cancel() { audio.pause(); }, skip() { audio.pause(); onEnd(); } };
        return;
      }
      if (!window.Speech.tts) { if (tm()) tm().textContent = 'Audio not supported in this browser'; ctrl = { cancel() {}, skip: onEnd }; return; }
      ctrl = window.Speech.speakLines(lines, castMap, {
        onProgress: (i, n) => { if (bar()) bar().style.width = (i / n) * 100 + '%'; if (tm()) tm().textContent = i < n ? 'Playing…' : 'Done'; },
        onEnd,
      });
    }
    window.__skipAudio = () => ctrl && ctrl.skip && ctrl.skip();
    async function intro() {
      stopTimer(); shell(`${testName()} - Listening`);
      body(`<div class="center"><div class="card"><div class="inst">Listening Test Instructions</div><ul>
        <li>The Listening Test has 6 parts and 38 questions. It takes about 47–55 minutes.</li>
        <li>You will hear each recording <b>only once</b>. The audio plays automatically and cannot be paused or replayed.</li>
        <li>In Parts 1–3 you will hear each question, then choose the best answer. In Parts 4–6 you answer all the questions after the recording.</li>
        <li id="vsrc">Put on headphones and set your volume before you begin.</li></ul>
        <p><button class="btn ghost" id="vtest">🔊 Test sound</button> <span class="muted" id="vmsg"></span></p><p class="muted">Click NEXT to begin.</p></div></div>`);
      setNext('Next', () => show(0));
      await Promise.all([window.Speech.ready(), window.Recorded ? window.Recorded.load() : null]); castMap = window.Speech.cast(T.speakers || {});
      if (!$('#vtest')) return; // the test already moved on
      const check = [['Narrator', 'This is a sound check. If you can hear this clearly, you are ready to begin.']];
      const recorded = (L.parts || []).some((P) => P.sections.some((S) => S.audio || (window.Recorded && window.Recorded.url(S.lines))));
      if (!recorded) $('#vsrc').textContent = "This test is read aloud by your device's built-in voices. Put on headphones and set your volume before you begin.";
      if (!recorded && !window.Speech.tts) $('#vmsg').textContent = 'This browser cannot read audio aloud. Please use Chrome, Edge or Safari.';
      $('#vtest').onclick = () => {
        const u = window.Recorded && window.Recorded.url(check);
        if (u) { const a = new Audio(u); a.play().catch(() => {}); cleanup.push(() => a.pause()); return; }
        const c = window.Speech.speakLines(check, castMap, {}); cleanup.push(() => c.cancel());
      };
    }
    function show(k) {
      stopTimer(); ctrl && ctrl.cancel && ctrl.cancel(); window.Speech.cancel();
      if (k >= flat.length) return results();
      const s = flat[k]; shell(`${testName()} - ${s.name}`); info(`Part ${s.pi + 1} of ${L.parts.length}`);
      const nxt = () => show(k + 1);
      if (s.kind === 'intro') {
        const P = s.P;
        const txt = P.n === 1 ? 'In this part of the test, you will hear a conversation in 3 sections. You will be asked 2 or 3 questions after each section. Choose the best answer to each question.'
          : P.n >= 4 ? 'In this part of the test, you will hear a recording. Then you will answer questions about it. You will hear the recording only once.'
          : 'In this part of the test, you will hear a recording. Then you will be asked questions. Choose the best answer to each question.';
        body(`<div class="center"><div class="card"><h2>${esc(s.name)}</h2><p>${esc(txt)}</p>${P.ctx ? `<p class="ctx">${esc(P.ctx)}</p>` : ''}</div></div>`);
        setNext('Next', nxt);
      } else if (s.kind === 'audio') {
        body(`<div class="center"><div class="card"><div class="inst">Listen to the ${s.P.n === 4 ? 'news item' : s.P.n === 3 ? 'recording' : s.P.n >= 5 ? 'recording' : 'conversation'}${s.P.n === 1 ? ` (section ${s.si + 1} of 3)` : ''}. You will hear it only once.</div>
          <div class="speakers">${[...new Set(s.S.lines.map((l) => l[0]))].map((n) => `<span class="spk-chip">${esc(n)}</span>`).join('')}</div>${player('Starting…')}
          <div style="text-align:center"><span class="lis-note">The progress bar will not appear in the official test.</span></div></div></div>`);
        setNext('Next', null);
        play(s.S.lines, s.S.audio, nxt);
      } else if (s.kind === 'q') {
        const q = s.q;
        const draw = (showQ) => {
          body(`<div class="pane l"><div class="center" style="padding:10px"><div><div class="muted center-t">Listen to the question.</div>${player('')}</div></div></div>
            <div class="pane r"><div class="inst">Question ${s.n} of ${s.of}</div><div class="qtext ${showQ ? '' : 'hide'}">${esc(q.q)}</div>
            ${q.opts.map((o, j) => `<label class="radio"><input type="radio" name="lq" value="${j}" ${ans[s.key] === j ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`);
          $$('input[name=lq]').forEach((r) => (r.onchange = () => (ans[s.key] = +r.value)));
        };
        draw(false); setNext('Next', nxt);
        play([['Narrator', q.q]], null, () => { const qt = $('.qtext'); if (qt) qt.classList.remove('hide'); countdown(30, nxt); });
      } else if (s.kind === 'qset') {
        body(`<div class="pane single"><div class="inst">Using the drop-down menu (▼), choose the best option to complete each statement or answer each question.</div>
          ${s.qs.map((x) => `<div class="q"><div class="qt"><span class="num">${x.n}.</span>${esc(x.q.q)}</div>${dd(x.key, { ...x.q, n: x.n }, ans[x.key], false)}</div>`).join('')}</div>`);
        bindDD($('#tBody'), ans);
        countdown(s.qs.length * 30 + 30, nxt);
        setNext('Next', nxt);
      }
    }
    let saved = false;
    function results() {
      stopTimer(); shell(`${testName()} - Listening Results`); info('');
      let got = 0, rows = '';
      allQ.forEach((x) => {
        const ok = ans[x.key] === x.q.ans; if (ok) got++;
        rows += `<tr><td>${x.P.n}.${x.n}</td><td>${esc(x.q.q)}</td><td>${ans[x.key] !== undefined ? esc(x.q.opts[ans[x.key]]) : '—'}</td><td>${ok ? '<span class="pill ok">Correct</span>' : `<span class="pill bad">Wrong</span> ${esc(x.q.opts[x.q.ans])}`}</td></tr>`;
      });
      const tot = allQ.length;
      if (!saved) { saved = true; save({ module: 'listening', score: got, total: tot, level: scoreBand(got, tot, 'listening'), detail: { answers: ans } }); }
      const transcript = (L.parts || []).map((P) => `<h4>Part ${P.n}</h4>` + P.sections.map((S, i) => (P.sections.length > 1 ? `<p class="muted">Section ${i + 1}</p>` : '') + S.lines.map((l) => `<p><b>${esc(l[0])}:</b> ${esc(l[1])}</p>`).join('')).join('')).join('');
      body(`<div class="pane single"><h2>Listening results</h2><div class="big">${got} / ${tot}</div>
        <div class="muted">Estimated CELPIP level: <b>${scoreBand(got, tot, 'listening')}</b> <small>(estimate based on Paragon's approximate chart, not an official result)</small></div>
        <div class="tblwrap"><table class="tbl"><tr><th>#</th><th>Question</th><th>Your answer</th><th>Result</th></tr>${rows}</table></div>
        <details class="tscript"><summary>Show transcript</summary>${transcript}</details></div>`);
      setNext('Done', () => exit(true));
    }
    intro();
  }

  // ======================= AI scoring panel =======================
  function reportHTML(r) {
    if (!r) return '';
    const dims = Object.entries(r.dimensions || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v.level)}</b></td><td>${esc(v.comment)}</td></tr>`).join('');
    const corr = (r.corrections || []).filter((c) => c.original).map((c) => `<tr><td class="strike">${esc(c.original)}</td><td>${esc(c.better)}</td><td class="muted">${esc(c.why)}</td></tr>`).join('');
    return `<div class="ai-report"><div class="ai-top"><div class="ai-level">${esc(r.overall)}</div><div><b>Estimated CELPIP level</b><div class="muted small">AI estimate, not an official score</div></div></div>
      <table class="tbl"><tr><th>Dimension</th><th>Level</th><th>Comment</th></tr>${dims}</table>
      ${r.strengths && r.strengths.length ? `<h4>Strengths</h4><ul>${r.strengths.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${r.improvements && r.improvements.length ? `<h4>How to improve</h4><ul>${r.improvements.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${corr ? `<h4>Corrections</h4><div class="tblwrap"><table class="tbl"><tr><th>You wrote</th><th>Better</th><th>Why</th></tr>${corr}</table></div>` : ''}
      ${r.improved_version ? `<details><summary>Improved version of your answer</summary><div class="sample">${esc(r.improved_version)}</div></details>` : ''}</div>`;
  }
  function aiPanel(el, { kind, task, getText, time, label }) {
    const words = (s) => (String(s).trim().match(/\S+/g) || []).length;
    el.innerHTML = `<div class="ai-box"><button class="btn primary ai-go">✨ Get AI score${label ? ' for ' + esc(label) : ''}</button> <span class="muted small ai-status">Uses 1 credit</span><div class="ai-out"></div></div>`;
    if (H.preview) { $('.ai-go', el).disabled = true; $('.ai-status', el).textContent = 'Not available in preview'; return; }
    H.aiStatus && H.aiStatus().then((st) => { if (!st) return; $('.ai-status', el).textContent = st.sub_active ? 'Included in your subscription' : `Uses 1 credit · You have ${st.credits}`; }).catch(() => {});
    $('.ai-go', el).onclick = async () => {
      const text = getText();
      if (words(text) < 20) return tell('Your response needs at least 20 words to be scored.');
      const b = $('.ai-go', el); b.disabled = true; b.textContent = 'Scoring… (about 20 seconds)';
      try {
        const r = await H.aiScore({ kind, test_id: T.id, task, response: text, time });
        $('.ai-out', el).innerHTML = reportHTML(r.result); b.textContent = '✓ Scored'; $('.ai-status', el).textContent = r.source === 'subscription' ? 'Included in your subscription' : '1 credit used';
      } catch (e) {
        b.disabled = false; b.textContent = '✨ Get AI score';
        if (e.code === 'NO_CREDITS') {
          const go = await ask('You have no AI scoring credits left. Buy a credit pack or subscribe to get AI feedback. (The pricing page opens in a new tab so you keep your answers.)', 'See prices', 'Not now');
          if (go) H.openPricing && H.openPricing();
        } else tell(e.message || 'AI scoring failed. Please try again.');
      }
    };
  }

  // ======================= WRITING =======================
  function Writing(W) {
    const txt = ['', '']; let choice = null;
    const words = (s) => (s.trim().match(/\S+/g) || []).length;
    const tasks = [W.t1, W.t2];
    function intro() {
      shell(`${testName()} - Writing`); stopTimer();
      body(`<div class="center"><div class="card"><div class="inst">Writing Test Instructions</div><ul>
        <li>Task 1: Writing an Email — 27 minutes.</li><li>Task 2: Responding to Survey Questions — 26 minutes.</li>
        <li>If you do not finish Task 1 in time, you will move to Task 2 automatically and cannot go back.</li>
        <li>Write about 150–200 words for each task. A word counter is shown below the text box. Spell check is turned off, as in the real test.</li></ul>
        <p class="muted">Click NEXT to begin.</p></div></div>`);
      setNext('Next', () => task(0));
    }
    function taskText(k) {
      const t = tasks[k];
      return k === 0 ? `${t.title}\n${t.info}\n${t.task}\n- ${t.points.join('\n- ')}`
        : `${t.title}\n${t.info}\nChoose the option you prefer and explain why (about 150-200 words).\nOption A: ${t.options[0]}\nOption B: ${t.options[1]}\nCandidate chose: ${choice === null ? 'not stated' : 'Option ' + 'AB'[choice]}`;
    }
    function task(k) {
      const t = tasks[k];
      shell(`${testName()} - Writing Task ${k + 1}: ${k === 0 ? 'Writing an Email' : 'Responding to Survey Questions'}`); info(`Task ${k + 1} of 2`);
      const right = k === 0
        ? `<div class="inst">${esc(t.task)}</div><ul class="points">${t.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`
        : `<div class="inst">Choose the option that you prefer. Why do you prefer your choice? Explain the reasons for your choice. Write about 150–200 words.</div>
           ${t.options.map((o, j) => `<label class="radio"><input type="radio" name="opt" value="${j}" ${choice === j ? 'checked' : ''}><span><b>Option ${'AB'[j]}:</b> ${esc(o)}</span></label>`).join('')}`;
      const b = body(`<div class="pane l"><div class="inst">Read the following information.</div><h3>${esc(t.title)}</h3><p>${esc(t.info)}</p></div>
        <div class="pane r">${right}<textarea class="wbox" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" id="wbox" aria-label="Your answer">${esc(txt[k])}</textarea>
        <div class="wc"><span>Word count: <b id="wcount">0</b></span><span class="muted">Suggested: 150–200 words</span></div></div>`);
      const box = $('#wbox'), wc = $('#wcount');
      const upd = () => { txt[k] = box.value; const n = words(box.value); wc.textContent = n; wc.style.color = n > 200 ? 'var(--bad)' : n >= 150 ? 'var(--ok)' : ''; };
      box.oninput = upd; upd(); box.focus();
      $$('input[name=opt]', b).forEach((r) => (r.onchange = () => (choice = +r.value)));
      const nxt = () => (k === 0 ? task(1) : done());
      countdown((k === 0 ? 27 : 26) * 60, nxt);
      setNext('Next', async () => { if (!(await ask(k === 0 ? 'Go to Task 2? You cannot come back to Task 1.' : 'Finish the Writing Test?', 'Yes', 'Cancel'))) return; nxt(); });
    }
    function done() {
      stopTimer(); shell(`${testName()} - Writing · Your answers`); info('');
      save({ module: 'writing', score: null, total: null, level: null, detail: { words: [words(txt[0]), words(txt[1])] } });
      const chk = (k) => { const n = words(txt[k]); return `<span class="pill ${n >= 150 && n <= 200 ? 'ok' : 'bad'}">${n} words</span>`; };
      const blk = (k) => `<section class="wres"><h3>Task ${k + 1}: ${esc(tasks[k].title)} ${chk(k)}</h3>${k === 1 ? `<p class="muted">Your choice: ${choice === null ? '—' : 'Option ' + 'AB'[choice] + ' — ' + esc(tasks[1].options[choice])}</p>` : ''}
        <div class="answer">${esc(txt[k]) || '<i class="muted">No answer written</i>'}</div><div id="ai${k}"></div>
        <details><summary>Sample answer (high level)</summary><div class="sample">${esc(tasks[k].sample)}</div></details></section>`;
      body(`<div class="pane single">${blk(0)}${blk(1)}
        <div class="card tip"><b>Check your own writing</b><ul><li>Task 1: Did you cover all three bullet points?</li><li>Is your greeting and closing right for the reader?</li>
        <li>Task 2: Did you clearly choose one option and give at least two reasons?</li><li>Did you use paragraphs, linking words and varied vocabulary?</li></ul></div></div>`);
      [0, 1].forEach((k) => aiPanel($(`#ai${k}`), { kind: 'writing', task: taskText(k), getText: () => txt[k], time: k === 0 ? '27 minutes' : '26 minutes', label: `Task ${k + 1}` }));
      setNext('Done', () => exit(true));
    }
    intro();
  }

  // ======================= SPEAKING =======================
  function Speaking(S) {
    let stream = null, rec = null, chunks = [], stt = null, phaseTimer = null, t5choice = null;
    const results = []; // per task: {label, url, type, text}
    cleanup.push(() => { clearInterval(phaseTimer); try { rec && rec.state !== 'inactive' && rec.stop(); } catch (e) {} try { stt && stt.stop(); } catch (e) {} stream && stream.getTracks().forEach((t) => t.stop()); results.forEach((r) => r.url && URL.revokeObjectURL(r.url)); });
    const TASKS = [
      { n: 1, name: 'Giving Advice', prep: 30, speak: 90, html: () => `<p>${esc(S.t1.text)}</p>`, task: () => S.t1.text },
      { n: 2, name: 'Talking about a Personal Experience', prep: 30, speak: 60, html: () => `<p>${esc(S.t2.text)}</p>`, task: () => S.t2.text },
      { n: 3, name: 'Describing a Scene', prep: 30, speak: 60, html: () => `<p>${esc(S.t3.text || 'Describe some things that are happening in the picture below as well as you can. The person with whom you are speaking cannot see the picture.')}</p>${scene(S.t3.scene)}`,
        task: () => `Describe a picture to someone who cannot see it. Reference description of the picture (from a model answer): ${S.t3.sample}` },
      { n: 4, name: 'Making Predictions', prep: 30, speak: 60, html: () => `<p>${esc(S.t4.text || 'In this picture, what do you think will most probably happen next?')}</p>${scene(S.t4.scene)}`,
        task: () => `Look at a picture and predict what will most probably happen next. Reference description (from a model answer): ${S.t4.sample}` },
      { n: 5, name: 'Comparing and Persuading', prep: 60, speak: 60, t5: true,
        task: () => `${S.t5.scenario}\nOption A: ${S.t5.a.name} — ${S.t5.a.desc}\nOption B: ${S.t5.b.name} — ${S.t5.b.desc}\nThe candidate chose ${t5choice === 'b' ? S.t5.b.name : S.t5.a.name}. ${S.t5.persuade}` },
      { n: 6, name: 'Dealing with a Difficult Situation', prep: 60, speak: 60, html: () => `<p>${esc(S.t6.situation)}</p><p><b>Choose ONE:</b></p><div class="either"><b>EITHER</b>${esc(S.t6.a)}</div><div class="either"><b>OR</b>${esc(S.t6.b)}</div>`,
        task: () => `${S.t6.situation}\nChoose ONE: (A) ${S.t6.a} (B) ${S.t6.b}` },
      { n: 7, name: 'Expressing Opinions', prep: 30, speak: 90, html: () => `<p>Answer the following question.</p><p><b>Question:</b> ${esc(S.t7.q)}</p>`, task: () => S.t7.q },
      { n: 8, name: 'Describing an Unusual Situation', prep: 30, speak: 60, html: () => `<p>${esc(S.t8.text)}</p>${scene(S.t8.scene)}`, task: () => `${S.t8.text} Reference description of the object (from a model answer): ${S.t8.sample}` },
    ];
    async function getMic() {
      if (stream) return true;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); return true; } catch (e) { return false; }
    }
    function intro() {
      shell(`${testName()} - Speaking`); stopTimer();
      body(`<div class="center"><div class="card"><div class="inst">Speaking Test Instructions</div><ul>
        <li>There are 8 tasks. Each task has preparation time, then recording time. The test moves to the next task automatically.</li>
        <li>Your answers are recorded in your browser so you can listen to them at the end. Recordings are not uploaded.</li>
        <li>${window.Speech.stt ? 'Your speech is also turned into text so you can get AI feedback. Use Chrome, Edge or Safari for best results.' : 'This browser cannot turn speech into text. At the end you can type what you said to get AI feedback.'}</li>
        <li>Click NEXT during preparation to start speaking early, or during recording to finish early.</li></ul>
        <p id="micMsg" class="muted">Click NEXT. Your browser will ask for permission to use the microphone.</p></div></div>`);
      setNext('Next', async () => {
        const ok = await getMic();
        if (!ok) { $('#micMsg').innerHTML = '<span class="bad-t">Microphone not available.</span> You can still practise; nothing will be recorded. Click NEXT to continue.'; setNext('Next', () => run(0)); return; }
        run(0);
      });
    }
    function meter(kind, secs) {
      return `<div class="meter ${kind === 'rec' ? 'rec' : ''}"><div class="ic">${kind === 'rec' ? '🎙️' : '⏱'}</div><div style="flex:1"><div class="lbl">${kind === 'rec' ? 'Recording…' : kind === 'sel' ? 'Selection Time' : 'Preparation Time'}</div><div class="bar"><i id="mbar"></i></div><div class="secs" id="msecs">${secs} seconds</div></div></div>`;
    }
    function phase(secs, onEnd) {
      clearInterval(phaseTimer);
      const end = Date.now() + secs * 1000;
      const tick = () => { const left = Math.max(0, (end - Date.now()) / 1000); const b = $('#mbar'), m = $('#msecs'); if (b) b.style.width = 100 - (left / secs) * 100 + '%'; if (m) m.textContent = Math.ceil(left) + ' seconds'; if (left <= 0) { clearInterval(phaseTimer); onEnd(); } };
      tick(); phaseTimer = setInterval(tick, 250);
    }
    function startRec(slot) {
      chunks = [];
      if (window.Speech.stt) { stt = window.Speech.transcriber((t) => { const el = $('#live'); if (el) el.textContent = t; }); try { stt.start(); } catch (e) { stt = null; } }
      if (!stream || typeof MediaRecorder === 'undefined') return;
      try { rec = new MediaRecorder(stream); } catch (e) { rec = null; return; }
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => { const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' }); slot.url = URL.createObjectURL(blob); slot.type = blob.type; };
      rec.start();
    }
    function stopRec(slot) { try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) {} if (stt) { slot.text = stt.stop(); stt = null; } }
    function screen(Tk, content) { shell(`${testName()} - Speaking Task ${Tk.n}: ${Tk.name}`); info(`Task ${Tk.n} of 8`); body(`<div class="pane single"><div class="spk">${content}<div id="mslot"></div></div></div>`); }
    function prepThenSpeak(Tk, k) {
      $('#mslot').innerHTML = meter('prep', Tk.prep) + '<p class="muted center-t small">Preparing… (click NEXT to start speaking now)</p>';
      const slot = { label: `Task ${Tk.n}: ${Tk.name}`, n: Tk.n, text: '' }; results[k] = slot;
      const speak = () => {
        $('#mslot').innerHTML = meter('rec', Tk.speak) + `<p class="center-t"><b>Start speaking now.</b></p>${window.Speech.stt ? '<p class="live muted small" id="live"></p>' : ''}`;
        startRec(slot);
        const fin = () => { clearInterval(phaseTimer); stopRec(slot); $('#mslot').innerHTML = '<p class="center-t"><b>Time is up.</b></p>'; setNext('Next', null); setTimeout(() => (k < TASKS.length - 1 ? run(k + 1) : done()), 900); };
        phase(Tk.speak, fin); setNext('Next', fin);
      };
      phase(Tk.prep, speak); setNext('Next', speak);
    }
    function run(k) {
      clearInterval(phaseTimer); stopTimer();
      const Tk = TASKS[k];
      if (Tk.t5) {
        const opt = (x, v) => `<label class="t5opt"><input type="radio" name="t5" value="${v}"><b>${esc(x.name)}</b><span>${esc(x.desc)}</span></label>`;
        screen(Tk, `<p>${esc(S.t5.scenario)}</p><p class="muted small">If you do not choose an option, the computer will choose one for you. You do not need to speak for this part.</p><div class="t5grid">${opt(S.t5.a, 'a')}${opt(S.t5.b, 'b')}</div>`);
        $('#mslot').innerHTML = meter('sel', 60);
        $$('input[name=t5]').forEach((r) => (r.onchange = () => (t5choice = r.value)));
        const stage2 = () => {
          clearInterval(phaseTimer);
          if (!t5choice) t5choice = Math.random() < 0.5 ? 'a' : 'b';
          const mine = S.t5[t5choice], other = S.t5[t5choice === 'a' ? 'b' : 'a'];
          screen(Tk, `<p>${esc(S.t5.persuade)}</p><div class="t5grid"><div class="t5opt mine"><small>YOUR CHOICE</small><b>${esc(mine.name)}</b><span>${esc(mine.desc)}</span></div><div class="t5opt"><small>OTHER CHOICE</small><b>${esc(other.name)}</b><span>${esc(other.desc)}</span></div></div>`);
          prepThenSpeak(Tk, k);
        };
        phase(60, stage2); setNext('Next', stage2);
        return;
      }
      screen(Tk, Tk.html()); prepThenSpeak(Tk, k);
    }
    function done() {
      clearInterval(phaseTimer); stopTimer(); shell(`${testName()} - Speaking · Your answers`); info('');
      save({ module: 'speaking', score: null, total: null, level: null, detail: { tasks: results.filter(Boolean).length } });
      setTimeout(() => {
        const ext = (r) => (r.type && r.type.includes('mp4') ? 'm4a' : r.type && r.type.includes('ogg') ? 'ogg' : 'webm');
        body(`<div class="pane single"><h2>Your Speaking answers</h2>
          <p class="muted">${window.Speech.stt ? 'Check the text of what you said (fix any mistakes the speech recognition made) before asking for AI feedback.' : 'Type what you said in each task to get AI feedback.'} AI feedback judges content, vocabulary and grammar from the text; it cannot judge pronunciation.</p>
          ${TASKS.map((Tk, i) => { const r = results[i] || { text: '' }; return `<section class="wres"><h3>Task ${Tk.n}: ${esc(Tk.name)}</h3>
            ${r.url ? `<audio controls src="${r.url}"></audio> <a href="${r.url}" download="speaking-${T.id}-task${Tk.n}.${ext(r)}" class="small">Download</a>` : '<p class="muted small">No recording.</p>'}
            <label class="small muted">What you said:</label><textarea class="wbox short" data-i="${i}" spellcheck="true">${esc(r.text || '')}</textarea><div id="sai${i}"></div>
            <details><summary>Sample answer</summary><div class="sample">${esc(S['t' + Tk.n].sample)}</div></details></section>`; }).join('')}
          <div class="card tip"><b>Listen to yourself</b><ul><li>Did you answer the question and speak for most of the time?</li><li>Did you have a clear structure: opening, 2–3 reasons or details, conclusion?</li>
          <li>Tasks 3 and 8: did you describe from the big picture to the details, using place words?</li><li>Task 5: did you compare both options, not just praise yours?</li></ul></div></div>`);
        $$('textarea[data-i]').forEach((ta) => (ta.oninput = () => { const i = +ta.dataset.i; results[i] = results[i] || {}; results[i].text = ta.value; }));
        TASKS.forEach((Tk, i) => aiPanel($(`#sai${i}`), { kind: 'speaking', task: `Speaking Task ${Tk.n}: ${Tk.name}\n${Tk.task()}`, getText: () => (results[i] && results[i].text) || '', time: `${Tk.speak} seconds of speaking`, label: `Task ${Tk.n}` }));
        setNext('Done', () => exit(true));
      }, 400);
    }
    intro();
  }

  window.Exam = { start, reportHTML, stop: runCleanup, get running() { return document.body.dataset.view === 'test'; } };
})();
