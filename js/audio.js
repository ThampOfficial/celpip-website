// Recorded Listening audio made by scripts/gen_audio.py. Each clip is audio/<hash>.mp3,
// where <hash> comes from the exact lines, so an edited script falls back to the device voice.
(function () {
  function hash(lines) {
    const s = JSON.stringify(lines);
    let a = 0x811c9dc5, b = 5381;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = (Math.imul(b, 33) ^ c) >>> 0;
    }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
  }
  let have = null, loading = null;
  function load() {
    if (have) return Promise.resolve(have);
    if (!loading) loading = fetch('audio/manifest.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
      .then((list) => (have = new Set(list)));
    return loading;
  }
  // URL of the recorded clip for these lines, or null if there is none.
  function url(lines) { if (!have || !lines) return null; const h = hash(lines); return have.has(h) ? `audio/${h}.mp3` : null; }
  window.Recorded = { load, url, hash, count: () => (have ? have.size : 0) };
  load();
})();
