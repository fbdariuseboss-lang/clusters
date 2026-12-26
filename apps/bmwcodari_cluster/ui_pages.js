'use strict';
/* ui_pages.js - paginile aplicatiei de pe unitate in tema "M Clusters" (1600x520): bara de sus cu navigarea si statusul, SETTINGS
   (inclusiv slidere shift lights), LOGS, detaliile unei erori si prima configurare. Aceleasi date, aceleasi zone de atingere ca
   inainte; s-a schimbat doar aspectul. Node 8.16.2 (doar ES5). */
var T = require('./ui_theme.js');
var W = T.W, H = T.H, txt = T.txt, width = T.width, center = T.center, a = T.a;

var SETNAMES = { fps: 'FPS bord', speed_rate: 'Viteza: actualizari/s', netezire: 'Netezire', opening_anim: 'Animatie la pornire', rezervor: 'Rezervor (litri)', hp: 'Putere maxima (CP)', nm: 'Cuplu maxim (Nm)', vehicle_traction: 'Tractiune (2WD/4WD)', fus_orar: 'Fus orar', unit_temp: 'Unitate temperatura', unit_speed: 'Unitate viteza', unit_dist: 'Unitate distanta', unit_power: 'Unitate putere', shift_start: 'Start shift lights', shift_stop: 'Stop shift lights' };
var SETUP_ITEMS = [['rezervor', 'Capacitate rezervor'], ['vehicle_traction', 'Tractiune'], ['hp', 'Putere maxima'], ['nm', 'Cuplu maxim'], ['shift_start', 'Start shift lights'], ['shift_stop', 'Stop shift lights']];

