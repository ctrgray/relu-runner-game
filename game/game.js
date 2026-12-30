'use strict';
// Tuning (the floor's size is S in gfx.js)
const SPEED = 7, RUN_CURVE = 1.5;     // running speed in world units a second; higher curve = gentler small pushes
const TURN = 2.4;                     // turning speed with the keyboard (radians a second)
const EASE = 14;                       // how quickly the fox swings round to where the thumb points
const DEAD = 0.14;                    // how far a stick must be pushed before it counts
const CAM = { back: 8.6, up: 8, ahead: 4.6, at: 0.9 };   // the running camera: how far behind and above the fox, and the point ahead of it that it looks at
const SIMPLE = 0.5;                   // how often a level uses one of the simple functions
const FOLD_TIME = 2.3;                // seconds for the floor to fold
const DOT_LOW = 1.6, DOT_SPAN = 5;     // height of the lowest dot, and from there to the highest
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;   // slower folds, and no spinning or confetti, if the device asks for less motion
const COLORS = [[1, .72, .2], [.15, .95, .8], [.72, .5, 1], [.75, 1, .3], [1, .42, .76], [.5, .85, 1]], OFFSET = [-0.95, -0.95], TUNE = ['valley', 'bowl', 'wave'];

const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t), css = (c, a = 1) => `rgba(${c.map(v => Math.round(v * 255))},${a})`;
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const hud = $('hud'), ctx = hud.getContext('2d');
let W = 0, H = 0, pad = { t: 0, r: 0, b: 0, l: 0 }, tall = true;
let phase = 'menu', level = LEVELS[0], dots = [], best = null, mine = null, lines = [[]], layer = 0, fold = null, T = 0, now = 0, tween = null, overview = false;
let fox = { x: 0, z: -4, a: Math.PI / 2, run: 0, gait: 0 }, yaw = Math.PI / 2, sticks = { run: { id: null, cx: 0, cy: 0, x: 0, y: 0 }, turn: { id: null, cx: 0, cy: 0, x: 0, y: 0, from: 0 } }, aim = null, sigmoid = 0, nodes = [], auto = 0, keys = {}, HY = [0, 1];
let camEye = [0, 9, -16], camLook = [0, 1, 0], camK = 9, lens = [0, 0], cam = null, orbit = { yaw: 2, e: null, base: 0.6, drag: null, idle: 0, touched: false }, keyTurn = 0;
let view = { net: 'mine', tab: 2 }, shown = null, surf = 0, grow = 0, shownScore = 0, confetti = [], saved = {}, stepT = 0;
let runs = null;   // this playthrough: one function picked for each stage, and the best score so far on each one finished
const byId = id => LEVELS.find(l => l.id === id), setRun = r => { runs = r; try { localStorage.setItem('relurunner.run2', JSON.stringify(r)); } catch (e) {} };
try { saved = JSON.parse(localStorage.getItem('relurunner.best3')) || {}; } catch (e) {}
// a simple function or a curvier one, about half the time each. Never one marked hard. Ones you haven't finished yet come first; after that, anything but the last run's
function newRun() { const last = runs ? runs.pick : []; setRun({ score: [], pick: STAGES.map((_, i) => { const simple = Math.random() < SIMPLE, all = LEVELS.filter(l => l.stage === i && !l.hard && !!l.simple === simple), fresh = all.filter(l => saved[l.id] === undefined), a = (fresh.length ? fresh : all).filter(l => !last.includes(l.id)), b = a.length ? a : all; return b[Math.floor(Math.random() * b.length)].id; }) }); }
try { const r = JSON.parse(localStorage.getItem('relurunner.run2')); if (r && Array.isArray(r.score) && r.pick.length === STAGES.length && r.pick.every((id, i) => byId(id).stage === i)) runs = r; } catch (e) {}
if (!runs) newRun();

// ---- the net being built ----
const depth = () => level.layers.length, easeT = t => Math.floor(t) + ease(t - Math.floor(t));
function posAt(p, n, net) { if (!n) return p; const h = through(net, p, n); return [net.Ks[n] * h[0] + OFFSET[0], net.Ks[n] * h[1] + OFFSET[1]]; }   // where a dot lies on the floor after n folds
function folded(p, t) { if (!fold || t <= 0) return p; const n = Math.floor(t), a = posAt(p, n, fold); if (t === n) return a; const b = posAt(p, n + 1, fold); return a.map((v, i) => mix(v, b[i], t - n)); }
const spot = () => layer ? [(fox.x / S - OFFSET[0]) / fold.Ks[layer], (fox.z / S - OFFSET[1]) / fold.Ks[layer]] : [fox.x / S, fox.z / S];   // the fox in this layer's own coordinates
const ghostLine = () => { const p = spot(), n = [Math.cos(fox.a), Math.sin(fox.a)]; return [n[0], n[1], n[0] * p[0] + n[1] * p[1], sigmoid]; };
const tierOf = s => PASS.filter(v => s >= v).length, TIER = ['red', 'yellow', 'green'], nextLevel = () => byId(runs.pick[level.stage + 1]);
const lineNo = () => lines.reduce((a, l) => a + l.length, 0), full = () => lines[layer].length >= level.layers[layer];
function wallOf(l, lay) {   // where a line crosses the floor, in world units
  const lo = lay ? OFFSET[0] * S : -S, k = lay ? fold.Ks[lay] * S : S, o = lay ? OFFSET[0] * S : 0, p = [o + l[0] * l[2] * k, o + l[1] * l[2] * k], d = [-l[1], l[0]]; let a = -99, b = 99;
  for (const i of [0, 1]) { if (Math.abs(d[i]) < 1e-6) { if (p[i] < lo || p[i] > S) return null; continue; } const u = (lo - p[i]) / d[i], v = (S - p[i]) / d[i]; a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v)); }
  return a < b ? [p[0] + d[0] * a, p[1] + d[1] * a, p[0] + d[0] * b, p[1] + d[1] * b] : null;
}
const stacked = (net, n) => dots.filter(d => through(net, [d.x, d.z], n).every(v => v === 0)).length;

