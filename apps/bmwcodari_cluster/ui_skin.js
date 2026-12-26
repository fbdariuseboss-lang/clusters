'use strict';
/* ui_skin.js - teme simple pentru aplicatia de pe unitate (1600x520), parametrizate de un obiect S (paleta, stilul butoanelor, aranjarea).
   Foloseste doar metode care exista si pe Recorder (quad, nu convex) in desenarea "live"; fundalul (cache) e desenat cu canvas.js.
   Node 8 (ES5). Folosire: require('./ui_skin.js')(opt, skin) -> { home, drawTop, drawSettings, drawLogs } */
var W = 1600, H = 520;
var VNAME = { petrol: 'PETROL', diesel: 'DIESEL', hybrid: 'HYBRID' };
var SETNAMES = { fps: 'Cluster FPS', speed_rate: 'Speed: updates/s', netezire: 'Smoothing', rezervor: 'Fuel tank (liters)', hp: 'Max power (hp)', nm: 'Max torque (Nm)', vehicle_traction: 'Traction (2WD/4WD)', fus_orar: 'Time zone', unit_temp: 'Temperature unit', unit_speed: 'Speed unit', unit_dist: 'Distance unit', unit_power: 'Power unit' };

var SKIN = { name: 'Center', layout: 'center', bg: [[17,18,21],[9,10,12]], glows: [{ x: 800, y: 230, rw: 640, rh: 200, col: [255,255,255], a: 20 }], ink: [240,241,243], mut: [132,136,144], accent: [240,241,243], accent2: [0,153,218], onAccent: [12,12,14], panel: [26,27,31], edge: [255,255,255], edgeA: 34, btn: 'text', radius: 10, mark: 'stripes', sub: [132,136,144], value: [0,170,235], logBg: [13,14,16] };

