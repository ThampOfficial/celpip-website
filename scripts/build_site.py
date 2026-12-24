#!/usr/bin/env python3
"""Build the public pages that search engines and AI assistants can read.

The practice-test app (index.html + js/) needs a login and renders with JavaScript, so on its
own it shows crawlers nothing but a sign-in form. This script writes plain HTML pages that
work without JavaScript:

  site/pages/*.html   one file per page: a JSON header in an HTML comment, then the body
  site/config.json    site URL, prices, contact, number of tests that are live

Output: <slug>/index.html for each page, the landing section and <head> of index.html
(between the SEO markers), 404.html, sitemap.xml, robots.txt and llms.txt.

Usage:  python3 scripts/build_site.py          build everything and run the checks
"""
import glob, html, json, os, re, sys
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = json.load(open(os.path.join(ROOT, 'site', 'config.json')))
BASE = CFG['base']
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
from gen_audio import clip_hash  # noqa: E402  (same hash the app uses to find recorded audio)

esc = lambda s: html.escape(str(s), quote=True)
LETTERS = 'ABCDE'

# ---------------------------------------------------------------- tests
def load_tests():
    files = sorted(glob.glob(os.path.join(ROOT, 'tests', 't[0-9]*.json')), key=lambda f: int(re.sub(r'\D', '', os.path.basename(f))))
    return [json.load(open(f)) for f in files]

TESTS = {t['id']: t for t in load_tests()}
LIVE = [t for t in load_tests()][:CFG['live_tests']]

# ---------------------------------------------------------------- labels
L = {
    'en': dict(tests='Free tests', guide='Test guide', scores='Scores & CLB', pricing='Pricing', other='ไทย', other_slug='th',
               signin='Sign in', start='Start free', practice='Practice', guides='Guides', about_h='About',
               fp='Free practice tests', fmt='Test format', lis='Listening', rea='Reading', wri='Writing', spe='Speaking',
               about='About', contact='Contact', privacy='Privacy', terms='Terms & refunds',
               disclaimer='CELPIP® is a registered trademark of Paragon Testing Enterprises. CELPIP Mock is independent and is not affiliated with or endorsed by Paragon. All practice questions are original. Scores on this site are estimates, not official results.',
               by='By', updated='Updated', home='Home', skip='Skip to content'),
    'th': dict(tests='ข้อสอบฟรี', guide='คู่มือ CELPIP', scores='คะแนน & CLB', pricing='ราคา', other='English', other_slug='',
               signin='เข้าสู่ระบบ', start='เริ่มฝึกฟรี', practice='ฝึกทำข้อสอบ', guides='คู่มือ', about_h='เกี่ยวกับเรา',
               fp='ข้อสอบ CELPIP ฟรี', fmt='รูปแบบข้อสอบ', lis='Listening', rea='Reading', wri='Writing', spe='Speaking',
               about='เกี่ยวกับเรา', contact='ติดต่อ', privacy='ความเป็นส่วนตัว', terms='เงื่อนไขและการคืนเงิน',
               disclaimer='CELPIP® เป็นเครื่องหมายการค้าจดทะเบียนของ Paragon Testing Enterprises เว็บ CELPIP Mock เป็นเว็บอิสระ ไม่ได้เกี่ยวข้องหรือได้รับการรับรองจาก Paragon ข้อสอบทั้งหมดเขียนขึ้นใหม่ คะแนนบนเว็บนี้เป็นค่าประมาณ ไม่ใช่ผลสอบจริง',
               by='โดย', updated='อัปเดต', home='หน้าแรก', skip='ข้ามไปที่เนื้อหา'),
}

def human_date(iso, lang):
    y, m, d = map(int, iso.split('-'))
    if lang == 'th':
        th = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
        return f'{d} {th[m - 1]} {y + 543}'
    return date(y, m, d).strftime('%B %-d, %Y')

def url_of(slug):
    return BASE + (slug + '/' if slug else '')

