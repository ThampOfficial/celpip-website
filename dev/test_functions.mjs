// Tests for the Edge Function handlers against the local Postgres (run: node --experimental-strip-types dev/test_functions.mjs)
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import * as M from './mocksupa.mjs';
import { aiScoreHandler, createCheckoutHandler, customerPortalHandler, stripeWebhookHandler, stripeSign } from '../supabase/functions/_shared/core.ts';

execSync(new URL('./resetdb.sh', import.meta.url).pathname);
const SUPA = 'http://supa.local';
const keys = process.env.KEYMODE === 'new'
  ? { SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: M.NEW_PUBLISHABLE }), SUPABASE_SECRET_KEYS: JSON.stringify({ default: M.NEW_SECRET }) }
  : { SUPABASE_ANON_KEY: M.ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: M.SERVICE_KEY };
console.log('key mode:', process.env.KEYMODE === 'new' ? 'new sb_ keys' : 'legacy JWT keys');
const env = { SUPABASE_URL: SUPA, ...keys, ANTHROPIC_API_KEY: 'sk-test',
  STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_PRICE_CREDITS: 'price_credits', STRIPE_PRICE_SUB: 'price_sub',
  SITE_URL: 'https://example.github.io/celpip-website', CREDITS_PER_PACK: '10' };

let claudeMode = 'ok'; const calls = { claude: 0, stripe: [] };
const goodReply = (kind) => JSON.stringify({ overall: 8, dimensions: Object.fromEntries((kind === 'writing' ? ['Content/Coherence', 'Vocabulary', 'Readability', 'Task Fulfillment'] : ['Content/Coherence', 'Vocabulary', 'Listenability', 'Task Fulfillment']).map((d) => [d, { level: 8, comment: 'Good.' }])),
  strengths: ['Clear purpose'], improvements: ['Use more linking words'], corrections: [{ original: 'I want', better: 'I would like', why: 'polite' }], improved_version: 'Dear Sir...' });
const periodEnd = Math.floor(Date.now() / 1000) + 30 * 86400;
async function fakeFetch(url, init = {}) {
  url = String(url);
  if (url.startsWith(SUPA)) return M.handle(new Request(url.replace(SUPA, 'http://x'), init));
  if (url.startsWith('https://api.anthropic.com')) {
    calls.claude++;
    const body = JSON.parse(init.body); const kind = body.system.includes('writing response') ? 'writing' : 'speaking';
    if (claudeMode === 'fail') return new Response('overloaded', { status: 529 });
    if (claudeMode === 'garbage') return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Sorry, I cannot.' }] }));
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Here: ' + goodReply(kind) }] }));
  }
  if (url.startsWith('https://api.stripe.com/v1/')) {
    const path = url.slice('https://api.stripe.com/v1/'.length); calls.stripe.push([init.method || 'GET', path, init.body || '']);
    if (path === 'customers') return new Response(JSON.stringify({ id: 'cus_1' }));
    if (path === 'checkout/sessions') return new Response(JSON.stringify({ id: 'cs_new', url: 'https://checkout.stripe.test/cs_new' }));
    if (path.startsWith('subscriptions/')) return new Response(JSON.stringify({ id: 'sub_1', status: 'active', cancel_at_period_end: false, metadata: {}, items: { data: [{ current_period_end: periodEnd }] } }));
    if (path === 'billing_portal/sessions') return new Response(JSON.stringify({ url: 'https://billing.stripe.test/p' }));
  }
  throw new Error('unexpected fetch ' + url);
}

