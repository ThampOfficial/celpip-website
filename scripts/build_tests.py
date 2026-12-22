#!/usr/bin/env python3
"""Build tests/tNN.json from content/tNN.txt.

Content format (one file per test):
  @title, @speakers Name:F|M|N ...
  == L1..L6 / R1..R4 / W1 W2 / S1..S8 blocks.
  Multiple-choice lines are written with the CORRECT option first; the build shuffles
  options deterministically. '#q!' keeps the written order (correct still first in source,
  so it is moved to a seeded position only when not '!').
"""
import json, re, sys, hashlib, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
LCOUNTS = {1: 8, 2: 5, 3: 6, 4: 5, 5: 8, 6: 6}


def seeded_shuffle(opts, key, keep=False):
    """Return (opts, answer_index). Source has the correct option first."""
    if keep:  # keep written order but still hide the answer position: rotate by seed
        h = int(hashlib.md5(key.encode()).hexdigest(), 16)
        return list(opts), 0 if len(opts) == 0 else 0
    h = int(hashlib.md5(key.encode()).hexdigest(), 16)
    idx = list(range(len(opts)))
    for i in range(len(idx) - 1, 0, -1):
        h, r = divmod(h, i + 1)
        idx[i], idx[r] = idx[r], idx[i]
    out = [opts[i] for i in idx]
    return out, idx.index(0)


def mc(line, key):
    keep = line.startswith('#q!') or line.startswith('#b!')
    body = re.sub(r'^#[qb]!?\s*', '', line)
    parts = [p.strip() for p in body.split('|')]
    if keep:
        # '#q!' lines list options in natural order and mark the answer with '*'
        q, opts = parts[0], parts[1:]
        star = [i for i, o in enumerate(opts) if o.startswith('*')]
        if star:
            opts = [o.lstrip('*').strip() for o in opts]
            return q, opts, star[0]
        out, a = seeded_shuffle(opts, key)
        return q, out, a
    q, opts = parts[0], parts[1:]
    out, a = seeded_shuffle(opts, key)
    return q, out, a


def blocks(text):
    cur = None; out = {}; meta = {}
    for raw in text.split('\n'):
        line = raw.rstrip()
        if line.startswith('@'):
            k, _, v = line[1:].partition(' '); meta[k] = v.strip(); continue
        m = re.match(r'^==\s*(\w+)', line)
        if m:
            cur = m.group(1); out[cur] = []; continue
        if cur: out[cur].append(line)
    return meta, out


def sections(lines):
    """Split lines into {tag: [text...]} keeping order of '#tag' markers. Text after a tag
    line on the same line counts as its first line."""
    res = []
    for l in lines:
        m = re.match(r'^#(\w+!?)\s?(.*)$', l)
        if m: res.append([m.group(1), [m.group(2)] if m.group(2) else [], l])
        elif l.strip():
            if not res: res.append(['text', [], ''])
            res[-1][1].append(l)
    return res


