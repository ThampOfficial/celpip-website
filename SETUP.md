# Setup guide — CELPIP Mock website

The website is static (GitHub Pages). Accounts, data and AI scoring run on **Supabase**; payments on **Stripe**; AI feedback uses the **Claude API**. Follow the steps in order. Total time: about 45–60 minutes.

You will collect these values along the way:

| Value | Where it goes |
|---|---|
| Supabase Project URL + anon key | `js/config.js` (public, safe) |
| Anthropic API key | Supabase secret `ANTHROPIC_API_KEY` |
| Stripe secret key, 2 price IDs, webhook secret | Supabase secrets |
| Your site address | `js/config.js` and Supabase secret `SITE_URL` |

**Status for this project:** steps 2 and 3 are done — project `celpip-website` (ref `kalgxmffiwusgoznoyea`, Canada Central), schema + 10 tests loaded, login URLs set, `js/config.js` filled in.

> Never put the Supabase **secret / service_role** key, the Stripe secret key or the Anthropic key in any file in this repo.

---

## 1. Turn on GitHub Pages (5 min)
1. GitHub → `ThampOfficial/celpip-website` → **Settings → Pages**.
2. Source: **Deploy from a branch**, Branch: **main**, folder **/ (root)** → Save.
3. After a minute your site is at **`https://thampofficial.github.io/celpip-website/`**. (It will say "Setup needed" until step 3.)

## 2. Create the Supabase project (10 min)
1. Go to <https://supabase.com> → sign up → **New project**. Name: `celpip`. Region: **Canada (Central)**. Save the database password somewhere safe.
2. When it is ready: **SQL Editor → New query** → paste the whole file `supabase/migrations/20261222000000_init.sql` → **Run**.
3. New query → paste the whole file `supabase/seed.sql` (the 10 tests) → **Run**.
4. **Authentication → URL Configuration**:
   - Site URL: `https://thampofficial.github.io/celpip-website/`
   - Redirect URLs: add the same address.
5. **Authentication → Sign In / Providers → Email**: keep it on. "Confirm email" on is recommended (new users get a confirmation email).

## 3. Connect the website to Supabase (3 min)
1. Supabase → **Project Settings → API Keys**. Copy the **Publishable key** (`sb_publishable_…`) and the Project URL (`https://<ref>.supabase.co`). (A legacy anon key also works, but legacy keys are being retired in 2027.)
2. Edit `js/config.js` on GitHub (pencil icon):
   ```js
   SUPABASE_URL: 'https://xxxx.supabase.co',
   SUPABASE_ANON_KEY: 'sb_publishable_...',
   SITE_URL: 'https://thampofficial.github.io/celpip-website/',
   GOOGLE_LOGIN: false,   // set to true after step 4
   ```
3. Commit. Open your site, create an account — you should see the 10 tests.
4. Make yourself admin: Supabase **SQL Editor**:
   ```sql
   update public.profiles set is_admin = true where email = 'YOUR-EMAIL';
   ```
   Reload the site — an **Admin** link appears.

## 4. Google sign-in (optional, 10 min)
1. <https://console.cloud.google.com> → create a project → **APIs & Services → OAuth consent screen** (External, app name "CELPIP Mock").
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized redirect URI: `https://xxxx.supabase.co/auth/v1/callback` (your Supabase URL + `/auth/v1/callback`).
3. Copy the Client ID and Client secret into Supabase **Authentication → Providers → Google** → enable → Save.
4. In `js/config.js` set `GOOGLE_LOGIN: true`.

## 5. Claude API key (3 min)
1. <https://console.anthropic.com> → **Billing**: add a payment method and a small credit (e.g. US$20). Set a monthly spend limit you are comfortable with.
2. **API Keys → Create key**. Copy it (starts with `sk-ant-`).
3. Cost guide: one AI scoring is roughly 1,500–3,000 tokens in and out — about US$0.02–0.05 with the default model. 10 credits sold for $4.99 cost you well under $1.

## 6. Stripe (15 min)
Do everything in **Test mode** first (toggle at the top of the Stripe dashboard).
1. <https://dashboard.stripe.com> → sign up. Business country: Canada, currency CAD.
2. **Product catalog → Add product**:
   - "10 AI scorings" — One-off price **$4.99 CAD**. Copy the **price ID** (`price_...`).
   - "Unlimited AI scoring" — Recurring **$9.99 CAD / month**. Copy its price ID.