def logo(rel, home_slug=''):
    return (f'<a href="{rel}{home_slug + "/" if home_slug else ""}" class="logo" aria-label="CELPIP Mock home">'
            '<span class="mark" aria-hidden="true"><b></b><b></b><b></b><b></b></span>CELPIP Mock</a>')

def header(lang, rel, active):
    t = L[lang]; p = 'th/' if lang == 'th' else ''
    def a(slug, label, key):
        return f'<a href="{rel}{slug}"{" class=\"on\" aria-current=\"page\"" if active == key else ""}>{label}</a>'
    other = f'<a href="{rel}{t["other_slug"] + "/" if t["other_slug"] else ""}" hreflang="{"en" if lang == "th" else "th"}" lang="{"en" if lang == "th" else "th"}">{t["other"]}</a>'
    return (f'<a class="skip" href="#main">{t["skip"]}</a><header class="top site-head">{logo(rel, "th" if lang == "th" else "")}'
            f'<nav aria-label="Main">{a("practice-tests/", t["tests"], "tests")}{a(p + "celpip-guide/", t["guide"], "guide")}'
            f'{a("celpip-scores/", t["scores"], "scores")}{a("pricing/", t["pricing"], "pricing")}{other}'
            f'<a href="{rel}#/login" class="signin">{t["signin"]}</a><a href="{rel}#/signup" class="btn primary sm">{t["start"]}</a></nav></header>')

def footer(lang, rel):
    t = L[lang]; p = 'th/' if lang == 'th' else ''
    col = lambda h, links: f'<div><h2>{h}</h2><ul>' + ''.join(f'<li><a href="{rel}{s}">{x}</a></li>' for s, x in links) + '</ul></div>'
    return (f'<footer class="site-foot"><div class="cols">'
            + col(t['practice'], [('practice-tests/', t['fp']), ('pricing/', t['pricing']), ('#/signup', t['start']), ('#/login', t['signin'])])
            + col(t['guides'], [(p + 'celpip-guide/', t['fmt']), ('celpip-listening/', t['lis']), ('celpip-reading/', t['rea']), ('celpip-writing/', t['wri']), ('celpip-speaking/', t['spe']), ('celpip-scores/', t['scores'])])
            + col(t['about_h'], [('about/', t['about']), ('privacy/', t['privacy']), ('terms/', t['terms']), (('' if lang == 'th' else 'th/'), t['other'])])
            + f'<div><h2>{t["contact"]}</h2><p><a href="mailto:{CFG["email"]}">{CFG["email"]}</a></p><p class="muted">Vancouver, BC, Canada</p></div>'
            f'</div><p class="legal">{t["disclaimer"]}</p><p class="legal">© 2026 CELPIP Mock</p></footer>')

# ---------------------------------------------------------------- samples from real tests
def listening_sample(tid, n, rel):
    T = TESTS[tid]; P = next(p for p in T['listening']['parts'] if p['n'] == int(n)); S = P['sections'][0]
    h = clip_hash(S['lines']); src = f'{rel}audio/{h}.mp3'
    assert os.path.exists(os.path.join(ROOT, 'audio', h + '.mp3')), f'missing audio {h} for {tid} part {n}'
    qs = ''.join(f'<li><p>{esc(q["q"])}</p><ol class="opts" type="A">' + ''.join(f'<li>{esc(o)}</li>' for o in q['opts']) + '</ol></li>' for q in S['qs'])
    ans = ''.join(f'<li>{LETTERS[q["ans"]]}. {esc(q["opts"][q["ans"]])}</li>' for q in S['qs'])
    tscript = ''.join(f'<p><b>{esc(w)}:</b> {esc(x)}</p>' for w, x in S['lines'])
    return (f'<div class="try"><p class="ctx">{esc(P["ctx"])}</p>'
            f'<audio controls preload="none" src="{src}">Your browser cannot play this audio.</audio>'
            f'<ol class="qlist">{qs}</ol>'
            f'<details><summary>Show the answers</summary><ol class="anslist">{ans}</ol></details>'
            f'<details><summary>Show the transcript</summary><div class="tscript">{tscript}</div></details></div>')