// ---- flow ----
function load(l) {
  level = l; sigmoid = 0; const f = gridDots(l.f), lo = Math.min(...f.map(d => d.y)), hi = Math.max(...f.map(d => d.y)), k = DOT_SPAN / (hi - lo);
  HY = [DOT_LOW - lo * k, k]; dots = f.map(d => ({ ...d, on: 1, py: HY[0] + HY[1] * d.y })); best = solve(f, l.best);
}
function start(l) {
  load(l); lines = l.layers.map(() => []); layer = 0; fold = null; T = 0; mine = shown = null; surf = grow = 0; confetti = []; tween = null; aim = null; view = { net: 'mine', tab: depth() };
  fox = { x: 0, z: -0.7 * S, a: Math.PI / 2, run: 0, gait: 0 }; yaw = Math.PI / 2; camK = 2; phase = 'look'; overview = false; openOrbit(yaw); AUD.music(TUNE[l.stage], 1); ui();
}
const mapView = () => overview || phase === 'look' || phase === 'folding';   // the views you spin rather than play in
const openOrbit = y => { orbit.yaw = y; orbit.e = null; orbit.touched = false; orbit.drag = null; };
function press() {
  if (phase === 'look') { phase = 'run'; camK = 1.6; yaw = fox.a; overview = false; AUD.tap(); AUD.music(TUNE[level.stage], 2); return ui(); }
  if (phase !== 'run') return; if (overview && !full()) return toggleMap();
  if (!full()) { AUD.drop(lineNo()); lines[layer].push({ l: ghostLine(), t: now }); buzz(); return ui(); }
  if (!overview) openOrbit(yaw); overview = false; letGo(); if (layer < depth() - 1) startFold(); else finish();
}
function startFold() {
  aim = null; const from = [fox.x, fox.z], n = layer; fold = stack(dots, lines.slice(0, n + 1).map(L => L.map(q => q.l)));
  const h = fire(fold.Ls[n], spot(), fold.ks[n]), to = h.map((v, i) => (fold.Ks[n + 1] * v + OFFSET[i]) * S); phase = 'folding'; camK = 1.6; AUD.fold(); ui();
  tween = { t: 0, len: CALM ? FOLD_TIME * 1.6 : FOLD_TIME, f: t => { const k = ease(clamp((t * FOLD_TIME - 0.5) / (FOLD_TIME - 0.5), 0, 1)); T = n + k; fox.x = mix(from[0], to[0], k); fox.z = mix(from[1], to[1], k); }, end: () => { T = layer = n + 1; phase = 'look'; ui(); } };
}
// switch the next neuron between ReLU and sigmoid, or one already dropped in this layer
function flip(k = lineNo()) {
  if (phase !== 'run' || k < layer * 2 || k > lineNo() || (k === lineNo() && full())) return; const q = lines[layer][k - layer * 2];
  if (q) q.l = [...q.l.slice(0, 3), q.l[3] ? 0 : 1]; else sigmoid = sigmoid ? 0 : 1; AUD.tap(); ui();
}
function undo() { if (phase === 'run' && lines[layer].length) { lines[layer].pop(); AUD.undo(); ui(); } }
function finish() {
  mine = solve(dots, lines.map(L => L.map(q => q.l))); mine.score = scoreOf(mine, best); mine.tier = tierOf(mine.score); best.score = 100;
  runs.score[level.stage] = Math.max(mine.score, runs.score[level.stage] ?? 0); setRun(runs); mine.record = mine.score > (saved[level.id] ?? -1); if (mine.record) { saved[level.id] = mine.score; try { localStorage.setItem('relurunner.best3', JSON.stringify(saved)); } catch (e) {} }
  shown = mine; phase = 'score'; view = { net: 'mine', tab: depth() }; camK = 1.3; shownScore = 0; orbit.idle = 9; AUD.fold(true);
  auto = 1.6; tween = { t: 0, len: 4.9 + 1.54 * depth(), f: () => {}, end: () => { AUD.finish(mine.tier); for (let i = 0; i < (CALM ? 0 : 45 * mine.tier); i++) confetti.push({ x: W / 2, y: H * 0.35, vx: (Math.random() - 0.5) * 700, vy: -Math.random() * 520 - 80, s: 5 + Math.random() * 6, c: COLORS[i % 4], t: 0 }); } }; ui();
}
function toMenu() { phase = 'menu'; orbit.e = null; overview = false; aim = null; load({ ...LEVELS[0], f: (x, z) => Math.sin(3 * x) * Math.cos(3 * z) });   // some other dots, so the menu gives nothing away
  fold = null; T = 0; lines = [[]]; layer = 0; shown = null; surf = grow = 0; tween = null; camK = 1.5; AUD.music('bowl', 0); ui(); }
const done = i => typeof runs.score[i] === 'number', allDone = () => STAGES.every((_, i) => done(i)), finalScore = () => Math.round(runs.score.reduce((a, v) => a + v, 0) / STAGES.length);
const upNext = () => STAGES.findIndex((_, i) => !done(i));
const buzz = () => { try { navigator.vibrate && navigator.vibrate(18); } catch (e) {} };

