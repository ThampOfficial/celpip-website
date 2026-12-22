// Local stand-in for Supabase (GoTrue auth + PostgREST subset) backed by a real Postgres with the
// project's migration and RLS. For local testing only.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';

const PSQL = ['-h', '/tmp/pg', '-p', '54329', '-U', 'postgres', '-d', 'celpip', '-q', '-tA', '-v', 'ON_ERROR_STOP=1'];
export const JWT_SECRET = 'local-test-secret-local-test-secret';
const b64u = (b) => Buffer.from(b).toString('base64url');

export function signJwt(claims) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64u(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, ...claims }));
  const s = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}
export function verifyJwt(tok) {
  const [h, p, s] = String(tok || '').split('.');
  if (!s) return null;
  const exp = crypto.createHmac('sha256', JWT_SECRET).update(`${h}.${p}`).digest('base64url');
  if (exp !== s) return null;
  const c = JSON.parse(Buffer.from(p, 'base64url').toString());
  if (c.exp < Date.now() / 1000) return null;
  return c;
}
export const ANON_KEY = signJwt({ role: 'anon', exp: 9999999999 });
export const SERVICE_KEY = signJwt({ role: 'service_role', exp: 9999999999 });

const lit = (v) => v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`;
const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('bad identifier ' + s); return s; };

export function sql(q) { return execFileSync('psql', [...PSQL, '-c', q], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }

function runAs(claims, query) {
  const role = claims.role === 'service_role' ? 'service_role' : claims.role === 'authenticated' ? 'authenticated' : 'anon';
  const full = `begin; select set_config('request.jwt.claims', ${lit(JSON.stringify(claims))}, true) \\g /dev/null
