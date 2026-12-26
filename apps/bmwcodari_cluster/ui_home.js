'use strict';
/* ui_home.js - ecranul principal de pe unitate (1600x520), tema "M Clusters" (Showroom): poza masinii mare cu lumina in stanga,
   titlul, butoanele CLUSTERS / SETTINGS / LOGS jos, iar in dreapta statusul si lista bordurilor (miniatura + nume).
   Fundalul se deseneaza o singura data (cache), nu mai e nicio imagine inclusa. Node 8.16.2 (doar ES5). */
var T = require('./ui_theme.js');

var W = T.W, H = T.H, PER = 3;
var CW = 224, CH = 84, GAP = 12;                              // miniatura 8:3
var LIST = { x: 820, y: 112, w: 740, h: 296 }, ROW0 = 116;     // lista bordurilor
var STATUS = { x: 820, y: 14, w: 740, h: 86 };
var BTN_Y = 436, BTN_H = 64;
var BTNS = [{ x: 44, w: 214, label: 'CLUSTERS', tab: 'boards' }, { x: 278, w: 214, label: 'SETTINGS', tab: 'set' }, { x: 512, w: 214, label: 'LOGS', tab: 'logs' }];
var VNAME = { petrol: 'PETROL', diesel: 'DIESEL', hybrid: 'HYBRID' };
var txt = T.txt, width = T.width, center = T.center, a = T.a;