// ---- words ----
function insight() {
  const d = depth(), t = view.tab;
  if (t === d) return 'Fully folded, the whole fit is one flat sheet. Unfolding is what bends it.';
  if (view.net === 'best') return t === 0 ? 'The best net’s first two lines. White dashes are yours.' : t < d ? 'The best net’s floor after ' + (t > 1 ? 'two folds' : 'one fold') + ', and its next two lines.' : best.r2 > 0.985 ? 'The best net I found. It follows these dots almost exactly.' : `The best net I found. It explains ${Math.round(best.r2 * 100)}% of the ups and downs.`;
  if (t < d) return t === 0 ? 'Your first two lines, on the original floor.' : 'Your next two lines. Straight here, but bent on the original floor.';
  if (mine.r2 > best.r2 + 0.002) return 'Your net beats the best one I found! Try “See the best” to compare.';
  if (mine.score >= 95) return 'As good as the best net I found. Try “See the best” to compare.';
  let n = 0;
  for (let i = 0; i < d; i++) for (const l of mine.Ls[i]) {
    n++; if (l[3]) continue; const on = dots.filter(q => fire([l], through(mine, [q.x, q.z], i))[0] > 0).length;
    if (!on) return `Line ${n} had no dots in front of it, so that neuron never switched on.`; if (on === dots.length) return `Line ${n} had every dot in front of it, so that neuron never bent anything.`;
  }
  const k = Math.max(...mine.Ls.map((_, i) => stacked(mine, i + 1))); if (k >= 4) return `${k} dots ended up stacked in a corner, so your net gives them all the same height.`;
  return 'Yellow is the error left at each dot.';
}
// one layer of the net written out, a formula per neuron, or after the last layer the output. A sigmoid's steepness is multiplied into its weights, so these are the numbers the net really uses
function formulas(net, tab) {
  const sum = (ws, names, c) => { const t = [...ws.map((w, i) => [w, names[i]]), [c, '']].filter(([w]) => Math.abs(w) >= 0.005); return t.length ? t.map(([w, n], i) => (w < 0 ? (i ? ' − ' : '−') : i ? ' + ' : '') + Math.abs(w).toFixed(2) + n).join('') : '0'; };
  const name = i => `<b style="color:${css(COLORS[i])}">n${i + 1}</b>`; let from = ['x', 'z'], k = 0;
  const rows = net.Ls.flatMap((L, j) => { const r = L.map((l, i) => { const m = l[3] ? net.ks[j] : 1; return `<p>${name(k + i)} = ${l[3] ? 'sigmoid' : 'ReLU'}(${sum([l[0] * m, l[1] * m], from, -l[2] * m)})</p>`; }); from = L.map((_, i) => name(k + i)); k += L.length; return r; });
  return tab < net.Ls.length ? rows.slice(tab * 2, tab * 2 + 2).join('') : `<p><b>y</b> = ${sum(net.w, from, net.c)}</p>`;
}
const foldHint = () => { const n = fold.Ls[layer].filter(l => l[3]).length; return n === 2 ? 'Far from each line, sigmoid bunches the floor up at 0 or 1.' : n ? 'ReLU flattens what’s behind its line. Sigmoid bunches up both ends.' : 'Behind a line, that neuron is 0. So those dots land on the other neuron’s axis.'; };
function ui() {
  const run = phase === 'run', play = run || phase === 'folding' || phase === 'look', sc = phase === 'score';
  $('menu').hidden = phase !== 'menu'; $('top').hidden = phase === 'menu'; $('act').hidden = !(run || phase === 'look'); $('kind').hidden = !run || full() || overview; $('kind').innerHTML = `<svg viewBox="0 0 24 16"><path d="${sigmoid ? 'M1 14C13 14 11 2 23 2' : 'M1 14H11L22 2'}"/></svg>${sigmoid ? 'Sigmoid' : 'ReLU'}`; $('undo').hidden = !(run && lines[layer].length); $('card').hidden = !sc; $('look').hidden = !run; $('look').classList.toggle('on', overview);
  for (const b of document.querySelectorAll('.mute')) { b.textContent = AUD.muted ? '🔇' : '🔊'; b.setAttribute('aria-label', AUD.muted ? 'Turn sound on' : 'Turn sound off'); }
  if (phase === 'menu') {
    const end = allDone(), n = upNext(); $('final').hidden = !end; $('over').hidden = end || !n; $('play').textContent = end ? 'Play again' : n ? `Continue to level ${n + 1}` : 'Play';
    if (end) { const f = finalScore(); $('finalNum').textContent = f + '%'; $('finalNum').className = TIER[tierOf(f)]; $('finalEach').innerHTML = runs.score.map((v, i) => `Level ${i + 1} <b class="${TIER[tierOf(v)]}">${v}%</b>`).join(' '); }
    return;
  }
  if (play) {
    const go = phase === 'look' || (overview && !full()), act = go ? 'GO' : full() ? (layer === depth() - 1 ? 'SCORE' : 'FOLD') : 'DROP', c = go || full() ? [1, .84, .3] : COLORS[lineNo()];
    $('act').textContent = act; $('act').style.setProperty('--c', css(c)); $('act').classList.toggle('ready', act !== 'DROP');
    $('title').textContent = `Level ${level.stage + 1} · ` + (phase === 'folding' ? 'Folding…' : 'Layer ' + (layer + 1));
    const n = lines[layer].length, k = phase === 'look' && layer ? stacked(fold, layer) : 0;
    $('hint').textContent = phase === 'folding' ? foldHint() : phase === 'look' && !layer ? 'What shape do the dots make? Drag to spin. Tap a dot to follow it.' : overview && !full() ? 'Drag to spin. The dashed line is the one you’re aiming.' : phase === 'look' ? 'Same dots, new floor. Drag to spin, tap a dot to follow it.' + (k > 1 ? ` Your net can’t tell the ${k} stacked dots apart.` : '')
      : full() ? (layer === depth() - 1 ? 'Net finished. Tap a neuron in the little net to switch its type, or see how it did.' : 'Layer finished. Tap a neuron in the little net to switch its type, or fold the floor.') : layer ? `Line ${n + 1} of 2. Now you’re bending the folded floor.` : n ? 'Line 2 of 2. Dim dots output zero, or close to it.' : 'Line 1 of 2. Aim the fox, then drop a line across its path.';
  }
  if (sc) {
    const b = view.net === 'best'; $('title').textContent = b ? 'Best net found' : 'Your net'; $('hint').textContent = insight();
    $('loss').textContent = mine.loss.toFixed(3); $('bestLoss').textContent = Math.max(0, best.loss).toFixed(3); $('rec').textContent = mine.record ? 'New best!' : `Your best: ${saved[level.id]}%`;
    $('wTitle').textContent = (b ? 'Best weights' : 'Your weights') + (view.tab < depth() ? `, layer ${view.tab + 1}` : ', output'); $('wNote').hidden = view.tab < depth(); $('wList').innerHTML = formulas(b ? best : mine, view.tab);
    $('fn').textContent = `${level.emoji} ${level.formula}`; $('reveal').classList.toggle('long', level.formula.length > 22); $('fnName').textContent = level.name + (best.r2 < 0.95 ? `. No perfect fit here: the best net found explains ${Math.round(best.r2 * 100)}% of it.` : ''); $('next').textContent = nextLevel() ? 'Next level' : allDone() ? 'Final score' : 'All levels';
    $('swap').textContent = b ? 'See mine' : 'See the best'; document.querySelectorAll('#tabs button').forEach((e, i) => { e.hidden = i < 3 && i >= depth(); e.setAttribute('aria-pressed', (i < 3 ? i : depth() + i - 3) === view.tab); });
  }
}

