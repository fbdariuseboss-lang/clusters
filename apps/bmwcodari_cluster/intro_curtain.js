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
    var M = {}, c = null, dead = '', L = 0, R = 0, ready = false, hid = true;

    function strip(mirror) {
        var b = Buffer.alloc(SW * 4);
        for (var x = 0; x < SW; x++) {
            var a = x < SOLID ? 255 : Math.round(255 * (1 - (x - SOLID + 1) / (SW - SOLID + 1)));
            var i = (mirror ? SW - 1 - x : x) * 4;
            b[i] = 0; b[i + 1] = 0; b[i + 2] = 0; b[i + 3] = a;
        }
        return b;
    }
    function make() {
        try {
            var base = { target: 'panel', klass: 'overlay', z: 66, y: 0, w: 1180, h: H, iw: SW, ih: 1, sampling: 'bilinear', opacity: 0 };
            L = c.image(Object.assign({}, base, { x: 0 }));
            R = c.image(Object.assign({}, base, { x: W - 1180 }));
            if (!L || !R) { dead = 'straturile au fost refuzate'; return; }
            c.pixels(L, null, strip(false)); c.pixels(R, null, strip(true));
            ready = true; hid = true;
            o.log('cortina pregatita');
        } catch (e) { dead = String(e && e.message || e); }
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
            if (!s) { c.set(L, { opacity: 0 }); c.set(R, { opacity: 0 }); hid = true; return true; }
            var open = Math.max(0, Math.min(1, s.r)), w = Math.round(1180 * (1 - open));
            if (w < 4) { if (!hid) { c.set(L, { opacity: 0 }); c.set(R, { opacity: 0 }); hid = true; } return true; }
            hid = false;
            c.set(L, { x: 0, w: w, opacity: s.a });
            c.set(R, { x: W - w, w: w, opacity: s.a });
            return true;
        } catch (e) { dead = String(e && e.message || e); return false; }
    };
    return M;
};