def reading_sample(tid, n, rel):
    R = TESTS[tid]['reading'][f'P{n}']
    paras = ''.join(f'<p>{esc(p)}</p>' for p in R['passage'])
    st = ''.join(f'<li>{esc(s["s"])}</li>' for s in R['stmts'])
    ans = ''.join(f'<li>{s["ans"]}{" (not given)" if s["ans"] == "E" else ""}</li>' for s in R['stmts'])
    return (f'<div class="try"><div class="passage">{paras}</div>'
            f'<p><b>Which paragraph has the information?</b> Choose A, B, C or D. Choose E if it is not in any paragraph.</p>'
            f'<ol class="qlist">{st}</ol><details><summary>Show the answers</summary><ol class="anslist">{ans}</ol></details></div>')

def para(text):
    return ''.join(f'<p>{esc(x)}</p>' for x in str(text).split('\n') if x.strip())

def words(text):
    return len(re.findall(r"[A-Za-z0-9'’-]+", text))

def writing_sample(tid, task, rel):
    W = TESTS[tid]['writing'][task]
    if task == 't1':
        pts = ''.join(f'<li>{esc(p)}</li>' for p in W['points'])
        return (f'<div class="try"><h3>{esc(W["title"])}</h3><p>{esc(W["info"])}</p><p>{esc(W["task"])}</p><ul>{pts}</ul>'
                f'<details><summary>Show a sample answer ({words(W["sample"])} words)</summary><div class="sample">{para(W["sample"])}</div></details></div>')
    opts = ''.join(f'<li><b>Option {"AB"[i]}:</b> {esc(o)}</li>' for i, o in enumerate(W['options']))
    return (f'<div class="try"><h3>{esc(W["title"])}</h3><p>{esc(W["info"])}</p><ul>{opts}</ul>'
            f'<p>Choose one option and explain why in about 150–200 words.</p>'
            f'<details><summary>Show a sample answer ({words(W["sample"])} words)</summary><div class="sample">{para(W["sample"])}</div></details></div>')

def speaking_sample(tid, task, rel):
    S = TESTS[tid]['speaking'][task]
    prompt = S.get('text') or S.get('q') or S.get('situation') or ''
    return (f'<div class="try"><p class="prompt">{esc(prompt)}</p>'
            f'<details><summary>Show a sample answer</summary><div class="sample">{para(S["sample"])}</div></details></div>')

def catalog(rel):
    rows = []
    for i, T in enumerate(LIVE, 1):
        L1 = T['listening']['parts'][0]['ctx']
        L1 = re.sub(r'^You will hear (a|an) ', '', L1).rstrip('.')
        rows.append(f'<tr><td><b>{esc(T["title"].replace("Practice ", ""))}</b></td><td>{esc(L1[0].upper() + L1[1:])}</td>'
                    f'<td>{esc(T["writing"]["t1"]["title"])}</td><td>{esc(T["writing"]["t2"]["title"])}</td></tr>')
    return ('<div class="tblwrap"><table class="tbl catalog"><caption class="sr">Topics in each practice test</caption>'
            '<thead><tr><th scope="col">Test</th><th scope="col">Listening Part 1</th><th scope="col">Writing Task 1</th><th scope="col">Writing Task 2</th></tr></thead>'
            '<tbody>' + ''.join(rows) + '</tbody></table></div>')

def level_tracks():
    out = []
    for k, lab, lv in [('listening', 'Listening', 8), ('reading', 'Reading', 7), ('writing', 'Writing', 6), ('speaking', 'Speaking', 7)]:
        ticks = '<i class="tk-tick"></i>' * 12
        out.append(f'<div class="track s-{k}"><div class="tk-name">{lab}</div><div class="tk-rail" style="--lv:{lv};--tg:7">'
                   f'<span class="tk-ticks">{ticks}</span><span class="tk-fill"></span><span class="tk-target"></span></div><div class="tk-val">{lv}</div></div>')
    return '<div class="demo-track" role="img" aria-label="Example result: estimated level for each skill against a CLB 7 target">' + ''.join(out) + '</div>'