module.exports = function (opt) {
  var bgBuf = null, bgEx = -1;

  /* fundalul comun, desenat o singura data pe inaltime */
  function page(c) {
    var ex = c.extra || 0;
    if (!bgBuf || bgEx !== ex) { bgBuf = T.pageBg(opt.Canvas, ex); bgEx = ex; }
    c.clear([3, 10, 28, 255]);
    opt.picture(c, 7600, bgBuf, W, H + ex, 0, 0, W, H + ex);
  }

  function madeBy(c) { var s = 'Made by bmwcodari.ro'; txt(c, s, 1570 - width(c, s, 17), 510, 17, T.MUT); }

  function pager(c, engine, pg, pages, key) {
    if (pages < 2) return;
    function b(x, label, on, to, k) {
      T.button(c, x, 488, 64, 30, label, 20, false, on ? T.RED : T.EDGE);
      if (on) c.target(x, 484, 64, 36, function () { engine[key] = to; }, k, 8);
    }
    b(690, '<', pg > 0, pg - 1, 'page:prev'); center(c, (pg + 1) + ' / ' + pages, 800, 510, 20, T.INK); b(846, '>', pg < pages - 1, pg + 1, 'page:next');
  }

  /* antetul comun: M CLUSTERS, CLUSTERS / SETTINGS / LOGS, STATUS */
  function drawTop(c, engine) {
    var cur = engine.ui.tab, s, col, x0 = 850, w = 720;
    page(c);
    T.mMark(c, 32, 40, 26); txt(c, 'M CLUSTERS', 94, 66, 28, T.INK);
    [['boards', 'CLUSTERS'], ['set', 'SETTINGS'], ['logs', 'LOGS']].forEach(function (t, i) {
      var x = 290 + i * 186, on = cur === t[0];
      if (on) T.slab(c, x, 30, 176, 50, 10, T.RED); else { T.slab(c, x, 30, 176, 50, 10, [10, 30, 64, 255]); T.slabEdge(c, x, 30, 176, 50, 10, 1.5, a(T.MB, 200)); }
      center(c, t[1], x + 88 + 5, 63, 23, T.INK);
      c.target(x - 4, 26, 196, 58, function () { engine.ui.tab = t[0]; if (t[0] === 'logs') engine.logMode = 'lag'; }, 'top:' + t[0], 10);
    });
    s = engine.status(); col = opt.levelColors[s.level];
    c.roundRect(x0, 14, w, 86, 14, T.GLASS); c.strokeRoundRect(x0, 14, w, 86, 14, s.level === 'err' ? 3 : 1, s.level === 'err' ? col : T.EDGE);
    c.roundRect(x0 + 12, 26, 6, 62, 3, col);
    txt(c, 'STATUS', x0 + 32, 36, 15, T.CYAN);
    txt(c, opt.clip(c, s.title, 25, w - 160, 'bold'), x0 + 32, 63, 25, s.level === 'err' ? col : T.INK);
    txt(c, opt.clip(c, s.detail, 17, w - 60, 'label'), x0 + 32, 88, 17, T.MUT, 'label');
    if (s.level === 'busy' && s.pct != null) { c.fillRect(x0 + 32, 94, w - 64, 4, T.EDGE); c.fillRect(x0 + 32, 94, Math.round((w - 64) * s.pct / 100), 4, col); }
    if (s.level === 'err' || s.level === 'warn') { txt(c, 'DETALII >', x0 + w - 22 - width(c, 'DETALII >', 15), 36, 15, col); c.target(x0, 14, w, 86, function () { engine.ui.tab = 'err'; }, 'top:err', 12); }
  }

  /* SETTINGS: setarile aplicatiei, cu - si + */
  function drawSettings(c, engine) {
    drawTop(c, engine);
    var st = engine.settingsObj, all = (st && st.schema) || [], PER = 16, list = all.filter(function (s) { return s.key !== 'shift_start' && s.key !== 'shift_stop'; }), hasShift = list.length < all.length;
    if (hasShift) list.unshift({ key: '__shift', type: 'shift' });
    list.unshift({ key: '__refresh', type: 'refresh' });
    var npg = Math.max(1, Math.ceil(list.length / PER)), pages = npg + (hasShift ? 1 : 0), pg = Math.max(0, Math.min(pages - 1, engine.setPage || 0));
    engine.setPage = pg;
    if (!list.length) txt(c, 'Setarile nu sunt disponibile aici.', 40, 200, 20, T.MUT, 'label');
    function step(s, dir) {
      if (s.type === 'bool') { st.set(s.key, !st.get(s.key)); return; }
      var v = s.type === 'choice' ? (s.options || []).map(function (o) { return o[0]; }) : (s.steps || []); if (!v.length) return;
      var i = v.indexOf(st.get(s.key)); st.set(s.key, v[((i < 0 ? 0 : i + dir) + v.length) % v.length]);
    }
    if (hasShift && pg === npg) { drawShiftSliders(c, st); pager(c, engine, pg, pages, 'setPage'); madeBy(c); return; }
    list.slice(pg * PER, pg * PER + PER).forEach(function (s, i) {
      var x = 30 + (i >= 8 ? 780 : 0), y = 108 + (i % 8) * 47, w = 760;
      T.panel(c, x, y, w, 43, 10, T.MB);
      if (s.type === 'refresh') {
        var busy = Date.now() - (engine.refreshAt || 0) < 2500;
        txt(c, 'Refresh clusters', x + 24, y + 28, 20, T.INK, 'label');
        T.button(c, x + w - 334, y + 3, 328, 37, busy ? 'REFRESHING...' : 'REFRESH', 20, busy);
        c.target(x, y, w, 43, function () { engine.refreshAll(); }, 'set:refresh', 8); return;
      }
      if (s.type === 'shift') {
        txt(c, 'Shift lights', x + 24, y + 28, 20, T.INK, 'label');
        txt(c, st.get('shift_start') + ' - ' + st.get('shift_stop') + ' rpm', x + w - 600, y + 28, 20, T.BLUE, 'label');
        T.button(c, x + w - 334, y + 3, 328, 37, 'REGLEAZA', 20, false);
        c.target(x, y, w, 43, function () { engine.setPage = npg; }, 'set:shift', 8); return;
      }
      txt(c, SETNAMES[s.key] || opt.clip(c, s.label, 20, 380, 'label'), x + 24, y + 28, 20, T.INK, 'label');
      function b(bx, label, dir) { T.button(c, bx, y + 3, 56, 37, label, 24, false); c.target(bx, y, 56, 43, function () { step(s, dir); }, 'set' + (dir < 0 ? '-' : '+') + ':' + s.key, 8); }
      b(x + w - 334, '-', -1); b(x + w - 62, '+', 1);
      center(c, opt.clip(c, String(st.display(s.key)).split(' (')[0], 20, 200, 'bold'), x + w - 170, y + 28, 20, T.BLUE);
    });
    pager(c, engine, pg, pages, 'setPage');
    madeBy(c);
  }

  /* doua slidere (start / stop), din 100 in 100 rpm: atingi bara pe valoarea dorita sau folosesti - / + */
  function drawShiftSliders(c, st) {
    var MIN = 1000, MAX = 7000, N = (MAX - MIN) / 100 + 1, X = 130, WD = 1340, cell = WD / N;
    [['shift_start', 'START SHIFT LIGHTS', 130, [255, 170, 40, 255]], ['shift_stop', 'STOP SHIFT LIGHTS', 290, T.RED]].forEach(function (r) {
      var key = r[0], y = r[2], v = +st.get(key) || 5000, lo = key === 'shift_stop' ? (+st.get('shift_start') || 5000) + 100 : MIN, hi = key === 'shift_start' ? MAX - 100 : MAX, i, k;
      function put(n) { st.set(key, Math.max(lo, Math.min(hi, n))); }
      T.panel(c, 30, y, 1540, 130, 12, r[3]);
      txt(c, r[1], 46, y + 32, 22, T.INK); center(c, v + ' rpm', 800, y + 34, 28, T.BLUE);
      for (i = 0; i < N; i++) {
        (function (n, i2) {
          var x = X + i2 * cell, sel = n === v;
          c.fillRect(Math.round(x), y + (sel ? 46 : 54), Math.max(2, Math.floor(cell) - 3), sel ? 48 : 32, (n < lo || n > hi) ? [24, 30, 46, 255] : (n <= v ? r[3] : [52, 66, 96, 255]));
          if (n >= lo && n <= hi) c.target(Math.round(x), y + 44, Math.ceil(cell), 56, function () { put(n); }, 'sl:' + key + ':' + n, 2);
        })(MIN + i * 100, i);
      }
      for (k = 1; k <= 7; k++) center(c, String(k * 1000), X + ((k * 1000 - MIN) / 100 + 0.5) * cell, y + 118, 16, T.MUT);
      [[46, '-', -100], [1494, '+', 100]].forEach(function (b) { T.button(c, b[0], y + 50, 60, 42, b[1], 26, false); c.target(b[0], y + 46, 60, 52, function () { put((+st.get(key) || 5000) + b[2]); }, 'sl' + b[1] + ':' + key, 8); });
    });
    txt(c, 'Intre start si stop luminile se aprind pe rand. Peste stop clipesc toate. Sub start nu se deseneaza.', 30, 448, 18, T.MUT, 'label');
  }

  /* detaliile unei erori: o singura poza */
  function drawError(c, engine) {
    drawTop(c, engine);
    c.roundRect(30, 112, 1540, 370, 12, [3, 8, 20, 240]); c.strokeRoundRect(30, 112, 1540, 370, 12, 1, T.EDGE);
    var lines = engine.errorLines(), i, ln, h;
    for (i = 0; i < lines.length && i < 15; i++) { ln = lines[i]; h = ln.indexOf('===') === 0; txt(c, opt.clip(c, h ? ln.slice(4) : ln, 19, 1500), 50, 142 + i * 24, 19, h ? T.AMBER : T.INK, h ? 'bold' : 'label'); }
    txt(c, 'Fotografiaza ecranul asta si trimite-mi poza.', 30, 510, 18, T.MUT, 'label');
    madeBy(c);
  }

  /* ecranul LOGURI / DIAGNOSTIC: pagini de text + butoanele LAG / CRASH / CITIRE DATE */
  function drawLogs(c, engine) {
    page(c);
    c.fillRect(0, 0, W, 56, [3, 9, 24, 245]); T.slab(c, 0, 56, 620, 3, 10, T.MB); T.slab(c, 620, 56, 380, 3, 10, T.MD); T.slab(c, 1000, 56, 640, 3, 10, T.MR);
    T.mMark(c, 30, 15, 26); txt(c, 'Logs / Dev', 92, 40, 30, T.INK);
    T.button(c, 1430, 8, 140, 42, '< Inapoi', 22, false); c.target(1430, 8, 140, 42, function () { engine.ui.tab = 'boards'; }, 'logs:back', 10);
    var st = engine.logState || {}, mode = engine.logMode || 'live', by = 68, bh = 48, bx = 30, gap = 10, x = bx;
    function btn(label, w, on, key, cb) {
      T.button(c, x, by, w, bh, label, 24, on, cb ? T.RED : T.EDGE);
      if (cb) c.target(x, by, w, bh, cb, key, 10);
      x += w + gap;
    }
    btn('LAG', 150, mode === 'lag', 'logs:lag', function () { engine.logMode = 'lag'; engine.logPage = 0; });
    btn('CRASH', 150, mode === 'crash', 'logs:crash', function () { engine.logMode = 'crash'; engine.logPage = 0; });
    btn('CITIRE DATE', 230, mode === 'data', 'logs:data', function () { engine.logMode = 'data'; engine.logPage = 0; });
    // paginare: 15 randuri pe pagina, text mare ca sa se citeasca din poza
    var PER = 15, lines = [], src = [], i;
    if (mode === 'crash') src = engine.crashLines(); else if (mode === 'data') src = engine.dataLines(); else src = engine.lagLines();
    src.forEach(function (s) { while (s.length > 118) { lines.push(s.slice(0, 118)); s = '   ' + s.slice(118); } lines.push(s); });
    var pages = Math.max(1, Math.ceil(lines.length / PER)), pg = Math.max(0, Math.min(pages - 1, engine.logPage || 0));
    engine.logPage = pg;
    if (pages > 1) {
      x = 1330;   // sagetile au mereu loc fix pe ecran
      btn('<', 80, false, 'logs:prev', pg > 0 ? function () { engine.logPage = pg - 1; } : null);
      btn('>', 80, false, 'logs:next', pg < pages - 1 ? function () { engine.logPage = pg + 1; } : null);
      txt(c, (pg + 1) + '/' + pages, x + 4, by + 32, 22, T.MUT);
    }
    var ry = by + bh + 22;
    var hint = mode === 'data' ? 'Check Control, km totali si km de la consum. Se actualizeaza singur.' : mode === 'drum' ? 'Conduci 10-15 minute, apoi faci poza la fiecare pagina (sageti). Raportul ramane salvat.' : mode === 'live' ? 'Se actualizeaza singur. INGHEATA opreste imaginea ca sa faci poza.' : mode === 'lag' ? 'Dupa un lag, fa o poza aici.' : mode === 'crash' ? 'Dupa o cadere, fa o poza aici.' : 'Fotografiaza paginile.';
    txt(c, st.status || hint, bx, ry, 18, T.MUT, 'label');
    var top = ry + 10, lh = 23, ln, hdr, hib, bad;
    c.roundRect(20, top, 1560, PER * lh + 10, 10, [3, 8, 20, 238]); c.strokeRoundRect(20, top, 1560, PER * lh + 10, 10, 1, T.EDGE);
    for (i = 0; i < PER; i++) {
      ln = lines[pg * PER + i]; if (ln == null) break;
      hdr = /^(===|>>> )/.test(ln); hib = /^(=== HIBRID|HIB )/.test(ln); bad = /^(VERDICT|!!!|CADERE|jurnal:)/.test(ln);
      txt(c, ln, 34, top + 19 + i * lh, 20, bad ? T.RED : (hib ? T.BLUE : (hdr ? T.AMBER : T.INK)), 'label');
    }
  }

  /* prima pornire: clientul confirma fiecare setare (atinge valoarea sau o schimba), apoi Salveaza */
  function drawSetup(c, engine) {
    drawTop(c, engine);
    var st = engine.settingsObj, ok = engine.setupOk, left = 0;
    if (!st) { txt(c, 'Setarile nu sunt disponibile aici.', 40, 200, 20, T.MUT, 'label'); return; }
    txt(c, 'Prima configurare: alege sau confirma fiecare valoare (atingi valoarea daca e deja buna). Se salveaza o singura data.', 30, 132, 20, T.AMBER);
    function done(k) { ok[k] = true; engine.setupRev++; }
    function step(s, dir) {
      var v = s.type === 'choice' ? (s.options || []).map(function (o) { return o[0]; }) : (s.steps || []); if (!v.length) return;
      var i = v.indexOf(st.get(s.key)), j = (i < 0 ? 0 : i + dir);
      j = s.type === 'number' ? Math.max(0, Math.min(v.length - 1, j)) : (j + v.length) % v.length;
      st.set(s.key, v[j]); done(s.key);
    }
    SETUP_ITEMS.forEach(function (it, i) {
      var s = (st.schema || []).filter(function (q) { return q.key === it[0]; })[0]; if (!s) return;
      if (!ok[s.key]) left++;
      var x = 30 + (i % 2) * 780, y = 148 + ((i / 2) | 0) * 92, w = 760;
      T.panel(c, x, y, w, 82, 12, ok[s.key] ? T.LEVEL.ok : T.MB);
      txt(c, it[1], x + 26, y + 36, 22, T.INK);
      txt(c, ok[s.key] ? 'confirmat' : 'de confirmat', x + 26, y + 64, 17, ok[s.key] ? T.LEVEL.ok : T.MUT, 'label');
      function box(bx, bw, label, on, run, key) { T.button(c, bx, y + 16, bw, 50, label, 22, on); c.target(bx, y + 8, bw, 66, run, key, 8); }
      if (s.key === 'vehicle_traction') {
        [['2WD', 'RWD / 2WD'], ['4WD', 'AWD / 4WD']].forEach(function (o, n) { box(x + w - 420 + n * 206, 196, o[1], !!ok[s.key] && st.get(s.key) === o[0], function () { st.set(s.key, o[0]); done(s.key); }, 'setup:' + o[0]); });
        return;
      }
      box(x + w - 420, 70, '-', false, function () { step(s, -1); }, 'setup-:' + s.key);
      var val = s.type === 'number' ? st.get(s.key) + ' rpm' : String(st.display(s.key)).split(' (')[0];
      box(x + w - 340, 250, opt.clip(c, val, 22, 230, 'bold'), false, function () { done(s.key); }, 'setup=:' + s.key);
      box(x + w - 80, 70, '+', false, function () { step(s, 1); }, 'setup+:' + s.key);
    });
    if (left) { c.strokeRoundRect(500, 436, 600, 50, 10, 1, T.EDGE); center(c, 'Mai ai ' + left + ' de confirmat', 800, 469, 22, T.MUT); }
    else { c.roundRect(500, 436, 600, 50, 10, T.RED); center(c, 'SALVEAZA SI ALEGE BORDUL', 800, 469, 24, T.WHITE); c.target(500, 428, 600, 66, function () { engine.finishSetup(); }, 'setup:save', 8); }
  }

  return { drawTop: drawTop, drawSettings: drawSettings, drawError: drawError, drawLogs: drawLogs, drawSetup: drawSetup };
};
