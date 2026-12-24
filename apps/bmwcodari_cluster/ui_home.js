'use strict';
/* ui_home.js - ecranul principal de pe unitate (1600x520): fundal bmwcodari.ro, poza masinii (car.png din datele
   aplicatiei, daca exista), CLUSTER STATUS, un rand cu previzualizarile bordurilor si butoanele de jos. Node 8.16.2. */
var zlib = require('zlib');

var W = 1600, H = 520, PER = 3;
var BOX = { x: 752, y: 101, w: 830, h: 264 };      // chenarul listei din mockup: randul nu iese din el
var GAP = 14, CW = 247, CH = 93;                    // previzualizare 8:3
var PAD = 24;                                       // spatiul din stanga/dreapta textului intr-un buton
var CAR = { x: 182, y: 166, w: 320, h: 170 };          // locul pozei: in banda oblica din fundal, deasupra textului "M CLUSTERS"
var INK = [244, 246, 247, 255], MUT = [148, 163, 190, 255], CYAN = [0, 190, 255, 255], RED = [214, 45, 20, 255],
    GLASS = [5, 12, 30, 205], DARK = [0, 0, 0, 255], EDGE = [110, 140, 190, 90], WHITE = [255, 255, 255, 255];

/* PNG pe 8 biti, RGB sau RGBA, neintretesut -> { w, h, d: RGBA } */
function decodePng(b) {
  if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47) throw new Error('nu e PNG');
  var w = b.readUInt32BE(16), h = b.readUInt32BE(20), type = b[25];
  if (b[24] !== 8 || (type !== 2 && type !== 6) || b[28] !== 0) throw new Error('PNG: doar RGB/RGBA pe 8 biti');
  if (!(w > 0 && h > 0 && w * h <= 4096 * 2160)) throw new Error('PNG prea mare: ' + w + 'x' + h);
  var parts = [];
  for (var p = 8; p + 12 <= b.length;) { var n = b.readUInt32BE(p); if (b.toString('ascii', p + 4, p + 8) === 'IDAT') parts.push(b.slice(p + 8, p + 8 + n)); p += n + 12; }
  var raw = zlib.inflateSync(Buffer.concat(parts)), bpp = type === 6 ? 4 : 3, row = w * bpp;
  if (raw.length < (row + 1) * h) throw new Error('PNG incomplet');
  var cur = new Uint8Array(row), prev = new Uint8Array(row), out = new Uint8Array(w * h * 4);
  for (var y = 0; y < h; y++) {
    var s = y * (row + 1), f = raw[s++];
    for (var i = 0; i < row; i++) {
      var x = raw[s + i], a = i >= bpp ? cur[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      if (f === 1) x += a; else if (f === 2) x += up; else if (f === 3) x += (a + up) >> 1;
      else if (f === 4) { var pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); x += (pa <= pb && pa <= pc) ? a : (pb <= pc ? up : c); }
      cur[i] = x;
    }
    for (var k = 0, o = y * w * 4; k < w; k++, o += 4) { out[o] = cur[k * bpp]; out[o + 1] = cur[k * bpp + 1]; out[o + 2] = cur[k * bpp + 2]; out[o + 3] = bpp === 4 ? cur[k * bpp + 3] : 255; }
    var t = prev; prev = cur; cur = t;
  }
  return { w: w, h: h, d: out };
}

