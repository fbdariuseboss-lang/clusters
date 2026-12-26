'use strict';
/* ui_theme.js - tema "M Clusters" a ecranelor de pe unitate (1600x520): culori, forme si fundalul comun. Node 8.16.2 (doar ES5).
   Fara imagini incluse: fundalurile se deseneaza o singura data si se tin in cache de cine le cere. */
var T = { W: 1600, H: 520 };

T.INK = [244, 246, 247, 255]; T.MUT = [148, 163, 190, 255]; T.CYAN = [0, 190, 255, 255]; T.RED = [214, 45, 20, 255];
T.DARK = [0, 0, 0, 255]; T.WHITE = [255, 255, 255, 255]; T.EDGE = [110, 140, 190, 90]; T.GLASS = [5, 12, 30, 205];
T.PANEL = [8, 18, 40, 232]; T.PANEL_ON = [30, 20, 28, 240]; T.BLUE = [110, 190, 255, 255]; T.AMBER = [255, 200, 90, 255];
T.MB = [0, 153, 218, 255]; T.MD = [28, 60, 150, 255]; T.MR = [226, 32, 36, 255];        // albastru deschis / inchis / rosu M
T.LEVEL = { off: [140, 140, 150, 255], busy: [255, 190, 60, 255], ok: [70, 210, 110, 255], warn: [255, 150, 50, 255], err: [240, 60, 50, 255] };

T.a = function (col, al) { return [col[0], col[1], col[2], al]; };

/* paralelogram (sk = cat se inclina varful) si conturul lui */
/* pe unitate c e un Recorder (are quad), in fundal e canvas.js (are convex) */
T.slab = function (c, x, y, w, h, sk, col) { var p = [[x + sk, y], [x + w + sk, y], [x + w, y + h], [x, y + h]]; if (c.convex) c.convex(p, col); else c.quad(p, col); };
T.slabEdge = function (c, x, y, w, h, sk, wd, col) {
  var p = [[x + sk, y], [x + w + sk, y], [x + w, y + h], [x, y + h], [x + sk, y]], i;
  for (i = 1; i < p.length; i++) c.line(p[i - 1][0], p[i - 1][1], p[i][0], p[i][1], wd, col);
};
/* lumina moale (elipsa cu margine fina), scrisa direct in pixeli: ieftina, o singura trecere. max = opacitatea din centru (0..255) */
T.glow = function (c, cx, cy, rw, rh, col, max) {
  var x0 = Math.max(0, Math.floor(cx - rw)), x1 = Math.min(c.w, Math.ceil(cx + rw)), y0 = Math.max(0, Math.floor(cy - rh)), y1 = Math.min(c.h, Math.ceil(cy + rh)), d = c.d, x, y, dx, dy, r, k, i;
  for (y = y0; y < y1; y++) {
    dy = (y + 0.5 - cy) / rh; dy *= dy;
    for (x = x0; x < x1; x++) {
      dx = (x + 0.5 - cx) / rw; r = dx * dx + dy; if (r >= 1) continue;
      k = (1 - r); k = k * k * max / 255; i = (y * c.w + x) * 4;
      d[i] += (col[0] - d[i]) * k; d[i + 1] += (col[1] - d[i + 1]) * k; d[i + 2] += (col[2] - d[i + 2]) * k;
    }
  }
};
/* cele 3 dungi M, oblice */
T.mMark = function (c, x, y, s) { var cols = [T.MB, T.MD, T.MR], i; for (i = 0; i < 3; i++) T.slab(c, x + i * s * 0.62, y, s * 0.42, s, s * 0.35, cols[i]); };

T.txt = function (c, s, x, y, sz, col, font, opts) { var o = { font: font || 'bold', literal: true }, k; if (opts) for (k in opts) o[k] = opts[k]; c.text(s, x, y, sz, col, o); };
T.width = function (c, s, sz, font) { return c.textWidth(s, sz, { font: font || 'bold', literal: true }); };
T.center = function (c, s, cx, y, sz, col, font) { T.txt(c, s, Math.round(cx - T.width(c, s, sz, font) / 2), y, sz, col, font); };
T.clip = function (c, s, sz, w, font) { s = String(s); var f = font || 'label'; if (c.textWidth(s, sz, { font: f, literal: true }) <= w) return s; while (s.length > 1 && c.textWidth(s + '...', sz, { font: f, literal: true }) > w) s = s.slice(0, -1); return s + '...'; };

/* un panou de sticla: umplere + contur + (optional) accent colorat pe stanga */
T.panel = function (c, x, y, w, h, r, accent, on) {
  c.roundRect(x, y, w, h, r, on ? T.PANEL_ON : T.PANEL); c.strokeRoundRect(x, y, w, h, r, 1, on ? T.a(T.RED, 170) : T.EDGE);
  if (accent) c.roundRect(x + 8, y + 8, 4, h - 16, 2, accent);
};
/* un buton cu contur (activ = umplut) */
T.button = function (c, x, y, w, h, label, sz, on, col) {
  col = col || T.RED;
  if (on) c.roundRect(x, y, w, h, 8, col); else { c.roundRect(x, y, w, h, 8, [14, 26, 52, 255]); c.strokeRoundRect(x, y, w, h, 8, 1.5, T.a(col, 230)); }
  T.center(c, label, x + w / 2, y + Math.round(h / 2 + sz * 0.34), sz, T.INK);
};

/* fundalul comun al paginilor (Setari, Loguri, Erori): degrade albastru-inchis, lumini M in colturi si bara M subtire sus.
   Intoarce pixelii (RGBA opac), w x (H+ex). */
T.pageBg = function (Canvas, ex) {
  var h = T.H + ex, c = new Canvas(T.W, h);
  c.gradientRect(0, 0, T.W, h, [[0, [4, 14, 36, 255]], [1, [1, 5, 14, 255]]]);
  T.glow(c, 120, 40, 520, 200, T.MR, 40); T.glow(c, 1500, 90, 620, 230, T.MB, 38);
  T.slab(c, 0, 0, 620, 5, 10, T.MB); T.slab(c, 620, 0, 380, 5, 10, T.MD); T.slab(c, 1000, 0, 640, 5, 10, T.MR);
  return c.d;
};

module.exports = T;