module.exports = function (opt, S) {
  S = S || SKIN;
  var bgHome = null, bgHomeKey = null, bgPage = null, bgPageEx = -1, menuOpen = false;
  function col(c, a) { return [c[0], c[1], c[2], a == null ? 255 : a]; }
  var INK = col(S.ink), MUT = col(S.mut), ACC = col(S.accent), ACC2 = col(S.accent2 || S.accent), ONACC = col(S.onAccent || [10, 12, 14]);
  var PANEL = col(S.panel, S.panelA == null ? 235 : S.panelA), EDGE = col(S.edge, S.edgeA == null ? 60 : S.edgeA);
  var R = S.radius == null ? 12 : S.radius;

  function txt(c, s, x, y, sz, color, font) { c.text(s, x, y, sz, color, { font: font || 'bold', literal: true }); }
  function tw(c, s, sz, font) { return c.textWidth(s, sz, { font: font || 'bold', literal: true }); }
  function ctr(c, s, cx, y, sz, color, font) { txt(c, s, Math.round(cx - tw(c, s, sz, font) / 2), y, sz, color, font); }
  function clip(c, s, sz, w, font) { return opt.clip(c, s, sz, w, font || 'label'); }
  function slab(c, x, y, w, h, sk, color) { var p = [[x + sk, y], [x + w + sk, y], [x + w, y + h], [x, y + h]]; if (c.convex) c.convex(p, color); else c.quad(p, color); }
  function mark(c, x, y, s) { if (S.mark !== 'stripes') return; var cols = [[0, 153, 218, 255], [28, 60, 150, 255], [226, 32, 36, 255]], i; for (i = 0; i < 3; i++) slab(c, x + i * s * 0.62, y, s * 0.42, s, s * 0.35, cols[i]); }
  function panel(c, x, y, w, h, r, on) { c.roundRect(x, y, w, h, r, PANEL); c.strokeRoundRect(x, y, w, h, r, on ? 2 : 1, on ? ACC2 : EDGE); }
  /* butonul: 'text' (doar eticheta + linie sub cel activ), 'pill'/'fill' (umplut cand e activ), 'outline' (contur) */
  function btn(c, x, y, w, h, label, sz, on, nav) {
    var ty = y + Math.round(h / 2 + sz * 0.34), r = S.btn === 'pill' || S.btn === 'outline' ? Math.round(h / 2) : R;
    if (S.btn === 'text') { if (on) { c.roundRect(x, y, w, h, R, ACC); ctr(c, label, x + w / 2, ty, sz, ONACC); } else { c.roundRect(x, y, w, h, R, col(S.btnFill || S.panel, 255)); c.strokeRoundRect(x, y, w, h, R, 1, EDGE); ctr(c, label, x + w / 2, ty, sz, INK); } return; }
    if (S.btn === 'text' && nav) {
      ctr(c, label, x + w / 2, ty, sz, on ? INK : MUT);
      if (on) c.fillRect(x + Math.round(w * 0.22), y + h - 3, Math.round(w * 0.56), 3, ACC2);
      return;
    }
    if (on) { c.roundRect(x, y, w, h, r, ACC); ctr(c, label, x + w / 2, ty, sz, ONACC); return; }
    if (S.btn === 'outline') { c.strokeRoundRect(x, y, w, h, r, 1.5, col(S.accent, 190)); ctr(c, label, x + w / 2, ty, sz, INK); return; }
    c.roundRect(x, y, w, h, r, col(S.btnFill || S.panel, 255)); c.strokeRoundRect(x, y, w, h, r, 1, EDGE); ctr(c, label, x + w / 2, ty, sz, INK);
  }
  function glow(c, cx, cy, rw, rh, color, max) {
    var x0 = Math.max(0, Math.floor(cx - rw)), x1 = Math.min(c.w, Math.ceil(cx + rw)), y0 = Math.max(0, Math.floor(cy - rh)), y1 = Math.min(c.h, Math.ceil(cy + rh)), d = c.d, x, y, dx, dy, r, k, i;
    for (y = y0; y < y1; y++) { dy = (y + 0.5 - cy) / rh; dy *= dy;
      for (x = x0; x < x1; x++) { dx = (x + 0.5 - cx) / rw; r = dx * dx + dy; if (r >= 1) continue; k = (1 - r); k = k * k * max / 255; i = (y * c.w + x) * 4;
        d[i] += (color[0] - d[i]) * k; d[i + 1] += (color[1] - d[i + 1]) * k; d[i + 2] += (color[2] - d[i + 2]) * k; } }
  }
  function baseBg(c, h) {
    c.gradientRect(0, 0, W, h, [[0, col(S.bg[0])], [1, col(S.bg[1])]]);
    (S.glows || []).forEach(function (g) { glow(c, g.x, g.y, g.rw, g.rh, g.col, g.a); });
  }

  /* ---------------- ecranul principal ---------------- */
  var CENTER = S.layout === 'center';
  var LIST = { x: 820, y: 112, w: 740, h: 296 }, ROW0 = 116, PER = 3, CW = 224, CH = 84, GAP = 12, BTN_Y = 436, BTN_H = 60;
  var CC = { w: 300, gap: 36, y: 346 };       // aranjarea centrata: carduri in sir
  var BTNS = [{ label: 'CLUSTERS', tab: 'boards' }, { label: 'SETTINGS', tab: 'set' }, { label: 'LOGS', tab: 'logs' }];

  function homeBg(engine, ex) {
    var key = engine.loadCarPhoto() + '/' + ex;
    if (bgHome && key === bgHomeKey) return bgHome;
    bgHomeKey = key;
    var c = new opt.Canvas(W, H + ex), dy = ex >> 1, tx = S.mark === 'stripes' ? 112 : 56;
    baseBg(c, H + ex);
    if (CENTER) { engine.drawCarPhoto(c, 330, 90 + dy, 940, 238); }
    else { engine.drawCarPhoto(c, 40, 122 + dy, 700, 250); c.fillRect(70, 376 + dy, 640, 1, col(S.ink, 30)); }
    mark(c, 50, 36, 30);
    txt(c, 'M CLUSTERS', tx, 70, 52, INK);
    txt(c, 'BMWCODARI.RO', tx + 2, 100, 21, col(S.sub || S.accent2 || S.accent));
    if (S.divider && !CENTER) { c.fillRect(780, 0, 2, H + ex, col(S.ink, 22)); }
    bgHome = c.d; return bgHome;
  }

  function chip(c, engine, x, y, w, h) {
    var s = engine.status(), lc = opt.levelColors[s.level], more = s.level === 'err' || s.level === 'warn';
    panel(c, x, y, w, h, R + 2, s.level === 'err');
    c.circle(x + 26, y + 30, 7, lc);
    txt(c, 'STATUS', x + 44, y + 27, 14, MUT);
    txt(c, clip(c, s.title, h > 70 ? 25 : 21, w - 130, 'bold'), x + 44, y + (h > 70 ? 56 : 52), h > 70 ? 25 : 21, s.level === 'err' ? lc : INK);
    if (h > 70) txt(c, clip(c, s.detail, 15, w - 70, 'label'), x + 44, y + h - 12, 15, MUT, 'label');
    if (s.level === 'busy' && s.pct != null) { c.fillRect(x + 44, y + h - 5, w - 70, 3, EDGE); c.fillRect(x + 44, y + h - 5, Math.round((w - 70) * s.pct / 100), 3, lc); }
    if (more) { txt(c, 'DETAILS >', x + w - 20 - tw(c, 'DETAILS >', 14), y + 27, 14, lc); if (!menuOpen) c.target(x, y, w, h, function () { engine.ui.tab = 'err'; }, 'top:err', 16); }
  }

  function card(c, engine, b, x, y, cw, ch, below) {
    var active = b ? b.id === engine.selectedId : !engine.selectedId, name, vl, vn, nx, sub, buf, mx, my, r;
    if (b) {
      buf = engine.thumbOf(b);
      if (buf) opt.picture(c, 7100 + engine.boards.indexOf(b), buf, 480, 180, x, y, cw, ch);
      else { c.fillRect(x, y, cw, ch, [0, 0, 0, 255]); ctr(c, '...', x + cw / 2, y + ch / 2 + 6, 22, MUT); }
    } else {
      c.fillRect(x, y, cw, ch, col(S.thumbOff || [0, 0, 0], 255)); mx = x + cw / 2; my = y + ch / 2 + 3; r = Math.min(18, ch / 4);
      c.arc(mx, my, r, r + 4, -60, 240, active ? ACC2 : MUT); c.line(mx, my - r - 10, mx, my - 6, 4, active ? ACC2 : MUT);
    }
    c.strokeRoundRect(x, y, cw, ch, 3, active ? 3 : 1, active ? ACC2 : EDGE);
    name = b ? (b.name || b.id) : 'OFF'; vl = b && engine.variantList ? engine.variantList(b) : [];
    vn = (b && vl.length > 1 && active) ? (VNAME[engine.variantNow(b)] || '') : '';
    sub = active ? (vn ? 'ACTIVE - ' + vn : 'ACTIVE') : '';
    if (below) {
      txt(c, clip(c, name, 20, cw - 20, 'bold'), x, y + ch + 26, 20, active ? INK : MUT);
      if (sub) txt(c, sub, x + cw - tw(c, sub, 13), y + ch + 24, 13, ACC2);
    } else {
      nx = x + cw + 20;
      txt(c, clip(c, name, 24, LIST.x + LIST.w - nx - 20, 'bold'), nx, y + ch / 2 - 2, 24, active ? INK : col(S.ink, 205));
      if (sub) txt(c, sub, nx, y + ch / 2 + 24, 14, ACC2);
    }
    if (!engine.variantMenu) c.target(x, y, below ? cw : LIST.w - 14, ch + (below ? 34 : 6), function () { if (b && engine.pickBoard) engine.pickBoard(b); else engine.setSelected(b ? b.id : null); }, 'board:' + (b ? b.id : 'OFF'), 4);
  }

  function chev(c, cx, cy, dir, run, key) {      // sageata (dir: -1 sus/stanga... se foloseste cu orient)
    c.line(cx - 12, cy - 5 * dir, cx, cy + 5 * dir, 3, INK); c.line(cx, cy + 5 * dir, cx + 12, cy - 5 * dir, 3, INK);
    if (!menuOpen) c.target(cx - 46, cy - 18, 92, 36, run, key, 6);
  }
  function chevH(c, cx, cy, dir, run, key) {
    c.line(cx - 5 * dir, cy - 12, cx + 5 * dir, cy, 3, INK); c.line(cx + 5 * dir, cy, cx - 5 * dir, cy + 12, 3, INK);
    if (!menuOpen) c.target(cx - 24, cy - 40, 48, 80, run, key, 6);
  }

  function variantMenu(c, engine, dy) {
    var b = null, i, list = engine.boards || [];
    for (i = 0; i < list.length; i++) if (list[i].id === engine.variantMenu) b = list[i];
    if (!b) { engine.variantMenu = null; return; }
    var vs = engine.variantList(b), cur = engine.variantNow(b), active = b.id === engine.selectedId;
    var bw = 520, rh = 56, n = vs.length + (active ? 1 : 0), bh = 98 + n * (rh + 10) + 24, bx = Math.round((W - bw) / 2), by = Math.max(8, Math.min(H - bh - 8, 70 + dy)), y;
    c.fillRect(0, 0, W, H, col(S.dim || [0, 0, 0], S.dimA == null ? 170 : S.dimA));
    c.roundRect(bx, by, bw, bh, R + 4, col(S.menu || S.panel, 250)); c.strokeRoundRect(bx, by, bw, bh, R + 4, 1.5, col(S.accent, 120));
    txt(c, clip(c, b.name || b.id, 22, bw - 40, 'bold'), bx + 24, by + 44, 22, INK);
    txt(c, 'Choose engine', bx + 24, by + 68, 15, MUT, 'label');
    y = by + 88;
    function row(label, sub, on, best, run, key) {
      var r = S.btn === 'pill' ? Math.min(rh / 2, 26) : R;
      c.roundRect(bx + 20, y, bw - 40, rh, r, on ? ACC : col(S.btnFill || S.panel, 255)); if (!on) c.strokeRoundRect(bx + 20, y, bw - 40, rh, r, 1, best ? ACC2 : EDGE);
      txt(c, label, bx + 42, y + 35, 22, on ? ONACC : INK);
      if (sub) txt(c, sub, bx + bw - 42 - tw(c, sub, 15), y + 34, 15, on ? ONACC : (best ? ACC2 : MUT));
      c.target(bx + 20, y, bw - 40, rh, run, key, 8); y += rh + 10;
    }
    vs.forEach(function (v, k) {
      var best = k === 0 && engine.motor === v;
      row(VNAME[v] || v, (best ? 'OPTIMAL' : '') + (v === cur && active ? (best ? '  -  ACTIVE' : 'ACTIVE') : ''), v === cur && active, best, function () { engine.variantMenu = null; engine.setSelected(b.id, v); }, 'vmenu:' + v);
    });
    if (active) row('OFF (stop the cluster)', '', false, false, function () { engine.variantMenu = null; engine.setSelected(b.id); }, 'vmenu:off');
    ctr(c, 'Tap anywhere outside to close', bx + bw / 2, y + 12, 14, MUT, 'label');
    c.target(0, 0, W, H + (c.extra || 0), function () { engine.variantMenu = null; engine.setupRev++; }, 'vmenu:bg', 2);   // ULTIMA: pe unitate castiga prima zona
  }

  function home(c, engine) {
    var ex = c.extra || 0, dy = ex >> 1, items, pages, pg, d, page, k;
    menuOpen = !!(engine.variantMenu && engine.variantList);
    d = homeBg(engine, ex);
    c.clear(col(S.bg[0]));
    opt.picture(c, 7500, d, W, H + ex, 0, 0, W, H + ex);
    items = [null].concat(engine.boards || []);
    if (CENTER) {
      var per = 3, i, x0, cw = CC.w;
      pages = Math.max(1, Math.ceil(items.length / per)); pg = Math.max(0, Math.min(pages - 1, engine.boardPage || 0)); engine.boardPage = pg;
      x0 = Math.round((W - (per * cw + (per - 1) * CC.gap)) / 2);
      items.slice(pg * per, pg * per + per).forEach(function (b, j) { card(c, engine, b, x0 + j * (cw + CC.gap), CC.y + dy, cw, 112, true); });
      if (pg > 0) chevH(c, x0 - 40, CC.y + dy + 56, -1, function () { engine.boardPage = pg - 1; }, 'page:prev');
      if (pg < pages - 1) chevH(c, x0 + per * cw + (per - 1) * CC.gap + 40, CC.y + dy + 56, 1, function () { engine.boardPage = pg + 1; }, 'page:next');
      if (pages > 1) { page = (pg + 1) + ' / ' + pages; ctr(c, page, W / 2, 334 + dy, 15, MUT); }
      for (k = 0; k < BTNS.length; k++) (function (b, i2) { var bx = 520 + i2 * 176; btn(c, bx, 30, 164, 48, b.label, 21, i2 === 0, true);
        if (!menuOpen) c.target(bx, 24, 164, 60, function () { engine.ui.tab = b.tab; if (b.tab === 'logs') engine.logMode = 'lag'; }, 'top:' + b.tab, 6); })(BTNS[k], k);
      chip(c, engine, 1090, 20, 480, 62);
    } else {
      pages = Math.max(1, Math.ceil(items.length / PER)); pg = Math.max(0, Math.min(pages - 1, engine.boardPage || 0)); engine.boardPage = pg;
      chip(c, engine, 820, 14 + dy, 740, 86);
      items.slice(pg * PER, pg * PER + PER).forEach(function (b, j) { card(c, engine, b, LIST.x + 14, ROW0 + dy + j * (CH + GAP), CW, CH, false); });
      if (pages > 1) {
        if (pg > 0) chev(c, LIST.x + LIST.w / 2, LIST.y - 6 + dy, -1, function () { engine.boardPage = pg - 1; }, 'page:prev');
        chev(c, LIST.x + LIST.w / 2, LIST.y + LIST.h + 4 + dy, 1, function () { engine.boardPage = (pg + 1) % pages; }, 'page:next');
      }
      page = 'Page ' + (pg + 1) + '/' + pages; txt(c, page, 1560 - tw(c, page, 20), 418 + dy, 20, MUT);
      for (k = 0; k < BTNS.length; k++) (function (b, i2) { var bx = 44 + i2 * 234; btn(c, bx, BTN_Y + ex, 214, BTN_H, b.label, 24, i2 === 0, true);
        if (!menuOpen) c.target(bx - 6, BTN_Y + ex - 6, 226, BTN_H + 12, function () { engine.ui.tab = b.tab; if (b.tab === 'logs') engine.logMode = 'lag'; }, 'top:' + b.tab, 6); })(BTNS[k], k);
    }
    if (!(engine.boards || []).length) txt(c, 'No clusters yet. Send some from the Configurator (UPDATE button).', CENTER ? 310 : LIST.x, 350 + dy, 18, MUT, 'label');
    if (menuOpen) variantMenu(c, engine, dy);
  }

  /* ---------------- paginile ---------------- */
  function page(c) {
    var ex = c.extra || 0;
    if (!bgPage || bgPageEx !== ex) { var cv = new opt.Canvas(W, H + ex); baseBg(cv, H + ex); bgPage = cv.d; bgPageEx = ex; }
    c.clear(col(S.bg[0]));
    opt.picture(c, 7600, bgPage, W, H + ex, 0, 0, W, H + ex);
  }
  function madeBy(c) { var s = 'Made by bmwcodari.ro'; txt(c, s, 1570 - tw(c, s, 16), 510, 16, MUT); }
  function pager(c, engine, pg, pages, key) {
    if (pages < 2) return;
    function b(x, label, on, to, k) { btn(c, x, 486, 64, 32, label, 20, false); if (on) c.target(x, 482, 64, 38, function () { engine[key] = to; }, k, 8); }
    b(690, '<', pg > 0, pg - 1, 'page:prev'); ctr(c, (pg + 1) + ' / ' + pages, 800, 510, 19, INK); b(846, '>', pg < pages - 1, pg + 1, 'page:next');
  }
  function drawTop(c, engine) {
    var cur = engine.ui.tab, i;
    page(c);
    mark(c, 30, 40, 26); txt(c, 'M CLUSTERS', S.mark === 'stripes' ? 92 : 36, 66, 26, INK);
    for (i = 0; i < BTNS.length; i++) (function (b, i2) { var x = 290 + i2 * 180; btn(c, x, 30, 168, 46, b.label, 20, cur === b.tab, true);
      c.target(x - 4, 26, 176, 54, function () { engine.ui.tab = b.tab; if (b.tab === 'logs') engine.logMode = 'lag'; }, 'top:' + b.tab, 10); })(BTNS[i], i);
    chip(c, engine, 850, 14, 720, 86);
  }
  function drawSettings(c, engine) {
    drawTop(c, engine);
    var st = engine.settingsObj, all = (st && st.schema) || [], PER2 = 16, list = all.filter(function (s) { return s.key !== 'shift_start' && s.key !== 'shift_stop'; }), hasShift = list.length < all.length;
    if (hasShift) list.unshift({ key: '__shift', type: 'shift' });
    list.unshift({ key: '__refresh', type: 'refresh' });
    var npg = Math.max(1, Math.ceil(list.length / PER2)), pages = npg + (hasShift ? 1 : 0), pg = Math.max(0, Math.min(pages - 1, engine.setPage || 0));
    engine.setPage = pg;
    function step(s, dir) {
      if (s.type === 'bool') { st.set(s.key, !st.get(s.key)); return; }
      var v = s.type === 'choice' ? (s.options || []).map(function (o) { return o[0]; }) : (s.steps || []); if (!v.length) return;
      var i = v.indexOf(st.get(s.key)); st.set(s.key, v[((i < 0 ? 0 : i + dir) + v.length) % v.length]);
    }
    if (hasShift && pg === npg) { shiftSliders(c, st); pager(c, engine, pg, pages, 'setPage'); madeBy(c); return; }
    list.slice(pg * PER2, pg * PER2 + PER2).forEach(function (s, i) {
      var x = 30 + (i >= 8 ? 780 : 0), y = 108 + (i % 8) * 47, w = 760;
      panel(c, x, y, w, 43, R > 10 ? 10 : R, false);
      if (s.type === 'refresh') { var busy = Date.now() - (engine.refreshAt || 0) < 2500;
        txt(c, 'Refresh clusters', x + 20, y + 28, 20, INK, 'label'); btn(c, x + w - 334, y + 3, 328, 37, busy ? 'REFRESHING...' : 'REFRESH', 18, busy);
        c.target(x, y, w, 43, function () { engine.refreshAll(); }, 'set:refresh', 8); return; }
      if (s.type === 'shift') { txt(c, 'Shift lights', x + 20, y + 28, 20, INK, 'label'); txt(c, st.get('shift_start') + ' - ' + st.get('shift_stop') + ' rpm', x + w - 600, y + 28, 20, col(S.value || S.accent), 'label');
        btn(c, x + w - 334, y + 3, 328, 37, 'ADJUST', 18, false); c.target(x, y, w, 43, function () { engine.setPage = npg; }, 'set:shift', 8); return; }
      txt(c, SETNAMES[s.key] || clip(c, s.label, 20, 380, 'label'), x + 20, y + 28, 20, INK, 'label');
      function b(bx, label, dir) { btn(c, bx, y + 3, 56, 37, label, 24, false); c.target(bx, y, 56, 43, function () { step(s, dir); }, 'set' + (dir < 0 ? '-' : '+') + ':' + s.key, 8); }
      b(x + w - 334, '-', -1); b(x + w - 62, '+', 1);
      ctr(c, clip(c, String(st.display(s.key)).split(' (')[0], 20, 200, 'bold'), x + w - 170, y + 28, 20, col(S.value || S.accent));
    });
    pager(c, engine, pg, pages, 'setPage'); madeBy(c);
  }
  function shiftSliders(c, st) {
    var MIN = 1000, MAX = 7000, N = (MAX - MIN) / 100 + 1, X = 130, WD = 1340, cell = WD / N;
    [['shift_start', 'START SHIFT LIGHTS', 130, col(S.accent)], ['shift_stop', 'STOP SHIFT LIGHTS', 290, col(S.accent2 || S.accent)]].forEach(function (r) {
      var key = r[0], y = r[2], v = +st.get(key) || 5000, lo = key === 'shift_stop' ? (+st.get('shift_start') || 5000) + 100 : MIN, hi = key === 'shift_start' ? MAX - 100 : MAX, i, k;
      function put(n) { st.set(key, Math.max(lo, Math.min(hi, n))); }
      panel(c, 30, y, 1540, 130, R, false); txt(c, r[1], 50, y + 32, 21, INK); ctr(c, v + ' rpm', 800, y + 34, 28, col(S.value || S.accent));
      for (i = 0; i < N; i++) { (function (n, i2) { var x = X + i2 * cell, sel = n === v;
        c.fillRect(Math.round(x), y + (sel ? 46 : 54), Math.max(2, Math.floor(cell) - 3), sel ? 48 : 32, (n < lo || n > hi) ? col(S.ink, 14) : (n <= v ? r[3] : col(S.ink, 46)));
        if (n >= lo && n <= hi) c.target(Math.round(x), y + 44, Math.ceil(cell), 56, function () { put(n); }, 'sl:' + key + ':' + n, 2); })(MIN + i * 100, i); }
      for (k = 1; k <= 7; k++) ctr(c, String(k * 1000), X + ((k * 1000 - MIN) / 100 + 0.5) * cell, y + 118, 15, MUT);
      [[46, '-', -100], [1494, '+', 100]].forEach(function (b) { btn(c, b[0], y + 50, 60, 42, b[1], 26, false); c.target(b[0], y + 46, 60, 52, function () { put((+st.get(key) || 5000) + b[2]); }, 'sl' + b[1] + ':' + key, 8); });
    });
    txt(c, 'Intre start si stop luminile se aprind pe rand. Peste stop clipesc toate. Sub start nu se deseneaza.', 30, 448, 18, MUT, 'label');
  }
  function drawLogs(c, engine) {
    page(c);
    c.fillRect(0, 0, W, 62, col(S.bar || S.bg[1], 235)); c.fillRect(0, 62, W, 2, col(S.accent2 || S.accent, 150));
    mark(c, 30, 20, 24); txt(c, 'Logs / Dev', S.mark === 'stripes' ? 92 : 36, 44, 28, INK);
    btn(c, 1430, 12, 140, 42, 'BACK', 20, false); c.target(1430, 12, 140, 42, function () { engine.ui.tab = 'boards'; }, 'logs:back', 10);
    var st = engine.logState || {}, mode = engine.logMode || 'live', by = 76, bh = 46, bx = 30, gap = 10, x = bx;
    function bt(label, w, on, key, cb) { btn(c, x, by, w, bh, label, 22, on); if (cb) c.target(x, by, w, bh, cb, key, 10); x += w + gap; }
    bt('LAG', 150, mode === 'lag', 'logs:lag', function () { engine.logMode = 'lag'; engine.logPage = 0; });
    bt('CRASH', 150, mode === 'crash', 'logs:crash', function () { engine.logMode = 'crash'; engine.logPage = 0; });
    bt('CITIRE DATE', 230, mode === 'data', 'logs:data', function () { engine.logMode = 'data'; engine.logPage = 0; });
    bt('DETALII', 170, mode === 'detail', 'logs:detail', function () { engine.logMode = 'detail'; engine.logPage = 0; });
    var PER2 = 15, lines = [], src = [], i, ln;
    if (mode === 'crash') src = engine.crashLines(); else if (mode === 'data') src = engine.dataLines(); else if (mode === 'detail') src = engine.lagLines(); else src = engine.lagEssential ? engine.lagEssential() : engine.lagLines();
    src.forEach(function (s) { while (s.length > 118) { lines.push(s.slice(0, 118)); s = '   ' + s.slice(118); } lines.push(s); });
    var pages = Math.max(1, Math.ceil(lines.length / PER2)), pg = Math.max(0, Math.min(pages - 1, engine.logPage || 0)); engine.logPage = pg;
    if (pages > 1) { x = 1330; bt('<', 80, false, 'logs:prev', pg > 0 ? function () { engine.logPage = pg - 1; } : null); bt('>', 80, false, 'logs:next', pg < pages - 1 ? function () { engine.logPage = pg + 1; } : null); txt(c, (pg + 1) + '/' + pages, x + 4, by + 30, 20, MUT); }
    var ry = by + bh + 22, top = ry + 10, lh = 23;
    txt(c, st.status || (mode === 'data' ? 'Check Control, km totali si km de la consum. Se actualizeaza singur.' : mode === 'lag' ? 'Dupa un lag, fa O SINGURA poza aici.' : mode === 'detail' ? 'Detalii tehnice (doar daca ti se cer).' : mode === 'crash' ? 'Dupa o cadere, fa o poza aici.' : 'Fotografiaza paginile.'), bx, ry, 18, MUT, 'label');
    c.roundRect(20, top, 1560, PER2 * lh + 10, R > 10 ? 10 : R, col(S.logBg || S.panel, 245)); c.strokeRoundRect(20, top, 1560, PER2 * lh + 10, R > 10 ? 10 : R, 1, EDGE);
    for (i = 0; i < PER2; i++) { ln = lines[pg * PER2 + i]; if (ln == null) break;
      var hdr = /^(===|>>> )/.test(ln), hib = /^(=== HIBRID|HIB )/.test(ln), bad = /^(VERDICT|!!!|CADERE|jurnal:)/.test(ln);
      txt(c, hdr ? ln.replace(/^(=== |>>> )/, '') : (bad ? ln.replace(/^!!! /, '') : ln), 34, top + 19 + i * lh, 20, bad ? col(S.bad || [214, 45, 20]) : (hib ? col(S.blue || [110, 190, 255]) : (hdr ? col(S.hdr || [255, 200, 90]) : INK)), 'label'); }
  }

  /* detaliile unei erori: o singura poza */
  function drawError(c, engine) {
    drawTop(c, engine);
    c.roundRect(30, 112, 1540, 370, R, col(S.logBg || S.panel, 240)); c.strokeRoundRect(30, 112, 1540, 370, R, 1, EDGE);
    var lines = engine.errorLines(), i, ln, h;
    for (i = 0; i < lines.length && i < 15; i++) { ln = lines[i]; h = ln.indexOf('===') === 0; txt(c, clip(c, h ? ln.slice(4) : ln, 19, 1500, h ? 'bold' : 'label'), 50, 142 + i * 24, 19, h ? col(S.hdr || [255, 200, 90]) : INK, h ? 'bold' : 'label'); }
    txt(c, 'Take a photo of this screen and send it to me.', 30, 510, 18, MUT, 'label');
    madeBy(c);
  }
  /* prima pornire: fiecare setare se confirma (atingi valoarea sau o schimbi), apoi SAVE */
  var SETUP_ITEMS = [['rezervor', 'Fuel tank capacity'], ['vehicle_traction', 'Traction'], ['hp', 'Max power'], ['nm', 'Max torque'], ['shift_start', 'Start shift lights'], ['shift_stop', 'Stop shift lights']];
  function drawSetup(c, engine) {
    drawTop(c, engine);
    var st = engine.settingsObj, ok = engine.setupOk, left = 0, GOOD = (opt.levelColors && opt.levelColors.ok) || [60, 200, 120, 255];
    if (!st) { txt(c, 'Settings are not available here.', 40, 200, 20, MUT, 'label'); return; }
    txt(c, 'First setup: choose or confirm each value (tap the value if it is already right). Saved only once.', 30, 132, 20, col(S.hdr || [255, 200, 90]));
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
      c.roundRect(x, y, w, 82, R, PANEL); c.strokeRoundRect(x, y, w, 82, R, ok[s.key] ? 2 : 1, ok[s.key] ? GOOD : EDGE);
      txt(c, it[1], x + 26, y + 36, 22, INK);
      txt(c, ok[s.key] ? 'confirmed' : 'to confirm', x + 26, y + 64, 17, ok[s.key] ? GOOD : MUT, 'label');
      function box(bx, bw, label, on, run, key) { btn(c, bx, y + 16, bw, 50, label, 22, on); c.target(bx, y + 8, bw, 66, run, key, 8); }
      if (s.key === 'vehicle_traction') {
        [['2WD', 'RWD / 2WD'], ['4WD', 'AWD / 4WD']].forEach(function (o, n) { box(x + w - 420 + n * 206, 196, o[1], !!ok[s.key] && st.get(s.key) === o[0], function () { st.set(s.key, o[0]); done(s.key); }, 'setup:' + o[0]); });
        return;
      }
      box(x + w - 420, 70, '-', false, function () { step(s, -1); }, 'setup-:' + s.key);
      var val = s.type === 'number' ? st.get(s.key) + ' rpm' : String(st.display(s.key)).split(' (')[0];
      box(x + w - 340, 250, clip(c, val, 22, 230, 'bold'), false, function () { done(s.key); }, 'setup=:' + s.key);
      box(x + w - 80, 70, '+', false, function () { step(s, 1); }, 'setup+:' + s.key);
    });
    if (left) { c.strokeRoundRect(500, 436, 600, 50, R, 1, EDGE); ctr(c, left + ' left to confirm', 800, 469, 22, MUT); }
    else { c.roundRect(500, 436, 600, 50, R, ACC); ctr(c, 'SAVE AND CHOOSE A CLUSTER', 800, 469, 24, ONACC); c.target(500, 428, 600, 66, function () { engine.finishSetup(); }, 'setup:save', 8); }
  }

  return { home: home, drawTop: drawTop, drawSettings: drawSettings, drawLogs: drawLogs, drawError: drawError, drawSetup: drawSetup };
};
