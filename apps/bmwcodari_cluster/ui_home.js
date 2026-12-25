'use strict';
/* ui_home.js - ecranul principal de pe unitate (1600x520): fundal bmwcodari.ro, poza masinii (car.png din datele
   aplicatiei, daca exista), CLUSTER STATUS, un rand cu previzualizarile bordurilor; butoanele de jos sunt in fundal. Node 8.16.2. */
var zlib = require('zlib');

var W = 1600, H = 520, PER = 3;
var BOX = { x: 752, y: 101, w: 830, h: 264 };      // chenarul listei din mockup: randul nu iese din el
var GAP = 14, CW = 247, CH = 93;                    // previzualizare 8:3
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
  var bg = null, btns = null, btnsY = 0, shown = null, stamp = null;

  /* fundalul cu butoanele si poza masinii deja compuse: o singura imagine opaca, refacuta doar cand se schimba
     car.png sau inaltimea. ex = pixeli pe care ecranul ii are sub cei 520 ai aplicatiei (c.extra): fundalul se intinde
     pana jos, butoanele coboara cu el, iar poza (neintinsa) coboara la jumatate. Poza (si locul tinut cand lipseste)
     o deseneaza motorul, la fel ca stratul "Poza masinii" din Configurator. */
  function background(engine, ex) {
    var st = engine.loadCarPhoto() + '/' + ex;
    if (shown && st === stamp) return shown;
    stamp = st;
    try {
      if (bg === null) { var src = require('./home_bg.js'); bg = decodePng(Buffer.from(src.bg, 'base64')); btns = decodePng(Buffer.from(src.buttons, 'base64')); btnsY = src.buttonsY; }
      var h = H + ex, d = new Uint8Array(W * h * 4), x, y, o, t, row = W * 4;
      for (y = 0; y < h; y++) { o = Math.floor(y * H / h) * row; d.set(bg.d.subarray(o, o + row), y * row); }
      for (y = 0; y < btns.h; y++) for (x = 0; x < W; x++) {
        o = (y * W + x) * 4; if (!btns.d[o + 3]) continue;
        t = ((btnsY + ex + y) * W + x) * 4; if (t >= d.length) continue;
        d[t] = btns.d[o]; d[t + 1] = btns.d[o + 1]; d[t + 2] = btns.d[o + 2];
      }
      var cv = new opt.Canvas(CAR.w, CAR.h), cy = CAR.y + (ex >> 1), cr = CAR.w * 4;
      for (y = 0; y < CAR.h; y++) { o = ((cy + y) * W + CAR.x) * 4; cv.d.set(d.subarray(o, o + cr), y * cr); }
      engine.drawCarPhoto(cv, 0, 0, CAR.w, CAR.h);
      for (y = 0; y < CAR.h; y++) d.set(cv.d.subarray(y * cr, (y + 1) * cr), ((cy + y) * W + CAR.x) * 4);
      shown = d;
    } catch (e) { log('fundal: ' + (e && e.message || e)); shown = null; }
    return shown;
  }

  function txt(c, s, x, y, sz, col, font) { c.text(s, x, y, sz, col, { font: font || 'bold', literal: true }); }
  function width(c, s, sz) { return c.textWidth(s, sz, { font: 'bold', literal: true }); }
  function center(c, s, cx, y, sz, col) { txt(c, s, Math.round(cx - width(c, s, sz) / 2), y, sz, col); }

  function status(c, engine, dy) {
    var s = engine.status(), col = opt.levelColors[s.level], x = BOX.x, y = 16 + dy, w = BOX.w, h = 80;
    c.roundRect(x, y, w, h, 16, GLASS); c.strokeRoundRect(x, y, w, h, 16, s.level === 'err' ? 3 : 1, s.level === 'err' ? col : EDGE);
    c.roundRect(x + 14, y + 14, 6, h - 28, 3, col);
    txt(c, 'CLUSTER STATUS', x + 34, y + 27, 16, CYAN);
    var more = s.level === 'err' || s.level === 'warn';
    txt(c, opt.clip(c, s.title, 28, w - 60, 'bold'), x + 34, y + 55, 28, s.level === 'err' ? col : INK);
    txt(c, opt.clip(c, s.detail, 16, w - 60), x + 34, y + 73, 16, MUT, 'label');
    if (s.level === 'busy' && s.pct != null) { c.fillRect(x + 34, y + h - 4, w - 68, 3, EDGE); c.fillRect(x + 34, y + h - 4, Math.round((w - 68) * s.pct / 100), 3, col); }
    if (more) { txt(c, 'DETALII >', x + w - 24 - width(c, 'DETALII >', 16), y + 27, 16, col); if (!menuOpen) c.target(x, y, w, h, function () { engine.ui.tab = 'err'; }, 'top:err', 16); }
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
      var vl = engine.variantList ? engine.variantList(b) : [];
      if (engine.motor && (vl.length ? vl.indexOf(engine.motor) >= 0 : (b.engine || 'petrol') === engine.motor)) txt(c, 'RECOMANDAT', x, y - 8, 13, CYAN);
      if (vl.length > 1 && active) { var vn = VNAME[engine.variantNow(b)] || ''; txt(c, vn, x + w - width(c, vn, 13) - 6, y + 16, 13, CYAN); }
    } else {
      c.fillRect(x, y, w, h, DARK);
      var mx = x + w / 2, my = y + h / 2 + 3; c.arc(mx, my, 18, 23, -60, 240, active ? RED : MUT); c.line(mx, my - 29, mx, my - 6, 5, active ? RED : MUT);
    }
    c.strokeRoundRect(x, y, w, h, 2, active ? 3 : 1, active ? RED : EDGE);
    center(c, opt.clip(c, b ? (b.name || b.id) : 'OFF', 18, w, 'bold'), x + w / 2, y + h + 26, 18, active ? WHITE : MUT);
    if (!engine.variantMenu) c.target(x, y, w, h + 34, function () { if (b && engine.pickBoard) engine.pickBoard(b); else engine.setSelected(b ? b.id : null); }, 'board:' + (b ? b.id : 'OFF'), 4);
  }

  var menuOpen = false;
  var VNAME = { petrol: 'BENZINA', diesel: 'DIESEL', hybrid: 'HIBRID' };
  /* mini-meniu cu motorizarile bordului: motorul masinii primul, cu OPTIMAL */
  function variantMenu(c, engine, dy) {
    var b = null, i, list = engine.boards || []; for (i = 0; i < list.length; i++) if (list[i].id === engine.variantMenu) b = list[i];
    if (!b) { engine.variantMenu = null; return; }
    var vs = engine.variantList(b), cur = engine.variantNow(b), active = b.id === engine.selectedId;
    var bw = 520, rh = 56, n = vs.length + 1 + (active ? 1 : 0), bh = 74 + n * (rh + 10), bx = BOX.x + (BOX.w - bw) / 2, by = Math.max(8, Math.min(H - bh - 8, 100 + dy));
    c.fillRect(0, 0, W, H, [0, 0, 0, 170]); c.target(0, 0, W, H, function () { engine.variantMenu = null; engine.setupRev++; }, 'vmenu:bg', 2);
    c.roundRect(bx, by, bw, bh, 16, [8, 16, 36, 245]); c.strokeRoundRect(bx, by, bw, bh, 16, 2, EDGE);
    txt(c, opt.clip(c, (b.name || b.id), 22, bw - 40, 'bold'), bx + 24, by + 34, 22, WHITE);
    txt(c, 'Alege motorizarea', bx + 24, by + 56, 15, MUT, 'label');
    var y = by + 70;
    function row(label, sub, on, best, run, key) {
      c.roundRect(bx + 20, y, bw - 40, rh, 10, on ? RED : [20, 32, 60, 255]); if (!on) c.strokeRoundRect(bx + 20, y, bw - 40, rh, 10, 1, best ? CYAN : EDGE);
      txt(c, label, bx + 40, y + 35, 24, WHITE);
      if (sub) txt(c, sub, bx + bw - 40 - width(c, sub, 16), y + 34, 16, best ? CYAN : MUT);
      c.target(bx + 20, y, bw - 40, rh, run, key, 8); y += rh + 10;
    }
    vs.forEach(function (v, k) { row(VNAME[v] || v, (k === 0 && engine.motor === v ? 'OPTIMAL' : '') + (v === cur && active ? (k === 0 && engine.motor === v ? '  ·  ACTIV' : 'ACTIV') : ''), v === cur && active, k === 0 && engine.motor === v, function () { engine.setSelected(b.id, v); }, 'vmenu:' + v); });
    if (active) row('OFF (opreste bordul)', '', false, false, function () { engine.variantMenu = null; engine.setSelected(b.id); }, 'vmenu:off');
    row('Anuleaza', '', false, false, function () { engine.variantMenu = null; engine.setupRev++; }, 'vmenu:cancel');
  }

  /* sageata simpla, fara caseta; zona de atingere e mai mare decat desenul */
  function arrow(c, cx, cy, dir, run, key) {
    c.line(cx - 6 * dir, cy - 14, cx + 6 * dir, cy, 3, INK); c.line(cx + 6 * dir, cy, cx - 6 * dir, cy + 14, 3, INK);
    if (!menuOpen) c.target(cx - 18, cy - 46, 36, 92, run, key, 6);
  }

  return function draw(c, engine) {
    var ex = c.extra || 0, dy = ex >> 1;   // ex: cat are ecranul sub pagina aplicatiei (0 in aspectul standard)
    menuOpen = !!(engine.variantMenu && engine.variantList);
    var d = background(engine, ex);
    c.clear([3, 14, 36, 255]);
    if (d) opt.picture(c, 7500, d, W, H + ex, 0, 0, W, H + ex);
    status(c, engine, dy);

    var items = [null].concat(engine.boards || []), pages = Math.max(1, Math.ceil(items.length / PER));
    var pg = Math.max(0, Math.min(pages - 1, engine.boardPage || 0));
    engine.boardPage = pg;
    var y = BOX.y + 74 + dy;
    if (pg > 0) arrow(c, BOX.x + 10, y + CH / 2, -1, function () { engine.boardPage = pg - 1; }, 'page:prev');
    items.slice(pg * PER, pg * PER + PER).forEach(function (b, i) { card(c, engine, b, BOX.x + 30 + i * (CW + GAP), y); });
    if (pages > 1) arrow(c, BOX.x + BOX.w - 10, y + CH / 2, 1, function () { engine.boardPage = (pg + 1) % pages; }, 'page:next');
    var page = 'Page ' + (pg + 1) + '/' + pages;
    txt(c, page, BOX.x + BOX.w - width(c, page, 22), 390 + dy, 22, INK);
    if (!(engine.boards || []).length) txt(c, 'Niciun bord inca. Trimite din Configurator (buton UPDATE).', BOX.x, 350 + dy, 18, [255, 180, 70, 255], 'label');

    if (engine.variantMenu && engine.variantList) { variantMenu(c, engine, dy); return; }
    // butoanele sunt desenate in fundal (home_bg.js): aici doar zonele de atingere
    c.target(666, 430 + ex, 248, 76, function () { engine.ui.tab = 'boards'; }, 'top:boards', 6);
    c.target(995, 430 + ex, 249, 76, function () { engine.ui.tab = 'set'; }, 'top:set', 6);
    c.target(1312, 430 + ex, 250, 76, function () { engine.ui.tab = 'logs'; engine.logMode = 'lag'; }, 'top:logs', 6);
  };
};
module.exports.decodePng = decodePng;   // pentru teste
