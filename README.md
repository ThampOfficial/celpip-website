# CELPIP Mock

Free, realistic CELPIP-General practice tests in the browser: 10 full original tests (Listening, Reading, Writing, Speaking) with real-test timing, automatic Listening/Reading scores and score history synced to your account. Optional paid AI feedback for Writing and Speaking.

- Live site: https://thampofficial.github.io/celpip-website/
- Setup (Supabase, Stripe, Claude API, GitHub Pages): see [SETUP.md](SETUP.md)

## How it is built
| Part | Files |
|---|---|
| Website (static, GitHub Pages) | `index.html`, `css/`, `js/` |
| Tests (original content) | `content/*.txt` → `tests/*.json` → `supabase/seed.sql` |
| Database, security rules, credit logic | `supabase/migrations/` |
| Server functions (AI scoring, Stripe) | `supabase/functions/` |
| Local test harness | `dev/` |

CELPIP® is a registered trademark of Paragon Testing Enterprises. This project is not affiliated with or endorsed by Paragon. All practice questions are original.
