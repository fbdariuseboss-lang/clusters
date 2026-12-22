'use strict';
/* RAPORT DE DRUM: aduna totul cat conduci si ramane salvat, ca pozele sa se faca la final.
   Fiecare pagina = o "parte" de optimizat. Doar numere si nume de straturi/procese, fara date personale. */
var fs = require('fs');
var PER = 15;                    // randuri pe pagina (cat incape pe ecran)
var CONTINUE_MS = 30 * 60000;    // repornire in mai putin de 30 min = acelasi drum

function stat() { return { n: 0, sum: 0, max: 0 }; }
function add(s, v) { if (v == null || !isFinite(v)) return; s.n++; s.sum += v; if (v > s.max) s.max = v; }
function avg(s) { return s.n ? Math.round(s.sum / s.n) : 0; }
function am(s, u) { return s.n ? 'medie ' + avg(s) + u + ', maxim ' + Math.round(s.max) + u : '?'; }
function dur(ms) { var s = Math.round(ms / 1000); return Math.floor(s / 60) + 'm ' + (s % 60) + 's'; }
function hhmm(t) { return new Date(t).toISOString().slice(11, 19); }
function pct(a, b) { return b > 0 ? (100 * a / b).toFixed(1) : '0'; }
function top(o, n) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).slice(0, n); }
function bucket(v) { return v <= 1 ? 'pe loc' : v <= 30 ? '1-30 km/h' : v <= 80 ? '30-80 km/h' : 'peste 80'; }
var BUCKETS = ['pe loc', '1-30 km/h', '30-80 km/h', 'peste 80'];

function fresh(t) {
  return { start: t, last: t, ms: 0, moving: 0, restarts: 0,
    stalls: { n: 0, ms: 0, max: 0 }, cause: {}, speed: {}, worst: [],
    cpu: { stat: stat(), move: stat() }, sys: stat(), sysFull: 0, procs: {}, procN: 0, lag: stat(),
    rss: stat(), rss0: 0, heap: stat(), free: null, cgMax: 0, cgLimit: 0, fails: 0, swap: 0, gc: stat(),
    draw: {}, kb: stat(), frames: 0, framesMove: 0, paced: 0, blocked: 0, render: stat(), uni: 0, pieces: '', fps: '',
    widgets: {} };
}