// ---- every frame ----
function update(dt) {
  now += dt;
  if (tween) { const w = tween; w.t += dt / w.len; w.f(Math.min(1, w.t)); if (w.t >= 1 && tween === w) { tween = null; w.end(); } }
  // the left stick moves the fox the way it is pushed, without turning it. Sideways slides it along its own line
  const kx = (keys.r ? 1 : 0) - (keys.l ? 1 : 0), ky = (keys.u ? 1 : 0) - (keys.d ? 1 : 0);
  keyTurn = kx ? keyTurn + dt : 0;   // a held arrow key speeds up, so a tap makes a small adjustment
  const st = sticks.run, len = Math.hypot(st.x, st.y), pace = clamp((len - DEAD) / (0.92 - DEAD), 0, 1) ** RUN_CURVE;
  let turn = kx * Math.min(1, 0.3 + keyTurn * 1.4), go = pace, dir = fox.a + Math.atan2(-st.x, st.y); if (ky) { go = 1; dir = fox.a + (ky < 0 ? Math.PI : 0); }
  if (mapView()) { if (kx) orbit.touched = true; orbit.yaw -= kx * dt * 1.6; if (!CALM && !orbit.touched && phase !== 'folding') orbit.yaw += dt * 0.14; }   // turns slowly by itself until you take over
  if (phase !== 'run' || overview) turn = go = 0;
  let m = go;
  if (phase === 'run') {
    const was = fox.a; if (turn) { aim = null; fox.a = wrap(fox.a - turn * TURN * dt); } else if (aim !== null) { const d = wrap(aim - fox.a); fox.a = wrap(fox.a + d * (1 - Math.exp(-dt * EASE))); if (Math.abs(d) < 1e-4) aim = null; }
    m = Math.max(m, Math.min(0.45, Math.abs(wrap(fox.a - was)) / dt * 0.25)); const v = SPEED * go * dt, lo = layer ? OFFSET[0] * S + 0.08 : -S + 0.12;
    fox.x = clamp(fox.x + Math.cos(dir) * v, lo, S - 0.12); fox.z = clamp(fox.z + Math.sin(dir) * v, lo, S - 0.12);
    yaw = wrap(yaw + wrap(fox.a - yaw) * (1 - Math.exp(-dt * 10)));   // stay behind the fox, so its line lies level on screen
    stepT += go * dt; if (stepT > 0.24) { stepT = 0; AUD.step(); }
  }
  if (phase === 'menu') { const t = CALM ? 0 : now * 0.7; fox.a = wrap(t + Math.PI / 2); fox.x = Math.cos(t) * 4; fox.z = Math.sin(t) * 4; m = CALM ? 0 : 0.7; }
  fox.run += ((m ? 0.35 + 0.65 * m : 0) - fox.run) * (1 - Math.exp(-dt * 12)); fox.gait += dt * (m ? 5 + 8 * m : 2.4) * (go && Math.cos(dir - fox.a) < -0.1 ? -1 : 1);
  if (phase === 'score') {   // move between your net and the best one, on either floor or as a surface
    const want = view.net === 'best' ? best : mine, go = (v, to, r) => v < to ? Math.min(to, v + dt * r) : Math.max(to, v - dt * r);
    // the last two tabs show the fit. Going between them folds or unfolds it, so the flat sheet turns into the bent surface
    const D = depth(), solid = shown === want && view.tab >= D, goal = view.tab > D ? 0 : view.tab, lift = k => { grow = go(grow, k, k ? 0.55 : 0.9); surf = go(surf, k, 1.6); };
    if (!solid) { lift(0); if (surf <= 0) { if (shown === want) T = go(T, goal, 0.65); else { T = go(T, 0, 1.3); if (T <= 0) shown = want; } } }
    else if (surf > 0 && grow >= 1) T = go(T, goal, 0.65); else if (T !== goal && surf <= 0) T = go(T, goal, 0.65); else lift(1);
    if (auto > 0 && T === D && grow >= 1) { auto -= dt; if (auto <= 0) { view.tab = D + 1; ui(); } }
    fold = shown;
    fox.x = fox.z = 0; if (T > 0) { const p = folded([0, 0], easeT(T)); fox.x = p[0] * S; fox.z = p[1] * S; } fox.a = orbit.yaw + Math.PI + 0.35;
    orbit.idle += dt; if (!CALM && orbit.idle > 2.5 && !orbit.drag) orbit.yaw += dt * 0.12;
    if (!tween && shownScore < mine.score) { const o = shownScore; shownScore = Math.min(mine.score, shownScore + dt * 60); if (Math.floor(o / 4) !== Math.floor(shownScore / 4)) AUD.count(shownScore / 100); } const n = Math.round(shownScore), c = TIER[tierOf(n)]; if (tween) { $('num').textContent = '--'; $('num').className = ''; } else { $('num').textContent = n + '%'; if ($('num').className !== c) { if (n) AUD.star(tierOf(n)); $('num').className = c; } }
    $('reveal').classList.toggle('on', !tween && shownScore >= mine.score);
  }
  for (const c of confetti) { c.t += dt; c.vy += 900 * dt; c.x += c.vx * dt; c.y += c.vy * dt; } confetti = confetti.filter(c => c.y < H + 20);
  // camera
  let eye, look, ln = [0, 0], a = yaw; const wide = (y, back, up, h) => { const R = Math.hypot(back, up) * S / 6; orbit.base = Math.atan2(up, back); const e = orbit.e ?? orbit.base; back = R * Math.cos(e); up = R * Math.sin(e); eye = [-Math.cos(y) * back, up, -Math.sin(y) * back]; look = [0, h, 0]; };
  if (phase === 'run' && !overview) { const d = [Math.cos(a), Math.sin(a)]; eye = [fox.x - d[0] * CAM.back, CAM.up, fox.z - d[1] * CAM.back]; look = [fox.x + d[0] * CAM.ahead, CAM.at, fox.z + d[1] * CAM.ahead]; ln = [0, H < 500 ? 0.2 : tall ? 0.04 : 0.1]; }
  else if (phase === 'score') { tall ? wide(orbit.yaw, 25, 14, 1.8) : wide(orbit.yaw, 15, 9, 1.8); ln = tall ? [0, 0.36] : [Math.min(0.42, 380 / W), H < 500 ? 0.2 : 0.1]; }
  else if (phase === 'menu') wide(CALM ? 0.6 : now * 0.12, 13, 6, 2);
  else { tall ? wide(orbit.yaw, 30, 21, 1.2) : wide(orbit.yaw, 14, 10, 1.8); ln = [0, tall ? 0.02 : 0]; }
  camK = Math.min(12, camK + dt * (phase === 'run' ? 5 : 1.5)); const q = 1 - Math.exp(-dt * camK); camEye = camEye.map((v, i) => mix(v, eye[i], q)); camLook = camLook.map((v, i) => mix(v, look[i], q)); lens = lens.map((v, i) => mix(v, ln[i], q));
}
function draw() {
  const run = phase === 'run', c = cam = GFX.camera(camEye, camLook, 60, lens[0], lens[1]), f = Math.hypot(c.f[0], c.f[2]), net = shown || fold || { Ls: [], Ks: [1], ks: [SIG] }, t = phase === 'score' ? easeT(T) : T;
  const g = run && !full() ? ghostLine() : null, near = run && !overview ? CAM.back + 0.3 : -9;
  for (const d of dots) {
    const p = folded([d.x, d.z], t); d.px = p[0] * S; d.pz = p[1] * S; const at = layer && fold ? through(fold, [d.x, d.z], layer) : [d.x, d.z], v = g ? fire([g], at, layer ? fold.ks[layer] : SIG)[0] : 1, on = g && g[3] ? v : v > 0 ? 1 : 0; d.on += (on - d.on) * 0.25;
    const far = ((d.px - c.eye[0]) * c.f[0] + (d.pz - c.eye[2]) * c.f[2]) / f; const clear = clamp(far - near + 1, 0, 1);   // dots between the fox and the camera turn small and faint, so they don't block the view
    d.r = (tall && !run ? 0.24 : 0.17) * mix(0.55, 1, clear) * clamp((far - 0.5) / 2, 0, 1); d.al = mix(0.7, 1, clear); if (d.mark) d.r *= 1.4; d.fy = shown ? clamp(HY[0] + HY[1] * netAt(shown, d.x, d.z), 0.05, 8) : d.py;   
  }
  let ls = [], echo = []; const old = q => clamp((now - q.t) / 0.25, 0, 1);
  if (run) ls = lines[layer].map((q, i) => ({ l: q.l, c: COLORS[layer * 2 + i], a: old(q), t: q.t }));
  else if (phase === 'folding' && T <= layer) ls = lines[layer].map((q, i) => ({ l: q.l, c: COLORS[layer * 2 + i], a: 1 }));
  else if (phase === 'score' && surf <= 0 && T === view.tab && T < depth()) { ls = shown.Ls[T].map((l, i) => ({ l, c: COLORS[T * 2 + i], a: 1 })); if (!T && shown === best) echo = mine.Ls[0]; }
  const walls = ls.map(q => ({ seg: wallOf(q.l, Math.round(T)), h: q.t ? 0.9 + 3.5 * Math.exp(-(now - q.t) * 5) : 0.9, c: q.c, a: 0.26 * q.a })); if (g) walls.push({ seg: wallOf(g, layer), h: 0.8, c: COLORS[lineNo()], a: 0.16 + 0.05 * Math.sin(now * 5) });
  const fy = phase === 'score' ? mix(0, clamp(HY[0] + HY[1] * netAt(shown, 0, 0), 0.05, 8), ease(grow)) * (surf > 0 ? 1 : 0) + (!CALM && mine.tier > 1 && !tween && now % 1.2 < 0.4 ? Math.sin((now % 1.2) / 0.4 * Math.PI) * 0.35 : 0) : 0;
  GFX.draw({ cam: c, time: now, T: t, Of: OFFSET, net, colors: COLORS, out: net.w ? [...net.w, net.c] : [0, 0, 0], HY, fox: [fox.x, fy, fox.z, Math.PI / 2 - fox.a], gait: [fox.gait, fox.run],
    lines: ls, echo, ghost: g && { l: g, c: COLORS[lineNo()], a: 1 }, dots, showW: phase === 'score' && T <= 0 ? surf : 0, surf, grow: ease(grow), err: phase === 'score' ? clamp(grow * 2 - 1, 0, 1) : 0, walls: walls.filter(w => w.seg) });
  drawHud(g);
}

