// Local test server: static site + mock Supabase (real Postgres) + the real Edge Function handlers,
// with Claude and Stripe replaced by local fakes. Run: node --experimental-strip-types dev/server.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as M from './mocksupa.mjs';
import { aiScoreHandler, createCheckoutHandler, customerPortalHandler, stripeWebhookHandler, stripeSign } from '../supabase/functions/_shared/core.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = Number(process.env.PORT || 8787), BASE = `http://localhost:${PORT}`;
const env = { SUPABASE_URL: BASE, SUPABASE_ANON_KEY: M.ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: M.SERVICE_KEY, ANTHROPIC_API_KEY: 'sk-test', STRIPE_SECRET_KEY: 'sk_test',
  STRIPE_WEBHOOK_SECRET: 'whsec_local', STRIPE_PRICE_CREDITS: 'price_credits', STRIPE_PRICE_SUB: 'price_sub', SITE_URL: BASE + '/', CREDITS_PER_PACK: '10' };
export const state = { claudeMode: 'ok', claudeCalls: 0, sessions: {} };

const fakeReply = (kind) => JSON.stringify({ overall: 7, dimensions: Object.fromEntries((kind === 'writing' ? ['Content/Coherence', 'Vocabulary', 'Readability', 'Task Fulfillment'] : ['Content/Coherence', 'Vocabulary', 'Listenability', 'Task Fulfillment']).map((d) => [d, { level: 7, comment: `Solid ${d.toLowerCase()} with room to grow.` }])),
  strengths: ['Clear purpose', 'Good paragraphing'], improvements: ['Use a wider range of linking words', 'Add one more specific example'], corrections: [{ original: 'I am writing for', better: 'I am writing about', why: 'preposition' }], improved_version: 'Dear Mr. Rossi, (improved version)…' });
async function fakeFetch(url, init = {}) {
  url = String(url);
  if (url.startsWith(BASE)) return M.handle(new Request(url, init));
  if (url.startsWith('https://api.anthropic.com')) {
    state.claudeCalls++;
    if (state.claudeMode === 'fail') return new Response('down', { status: 500 });
    const kind = JSON.parse(init.body).system.includes('writing response') ? 'writing' : 'speaking';
    return new Response(JSON.stringify({ content: [{ type: 'text', text: fakeReply(kind) }] }));
  }
  if (url.startsWith('https://api.stripe.com/v1/')) {
    const p = url.slice(26); const params = new URLSearchParams(init.body || '');
    if (p === 'customers') return new Response(JSON.stringify({ id: 'cus_' + Math.random().toString(36).slice(2, 8) }));
    if (p === 'checkout/sessions') {
      const id = 'cs_' + Math.random().toString(36).slice(2, 10); state.sessions[id] = Object.fromEntries(params);
      return new Response(JSON.stringify({ id, url: `${BASE}/__stripe/pay?cs=${id}` }));
    }
    if (p.startsWith('subscriptions/')) return new Response(JSON.stringify({ id: p.split('/')[1], status: 'active', cancel_at_period_end: false, metadata: {}, items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] } }));
    if (p === 'billing_portal/sessions') return new Response(JSON.stringify({ url: `${BASE}/__stripe/portal` }));
  }
  throw new Error('unexpected fetch ' + url);
}
const fns = { 'ai-score': aiScoreHandler(env, fakeFetch), 'create-checkout': createCheckoutHandler(env, fakeFetch), 'customer-portal': customerPortalHandler(env, fakeFetch), 'stripe-webhook': stripeWebhookHandler(env, fakeFetch) };

async function fireWebhook(ev) {
  const payload = JSON.stringify(ev), t = Math.floor(Date.now() / 1000);
  return fns['stripe-webhook'](new Request(BASE + '/functions/v1/stripe-webhook', { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${await stripeSign(env.STRIPE_WEBHOOK_SECRET, payload, t)}` }, body: payload }));
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, BASE);
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const send = async (r) => { res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); };
    const reqObj = () => new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
    if (url.pathname.startsWith('/auth/v1/') || url.pathname.startsWith('/rest/v1/')) return send(await M.handle(reqObj()));
    const fm = url.pathname.match(/^\/functions\/v1\/([\w-]+)$/);
    if (fm && fns[fm[1]]) return send(await fns[fm[1]](reqObj()));
    if (url.pathname === '/__stripe/pay') {
      const s = state.sessions[url.searchParams.get('cs')];
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(`<h1>Fake Stripe Checkout</h1><p>${s.mode} · ${s['line_items[0][price]']}</p><form method="post" action="/__stripe/complete?cs=${url.searchParams.get('cs')}"><button id="pay">Pay</button></form><a href="${s.cancel_url}">Cancel</a>`);
    }
    if (url.pathname === '/__stripe/complete') {
      const id = url.searchParams.get('cs'), s = state.sessions[id];
      const obj = { id, mode: s.mode, payment_status: 'paid', amount_total: s.mode === 'payment' ? 499 : 999, currency: 'cad', customer: s.customer, client_reference_id: s.client_reference_id, metadata: { user_id: s['metadata[user_id]'] } };
      if (s.mode === 'subscription') { obj.subscription = 'sub_' + id; obj.invoice = 'in_' + id; }
      const r = await fireWebhook({ id: 'evt_' + id, type: 'checkout.session.completed', data: { object: obj } });
      if (r.status !== 200) { res.writeHead(500); return res.end('webhook failed ' + await r.text()); }
      res.writeHead(303, { Location: s.success_url }); return res.end();
    }
    if (url.pathname === '/__test/claude') { state.claudeMode = url.searchParams.get('mode') || 'ok'; res.writeHead(200); return res.end(JSON.stringify(state)); }
    if (url.pathname === '/__test/state') { res.writeHead(200); return res.end(JSON.stringify({ claudeCalls: state.claudeCalls })); }
    if (url.pathname === '/js/config.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      return res.end(`window.CELPIP_CONFIG = { SUPABASE_URL: '${BASE}', SUPABASE_ANON_KEY: '${M.ANON_KEY}', SITE_URL: '${BASE}/', GOOGLE_LOGIN: true, PRICES: { credits: '$4.99', creditsCount: 10, sub: '$9.99' } };`);
    }
    let f = path.join(ROOT, decodeURIComponent(url.pathname));
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  } catch (e) { console.error(e); res.writeHead(500); res.end(String(e)); }
}).listen(PORT, () => console.log('dev server on', BASE));
