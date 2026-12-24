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

var MAX_PIECES = 6, MAX_TEXT = 8, NC = 12, FONT_AW = 512, TEXT_BUDGET = 3 * 1048576;                       // 8 straturi pe conexiune: 1 baza + max 6 piese
/* Memoria de pixeli e mica: 16MB pentru TOATE aplicatiile, numarata de 2x, iar stratul de baza ia ~11MB. Pe
   masina (X4 M) asset-urile de 4.4MB au fost refuzate. Trepte de micsorare: daca renderer-ul zice "memory is
   full" trecem la treapta urmatoare. clip/occ/soft/ac = de cate ori injumatatim (occ<0 = fara masca). */
var LEVELS = [
  { clip: 1, occ: 2, soft: 1, ac: 0 },    // ~2.0MB (pe masina au incaput cel putin 3MB)
  { clip: 1, occ: 2, soft: 2, ac: 1 },    // ~0.8MB
  { clip: 2, occ: 3, soft: 2, ac: 1 }     // ~0.5MB
];
/* TEXT PE GPU: atlasul de glife (r8) se urca o data, iar la fiecare schimbare de text trimitem doar cateva numere
   (pozitiile glifelor) - ca la ace; nu mai trece nimic prin stratul de pixeli. Foloseste a doua conexiune
   (8 straturi pe conexiune). u_g = (x,y,w,h) in atlas, u_d = (x,y,scara) in strat. v_uv (0,0) e sus-stanga. */
var TEXT_FS = [
  '#ifdef GL_FRAGMENT_PRECISION_HIGH',
  'precision highp float;',
  '#else',
  'precision mediump float;',
  '#endif',
  'varying vec2 v_uv;',
  'uniform sampler2D u_font;',
  'uniform sampler2D u_mask;',
  'uniform float u_useMask;',
  'uniform vec2 u_size;',
  'uniform vec2 u_as;',
  'uniform vec2 u_muv;',
  'uniform vec4 u_col;',
  'uniform float u_n;',
  'uniform vec4 u_g[' + NC + '];',
  'uniform vec4 u_d[' + NC + '];',
  'uniform float u_ph;',    // contur / umbra: inaltimea unui plan din atlas (0 = text simplu)
  'uniform vec4 u_ol;',
  'uniform vec4 u_sc;',
  'uniform vec2 u_so;',
  'void main() {',
  '    vec2 P = v_uv * u_size;',
  '    float ink = 0.0, ol = 0.0, sh = 0.0;',
  '    for (int i = 0; i < ' + NC + '; i++) {',
  '        if (float(i) >= u_n) break;',
  '        vec4 g = u_g[i];',
  '        vec4 d = u_d[i];',
  '        vec2 gp = (P - d.xy) / d.z;',
  '        if (gp.x > -1.0 && gp.x < g.z + 1.0 && gp.y > -1.0 && gp.y < g.w + 1.0) {',
  '            ink = max(ink, texture2D(u_font, (g.xy + gp) / u_as).r);',
  '            if (u_ph > 0.0) ol = max(ol, texture2D(u_font, (g.xy + gp + vec2(0.0, u_ph)) / u_as).r);',
  '        }',
  '        if (u_ph > 0.0 && u_sc.a > 0.0) {',
  '            vec2 sp = (P - u_so - d.xy) / d.z;',
  '            if (sp.x > -1.0 && sp.x < g.z + 1.0 && sp.y > -1.0 && sp.y < g.w + 1.0) sh = max(sh, texture2D(u_font, (g.xy + sp + vec2(0.0, 2.0 * u_ph)) / u_as).r);',
  '        }',
  '    }',
  '    float m = u_useMask > 0.5 ? texture2D(u_mask, v_uv * u_muv).r : 1.0;',
  '    if (u_ph <= 0.0) { gl_FragColor = vec4(u_col.rgb, u_col.a * ink * m); return; }',
  '    float sa = u_sc.a * u_col.a * sh, oa = u_ol.a * u_col.a * ol, fa = u_col.a * ink;',
  '    vec3 c = u_sc.rgb * sa; float a = sa;',
  '    c = u_ol.rgb * oa + c * (1.0 - oa); a = oa + a * (1.0 - oa);',
  '    c = u_col.rgb * fa + c * (1.0 - fa); a = fa + a * (1.0 - fa);',
  '    gl_FragColor = vec4(c / max(a, 0.001), a * m);',
  '}'
].join('\n');

/* ce caractere si cate pot aparea intr-un text cu %tokeni% (necunoscut -> ramane pe CPU) */
var DIG = '0123456789';
var TOKCH = {
  '%viteza%': [DIG + '-', 3], '%turatie%': [DIG, 4], '%temp_apa%': [DIG + '-', 3], '%temp_ext%': [DIG + '-', 3], '%combustibil%': [DIG, 3],
  '%treapta_cutie%': [DIG, 1], '%cuplu%': [DIG + '-', 4], '%cuplu_max%': [DIG, 4], '%putere%': [DIG + '-', 4], '%putere_max%': [DIG, 4],
  '%km%': [DIG + '-', 5], '%procent_baterie%': [DIG + '-', 3], '%kw_baterie%': [DIG + '-', 4], '%consum%': [DIG + '.-', 5], '%consum_tip_valoare%': [DIG + '.-', 5],
  '%ora%': [DIG + ':', 5], '%treapta_manual%': ['PRNDSM', 1], '%treapta%': ['PD' + DIG, 2],
  '%u_viteza%': ['km/hmp', 4], '%u_temp%': ['\u00b0CF', 2], '%u_putere%': ['kWCPhp', 2], '%u_dist%': ['kmi', 2], '%temperatura_afara%': [DIG + '-\u00b0CF', 5]
};
var TOKALIAS = { '%speed%': '%viteza%', '%rpm%': '%turatie%', '%coolant_temp%': '%temp_apa%', '%outside_temp%': '%temp_ext%', '%fuel%': '%combustibil%', '%gear%': '%treapta%',
  '%gear_mode%': '%treapta_manual%', '%gear_number%': '%treapta_cutie%', '%power%': '%putere%', '%range%': '%km%', '%clock%': '%ora%', '%unit_speed%': '%u_viteza%',
  '%unit_temp%': '%u_temp%', '%unit_power%': '%u_putere%', '%unit_dist%': '%u_dist%', '%torque%': '%cuplu%', '%torque_max%': '%cuplu_max%', '%power_max%': '%putere_max%',
  '%outside_temp_unit%': '%temperatura_afara%' };
function textSpec(tpl) {      // { chars, max } sau null
  var set = {}, max = 0, ok = true;
  String(tpl || '').replace(/%[^%]+%|[^%]+|%/g, function (m) {
    if (m.charAt(0) === '%' && m.length > 1) {
      var t = TOKALIAS[m] || m, d = TOKCH[t]; if (!d) { ok = false; return; }
      for (var i = 0; i < d[0].length; i++) set[d[0].charAt(i)] = 1; max += d[1];
    } else { for (var j = 0; j < m.length; j++) set[m.charAt(j)] = 1; max += m.length; }
  });
  return ok ? { chars: Object.keys(set).join(''), max: max } : null;
}
/* strat de text care poate merge pe GPU: o linie, culoare/opacitate/text schimbate doar prin conditii */
function textCandidate(n) {
  if (n && n.attachTo) return null;
  if (!n || n.type !== 'text' || n.unitSrc || n.visible === false || n.clip || !/%[^%]+%/.test(n.text || '') || /\n/.test(n.text || '')) return null;
  var b = n.bindings || [], i, bare = function (t) { return String(t || '').split('**').join(''); };
  for (i = 0; i < b.length; i++) if (b[i].prop !== 'opacity') return null;
  var c = n.conditions || [], spec = textSpec(bare(n.text)), all = (n.text || '');
  if (!spec) return null;
  for (i = 0; i < c.length; i++) {
    var th = c[i].then || {}; if (!okKeys(th, ['opacity', 'visible', 'color', 'text'])) return null;
    if (th.text != null) { if (/\n/.test(th.text)) return null; var s2 = textSpec(bare(th.text)); if (!s2) return null; all += th.text; spec.max = Math.max(spec.max, s2.max); spec.chars += s2.chars; }
  }
  var u = {}; spec.chars.split('').forEach(function (ch) { u[ch] = 1; }); spec.chars = Object.keys(u).join('');
  if (spec.max > NC || /[^\u0020-\u007e\u00b0]/.test(spec.chars)) return null;
  return spec;
}

var TICK_MS = 50, TAU_MS = 40, TAU_MAX = 110, SEND_DEG = 0.08;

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
  'uniform vec2 u_muv;',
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
  '    float m = u_useMask > 0.5 ? texture2D(u_mask, v_uv * u_muv).r : 1.0;',
  '    gl_FragColor = vec4(col.rgb, col.a * m * u_op);',
  '}'
].join('\n');

/* BARA M: forma e calculata in shader din colturi (ZERO memorie de imagine); la miscare trimitem doar u_tip.
   Aceeasi formula ca drawMbar din render_design.js. */