3. **Settings → Billing → Customer portal** → activate it (allow customers to cancel subscriptions and see invoices). Cancellation: "At end of billing period".
4. **Developers → API keys**: copy the **Secret key** (`sk_test_...`).
5. The webhook is created in step 8 (it needs the function address).

## 7. Deploy the server functions (10 min)
Install the Supabase CLI on your computer (<https://supabase.com/docs/guides/cli>), then in a terminal inside this repo folder:
```bash
supabase login
supabase link --project-ref xxxx          # xxxx = the part before .supabase.co
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...  \
  STRIPE_SECRET_KEY=sk_test_...  \
  STRIPE_PRICE_CREDITS=price_...  STRIPE_PRICE_SUB=price_...  \
  SITE_URL=https://thampofficial.github.io/celpip-website/  \
  CREDITS_PER_PACK=10
supabase functions deploy ai-score --no-verify-jwt
supabase functions deploy create-checkout --no-verify-jwt
supabase functions deploy customer-portal --no-verify-jwt
supabase functions deploy stripe-webhook --no-verify-jwt
```
The functions check the signed-in user themselves, so `--no-verify-jwt` is correct (and required with the new `sb_` keys). Supabase gives the functions the project keys automatically (`SUPABASE_SECRET_KEYS`, or the legacy `SUPABASE_SERVICE_ROLE_KEY`) — you don't set them.

Optional: `ANTHROPIC_MODEL` to choose a different Claude model (default `claude-sonnet-5-5`).

## 8. Stripe webhook (5 min)
1. Stripe → **Developers → Webhooks → Add endpoint**.
2. URL: `https://xxxx.supabase.co/functions/v1/stripe-webhook`
3. Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`.
4. Copy the **Signing secret** (`whsec_...`) and run:
   ```bash
   supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...
   ```

## 9. Test everything (10 min)
1. Sign up with a second email (not admin).
2. Do a Reading section → score appears in **Score history** at the top.
3. Writing → ask for AI score → you should see "no credits" and the Pricing link.
4. Pricing → Buy credits → pay with test card **4242 4242 4242 4242**, any future date, any CVC → you return to Account with **10 credits**.
5. Writing → AI score → report appears, credits go to 9.
6. Subscribe with the test card → Account shows "Unlimited AI until …". Manage billing → cancel → still unlimited until the date shown.
7. Admin → give credits to a user, hide a test, edit a question → check as the normal user.

## 10. Go live
1. Stripe: switch to **Live mode**, create the same 2 products, a live webhook (step 8) and copy the live keys.
2. `supabase secrets set STRIPE_SECRET_KEY=sk_live_... STRIPE_PRICE_CREDITS=price_live... STRIPE_PRICE_SUB=price_live... STRIPE_WEBHOOK_SECRET=whsec_live...`
3. Optional: a custom domain (GitHub Pages → Custom domain), then update the Site URL in Supabase, `js/config.js` and the `SITE_URL` secret.
4. Recommended before public launch: Supabase **Authentication → Attack Protection** → enable CAPTCHA; add a privacy policy and terms page.

---

## Everyday admin
- **Users, credits, payments, AI usage, show/hide tests:** website → Admin.
- **Edit or add tests:** Admin → Edit (form editor with preview), or "+ New test" (copies an existing test as a template; starts hidden).
- **Refunds:** Stripe dashboard. If you refund a credit pack, remove the credits in Admin → Give credits with a negative number.
- **Fair-use cap** for unlimited subscribers (default 200 per 30 days): `update app_settings set value='300' where key='ai_monthly_cap';`
- **Recorded audio for Listening (later):** in the editor, each Listening section has an optional "Recorded audio URL". Upload an mp3 (e.g. to Supabase Storage, public bucket) and paste its address — the site will play it instead of the device voice.

## Developer notes
- `content/tNN.txt` → `python3 scripts/build_tests.py` → `tests/tNN.json` → `python3 scripts/make_seed.py` → `supabase/seed.sql`. In the content files the correct option is written first; the build shuffles options.
- Local testing without any accounts: see `dev/` (`dev/resetdb.sh`, `node --experimental-strip-types dev/server.mjs`, `python3 dev/e2e.py`). Needs a local PostgreSQL on `/tmp/pg:54329`.
