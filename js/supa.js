// Minimal Supabase client (auth + REST + RPC + Edge Functions) using fetch only.
(function () {
  const C = window.CELPIP_CONFIG || {};
  const KEY = 'celpip.session';
  let session = null;
  try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { session = null; }
  const listeners = [];

  function save(s) {
    session = s;
    try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch (e) {}
    listeners.forEach((f) => { try { f(session); } catch (e) {} });
  }
  function fromToken(t) {
    return { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Math.floor(Date.now() / 1000) + Number(t.expires_in || 3600), user: t.user || session && session.user || null };
  }
  class ApiError extends Error { constructor(msg, status, code) { super(msg); this.status = status; this.code = code || ''; } }

  async function readErr(r) {
    let b = null; try { b = await r.json(); } catch (e) {}
    const msg = b && (b.error_description || b.msg || b.message || b.error) || `Request failed (${r.status})`;
    return new ApiError(String(msg), r.status, b && (b.code || b.error_code) || '');
  }

  async function authFetch(path, body, method = 'POST', withUser = false) {
    const headers = { apikey: C.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
    if (withUser) headers.Authorization = `Bearer ${(await token())}`;
    const r = await fetch(`${C.SUPABASE_URL}/auth/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw await readErr(r);
    return r.status === 204 ? null : r.json().catch(() => null);
  }

  let refreshing = null;
  async function token() {
    if (!session) throw new ApiError('Please sign in.', 401, 'NOT_SIGNED_IN');
    if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
    if (!refreshing) refreshing = (async () => {
      try {
        const t = await authFetch('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
        save(fromToken(t));
      } catch (e) { save(null); throw new ApiError('Your session expired. Please sign in again.', 401, 'NOT_SIGNED_IN'); }
      finally { refreshing = null; }
    })();
    await refreshing;
    return session.access_token;
  }

  async function rest(path, opts = {}) {
    const headers = { apikey: C.SUPABASE_ANON_KEY, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' };
    if (opts.method === 'POST' || opts.method === 'PATCH' || opts.method === 'DELETE') headers.Prefer = 'return=representation';
    const r = await fetch(`${C.SUPABASE_URL}/rest/v1/${path}`, { method: opts.method || 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
    if (r.status === 401) { save(null); throw new ApiError('Please sign in again.', 401, 'NOT_SIGNED_IN'); }
    if (!r.ok) throw await readErr(r);
    const t = await r.text(); return t ? JSON.parse(t) : null;
  }

  window.Supa = {
    ApiError,
    configured: () => !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY),
    get session() { return session; },
    get user() { return session && session.user; },
    onChange(f) { listeners.push(f); },
    async signUp(email, password) {
      const t = await authFetch(`signup?redirect_to=${encodeURIComponent(C.SITE_URL || location.origin + location.pathname)}`, { email, password });
      if (t && t.access_token) { save(fromToken(t)); return { signedIn: true }; }
      return { signedIn: false }; // email confirmation required
    },
    async signIn(email, password) { save(fromToken(await authFetch('token?grant_type=password', { email, password }))); },
    google() {
      const back = C.SITE_URL || location.origin + location.pathname;
      location.href = `${C.SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(back)}`;
    },
    async recover(email) { await authFetch(`recover?redirect_to=${encodeURIComponent(C.SITE_URL || location.origin + location.pathname)}`, { email }); },
    async updatePassword(password) { await authFetch('user', { password }, 'PUT', true); },
    async signOut() { try { if (session) await authFetch('logout', null, 'POST', true); } catch (e) {} save(null); },
    // Tokens returned in the URL after Google sign-in, email confirmation or a password-reset link.
    async handleRedirect() {
      const h = location.hash.replace(/^#/, '');
      if (!/access_token=|error_description=/.test(h)) return null;
      const p = new URLSearchParams(h);
      history.replaceState(null, '', location.pathname + location.search);
      if (p.get('error_description')) throw new ApiError(p.get('error_description'), 400);
      const s = { access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_in: p.get('expires_in') };
      save(fromToken(s));
      try { const u = await authFetch('user', null, 'GET', true); session.user = u; save(session); } catch (e) {}
      return p.get('type'); // 'recovery' | 'signup' | null
    },
    rest,
    select: (table, query = '') => rest(`${table}?${query}`),
    insert: (table, row) => rest(table, { method: 'POST', body: row }),
    update: (table, query, patch) => rest(`${table}?${query}`, { method: 'PATCH', body: patch }),
    remove: (table, query) => rest(`${table}?${query}`, { method: 'DELETE' }),
    rpc: (name, args = {}) => rest(`rpc/${name}`, { method: 'POST', body: args }),
    async fn(name, body) {
      const r = await fetch(`${C.SUPABASE_URL}/functions/v1/${name}`, {
        method: 'POST', headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
      });
      if (!r.ok) throw await readErr(r);
      return r.json();
    },
  };
})();