// ---- drawn controls and labels ----
const font = (s, w = 700) => { ctx.font = `${w} ${s}px system-ui, "Noto Sans", sans-serif`; };
const box = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
function label(s, p, col, dy = 0) { if (!p) return; font(13); const w = ctx.measureText(s).width + 18, x = clamp(p[0], w / 2 + 8 + pad.l, W - w / 2 - 8 - pad.r), y = clamp(p[1] + dy, 20, H - 20); box(x - w / 2, y - 13, w, 26, 13); ctx.fillStyle = 'rgba(4,8,24,.84)'; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s, x, y + 0.5); }
function tick(s, x, y, col) { font(15, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(2,4,14,.9)'; x = clamp(x, 34 + pad.l, W - 34 - pad.r); ctx.strokeText(s, x, y); ctx.fillStyle = col; ctx.fillText(s, x, y); }
function netMap() {
  const big = Math.min(W, H) > 600, w = big ? 210 : 158, h = big ? 132 : 104, x = W - w - 14 - pad.r, y = pad.t + (tall && !big ? 14 : 14), R = big ? 13 : 10, D = depth(), end = 2 + 2 * D, n = phase === 'score' ? 2 * D : lineNo(), X = Array.from({ length: D + 2 }, (_, i) => x + w * (.11 + .79 * i / (D + 1))), Y = [y + h * .28, y + h * .72];
  box(x, y, w, h, 16); ctx.fillStyle = 'rgba(6,12,34,.78)'; ctx.fill(); ctx.strokeStyle = 'rgba(120,160,255,.35)'; ctx.lineWidth = 1; ctx.stroke();
  const N = [[X[0], Y[0], 'x'], [X[0], Y[1], 'z']], done = phase === 'score', links = []; for (let i = 1; i <= D; i++) N.push([X[i], Y[0]], [X[i], Y[1]]); N.push([X[D + 1], y + h / 2, 'y']);
  for (let b = 2; b < end; b++) { const a = b - b % 2 - 2; links.push([a, b], [a + 1, b]); } links.push([end - 2, end], [end - 1, end]);
  for (const [a, b] of links) { const on = b < end ? b - 2 < n : done; ctx.strokeStyle = on ? (b < end ? css(COLORS[b - 2], .8) : 'rgba(255,255,255,.8)') : 'rgba(150,175,255,.25)'; ctx.lineWidth = on ? 1.9 : 1.1; ctx.beginPath(); ctx.moveTo(N[a][0], N[a][1]); ctx.lineTo(N[b][0], N[b][1]); ctx.stroke(); }
  nodes = N.slice(2, end); const types = done ? shown.Ls.flat() : lines.flat().map(q => q.l);
  N.forEach((p, i) => {
    const k = i - 2, hid = k >= 0 && k < 2 * D, on = hid && k < n, next = hid && k === n && phase === 'run' && !full(), q = hid ? R : R * .82, beat = .5 + .5 * Math.sin(now * 6);
    ctx.beginPath(); ctx.arc(p[0], p[1], q, 0, 7); ctx.fillStyle = on ? css(COLORS[k]) : i < 2 ? '#dfe8ff' : i === end && done ? '#ff3a32' : '#0a1230'; ctx.fill(); if (next) { ctx.fillStyle = css(COLORS[k], .15 + .65 * beat); ctx.fill(); }
    ctx.lineWidth = next ? 2.6 : 1.6; ctx.strokeStyle = next ? css(COLORS[k]) : on || i < 2 ? '#fff' : 'rgba(160,185,255,.6)'; ctx.stroke(); if (next) { ctx.beginPath(); ctx.arc(p[0], p[1], q + 3 + 4 * beat, 0, 7); ctx.strokeStyle = css(COLORS[k], .55 * (1 - beat * .6)); ctx.lineWidth = 2; ctx.stroke(); }
    if (on || next) { const X = v => p[0] + q * v, Y = v => p[1] + q * v; ctx.strokeStyle = on ? '#081020' : '#fff'; ctx.lineWidth = 2; ctx.beginPath(); if (on ? types[k][3] : sigmoid) { ctx.moveTo(X(-.6), Y(.42)); ctx.bezierCurveTo(X(.25), Y(.42), X(-.25), Y(-.42), X(.6), Y(-.42)); } else { ctx.moveTo(X(-.55), Y(.3)); ctx.lineTo(X(0), Y(.3)); ctx.lineTo(X(.5), Y(-.45)); } ctx.stroke(); }
    if (p[2]) { font(big ? 13 : 10, 800); ctx.fillStyle = i < 2 ? '#0a1430' : '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p[2], p[0], p[1] + .5); }
  });
}
// run stick on the left, turn stick on the right
const stickBase = side => { const big = Math.min(W, H) > 600, r = big ? 68 : W < 360 ? 46 : 56, inX = r + (big ? 52 : tall ? 14 : 40);
  return { r, x: side === 'run' ? pad.l + inX : W - pad.r - inX, y: H - pad.b - r - (H < 450 ? 28 : big ? 52 : 44) }; };
function drawStick(side) {
  const s = sticks[side], b = stickBase(side), held = s.id !== null, run = side === 'run', x = held ? s.cx : b.x, y = held ? s.cy : b.y, r = b.r;
  ctx.fillStyle = 'rgba(20,40,100,.42)'; ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(170,200,255,.55)';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(200,218,255,.8)';
  for (const i of [0, 1, 2, 3]) { ctx.save(); ctx.translate(x, y); ctx.rotate(i * Math.PI / 2); ctx.beginPath(); ctx.moveTo(0, -r * .9); ctx.lineTo(r * .17, -r * .66); ctx.lineTo(-r * .17, -r * .66); ctx.fill(); ctx.restore(); }
  let kx = x, ky = y;   // the knob, under the thumb
  if (run) { kx += (held ? s.x : 0) * r * .62; ky -= (held ? s.y : (keys.u ? 1 : 0) - (keys.d ? 1 : 0)) * r * .62; }
  else { const k = held ? .62 / Math.max(1, Math.hypot(s.x, s.y)) : .62; kx += (held ? s.x : (keys.r ? 1 : 0) - (keys.l ? 1 : 0)) * r * k; ky -= (held ? s.y : 0) * r * k; }
  const q = ctx.createRadialGradient(kx - 6, ky - 8, 2, kx, ky, r * .45); q.addColorStop(0, '#fff'); q.addColorStop(1, '#a9bff5');
  ctx.beginPath(); ctx.arc(kx, ky, r * .42, 0, 7); ctx.fillStyle = q; ctx.fill(); font(11, 800); ctx.fillStyle = '#16235c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(run ? 'RUN' : 'TURN', kx, ky + .5);
}
function drawHud(g) {
  ctx.setTransform(hud.width / W, 0, 0, hud.height / H, 0, 0); ctx.clearRect(0, 0, W, H); if (phase === 'menu') return; if (phase === 'score') nodes = []; else netMap();
  if (g && lineNo() < 2 && !overview) { const p = (d, k) => cam && GFX.project(cam, [fox.x + Math.cos(fox.a) * d - Math.sin(fox.a) * k, 0, fox.z + Math.sin(fox.a) * d + Math.cos(fox.a) * k]), kx = tall ? 1.6 : 3; label(sigmoid ? 'near 1' : 'on', p(1.9, kx), css(COLORS[lineNo()])); label(sigmoid ? 'near 0' : 'off: zero', tall ? p(-0.6, 0) : p(-1.2, kx * 0.8), '#7c86a8'); }
  // numbers on the floor, while studying it or reviewing a layer: x and z at first, then the last two neurons' outputs, whose axes meet at zero
  const n0 = phase === 'look' ? layer : phase === 'score' && T === view.tab && (surf <= 0 || T === depth()) ? T : -1;
  if (n0 === 0) for (const [a, b, t] of [[1, 0, 'x = 1'], [-1, 0, 'x = −1'], [0, 1, 'z = 1'], [0, -1, 'z = −1']]) { const p = GFX.project(cam, [a * S * 1.09, 0, b * S * 1.09]); if (p) tick(t, p[0], p[1], '#dfe8ff'); }
  if (n0 > 0) {
    const K = fold.Ks[n0], top = 1.95 / K, v = [3, 2, 1.5, 1, 0.5, 0.2, 0.1].find(v => v <= top) || 0.05, n = n0 * 2 - 1, at = (a, b) => GFX.project(cam, [(OFFSET[0] + a * K) * S, 0, (OFFSET[1] + b * K) * S]);
    const o = at(0, 0), mark = (p, q, t, c) => { if (!p || !q || !o) return; const dx = p[0] - o[0], dy = p[1] - o[1], ex = o[0] - q[0], ey = o[1] - q[1], l = Math.hypot(dx, dy) || 1, m = Math.hypot(ex, ey) || 1; tick(t, p[0] + dx / l * 14 + ex / m * 22, p[1] + dy / l * 8 + ey / m * 18, c); };   // just outside the axis
    const u = at(v, 0), w = at(0, v); mark(u, w, `n${n} = ${v}`, css(COLORS[n - 1])); mark(w, u, `n${n + 1} = ${v}`, css(COLORS[n])); if (o && u && w) { const dx = o[0] * 2 - u[0] - w[0], dy = o[1] * 2 - u[1] - w[1], l = Math.hypot(dx, dy) || 1; tick('0', o[0] + dx / l * 16, o[1] + dy / l * 16, '#fff'); }
  }
  if (phase === 'run' && !overview) { drawStick('run'); drawStick('turn'); }
  for (const c of confetti) { ctx.fillStyle = css(c.c); ctx.fillRect(Math.round(c.x / 3) * 3, Math.round(c.y / 3) * 3, c.s, c.s); }
}

// ---- input ----
// Left: a stick that moves the fox. Right: a dial. The fox turns with the thumb's angle, so once round is a full spin. Up is the way it faced
// when the thumb went down; starting on the rim, only the movement counts.
function setStick(side, e) {
  const s = sticks[side], r = stickBase(side).r, x = (e.clientX - s.cx) / r, y = (s.cy - e.clientY) / r, far = Math.hypot(x, y);
  if (side === 'run') { const k = 1 / Math.max(1, far); s.x = x * k; s.y = y * k; return; }
  if (phase !== 'run') aim = null;
  else if (far > 0.4) aim = wrap(s.from + Math.atan2(-x, y));
  s.x = x; s.y = y;
}
const letGo = id => { for (const s of Object.values(sticks)) if (id === undefined || s.id === id) { s.id = null; s.x = s.y = 0; } };
function toggleMap() { overview = !overview; if (overview) openOrbit(yaw); else yaw = fox.a; camK = 2.5; letGo(); aim = null; AUD.tap(); ui(); }
hud.addEventListener('pointerdown', e => {
  AUD.unlock();
  const near1 = nodes.map((p, i) => [Math.hypot(p[0] - e.clientX, p[1] - e.clientY), i]).sort((a, b) => a[0] - b[0])[0]; if (phase === 'run' && near1 && near1[0] < 24) return flip(near1[1]);
  if (phase === 'score' || mapView()) { if (!orbit.drag) orbit.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, far: 0 }; orbit.touched = true; orbit.idle = 0; return; }
  const side = e.clientX < W / 2 ? 'run' : 'turn', s = sticks[side]; if (phase !== 'run' || s.id !== null || e.clientY < H * 0.3) return;
  const b = stickBase(side), near = Math.hypot(e.clientX - b.x, e.clientY - b.y) < b.r * 1.15; s.id = e.pointerId; s.cx = near ? b.x : e.clientX; s.cy = near ? b.y : e.clientY; s.x = s.y = 0;
  if (side === 'turn') { const x = e.clientX - s.cx, y = s.cy - e.clientY; s.from = wrap(fox.a - (Math.hypot(x, y) > 0.4 * b.r ? Math.atan2(-x, y) : 0)); }
  try { hud.setPointerCapture(e.pointerId); } catch (_) {} setStick(side, e);
});
addEventListener('pointermove', e => { for (const side of ['run', 'turn']) if (sticks[side].id === e.pointerId) setStick(side, e); if (orbit.drag && e.pointerId === orbit.drag.id) { orbit.drag.far = Math.max(orbit.drag.far, Math.hypot(e.clientX - orbit.drag.x0, e.clientY - orbit.drag.y0)); if (orbit.drag.far < 9) return; orbit.yaw -= (e.clientX - orbit.drag.x) * 0.008; orbit.e = clamp((orbit.e ?? orbit.base) + (e.clientY - orbit.drag.y) * 0.006, 0.1, 1.45); orbit.drag.x = e.clientX; orbit.drag.y = e.clientY; orbit.idle = 0; orbit.touched = true; } });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { letGo(e.pointerId); if (orbit.drag && e.pointerId === orbit.drag.id) { if (n === 'pointerup' && orbit.drag.far < 9) pick(e.clientX, e.clientY); orbit.drag = null; } });
// tap a dot in a view you can spin to turn it white, and follow it through the folds
function pick(x, y) { let hit = null, near = 26; for (const d of dots) { const p = GFX.project(cam, [d.px, d.py, d.pz]), l = p ? Math.hypot(p[0] - x, p[1] - y) : 99; if (l < near) { near = l; hit = d; } } if (hit) { hit.mark = !hit.mark; AUD.tap(); } }
const tap = (id, f) => { const el = $(id); el.addEventListener('pointerdown', e => { e.preventDefault(); AUD.unlock(); f(); }); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) { AUD.unlock(); f(); } } }); };
tap('act', press); tap('undo', undo); tap('kind', () => flip()); tap('look', toggleMap); tap('next', () => { AUD.tap(); nextLevel() ? start(nextLevel()) : toMenu(); }); tap('home', () => { AUD.tap(); toMenu(); }); tap('again', () => { AUD.tap(); start(level); });
tap('swap', () => { if (auto > 0) { auto = 0; view.tab = depth() + 1; } view.net = view.net === 'best' ? 'mine' : 'best'; AUD.tap(); ui(); }); [0, 1, 2, 3, 4].forEach(i => tap('t' + i, () => { auto = 0; view.tab = i < 3 ? i : depth() + i - 3; AUD.tap(); ui(); })); for (const i of ['mute1', 'mute2']) tap(i, () => { AUD.mute(!AUD.muted); ui(); });
$('play').addEventListener('click', () => { AUD.unlock(); AUD.tap(); if (allDone()) newRun(); start(byId(runs.pick[upNext()])); });   // click, so the menu can still scroll on small phones
$('over').addEventListener('click', () => { AUD.unlock(); AUD.tap(); newRun(); start(byId(runs.pick[0])); });
const KEY = { ArrowLeft: 'l', a: 'l', ArrowRight: 'r', d: 'r', ArrowUp: 'u', w: 'u', ArrowDown: 'd', s: 'd' };
addEventListener('keydown', e => { const k = KEY[e.key] || KEY[e.key.toLowerCase()]; if (phase === 'menu' || e.ctrlKey || e.metaKey || e.altKey) return; if (k) { keys[k] = 1; e.preventDefault(); } else if (!e.repeat) { AUD.unlock(); if (e.key === ' ') { e.preventDefault(); press(); } else if (e.key === 'x') flip(); else if (e.key === 'z' || e.key === 'Backspace') undo(); else if (e.key === 'v' && phase === 'run') toggleMap(); else if (e.key === 'm') { AUD.mute(!AUD.muted); ui(); } } });
addEventListener('keyup', e => { const k = KEY[e.key] || KEY[e.key.toLowerCase()]; if (k) keys[k] = 0; });
addEventListener('contextmenu', e => e.preventDefault()); addEventListener('blur', () => { keys = {}; letGo(); });