def build(tid, path):
    meta, B = blocks(path.read_text())
    errs = []
    spk = {}
    for tok in meta.get('speakers', '').split():
        n, _, g = tok.partition(':'); spk[n] = g or 'N'
    T = {'id': tid, 'title': meta.get('title', tid), 'speakers': spk}

    # ---------- Listening ----------
    parts = []
    for n in range(1, 7):
        L = B.get(f'L{n}')
        if L is None: errs.append(f'missing L{n}'); continue
        P = {'n': n, 'ctx': '', 'sections': []}
        sec = None; qn = 0
        for l in L:
            if not l.strip(): continue
            if l.startswith('#ctx'): P['ctx'] = l[4:].strip(); continue
            if l.startswith('#audio'): (sec or P).setdefault('audio', l[6:].strip()); continue
            if l.startswith('#sec') or sec is None and not l.startswith('#'):
                sec = {'lines': [], 'qs': []}; P['sections'].append(sec)
                if l.startswith('#sec'): continue
            if l.startswith('#q'):
                if sec is None: sec = {'lines': [], 'qs': []}; P['sections'].append(sec)
                qn += 1
                q, o, a = mc(l, f'{tid}-L{n}-{qn}')
                if len(o) != 4: errs.append(f'L{n} q{qn}: {len(o)} options')
                sec['qs'].append({'q': q, 'opts': o, 'ans': a}); continue
            m = re.match(r'^(\w+):\s*(.+)$', l)
            if not m: errs.append(f'L{n}: bad line {l[:50]}'); continue
            if m.group(1) not in spk: errs.append(f'L{n}: unknown speaker {m.group(1)}')
            sec['lines'].append([m.group(1), m.group(2)])
        if qn != LCOUNTS[n]: errs.append(f'L{n}: {qn} questions, expected {LCOUNTS[n]}')
        if n == 1 and len(P['sections']) != 3: errs.append('L1 needs 3 sections')
        parts.append(P)
    T['listening'] = {'parts': parts}

    # ---------- Reading ----------
    R = {}
    def paras(lines): return [x for x in lines if x.strip()]
    for n in range(1, 5):
        S = sections(B.get(f'R{n}', []))
        P = {}; qs = []; blanks = {}; stmts = []
        for tag, lines, raw in S:
            if tag in ('passage', 'resp', 'email', 'comment'): P[tag] = paras(lines)
            elif tag == 'diagram': P['diagram'] = '\n'.join(lines)
            elif tag in ('q', 'q!'):
                q, o, a = mc(raw, f'{tid}-R{n}-q{len(qs)}'); qs.append({'q': q, 'opts': o, 'ans': a})
                if len(o) != 4: errs.append(f'R{n} q: {len(o)} options')
            elif tag in ('b', 'b!'):
                body = re.sub(r'^#b!?\s*', '', raw); num, _, rest = body.partition('|')
                q, o, a = mc('#b ' + '_|' + rest, f'{tid}-R{n}-b{num.strip()}')
                blanks[num.strip()] = {'opts': o, 'ans': a}
                if len(o) != 4: errs.append(f'R{n} b{num}: {len(o)} options')
            elif tag == 's':
                st, _, letter = raw[2:].rpartition('|'); stmts.append({'s': st.strip(), 'ans': letter.strip()})
        P['qs'] = qs; P['blanks'] = blanks
        if stmts: P['stmts'] = stmts
        exp = {1: (6, 5, 0), 2: (3, 5, 0), 3: (0, 0, 9), 4: (5, 5, 0)}[n]
        got = (len(qs), len(blanks), len(stmts))
        if got != exp: errs.append(f'R{n}: q/blank/stmt counts {got}, expected {exp}')
        # blank numbers referenced in text must exist
        txt = ' '.join(P.get('resp', []) + P.get('email', []) + P.get('comment', []))
        refs = re.findall(r'\[(\d+)\]', txt)
        if sorted(refs) != sorted(blanks.keys()): errs.append(f'R{n}: blanks in text {refs} vs defined {list(blanks)}')
        if n == 3:
            if len(P.get('passage', [])) != 4: errs.append('R3 needs paragraphs A-D')
            for s in stmts:
                if s['ans'] not in 'ABCDE' or len(s['ans']) != 1: errs.append(f'R3 bad letter {s}')
        R[f'P{n}'] = P
    T['reading'] = R

    # ---------- Writing ----------
    W = {}
    for n in (1, 2):
        S = sections(B.get(f'W{n}', [])); d = {'points': []}
        for tag, lines, raw in S:
            v = '\n'.join(lines).strip()
            if tag == 'point': d['points'].append(v)
            elif tag in ('optA', 'optB'): d.setdefault('options', []).append(v)
            else: d[tag] = v
        if n == 1 and len(d['points']) != 3: errs.append('W1 needs 3 points')
        if n == 2 and len(d.get('options', [])) != 2: errs.append('W2 needs 2 options')
        if not d.get('sample'): errs.append(f'W{n} missing sample')
        if n == 2: d.pop('points')
        W[f't{n}'] = d
    T['writing'] = W

    # ---------- Speaking ----------
    SP = {}
    for n in range(1, 9):
        S = sections(B.get(f'S{n}', [])); d = {}
        for tag, lines, raw in S:
            v = '\n'.join(lines).strip()
            if tag == 'scene':
                bg = re.search(r'bg=(\w+)', raw); items = []
                for l in lines:
                    p = l.split()
                    if len(p) < 4: continue
                    items.append({'e': p[0], 'x': float(p[1]), 'y': float(p[2]), 's': float(p[3]), 'label': ' '.join(p[4:])})
                d['scene'] = {'bg': bg.group(1) if bg else 'plain', 'items': items}
            elif tag in ('a', 'b') and n == 5:
                nm, _, desc = v.partition('|'); d[tag] = {'name': nm.strip(), 'desc': desc.strip()}
            else: d[tag] = v
        if not d.get('sample'): errs.append(f'S{n} missing sample')
        if n in (3, 4, 8) and not d.get('scene'): errs.append(f'S{n} missing scene')
        SP[f't{n}'] = d
    T['speaking'] = SP
    return T, errs


def main():
    ids = sys.argv[1:] or sorted(p.stem for p in (ROOT / 'content').glob('t*.txt'))
    index = []; bad = 0
    for tid in ids:
        T, errs = build(tid, ROOT / 'content' / f'{tid}.txt')
        for e in errs: print(f'{tid}: {e}'); bad += 1
        (ROOT / 'tests' / f'{tid}.json').write_text(json.dumps(T, ensure_ascii=False, indent=1))
    allids = sorted(p.stem for p in (ROOT / 'tests').glob('t*.json'))
    for tid in allids:
        T = json.loads((ROOT / 'tests' / f'{tid}.json').read_text())
        index.append({'id': tid, 'title': T['title'], 'position': int(tid[1:])})
    (ROOT / 'tests' / 'index.json').write_text(json.dumps(index, indent=1))
    print('built', len(ids), 'errors', bad)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
