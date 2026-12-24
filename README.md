# CELPIP Mock

Free, realistic CELPIP-General practice tests in the browser: full original tests (Listening, Reading, Writing, Speaking) with real-test timing, recorded Listening audio, automatic Listening/Reading scores and score history synced to your account. Optional paid AI feedback for Writing and Speaking.

- Live site: https://thampofficial.github.io/celpip-website/
- Setup (Supabase, Stripe, Claude API, GitHub Pages): see [SETUP.md](SETUP.md)

## How it is built
| Part | Files |
|---|---|
| Practice app (static, GitHub Pages) | `index.html`, `css/`, `js/` |
| Public pages for search engines (landing, guides, pricing, legal, Thai pages) | `site/pages/*.html` + `site/config.json` → `scripts/build_site.py` |
| Tests (original content) | `content/*.txt` → `tests/*.json` → `supabase/seed.sql` |
| Listening audio | `scripts/gen_audio.py` (GitHub Action) → `audio/` |
| Database, security rules, credit logic | `supabase/migrations/` |
| Server functions (AI scoring, Stripe) | `supabase/functions/` |
| Local test harness | `dev/` |

## Public pages and SEO
The app needs a login, so the pages search engines read are plain HTML built from `site/pages/`:

```
python3 scripts/build_site.py    # writes <page>/index.html, the landing part of index.html, sitemap.xml, robots.txt, llms.txt
python3 scripts/make_images.py   # favicons and the social share image (after changing the logo or the test count)
```

- `site/config.json` holds the site URL, prices, contact email and `live_tests` (how many tests are in the live database). Change `live_tests` only after the new tests are seeded, then run both scripts.
- If the site moves to its own domain, change `base` in `site/config.json`, rebuild, and update `SITE_URL` in `js/config.js` and the Supabase/Stripe redirect URLs.
- The build checks every page for one `<h1>`, title and description length, broken links and valid structured data, and stops if anything fails.

CELPIP® is a registered trademark of Paragon Testing Enterprises. This project is not affiliated with or endorsed by Paragon. All practice questions are original.
