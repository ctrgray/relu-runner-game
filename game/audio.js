'use strict';
// Retro chip music and effects, all synthesised. Nothing plays until the first tap.
const MUSIC_VOL = 0.30, FX_VOL = 0.55;
const AUD = (() => {
  let ac, out, mus, fx, noise, pulse = {}, muted = false, tune = null, energy = 0, step = 0, next = 0, timer = 0, mel = [];
  try { muted = localStorage.getItem('relurunner.muted') === '1'; } catch (e) {}
  const hz = m => 440 * 2 ** ((m - 69) / 12);
  // each bar is 16 steps of [note, steps]; 0 is a rest
  const TUNES = {
    bowl: { bpm: 118, chords: 'Am F C G Am F G Am Dm Am Dm E F G Am Am', lead: [
      [69,2],[72,2],[76,4],[74,2],[72,2],[69,4], [72,2],[69,2],[65,4],[69,2],[72,2],[74,4], [76,3],[74,1],[72,4],[67,4],[72,4], [74,6],[71,2],[74,4],[79,4],
      [76,2],[76,2],[72,4],[76,2],[79,2],[81,4], [81,3],[79,1],[77,4],[72,4],[77,4], [79,4],[77,2],[76,2],[74,4],[71,4], [72,2],[71,2],[69,8],[0,4],
      [74,4],[77,4],[81,6],[79,2], [76,4],[72,4],[69,8], [77,2],[76,2],[74,4],[77,4],[81,4], [80,6],[76,2],[71,4],[0,4],
      [81,4],[77,2],[72,2],[77,4],[81,4], [83,4],[79,2],[74,2],[79,4],[83,4], [84,6],[83,2],[81,4],[76,4], [81,8],[0,8]] },
    valley: { bpm: 126, chords: 'F C Dm Bb F C Bb C Bb F Gm C Dm Bb C F', lead: [
      [77,2],[81,2],[84,4],[81,2],[77,2],[72,4], [79,3],[76,1],[72,4],[76,4],[79,4], [81,2],[77,2],[74,4],[77,2],[81,2],[86,4], [82,6],[81,2],[77,4],[74,4],
      [84,2],[84,2],[81,4],[77,2],[81,2],[84,4], [88,4],[84,4],[79,4],[76,4], [77,2],[79,2],[82,4],[86,4],[82,4], [84,8],[79,4],[0,4],
      [86,3],[84,1],[82,4],[77,4],[74,4], [84,3],[82,1],[81,4],[77,8], [79,2],[82,2],[86,4],[84,2],[82,2],[79,4], [76,4],[79,4],[84,8],
      [86,4],[81,4],[77,4],[81,4], [82,4],[86,2],[84,2],[82,4],[77,4], [79,2],[81,2],[82,2],[79,2],[76,4],[84,4], [81,4],[77,8],[0,4]] },
    wave: { bpm: 112, chords: 'Dm Bb F C Dm Bb Gm A Gm Dm Bb F Gm Bb A Dm', lead: [
      [74,3],[77,3],[81,4],[79,2],[77,4], [82,4],[81,2],[77,2],[74,8], [81,3],[79,3],[77,4],[72,2],[77,4], [79,6],[76,2],[72,8],
      [74,3],[77,3],[81,4],[86,2],[84,4], [82,4],[86,4],[82,2],[81,2],[77,4], [79,3],[82,3],[86,4],[82,2],[79,4], [81,8],[76,4],[73,4],
      [86,4],[82,2],[79,2],[82,4],[79,4], [81,4],[77,2],[74,2],[77,8], [82,2],[81,2],[77,4],[74,4],[77,4], [84,6],[81,2],[77,8],
      [79,2],[81,2],[82,4],[86,4],[82,4], [86,3],[84,3],[82,4],[81,2],[77,4], [76,4],[79,4],[81,4],[85,4], [86,8],[74,4],[0,4]] },
  };
  const ROOT = { A: 45, C: 48, Dm: 50, E: 52, F: 53, G: 55, Gm: 55, Am: 57, Bb: 58 };
  const chord = n => [ROOT[n], ROOT[n] + (n.endsWith('m') ? 3 : 4), ROOT[n] + 7];
  function voice(dst, t, dur, f, type, vol, f2) {
    const o = ac.createOscillator(), g = ac.createGain(); if (pulse[type]) o.setPeriodicWave(pulse[type]); else o.type = type;
    o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.setValueAtTime(vol, t + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g).connect(dst); o.start(t); o.stop(t + dur + 0.02);
  }
  function hiss(dst, t, dur, vol, type, f, f2) {
    const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; b.type = type; b.frequency.setValueAtTime(f, t); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(b).connect(g).connect(dst); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  function unlock() {
    if (!ac) {
      try {
        ac = new (window.AudioContext || window.webkitAudioContext)(); out = ac.createGain(); out.gain.value = muted ? 0 : 1; const lim = ac.createDynamicsCompressor(); lim.threshold.value = -12; out.connect(lim).connect(ac.destination);
        mus = ac.createGain(); mus.gain.value = MUSIC_VOL; mus.connect(out); fx = ac.createGain(); fx.gain.value = FX_VOL; fx.connect(out);
        const echo = ac.createDelay(1), fb = ac.createGain(), wet = ac.createGain(); echo.delayTime.value = 0.28; fb.gain.value = 0.3; wet.gain.value = 0.22; fx.connect(echo); echo.connect(fb).connect(echo); echo.connect(wet).connect(out);
        noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        for (const [k, w] of [['p25', 0.25], ['p12', 0.125]]) { const n = 24, a = new Float32Array(n), b = new Float32Array(n); for (let i = 1; i < n; i++) { a[i] = 2 * Math.sin(2 * Math.PI * i * w) / (i * Math.PI); b[i] = 2 * (1 - Math.cos(2 * Math.PI * i * w)) / (i * Math.PI); } pulse[k] = ac.createPeriodicWave(a, b); }
      } catch (e) { console.error('sound', e); ac = null; return; }
      timer = setInterval(tick, 60);
    }
    if (ac.state !== 'running') ac.resume().catch(() => {});
  }
  function tick() {   // schedule the next fraction of a second of music
    if (!ac || ac.state !== 'running' || !tune) return;
    const q = TUNES[tune], len = 15 / q.bpm; if (next < ac.currentTime - 0.3) next = ac.currentTime + 0.06;
    while (next < ac.currentTime + 0.22) {
      const n = step % 256, bar = n >> 4, b = n & 15, ch = chord(q.chords.split(' ')[bar]), t = next;
      if (b % 4 === 0 || (energy > 0 && b % 4 === 2)) voice(mus, t, len * 1.7, hz(ch[0] - 12 + (b % 8 === 6 ? 12 : b === 12 ? 7 : 0)), 'triangle', 0.5);
      if (energy > 0 && mel[n]) voice(mus, t, len * mel[n][1] * 0.95, hz(mel[n][0]), 'p25', 0.2);
      if (energy !== 1 || b % 2 === 0) voice(mus, t, len * 0.9, hz(ch[b % 3] + 12 + (b % 6 > 2 ? 12 : 0)), 'p12', energy === 1 ? 0.055 : 0.075);
      if (energy > 0) { if (b === 0 || b === 8 || (energy > 1 && b === 10)) voice(mus, t, 0.13, 150, 'sine', 0.7, 42); if (b === 4 || b === 12) hiss(mus, t, 0.12, 0.28, 'bandpass', 1900); if (b % (energy > 1 ? 2 : 4) === 2 % (energy > 1 ? 2 : 4)) hiss(mus, t, 0.035, 0.13, 'highpass', 7500); }
      next += len; step++;
    }
  }
  const play = f => (...a) => { if (ac && ac.state === 'running') f(ac.currentTime + 0.005, ...a); };
  const NOTES = [69, 72, 76, 81, 84, 88];
  return {
    unlock, get muted() { return muted; }, get ctx() { return ac; }, get out() { return out; },
    mute(v) { muted = v; try { localStorage.setItem('relurunner.muted', v ? '1' : '0'); } catch (e) {} if (ac) out.gain.setTargetAtTime(v ? 0 : 1, ac.currentTime, 0.02); },
    music(name, e) { energy = e; if (name !== tune) { tune = name; step = 0; mel = []; let i = 0; for (const [m, n] of TUNES[name].lead) { if (m) mel[i] = [m, n]; i += n; } } },
    sleep(v) { if (ac) (v ? ac.suspend() : ac.resume()).catch(() => {}); },
    drop: play((t, i) => { const m = NOTES[i]; [0, 4, 7, 12].forEach((d, k) => voice(fx, t + k * 0.055, k === 3 ? 0.35 : 0.08, hz(m + d), 'p25', 0.26)); hiss(fx, t, 0.16, 0.3, 'lowpass', 900, 120); voice(fx, t, 0.18, 190, 'triangle', 0.5, 60); }),
    undo: play(t => [76, 71, 64].forEach((m, k) => voice(fx, t + k * 0.06, 0.09, hz(m), 'p12', 0.25))),
    fold: play((t, back) => { hiss(fx, t, 2.1, 0.4, 'bandpass', back ? 2600 : 240, back ? 240 : 2600); voice(fx, t, 2, back ? 520 : 90, 'triangle', 0.3, back ? 90 : 520); for (let i = 0; i < 14; i++) voice(fx, t + i * 0.14, 0.08, hz(57 + [0, 3, 7, 12][i % 4] + (back ? 13 - i : i)), 'p12', 0.12); voice(fx, t + 2.15, 0.3, 120, 'triangle', 0.6, 45); }),
    tap: play(t => voice(fx, t, 0.06, 880, 'p25', 0.18, 1320)), count: play((t, k) => voice(fx, t, 0.04, 500 + 700 * k, 'p12', 0.12)), step: play(t => hiss(fx, t, 0.03, 0.05, 'highpass', 3000)), star: play((t, i) => voice(fx, t, 0.35, hz(76 + [0, 4, 7][i]), 'p25', 0.28)),
    finish: play((t, tier) => (tier > 1 ? [72, 72, 72, 77, 79, 84] : tier ? [72, 76, 79, 84] : [72, 71, 67]).forEach((m, k, a) => { const l = k === a.length - 1 ? 0.7 : 0.12; voice(fx, t + k * 0.13, l, hz(m), 'p25', 0.26); voice(fx, t + k * 0.13, l, hz(m - 12), 'triangle', 0.35); })),
  };
})();