module.exports = function (opt) {
  var shown = null, stamp = null, menuOpen = false;

  /* fundalul cu masina, titlul si butoanele, deja compuse: o singura imagine opaca, refacuta doar cand se schimba
     poza masinii sau inaltimea (ex = pixeli pe care ecranul ii are sub cei 520 ai aplicatiei: jos coboara butoanele, masina la jumatate) */
  function background(engine, ex) {
    var st = engine.loadCarPhoto() + '/' + ex;
    if (shown && st === stamp) return shown;
    stamp = st;
    try {
      var c = new opt.Canvas(W, H + ex), h = H + ex, dy = ex >> 1, i, b;
      c.gradientRect(0, 0, W, h, [[0, [3, 10, 28, 255]], [1, [1, 4, 12, 255]]]);
      T.glow(c, 400, 250 + dy, 520, 220, T.MB, 52); T.glow(c, 120, 60, 260, 120, T.MR, 46);
      T.slab(c, 760, 0, 14, h, -90, a(T.MR, 200)); T.slab(c, 782, 0, 8, h, -90, a(T.MB, 200));     // despartitor oblic
      c.convex([[778, 0], [W, 0], [W, h], [688, h]], [2, 7, 20, 150]);
      engine.drawCarPhoto(c, 40, 120 + dy, 700, 250);
      c.fillRect(70, 372 + dy, 640, 2, a(T.WHITE, 36));
      T.mMark(c, 52, 34, 30);
      txt(c, 'M CLUSTERS', 120, 70, 58, T.INK);
      txt(c, 'BMWCODARI.RO', 122, 100, 24, T.CYAN);
      for (i = 0; i < BTNS.length; i++) {
        b = BTNS[i];
        T.slab(c, b.x, BTN_Y + ex, b.w, BTN_H, 12, [10, 38, 78, 255]); T.slab(c, b.x, BTN_Y + ex, b.w, 4, 12, T.MB); T.slabEdge(c, b.x, BTN_Y + ex, b.w, BTN_H, 12, 1.5, a(T.MB, 200));
        center(c, b.label, b.x + b.w / 2 + 6, BTN_Y + ex + BTN_H / 2 + 10, 30, T.WHITE);
      }
      shown = c.d;
    } catch (e) { if (opt.log) opt.log('fundal: ' + (e && e.message || e)); shown = null; }
    return shown;
  }

  function status(c, engine, dy) {
    var s = engine.status(), col = opt.levelColors[s.level], x = STATUS.x, y = STATUS.y + dy, w = STATUS.w, h = STATUS.h, more = s.level === 'err' || s.level === 'warn';
    c.roundRect(x, y, w, h, 14, T.GLASS); c.strokeRoundRect(x, y, w, h, 14, s.level === 'err' ? 3 : 1, s.level === 'err' ? col : T.EDGE);
    c.roundRect(x + 12, y + 12, 6, h - 24, 3, col);
    txt(c, 'CLUSTER STATUS', x + 32, y + 26, 15, T.CYAN);
    txt(c, opt.clip(c, s.title, 26, w - 160, 'bold'), x + 32, y + 53, 26, s.level === 'err' ? col : T.INK);
    txt(c, opt.clip(c, s.detail, 15, w - 60, 'label'), x + 32, y + h - 12, 15, T.MUT, 'label');
    if (s.level === 'busy' && s.pct != null) { c.fillRect(x + 32, y + h - 4, w - 64, 3, T.EDGE); c.fillRect(x + 32, y + h - 4, Math.round((w - 64) * s.pct / 100), 3, col); }
    if (more) { txt(c, 'DETAILS >', x + w - 22 - width(c, 'DETAILS >', 15), y + 26, 15, col); if (!menuOpen) c.target(x, y, w, h, function () { engine.ui.tab = 'err'; }, 'top:err', 16); }
  }

  /* un bord pe rand: miniatura + nume (b = null -> OFF, bordul din fabrica) */
  function card(c, engine, b, x, y) {
    var active = b ? b.id === engine.selectedId : !engine.selectedId, w = CW, h = CH, name, vl, vn, nx, sub;
    if (b) {
      var buf = engine.thumbOf(b);
      if (buf) opt.picture(c, 7100 + engine.boards.indexOf(b), buf, 480, 180, x, y, w, h);
      else { c.fillRect(x, y, w, h, T.DARK); center(c, '...', x + w / 2, y + h / 2 + 6, 22, T.MUT); }
      var s = active ? engine.status() : null;
      if (s && s.level === 'busy') c.fillRect(x, y + h - 4, Math.round(w * (s.pct || 5) / 100), 4, opt.levelColors.busy);
    } else {
      c.fillRect(x, y, w, h, T.DARK);
      var mx = x + w / 2, my = y + h / 2 + 3, r = Math.min(18, h / 4); c.arc(mx, my, r, r + 5, -60, 240, active ? T.RED : T.MUT); c.line(mx, my - r - 11, mx, my - 6, 5, active ? T.RED : T.MUT);
    }
    c.strokeRoundRect(x, y, w, h, 2, active ? 3 : 1, active ? T.RED : T.EDGE);
    name = b ? (b.name || b.id) : 'OFF'; vl = b && engine.variantList ? engine.variantList(b) : [];
    vn = (b && vl.length > 1 && active) ? (VNAME[engine.variantNow(b)] || '') : '';
    nx = x + w + 20;
    txt(c, opt.clip(c, name, 24, LIST.x + LIST.w - nx - 20, 'bold'), nx, y + h / 2 - 2, 24, active ? T.WHITE : T.INK);
    sub = active ? (vn ? 'ACTIVE - ' + vn : 'ACTIVE') : '';
    if (sub) txt(c, sub, nx, y + h / 2 + 24, 15, active ? T.RED : T.CYAN);
    if (!engine.variantMenu) c.target(x, y, LIST.w - 14, h + 6, function () { if (b && engine.pickBoard) engine.pickBoard(b); else engine.setSelected(b ? b.id : null); }, 'board:' + (b ? b.id : 'OFF'), 4);
  }

  /* mini-meniu cu motorizarile bordului: motorul masinii primul, cu OPTIMAL. DOAR motorizarile (+ OFF daca bordul e activ) sunt
     butoane; orice atingere in afara lor (si pe panou) inchide meniul. */
  function variantMenu(c, engine, dy) {
    var b = null, i, list = engine.boards || []; for (i = 0; i < list.length; i++) if (list[i].id === engine.variantMenu) b = list[i];
    if (!b) { engine.variantMenu = null; return; }
    var vs = engine.variantList(b), cur = engine.variantNow(b), active = b.id === engine.selectedId;
    var bw = 520, rh = 56, n = vs.length + (active ? 1 : 0), bh = 98 + n * (rh + 10) + 24, bx = Math.round((W - bw) / 2), by = Math.max(8, Math.min(H - bh - 8, 70 + dy)), y;
    c.fillRect(0, 0, W, H, [0, 0, 0, 175]);
    c.roundRect(bx, by, bw, bh, 16, [8, 16, 36, 246]); c.strokeRoundRect(bx, by, bw, bh, 16, 2, T.EDGE);
    T.slab(c, bx + 24, by + 18, 38, 4, 6, T.MB); T.slab(c, bx + 66, by + 18, 22, 4, 6, T.MD); T.slab(c, bx + 92, by + 18, 22, 4, 6, T.MR);
    txt(c, opt.clip(c, (b.name || b.id), 22, bw - 40, 'bold'), bx + 24, by + 52, 22, T.WHITE);
    txt(c, 'Choose engine', bx + 24, by + 74, 15, T.MUT, 'label');
    y = by + 90;
    function row(label, sub, on, best, run, key) {
      c.roundRect(bx + 20, y, bw - 40, rh, 10, on ? T.RED : [20, 32, 60, 255]); if (!on) c.strokeRoundRect(bx + 20, y, bw - 40, rh, 10, 1, best ? T.CYAN : T.EDGE);
      txt(c, label, bx + 40, y + 35, 24, T.WHITE);
      if (sub) txt(c, sub, bx + bw - 40 - width(c, sub, 16), y + 34, 16, best ? T.CYAN : T.MUT);
      c.target(bx + 20, y, bw - 40, rh, run, key, 8); y += rh + 10;
    }
    vs.forEach(function (v, k) {
      var best = k === 0 && engine.motor === v;
      row(VNAME[v] || v, (best ? 'OPTIMAL' : '') + (v === cur && active ? (best ? '  -  ACTIVE' : 'ACTIVE') : ''), v === cur && active, best,
        function () { engine.variantMenu = null; engine.setSelected(b.id, v); }, 'vmenu:' + v);
    });
    if (active) row('OFF (stop the cluster)', '', false, false, function () { engine.variantMenu = null; engine.setSelected(b.id); }, 'vmenu:off');
    center(c, 'Tap anywhere outside to close', bx + bw / 2, y + 12, 14, T.MUT, 'label');
    /* IMPORTANT: pe unitate la atingere castiga PRIMA zona inregistrata care contine punctul (prioritatea nu conteaza), asa ca zona
       'inchide' se inregistreaza ULTIMA, dupa butoanele motorizarilor */
    c.target(0, 0, W, H + (c.extra || 0), function () { engine.variantMenu = null; engine.setupRev++; }, 'vmenu:bg', 2);
  }

  function arrowV(c, cx, cy, dir, run, key) {      // sageata sus/jos; zona de atingere e mai mare decat desenul
    c.line(cx - 14, cy - 6 * dir, cx, cy + 6 * dir, 3, T.INK); c.line(cx, cy + 6 * dir, cx + 14, cy - 6 * dir, 3, T.INK);
    if (!menuOpen) c.target(cx - 46, cy - 18, 92, 36, run, key, 6);
  }

  return function draw(c, engine) {
    var ex = c.extra || 0, dy = ex >> 1, items, pages, pg, page;
    menuOpen = !!(engine.variantMenu && engine.variantList);
    var d = background(engine, ex);
    c.clear([3, 14, 36, 255]);
    if (d) opt.picture(c, 7500, d, W, H + ex, 0, 0, W, H + ex);
    status(c, engine, dy);

    items = [null].concat(engine.boards || []); pages = Math.max(1, Math.ceil(items.length / PER)); pg = Math.max(0, Math.min(pages - 1, engine.boardPage || 0));
    engine.boardPage = pg;
    items.slice(pg * PER, pg * PER + PER).forEach(function (b, i) { card(c, engine, b, LIST.x + 14, ROW0 + dy + i * (CH + GAP)); });
    if (pages > 1) {
      if (pg > 0) arrowV(c, LIST.x + LIST.w / 2, LIST.y - 6 + dy, -1, function () { engine.boardPage = pg - 1; }, 'page:prev');
      arrowV(c, LIST.x + LIST.w / 2, LIST.y + LIST.h + 4 + dy, 1, function () { engine.boardPage = (pg + 1) % pages; }, 'page:next');
    }
    page = 'Page ' + (pg + 1) + '/' + pages;
    txt(c, page, 1560 - width(c, page, 22), 418 + dy, 22, T.INK);
    if (!(engine.boards || []).length) txt(c, 'No clusters yet. Send some from the Configurator (UPDATE button).', LIST.x, 350 + dy, 18, [255, 180, 70, 255], 'label');

    if (engine.variantMenu && engine.variantList) { variantMenu(c, engine, dy); return; }
    BTNS.forEach(function (b) {
      c.target(b.x - 6, BTN_Y + ex - 6, b.w + 24, BTN_H + 12, function () { engine.ui.tab = b.tab; if (b.tab === 'logs') engine.logMode = 'lag'; }, 'top:' + b.tab, 6);
    });
  };
};
