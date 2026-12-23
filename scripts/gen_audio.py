#!/usr/bin/env python3
"""Generate natural Listening audio with Google Cloud Text-to-Speech (Chirp 3 HD voices).

Every clip the site would read aloud (each Listening section, each Part 1-3 question,
the sound check) becomes audio/<hash>.mp3, where <hash> is computed from the exact
lines, the same way js/audio.js does. If a script is later edited, its hash changes and
the site falls back to the device voice until this script is run again.

Usage:  GOOGLE_TTS_KEY=... python3 scripts/gen_audio.py [t01 t02 ...] [--limit N] [--dry]
Needs ffmpeg. Existing files are skipped, so it is safe to re-run.
"""
import base64, glob, json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'audio')
KEY = os.environ.get('GOOGLE_TTS_KEY', '')
API = 'https://texttospeech.googleapis.com/v1'
RATE = 24000
GAP = 0.45  # seconds of silence between speakers
SOUND_CHECK = [['Narrator', 'This is a sound check. If you can hear this clearly, you are ready to begin.']]


def clip_hash(lines):
    """FNV-1a + djb2 over the UTF-16 code units of JSON.stringify(lines). Must match js/audio.js."""
    s = json.dumps(lines, ensure_ascii=False, separators=(',', ':'))
    units = s.encode('utf-16-le')
    a, b = 0x811C9DC5, 5381
    for i in range(0, len(units), 2):
        c = units[i] | (units[i + 1] << 8)
        a = ((a ^ c) * 0x01000193) & 0xFFFFFFFF
        b = ((b * 33) ^ c) & 0xFFFFFFFF
    return f'{a:08x}{b:08x}'


def call(path, body=None, tries=6):
    url = f'{API}/{path}{"&" if "?" in path else "?"}key={KEY}'
    data = json.dumps(body).encode() if body is not None else None
    for k in range(tries):
        req = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors='replace')[:300]
            if e.code in (429, 500, 503) and k < tries - 1:
                time.sleep(2 ** k + 1); continue
            raise SystemExit(f'Google TTS error {e.code}: {msg}')
        except urllib.error.URLError:
            if k < tries - 1: time.sleep(2 ** k + 1); continue
            raise


def voice_pools():
    vs = call('voices?languageCode=en-US')['voices']
    hd = [v for v in vs if 'Chirp3-HD' in v['name'] and v['languageCodes'][0] == 'en-US']
    fem = sorted(v['name'] for v in hd if v['ssmlGender'] == 'FEMALE')
    mal = sorted(v['name'] for v in hd if v['ssmlGender'] == 'MALE')
    if not fem or not mal: raise SystemExit('No Chirp 3 HD voices found for en-US.')
    return fem, mal


def cast_for(test_index, speakers, fem, mal):
    """Stable, distinct voice per speaker; the Narrator is the same voice in every test."""
    narr = next((v for v in fem if v.endswith('-Kore')), fem[0])
    pools = {'F': [v for v in fem if v != narr], 'M': mal}
    used = {'F': 0, 'M': 0}; out = {'Narrator': narr}
    for name, g in speakers.items():
        if name == 'Narrator': continue
        g = g if g in pools else 'F'
        p = pools[g]; out[name] = p[(test_index * 3 + used[g]) % len(p)]; used[g] += 1
    return out


def clips_for(test):
    """Yield every list of lines the site plays for this test."""
    for P in test.get('listening', {}).get('parts', []):
        for S in P['sections']:
            if S.get('lines') and not S.get('audio'): yield S['lines']
            if P['n'] < 4:
                for q in S['qs']: yield [['Narrator', q['q']]]


def synth_line(voice, text):
    r = call('text:synthesize', {
        'input': {'text': text},
        'voice': {'languageCode': 'en-US', 'name': voice},
        'audioConfig': {'audioEncoding': 'LINEAR16', 'sampleRateHertz': RATE},
    })
    pcm = base64.b64decode(r['audioContent'])
    return pcm[44:] if pcm[:4] == b'RIFF' else pcm  # strip WAV header


def build(lines, cast, dest):
    gap = b'\x00\x00' * int(RATE * GAP)
    parts = [synth_line(cast.get(who, cast['Narrator']), text) for who, text in lines if str(text).strip()]
    pcm = gap.join(parts) + gap
    with tempfile.NamedTemporaryFile(suffix='.raw', delete=False) as f: f.write(pcm); raw = f.name
    tmp = dest + '.part.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '1', '-i', raw,
                    '-codec:a', 'libmp3lame', '-b:a', '48k', tmp], check=True)
    os.replace(tmp, dest); os.unlink(raw)
    return sum(len(t) for _, t in lines)


def write_manifest():
    names = sorted(f[:-4] for f in os.listdir(OUT) if f.endswith('.mp3') and '.part' not in f)
    with open(os.path.join(OUT, 'manifest.json'), 'w') as f: json.dump(names, f, separators=(',', ':'))
    return len(names)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    dry = '--dry' in sys.argv
    limit = int(sys.argv[sys.argv.index('--limit') + 1]) if '--limit' in sys.argv else 0
    if limit: args = [a for a in args if a != str(limit)]
    os.makedirs(OUT, exist_ok=True)
    files = sorted(glob.glob(os.path.join(ROOT, 'tests', 't[0-9]*.json')))
    if args: files = [f for f in files if os.path.basename(f)[:-5] in args]
    jobs, chars = [], 0
    fem = mal = None
    if not dry:
        if not KEY: raise SystemExit('Set GOOGLE_TTS_KEY.')
        fem, mal = voice_pools(); print(f'{len(fem)} female and {len(mal)} male Chirp 3 HD voices')
    for idx, path in enumerate(files):
        T = json.load(open(path))
        cast = cast_for(idx, T.get('speakers', {}), fem, mal) if not dry else {}
        for lines in clips_for(T):
            h = clip_hash(lines); dest = os.path.join(OUT, h + '.mp3')
            if os.path.exists(dest) or any(j[2] == dest for j in jobs): continue
            jobs.append((lines, cast, dest)); chars += sum(len(t) for _, t in lines)
    h = clip_hash(SOUND_CHECK); dest = os.path.join(OUT, h + '.mp3')
    if not os.path.exists(dest):
        jobs.append((SOUND_CHECK, cast_for(0, {}, fem, mal) if not dry else {}, dest)); chars += len(SOUND_CHECK[0][1])
    if limit: jobs = jobs[:limit]
    print(f'{len(jobs)} clips to make, about {chars:,} characters')
    if dry: return
    done = 0
    with ThreadPoolExecutor(4) as ex:
        for _ in ex.map(lambda j: build(*j), jobs):
            done += 1
            if done % 25 == 0: print(f'  {done}/{len(jobs)}', flush=True)
    print(f'made {done} clips; manifest lists {write_manifest()}')


if __name__ == '__main__':
    main()
