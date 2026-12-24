"""End-to-end test of the website against dev/server.mjs (mock Supabase on real Postgres, fake Stripe/Claude).
Run: dev/resetdb.sh; node --experimental-strip-types dev/server.mjs & ; python3 dev/e2e.py"""
import json as _json
TOTAL = len([t for t in _json.load(open("tests/index.json"))])
import asyncio, json, subprocess, sys, pathlib
from playwright.async_api import async_playwright

BASE = 'http://localhost:8787'
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path('/home/claude/shots'); SHOTS.mkdir(exist_ok=True)
T1 = json.loads((ROOT / 'tests' / 't01.json').read_text())
PSQL = ['psql', '-h', '/tmp/pg', '-p', '54329', '-U', 'postgres', '-d', 'celpip', '-tAc']
sql = lambda q: subprocess.run(PSQL + [q], capture_output=True, text=True).stdout.strip()
results = []
def check(ok, msg):
    results.append((bool(ok), msg)); print(('PASS ' if ok else 'FAIL ') + msg)

async def modal_ok(pg):
    await pg.wait_for_selector('.modal .btn.primary', timeout=5000); await pg.click('.modal .btn.primary')

async def signup(pg, email):
    await pg.goto(BASE + '/#/signup'); await pg.wait_for_selector('#af')
    await pg.fill('input[name=email]', email); await pg.fill('input[name=password]', 'secret123'); await pg.click('#af button[type=submit]')
    await pg.wait_for_selector('.setgrid', timeout=10000)

async def signin(pg, email):
    await pg.goto(BASE + '/#/login'); await pg.wait_for_selector('#af')
    await pg.fill('input[name=email]', email); await pg.fill('input[name=password]', 'secret123'); await pg.click('#af button[type=submit]')
    await pg.wait_for_selector('.setgrid', timeout=10000)

async def reading_perfect(pg):
    await pg.goto(BASE + '/#/test/t01/reading'); await pg.wait_for_selector('#tNext'); await pg.click('#tNext')
    for k in ['P1', 'P2', 'P3', 'P4']:
        P = T1['reading'][k]
        await pg.wait_for_selector('select.dd')
        want = {}
        if k == 'P3':
            for i, s in enumerate(P['stmts']): want[f's{i+1}'] = 'ABCDE'.index(s['ans'])
        else:
            start = 6 if k == 'P2' else 1
            for i, q in enumerate(P['qs']): want[f'q{start+i}'] = q['ans']
            for n, b in P['blanks'].items(): want[f'b{n}'] = b['ans']
        sels = await pg.query_selector_all('select.dd')
        check(len(sels) == len(want), f'reading {k} shows {len(want)} questions (got {len(sels)})')
        for key, v in want.items(): await pg.select_option(f'select.dd[data-k="{key}"]', str(v))
        await pg.click('#tNext')
    await pg.wait_for_selector('text=Reading results'); big = await pg.inner_text('#tBody .big')
    check(big.strip() == '38 / 38', f'reading perfect answers score 38/38 (got {big})')
    await pg.screenshot(path=str(SHOTS / 'e2e_reading_result.png'))
    await pg.click('[data-rv="0"]'); await pg.wait_for_selector('select.ok')
    check(await pg.locator('select.bad').count() == 0, 'review shows all answers correct')
    await pg.click('#tBack'); await pg.click('#tNext')  # Done
    await pg.wait_for_selector('.setgrid')

async def listening_run(pg):
    await pg.goto(BASE + '/#/test/t01/listening'); await pg.wait_for_selector('#tNext:not(.hidden)')
    await pg.click('#tNext')
    for _ in range(200):
        if await pg.locator('text=Listening results').count(): break
        nxt = pg.locator('#tNext')
        if await nxt.is_visible() and await nxt.is_enabled():
            r = pg.locator('input[name=lq]')
            if await r.count(): await r.first.check()
            await nxt.click()
        else:
            await pg.evaluate('window.__skipAudio && window.__skipAudio()')
        await pg.wait_for_timeout(60)
    check(await pg.locator('text=Listening results').count() > 0, 'listening runs through all 6 parts to results')
    rows = await pg.locator('#tBody .tbl tr').count()
    check(rows == 39, f'listening results list 38 questions (got {rows-1})')
    await pg.screenshot(path=str(SHOTS / 'e2e_listening_result.png'))
    await pg.click('#tNext'); await pg.wait_for_selector('.setgrid')