module.exports = function (opt) {
  var log = opt.log || function () {};
  var bg = null, shown = null, stamp = null;

  /* fundalul cu poza masinii deja compusa: o singura imagine opaca, refacuta doar cand car.png se schimba.
     Poza (si locul tinut cand lipseste) o deseneaza motorul, la fel ca stratul "Poza masinii" din Configurator. */
  function background(engine) {
    var st = engine.loadCarPhoto();
    if (shown && st === stamp) return shown;
    stamp = st;
    try {
      if (bg === null) bg = decodePng(Buffer.from(require('./home_bg.js'), 'base64'));
      var d = new Uint8Array(bg.d), cv = new opt.Canvas(CAR.w, CAR.h), y, o, row = CAR.w * 4;
      for (y = 0; y < CAR.h; y++) { o = ((CAR.y + y) * W + CAR.x) * 4; cv.d.set(d.subarray(o, o + row), y * row); }
      engine.drawCarPhoto(cv, 0, 0, CAR.w, CAR.h);
      for (y = 0; y < CAR.h; y++) d.set(cv.d.subarray(y * row, (y + 1) * row), ((CAR.y + y) * W + CAR.x) * 4);
      shown = d;
    } catch (e) { log('fundal: ' + (e && e.message || e)); shown = null; }
    return shown;
  }

  function txt(c, s, x, y, sz, col, font) { c.text(s, x, y, sz, col, { font: font || 'bold', literal: true }); }
  function width(c, s, sz) { return c.textWidth(s, sz, { font: 'bold', literal: true }); }
  function center(c, s, cx, y, sz, col) { txt(c, s, Math.round(cx - width(c, s, sz) / 2), y, sz, col); }

  function status(c, engine) {
    var s = engine.status(), col = opt.levelColors[s.level], x = BOX.x, y = 16, w = BOX.w, h = 80;
    c.roundRect(x, y, w, h, 16, GLASS); c.strokeRoundRect(x, y, w, h, 16, s.level === 'err' ? 3 : 1, s.level === 'err' ? col : EDGE);
    c.roundRect(x + 14, y + 14, 6, h - 28, 3, col);
    txt(c, 'CLUSTER STATUS', x + 34, y + 27, 16, CYAN);
    var more = s.level === 'err' || s.level === 'warn';
    txt(c, opt.clip(c, s.title, 28, w - 60, 'bold'), x + 34, y + 55, 28, s.level === 'err' ? col : INK);
    txt(c, opt.clip(c, s.detail, 16, w - 60), x + 34, y + 73, 16, MUT, 'label');
    if (s.level === 'busy' && s.pct != null) { c.fillRect(x + 34, y + h - 4, w - 68, 3, EDGE); c.fillRect(x + 34, y + h - 4, Math.round((w - 68) * s.pct / 100), 3, col); }
    if (more) { txt(c, 'DETALII >', x + w - 24 - width(c, 'DETALII >', 16), y + 27, 16, col); c.target(x, y, w, h, function () { engine.ui.tab = 'err'; }, 'top:err', 16); }
  }

  /* un bord: doar previzualizarea si numele sub ea; b = null -> OFF (bordul din fabrica) */
  function card(c, engine, b, x, y) {
    var active = b ? b.id === engine.selectedId : !engine.selectedId, w = CW, h = CH;
    if (b) {
      var buf = engine.thumbOf(b);
      if (buf) opt.picture(c, 7100 + engine.boards.indexOf(b), buf, 480, 180, x, y, w, h);
      else { c.fillRect(x, y, w, h, DARK); center(c, '...', x + w / 2, y + h / 2 + 6, 22, MUT); }
      var s = active ? engine.status() : null;
      if (s && s.level === 'busy') c.fillRect(x, y + h - 4, Math.round(w * (s.pct || 5) / 100), 4, opt.levelColors.busy);
      if (engine.motor && (b.engine || 'petrol') === engine.motor) txt(c, 'RECOMANDAT', x, y - 8, 13, CYAN);
    } else {
      c.fillRect(x, y, w, h, DARK);
      var mx = x + w / 2, my = y + h / 2 + 3; c.arc(mx, my, 18, 23, -60, 240, active ? RED : MUT); c.line(mx, my - 29, mx, my - 6, 5, active ? RED : MUT);
    }
    c.strokeRoundRect(x, y, w, h, 2, active ? 3 : 1, active ? RED : EDGE);
    center(c, opt.clip(c, b ? (b.name || b.id) : 'OFF', 18, w, 'bold'), x + w / 2, y + h + 26, 18, active ? WHITE : MUT);
    c.target(x, y, w, h + 34, function () { engine.setSelected(b ? b.id : null); }, 'board:' + (b ? b.id : 'OFF'), 4);
  }

  /* sageata simpla, fara caseta; zona de atingere e mai mare decat desenul */
  function arrow(c, cx, cy, dir, run, key) {
    c.line(cx - 6 * dir, cy - 14, cx + 6 * dir, cy, 3, INK); c.line(cx + 6 * dir, cy, cx - 6 * dir, cy + 14, 3, INK);
    c.target(cx - 18, cy - 46, 36, 92, run, key, 6);
  }

  /* butoanele de jos: text simplu in chenar subtire; cel activ are chenarul rosu */
  function button(c, x, label, on, run, key) {
    var w = width(c, label, 24) + 2 * PAD;
    c.strokeRoundRect(x, 446, w, 52, 6, on ? 3 : 1, on ? RED : EDGE);
    center(c, label, x + w / 2, 481, 24, on ? WHITE : INK);
    c.target(x, 444, w, 58, run, key, 6);
    return x + w;
  }

  return function draw(c, engine) {
    var d = background(engine);
    c.clear([3, 14, 36, 255]);
    if (d) opt.picture(c, 7500, d, W, H, 0, 0, W, H);
    status(c, engine);

    var items = [null].concat(engine.boards || []), pages = Math.max(1, Math.ceil(items.length / PER));
    var pg = Math.max(0, Math.min(pages - 1, engine.boardPage || 0));
    engine.boardPage = pg;
    var y = BOX.y + 74;
    if (pg > 0) arrow(c, BOX.x + 10, y + CH / 2, -1, function () { engine.boardPage = pg - 1; }, 'page:prev');
    items.slice(pg * PER, pg * PER + PER).forEach(function (b, i) { card(c, engine, b, BOX.x + 30 + i * (CW + GAP), y); });
    if (pages > 1) arrow(c, BOX.x + BOX.w - 10, y + CH / 2, 1, function () { engine.boardPage = (pg + 1) % pages; }, 'page:next');
    var page = 'Page ' + (pg + 1) + '/' + pages;
    txt(c, page, BOX.x + BOX.w - width(c, page, 22), 390, 22, INK);
    if (!(engine.boards || []).length) txt(c, 'Niciun bord inca. Trimite din Configurator (buton UPDATE).', BOX.x, 350, 18, [255, 180, 70, 255], 'label');

    var fresh = Date.now() - (engine.refreshAt || 0) < 2500;
    // de la dreapta la stanga: ultimul buton se termina la marginea chenarului
    var list = [['DESIGNS', true, function () { engine.ui.tab = 'boards'; }, 'top:boards'],
                ['OPTIONS', false, function () { engine.ui.tab = 'set'; }, 'top:set'],
                ['LOGS', false, function () { engine.ui.tab = 'logs'; engine.logMode = 'live'; }, 'top:logs'],
                [fresh ? 'REFRESHING...' : 'REFRESH CLUSTER', fresh, function () { engine.refreshAll(); }, 'refresh']];
    var GB = 18, total = list.reduce(function (t, q) { return t + width(c, q[0], 24) + 2 * PAD; }, GB * (list.length - 1));
    var x = BOX.x + BOX.w - total;
    list.forEach(function (q) { x = button(c, x, q[0], q[1], q[2], q[3]) + GB; });
  };
};
module.exports.decodePng = decodePng;   // pentru teste