module.exports = function (file, opts) {
  opts = opts || {};
  var now = opts.now || Date.now, T = null, prev = null, lastSave = 0, lastSample = 0;
  try {
    var j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j && j.cur && j.cur.start) {
      if (now() - j.cur.last < CONTINUE_MS) { T = j.cur; T.restarts++; prev = j.prev || null; }
      else prev = j.cur;
    }
  } catch (e) {}
  if (!T) T = fresh(now());

  var P = {};
  P.save = function () { lastSave = now(); try { fs.writeFileSync(file, JSON.stringify({ cur: T, prev: prev })); } catch (e) {} };
  P.reset = function () { prev = T; T = fresh(now()); P.save(); };

  /* o data pe secunda */
  P.sample = function (s) {
    var t = now(), dt = lastSample ? Math.min(5000, t - lastSample) : 1000; lastSample = t;
    var mv = s.speed > 1;
    T.last = t; T.ms += dt; if (mv) T.moving += dt;
    add(T.cpu.stat, s.cpu); if (mv) add(T.cpu.move, s.cpu);
    add(T.lag, s.lag); add(T.rss, s.rss); if (!T.rss0) T.rss0 = s.rss; add(T.heap, s.heap);
    if (s.sys != null) { add(T.sys, s.sys); if (s.sys >= 90) T.sysFull++; }
    if (s.free != null && (T.free == null || s.free < T.free)) T.free = s.free;
    if (s.cgUsed > T.cgMax) T.cgMax = s.cgUsed; if (s.cgLimit) T.cgLimit = s.cgLimit;
    T.fails += s.fails || 0; if (s.swap > T.swap) T.swap = s.swap;
    add(T.kb, s.kb); T.frames += s.frames || 0; if (mv) T.framesMove += s.frames || 0;
    T.paced += s.paced || 0; T.blocked += s.blocked || 0; if (s.frames) add(T.render, s.renderMs); T.uni += s.uni || 0;
    if (s.pieces) T.pieces = s.pieces; if (s.fps) T.fps = s.fps;
    for (var k in s.draw) T.draw[k] = (T.draw[k] || 0) + s.draw[k];
    if (t - lastSave > 20000) P.save();
  };
  P.stall = function (e) {   // { ms, cause, speed, where }
    var st = T.stalls; st.n++; st.ms += e.ms; if (e.ms > st.max) st.max = e.ms;
    var c = T.cause[e.cause] || (T.cause[e.cause] = { n: 0, ms: 0, max: 0 }); c.n++; c.ms += e.ms; if (e.ms > c.max) c.max = e.ms;
    var b = bucket(e.speed), sp = T.speed[b] || (T.speed[b] = { n: 0, ms: 0 }); sp.n++; sp.ms += e.ms;
    T.worst.push({ t: now(), ms: Math.round(e.ms), cause: e.cause, v: Math.round(e.speed || 0), where: e.where || '' });
    T.worst.sort(function (a, b) { return b.ms - a.ms; }); if (T.worst.length > 10) T.worst.length = 10;
  };
  P.cleanup = function (ms) { add(T.gc, ms); };
  P.widget = function (name, ms) { var w = T.widgets[name] || (T.widgets[name] = stat()); add(w, ms); };
  P.processes = function (list) {   // [{ name, p }] = % dintr-un nucleu
    T.procN++; list.forEach(function (x) { T.procs[x.name] = (T.procs[x.name] || 0) + x.p; });
  };

  function verdict() {
    var st = T.stalls;
    if (T.ms < 120000) return 'prea putin timp masurat; condu cel putin 10 minute';
    if (!st.n) return 'nicio sacadare masurata';
    var k = Object.keys(T.cause).sort(function (a, b) { return T.cause[b].ms - T.cause[a].ms; })[0];
    if (/altii/i.test(k)) return 'cel mai mult timp: procesorul e ocupat de alte procese (vezi pagina PROCESOR)';
    if (/memorie|disc/i.test(k)) return 'cel mai mult timp: memoria (vezi pagina MEMORIE)';
    if (/NOI/.test(k)) return 'cel mai mult timp: codul nostru (vezi pagina DESEN)';
    return 'cel mai mult timp: ' + k;
  }

  function page(title, rows) {
    var L = ['=== DRUM ' + title].concat(rows);
    L = L.slice(0, PER);
    while (L.length < PER) L.push(' ');
    return L;
  }
  P.lines = function () {
    var st = T.stalls, mm = Math.max(1 / 60, T.ms / 60000), sec = Math.max(1, T.ms / 1000), L = [], r;
    var causes = Object.keys(T.cause).sort(function (a, b) { return T.cause[b].ms - T.cause[a].ms; });

    r = ['drum inceput la ' + hhmm(T.start) + ' UTC | masurat ' + dur(T.ms) + ' | in mers ' + dur(T.moving) + (T.restarts ? ' | reporniri ' + T.restarts : ''),
      'CONCLUZIE: ' + verdict(),
      'sacadari (peste 250ms): ' + st.n + ' (' + (st.n / mm).toFixed(1) + '/min) | inghetat ' + (st.ms / 1000).toFixed(1) + 's = ' + pct(st.ms, T.ms) + '% din timp | cea mai lunga ' + Math.round(st.max) + 'ms',
      'cadre de la procesor in mers: ' + (T.moving > 1000 ? (T.framesMove / (T.moving / 1000)).toFixed(1) : '0') + '/s | FPS setat: ' + (T.fps || '?'),
      'procesor noi: ' + am(T.cpu.stat, '%') + ' | sistem: ' + am(T.sys, '%'),
      'memorie noi: ' + am(T.rss, 'MB') + ' | liber minim: ' + (T.free == null ? '?' : T.free + 'MB'),
      'primele cauze:'];
    causes.slice(0, 3).forEach(function (k) { var c = T.cause[k]; r.push('  ' + k + ': ' + c.n + 'x, ' + (c.ms / 1000).toFixed(1) + 's, max ' + Math.round(c.max) + 'ms'); });
    r.push('(butonul DRUM NOU sterge raportul si incepe de la zero)');
    L = L.concat(page('1/6 REZUMAT', r));

    r = ['pe cauze:'];
    causes.slice(0, 5).forEach(function (k) { var c = T.cause[k]; r.push('  ' + k.slice(0, 60) + ': ' + c.n + 'x, ' + (c.ms / 1000).toFixed(1) + 's, medie ' + Math.round(c.ms / c.n) + 'ms'); });
    r.push('pe viteze: ' + BUCKETS.map(function (b) { var s = T.speed[b]; return b + ' ' + (s ? s.n + 'x ' + (s.ms / 1000).toFixed(1) + 's' : '0'); }).join(' | '));
    r.push('cele mai lungi:');
    T.worst.slice(0, PER - 2 - r.length + 1).forEach(function (w) { r.push('  ' + hhmm(w.t) + ' ' + w.ms + 'ms v ' + w.v + ' ' + w.cause.slice(0, 45) + ' ' + w.where.slice(0, 30)); });
    L = L.concat(page('2/6 SACADARI', r));

    r = ['procesorul nostru: ' + am(T.cpu.stat, '%'), '  in mers: ' + am(T.cpu.move, '%'),
      'tot sistemul: ' + am(T.sys, '%') + ' | peste 90% in ' + pct(T.sysFull, T.sys.n) + '% din timp',
      'intarzierea buclei noastre: ' + am(T.lag, 'ms'),
      'cine tine procesorul (medie din ' + T.procN + ' masuratori, % dintr-un nucleu):'];
    top(T.procs, 8).forEach(function (n) { r.push('  ' + n + ' ' + Math.round(T.procs[n] / Math.max(1, T.procN)) + '%'); });
    L = L.concat(page('3/6 PROCESOR', r));

    r = ['memoria aplicatiei: la inceput ' + Math.round(T.rss0) + 'MB | ' + am(T.rss, 'MB'),
      'heap JavaScript: ' + am(T.heap, 'MB'),
      'memorie libera in sistem, minim: ' + (T.free == null ? '?' : T.free + 'MB'),
      'limita tuturor aplicatiilor: maxim folosit ' + T.cgMax + ' din ' + (T.cgLimit || '?') + 'MB',
      'cereri de memorie refuzate: ' + T.fails + ' (' + Math.round(T.fails / mm) + '/min)',
      'memoria noastra mutata pe disc (swap), maxim: ' + T.swap + 'MB',
      'curatari fortate de memorie: ' + T.gc.n + (T.gc.n ? ' | ' + am(T.gc, 'ms') : '')];
    L = L.concat(page('4/6 MEMORIE', r));

    r = ['trimis spre ceasuri: ' + am(T.kb, 'KB/s'),
      'cadre trimise: ' + (T.frames / sec).toFixed(1) + '/s | desenare/cadru: ' + am(T.render, 'ms'),
      'cadre amanate: transfer ' + T.paced + ' | legatura plina ' + T.blocked,
      'comenzi spre placa video: ' + (T.uni / sec).toFixed(0) + '/s',
      'pe placa video: ' + (T.pieces || 'nimic').slice(0, 100),
      '  ' + (T.pieces || '').slice(100, 210),
      'desenate de procesor (de cate ori pe secunda):'];
    top(T.draw, 7).forEach(function (n) { r.push('  ' + n + ' ' + (T.draw[n] / sec).toFixed(2) + '/s'); });
    L = L.concat(page('5/6 DESEN', r));

    r = ['timp de la apasare pana cand widgetul e pe ecran:'];
    Object.keys(T.widgets).forEach(function (n) { var w = T.widgets[n]; r.push('  ' + (n || 'fara widget').slice(0, 30) + ': ' + w.n + 'x, ' + am(w, 'ms')); });
    if (r.length === 1) r.push('  nicio schimbare de widget');
    if (prev) r.push(' ', 'DRUMUL ANTERIOR: ' + dur(prev.ms) + ', in mers ' + dur(prev.moving) + ', sacadari ' + prev.stalls.n + ' (' + pct(prev.stalls.ms, prev.ms) + '% inghetat), max ' + Math.round(prev.stalls.max) + 'ms');
    L = L.concat(page('6/6 WIDGETURI', r));
    return L;
  };
  return P;
};