// ---- running ----
function resize() {
  W = innerWidth; H = innerHeight; tall = H > W; const s = getComputedStyle($('safe')), n = k => parseFloat(s[k]) || 0; pad = { t: n('paddingTop'), r: n('paddingRight'), b: n('paddingBottom'), l: n('paddingLeft') };
  const r = Math.min(3, devicePixelRatio || 1); hud.width = W * r; hud.height = H * r; GFX.size(W, H);
  // the main button goes up and to the left of the turn stick, where that thumb can roll onto it (nearly straight up on a narrow screen, to keep the fox clear)
  const b = stickBase('turn'), d = Math.min(W, H) > 600 ? 120 : H < 450 ? 84 : 92, far = b.r + d / 2 + 9, turn = tall && W < 600 ? 0.2 : 0.8, st = $('act').style;
  st.setProperty('--d', d + 'px'); st.left = Math.max(pad.l + 8, b.x - Math.sin(turn) * far - d / 2) + 'px'; st.top = b.y - Math.cos(turn) * far - d / 2 + 'px';
  const u = $('undo').style, ax = parseFloat(st.left) + d / 2, ay = parseFloat(st.top) + d / 2, up = tall && W < 600; u.left = (up ? Math.min(W - pad.r - 28, ax + d / 2 + 24) : b.x + 14) - 20 + 'px'; u.top = (up ? ay - 38 : b.y - b.r - 34) - 20 + 'px';
}
// if a device can't keep up, draw fewer pixels. If that doesn't help, the limit is elsewhere (Low Power Mode caps some phones at 30 a second), so go back
const PERF = { sum: 0, n: 0, step: 0, was: 0, pin: false }, SCALES = [1, 0.8, 0.62, 0.5];
function perf(ms) {
  if (PERF.pin || ms > 200) return; PERF.sum += ms; if (++PERF.n < 90) return; const avg = PERF.sum / PERF.n; PERF.sum = PERF.n = 0;
  if (PERF.was && avg > PERF.was * 0.93) { PERF.pin = true; GFX.setScale(SCALES[--PERF.step]); return; }
  PERF.was = 0; if (avg < 21 || PERF.step >= SCALES.length - 1) return; PERF.was = avg; GFX.setScale(SCALES[++PERF.step]);
}
let last = 0, frames = 0;
function loop(t) { requestAnimationFrame(loop); if (document.hidden) return; const ms = t - last; last = t; frames++; perf(ms); update(clamp(ms / 1000, 0, 0.05)); draw(); }
document.addEventListener('visibilitychange', () => { AUD.sleep(document.hidden); keys = {}; letGo(); last = performance.now(); });
function boot() {
  let ok = false; try { ok = GFX.init($('gl')); } catch (e) { console.error(e); }
  if (!ok) { $('menu').hidden = true; $('nogl').hidden = false; return; }
  addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250)); resize(); toMenu(); requestAnimationFrame(t => { last = t; loop(t); });
}
boot();