var BAR_FS = [
  '#ifdef GL_FRAGMENT_PRECISION_HIGH',
  'precision highp float;',
  '#else',
  'precision mediump float;',
  '#endif',
  'varying vec2 v_uv;',
  'uniform vec2 u_size;',
  'uniform vec4 u_a01, u_a23, u_a45, u_b01, u_b23, u_b45;',
  'uniform vec3 u_c1, u_c2, u_ct;',
  'uniform vec4 u_fill;',   // jos, sus, stralucire, opacitate
  'uniform vec2 u_mark;',   // grosimea liniei, cat iese in afara
  'uniform vec2 u_ext;',    // susul si josul benzii
  'uniform float u_tip;',
  'uniform vec2 u_tipx;',   // deplasarea liniei albe pe x
  'uniform vec4 u_sh;',     // umbra: opacitate, blur, x, y
  'uniform vec3 u_shc;',    // culoarea umbrei
  'uniform vec3 u_tc;',     // culoarea conturului liniei
  'uniform vec4 u_ts;',     // umbra liniei: opacitate, blur, x, y
  'uniform vec3 u_tsc;',    // culoarea umbrei liniei
  'uniform float u_to;',    // grosimea conturului liniei
  'uniform vec4 u_h;',      // bara orizontala: activa, centru x, inclinare, centru y (px in strat)
  'uniform float u_hf;',
  'uniform vec4 u_tr;',     // fundalul barei (partea goala): culoare, opacitate
  'uniform vec3 u_shd;',    // umbra intr-o singura parte a liniei: directie, latime, opacitate
  'uniform vec3 u_shdc;',    // bara orizontala: centrul y rotunjit in jos
  'float seg(float y, vec2 p, vec2 q, float x) {',
  '    if (y < q.y) return q.x;',
  '    if (y < p.y && p.y > q.y) return mix(p.x, q.x, (p.y - y) / (p.y - q.y));',
  '    return x;',
  '}',
  'float edge(float y, vec4 p01, vec4 p23, vec4 p45) {',
  '    float x = p01.x;',
  '    x = seg(y, p01.xy, p01.zw, x);',
  '    x = seg(y, p01.zw, p23.xy, x);',
  '    x = seg(y, p23.xy, p23.zw, x);',
  '    x = seg(y, p23.zw, p45.xy, x);',
  '    x = seg(y, p45.xy, p45.zw, x);',
  '    return x;',
  '}',
  'void main() {',
  '    vec2 p = v_uv * u_size;',
  '    if (u_h.x > 0.5) p = vec2(p.y - u_hf, -((p.x - u_h.y) - u_h.z * (p.y - u_h.w)));',   // ecran -> bara verticala
  '    float top = u_ext.x, bot = u_ext.y, half_ = u_mark.x * 0.5;',
  '    float vc = clamp(min(p.y + 0.5, bot) - max(p.y - 0.5, max(u_tip, top)), 0.0, 1.0);',
  '    float lc = u_mark.x > 0.0 ? clamp(min(p.y + 0.5, u_tip + half_) - max(p.y - 0.5, u_tip - half_), 0.0, 1.0) : 0.0;',
  '    float vcs = 0.0, lo2 = 0.0, hi2 = 0.0;',
  '    if (u_sh.x > 0.0) {',
  '        float ys = p.y - u_sh.w;',
  '        vcs = clamp((bot - ys) / u_sh.y + 0.5, 0.0, 1.0) * clamp((ys - max(u_tip, top)) / u_sh.y + 0.5, 0.0, 1.0);',
  '        if (vcs > 0.0) { float xa2 = edge(ys, u_a01, u_a23, u_a45), xb2 = edge(ys, u_b01, u_b23, u_b45); lo2 = min(xa2, xb2); hi2 = max(xa2, xb2); }',
  '    }',
  '    float lco = (u_mark.x > 0.0 && u_to > 0.0) ? clamp(min(p.y + 0.5, u_tip + half_ + u_to) - max(p.y - 0.5, u_tip - half_ - u_to), 0.0, 1.0) : 0.0;',
  '    float vct = 0.0, lo3 = 0.0, hi3 = 0.0;',
  '    if (u_ts.x > 0.0 && u_mark.x > 0.0) {',
  '        float yt = p.y - u_ts.w;',
  '        vct = clamp((half_ + u_to - abs(yt - u_tip)) / u_ts.y + 0.5, 0.0, 1.0);',
  '        if (vct > 0.0) { float xa3 = edge(yt, u_a01, u_a23, u_a45), xb3 = edge(yt, u_b01, u_b23, u_b45); lo3 = min(xa3, xb3); hi3 = max(xa3, xb3); }',
  '    }',
  '    float vt = u_tr.a > 0.0 ? clamp(min(p.y + 0.5, min(u_tip, bot)) - max(p.y - 0.5, top), 0.0, 1.0) : 0.0;',
  '    float kk = 0.0;',
  '    if (u_shd.x != 0.0 && p.y > top && p.y < bot) { float sd = u_shd.x > 0.0 ? p.y - (u_tip + half_) : (u_tip - half_) - p.y; if (sd >= 0.0 && sd < u_shd.y) kk = u_shd.z * (1.0 - sd / u_shd.y); }',
  '    if (vc <= 0.0 && lc <= 0.0 && vcs <= 0.0 && lco <= 0.0 && vct <= 0.0 && vt <= 0.0 && kk <= 0.0) { gl_FragColor = vec4(0.0); return; }',
  '    float xa = edge(p.y, u_a01, u_a23, u_a45), xb = edge(p.y, u_b01, u_b23, u_b45);',
  '    float lo = min(xa, xb), hi = max(xa, xb);',
  '    float hc = clamp(min(p.x + 0.5, hi) - max(p.x - 0.5, lo), 0.0, 1.0);',
  '    float u = xb != xa ? clamp((p.x - xa) / (xb - xa), 0.0, 1.0) : 0.0;',
  '    float ty = clamp((bot - p.y) / max(1.0, bot - top), 0.0, 1.0);',
  '    float gl = u_fill.z > 0.0 ? clamp(1.0 - (p.y - u_tip) / u_fill.z, 0.0, 1.0) * 0.6 : 0.0;',
  '    vec3 col = mix(mix(u_c1, u_c2, u), u_ct, gl);',
  '    float fa = mix(u_fill.x, u_fill.y, ty) * hc * vc;',
  '    float la = clamp(min(p.x + 0.5, hi + u_mark.y + u_tipx.x) - max(p.x - 0.5, lo - u_mark.y + u_tipx.x), 0.0, 1.0) * lc;',
  '    float oa = lco > 0.0 ? clamp(min(p.x + 0.5, hi + u_mark.y + u_tipx.x + u_to) - max(p.x - 0.5, lo - u_mark.y + u_tipx.x - u_to), 0.0, 1.0) * lco : 0.0;',
  '    vec3 pc = vec3(0.0); float a = 0.0;',
  '    if (vcs > 0.0) { float xs = p.x - u_sh.z; float sa = u_sh.x * clamp((xs - lo2) / u_sh.y + 0.5, 0.0, 1.0) * clamp((hi2 - xs) / u_sh.y + 0.5, 0.0, 1.0) * vcs; pc = u_shc * sa; a = sa; }',
  '    float ka = u_tr.a * hc * vt; pc = u_tr.rgb * ka + pc * (1.0 - ka); a = ka + a * (1.0 - ka);',
  '    pc = col * fa + pc * (1.0 - fa); a = fa + a * (1.0 - fa);',
  '    float qa = kk * hc; pc = u_shdc * qa + pc * (1.0 - qa); a = qa + a * (1.0 - qa);',
  '    if (vct > 0.0) { float xt = p.x - u_ts.z; float ta = u_ts.x * clamp((xt - (lo3 - u_mark.y + u_tipx.x - u_to)) / u_ts.y + 0.5, 0.0, 1.0) * clamp(((hi3 + u_mark.y + u_tipx.x + u_to) - xt) / u_ts.y + 0.5, 0.0, 1.0) * vct; pc = u_tsc * ta + pc * (1.0 - ta); a = ta + a * (1.0 - ta); }',
  '    pc = u_tc * oa + pc * (1.0 - oa); a = oa + a * (1.0 - oa);',
  '    pc = u_ct * la + pc * (1.0 - la); a = la + a * (1.0 - la);',
  '    if (a <= 0.0) { gl_FragColor = vec4(0.0); return; }',
  '    gl_FragColor = vec4(pc / a, a * u_fill.w);',
  '}'
].join('\n');

function barCandidate(n) {
  if (!n || n.type !== 'mbar' || n.visible === false || n.clip) return false;
  if (n.attachTo) return false;
  if (n.orient === 'h') { if ((n.a && n.a.length > 6) || (n.b && n.b.length > 6)) return false; }
  else if (!n.a || !n.b || n.a.length < 2 || n.b.length < 2 || n.a.length > 6 || n.b.length > 6) return false;
  var i, b = n.bindings || [], c = n.conditions || [];
  for (i = 0; i < b.length; i++) if (b[i].prop !== 'opacity') return false;
  for (i = 0; i < c.length; i++) if (!okKeys(c[i].then || {}, ['opacity', 'visible', 'color', 'color2', 'tipColor'])) return false;
  return true;
}
/* stratul GPU sta PESTE baza: daca ceva de deasupra barei o atinge, bara ramane in stratul de pixeli */
function covered(bar, above, cutouts, R) {
  function box(x, y, w, h) { return [x - w / 2, y - h / 2, x + w / 2, y + h / 2]; }
  var a = box(bar.cx || 0, bar.cy || 0, bar.width || 0, bar.height || 0);
  function hits(b) { return b[0] < a[2] && b[2] > a[0] && b[1] < a[3] && b[3] > a[1]; }
  if ((cutouts || []).some(function (r) { return r && !r.ccOnly && hits([r.x, r.y, r.x + r.w, r.y + r.h]); })) return true;
  return above.some(function (n) {
    if (n.visible === false || n.type === 'mbar' || !hits(box(n.cx || 0, n.cy || 0, n.width || 0, n.height || 0))) return false;
    return pixelsOnBar(R, bar, n) !== false;    // necunoscut -> il consideram acoperit, ca inainte
  });
}

/* Ce e peste bara poate avea dreptunghiul in coltul ei si totusi sa nu o atinga (conturul ei e inclinat), iar o
   imagine poate avea pe acolo doar fundal transparent. true = atinge, false = sigur nu, null = nu se poate sti. */