# ---------------------------------------------------------------- page assembly
FUNCS = {'listening_sample': listening_sample, 'reading_sample': reading_sample, 'writing_sample': writing_sample, 'speaking_sample': speaking_sample}

def fill(text, rel, lang):
    simple = {'rel': rel, 'base': BASE, 'live_tests': CFG['live_tests'], 'email': CFG['email'], 'owner': CFG['owner'],
              'price_credits': CFG['price_credits'], 'credits_count': CFG['credits_count'], 'price_sub': CFG['price_sub'],
              'cap': CFG['cap'], 'currency': CFG['currency'], 'updated_human': human_date(CFG['updated'], lang)}
    def rep(m):
        parts = m.group(1).split()
        if parts[0] in simple: return str(simple[parts[0]])
        if parts[0] in FUNCS: return FUNCS[parts[0]](*parts[1:], rel)
        if parts[0] == 'catalog': return catalog(rel)
        if parts[0] == 'level_tracks': return level_tracks()
        raise KeyError(f'unknown token {{{{{m.group(1)}}}}}')
    return re.sub(r'\{\{([^}]+)\}\}', rep, text)

def parse(path):
    raw = open(path, encoding='utf-8').read()
    m = re.match(r'\s*<!--\s*(\{.*?\})\s*-->\s*(.*)\Z', raw, re.S)
    if not m: raise SystemExit(f'{path}: missing JSON header')
    meta = json.loads(m.group(1)); meta['_body'] = m.group(2); meta['_file'] = os.path.basename(path)
    return meta

def strip_tags(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s))).strip()

