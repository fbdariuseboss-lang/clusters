'use strict';
/**
 * widget_curtain.js - widgetul nou se incarca intr-un strat ASCUNS, la jumatate de rezolutie, cat vechiul ramane pe ecran.
 * Cand a ajuns tot, stratul apare dintr-odata (odata cu textele si acele), apoi cadrul intreg urca dedesubt si stratul
 * dispare. Cere ~0,7 MB de date in plus la o schimbare si ~1,4 MB memorie de imagini cat dureaza. Node 8.16.2.
 * Conexiune separata (<id>_3): pe cea principala nu mai e loc de strat.
 *   warm()                        deschide conexiunea (din timp)
 *   prepare(cadru, zoneSchimbate) -> { bytes, pending, show, drop } sau null (atunci se trimite direct, ca in modul optimizat)
 */
var MIN_PIXELS = 100000, CORE = 30000, SIDE = 64, NEAR = 160;

module.exports = function (o) {
    var M = {}, c = null, dead = '', ref = 0;

    function drop() { if (ref && c) { try { c.drop(ref); } catch (e) { /* deja disparut */ } } ref = 0; }

    M.warm = function () {
        if (c || dead) return;
        try {
            c = o.connect();
            c.on('error', function (e) { o.log('conexiunea 3: ' + (e && e.message || e)); });
            c.on('refused', function (op, r, reason) { dead = String(reason || op); o.log('strat ascuns refuzat (' + dead + '): raman pe modul optimizat'); drop(); });
            c.connect();
        } catch (e) { dead = String(e && e.message || e); o.log('conexiunea 3: ' + dead); c = null; }
    };

    /* dreptunghiul widgetului: motorul raporteaza zonele redesenate in bucati. Pornim de la cele mari, apoi adaugam ce e
       langa ele (titlul, randul de jos); ce e departe (ceas etc.) pleaca oricum cu cadrul intreg. */
    function changedBox(rects, W, H) {
        var x0 = W, y0 = H, x1 = 0, y1 = 0, i, r;
        for (i = 0; i < rects.length; i++) {
            r = rects[i];
            if (r.w * r.h < CORE) continue;
            x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
        }
        if (x1 <= x0) return null;
        var cx0 = x0 - SIDE, cx1 = x1 + SIDE, cy0 = y0 - NEAR, cy1 = y1 + NEAR;
        for (i = 0; i < rects.length; i++) {
            r = rects[i];
            if (r.x < cx0 || r.x + r.w > cx1 || r.y < cy0 || r.y + r.h > cy1) continue;
            x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h);
        }
        var b = { x: x0, y: y0, w: (x1 - x0 + 1) & ~1, h: (y1 - y0 + 1) & ~1 };
        if (b.x + b.w > W) b.w -= 2;
        if (b.y + b.h > H) b.h -= 2;
        return b.w * b.h < MIN_PIXELS ? null : b;
    }

    /* jumatate de rezolutie (media a 2x2 pixeli), opac: prin el nu trebuie sa se vada widgetul vechi */
    function half(src, W, b) {
        var w = b.w / 2, h = b.h / 2, out = Buffer.allocUnsafe(w * h * 4), o2 = 0;
        for (var y = 0; y < h; y++) {
            var a = ((b.y + 2 * y) * W + b.x) * 4, d = a + W * 4;
            for (var x = 0; x < w; x++, a += 8, d += 8, o2 += 4) {
                out[o2] = (src[a] + src[a + 4] + src[d] + src[d + 4]) >> 2;
                out[o2 + 1] = (src[a + 1] + src[a + 5] + src[d + 1] + src[d + 5]) >> 2;
                out[o2 + 2] = (src[a + 2] + src[a + 6] + src[d + 2] + src[d + 6]) >> 2;
                out[o2 + 3] = 255;
            }
        }
        return out;
    }

    M.prepare = function (src, rects, W, H) {
        M.warm();
        if (dead || !c || !c.ready) { o.log('strat ascuns indisponibil: ' + (dead || 'conexiunea nu e gata')); return null; }
        try {
            drop();
            var t = Date.now(), b = changedBox(rects, W, H);
            if (!b) return null;                                     // schimbare mica: merge direct
            ref = c.image({ target: 'panel', klass: 'overlay', z: 50, x: b.x, y: b.y, w: b.w, h: b.h, iw: b.w / 2, ih: b.h / 2, opacity: 0 });
            if (!ref) return null;
            var px = half(src, W, b), mine = ref;
            c.pixels(ref, null, px);
            o.log('strat ascuns ' + b.w + 'x' + b.h + ', ' + Math.round(px.length / 1024) + ' KB, pregatit in ' + (Date.now() - t) + ' ms');
            return {
                bytes: px.length,
                pending: function () { return c && c.sock ? c.sock.bufferSize : null; },
                show: function () { if (ref === mine && c) c.set(mine, { opacity: 1 }); },
                drop: function () { if (ref === mine) drop(); }
            };
        } catch (e) { o.log('strat ascuns: ' + (e && e.message || e)); drop(); return null; }
    };

    return M;
};
