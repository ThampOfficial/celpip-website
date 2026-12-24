// Small UI helpers shared by all pages.
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Allow only simple formatting tags in admin-authored diagram HTML.
  function sanitize(html) {
    const t = document.createElement('template'); t.innerHTML = String(html || '');
    const OK = new Set(['DIV', 'H3', 'H4', 'P', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'BR', 'B', 'STRONG', 'I', 'EM', 'UL', 'OL', 'LI', 'SPAN', 'SMALL', 'HR']);
    (function walk(node) {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 1) {
          if (!OK.has(n.tagName)) { n.replaceWith(document.createTextNode(n.textContent)); return; }
          [...n.attributes].forEach((a) => { if (!['class', 'colspan', 'rowspan'].includes(a.name)) n.removeAttribute(a.name); });
          walk(n);
        } else if (n.nodeType !== 3) n.remove();
      });
    })(t.content);
    return t.innerHTML;
  }

  // In-page modal (browser alert/confirm are blocked in some embedded views).
  function modal(html, buttons) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div'); wrap.className = 'modal-wrap';
      wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="modal-body">${html}</div><div class="modal-btns"></div></div>`;
      const bb = $('.modal-btns', wrap);
      buttons.forEach(([label, value, cls]) => {
        const b = document.createElement('button'); b.className = 'btn ' + (cls || ''); b.textContent = label;
        b.onclick = () => { const v = typeof value === 'function' ? value(wrap) : value; if (v === undefined) return; wrap.remove(); resolve(v); };
        bb.appendChild(b);
      });
      document.body.appendChild(wrap);
      const first = $('input,textarea', wrap); (first || bb.lastChild).focus();
    });
  }
  const ask = (text, ok = 'OK', cancel = 'Cancel') => modal(`<p>${esc(text)}</p>`, [[cancel, false, 'ghost'], [ok, true, 'primary']]);
  const tell = (text, title) => modal(`${title ? `<h3>${esc(title)}</h3>` : ''}<p>${esc(text)}</p>`, [['OK', true, 'primary']]);
  const promptBox = (label, fields) => modal(`<h3>${esc(label)}</h3>` + fields.map((f) => `<label class="fld"><span>${esc(f.label)}</span><input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}"></label>`).join(''),
    [['Cancel', null, 'ghost'], ['OK', (w) => Object.fromEntries($$('input', w).map((i) => [i.name, i.value])), 'primary']]);

  let toastT;
  function toast(text, kind = '') {
    let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.className = 'show ' + kind; t.textContent = text; clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 3500);
  }

  const fmtDate = (d) => { const x = new Date(d); return x.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' + x.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };
  const money = (cents, cur = 'cad') => (cents / 100).toLocaleString(undefined, { style: 'currency', currency: (cur || 'cad').toUpperCase() });

  // Estimated CELPIP level from a raw score out of 38 (unofficial). Cut-offs follow Paragon's published
  // approximate charts (Listening/Reading Pro study packs). Their ranges overlap by a point or two, so each
  // cut-off sits in the middle of the overlap. Scores on other totals are scaled to 38 first.
  const BANDS = {
    listening: [[35, '10–12'], [33, '9'], [31, '8'], [28, '7'], [23, '6'], [18, '5'], [12, '4'], [7, '3'], [0, 'M']],
    reading: [[33, '10–12'], [31, '9'], [28, '8'], [25, '7'], [20, '6'], [16, '5'], [11, '4'], [8, '3'], [0, 'M']],
  };
  function scoreBand(raw, total, mod) {
    const r = total ? Math.round((raw / total) * 38) : 0;
    for (const [th, lv] of BANDS[mod] || BANDS.reading) if (r >= th) return lv;
  }

  // Emoji scene used for Speaking tasks 3, 4 and 8.
  function scene(sc) {
    if (!sc) return '';
    return `<div class="scene bg-${esc(sc.bg || 'plain')}" role="img" aria-label="Picture for this task">${(sc.items || []).map((it) =>
      `<div class="sc-item" style="left:${+it.x}%;top:${+it.y}%;--s:${+it.s}"><span class="sc-e">${esc(it.e)}</span>${it.label ? `<span class="sc-l">${esc(it.label)}</span>` : ''}</div>`).join('')}</div>`;
  }

  window.UI = { $, $$, esc, sanitize, modal, ask, tell, promptBox, toast, fmtDate, money, scoreBand, scene };
})();
