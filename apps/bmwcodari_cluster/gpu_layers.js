'use strict';
/* ============================================================================
   gpu_layers.js - acele si highlight-urile care se rotesc sunt desenate de GPU.

   Idee (ca la bimmer-lab si idv7lol): imaginea se urca O SINGURA DATA ca "asset",
   iar un strat "effect" (shader mic, unul pe piesa) o roteste pe GPU. La fiecare
   cadru se trimit doar cateva numere (unghi, opacitate), nu pixeli.

   - Ace simple: asset = imaginea decupata la pixelii netransparenti.
   - Highlight "clip" pe cifre: asset = imaginea care se roteste + o masca (alfa
     stratului de dedesubt) -> shaderul face decupajul.
   - Straturile statice aflate DEASUPRA piesei intra in masca (1 - alfa), ca sa
     ramana deasupra acului.
   Restul bordului ramane in stratul de pixeli (calea veche). La orice refuz al
   renderer-ului -> fallback automat la calea veche.
   ============================================================================ */

var MAX_PIECES = 6;                       // 8 straturi pe conexiune: 1 baza + max 6 piese
/* Memoria de pixeli e mica: 16MB pentru TOATE aplicatiile, numarata de 2x, iar stratul de baza ia ~11MB. Pe
   masina (X4 M) asset-urile de 4.4MB au fost refuzate. Trepte de micsorare: daca renderer-ul zice "memory is
   full" trecem la treapta urmatoare. clip/occ/soft/ac = de cate ori injumatatim (occ<0 = fara masca). */
var LEVELS = [
  { clip: 1, occ: 2, soft: 1, ac: 0 },    // ~2.0MB (pe masina au incaput cel putin 3MB)
  { clip: 1, occ: 2, soft: 2, ac: 1 },    // ~0.8MB
  { clip: 2, occ: 3, soft: 2, ac: 1 }     // ~0.5MB
];
var TICK_MS = 16, TAU_MS = 40, TAU_MAX = 110, SEND_DEG = 0.08;

var FS = [
  '#ifdef GL_FRAGMENT_PRECISION_HIGH',
  'precision highp float;',
  '#else',
  'precision mediump float;',
  '#endif',
  'varying vec2 v_uv;',
  'uniform sampler2D u_src;',
  'uniform sampler2D u_mask;',
  'uniform float u_useMask;',
  'uniform vec2 u_size;',
  'uniform vec2 u_pivot;',
  'uniform vec4 u_rect;',
  'uniform float u_ang;',
  'uniform float u_op;',
  'void main() {',
  '    vec2 p = v_uv * u_size - u_pivot;',
  '    float c = cos(u_ang), s = sin(u_ang);',
  '    vec2 l = vec2(p.x * c + p.y * s, -p.x * s + p.y * c);',
  '    vec2 t = (l - u_rect.xy) / u_rect.zw;',
  '    if (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0) { gl_FragColor = vec4(0.0); return; }',
  '    vec4 col = texture2D(u_src, t);',
  '    float m = u_useMask > 0.5 ? texture2D(u_mask, v_uv).r : 1.0;',
  '    gl_FragColor = vec4(col.rgb, col.a * m * u_op);',
  '}'
].join('\n');

function okKeys(obj, allowed) { for (var k in obj) if (allowed.indexOf(k) < 0) return false; return true; }

/* un strat poate merge pe GPU: imagine care se ROTESTE, fara alte animatii care i-ar schimba forma */
function candidate(n) {
  if (!n || n.type !== 'image' || !n.src || n.visible === false) return false;
  var b = n.bindings || [], hasRot = false, i;
  for (i = 0; i < b.length; i++) {
    if (b[i].prop === 'rotation') hasRot = true;
    else if (b[i].prop !== 'opacity') return false;
  }
  if (!hasRot) return false;
  var c = n.conditions || [];
  for (i = 0; i < c.length; i++) if (!okKeys(c[i].then || {}, ['opacity', 'visible'])) return false;
  return true;
}