def json_ld(meta, body, url, rel):
    lang = meta.get('lang', 'en'); g = []
    org = {'@type': 'Organization', '@id': BASE + '#org', 'name': CFG['brand'], 'url': BASE, 'email': CFG['email'],
           'logo': BASE + 'assets/icon-512.png', 'founder': {'@id': BASE + 'about/#thamp'}}
    person = {'@type': 'Person', '@id': BASE + 'about/#thamp', 'name': CFG['owner'], 'url': BASE + 'about/',
              'homeLocation': {'@type': 'Place', 'name': 'Vancouver, British Columbia, Canada'}}
    kind = meta.get('type', 'page')
    if kind == 'home':
        g += [{'@type': 'WebSite', '@id': BASE + '#site', 'name': CFG['brand'], 'alternateName': 'CELPIP Mock practice tests', 'url': BASE,
               'inLanguage': ['en', 'th'], 'publisher': {'@id': BASE + '#org'}}, org, person,
              {'@type': 'WebApplication', 'name': CFG['brand'], 'url': BASE, 'applicationCategory': 'EducationalApplication',
               'operatingSystem': 'Any (web browser)', 'isAccessibleForFree': True,
               'offers': [{'@type': 'Offer', 'name': 'Practice tests', 'price': '0', 'priceCurrency': CFG['currency']},
                          {'@type': 'Offer', 'name': f'{CFG["credits_count"]} AI scorings', 'price': CFG['price_credits'].strip('$'), 'priceCurrency': CFG['currency']},
                          {'@type': 'Offer', 'name': 'Unlimited AI scoring, monthly', 'price': CFG['price_sub'].strip('$'), 'priceCurrency': CFG['currency']}]}]
    elif kind == 'article':
        g.append({'@type': 'Article', 'headline': meta['h1'], 'description': meta['description'], 'inLanguage': lang, 'url': url,
                  'mainEntityOfPage': url, 'image': BASE + 'assets/og-image.png',
                  'datePublished': meta.get('published', CFG['published']), 'dateModified': meta.get('updated', CFG['updated']),
                  'author': {'@type': 'Person', 'name': CFG['owner'], 'url': BASE + 'about/'},
                  'publisher': {'@type': 'Organization', 'name': CFG['brand'], 'logo': {'@type': 'ImageObject', 'url': BASE + 'assets/icon-512.png'}}})
    elif kind == 'about':
        g += [{'@type': 'AboutPage', 'url': url, 'name': meta['title'], 'mainEntity': {'@id': BASE + '#org'}}, org, person]
    faqs = re.findall(r'<details class="faq"[^>]*>\s*<summary>(.*?)</summary>(.*?)</details>', body, re.S)
    if faqs:
        g.append({'@type': 'FAQPage', 'inLanguage': lang, 'mainEntity': [{'@type': 'Question', 'name': strip_tags(q),
                  'acceptedAnswer': {'@type': 'Answer', 'text': strip_tags(a)}} for q, a in faqs]})
    crumbs = meta.get('crumbs')
    if crumbs:
        g.append({'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': url_of(s)} for i, (n, s) in enumerate(crumbs)]})
    if not g: return ''
    return '<script type="application/ld+json">' + json.dumps({'@context': 'https://schema.org', '@graph': g}, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/') + '</script>'

FONT = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700;800&display=swap'
FONT_TH = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible+Next:wght@400;600;700;800&family=Sarabun:wght@400;600;700&display=swap'

def head(meta, url, rel, body):
    lang = meta.get('lang', 'en'); alt = meta.get('alt') or {}
    robots = 'noindex, follow' if meta.get('noindex') else 'index, follow, max-image-preview:large'
    links = ''
    if alt:
        pairs = {lang: url, **{k: url_of(v) for k, v in alt.items()}}
        links = ''.join(f'<link rel="alternate" hreflang="{k}" href="{v}">' for k, v in sorted(pairs.items()))
        links += f'<link rel="alternate" hreflang="x-default" href="{pairs.get("en", url)}">'
    font = FONT_TH if lang == 'th' else FONT
    og_type = 'article' if meta.get('type') == 'article' else 'website'
    return (f'<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
            f'<title>{esc(meta["title"])}</title><meta name="description" content="{esc(meta["description"])}">'
            f'<meta name="robots" content="{robots}">' + ('' if meta.get('noindex') else f'<link rel="canonical" href="{url}">') + links +
            f'<meta property="og:type" content="{og_type}"><meta property="og:site_name" content="{CFG["brand"]}">'
            f'<meta property="og:title" content="{esc(meta.get("og_title", meta["title"]))}"><meta property="og:description" content="{esc(meta["description"])}">'
            f'<meta property="og:url" content="{url}"><meta property="og:image" content="{BASE}assets/og-image.png">'
            f'<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'
            f'<meta property="og:image:alt" content="CELPIP Mock: free full-length CELPIP-General practice tests">'
            f'<meta property="og:locale" content="{"th_TH" if lang == "th" else "en_CA"}"><meta name="twitter:card" content="summary_large_image">'
            f'<meta name="theme-color" content="#123f31">'
            f'<link rel="icon" href="{rel}favicon.ico" sizes="48x48"><link rel="icon" href="{rel}assets/icon.svg" type="image/svg+xml">'
            f'<link rel="apple-touch-icon" href="{rel}assets/apple-touch-icon.png">'
            f'<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
            f'<link rel="stylesheet" href="{font}" media="print" onload="this.media=\'all\'"><noscript><link rel="stylesheet" href="{font}"></noscript>'
            f'<link rel="stylesheet" href="{rel}css/app.css"><link rel="stylesheet" href="{rel}css/site.css">'
            + json_ld(meta, body, url, rel))

def crumbs_html(meta, rel):
    c = meta.get('crumbs')
    if not c or len(c) < 2: return ''
    items = [f'<a href="{rel}{s + "/" if s else ""}">{esc(n)}</a>' for n, s in c[:-1]] + [f'<span aria-current="page">{esc(c[-1][0])}</span>']
    return '<nav class="crumbs" aria-label="Breadcrumb">' + ' › '.join(items) + '</nav>'

def byline(meta, lang):
    if meta.get('type') != 'article': return ''
    t = L[lang]
    return (f'<p class="byline">{t["by"]} <a href="' + '{{rel}}' + f'about/">{CFG["owner"]}</a> · {t["updated"]} '
            f'<time datetime="{meta.get("updated", CFG["updated"])}">{human_date(meta.get("updated", CFG["updated"]), lang)}</time></p>')

def page_html(meta, rel):
    lang = meta.get('lang', 'en'); url = url_of(meta['slug']) if meta['slug'] != '404' else BASE + '404.html'
    for k in ('title', 'description', 'h1'):
        if k in meta: meta[k] = fill(meta[k], rel, lang)
    body = fill(meta['_body'], rel, lang)
    top = crumbs_html(meta, rel) + (f'<h1>{esc(meta["h1"])}</h1>' if meta.get('h1') else '') + fill(byline(meta, lang), rel, lang)
    if meta.get('width') == 'full':  # landing layout: the body brings its own sections
        main = f'<main id="main">{top}{body}</main>'
    else:
        main = f'<main id="main" class="wrap {meta.get("width", "narrow")} prose">{top}{body}</main>'
    return (f'<!DOCTYPE html>\n<html lang="{lang}"><head>{head(meta, url, rel, body)}</head>'
            f'<body class="site lang-{lang}">{header(lang, rel, meta.get("nav"))}{main}{footer(lang, rel)}</body></html>\n'), url, body

def inject_home(meta):
    """Put the landing page into index.html (the app shell) between the SEO markers."""
    lang = 'en'; rel = ''; url = BASE
    for k in ('title', 'description'): meta[k] = fill(meta[k], rel, lang)
    body = fill(meta['_body'], rel, lang)
    path = os.path.join(ROOT, 'index.html'); src = open(path, encoding='utf-8').read()
    landing = f'{header(lang, rel, None)}<main id="main">{body}</main>{footer(lang, rel)}'
    for name, content in (('HEAD', head(meta, url, rel, body)), ('LANDING', landing)):
        a, b = f'<!-- SEO:{name} start -->', f'<!-- SEO:{name} end -->'
        if a not in src or b not in src: raise SystemExit(f'index.html is missing the {name} markers')
        src = src[:src.index(a) + len(a)] + content + src[src.index(b):]
    open(path, 'w', encoding='utf-8').write(src)
    return url, body

# ---------------------------------------------------------------- files for crawlers
def sitemap(pages):
    out = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    for m in pages:
        if m.get('noindex'): continue
        url = url_of(m['slug']); alts = ''
        if m.get('alt'):
            pairs = {m.get('lang', 'en'): url, **{k: url_of(v) for k, v in m['alt'].items()}}
            alts = ''.join(f'<xhtml:link rel="alternate" hreflang="{k}" href="{v}"/>' for k, v in sorted(pairs.items()))
        out.append(f'<url><loc>{url}</loc><lastmod>{m.get("updated", CFG["updated"])}</lastmod>{alts}</url>')
    out.append('</urlset>')
    open(os.path.join(ROOT, 'sitemap.xml'), 'w').write('\n'.join(out) + '\n')

def robots():
    open(os.path.join(ROOT, 'robots.txt'), 'w').write(
        '# Search engines and AI assistants may read every public page.\n'
        '# Note: crawlers only read robots.txt at the root of a domain. While this site lives at\n'
        '# thampofficial.github.io/celpip-website/, this file starts working once the site has its own domain.\n'
        f'User-agent: *\nAllow: /\n\nSitemap: {BASE}sitemap.xml\n')

def llms(pages):
    c = CFG
    lines = [f'# {c["brand"]}', '',
             f'> Free, full-length CELPIP-General practice tests in the browser: {c["live_tests"]} complete tests covering Listening, Reading, Writing and Speaking,',
             '> with real timing, recorded Listening audio and instant estimated levels for Listening and Reading.',
             '> Optional paid AI feedback for Writing and Speaking. Independent; not affiliated with Paragon Testing Enterprises.', '',
             '## Key facts',
             f'- Practice tests: {c["live_tests"]} full CELPIP-General practice tests, free with an account (email and password).',
             '- Each test: Listening 6 parts (38 questions), Reading 4 parts (38 questions), Writing 2 tasks, Speaking 8 tasks.',
             '- Listening and Reading are scored instantly; the level shown is an estimate based on Paragon\'s published approximate raw-score charts.',
             f'- AI feedback on Writing and Speaking: {c["price_credits"]} {c["currency"]} for {c["credits_count"]} scorings (credits do not expire), or {c["price_sub"]} {c["currency"]} per month (fair use: up to {c["cap"]} scorings per 30 days). A failed scoring does not use a credit.',
             '- Refunds: unused credits can be refunded within 14 days of purchase. Monthly plans can be cancelled any time and stay active until the end of the paid month.',
             '- Language: the practice tests are in English (like the real test). Guides are available in English and Thai.',
             f'- Made by {c["owner"]} in Vancouver, British Columbia, Canada. Contact: {c["email"]}', '',
             '## Pages']
    for m in pages:
        if m.get('noindex'): continue
        lines.append(f'- [{m.get("h1") or m["title"]}]({url_of(m["slug"])}): {m["description"]}')
    open(os.path.join(ROOT, 'llms.txt'), 'w').write('\n'.join(lines) + '\n')

# ---------------------------------------------------------------- checks
def check(built):
    problems = []
    for path, meta in built:
        doc = open(path, encoding='utf-8').read()
        name = os.path.relpath(path, ROOT)
        part = doc if not name == 'index.html' else doc[doc.index('<!-- SEO:LANDING start -->'):doc.index('<!-- SEO:LANDING end -->')]
        if len(re.findall(r'<h1[\s>]', part)) != 1: problems.append(f'{name}: needs exactly one <h1>')
        t = re.search(r'<title>(.*?)</title>', doc).group(1); d = re.search(r'name="description" content="(.*?)"', doc).group(1)
        if len(html.unescape(t)) > 65: problems.append(f'{name}: title is {len(html.unescape(t))} chars')
        if not 70 <= len(html.unescape(d)) <= 165: problems.append(f'{name}: description is {len(html.unescape(d))} chars')
        here = os.path.dirname(path)
        for href in re.findall(r'(?:href|src)="([^"#:?]+)', part):
            if href.startswith(('http', 'mailto', '//')): continue
            target = os.path.normpath(os.path.join(here, href))
            if href.endswith('/'): target = os.path.join(target, 'index.html')
            if not os.path.exists(target): problems.append(f'{name}: broken link {href}')
        for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', doc, re.S): json.loads(block.replace('<\\/', '</'))
    return problems

def main():
    metas = [parse(p) for p in sorted(glob.glob(os.path.join(ROOT, 'site', 'pages', '*.html')))]
    built = []
    for m in metas:
        if m['slug'] == '':
            inject_home(m); built.append((os.path.join(ROOT, 'index.html'), m)); continue
        depth = 1 if m['slug'] == '404' else m['slug'].count('/') + 1
        rel = '' if m['slug'] == '404' else '../' * depth
        if m['slug'] == '404':  # served from any depth: use absolute links
            rel = BASE
        doc, url, body = page_html(m, rel)
        out = os.path.join(ROOT, '404.html') if m['slug'] == '404' else os.path.join(ROOT, m['slug'], 'index.html')
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, 'w', encoding='utf-8').write(doc); built.append((out, m))
    sitemap(metas); robots(); llms(metas)
    probs = check([b for b in built if not b[1].get('noindex')])
    print(f'built {len(built)} pages, sitemap with {sum(1 for m in metas if not m.get("noindex"))} URLs')
    for p in probs: print('  !', p)
    if probs: sys.exit(1)

if __name__ == '__main__':
    main()
