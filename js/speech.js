// Browser speech: text-to-speech for Listening, speech-to-text for Speaking.
(function () {
  const synth = window.speechSynthesis;
  const FEMALE = /female|woman|samantha|karen|moira|tessa|victoria|zira|susan|fiona|serena|allison|ava|kate|catherine|aria|jenny|libby|sonia|natasha|clara|emma|olivia|nicky|joanna|salli|kimberly|ivy|amy|hazel|heera|veena|linda|heather/i;
  const MALE = /\bmale\b|\bman\b|daniel|alex|fred|tom|oliver|arthur|aaron|gordon|rishi|guy|ryan|thomas|liam|george|david|mark|james|matthew|joey|justin|brian|russell|lee|evan|nathan|reed|eddy|rocko/i;
  let voices = [];
  function load() {
    if (!synth) return [];
    voices = synth.getVoices().filter((v) => /^en[-_]/i.test(v.lang) || v.lang === 'en');
    const rank = (v) => (/en[-_]CA/i.test(v.lang) ? 0 : /en[-_]US/i.test(v.lang) ? 1 : /en[-_]GB/i.test(v.lang) ? 2 : 3) + (v.localService ? 0 : 0.5) - (/natural|enhanced|premium|neural/i.test(v.name) ? 0.7 : 0);
    voices.sort((a, b) => rank(a) - rank(b));
    return voices;
  }
  if (synth) { load(); synth.onvoiceschanged = load; }
  const ready = () => new Promise((res) => {
    if (!synth) return res([]);
    if (load().length) return res(voices);
    let n = 0; const t = setInterval(() => { if (load().length || ++n > 20) { clearInterval(t); res(voices); } }, 100);
  });

  // Give each speaker a distinct voice (by gender when the device has named voices), else vary pitch.
  function cast(speakers) {
    const fem = voices.filter((v) => FEMALE.test(v.name)), mal = voices.filter((v) => MALE.test(v.name) && !FEMALE.test(v.name));
    const any = voices.length ? voices : [null];
    const used = { F: 0, M: 0, N: 0 }; const out = {};
    const names = Object.keys(speakers || {});
    names.forEach((name) => {
      const g = speakers[name] || 'N';
      const pool = g === 'F' ? (fem.length ? fem : any) : g === 'M' ? (mal.length ? mal : any) : any;
      const i = used[g]++;
      const voice = pool[(g === 'N' ? 0 : i) % pool.length];
      const shared = (g === 'F' && !fem.length) || (g === 'M' && !mal.length);
      out[name] = { voice, pitch: shared ? (g === 'F' ? 1.25 : g === 'M' ? 0.8 : 1) + (i % 3) * 0.05 : 1, rate: g === 'N' ? 0.95 : 1 - (i % 2) * 0.05 };
    });
    return out;
  }

  // Speak [[speaker, text], ...] in order. Returns a controller {cancel()}; calls onProgress(i, n) and onEnd().
  function speakLines(lines, castMap, { onProgress, onEnd } = {}) {
    if (!synth) { onEnd && setTimeout(onEnd, 0); return { cancel() {}, supported: false }; }
    synth.cancel();
    let cancelled = false, done = 0, idle = 0;
    const n = lines.length;
    function advanceTo(k) {
      if (cancelled || k <= done) return;
      done = k; onProgress && onProgress(done, n);
      if (done >= n) { cancelled = true; clearInterval(watch); onEnd && onEnd(); }
    }
    lines.forEach(([who, text], i) => {
      const u = new SpeechSynthesisUtterance(text);
      const c = castMap[who] || castMap.Narrator || {};
      if (c.voice) { u.voice = c.voice; u.lang = c.voice.lang; } else u.lang = 'en-CA';
      u.pitch = c.pitch || 1; u.rate = c.rate || 1;
      u.onend = () => advanceTo(i + 1);
      u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') advanceTo(i + 1); };
      synth.speak(u);
    });
    // Some browsers drop 'end' events; if speech has gone quiet for 3 s, move on.
    const watch = setInterval(() => {
      if (synth.speaking || synth.pending) idle = 0;
      else if (++idle >= 3) advanceTo(n);
    }, 1000);
    onProgress && onProgress(0, n);
    return { supported: true, skip() { advanceTo(n); }, cancel() { cancelled = true; clearInterval(watch); synth.cancel(); } };
  }

  // ---------- speech-to-text ----------
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  function transcriber(onText) {
    if (!Rec) return null;
    let r = null, finalText = '', interim = '', active = false;
    function startOne() {
      r = new Rec(); r.lang = 'en-CA'; r.continuous = true; r.interimResults = true;
      r.onresult = (e) => {
        interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) finalText += e.results[i][0].transcript.trim() + ' ';
          else interim += e.results[i][0].transcript;
        }
        onText && onText((finalText + interim).trim());
      };
      r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') active = false; };
      r.onend = () => { if (active) { try { startOne(); } catch (e) {} } };
      try { r.start(); } catch (e) {}
    }
    return {
      start() { finalText = ''; interim = ''; active = true; startOne(); },
      stop() { active = false; try { r && r.stop(); } catch (e) {} return (finalText + interim).trim(); },
      get text() { return (finalText + interim).trim(); },
    };
  }

  window.Speech = { tts: !!synth, stt: !!Rec, ready, cast, speakLines, transcriber, cancel: () => synth && synth.cancel() };
})();
