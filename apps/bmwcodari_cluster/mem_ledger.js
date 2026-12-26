'use strict';
/* mem_ledger.js - unde se duce memoria APLICATIEI noastre (nu a sistemului): registru pe componente, trend (scurgere?),
   costul fiecarui bord si profilul masinii. Doar citeste numere; fara VIN sau date personale. Node 8.16.2 (ES5). */
var fs = require('fs');

module.exports = function (o) {
  var L = {}, ring = [], costs = {}, cur = null, SAMPLE_MS = 30000, lastAt = 0, MB = 1048576;
  try { costs = JSON.parse(fs.readFileSync(o.costFile, 'utf8')) || {}; } catch (e) { costs = {}; }
  function mb(x) { return Math.round(x / MB); }
  function bytesOf(map) { var n = 0, k, v; for (k in map) { v = map[k]; if (v && v.length) n += v.length * (v.BYTES_PER_ELEMENT || 1); } return n; }

  /* o.parts() -> { thumbs:bytes, ui:bytes, img:MB (cache imagini decodate), gpu:bytes (asseturi trimise la cluster-render) } */
  function parts(mu) {
    var p = {}, known = 0, native;
    try { p = o.parts() || {}; } catch (e) { p = {}; }
    p.img = (p.img || 0) * MB;
    known = (p.thumbs || 0) + (p.ui || 0) + p.img;
    native = Math.max(0, mu.rss - mu.heapTotal - (mu.external || 0));
    return { thumbs: p.thumbs || 0, ui: p.ui || 0, img: p.img, gpu: p.gpu || 0, other: Math.max(0, (mu.external || 0) - known), native: native, heap: mu.heapUsed, heapFree: Math.max(0, mu.heapTotal - mu.heapUsed), rss: mu.rss };
  }
  /* o data la 30 s: punct pentru trend */
  L.tick = function (now, mu, state) {
    if (now - lastAt < SAMPLE_MS) return;
    lastAt = now;
    ring.push({ t: now, rss: mu.rss, heap: mu.heapUsed, ext: mu.external || 0, st: state || '' });
    if (ring.length > 90) ring.shift();
    if (cur && !cur.done && now - cur.at > (o.settleMs || 90000) && state === 'ok') {   // bordul s-a asezat: ii masuram costul
      cur.done = true;
      if (cur.base != null) { var k = cur.key, c = Math.round((mu.rss - cur.base) / MB); costs[k] = { mb: c, rss: mb(mu.rss), at: new Date(now).toISOString().slice(0, 10) };
        try { fs.writeFileSync(o.costFile, JSON.stringify(costs)); } catch (e) {} }
    }
  };
  /* s-a ales un bord (key = id/varianta); base = rss inainte, doar daca veneam din OFF (altfel costul nu se poate separa) */
  L.board = function (key, rss, fromOff, now) { cur = key ? { key: key, base: fromOff ? rss : null, at: now, done: false } : null; };
  /* panta in MB/10 min pe ultimele minute cu acelasi bord; null daca nu avem destule puncte */
  L.trend = function () {
    var r = ring.filter(function (x) { return x.st === 'ok'; });
    if (r.length < 6) return null;
    var a = r[Math.max(0, r.length - 20)], b = r[r.length - 1], dt = (b.t - a.t) / 60000;
    if (dt < 2) return null;
    return { slope: (b.rss - a.rss) / MB / dt * 10, minutes: Math.round(dt), from: mb(a.rss), to: mb(b.rss), heap: (b.heap - a.heap) / MB / dt * 10, ext: (b.ext - a.ext) / MB / dt * 10 };
  };
  L.compact = function (mu) { var p = parts(mu); return 'led=img' + mb(p.img) + ' th' + mb(p.thumbs) + ' ui' + mb(p.ui) + ' oth' + mb(p.other) + ' heap' + mb(p.heap) + ' nat' + mb(p.native); };
  L.profile = function () { return o.profile ? o.profile() : ''; };
  L.lines = function (mu, cg) {
    var p = parts(mu), out = [], t = L.trend(), k, rows = [];
    out.push('=== MEMORIA APLICATIEI: ' + mb(p.rss) + 'MB = JavaScript ' + mb(p.heap) + ' (+' + mb(p.heapFree) + ' liber in heap) + buffere ' + mb(mu.external || 0) + ' + nativ/cod ' + mb(p.native));
    out.push('  buffere: imagini bord=' + mb(p.img) + ' | miniaturi=' + mb(p.thumbs) + ' | ecran aplicatie=' + mb(p.ui) + ' | alte (canvas, arhive)=' + mb(p.other) + '  ||  trimis la placa video (in alt proces)=' + mb(p.gpu) + 'MB');
    if (t) out.push('  TREND: ' + (t.slope >= 0 ? '+' : '') + t.slope.toFixed(1) + 'MB/10min in ultimele ' + t.minutes + ' min (' + t.from + ' -> ' + t.to + 'MB; heap ' + (t.heap >= 0 ? '+' : '') + t.heap.toFixed(1) + ', buffere ' + (t.ext >= 0 ? '+' : '') + t.ext.toFixed(1) + ') ' + (t.slope > 8 ? '!!! CRESTE: posibila scurgere' : t.slope > 3 ? 'creste usor' : 'stabil'));
    else out.push('  TREND: prea putine masuratori cu bordul asezat (30 s intre ele; are nevoie de ~3 min)');
    if (cg && cg.limit) { var head = cg.limit - cg.used; out.push('  loc ramas in limita aplicatiilor: ' + head + 'MB' + (cur && costs[cur.key] ? ' | bordul curent costa de obicei +' + costs[cur.key].mb + 'MB' : '')); }
    for (k in costs) rows.push([k, costs[k].mb]);
    rows.sort(function (a, b) { return b[1] - a[1]; });
    if (rows.length) out.push('  cost bord (memorie in plus fata de OFF): ' + rows.slice(0, 6).map(function (r) { return r[0] + ' +' + r[1] + 'MB'; }).join(' | '));
    return out;
  };
  L.costs = function () { return costs; };
  L._ring = ring;
  return L;
};