set local role ${role};
${query};
commit;`;
  try {
    const out = execFileSync('psql', [...PSQL], { input: full, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    return { ok: true, out: out.trim() };
  } catch (e) {
    const err = String(e.stderr || e.message);
    const m = err.match(/ERROR:\s+(.*)/);
    const msg = m ? m[1].trim() : err;
    return { ok: false, status: /permission denied|row-level security/.test(msg) ? 403 : 400, msg };
  }
}

function filters(params) {
  const w = [];
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    const [op, ...rest] = v.split('.'); const val = rest.join('.');
    const col = ident(k);
    if (op === 'eq') w.push(`${col} = ${lit(val)}`);
    else if (op === 'neq') w.push(`${col} <> ${lit(val)}`);
    else if (op === 'gt') w.push(`${col} > ${lit(val)}`);
    else if (op === 'in') w.push(`${col} in (${val.replace(/^\(|\)$/g, '').split(',').map(lit).join(',')})`);
    else if (op === 'is') w.push(`${col} is ${val === 'null' ? 'null' : val === 'true' ? 'true' : 'false'}`);
    else throw new Error('unsupported filter ' + op);
  }
  return w.length ? ' where ' + w.join(' and ') : '';
}

const J = (body, status = 200, extra = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', ...extra } });
const users = new Map(); // refresh token -> user id

export const NEW_SECRET = 'sb_secret_localtest', NEW_PUBLISHABLE = 'sb_publishable_localtest';
function claimsFor(req) {
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (tok) return verifyJwt(tok);
  const k = req.headers.get('apikey');
  if (k === NEW_SECRET) return { role: 'service_role' };
  if (k === NEW_PUBLISHABLE) return { role: 'anon' };
  return verifyJwt(k);
}

function session(u) {
  const access = signJwt({ sub: u.id, email: u.email, role: 'authenticated' });
  const refresh = crypto.randomBytes(16).toString('hex');
  users.set(refresh, u);
  return { access_token: access, refresh_token: refresh, token_type: 'bearer', expires_in: 3600, user: u };
}
const hashPw = (p) => crypto.createHash('sha256').update('salt:' + p).digest('hex');

export async function handle(req) {
  const url = new URL(req.url);
  const path = url.pathname;
  if (req.method === 'OPTIONS') return new Response('', { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' } });
  const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await req.text() : '';
  const data = body ? JSON.parse(body) : {};

  // ---------- auth ----------
  if (path === '/auth/v1/signup') {
    if (!data.email || !data.password || data.password.length < 6) return J({ msg: 'Password should be at least 6 characters.', error_code: 'weak_password' }, 422);
    const exists = sql(`select id from auth.users where email = ${lit(data.email.toLowerCase())}`);
    if (exists) return J({ msg: 'User already registered', error_code: 'user_already_exists' }, 422);
    const id = sql(`insert into auth.users(email, encrypted_password) values (${lit(data.email.toLowerCase())}, ${lit(hashPw(data.password))}) returning id`).split('\n')[0];
    return J(session({ id, email: data.email.toLowerCase() }));
  }
  if (path === '/auth/v1/token') {
    const gt = url.searchParams.get('grant_type');
    if (gt === 'password') {
      const row = sql(`select id from auth.users where email = ${lit(String(data.email).toLowerCase())} and encrypted_password = ${lit(hashPw(data.password))}`);
      if (!row) return J({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
      return J(session({ id: row, email: String(data.email).toLowerCase() }));
    }
    if (gt === 'refresh_token') {
      const u = users.get(data.refresh_token);
      if (!u) return J({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 400);
      users.delete(data.refresh_token);
      return J(session(u));
    }
  }
  if (path === '/auth/v1/user') {
    const c = claimsFor(req);
    if (!c || c.role !== 'authenticated') return J({ msg: 'invalid JWT' }, 401);
    if (req.method === 'PUT') { if (data.password) sql(`update auth.users set encrypted_password = ${lit(hashPw(data.password))} where id = ${lit(c.sub)}`); }
    return J({ id: c.sub, email: c.email });
  }
  if (path === '/auth/v1/recover') return J({});
  if (path === '/auth/v1/logout') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });

  // ---------- rest ----------
  const c = claimsFor(req);
  if (!c) return J({ message: 'Invalid API key' }, 401);
  const rm = path.match(/^\/rest\/v1\/rpc\/(\w+)$/);
  if (rm) {
    const fn = ident(rm[1]);
    const retset = sql(`select proretset from pg_proc where proname = ${lit(fn)} and pronamespace = 'public'::regnamespace limit 1`);
    if (!retset) return J({ message: `function ${fn} not found` }, 404);
    const args = Object.entries(data).map(([k, v]) => `${ident(k)} => ${v !== null && typeof v === 'object' ? lit(JSON.stringify(v)) : lit(v)}`).join(', ');
    const q = retset === 't' ? `select coalesce(json_agg(t), '[]') from public.${fn}(${args}) t` : `select to_json(public.${fn}(${args}))`;
    const r = runAs(c, q);
    return r.ok ? J(r.out || 'null') : J({ message: r.msg, code: r.status === 403 ? '42501' : 'P0001' }, r.status);
  }
  const tm = path.match(/^\/rest\/v1\/(\w+)$/);
  if (tm) {
    const t = 'public.' + ident(tm[1]); const ps = url.searchParams;
    const where = filters(ps);
    if (req.method === 'GET') {
      const sel = ps.get('select') && ps.get('select') !== '*' ? ps.get('select').split(',').map(ident).join(',') : '*';
      const order = ps.get('order') ? ' order by ' + ps.get('order').split(',').map((o) => { const [col, dir] = o.split('.'); return `${ident(col)} ${dir === 'desc' ? 'desc' : 'asc'}`; }).join(',') : '';
      const limit = ps.get('limit') ? ` limit ${parseInt(ps.get('limit'))}` : '';
      const r = runAs(c, `select coalesce(json_agg(x), '[]') from (select ${sel} from ${t}${where}${order}${limit}) x`);
      return r.ok ? J(r.out) : J({ message: r.msg }, r.status);
    }
    if (req.method === 'POST') {
      const rows = Array.isArray(data) ? data : [data];
      const cols = [...new Set(rows.flatMap(Object.keys))].map(ident);
      const vals = rows.map((r) => '(' + cols.map((k) => r[k] !== null && typeof r[k] === 'object' ? lit(JSON.stringify(r[k])) : lit(r[k])).join(',') + ')').join(',');
      const r = runAs(c, `with x as (insert into ${t}(${cols.join(',')}) values ${vals} returning *) select coalesce(json_agg(x), '[]') from x`);
      return r.ok ? J(r.out, 201) : J({ message: r.msg }, r.status);
    }
    if (req.method === 'PATCH') {
      const sets = Object.entries(data).map(([k, v]) => `${ident(k)} = ${v !== null && typeof v === 'object' ? lit(JSON.stringify(v)) : typeof v === 'boolean' ? v : lit(v)}`).join(', ');
      const r = runAs(c, `with x as (update ${t} set ${sets}${where} returning *) select coalesce(json_agg(x), '[]') from x`);
      return r.ok ? J(r.out) : J({ message: r.msg }, r.status);
    }
    if (req.method === 'DELETE') {
      const r = runAs(c, `with x as (delete from ${t}${where} returning *) select coalesce(json_agg(x), '[]') from x`);
      return r.ok ? J(r.out) : J({ message: r.msg }, r.status);
    }
  }
  return J({ message: 'not found ' + path }, 404);
}