/* micsorare 2x (medie ponderata cu alfa) - folosita cand memoria nu ajunge */
function half(img) {
  var w = Math.max(1, img.w >> 1), h = Math.max(1, img.h >> 1), c = img.ch;
  var out = Buffer.alloc(w * h * c), d = img.data;
  for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
    var o = (y * w + x) * c, i0 = (y * 2 * img.w + x * 2) * c;
    var i1 = i0 + (x * 2 + 1 < img.w ? c : 0), i2 = i0 + (y * 2 + 1 < img.h ? img.w * c : 0), i3 = i2 + (i1 - i0);
    if (c === 1) { out[o] = (d[i0] + d[i1] + d[i2] + d[i3] + 2) >> 2; continue; }
    var a0 = d[i0 + 3], a1 = d[i1 + 3], a2 = d[i2 + 3], a3 = d[i3 + 3], sa = a0 + a1 + a2 + a3;
    for (var k = 0; k < 3; k++) out[o + k] = sa ? Math.round((d[i0 + k] * a0 + d[i1 + k] * a1 + d[i2 + k] * a2 + d[i3 + k] * a3) / sa) : 0;
    out[o + 3] = (sa + 2) >> 2;
  }
  return { w: w, h: h, ch: c, data: out };
}

/* unghiul axei lungi a pixelilor vizibili (momente de ordin 2) */
function mainAxis(im) {
  var w = im.w, h = im.h, d = im.data, x, y, a, n = 0, mx = 0, my = 0;
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) { a = d[(y * w + x) * 4 + 3]; if (a) { n += a; mx += a * x; my += a * y; } }
  if (!n) return 0;
  mx /= n; my /= n;
  var xx = 0, yy = 0, xy = 0;
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) { a = d[(y * w + x) * 4 + 3]; if (a) { xx += a * (x - mx) * (x - mx); yy += a * (y - my) * (y - my); xy += a * (x - mx) * (y - my); } }
  return 0.5 * Math.atan2(2 * xy, xx - yy);
}
/* textura = imaginea rotita cu -th in jurul centrului, decupata la pixelii vizibili (+1px gol) */
function straighten(im, th) {
  var w = im.w, h = im.h, d = im.data, co = Math.cos(th), si = Math.sin(th), x, y, k;
  var u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9;
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
    if (!d[(y * w + x) * 4 + 3]) continue;
    var px = x + 0.5 - w / 2, py = y + 0.5 - h / 2, u = px * co + py * si, v = -px * si + py * co;
    if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
  }
  u0 = Math.floor(u0 - 2); v0 = Math.floor(v0 - 2);
  var cw = Math.ceil(u1 + 2) - u0, ch = Math.ceil(v1 + 2) - v0, out = Buffer.alloc(cw * ch * 4);
  for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) {
    var tu = u0 + x + 0.5, tv = v0 + y + 0.5;
    var sx = tu * co - tv * si + w / 2 - 0.5, sy = tu * si + tv * co + h / 2 - 0.5;
    var ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy, A = 0, c0 = 0, c1 = 0, c2 = 0;
    for (k = 0; k < 4; k++) {
      var qx = ix + (k & 1), qy = iy + (k >> 1); if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue;
      var o = (qy * w + qx) * 4, wg = ((k & 1) ? fx : 1 - fx) * ((k >> 1) ? fy : 1 - fy) * d[o + 3];
      A += wg; c0 += d[o] * wg; c1 += d[o + 1] * wg; c2 += d[o + 2] * wg;
    }
    var t = (y * cw + x) * 4;
    if (A > 0) { out[t] = Math.round(c0 / A); out[t + 1] = Math.round(c1 / A); out[t + 2] = Math.round(c2 / A); out[t + 3] = Math.min(255, Math.round(A)); }
  }
  return { u0: u0, v0: v0, tex: { w: cw, h: ch, ch: 4, data: out } };
}

