'use strict';
/**
 * intro_curtain.js - cortina animatiei de deschidere "Din centru spre margini".
 * Doua straturi negre (stanga / dreapta) cu margine moale, pe o conexiune proprie (<id>_4), deasupra tuturor straturilor bordului.
 * La inceputul animatiei ecranul se innegreste scurt (bordul inca e invizibil), apoi cortina se deschide dinspre mijloc spre margini
 * si arata bordul: mai intai centrul (panouri, widget), apoi laturile (barele intra din margini).
 * Imaginea fiecarui strat are doar 64x1 pixeli (256 octeti), marita de placa video: costa aproape nimic.
 *   warm()           deschide conexiunea si pregateste straturile (ascunse)
 *   update({a,r})    a = cat de neagra e cortina (0..1), r = cat s-a deschis (0 = acopera tot, 1 = deschisa)
 *   update(null)     gata: straturile se sterg
 * Daca serviciul nu le primeste, update() intoarce false si animatia ramane doar cu fade-uri. Node 8.16.2.
 */
var W = 1920, H = 720, SW = 64, SOLID = 52;   // din cei 64 px ai imaginii, primii 52 sunt opaci, ultimii 12 sunt marginea moale

module.exports = function (o) {
    var M = {}, c = null, dead = '', P = { L: null, R: null }, ready = false, hid = true, hole = null, last = {};

    function strip(mirror) {
        var b = Buffer.alloc(SW * 4);
        for (var x = 0; x < SW; x++) {
            var a = x < SOLID ? 255 : Math.round(255 * (1 - (x - SOLID + 1) / (SW - SOLID + 1)));
            var i = (mirror ? SW - 1 - x : x) * 4;
            b[i] = 0; b[i + 1] = 0; b[i + 2] = 0; b[i + 3] = a;
        }
        return b;
    }
    function solid() { return Buffer.from([0, 0, 0, 255]); }
    function make() {
        try {
            var base = { target: 'panel', klass: 'overlay', z: 66, x: 0, y: 0, w: 4, h: 4, sampling: 'bilinear', opacity: 0 }, ok = true;
            ['L', 'R'].forEach(function (k) {
                var mk = function (iw, buf) { var r = c.image(Object.assign({}, base, { iw: iw, ih: 1 })); if (!r) ok = false; else c.pixels(r, null, buf); return r; };
                // T = sus, B = jos (la decupaj), E = banda din dreptul decupajului cu margine moale, S = banda neagra plina de langa decupaj
                P[k] = { T: mk(SW, strip(k === 'R')), B: mk(SW, strip(k === 'R')), E: mk(SW, strip(k === 'R')), S: mk(1, solid()) };
            });
            if (!ok) { dead = 'straturile au fost refuzate'; return; }
            last = {}; ready = true; hid = true;
            o.log('cortina pregatita' + (hole ? ' (cu decupaj fabrica)' : ''));
        } catch (e) { dead = String(e && e.message || e); }
    }
    // decupajul "STOCK (fabrica)" al bordului: cortina NU il acopera (se vede ecranul masinii prin el)
    M.hole = function (r) {
        hole = (r && r.w > 0 && r.h > 0) ? { x0: Math.max(0, Math.round(r.x)), y0: Math.max(0, Math.round(r.y)), x1: Math.min(W, Math.round(r.x + r.w)), y1: Math.min(H, Math.round(r.y + r.h)) } : null;
    };
    function put(ref, x, y, w, h, op) {
        var vis = w >= 1 && h >= 1 && op > 0, k = vis ? [Math.round(x), Math.round(y), Math.round(w), Math.round(h), Math.round(op * 100)].join() : 'x';
        if (last[ref] === k) return; last[ref] = k;
        if (!vis) c.set(ref, { opacity: 0 }); else c.set(ref, { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), opacity: op });
    }
    function side(k, a, b, op) {   // L: marginea moale e la capatul din dreapta (b); R: la cel din stanga (a)
        var p = P[k], hh = hole;
        if (!hh || b <= hh.x0 || a >= hh.x1) {   // nu atinge decupajul
            put(p.T, a, 0, b - a, H, op); put(p.B, 0, 0, 0, 0, 0); put(p.E, 0, 0, 0, 0, 0); put(p.S, 0, 0, 0, 0, 0); return;
        }
        var my = hh.y0, mh = hh.y1 - hh.y0;
        put(p.T, a, 0, b - a, hh.y0, op); put(p.B, a, hh.y1, b - a, H - hh.y1, op);
        if (k === 'L') {
            put(p.S, a, my, hh.x0 - a, mh, op);
            put(p.E, hh.x1, my, b - hh.x1, mh, op);
        } else {
            put(p.S, hh.x1, my, b - hh.x1, mh, op);
            put(p.E, a, my, hh.x0 - a, mh, op);
        }
    }
    M.warm = function () {
        if (c || dead) return;
        try {
            c = o.connect();
            c.on('error', function (e) { dead = String(e && e.message || e); ready = false; });
            c.on('refused', function (op, ref, reason) { dead = op + ': ' + reason; ready = false; o.log('cortina refuzata (' + dead + ') -> doar fade-uri'); });
            c.on('disconnected', function () { ready = false; L = R = 0; c = null; });
            c.on('ready', make);
            c.connect();
        } catch (e) { dead = String(e && e.message || e); c = null; }
    };
    M.ok = function () { return ready && !dead; };
    M.update = function (s) {
        if (!ready || dead || !c) return false;
        try {
            if (!s) { if (!hid) { side('L', 0, 0, 0); side('R', W, W, 0); } hid = true; return true; }
            var open = Math.max(0, Math.min(1, s.r)), w = Math.round(1180 * (1 - open));
            if (w < 4) { if (!hid) { side('L', 0, 0, 0); side('R', W, W, 0); hid = true; } return true; }
            hid = false;
            side('L', 0, w, s.a); side('R', W - w, W, s.a);
            return true;
        } catch (e) { dead = String(e && e.message || e); return false; }
    };
    return M;
};