function pixelsOnBar(R, bar, n) {
  if (!R || !R.peekImage || n.attachTo || n.rotation || (n.scale != null && +n.scale !== 1)) return null;
  var i, k, cond = n.conditions || [], binds = n.bindings || [], thens = [];
  for (i = 0; i < binds.length; i++) if (binds[i].prop !== 'fill' && binds[i].prop !== 'opacity') return null;
  cond.forEach(function (c) { if (c.then) thens.push(c.then); if (c.otherwise) thens.push(c.otherwise); (c.cases || []).forEach(function (x) { if (x.then) thens.push(x.then); }); });
  var newSrc = false;
  for (i = 0; i < thens.length; i++) for (k in thens[i]) {
    if (/^(cx|cy|width|height|rotation|scale|points|fontSize|text|align)$/.test(k)) return null;
    if (k === 'src' || k === 'fillSrc') newSrc = true;
  }
  var e = R.effective({}, bar), geo = R.mbar.geom(e), st = R.mbar.style(e), mp = R.mbar.pad(st);
  var pad = Math.ceil((st.tow || 0) + 2);   // doar conturul; umbra moale de dedesubt nu conteaza
  var w = n.width || 0, h = n.height || 0, x0 = (n.cx || 0) - w / 2, y0 = (n.cy || 0) - h / 2;
  var imgs = null;
  if (n.type === 'image' && n.src && !n.mediaCover && !newSrc) {
    imgs = [];
    [n.src, n.fillSrc].forEach(function (src) { if (!src || !imgs) return; var im = R.peekImage(src) || (R.decodePNG ? R.decodePNG(src) : null);   // oricum trebuie decodata la compunerea bordului
      if (im) imgs.push(im); else imgs = null; });
  }
  /* randurile barei; marginea de sus / jos a unui text e goala (10%), altfel o eticheta lipita de capatul barei o tinea pe CPU */
  var trim = n.type === 'text' ? h * 0.1 : 0;
  var yTop = Math.max(Math.floor(geo.top), Math.ceil(y0 + trim)), yBot = Math.min(Math.ceil(geo.bot), Math.floor(y0 + h - trim));
  var sk = geo.horiz ? (+e.skew || 0) : 0;   // bara orizontala: conturul e un paralelogram inclinat
  if (geo.horiz) { yTop = Math.max(Math.floor(e._cy - geo.h / 2), Math.ceil(y0 + trim)); yBot = Math.min(Math.ceil(e._cy + geo.h / 2), Math.floor(y0 + h - trim)); }
  for (var y = yTop; y <= yBot; y++) {
    var yy = Math.max(geo.top, Math.min(geo.bot, y));
    var xa = geo.horiz ? geo.x0 + sk * (y - e._cy) : R.mbar.edgeX(geo.a, yy), xb = geo.horiz ? geo.x0 + geo.w + sk * (y - e._cy) : R.mbar.edgeX(geo.b, yy);
    var lo = Math.max(Math.floor(Math.min(xa, xb) - pad), Math.floor(x0)), hi = Math.min(Math.ceil(Math.max(xa, xb) + pad), Math.ceil(x0 + w));
    if (hi < lo) continue;
    if (!imgs) return true;                              // chiar peste conturul barei
    for (i = 0; i < imgs.length; i++) {
      var im = imgs[i], sy = Math.floor((y - y0) / h * im.h) - (im.dy || 0), dw = im.dw == null ? im.w : im.dw, dh = im.dh == null ? im.h : im.dh;
      if (sy < 0 || sy >= dh) continue;
      for (var x = lo; x <= hi; x++) {
        var sx = Math.floor((x - x0) / w * im.w) - (im.dx || 0);
        if (sx >= 0 && sx < dw && im.data[(sy * dw + sx) * 4 + 3] > 8) return true;
      }
    }
  }
  return false;
}

function okKeys(obj, allowed) { for (var k in obj) if (allowed.indexOf(k) < 0) return false; return true; }