ESSAY = ('Dear Mr. Rossi, I am writing to follow up on the heating problem in my apartment, which I reported last week. '
         'The radiators are cold most of the day and the temperature inside is only fifteen degrees. I work from home, so this is very difficult. '
         'Could you please send a technician by Friday? Thank you for your help. Sincerely, Hana')

async def writing_run(pg):
    await pg.goto(BASE + '/#/test/t01/writing'); await pg.wait_for_selector('#tNext:not(.hidden)'); await pg.click('#tNext')
    await pg.fill('#wbox', ESSAY); await pg.click('#tNext'); await modal_ok(pg)
    await pg.check('input[name=opt][value="1"]'); await pg.fill('#wbox', ESSAY.replace('Dear Mr. Rossi,', 'I prefer the fitness room.'))
    await pg.click('#tNext'); await modal_ok(pg)
    await pg.wait_for_selector('#ai0 .ai-go')

async def main():
    subprocess.run([str(ROOT / 'dev' / 'resetdb.sh')])
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 860})
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e) + ' @ ' + (e.stack or '').split(chr(10))[1:3].__str__() + ' url=' + pg.url))
        pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and errs.append(m.text))

        # 1. not signed in → public landing page (no app data); sign up → all tests
        await pg.goto(BASE + '/'); await pg.wait_for_selector('#landing h1')
        check(await pg.locator('#landing h1').is_visible() and not await pg.locator('#auth').is_visible() and await pg.locator('.set').count() == 0,
              'visitors see the public landing page, not the tests')
        await pg.click('#landing .hero a[href="#/login"]'); await pg.wait_for_selector('#af')
        check(not await pg.locator('#landing').is_visible(), 'Sign in opens the login form and hides the landing page')
        await signup(pg, 'alice@test.com')
        n = await pg.locator('.set').count(); check(n == TOTAL, f'home lists {TOTAL} tests (got {n})')
        check(not await pg.locator('#landing').is_visible(), 'signed-in users do not see the landing page')
        await pg.screenshot(path=str(SHOTS / 'e2e_home.png'))

        # 2. full 4-section run of test 1
        await reading_perfect(pg)
        await listening_run(pg)
        await writing_run(pg)
        calls0 = json.loads(await (await pg.request.get(BASE + '/__test/state')).text())['claudeCalls']
        await pg.click('#ai0 .ai-go'); await pg.wait_for_selector('.modal')
        txt = await pg.inner_text('.modal')
        check('no AI scoring credits' in txt, 'AI scoring without credits shows top-up message')
        await pg.click('.modal .btn.ghost')
        calls = json.loads(sql("select 1") and (await (await pg.request.get(BASE + '/__test/state')).text()))['claudeCalls']
        check(calls == calls0, 'Claude was not called for a user without credits')
        await pg.click('#tNext'); await pg.wait_for_selector('.setgrid')

        # Speaking with fake microphone; skip phases with NEXT
        await pg.goto(BASE + '/#/test/t01/speaking'); await pg.wait_for_selector('#tNext:not(.hidden)'); await pg.click('#tNext')
        for _ in range(60):
            if await pg.locator('text=Your Speaking answers').count(): break
            nxt = pg.locator('#tNext')
            if await nxt.is_visible() and await nxt.is_enabled(): await nxt.click()
            await pg.wait_for_timeout(500)
        check(await pg.locator('text=Your Speaking answers').count() > 0, 'speaking runs through all 8 tasks')
        check(await pg.locator('.scene').count() == 0 and await pg.locator('textarea[data-i]').count() == 8, 'speaking results show 8 answer boxes')
        await pg.click('#tNext'); await pg.wait_for_selector('.setgrid')
        hist = await pg.locator('.hist tr').count()
        check(hist - 1 == 4, f'score history shows 4 completed sections (got {hist-1})')
        top = await pg.inner_text('.hist')
        check('38/38' in top, 'history shows reading score 38/38')
        await pg.screenshot(path=str(SHOTS / 'e2e_history.png'))

        # 3. buy credits via (fake) Stripe checkout → webhook → credits
        await pg.goto(BASE + '/#/pricing'); await pg.click('[data-plan=credits]')
        await pg.wait_for_selector('#pay'); await pg.click('#pay')
        await pg.wait_for_selector('text=Your account'); await pg.wait_for_timeout(500)
        acc = await pg.inner_text('#page')
        check('AI credits: 10' in acc, 'credit pack purchase adds 10 credits')
        await writing_run(pg)
        await pg.click('#ai0 .ai-go'); await pg.wait_for_selector('.ai-report', timeout=15000)
        check(await pg.inner_text('#ai0 .ai-level') == '7', 'AI writing score returns a level')
        check(sql("select credits from profiles where email='alice@test.com'") == '9', 'one credit used for AI scoring')
        await pg.screenshot(path=str(SHOTS / 'e2e_ai_report.png'), full_page=False)
        # AI failure refunds
        await pg.request.get(BASE + '/__test/claude?mode=fail')
        await pg.click('#ai1 .ai-go'); await pg.wait_for_selector('.modal'); await pg.click('.modal .btn.primary')
        check(sql("select credits from profiles where email='alice@test.com'") == '9', 'failed AI scoring does not use a credit')
        await pg.request.get(BASE + '/__test/claude?mode=ok')
        await pg.click('#tNext'); await pg.wait_for_selector('.setgrid')

        # 5. bypass attempts from the browser with the user's own token
        r = await pg.evaluate("""async () => {
          const s = JSON.parse(localStorage.getItem('celpip.session')); const C = window.CELPIP_CONFIG;
          const h = {apikey: C.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json'};
          const a = await fetch(C.SUPABASE_URL + '/rest/v1/rpc/reserve_ai_credit', {method:'POST', headers:h, body: JSON.stringify({p_user: s.user.id, p_kind:'writing'})});
          const b = await fetch(C.SUPABASE_URL + '/rest/v1/profiles?id=eq.' + s.user.id, {method:'PATCH', headers:h, body: JSON.stringify({credits: 999})});
          const c = await fetch(C.SUPABASE_URL + '/rest/v1/rpc/apply_credit_purchase', {method:'POST', headers:h, body: JSON.stringify({p_user: s.user.id, p_ref:'hack', p_credits: 500, p_amount: 0, p_currency:'cad'})});
          return [a.status, b.status, c.status]; }""")
        check(r[0] == 403 and r[2] == 403, f'user cannot call credit functions directly (status {r})')
        check(sql("select credits from profiles where email='alice@test.com'") == '9', 'credits unchanged after bypass attempts')

        # Subscription for a second user (Bob, no credits)
        pg2 = await (await b.new_context(viewport={'width': 1280, 'height': 860})).new_page()
        await signup(pg2, 'bob@test.com')
        await pg2.goto(BASE + '/#/pricing'); await pg2.click('[data-plan=sub]'); await pg2.wait_for_selector('#pay'); await pg2.click('#pay')
        await pg2.wait_for_selector('text=Your account'); await pg2.wait_for_timeout(500)
        check('Unlimited AI until' in await pg2.inner_text('#page'), 'subscription activates unlimited AI')
        await writing_run(pg2); await pg2.click('#ai0 .ai-go'); await pg2.wait_for_selector('.ai-report', timeout=15000)
        check('subscription' in (await pg2.inner_text('#ai0')).lower(), 'subscriber scored via subscription')
        check(sql("select count(*) from ai_usage u join profiles p on p.id=u.user_id where p.email='bob@test.com' and source='subscription' and status='done'") == '1', 'subscription usage recorded')

        # 4. admin: grant credits, hide a test, edit a question
        sql("update profiles set is_admin = true where email='admin@test.com'")
        pa = await (await b.new_context(viewport={'width': 1280, 'height': 860})).new_page()
        await signup(pa, 'admin@test.com'); sql("update profiles set is_admin = true where email='admin@test.com'")
        await pa.goto(BASE + '/#/admin'); await pa.wait_for_selector('.tiles')
        check(await pa.locator('[data-grant]').count() == 3, 'admin sees all users')
        await pa.screenshot(path=str(SHOTS / 'e2e_admin.png'), full_page=True)
        await pa.click('[data-grant][data-email="alice@test.com"]'); await pa.fill('.modal input[name=n]', '5'); await pa.click('.modal .btn.primary')
        await pa.wait_for_timeout(800)
        check(sql("select credits from profiles where email='alice@test.com'") == '14', 'admin granted 5 credits (9 → 14)')
        await pa.uncheck('[data-pub="t10"]'); await pa.wait_for_timeout(600)
        check(sql("select published from tests where id='t10'") == 'f', 'admin hid test 10')
        await pa.goto(BASE + '/#/admin/edit/t01'); await pa.wait_for_selector('.ed-tree')
        sel = 'textarea[data-p=\'["reading","P1","qs",0,"q"]\']'
        await pa.evaluate("document.querySelectorAll('.ed-tree details').forEach(d => d.open = true)")
        await pa.fill(sel, 'EDITED: Why did Gerald write the letter?')
        await pa.click('#save'); await pa.wait_for_timeout(800)
        check('EDITED' in sql("select data->'reading'->'P1'->'qs'->0->>'q' from tests where id='t01'"), 'admin edit saved to database')
        await pa.screenshot(path=str(SHOTS / 'e2e_editor.png'))
        # preview from editor
        await pa.click('[data-prev="writing"]'); await pa.wait_for_selector('#tTitle')
        check('(preview)' in await pa.inner_text('#tTitle'), 'editor preview opens the test')
        await pa.click('#tExit'); await modal_ok(pa); await pa.wait_for_selector('.ed-tree')
        check(True, 'preview returns to the editor')

        # Alice sees the admin changes
        await pg.goto(BASE + '/'); await pg.reload(); await pg.wait_for_selector('.setgrid')
        check(await pg.locator('.set').count() == TOTAL - 1, 'hidden test no longer shown to users')
        await pg.goto(BASE + '/#/test/t01/reading'); await pg.wait_for_selector('#tNext:not(.hidden)'); await pg.click('#tNext')
        check(await pg.locator('text=EDITED: Why did Gerald').count() == 1, 'user sees the edited question')
        await pg.click('#tExit'); await modal_ok(pg)

        # Sign out / sign in again keeps history (cross-device)
        await pg.goto(BASE + '/'); await pg.wait_for_selector('#signout'); await pg.click('#signout'); await pg.wait_for_selector('#af')
        # iPad-sized, touch device
        ipad = await b.new_context(viewport={'width': 820, 'height': 1180}, is_mobile=True, has_touch=True,
                                   user_agent='Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
        pi = await ipad.new_page(); pi.on('pageerror', lambda e: errs.append('ipad: ' + str(e) + ' @ ' + (e.stack or '').split(chr(10))[1:3].__str__() + ' url=' + pi.url))
        await signin(pi, 'alice@test.com')
        check(await pi.locator('.set').count() == TOTAL - 1 and '38/38' in await pi.inner_text('.hist'), 'iPad: signed in, tests and history from other device shown')
        await pi.screenshot(path=str(SHOTS / 'e2e_ipad_home.png'))
        await pi.goto(BASE + '/#/test/t02/reading'); await pi.wait_for_selector('#tNext:not(.hidden)'); await pi.tap('#tNext'); await pi.wait_for_selector('select.dd')
        await pi.screenshot(path=str(SHOTS / 'e2e_ipad_reading.png'))
        await pi.goto(BASE + '/#/test/t03/speaking'); await pi.wait_for_selector('#tNext:not(.hidden)'); await pi.tap('#tNext')
        for _ in range(3): await pi.wait_for_timeout(400); await pi.tap('#tNext')
        await pi.wait_for_timeout(500)
        for _ in range(3):
            if await pi.locator('.scene').count(): break
            await pi.tap('#tNext'); await pi.wait_for_timeout(700)
        await pi.screenshot(path=str(SHOTS / 'e2e_ipad_scene.png'))
        check(await pi.locator('.scene').count() == 1, 'iPad: speaking picture task renders')

        check(not errs, 'no JavaScript errors: ' + '; '.join(errs[:5]))
        await b.close()
    bad = [m for ok, m in results if not ok]
    print(f'\n{len(results) - len(bad)}/{len(results)} checks passed')
    sys.exit(1 if bad else 0)

asyncio.run(main())