const ai = aiScoreHandler(env, fakeFetch), checkout = createCheckoutHandler(env, fakeFetch), portal = customerPortalHandler(env, fakeFetch), hook = stripeWebhookHandler(env, fakeFetch);
const post = (h, body, tok) => h(new Request('http://fn/x', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body) }));
async function signup(email) { const r = await M.handle(new Request('http://x/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email, password: 'secret123' }) })); return (await r.json()); }
const credits = (id) => Number(M.sql(`select credits from profiles where id='${id}'`));
async function sendEvent(ev, secret = 'whsec_test') {
  const payload = JSON.stringify(ev); const t = Math.floor(Date.now() / 1000);
  return hook(new Request('http://fn/hook', { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${await stripeSign(secret, payload, t)}` }, body: payload }));
}
const essay = 'Dear Mr. Rossi, I am writing about the heating in my apartment which has not worked for a week and it is very cold so please send someone soon to fix it. Thank you very much for your help.';
let n = 0; const ok = (m) => console.log('ok', ++n, m);

const A = await signup('alice@test.com'), B = await signup('bob@test.com');
const ta = A.access_token, uid = A.user.id;

let r = await post(ai, { kind: 'writing', task: 'Write an email', response: essay });
assert.equal(r.status, 401); ok('no token → 401');
r = await post(ai, { kind: 'writing', task: 'Write an email', response: essay }, M.ANON_KEY);
assert.equal(r.status, 401); ok('anon key is not a user → 401');
r = await post(ai, { kind: 'writing', task: 'Write an email', response: essay }, ta);
assert.equal(r.status, 402); assert.equal((await r.json()).code, 'NO_CREDITS'); assert.equal(calls.claude, 0); ok('no credits → 402 and Claude never called');
r = await post(ai, { kind: 'writing', task: 'x', response: 'too short' }, ta);
assert.equal(r.status, 400); ok('too short → 400');

// buying credits through the webhook
const paidEv = { id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_paid1', mode: 'payment', payment_status: 'paid', amount_total: 499, currency: 'cad', client_reference_id: uid, metadata: { user_id: uid, plan: 'credits' } } } };
r = await sendEvent(paidEv, 'wrong_secret'); assert.equal(r.status, 400); assert.equal(credits(uid), 0); ok('forged webhook rejected');
r = await sendEvent(paidEv); assert.equal(r.status, 200); assert.equal(credits(uid), 10); ok('credit pack adds 10 credits');
r = await sendEvent(paidEv); assert.equal(credits(uid), 10); ok('replayed webhook does not double credits');

r = await post(ai, { kind: 'writing', task: 'Write an email to your manager', response: essay, test_id: 't01' }, ta);
assert.equal(r.status, 200); let j = await r.json();
assert.equal(j.result.overall, 8); assert.equal(j.source, 'credit'); assert.equal(credits(uid), 9);
assert.equal(M.sql(`select status from ai_usage where user_id='${uid}' order by id desc limit 1`), 'done'); ok('AI scoring works and uses 1 credit');

claudeMode = 'fail';
r = await post(ai, { kind: 'speaking', task: 'Give advice', response: essay }, ta);
assert.equal(r.status, 502); assert.equal(credits(uid), 9); assert.equal(M.sql(`select status from ai_usage where user_id='${uid}' order by id desc limit 1`), 'refunded'); ok('AI failure → credit refunded');
claudeMode = 'garbage';
r = await post(ai, { kind: 'speaking', task: 'Give advice', response: essay }, ta);
assert.equal(r.status, 502); assert.equal(credits(uid), 9); ok('unreadable AI reply → credit refunded');
claudeMode = 'ok';

// checkout + subscription for Bob
r = await post(checkout, { plan: 'sub' }, B.access_token); j = await r.json();
assert.equal(r.status, 200); assert.equal(j.url, 'https://checkout.stripe.test/cs_new');
const cs = calls.stripe.find((c) => c[1] === 'checkout/sessions')[2];
assert.match(cs, /mode=subscription/); assert.match(cs, /price_sub/); assert.match(cs, new RegExp(B.user.id));
assert.equal(M.sql(`select stripe_customer_id from profiles where id='${B.user.id}'`), 'cus_1'); ok('checkout session created with customer');
r = await sendEvent({ id: 'evt_2', type: 'checkout.session.completed', data: { object: { id: 'cs_sub1', mode: 'subscription', subscription: 'sub_1', customer: 'cus_1', invoice: 'in_1', amount_total: 999, currency: 'cad', client_reference_id: B.user.id, metadata: { user_id: B.user.id } } } });
assert.equal(r.status, 200);
r = await post(ai, { kind: 'speaking', task: 'Describe a scene', response: essay }, B.access_token); j = await r.json();
assert.equal(r.status, 200); assert.equal(j.source, 'subscription'); assert.equal(credits(B.user.id), 0); ok('subscriber scores without credits');
r = await post(checkout, { plan: 'sub' }, B.access_token); assert.equal(r.status, 409); ok('cannot subscribe twice');
r = await sendEvent({ id: 'evt_3', type: 'customer.subscription.deleted', data: { object: { id: 'sub_1', customer: 'cus_1', status: 'canceled', cancel_at_period_end: false, items: { data: [{ current_period_end: periodEnd }] } } } });
assert.equal(r.status, 200);
r = await post(ai, { kind: 'writing', task: 'Survey', response: essay }, B.access_token); assert.equal(r.status, 200); ok('cancelled subscription works until period end');
r = await sendEvent({ id: 'evt_4', type: 'invoice.paid', data: { object: { id: 'in_2', customer: 'cus_1', amount_paid: 999, currency: 'cad', parent: { subscription_details: { subscription: 'sub_1' } } } } });
assert.equal(r.status, 200); assert.equal(M.sql(`select count(*) from payments where user_id='${B.user.id}'`), '2'); ok('renewal invoice recorded');
r = await post(portal, {}, B.access_token); assert.equal((await r.json()).url, 'https://billing.stripe.test/p'); ok('billing portal link');
r = await post(portal, {}, ta); assert.equal(r.status, 400); ok('portal needs a billing account');

// direct REST bypass attempts with a user token
const rpc = (name, body, tok) => M.handle(new Request(`http://x/rest/v1/rpc/${name}`, { method: 'POST', headers: { Authorization: `Bearer ${tok}` }, body: JSON.stringify(body) }));
r = await rpc('reserve_ai_credit', { p_user: uid, p_kind: 'writing' }, ta); assert.equal(r.status, 403);
r = await rpc('apply_credit_purchase', { p_user: uid, p_ref: 'x', p_credits: 999, p_amount: 0, p_currency: 'cad' }, ta); assert.equal(r.status, 403);
r = await M.handle(new Request(`http://x/rest/v1/profiles?id=eq.${uid}`, { method: 'PATCH', headers: { Authorization: `Bearer ${ta}` }, body: JSON.stringify({ credits: 999 }) }));
assert.equal(credits(uid), 9); ok('user cannot give themselves credits through the REST API');
console.log('ALL FUNCTION TESTS PASSED');
