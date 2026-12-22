#!/usr/bin/env python3
"""Write supabase/seed.sql: inserts/updates the practice tests from tests/tNN.json."""
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
out = ["-- Practice tests. Run in Supabase SQL Editor after the migration.",
       "-- Re-running updates existing tests (admin edits made in the website will be overwritten).", ""]
for p in sorted((ROOT / 'tests').glob('t*.json')):
    T = json.loads(p.read_text()); tag = '$celpipjson$'
    data = json.dumps(T, ensure_ascii=False)
    assert tag not in data
    out.append(f"insert into public.tests(id, title, position, published, data) values ('{T['id']}', "
               f"{tag}{T['title']}{tag}, {int(T['id'][1:])}, true, {tag}{data}{tag}::jsonb)\n"
               f"  on conflict (id) do update set title = excluded.title, position = excluded.position, data = excluded.data, updated_at = now();")
(ROOT / 'supabase' / 'seed.sql').write_text('\n'.join(out) + '\n')
print('seed tests:', len(out) - 3)