function createGpu(R, design, opts) {
  opts = opts || {};
  var log = opts.log || function () {};
  var cv = opts.cv, W = cv.w, H = cv.h;
  var units = R.units(design), leaves = [], pieces = [], i, j;
  for (i = 0; i < units.length; i++) for (j = 0; j < units[i].length; j++) leaves.push(units[i][j]);
  var uses = Object.create(null);
  for (i = 0; i < leaves.length; i++) {
    if (leaves[i].src) uses[leaves[i].src] = (uses[leaves[i].src] || 0) + 1;
    if (leaves[i].fillSrc) uses[leaves[i].fillSrc] = (uses[leaves[i].fillSrc] || 0) + 1;
  }
  var idx = 0;
  for (i = 0; i < units.length; i++) {
    var u = units[i];
    if (u.length === 1 && candidate(u[0])) pieces.push({ leaf: u[0], base: null, index: idx });
    else if (u.length === 2 && candidate(u[1]) && !R.unitDynamic([u[0]])) pieces.push({ leaf: u[1], base: u[0], index: idx + 1 });
    idx += u.length;
  }
  if (!pieces.length) return null;
  if (pieces.length > MAX_PIECES) pieces.length = MAX_PIECES;
  for (i = 0; i < pieces.length; i++) pieces[i].name = String(pieces[i].leaf.name || ('piesa' + i)).slice(0, 24);

  var G = {
    pieces: pieces, hide: pieces.map(function (p) { return p.leaf; }),
    live: false, failed: null, sent: 0, blocked: 0, level: 0, assetBytes: 0, prepMs: 0, states: {}, uploadedAt: 0
  };
  var next = 0, timer = null, cr = null, getSig = null, lastTick = 0;

  /* ---- 1) sursa fiecarei piese + dreptunghiul in care se poate misca (un pas = o piesa) ---- */
  function prepPiece(p) {
    var n = p.leaf, im = R.decodePNG(n.src);
    if (!im || !im._ob || im._ob.empty) { p.dead = true; return; }
    var w = n.width || 100, h = n.height || 100, sx = w / im.w, sy = h / im.h, ob = im._ob;
    var x0 = ob.x0 - 1, y0 = ob.y0 - 1, cw = ob.x1 - ob.x0 + 2, ch = ob.y1 - ob.y0 + 2;   // 1px transparent in jur
    var data = Buffer.alloc(cw * ch * 4);
    for (var y = 0; y < ch; y++) {
      var iy = y0 + y; if (iy < 0 || iy >= im.h) continue;
      for (var x = 0; x < cw; x++) {
        var ix = x0 + x; if (ix < 0 || ix >= im.w) continue;
        var s = (iy * im.w + ix) * 4, d = (y * cw + x) * 4;
        data[d] = im.data[s]; data[d + 1] = im.data[s + 1]; data[d + 2] = im.data[s + 2]; data[d + 3] = im.data[s + 3];
      }
    }
    p.src = { w: cw, h: ch, ch: 4, data: data };
    p.rect = [(x0 - im.w / 2) * sx, (y0 - im.h / 2) * sy, cw * sx, ch * sy];     // px de panou fata de centru
    p.off = 0;
    if (!p.base && Math.abs(sx - sy) < 0.01) {
      var th = mainAxis(im), st = straighten(im, th);
      if (st.tex.w * st.tex.h < cw * ch * 0.75) {
        p.off = th; p.src = st.tex;
        p.rect = [st.u0 * sx, st.v0 * sy, st.tex.w * sx, st.tex.h * sy];
      }
    }
    if (uses[n.src] === 1) R.dropImage(n.src);
    // nu urcam mai multi pixeli decat se vad
    while (p.src.w > p.rect[2] * 1.6 || p.src.w > 2048 || p.src.h > 2048) p.src = half(p.src);

    // zona: toate pozitiile posibile ale decupajului in jurul pivotului
    var lo = n.rotation || 0, hi = lo, full = false;
    (n.bindings || []).forEach(function (b) {
      if (b.prop !== 'rotation') return;
      if (!b.clamp) full = true;
      lo += Math.min(b.outMin, b.outMax); hi += Math.max(b.outMin, b.outMax);
    });
    if (full || hi - lo >= 360) { lo = 0; hi = 360; }
    var rx = p.rect[0], ry = p.rect[1], rw = p.rect[2], rh = p.rect[3];
    var co0 = Math.cos(p.off), si0 = Math.sin(p.off);
    var corners = [[rx, ry], [rx + rw, ry], [rx, ry + rh], [rx + rw, ry + rh]].map(function (c) { return [c[0] * co0 - c[1] * si0, c[0] * si0 + c[1] * co0]; });
    var inside = rx <= 0 && ry <= 0 && rx + rw >= 0 && ry + rh >= 0;
    var bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    var rmax = 0; corners.forEach(function (c) { rmax = Math.max(rmax, Math.sqrt(c[0] * c[0] + c[1] * c[1])); });
    if (hi - lo >= 360 || inside) { bx0 = by0 = -rmax; bx1 = by1 = rmax; }
    else {
      for (var a = lo; a <= hi + 2.999; a += 3) {
        var t = Math.min(a, hi) * Math.PI / 180, co = Math.cos(t), si = Math.sin(t);
        corners.forEach(function (c) {
          var px = c[0] * co - c[1] * si, py = c[0] * si + c[1] * co;
          bx0 = Math.min(bx0, px); by0 = Math.min(by0, py); bx1 = Math.max(bx1, px); by1 = Math.max(by1, py);
        });
      }
      var pad = rmax * 0.002 + 2; bx0 -= pad; by0 -= pad; bx1 += pad; by1 += pad;
    }
    var cx = n.cx || 0, cy = n.cy || 0;
    var qx0 = Math.floor(cx + bx0), qy0 = Math.floor(cy + by0), qx1 = Math.ceil(cx + bx1), qy1 = Math.ceil(cy + by1);
    if (p.base) {     // highlight-ul se vede doar unde baza are pixeli
      var bim = p.base.type === 'image' ? R.decodePNG(p.base.src) : null;
      var bw = p.base.width || 100, bh = p.base.height || 100;
      var ex0 = (p.base.cx || 0) - bw / 2, ey0 = (p.base.cy || 0) - bh / 2, ex1 = ex0 + bw, ey1 = ey0 + bh;
      if (bim && bim._ob && !bim._ob.empty && !p.base.rotation) {
        var kx = bw / bim.w, ky = bh / bim.h;
        ex1 = ex0 + bim._ob.x1 * kx; ey1 = ey0 + bim._ob.y1 * ky; ex0 += bim._ob.x0 * kx; ey0 += bim._ob.y0 * ky;
      } else if (p.base.rotation || p.base.type !== 'image') { ex0 = 0; ey0 = 0; ex1 = W; ey1 = H; }
      qx0 = Math.max(qx0, Math.floor(ex0)); qy0 = Math.max(qy0, Math.floor(ey0));
      qx1 = Math.min(qx1, Math.ceil(ex1)); qy1 = Math.min(qy1, Math.ceil(ey1));
    }
    qx0 = Math.max(0, qx0); qy0 = Math.max(0, qy0); qx1 = Math.min(W, qx1); qy1 = Math.min(H, qy1);
    if (qx1 <= qx0 || qy1 <= qy0) { p.dead = true; return; }
    p.quad = { x: qx0, y: qy0, w: qx1 - qx0, h: qy1 - qy0 };
    p.pivot = [cx - qx0, cy - qy0];
    p.occ = null; p.baseA = null;
  }

  G.step = function () {
    if (next >= pieces.length) return true;
    var t = Date.now(), p = pieces[next++];
    try { prepPiece(p); } catch (e) { p.dead = true; log('gpu prep "' + p.name + '": ' + (e && e.message || e)); }
    G.prepMs += Date.now() - t;
    return next >= pieces.length;
  };

  /* alfa unui strat desenat singur, in zona piesei (cv e liber cat timp se coace fundalul) */
  function alphaOf(leaf, q, sig) {
    var d = cv.d, y, x, o;
    for (y = q.y; y < q.y + q.h; y++) d.fill(0, (y * W + q.x) * 4, (y * W + q.x + q.w) * 4);
    cv.clip(q.x, q.y, q.x + q.w, q.y + q.h);
    R.drawLeaf(cv, sig, leaf);
    cv.unclip();
    var out = Buffer.alloc(q.w * q.h), any = false;
    for (y = 0; y < q.h; y++) for (x = 0, o = ((q.y + y) * W + q.x) * 4 + 3; x < q.w; x++, o += 4) {
      out[y * q.w + x] = d[o]; if (d[o]) any = true;
    }
    return any ? out : null;
  }

  /* ---- 2) chemat de motor pentru fiecare unitate STATICA, inainte sa-i elibereze imaginea ---- */
  G.onStatic = function (unit, sig) {
    var leaf = unit[0], li = leaves.indexOf(leaf), t = Date.now();
    pieces.forEach(function (p) {
      if (p.dead || !p.quad) return;
      if (p.base === leaf) { p.baseA = alphaOf(leaf, p.quad, sig) || Buffer.alloc(p.quad.w * p.quad.h); return; }
      if (li <= p.index) return;                              // sub piesa -> nu o acopera
      var a = alphaOf(leaf, p.quad, sig); if (!a) return;
      if (!p.occ) p.occ = Buffer.alloc(a.length);
      for (var k = 0; k < a.length; k++) if (a[k]) p.occ[k] = 255 - Math.round((255 - p.occ[k]) * (255 - a[k]) / 255);
    });
    G.prepMs += Date.now() - t;
  };

  function buildMask(p) {
    var q = p.quad, n = q.w * q.h, m = Buffer.alloc(n, 255), x, y, k, used = false;
    if (p.base) { if (!p.baseA) return false; p.baseA.copy(m); used = true; }
    var omax = 0; if (p.occ) for (k = 0; k < n; k++) if (p.occ[k] > omax) omax = p.occ[k];
    if (p.occ && (p.base || omax >= 40)) { for (k = 0; k < n; k++) if (p.occ[k]) { m[k] = Math.round(m[k] * (255 - p.occ[k]) / 255); used = true; } }
    var holes = (design.cutouts || []).slice();
    if (design._stripTop != null) holes.push({ x: 0, y: design._stripTop, w: W, h: H - design._stripTop });
    holes.forEach(function (r) {
      if (!r) return;
      var x0 = Math.max(0, Math.round(r.x) - q.x), y0 = Math.max(0, Math.round(r.y) - q.y);
      var x1 = Math.min(q.w, Math.round(r.x + r.w) - q.x), y1 = Math.min(q.h, Math.round(r.y + r.h) - q.y);
      for (y = y0; y < y1; y++) for (x = x0; x < x1; x++) { m[y * q.w + x] = 0; used = true; }
    });
    p.mask = used ? { w: q.w, h: q.h, ch: 1, data: m } : null;
    p.occ = null; p.baseA = null;
    return true;
  }

  function totalBytes(list) {
    return list.reduce(function (s, p) { return s + (p.src.data.length + (p.mask ? p.mask.data.length : 0)) * 2; }, 0);
  }

  G.fail = function (why) {
    if (G.failed) return;
    G.failed = why; log('GPU OPRIT -> calea veche: ' + why);
    G.drop();
    if (opts.onFail) opts.onFail(why);
  };

  /* ---- 3) masti + urcare pe renderer ---- */
  G.upload = function (client, sigFn) {
    cr = client; getSig = sigFn;
    var t = Date.now();
    for (var i = 0; i < pieces.length; i++) {
      var p = pieces[i];
      // o piesa scoasa din stratul de baza TREBUIE sa apara pe GPU; altfel renuntam cu totul
      if (p.dead || !p.quad || !buildMask(p)) return G.fail('nu pot pregati piesa "' + p.name + '"');
    }
    G.prepMs += Date.now() - t;
    send();
  };

  function shrink(img, times) { for (var i = 0; i < times && img.w > 16 && img.h > 4; i++) img = half(img); return img; }

  function send() {
    var t = Date.now(), L = LEVELS[G.level], bytes = 0;
    for (var i = 0; i < pieces.length; i++) {
      var p = pieces[i];
      var src = shrink(p.src, p.base ? L.soft : L.ac);
      var times = p.base ? L.clip : L.occ;
      var mask = (p.mask && times >= 0) ? shrink(p.mask, times) : null;
      var srcRef = cr.asset({ target: 'panel', format: 'rgba8', w: src.w, h: src.h, sampling: 'bilinear' });
      var maskRef = mask ? cr.asset({ target: 'panel', format: 'r8', w: mask.w, h: mask.h, sampling: 'bilinear' }) : 0;
      var ref = cr.effect({ target: 'panel', klass: 'overlay', z: 51 + i, x: p.quad.x, y: p.quad.y, w: p.quad.w, h: p.quad.h, fs: FS });
      p.srcRef = srcRef; p.maskRef = maskRef; p.ref = ref;
      if (!srcRef || !ref || (mask && !maskRef)) return G.fail('creare refuzata local pentru "' + p.name + '"');
      cr.pixels(srcRef, null, src.data);
      cr.bind(ref, 'u_src', srcRef);
      if (maskRef) { cr.pixels(maskRef, null, mask.data); cr.bind(ref, 'u_mask', maskRef); }
      else cr.bind(ref, 'u_mask', srcRef);
      cr.uniform(ref, 'u_useMask', [maskRef ? 1 : 0]);
      cr.uniform(ref, 'u_size', [p.quad.w, p.quad.h]);
      cr.uniform(ref, 'u_pivot', p.pivot);
      cr.uniform(ref, 'u_rect', p.rect);
      bytes += (src.data.length + (mask ? mask.data.length : 0)) * 2;
      p.info = p.name + ' ' + p.quad.w + 'x' + p.quad.h + ' src=' + src.w + 'x' + src.h + (mask ? ' masca=' + mask.w + 'x' + mask.h : '');
      log('gpu strat ' + ref + ': ' + p.info);
      p.cur = null; p.sentAng = null; p.sentOp = null; p.tgt = null; p.tgtAt = 0; p.int = 80;
    }
    G.assetBytes = bytes; G.states = {};
    G.live = true; G.uploadedAt = Date.now(); G.prepMs += Date.now() - t;
    log('gpu LIVE treapta ' + G.level + ': ' + pieces.length + ' piese, asseturi ' + (bytes / 1048576).toFixed(2) + 'MB, pregatire ' + G.prepMs + 'ms');
    tick();
    if (!timer) timer = setInterval(tick, TICK_MS);
  }

  /* renderer-ul a refuzat ceva de-al nostru: daca e memoria, incercam mai mic; altfel renuntam */
  G.refused = function (ref, reason) {
    if (G.failed || !G.owns(ref)) return;
    if (/memory/i.test(String(reason)) && G.level < LEVELS.length - 1) {
      log('gpu: memorie plina la treapta ' + G.level + ' -> incerc mai mic');
      dropRefs(); G.level++; send();
    } else G.fail('ref ' + ref + ': ' + reason);
  };

  function tick() {
    try {
      var now = Date.now(), dt = lastTick ? now - lastTick : TICK_MS; lastTick = now;
      if (cr.blocked) { G.blocked++; return; }        // socketul e plin -> nu adunam coada; acul prinde din urma
      var sig = getSig();
      for (var i = 0; i < pieces.length; i++) {
        var p = pieces[i]; if (!p.ref) continue;
        var e = R.effective(sig, p.leaf);
        var ang = e._rot || 0, op = e.visible === false ? 0 : e._op;
        /* netezire adaptiva: masina trimite datele la un ritm al ei; glisam acul cam cat tine un interval, ca
           sa nu mearga in trepte (tau mic) si nici sa ramana in urma (tau mare) */
        if (p.tgt !== ang) { if (p.tgtAt) p.int = p.int * 0.7 + Math.min(300, now - p.tgtAt) * 0.3; p.tgt = ang; p.tgtAt = now; }
        var k = 1 - Math.exp(-dt / Math.max(TAU_MS, Math.min(TAU_MAX, p.int * 0.55)));
        p.cur = (p.cur == null || Math.abs(ang - p.cur) < 0.05) ? ang : p.cur + (ang - p.cur) * k;
        if (p.sentAng == null || Math.abs(p.cur - p.sentAng) >= SEND_DEG || (p.cur === ang && p.sentAng !== ang)) {
          cr.uniform(p.ref, 'u_ang', [Math.round((p.cur * Math.PI / 180 + p.off) * 100000) / 100000]); p.sentAng = p.cur; G.sent++;
        }
        if (p.sentOp == null || Math.abs(op - p.sentOp) >= 0.01) { cr.uniform(p.ref, 'u_op', [op]); p.sentOp = op; G.sent++; }
      }
    } catch (e2) { G.fail('tick: ' + (e2 && e2.message || e2)); }
  }
  G.tick = tick;

  /* evenimentele renderer-ului pentru straturile noastre */
  G.owns = function (ref) { return pieces.some(function (p) { return p.ref === ref || p.srcRef === ref || p.maskRef === ref; }); };
  G.event = function (ref, state, reason) {
    if (!G.owns(ref)) return;
    G.states[ref] = state + (reason ? '(' + reason + ')' : '');
    if (state === 'error') G.fail('strat ' + ref + ': ' + (reason || 'error'));
  };
  G.shownCount = function () { return pieces.filter(function (p) { return /^shown/.test(G.states[p.ref] || ''); }).length; };

  function dropRefs() {
    pieces.forEach(function (p) { try { if (p.ref) cr.drop(p.ref); } catch (e) {} });
    pieces.forEach(function (p) {
      try { if (p.srcRef) cr.drop(p.srcRef); if (p.maskRef) cr.drop(p.maskRef); } catch (e) {}
      p.ref = p.srcRef = p.maskRef = 0;
    });
  }
  G.drop = function () {
    if (timer) { clearInterval(timer); timer = null; }
    G.live = false;
    if (cr) dropRefs();
  };
  return G;
}

module.exports = { create: createGpu, FS: FS, candidate: candidate };
