// Searches for the best net a function allows, which is what the score is measured against, and measures how hard it is.
// Run: node tools/find_best.js <function id> [seconds] [seed]   then paste `best` into game/net.js.
// Prints: r2 (how good the best net is), less (the same with one layer fewer) and easy (the typical score, out of 100,
// around the most forgiving net when every line is a little off: about 8 degrees and 5% of the floor).
const { LEVELS, SIG, gridDots, solve } = require('../game/net.js');
const N = 81;
function searcher(f, depth, rnd) {
  const dots = gridDots(f), y = Float64Array.from(dots, d => d.y), n = depth * 4, my = y.reduce((a, b) => a + b) / N, vy = y.reduce((a, v) => a + (v - my) ** 2, 0) / N;
  const X = Float64Array.from(dots, d => d.x), Z = Float64Array.from(dots, d => d.z), P = new Float64Array(N), Q = new Float64Array(N), K = Array(depth).fill(1); let mix = 0;
  function cost(q) {   // q holds an angle and an offset for each line. The offset is in floor units, so every layer looks alike to the search
    P.set(X); Q.set(Z); let k = 1;
    for (let l = 0; l < depth; l++) {
      const o = l * 4, a = Math.cos(q[o]), b = Math.sin(q[o]), c = q[o + 1] / k, d = Math.cos(q[o + 2]), e = Math.sin(q[o + 2]), g = q[o + 3] / k, s = mix >> (l * 2) & 1, t = mix >> (l * 2 + 1) & 1; K[l] = k;
      // the player can only drop a line where there is floor, so the best net has to follow the same rule
      if (l === 0) { if (Math.abs(c) > 0.98 * (Math.abs(a) + Math.abs(b)) || Math.abs(g) > 0.98 * (Math.abs(d) + Math.abs(e))) return 9; }
      else { const w = 1.9; if (q[o + 1] > w * (Math.max(a, 0) + Math.max(b, 0)) || q[o + 1] < w * (Math.min(a, 0) + Math.min(b, 0)) || q[o + 3] > w * (Math.max(d, 0) + Math.max(e, 0)) || q[o + 3] < w * (Math.min(d, 0) + Math.min(e, 0))) return 9; }
      const sg = SIG * k; let m = 0;
      for (let i = 0; i < N; i++) { const u = a * P[i] + b * Q[i] - c, v = d * P[i] + e * Q[i] - g, h = s ? 1 / (1 + Math.exp(-sg * u)) : u > 0 ? u : 0, j = t ? 1 / (1 + Math.exp(-sg * v)) : v > 0 ? v : 0; P[i] = h; Q[i] = j; if (h > m) m = h; if (j > m) m = j; }
      if (m < 0.2) return 9; k = 1.92 / m;
    }
    let p = 0, r = 0; for (let i = 0; i < N; i++) { p += P[i]; r += Q[i]; } p /= N; r /= N; let aa = 1e-9, ab = 0, bb = 1e-9, ay = 0, by = 0;
    for (let i = 0; i < N; i++) { const u = P[i] - p, v = Q[i] - r, w = y[i] - my; aa += u * u / N; ab += u * v / N; bb += v * v / N; ay += u * w / N; by += v * w / N; }
    const D = aa * bb - ab * ab; if (D < 1e-14) return 9; const w1 = (ay * bb - by * ab) / D, w2 = (by * aa - ay * ab) / D; if (Math.abs(w1) > 60 || Math.abs(w2) > 60) return 9;
    return 1 - (w1 * ay + w2 * by) / vy;
  }
  function descend(x0, iters) {   // Nelder-Mead
    let S = [x0, ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? 0.15 : 0)))].map(x => ({ x, f: cost(x) }));
    for (let it = 0; it < iters; it++) {
      S.sort((a, b) => a.f - b.f); if (S[n].f - S[0].f < 1e-9) break;
      const w = S[n], m = x0.map((_, j) => { let t = 0; for (let i = 0; i < n; i++) t += S[i].x[j]; return t / n; }), at = t => { const x = m.map((v, j) => v + t * (w.x[j] - v)); return { x, f: cost(x) }; };
      const r = at(-1); if (r.f < S[0].f) { const e = at(-2); S[n] = e.f < r.f ? e : r; } else if (r.f < S[n - 1].f) S[n] = r;
      else { const c = at(r.f < w.f ? -0.5 : 0.5); if (c.f < Math.min(r.f, w.f)) S[n] = c; else S = S.map((s, i) => { if (!i) return s; const x = s.x.map((v, j) => (v + S[0].x[j]) / 2); return { x, f: cost(x) }; }); }
    }
    return S.sort((a, b) => a.f - b.f)[0];
  }
  const draw = () => Array.from({ length: n }, (_, i) => i % 2 ? (i < 4 ? rnd() * 2 - 1 : rnd() * 3.4 - 1.2) : rnd() * 6.283);
  function search(secs) {
    let best = { f: 9 }, runs = 0; const all = [], end = Date.now() + secs * 1000;
    while (Date.now() < end) {
      mix = runs % 2 ? Math.floor(rnd() * 4 ** depth) : 0;   // every other try is all ReLU, the rest mix in sigmoids
      let s = null; for (let i = 0; i < 80; i++) { const x = draw(), f = cost(x); if (!s || f < s.f) s = { x, f }; }
      let r = descend(s.x, 700); if (r.f < best.f + 0.04) for (let i = 0; i < 3; i++) r = descend(r.x, 2500); const c = { ...r, mix }; if (r.f < best.f) best = c; all.push(c); runs++;
    }
    // of the nets within 1% of the best, take the one that forgives small slips the most: it's the one a person could build
    let top = all.filter(c => c.f < best.f + 0.01).sort((a, b) => a.f - b.f).slice(0, 60); for (const c of top) c.near = near(c, 300) - (c.mix ? 2 : 0); top.sort((a, b) => b.near - a.near);
    // how well a slightly careless player can do: the typical score around the most forgiving net of all, even if it isn't the best one
    const easy = Math.max(...all.filter(c => c.f < best.f + 0.2).sort((a, b) => a.f - b.f).filter((_, i, a) => i % Math.ceil(a.length / 400) === 0).map(c => near(c, 200) * (1 - c.f) / (1 - best.f)));
    return { ...top[0], runs, easy: Math.round(easy) };
  }
  const lines = b => { mix = b.mix; cost(b.x); return Array.from({ length: depth }, (_, l) => [0, 1].map(i => { const a = b.x[l * 4 + i * 2], v = [Math.cos(a), Math.sin(a), b.x[l * 4 + i * 2 + 1] / K[l]].map(t => +t.toFixed(4)); return mix >> (l * 2 + i) & 1 ? [...v, 1] : v; })); };
  const near = (b, n = 1500) => { mix = b.mix; const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.283 * rnd()), s = Array.from({ length: n }, () => Math.max(0, 1 - cost(b.x.map((v, i) => v + g() * (i % 2 ? 0.1 : 0.14)))) / (1 - b.f)).sort((a, c) => a - c); return Math.round(100 * s[n >> 1]); };
  return { search, lines, near };
}
function report(l, depth, secs, seed) {
  let q = seed * 7919 % 2147483647; const rnd = () => (q = q * 48271 % 2147483647) / 2147483647, A = searcher(l.f, depth, rnd), b = A.search(depth > 1 ? secs * 0.75 : secs), best = A.lines(b), r4 = v => +v.toFixed(4);
  let less = 0; if (depth > 1) less = 1 - searcher(l.f, depth - 1, rnd).search(secs * 0.25).f;
  return { id: l.id, depth, r2: r4(solve(gridDots(l.f), best).r2), less: r4(less), easy: b.easy, runs: b.runs, best };
}
if (require.main === module) { const l = LEVELS.find(l => l.id === process.argv[2]); console.log(JSON.stringify(report(l, l.stage + 1, +(process.argv[3] || 40), +(process.argv[4] || 1)))); }
module.exports = { report };