/* un strat poate merge pe GPU: imagine care se ROTESTE, fara alte animatii care i-ar schimba forma */
function candidate(n) {
  if (!n || n.type !== 'image' || !n.src || n.visible === false || n.mediaCover) return false;
  if (n.fillSrc || (n.overlayColor && n.overlayAlpha > 0)) return false;   // progress / overlay de culoare: doar pe calea CPU (motorul le randeaza)
  if (n.attachTo) return false;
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

/* highlight "clip" prins de o bara M (se muta cu linia alba): pe CPU inseamna sute de mii de pixeli recompusi la
   fiecare schimbare; pe GPU trimitem doar pozitia noua */
function followCandidate(n) {
  if (!n || n.type !== 'image' || !n.src || n.visible === false || !n.clip || !n.attachTo || n.mediaCover) return false;
  if (n.fillSrc || (n.overlayColor && n.overlayAlpha > 0)) return false;
  var b = n.bindings || [], c = n.conditions || [], i;
  for (i = 0; i < b.length; i++) if (b[i].prop !== 'opacity') return false;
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

/* r8 cu latimea multiplu de 4: un rand de 157 octeti poate fi citit cu pas 160 -> masca inclinata -> acul "taiat" */
function pad4(img) {
  if (img.ch !== 1 || img.w % 4 === 0) return { img: img, k: 1 };
  var pw = (img.w + 3) & ~3, out = Buffer.alloc(pw * img.h), y, x;
  for (y = 0; y < img.h; y++) {
    img.data.copy(out, y * pw, y * img.w, (y + 1) * img.w);
    for (x = img.w; x < pw; x++) out[y * pw + x] = img.data[y * img.w + img.w - 1];
  }
  return { img: { w: pw, h: img.h, ch: 1, data: out }, k: img.w / pw };
}

/* POPUP "notificare widget" pe un strat GPU: fade fin, se trimite doar opacitatea */
var POP_FS = [
  '#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
  'varying vec2 v_uv;', 'uniform sampler2D u_src;', 'uniform float u_op;',
  'void main() { vec4 c = texture2D(u_src, v_uv); gl_FragColor = vec4(c.rgb, c.a * u_op); }'
].join('\n');
var POP_FADE_MS = 250, POP_MAX = 1200000;       // octeti de asset; peste atat se injumatateste
/* dupa ce urcam alta imagine, serviciul inca o arata pe cea veche cat o primeste; opacitatea (un numar) ajunge imediat.
   Aparitia asteapta deci sa plece imaginea + POP_SETTLE_MS, cel mult POP_WAIT_MAX_MS */
var POP_SETTLE_MS = 350, POP_WAIT_MAX_MS = 1500;

/* deseneaza popup-ul (grupurile bifate + textul cu numele widgetului) intr-o imagine RGBA cu transparenta:
   o data pe negru si o data pe alb -> din diferenta iese alfa exact, oricum ar compune panza */
function popBitmap(R, design, sig, tmp, name) {
  function clone(n) { var c = {}; for (var k in n) c[k] = n[k]; return c; }
  function pick(nodes, inside) {
    var out = [];
    (nodes || []).forEach(function (n) {
      if (n.kind === 'group') { var g = clone(n); g.children = pick(n.children, inside || !!n.widgetNotif); if (g.children.length) out.push(g); }
      else if (inside || n.widgetName) { var l = clone(n); if (l.widgetName && l.type === 'text') l._wt = String(name); out.push(l); }
    });
    return out;
  }
  var units = R.units({ root: pick(design.root, false) }), W = tmp.w, H = tmp.h, x0 = W, y0 = H, x1 = 0, y1 = 0;
  units.forEach(function (u) { u.forEach(function (n) {
    var w = +n.width || 0, h = +n.height || 0;
    if (n.rotation) { w = h = Math.sqrt(w * w + h * h); }
    x0 = Math.min(x0, (n.cx || 0) - w / 2); y0 = Math.min(y0, (n.cy || 0) - h / 2); x1 = Math.max(x1, (n.cx || 0) + w / 2); y1 = Math.max(y1, (n.cy || 0) + h / 2);
  }); });
  x0 = Math.max(0, Math.floor(x0) - 2); y0 = Math.max(0, Math.floor(y0) - 2); x1 = Math.min(W, Math.ceil(x1) + 2); y1 = Math.min(H, Math.ceil(y1) + 2);
  var rw = x1 - x0, rh = y1 - y0; if (rw < 4 || rh < 4) return null;
  function draw(v) {
    for (var y = y0; y < y1; y++) for (var x = x0, o = (y * W + x0) * 4; x < x1; x++, o += 4) { tmp.d[o] = v; tmp.d[o + 1] = v; tmp.d[o + 2] = v; tmp.d[o + 3] = 255; }
    tmp.clip(x0, y0, x1, y1);
    units.forEach(function (u) { R.drawUnit(tmp, sig, u); });
    tmp.unclip();
    var out = Buffer.alloc(rw * rh * 4);
    for (y = 0; y < rh; y++) for (x = 0, o = ((y0 + y) * W + x0) * 4; x < rw * 4; x++, o++) out[y * rw * 4 + x] = tmp.d[o];
    return out;
  }
  var b = draw(0), w = draw(255), data = Buffer.alloc(rw * rh * 4), ax = rw, ay = rh, bx = -1, by = -1;
  for (var y = 0; y < rh; y++) for (var x = 0; x < rw; x++) {
    var i = (y * rw + x) * 4, a = 255 - Math.round((w[i] - b[i] + w[i + 1] - b[i + 1] + w[i + 2] - b[i + 2]) / 3);
    if (a <= 2) continue;
    if (a > 255) a = 255;
    data[i] = Math.min(255, Math.round(b[i] * 255 / a)); data[i + 1] = Math.min(255, Math.round(b[i + 1] * 255 / a)); data[i + 2] = Math.min(255, Math.round(b[i + 2] * 255 / a)); data[i + 3] = a;
    if (x < ax) ax = x; if (x > bx) bx = x; if (y < ay) ay = y; if (y > by) by = y;
  }
  if (bx < 0) return null;
  var cw = bx - ax + 1, ch = by - ay + 1, cut = Buffer.alloc(cw * ch * 4);
  for (y = 0; y < ch; y++) data.copy(cut, y * cw * 4, ((ay + y) * rw + ax) * 4, ((ay + y) * rw + ax + cw) * 4);
  var img = { w: cw, h: ch, ch: 4, data: cut };
  while (img.data.length > POP_MAX) img = half(img);
  return { x: x0 + ax, y: y0 + ay, w: cw, h: ch, img: img };
}

/* SHIFT LIGHTS PE PLACA VIDEO. Pe procesor, fiecare clipire redesena si retrimitea toata banda (ex. 1265x27, de 8 ori pe
   secunda la turatie maxima) - cea mai mare parte din traficul de la accelerare. Aici imaginile tuturor treptelor se urca O
   DATA (una sub alta, doar coloanele care au ceva in ele), iar la clipire pleaca numai cat de aprinsa e fiecare. Placa video
   le suprapune in aceeasi ordine ca procesorul. Daca ceva e desenat peste ele sau nu incap, raman pe procesor. */
var SHIFT_MAX = 16, SHIFT_SEG = 4, SHIFT_BYTES = 1024 * 1024, shiftOff = null;
var SHIFT_FS = [
  '#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
  'varying vec2 v_uv;', 'uniform sampler2D u_src;', 'uniform vec2 u_size, u_as;',
  'uniform vec4 u_seg[4];',      // x0, x1 in strat, unde incepe in textura
  'uniform vec4 u_a[4];',        // cat de aprinsa e fiecare treapta (16)
  'void main() {',
  '    vec2 p = v_uv * u_size; float ax = -1.0;',
  '    for (int s = 0; s < 4; s++) { if (p.x >= u_seg[s].x && p.x < u_seg[s].y) ax = u_seg[s].z + p.x - u_seg[s].x; }',
  '    if (ax < 0.0) { gl_FragColor = vec4(0.0); return; }',
  '    vec4 acc = vec4(0.0);',
  '    for (int i = 0; i < 16; i++) {',
  '        float a = i < 4 ? u_a[0][i] : i < 8 ? u_a[1][i - 4] : i < 12 ? u_a[2][i - 8] : u_a[3][i - 12];',
  '        if (a > 0.0) {',
  '            vec4 c = texture2D(u_src, vec2(ax, float(i) * u_size.y + p.y) / u_as);',
  '            float k = c.a * a;',
  '            acc = vec4(c.rgb * k, k) + acc * (1.0 - k);',
  '        }',
  '    }',
  '    gl_FragColor = acc.a > 0.0 ? vec4(acc.rgb / acc.a, acc.a) : vec4(0.0);',
  '}'
].join('\n');
function boxOf(n) { var w = (+n.width || 0) * (n.scale != null ? +n.scale : 1), h = (+n.height || 0) * (n.scale != null ? +n.scale : 1); if (n.rotation) w = h = Math.sqrt(w * w + h * h); return [(n.cx || 0) - w / 2, (n.cy || 0) - h / 2, (n.cx || 0) + w / 2, (n.cy || 0) + h / 2]; }
function overlaps(a, b) { return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]; }
/* -> { lights: [{ leaf, unit }], box } sau null (raman pe procesor) */
function shiftCandidate(R, design, leaves, notif) {
  if (shiftOff || !R.shiftUnits || !R.shiftKey) return null;
  var lights = [], inWidget = [];
  (function f(nodes, w) { (nodes || []).forEach(function (n) { if (n.kind === 'group') f(n.children, w || n.widget); else if (w) inWidget.push(n); }); })(design.root, false);
  var units = R.shiftUnits(design);
  for (var i = 0; i < units.length; i++) {
    var st = [units[i].node];
    while (st.length) {
      var n = st.shift();
      if (n.kind === 'group') { if (n.visible === false) continue; st = (n.children || []).concat(st); continue; }
      if (n.visible === false) continue;
      if (n.type !== 'image' || !n.src || (n.conditions && n.conditions.length) || (n.bindings && n.bindings.length) || n.attachTo || n.fillSrc || n.mediaCover ||
          n.clip === true || n.rotation || (n.overlayColor && n.overlayAlpha > 0) || leaves.indexOf(n) < 0 || notif.indexOf(n) >= 0 || inWidget.indexOf(n) >= 0) return null;
      lights.push({ leaf: n, unit: i });
    }
  }
  if (!lights.length || lights.length > SHIFT_MAX) return null;
  var box = [1e9, 1e9, -1e9, -1e9], mine = lights.map(function (l) { return l.leaf; });
  mine.forEach(function (n) { var b = boxOf(n); box = [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])]; });
  if ((design.cutouts || []).some(function (r) { return r && !r.ccOnly && overlaps(box, [r.x, r.y, r.x + r.w, r.y + r.h]); })) return null;
  for (var k = leaves.indexOf(mine[0]) + 1; k < leaves.length; k++) if (mine.indexOf(leaves[k]) < 0 && leaves[k].visible !== false && overlaps(box, boxOf(leaves[k]))) return null;
  return { lights: lights, box: box };
}
/* fiecare treapta desenata singura (pe negru si pe alb -> alfa exact) -> textura cu un rand de inaltime h pentru fiecare */
function shiftBitmap(R, spec, cv) {
  var W = cv.w, x0 = Math.max(0, Math.floor(spec.box[0])), y0 = Math.max(0, Math.floor(spec.box[1])), x1 = Math.min(W, Math.ceil(spec.box[2])), y1 = Math.min(cv.h, Math.ceil(spec.box[3]));
  var w = x1 - x0, h = y1 - y0, n = spec.lights.length; if (w < 2 || h < 1) return null;
  var tmp = new cv.constructor(W, y1), frames = [], used = Buffer.alloc(w), x, y, i;
  for (i = 0; i < n; i++) {
    var leaf = {}, src = spec.lights[i].leaf; for (var key in src) leaf[key] = src[key];   // copie fara steagurile de ascundere
    var draw = function (v) {
      for (var ry = y0; ry < y1; ry++) for (var rx = x0, o = (ry * W + x0) * 4; rx < x1; rx++, o += 4) { tmp.d[o] = v; tmp.d[o + 1] = v; tmp.d[o + 2] = v; tmp.d[o + 3] = 255; }
      tmp.clip(x0, y0, x1, y1); R.drawLeaf(tmp, {}, leaf); tmp.unclip();
      var out = Buffer.alloc(w * h * 4);
      for (ry = 0; ry < h; ry++) for (var q = 0, at = ((y0 + ry) * W + x0) * 4; q < w * 4; q++, at++) out[ry * w * 4 + q] = tmp.d[at];
      return out;
    };
    var b = draw(0), wh = draw(255), data = Buffer.alloc(w * h * 4);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var p = (y * w + x) * 4, a = 255 - Math.round((wh[p] - b[p] + wh[p + 1] - b[p + 1] + wh[p + 2] - b[p + 2]) / 3);
      if (a <= 0) continue;
      if (a > 255) a = 255;
      data[p] = Math.min(255, Math.round(b[p] * 255 / a)); data[p + 1] = Math.min(255, Math.round(b[p + 1] * 255 / a)); data[p + 2] = Math.min(255, Math.round(b[p + 2] * 255 / a)); data[p + 3] = a;
      used[x] = 1;
    }
    frames.push(data);
  }
  /* coloanele folosite, in cel mult SHIFT_SEG bucati (golurile cele mai mici se umplu) */
  var seg = [], s = -1;
  for (x = 0; x <= w; x++) { if (x < w && used[x]) { if (s < 0) s = x; } else if (s >= 0) { seg.push([s, x]); s = -1; } }
  while (seg.length > SHIFT_SEG) {
    var best = 1; for (i = 2; i < seg.length; i++) if (seg[i][0] - seg[i - 1][1] < seg[best][0] - seg[best - 1][1]) best = i;
    seg[best - 1][1] = seg[best][1]; seg.splice(best, 1);
  }
  if (!seg.length) return null;
  var aw = 0, segs = seg.map(function (g) { var r = [g[0], g[1], aw]; aw += g[1] - g[0] + 2; return r; });   // 2 px goi intre bucati
  aw = (aw + 3) & ~3;
  if (aw > 2048 || h * n > 2048 || aw * h * n * 4 > SHIFT_BYTES) return null;
  var atlas = Buffer.alloc(aw * h * n * 4);
  for (i = 0; i < n; i++) for (y = 0; y < h; y++) segs.forEach(function (g) { frames[i].copy(atlas, ((i * h + y) * aw + g[2]) * 4, (y * w + g[0]) * 4, (y * w + g[1]) * 4); });
  return { quad: { x: x0, y: y0, w: w, h: h }, src: { w: aw, h: h * n, ch: 4, data: atlas }, segs: segs };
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
  var notif = R.notifLeaves ? R.notifLeaves(design) : [];     // notificarea de widget ramane pe CPU
  /* straturile din ALT widget nu sunt niciodata pe ecran odata cu piesa, deci nu o pot acoperi */
  var wLeaf = [], wOf = [];
  (function f(nodes, w) { (nodes || []).forEach(function (n) { if (n.kind === 'group') f(n.children, w || (n.widget ? n : null)); else if (w) { wLeaf.push(n); wOf.push(w); } }); })(design.root, null);
  var widgetOf = function (n) { var k = wLeaf.indexOf(n); return k < 0 ? null : wOf[k]; };
  var above = function (bar, from) { var w = widgetOf(bar); return leaves.slice(from).filter(function (n) { var o = widgetOf(n); return notif.indexOf(n) < 0 && !(w && o && o !== w); }); };
  var idx = 0, textCl = (opts.text && opts.fonts && opts.getClient) ? opts.getClient(1) : null;
  /* locurile de text de pe placa video sunt putine: intai textele care se schimba des in mers (viteza, turatie...),
     apoi restul in ordinea straturilor. Altfel viteza ramanea pe procesor din cauza textelor care stau pe loc. */
  var textRank = function (t) { return /%(speed|viteza|rpm|turatie)%/.test(t) ? 0 : /%(power|putere|torque|cuplu)%/.test(t) ? 1 : /%(gear|treapta)/.test(t) ? 2 : /%/.test(t) ? 3 : 4; };
  var textPick = !textCl ? [] : units.filter(function (u) { return u.length === 1 && notif.indexOf(u[0]) < 0 && textCandidate(u[0]); })
    .map(function (u, k) { return { n: u[0], r: textRank(String(u[0].text || '')), k: k }; })
    .sort(function (a, b) { return (a.r - b.r) || (a.k - b.k); }).slice(0, MAX_TEXT).map(function (x) { return x.n; });
  for (i = 0; i < units.length; i++) {
    var u = units[i], tspec = null;
    if (u.some(function (n) { return notif.indexOf(n) >= 0; })) { idx += u.length; continue; }
    if (u.length === 1 && textPick.indexOf(u[0]) >= 0 && (tspec = textCandidate(u[0]))) { pieces.push({ leaf: u[0], base: null, index: idx, text: true, spec: tspec, ci: 1, cl: textCl }); }
    else if (u.length === 1 && candidate(u[0])) pieces.push({ leaf: u[0], base: null, index: idx });
    else if (u.length === 1 && barCandidate(u[0]) && !covered(u[0], above(u[0], idx + 1), design.cutouts, R)) pieces.push({ leaf: u[0], base: null, index: idx, bar: true });
    else if (u.length >= 2 && !R.unitDynamic([u[0]]) && u.slice(1).every(function (n) { return candidate(n) || (R.attachPath && followCandidate(n) && R.attachPath(n)); })) {
      for (j = 1; j < u.length; j++) pieces.push({ leaf: u[j], base: u[0], index: idx + j, follow: followCandidate(u[j]) });
    }
    idx += u.length;
  }
  var hasPop = notif.length > 0;
  if (!pieces.length && !hasPop) return null;
  /* cel mult MAX_PIECES straturi de imagine: barele orizontale iau doar locurile ramase */
  var isH = function (p) { return p.bar && p.leaf.orient === 'h'; };
  var keep = pieces.filter(function (p) { return !p.text && !isH(p); }).concat(pieces.filter(isH)).slice(0, MAX_PIECES);
  pieces = pieces.filter(function (p) { return p.text || keep.indexOf(p) >= 0; });
  var sc = shiftCandidate(R, design, leaves, notif);
  if (sc && pieces.filter(function (p) { return !p.text; }).length < MAX_PIECES) pieces.push({ leaf: sc.lights[0].leaf, base: null, index: leaves.indexOf(sc.lights[0].leaf), shift: sc });
  for (i = 0; i < pieces.length; i++) pieces[i].name = String(pieces[i].leaf.name || ('piesa' + i)).slice(0, 24);

  var G = {
    pieces: pieces, hide: pieces.reduce(function (a, p) { return a.concat(p.shift ? p.shift.lights.map(function (l) { return l.leaf; }) : [p.leaf]); }, []),
    live: false, failed: null, stepMax: 0, stepWho: '', sent: 0, blocked: 0, level: 0, assetBytes: 0, prepMs: 0, states: {}, uploadedAt: 0
  };
  var pop = { on: hasPop, ref: 0, src: 0, a: 0, sent: -1, name: null, rect: null, cache: {}, tmp: null, last: 0 };
  /* cat popup-ul e al nostru, motorul nu-l mai deseneaza in pixeli */
  function setPopFlag(v) { Object.defineProperty(design, '_notifGpu', { value: v, writable: true, configurable: true, enumerable: false }); }
  if (pop.on) setPopFlag(true);
  var next = 0, timer = null, cr = null, getSig = null, lastTick = 0, textBytes = 0;
  function clOf(p) { return p.cl || cr; }
  G.stateOf = function (p) { return G.states[(p.ci || 0) + ':' + p.ref] || ''; };

  /* ---- 1) sursa fiecarei piese + dreptunghiul in care se poate misca (un pas = o piesa) ---- */
  /* orizontala: stratul e dreptunghiul de pe ecran, iar forma se calculeaza in coordonatele barei verticale rotite */
  function prepBarH(p) {
    var e = R.effective({}, p.leaf), w = (e.width || 100) * e._scale, h = (e.height || 100) * e._scale, cx = e._cx, cy = e._cy, sk = +e.skew || 0;
    var st = R.mbar.style(e), pd = R.mbar.pad(st), P = Math.ceil(Math.max(pd.x, pd.y) + st.glow + st.ts + 6);
    var ext = Math.ceil(w / 2 + P + Math.abs(sk) * (h / 2 + P)) + 2;
    var x0 = Math.max(0, Math.floor(cx - ext)), x1 = Math.min(W, Math.ceil(cx + ext));
    var y0 = Math.max(0, Math.floor(cy - h / 2 - P)), y1 = Math.min(design._stripTop != null ? design._stripTop : H, Math.ceil(cy + h / 2 + P) + 1);
    if (x1 <= x0 || y1 <= y0) { p.dead = true; return; }
    p.quad = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    var v = R.mbar.vert(e, cy - Math.floor(cy), 0);
    p.geom = R.mbar.geom(v); p.mask = null;
    p.hz = { cx: cx, u: [1, cx - x0, sk, cy - y0], f: Math.floor(cy) - y0 };
  }
  function prepBar(p) {
    if (p.leaf.orient === 'h') return prepBarH(p);
    var e = R.effective({}, p.leaf), g = R.mbar.geom(e), st = R.mbar.style(e);
    p.hz = null;
    var xs = g.a.concat(g.b).map(function (q) { return q[0]; }), pad = st.ts + 2, pd = R.mbar.pad(st);
    var x0 = Math.max(0, Math.floor(Math.min.apply(null, xs) - pd.x - 2)), x1 = Math.min(W, Math.ceil(Math.max.apply(null, xs) + pd.x + 2));
    var y0 = Math.max(0, Math.floor(g.top - pad - pd.y)), y1 = Math.min(design._stripTop != null ? design._stripTop : H, Math.ceil(g.bot + pad + 8 + pd.y));
    if (x1 <= x0 || y1 <= y0) { p.dead = true; return; }
    p.quad = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    p.geom = g; p.mask = null;
  }
  /* colturile (de jos in sus) in px ale stratului, completate pana la 6 cu ultimul */
  function packEdge(pts, q) {
    var out = [];
    for (var i = 0; i < 6; i++) { var c = pts[Math.min(i, pts.length - 1)]; out.push(c[0] - q.x, c[1] - q.y); }
    return [out.slice(0, 4), out.slice(4, 8), out.slice(8, 12)];
  }
  function barColors(p, e) {
    var k = e.color + ',' + e.color2 + ',' + e.tipColor;
    if (k === p.colKey) return 0;
    var st = R.mbar.style(e);
    p.colKey = k;
    [['u_c1', st.c1], ['u_c2', st.c2], ['u_ct', st.ct]].forEach(function (c) { cr.uniform(p.ref, c[0], [c[1][0] / 255, c[1][1] / 255, c[1][2] / 255]); });
    return 3;
  }
  function sendBar(p, i) {
    var q = p.quad, g = p.geom, e = R.effective(getSig(), p.leaf), st = R.mbar.style(p.hz ? R.mbar.vert(e, 0, 0) : e);
    var org = p.hz ? { x: 0, y: 0 } : q;   // orizontala: punctele sunt deja in coordonatele barei
    var ref = cr.effect({ target: 'panel', klass: 'overlay', z: 51 + i, x: q.x, y: q.y, w: q.w, h: q.h, fs: fsOf(BAR_FS) });
    p.ref = ref; p.srcRef = 0; p.maskRef = 0;
    if (!ref) return false;
    var a = packEdge(g.a, org), b = packEdge(g.b, org);
    cr.uniform(ref, 'u_h', p.hz ? p.hz.u : [0, 0, 0, 0]);
    cr.uniform(ref, 'u_hf', [p.hz ? p.hz.f : 0]);
    ['01', '23', '45'].forEach(function (n, k) { cr.uniform(ref, 'u_a' + n, a[k]); cr.uniform(ref, 'u_b' + n, b[k]); });
    cr.uniform(ref, 'u_size', [q.w, q.h]);
    cr.uniform(ref, 'u_mark', [st.ts, st.te]);
    cr.uniform(ref, 'u_tipx', [st.tdx, 0]);
    cr.uniform(ref, 'u_sh', [st.sha, st.shb, st.shx, st.shy]);
    cr.uniform(ref, 'u_shc', [st.shc[0] / 255, st.shc[1] / 255, st.shc[2] / 255]);
    cr.uniform(ref, 'u_tc', [st.toc[0] / 255, st.toc[1] / 255, st.toc[2] / 255]);
    cr.uniform(ref, 'u_to', [st.tow]);   // trebuie lista: un numar simplu e ignorat fara eroare -> linia ramanea fara contur
    cr.uniform(ref, 'u_tr', [st.trc[0] / 255, st.trc[1] / 255, st.trc[2] / 255, st.tra]);
    cr.uniform(ref, 'u_shd', [st.shd, st.shdw, st.shda]);
    cr.uniform(ref, 'u_shdc', [st.shdc[0] / 255, st.shdc[1] / 255, st.shdc[2] / 255]);
    cr.uniform(ref, 'u_ts', [st.tsa, st.tsb, st.tsx, st.tsy]);
    cr.uniform(ref, 'u_tsc', [st.tsc[0] / 255, st.tsc[1] / 255, st.tsc[2] / 255]);
    cr.uniform(ref, 'u_ext', [g.top - org.y, g.bot - org.y]);
    p.colKey = null; barColors(p, e);
    p.info = p.name + ' ' + q.w + 'x' + q.h + ' bara(fara imagini)';
    return true;
  }

  /* ---- text: atlas cu glifele necesare + zona stratului ---- */
  function prepText(p) {
    var n = p.leaf, e = R.effective({}, n), size = Math.round((e.fontSize || 40) * e._scale) || 1, fam = R.famOf(e, p.spec.chars);
    var rich = [n.text].concat((n.conditions || []).map(function (c) { return c.then && c.then.text; })).join(' ').indexOf('**') >= 0;
    var f = opts.fonts.get(rich ? R.normFam(fam) : fam, size, 'A');
    if (!f || !f.alpha) { p.dead = true; return; }
    var f2 = rich ? opts.fonts.get('bold', size, 'A') : null; if (f2 && !f2.alpha) f2 = null;
    var F = f2 ? [f, f2] : [f], SC = F.map(function (x) { return size / x.size; });
    var st = R.txtStyle(e), xt = R.txtExt(st);
    var sc = SC[0], cells = {}, x = 0, y = 0, rowH = 0, i, cp, g, key;
    var chars = p.spec.chars, minTop = 1e9, maxBot = -1e9, maxAdv = 0, list = [];
    for (i = 0; i < chars.length * F.length; i++) {
      var bi = Math.floor(i / chars.length), ft = F[bi]; sc = SC[bi];
      cp = chars.charCodeAt(i % chars.length); key = ft.glyphs[cp] ? cp : 63; g = ft.glyphs[key]; if (!g || cells[bi + ':' + key]) continue;
      var sg = (st && g[2] && g[3]) ? R.styledGlyph(ft, key, st.olw / sc, st.sha ? st.shb / sc : 0) : null;
      var gw = sg ? sg.w : g[2], gh = sg ? sg.h : g[3], pad = sg ? sg.pad : 0, cw = gw + 2, chh = gh + 2;
      if (g[2] && g[3]) {
        if (x + cw > FONT_AW) { x = 0; y += rowH; rowH = 0; }
        cells[bi + ':' + key] = { bi: bi, ax: x + 1, ay: y + 1, w: gw, h: gh, gx: g[0], gy: g[1], sg: sg, pad: pad };
        x += cw; if (chh > rowH) rowH = chh;
        if ((g[5] - pad) * sc < minTop) minTop = (g[5] - pad) * sc; if ((g[5] + g[3] + pad) * sc > maxBot) maxBot = (g[5] + g[3] + pad) * sc;
      }
      if (g[6] * sc > maxAdv) maxAdv = g[6] * sc;
    }
    var PH = Math.max(4, y + rowH), AH = st ? PH * 3 : PH, data = Buffer.alloc(FONT_AW * AH);   // cu contur / umbra: litera, contur, umbra
    for (key in cells) { var c = cells[key], fc = F[c.bi];
      for (var r = 0; r < c.h; r++) {
        if (!c.sg) { fc.alpha.copy(data, (c.ay + r) * FONT_AW + c.ax, (c.gy + r) * fc.atlasW + c.gx, (c.gy + r) * fc.atlasW + c.gx + c.w); continue; }
        ['fill', 'outline', 'shadow'].forEach(function (pl, k) { c.sg[pl].copy(data, (k * PH + c.ay + r) * FONT_AW + c.ax, r * c.w, (r + 1) * c.w); });
      }
    }
    p.st = st; p.ph = st ? PH : 0;
    if (AH > 2048 || textBytes + FONT_AW * AH * 2 > TEXT_BUDGET) { p.dead = true; return; }
    textBytes += FONT_AW * AH * 2;
    p.F = F; p.SC = SC; p.f = f; sc = SC[0]; p.sc = sc; p.size = size; p.cells = cells; p.atlas = { w: FONT_AW, h: AH, ch: 1, data: data };
    var w = (e.width || 100) * e._scale, ax = e._cx + (e.align === 'left' ? -w / 2 : e.align === 'right' ? w / 2 : 0), yb = e._cy + size * 0.34;
    var mw = p.spec.max * maxAdv + 10 + 2 * xt, al = e.align || 'center';
    var x0 = al === 'left' ? ax - 6 - xt : al === 'right' ? ax - mw : ax - mw / 2 - 6, x1 = al === 'left' ? ax + mw : al === 'right' ? ax + 6 + xt : ax + mw / 2 + 6;
    var qx0 = Math.max(0, Math.floor(x0)), qx1 = Math.min(W, Math.ceil(x1)), qy0 = Math.max(0, Math.floor(yb + minTop - 3 - xt)), qy1 = Math.min(H, Math.ceil(yb + maxBot + 3 + xt));
    if (qx1 <= qx0 || qy1 <= qy0) { p.dead = true; return; }
    p.quad = { x: qx0, y: qy0, w: qx1 - qx0, h: qy1 - qy0 };
    p.ax = ax; p.yb = yb; p.al = al; p.occ = null; p.baseA = null; p.lastStr = null; p.lastCol = null;
  }
  function layoutText(p, str) {
    var i = 0, cp, g, w = 0, ch, arr = [], bi = 0;
    for (ch of String(str)) { cp = ch.codePointAt(0); if (cp === 1) { bi = p.F.length > 1 ? 1 - bi : 0; continue; } g = p.F[bi].glyphs[cp] || p.F[bi].glyphs[63]; if (g) { arr.push([cp, g, bi]); w += g[6] * p.SC[bi]; } }
    var pen = p.al === 'center' ? p.ax - w / 2 : p.al === 'right' ? p.ax - w : p.ax, G4 = [], D4 = [];
    for (i = 0; i < arr.length && G4.length < NC * 4; i++) {
      cp = arr[i][0]; g = arr[i][1]; var k = arr[i][2], sc = p.SC[k], key = p.F[k].glyphs[cp] ? cp : 63, c = p.cells[k + ':' + key];
      if (c && g[2] && g[3]) {
        var dx = pen + (g[4] - c.pad) * sc - p.quad.x, dy = p.yb + (g[5] - c.pad) * sc - p.quad.y;
        if (sc === 1) { dx = Math.round(dx + p.quad.x) - p.quad.x; dy = Math.round(dy + p.quad.y) - p.quad.y; }   // scara 1: CPU-ul copiaza pixel cu pixel (cel mai apropiat), nu interpoleaza
        G4.push(c.ax, c.ay, c.w, c.h); D4.push(dx, dy, sc, 0);
      }
      pen += g[6] * sc;
    }
    var n = G4.length / 4;
    while (G4.length < NC * 4) { G4.push(0, 0, 0, 0); D4.push(0, 0, 1, 0); }
    return { n: n, g: G4, d: D4 };
  }

  function prepPiece(p) {
    if (p.text) return prepText(p);
    if (p.bar) return prepBar(p);
    var n = p.leaf, im = R.decodePNG(n.src);
    if (im && R.fullImage) im = R.fullImage(im);   // imaginile sunt pastrate decupate; aici avem nevoie de cea plina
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
    if (!p.base && Math.abs(sx - sy) < 0.01) {   // (acele simple)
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
      if (b.pts && b.pts.length >= 2) { var po = b.pts.map(function (q) { return q[1]; }); lo += Math.min.apply(null, po); hi += Math.max.apply(null, po); }
      else { lo += Math.min(b.outMin, b.outMax); hi += Math.max(b.outMin, b.outMax); }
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
    if (p.follow) {   // zona = toate pozitiile de-a lungul barei
      var path = R.attachPath(n), px0 = 1e9, py0 = 1e9, px1 = -1e9, py1 = -1e9;
      path.forEach(function (q) { px0 = Math.min(px0, q[0]); py0 = Math.min(py0, q[1]); px1 = Math.max(px1, q[0]); py1 = Math.max(py1, q[1]); });
      var bb = [1e9, 1e9, -1e9, -1e9];
      corners.forEach(function (c) {
        var t0 = (n.rotation || 0) * Math.PI / 180, X = c[0] * Math.cos(t0) - c[1] * Math.sin(t0), Y = c[0] * Math.sin(t0) + c[1] * Math.cos(t0);
        bb = [Math.min(bb[0], X), Math.min(bb[1], Y), Math.max(bb[2], X), Math.max(bb[3], Y)];
      });
      cx = 0; cy = 0; bx0 = px0 + bb[0]; by0 = py0 + bb[1]; bx1 = px1 + bb[2]; by1 = py1 + bb[3];
    }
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

  G.step = function (deadline) {
    if (next >= pieces.length) return true;
    var t = Date.now(), p = pieces[next];
    /* imaginile pieselor se decodeaza pe bucati (R.pngDecodeStep), ca un singur pas sa nu blocheze bucla */
    if (deadline && R.pngDecodeStep && !p.text && !p.bar && !p.shift && p.leaf && p.leaf.src) {
      if (R.prefetchImages) { var soon = []; for (var q = next; q < pieces.length && q < next + 6; q++) { var pq = pieces[q]; if (!pq.text && !pq.bar && pq.leaf.src) soon.push(pq.leaf.src); if (pq.base && pq.base.src) soon.push(pq.base.src); } R.prefetchImages(soon); }
      if (!R.pngDecodeStep(p.leaf.src, deadline, true)) { G.prepMs += Date.now() - t; return false; }
      if (p.base && p.base.src && !R.pngDecodeStep(p.base.src, deadline, true)) { G.prepMs += Date.now() - t; return false; }
    }
    next++;
    if (p.shift) {
      var sb = null; try { sb = shiftBitmap(R, p.shift, cv); } catch (e) { log('gpu shift: ' + (e && e.message || e)); }
      if (sb) { p.quad = sb.quad; p.src = sb.src; p.segs = sb.segs; p.mask = null; }
      else { p.shift.lights.forEach(function (l) { var h = G.hide.indexOf(l.leaf); if (h >= 0) G.hide.splice(h, 1); }); pieces.splice(pieces.indexOf(p), 1); next--; log('gpu shift lights raman pe CPU'); }
      G.prepMs += Date.now() - t;
      return next >= pieces.length;
    }
    try { prepPiece(p); } catch (e) { p.dead = true; log('gpu prep "' + p.name + '": ' + (e && e.message || e)); }
    if (p.text && p.dead) { var hi = G.hide.indexOf(p.leaf); if (hi >= 0) G.hide.splice(hi, 1); pieces.splice(pieces.indexOf(p), 1); next--; log('gpu text "' + p.name + '" ramane pe CPU'); }
    var dt = Date.now() - t; G.prepMs += dt; if (!(dt <= G.stepMax)) { G.stepMax = dt; G.stepWho = p.name; }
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
      if (p.dead || !p.quad || p.bar || p.shift) return;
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
    var holes = (design.cutouts || []).filter(function (r) { return r && !r.ccOnly; });
    if (design._stripTop != null) holes.push({ x: 0, y: design._stripTop, w: W, h: H - design._stripTop });
    var cov = null;
    holes.forEach(function (r) {
      if (!r) return;
      if (r.shape && r.shape !== 'rect' && R.cutCoverRow) {   // decupaj in forma (elipsa / rotunjit / poligon): acoperire pe rand, margini netezite
        var bd = R.cutBounds(r), sx0 = Math.max(0, Math.floor(bd.x) - q.x), sx1 = Math.min(q.w, Math.ceil(bd.x + bd.w) - q.x);
        var sy0 = Math.max(0, Math.floor(bd.y) - q.y), sy1 = Math.min(q.h, Math.ceil(bd.y + bd.h) - q.y);
        if (sx1 <= sx0 || sy1 <= sy0) return;
        if (!cov || cov.length < sx1 - sx0) cov = new Float32Array(q.w);
        for (y = sy0; y < sy1; y++) {
          R.cutCoverRow(r, q.y + y, q.x + sx0, q.x + sx1, cov);
          for (x = sx0; x < sx1; x++) { var cv0 = cov[x - sx0]; if (cv0 > 0) { m[y * q.w + x] = Math.round(m[y * q.w + x] * (1 - cv0)); used = true; } }
        }
        return;
      }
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
      if (p.dead || !p.quad || (!p.bar && !p.shift && !buildMask(p))) return p.text ? G.failText('nu pot pregati textul "' + p.name + '"') : G.fail('nu pot pregati piesa "' + p.name + '"');
    }
    G.prepMs += Date.now() - t;
    send();
  };

  function shrink(img, times) { for (var i = 0; i < times && img.w > 16 && img.h > 4; i++) img = half(img); return img; }

  function sendText(p, i) {
    var c = p.cl, q = p.quad, a = p.atlas, mask = (p.mask && LEVELS[G.level].occ >= 0) ? shrink(p.mask, LEVELS[G.level].occ) : null, pm = mask ? pad4(mask) : null;
    var font = c.asset({ target: 'panel', format: 'r8', w: a.w, h: a.h, sampling: 'bilinear' });
    var maskRef = mask ? c.asset({ target: 'panel', format: 'r8', w: pm.img.w, h: pm.img.h, sampling: 'bilinear' }) : 0;
    var ref = c.effect({ target: 'panel', klass: 'overlay', z: 51 + i, x: q.x, y: q.y, w: q.w, h: q.h, fs: fsOf(TEXT_FS) });
    p.srcRef = font; p.maskRef = maskRef; p.ref = ref;
    if (!font || !ref || (mask && !maskRef)) return false;
    c.pixels(font, null, a.data); c.bind(ref, 'u_font', font);
    if (maskRef) { c.pixels(maskRef, null, pm.img.data); c.bind(ref, 'u_mask', maskRef); } else c.bind(ref, 'u_mask', font);
    c.uniform(ref, 'u_useMask', [maskRef ? 1 : 0]); c.uniform(ref, 'u_muv', [maskRef ? pm.k : 1, 1]);
    c.uniform(ref, 'u_size', [q.w, q.h]); c.uniform(ref, 'u_as', [a.w, a.h]);
    c.uniform(ref, 'u_n', [0]); c.uniform(ref, 'u_col', [1, 1, 1, 0]);
    var z = []; for (var k = 0; k < NC * 4; k++) z.push(0);
    c.uniform(ref, 'u_g', z, { type: 'vec4' }); c.uniform(ref, 'u_d', z, { type: 'vec4' });
    var st = p.st;
    c.uniform(ref, 'u_ph', [p.ph]);
    c.uniform(ref, 'u_ol', st && st.olw ? [st.olc[0] / 255, st.olc[1] / 255, st.olc[2] / 255, st.olc[3] / 255] : [0, 0, 0, 0]);
    c.uniform(ref, 'u_sc', st && st.sha ? [st.shc[0] / 255, st.shc[1] / 255, st.shc[2] / 255, st.sha] : [0, 0, 0, 0]);
    c.uniform(ref, 'u_so', st && st.sha ? [st.shx, st.shy] : [0, 0]);
    p.lastStr = null; p.lastCol = null; p.nsent = 0;
    p.info = p.name + ' TEXT ' + q.w + 'x' + q.h + ' atlas=' + a.w + 'x' + a.h + ' glife=' + Object.keys(p.cells).length + (mask ? ' masca=' + mask.w + 'x' + mask.h : '');
    return true;
  }

  function sendShift(p, i) {
    var q = p.quad;
    var srcRef = cr.asset({ target: 'panel', format: 'rgba8', w: p.src.w, h: p.src.h, sampling: 'bilinear' });
    var ref = cr.effect({ target: 'panel', klass: 'overlay', z: 65, x: q.x, y: q.y, w: q.w, h: q.h, fs: fsOf(SHIFT_FS) });
    p.srcRef = srcRef; p.maskRef = 0; p.ref = ref;
    if (!srcRef || !ref) return false;
    cr.pixels(srcRef, null, p.src.data); cr.bind(ref, 'u_src', srcRef);
    cr.uniform(ref, 'u_size', [q.w, q.h]); cr.uniform(ref, 'u_as', [p.src.w, p.src.h]);
    var sg = []; for (var k = 0; k < SHIFT_SEG; k++) { var g = p.segs[k] || [0, 0, 0]; sg.push(g[0], g[1], g[2], 0); }
    cr.uniform(ref, 'u_seg', sg, { type: 'vec4' });
    p.key = null; tickShift(p, getSig());
    p.info = p.name + ' ' + q.w + 'x' + q.h + ' shift lights (' + p.shift.lights.length + ' trepte, textura ' + p.src.w + 'x' + p.src.h + ')';
    return true;
  }
  function tickShift(p, sig) {
    var key = R.shiftKey(design, sig);
    if (key === p.key) return;
    var al = key.split('/'), v = [];
    for (var i = 0; i < SHIFT_MAX; i++) { var l = p.shift.lights[i]; v.push(l ? +al[l.unit] || 0 : 0); }
    cr.uniform(p.ref, 'u_a', v, { type: 'vec4' }); p.key = key; G.sent++;
  }
  /* notificare Check Control: zonele se sterg din straturile GPU cu doi uniformi (fara texturi noi).
     Shaderul primeste liniile doar pe bordurile care au un astfel de decupaj. */
  function hasCc() { return (design.cutouts || []).some(function (r) { return r && r.ccOnly; }); }
  function fsOf(fs) {
    if (!hasCc()) return fs;
    return fs.replace('void main() {', 'uniform vec4 u_hole, u_hole2;\nvoid main() {\n' +
      '    if ((v_uv.x > u_hole.x && v_uv.x < u_hole.z && v_uv.y > u_hole.y && v_uv.y < u_hole.w) ||\n' +
      '        (v_uv.x > u_hole2.x && v_uv.x < u_hole2.z && v_uv.y > u_hole2.y && v_uv.y < u_hole2.w)) { gl_FragColor = vec4(0.0); return; }');
  }
  function applyHole() {
    if (!hasCc()) return;
    pieces.forEach(function (p) {
      if (!p.ref) return;
      var q = p.quad, h = [];
      (G.hole || []).forEach(function (r) {
        var a = [(r.x - q.x) / q.w, (r.y - q.y) / q.h, (r.x + r.w - q.x) / q.w, (r.y + r.h - q.y) / q.h];
        if (a[2] <= 0 || a[0] >= 1 || a[3] <= 0 || a[1] >= 1) return;
        if (h.length < 2) h.push(a); else h[1] = [Math.min(h[1][0], a[0]), Math.min(h[1][1], a[1]), Math.max(h[1][2], a[2]), Math.max(h[1][3], a[3])];
      });
      var c = p.cl || cr;
      c.uniform(p.ref, 'u_hole', h[0] || [0, 0, 0, 0]); c.uniform(p.ref, 'u_hole2', h[1] || [0, 0, 0, 0]);
    });
  }
  G.ccHole = function (rects) { G.hole = rects; try { applyHole(); } catch (e) { log('decupaj notificare GPU: ' + (e && e.message || e)); } };
  function send() {
    var t = Date.now(), L = LEVELS[G.level], bytes = 0;
    for (var i = 0; i < pieces.length; i++) {
      var p = pieces[i];
      p.hidden = false; p.cur = null; p.curX = null; p.sentAng = null; p.sentOp = null; p.tgt = null; p.tgtAt = 0; p.int = 80;
      if (p.text) { if (!sendText(p, i)) return G.failText('creare refuzata local pentru textul "' + p.name + '"'); bytes += p.atlas.data.length * 2; log('gpu strat ' + p.ref + ': ' + p.info); continue; }
      if (p.bar) {
        if (!sendBar(p, i)) return G.fail('creare refuzata local pentru "' + p.name + '"');
        log('gpu strat ' + p.ref + ': ' + p.info);
        continue;
      }
      if (p.shift) {
        if (!sendShift(p, i)) return G.fail('creare refuzata local pentru "' + p.name + '"');
        bytes += p.src.data.length * 2; log('gpu strat ' + p.ref + ': ' + p.info); continue;
      }
      var src = shrink(p.src, p.base ? L.soft : L.ac);
      var times = p.base ? L.clip : L.occ;
      var mask = (p.mask && times >= 0) ? shrink(p.mask, times) : null;
      var srcRef = cr.asset({ target: 'panel', format: 'rgba8', w: src.w, h: src.h, sampling: 'bilinear' });
      var pm = mask ? pad4(mask) : null, maskRef = mask ? cr.asset({ target: 'panel', format: 'r8', w: pm.img.w, h: pm.img.h, sampling: 'bilinear' }) : 0;
      var ref = cr.effect({ target: 'panel', klass: 'overlay', z: 51 + i, x: p.quad.x, y: p.quad.y, w: p.quad.w, h: p.quad.h, fs: fsOf(FS) });
      p.srcRef = srcRef; p.maskRef = maskRef; p.ref = ref;
      if (!srcRef || !ref || (mask && !maskRef)) return G.fail('creare refuzata local pentru "' + p.name + '"');
      cr.pixels(srcRef, null, src.data);
      cr.bind(ref, 'u_src', srcRef);
      if (maskRef) { cr.pixels(maskRef, null, pm.img.data); cr.bind(ref, 'u_mask', maskRef); }
      else cr.bind(ref, 'u_mask', srcRef);
      cr.uniform(ref, 'u_useMask', [maskRef ? 1 : 0]);
      cr.uniform(ref, 'u_muv', [maskRef ? pm.k : 1, 1]);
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

  function popDrop() { try { if (pop.ref) cr.drop(pop.ref); if (pop.src) cr.drop(pop.src); } catch (e) {} pop.ref = pop.src = 0; pop.name = null; pop.sent = -1; }
  /* popup-ul cade SINGUR (fara fade, desenat in pixeli ca inainte); acele si textele raman pe GPU */
  function popFail(why) {
    if (!pop.on) return;
    pop.on = false; pop.a = 0; popDrop(); pop.cache = {}; pop.tmp = null; setPopFlag(false);
    log('popup GPU oprit -> fara fade: ' + why);
    if (opts.onPopFail) opts.onPopFail(why);
  }
  G.popState = function () { return pop.on ? (pop.ref ? 'gata ' + pop.rect.join('x') + ' a=' + pop.a.toFixed(2) : 'asteapta') : 'oprit'; };
  function popTick(sig, dt) {
    var want = !!(pop.on && sig.widget_notif && !R.widgetMuted(design, sig.widget)), name = String(sig.widget_name || '');
    /* imaginea noua se urca numai cat popup-ul e stins, si de preferat din timp: cat widgetul nou e inca pe drum */
    var soon = !want && pop.on && sig.widget_hold && sig.widget > 0 && name && !R.widgetMuted(design, sig.widget);
    if ((want || soon) && name !== pop.name && pop.a === 0 && !cr.blocked) {
      var t = Date.now(), bm = pop.cache[name];
      if (bm === undefined) {
        if (!pop.tmp) pop.tmp = new cv.constructor(W, H);
        bm = pop.cache[name] = popBitmap(R, design, sig, pop.tmp, name);
      }
      if (!bm) return popFail('nimic de desenat');
      var key = [bm.x, bm.y, bm.w, bm.h, bm.img.w, bm.img.h];
      if (!pop.ref || pop.rect.join() !== key.join()) {
        popDrop();
        pop.src = cr.asset({ target: 'panel', format: 'rgba8', w: bm.img.w, h: bm.img.h, sampling: 'bilinear' });
        pop.ref = cr.effect({ target: 'panel', klass: 'overlay', z: 70, x: bm.x, y: bm.y, w: bm.w, h: bm.h, fs: POP_FS });
        if (!pop.src || !pop.ref) return popFail('creare refuzata local');
        pop.rect = key;
        cr.uniform(pop.ref, 'u_op', [pop.a]); pop.sent = pop.a;
        cr.pixels(pop.src, null, bm.img.data); cr.bind(pop.ref, 'u_src', pop.src);
      } else cr.pixels(pop.src, null, bm.img.data);
      pop.name = name; G.sent += 2; pop.upAt = Date.now(); pop.landAt = 0; pop.wait = true;
      log('popup "' + name + '" ' + bm.w + 'x' + bm.h + ' in ' + (Date.now() - t) + 'ms');
    }
    if (pop.wait) {
      var now = Date.now();
      if (cr.blocked || (cr.sock && cr.sock.bufferSize > 0)) pop.landAt = 0; else if (!pop.landAt) pop.landAt = now;
      if ((pop.landAt && now - pop.landAt >= POP_SETTLE_MS) || now - pop.upAt >= POP_WAIT_MAX_MS) pop.wait = false;
    }
    var target = want && pop.ref && !pop.wait && pop.name === name ? 1 : 0, step = Math.min(60, dt) / POP_FADE_MS;
    pop.a = target > pop.a ? Math.min(target, pop.a + step) : Math.max(target, pop.a - step);
    if (pop.ref && pop.sent !== pop.a && !cr.blocked && (pop.a === target || Math.abs(pop.a - pop.sent) >= 0.04)) { cr.uniform(pop.ref, 'u_op', [Math.round(pop.a * 100) / 100]); pop.sent = pop.a; G.sent++; }
  }
  /* cat din piesa mai ramane vizibil cand popup-ul e peste ea (se stinge odata cu aparitia lui) */
  function underPop(p) {
    if (!pop.a || !pop.ref || !p.quad) return 1;
    var r = pop.rect, q = p.quad;
    return q.x < r[0] + r[2] && q.x + q.w > r[0] && q.y < r[1] + r[3] && q.y + q.h > r[1] ? 1 - pop.a : 1;
  }

  /* renderer-ul a refuzat ceva de-al nostru: daca e memoria, incercam mai mic; altfel renuntam */
  G.refused = function (ref, reason, ci) {
    if (!ci && ref && (ref === pop.ref || ref === pop.src)) return popFail(reason);
    var po = ownerOf(ref, ci);
    if (G.failed || !po) return;
    if (po.shift && opts.onShiftFail) { shiftOff = String(reason); G.drop(); return opts.onShiftFail(shiftOff); }
    if (po.text) return G.failText('ref ' + ref + ': ' + reason);
    if (/memory/i.test(String(reason)) && G.level < LEVELS.length - 1) {
      log('gpu: memorie plina la treapta ' + G.level + ' -> incerc mai mic');
      dropRefs(); G.level++; send();
    } else G.fail('ref ' + ref + ': ' + reason);
  };

  G.tickUs = 0; G.ticks = 0;
  function tick() {
    var h0 = process.hrtime();
    try {
      var now = Date.now(), dt = lastTick ? now - lastTick : TICK_MS; lastTick = now;
      var sig = getSig();
      if (pop.on) popTick(sig, dt);
      for (var b = 0; b < pieces.length; b++) { var bc = clOf(pieces[b]); if (bc && bc.beginBatch) bc.beginBatch(); }
      for (var i = 0; i < pieces.length; i++) {
        var p = pieces[i]; if (!p.ref) continue;
        if (p.shift) { if (!clOf(p).blocked) tickShift(p, sig); continue; }
        if (G.frozen && p.leaf._wd) continue;                  // widget in curs de schimbare: cele vechi raman, cele noi asteapta
        if (clOf(p).blocked) { G.blocked++; continue; }        // socketul e plin -> nu adunam coada; piesa prinde din urma
        if (p.leaf._wh && p.hidden) continue;                 // in alt widget si deja stinsa: nimic de calculat
        p.hidden = !!p.leaf._wh;
        var k0 = pop.on ? underPop(p) : 1, gh = !pop.on && p.leaf._gh, hold = sig.widget_hold && p.leaf._wd, e;
        if (p.text && k0 === 1 && !gh && !hold && (p.steady === undefined ? (p.steady = R.steadyLeaf(p.leaf)) : p.steady)) {
          var tg = R.flagTag(p.leaf); if (p.eTag !== tg) { p.eFix = R.effective(sig, p.leaf); p.eTag = tg; }
          e = p.eFix;                              // text fara conditii / legaturi: stratul calculat se refoloseste (nu il modifica)
        } else {
          e = R.effective(sig, p.leaf);
          if (k0 < 1) e._op = e._op * k0;
          if (gh || hold) e.visible = false;       // sub notificare / widgetul nou: textele apar odata cu imaginile lui
        }
        if (p.text) { tickText(p, e, sig); continue; }
        var ang = p.bar ? (p.hz ? p.hz.cx - R.mbar.tip(sig, e) : R.mbar.tip(sig, e) - p.quad.y) : p.follow ? e._cy - p.quad.y : (e._rot || 0), op = e.visible === false ? 0 : e._op;
        /* netezire adaptiva: masina trimite datele la un ritm al ei; glisam acul cam cat tine un interval, ca
           sa nu mearga in trepte (tau mic) si nici sa ramana in urma (tau mare) */
        if (p.tgt !== ang) { if (p.tgtAt) p.int = p.int * 0.7 + Math.min(300, now - p.tgtAt) * 0.3; p.tgt = ang; p.tgtAt = now; }
        var k = 1 - Math.exp(-dt / Math.max(TAU_MS, Math.min(TAU_MAX, p.int * 0.55)));
        p.cur = (p.cur == null || Math.abs(ang - p.cur) < 0.05) ? ang : p.cur + (ang - p.cur) * k;
        if (p.follow) {   // aceeasi netezire ca linia barei: highlight-ul merge lipit de ea
          var tx = e._cx - p.quad.x;
          p.curX = (p.curX == null || Math.abs(tx - p.curX) < 0.05) ? tx : p.curX + (tx - p.curX) * k;
          if (p.sentAng == null || Math.abs(p.cur - p.sentAng) >= 0.5 || Math.abs(p.curX - p.sentX) >= 0.5 || (p.cur === ang && p.sentAng !== ang)) {
            if (p.sentAng == null) cr.uniform(p.ref, 'u_ang', [Math.round((e._rot || 0) * Math.PI / 180 * 100000) / 100000]);
            cr.uniform(p.ref, 'u_pivot', [Math.round(p.curX * 10) / 10, Math.round(p.cur * 10) / 10]);
            p.sentAng = p.cur; p.sentX = p.curX; G.sent++;
          }
        } else
        if (p.sentAng == null || Math.abs(p.cur - p.sentAng) >= SEND_DEG || (p.cur === ang && p.sentAng !== ang)) {
          if (p.bar) cr.uniform(p.ref, 'u_tip', [Math.round(p.cur * 10) / 10]);
          else cr.uniform(p.ref, 'u_ang', [Math.round((p.cur * Math.PI / 180 + p.off) * 100000) / 100000]);
          p.sentAng = p.cur; G.sent++;
        }
        if (p.bar) G.sent += barColors(p, e);
        if (p.sentOp == null || Math.abs(op - p.sentOp) >= 0.01) {
          if (p.bar) { var bs = R.mbar.style(e); cr.uniform(p.ref, 'u_fill', [bs.ab, bs.at, bs.glow, op]); }
          else cr.uniform(p.ref, 'u_op', [op]);
          p.sentOp = op; G.sent++;
        }
      }
    } catch (e2) { endBatches(); G.fail('tick: ' + (e2 && e2.message || e2)); }
    endBatches();
    var h1 = process.hrtime(h0); G.tickUs += h1[0] * 1e6 + h1[1] / 1e3; G.ticks++;
  }
  function endBatches() { for (var i = 0; i < pieces.length; i++) { var c = clOf(pieces[i]); if (c && c.endBatch) c.endBatch(); } }
  function tickText(p, e, sig) {
    var c = p.cl, hidden = e.visible === false || e._op <= 0, str = hidden ? '' : String(R.applyTokens(sig, R.richMark(e.text || '')));
    var col = R.colAlpha(e.color || '#ffffff', e._op), ck = col.join(',');
    if (str !== p.lastStr) {
      var L = layoutText(p, str);
      c.uniform(p.ref, 'u_g', L.g, { type: 'vec4' }); c.uniform(p.ref, 'u_d', L.d, { type: 'vec4' }); c.uniform(p.ref, 'u_n', [L.n]);
      p.lastStr = str; G.sent += 3; p.nsent++;
    }
    if (ck !== p.lastCol) { c.uniform(p.ref, 'u_col', [col[0] / 255, col[1] / 255, col[2] / 255, col[3] / 255]); p.lastCol = ck; G.sent++; }
  }
  G.tick = tick;

  /* evenimentele renderer-ului pentru straturile noastre */
  function ownerOf(ref, ci) { ci = ci || 0; for (var i = 0; i < pieces.length; i++) { var p = pieces[i]; if ((p.ci || 0) === ci && (p.ref === ref || p.srcRef === ref || p.maskRef === ref)) return p; } return null; }
  G.owns = function (ref, ci) { return !!ownerOf(ref, ci); };
  /* textul poate cadea singur (ramane pe CPU) fara sa oprim acele */
  G.failText = function (why) {
    if (G.failed) return;
    G.failed = 'text: ' + why; log('GPU TEXT OPRIT -> text pe CPU: ' + why);
    G.drop();
    if (opts.onTextFail) opts.onTextFail(why); else if (opts.onFail) opts.onFail(why);
  };
  G.event = function (ref, state, reason, ci) {
    if (!ci && ref && ref === pop.ref) { if (state === 'error') popFail(reason || 'error'); return; }
    var p = ownerOf(ref, ci); if (!p) return;
    if (state === 'error' && p.shift && opts.onShiftFail) { shiftOff = reason || 'error'; G.drop(); return opts.onShiftFail(shiftOff); }
    G.states[(p.ci || 0) + ':' + ref] = state + (reason ? '(' + reason + ')' : '');
    if (state === 'error') { if (p.text) G.failText('strat ' + ref + ': ' + (reason || 'error')); else G.fail('strat ' + ref + ': ' + (reason || 'error')); }
  };
  G.shownCount = function () { return pieces.filter(function (p) { return /^shown/.test(G.stateOf(p)); }).length; };
  G.unshown = function () { return pieces.filter(function (p) { return !/^shown/.test(G.stateOf(p)); }); };

  function dropRefs() {
    pieces.forEach(function (p) { try { if (p.ref) clOf(p).drop(p.ref); } catch (e) {} });
    pieces.forEach(function (p) {
      try { if (p.srcRef) clOf(p).drop(p.srcRef); if (p.maskRef) clOf(p).drop(p.maskRef); } catch (e) {}
      p.ref = p.srcRef = p.maskRef = 0;
    });
  }
  G.drop = function () {
    if (timer) { clearInterval(timer); timer = null; }
    G.live = false;
    if (cr) { popDrop(); dropRefs(); }
    if (pop.on) setPopFlag(false);
  };
  return G;
}

module.exports = { create: createGpu, shiftCandidate: shiftCandidate, shiftBitmap: shiftBitmap, FS: FS, BAR_FS: BAR_FS, TEXT_FS: TEXT_FS, popBitmap: popBitmap, textCandidate: textCandidate, pad4: pad4, candidate: candidate, barCandidate: barCandidate, followCandidate: followCandidate };
