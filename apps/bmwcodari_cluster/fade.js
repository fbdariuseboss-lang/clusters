'use strict';
/**
 * fade.js - fade-in la pornirea unui bord.
 * cluster-render estompeaza singur doar straturile image/video; acele, barele si textele de pe GPU sunt "effect" si nu au
 * opacity, asa ca le adaugam in shader un factor u_fade. Totul sta la 0 cat se incarca bordul (se vede bordul BMW),
 * apoi urca impreuna la 1.
 *   attach(client)  inainte sa se creeze straturile lui
 *   arm()           bord nou: tot ce avem devine invizibil
 *   go()            bordul e gata: urca in FADE_MS
 * Node 8.16.2.
 */
var FADE_MS = 900, STEP_MS = 50, MAX_WAIT_MS = 30000;   // doar plasa: bordul se arata cand TOT e gata (main.js), nu dupa un timp fix

function wrapShader(fs) {
    if (typeof fs !== 'string' || !/void\s+main\s*\(\s*\)/.test(fs)) return null;
    return fs.replace(/void\s+main\s*\(\s*\)/, 'void fade_main()') +
        '\nuniform float u_fade;\nvoid main() { fade_main(); gl_FragColor.a *= u_fade; }\n';
}

function create(log) {
    var layers = [], k = 1, armed = false, ramp = null, guard = null, settle = null;

    function put(l) {
        try {
            if (l.image) l.client.set(l.ref, { opacity: k });
            else l.client.uniform(l.ref, 'u_fade', [k]);
        } catch (e) { /* strat disparut */ }
    }
    function all(v) {
        k = v;
        layers = layers.filter(function (l) { return l.client.layers.has(l.ref); });
        layers.forEach(put);
    }
    function clear() {
        if (ramp) clearInterval(ramp);
        if (guard) clearTimeout(guard);
        if (settle) clearTimeout(settle);
        ramp = guard = settle = null;
    }
    function run() {
        var t0 = Date.now();
        clear();
        ramp = setInterval(function () {
            var p = Math.min(1, (Date.now() - t0) / FADE_MS);
            all(Math.round(p * p * (3 - 2 * p) * 100) / 100);   // pornire si oprire line
            if (p >= 1) { clear(); log('fade-in gata'); }
        }, STEP_MS);
    }

    return {
        attach: function (client) {
            var image = client.image, effect = client.effect;
            client.image = function (opts) {
                var ref = image.call(client, opts);
                if (ref) { var l = { client: client, ref: ref, image: true }; layers.push(l); if (k < 1) put(l); }
                return ref;
            };
            client.effect = function (opts) {
                var fs = wrapShader(opts && opts.fs);
                if (!fs) return effect.call(client, opts);
                var ref = effect.call(client, Object.assign({}, opts, { fs: fs }));
                if (ref) { var l = { client: client, ref: ref, image: false }; layers.push(l); put(l); }   // si la 1: un uniform nesetat e 0
                return ref;
            };
        },
        arm: function () {
            clear();
            armed = true;
            all(0);
            /* orice s-ar intampla la incarcare, bordul nu ramane invizibil */
            guard = setTimeout(function () { if (armed) { armed = false; log('fade-in: incarcarea dureaza, pornesc oricum'); run(); } }, MAX_WAIT_MS);
        },
        /* instant=true: fara animatie (Opening animation = OFF), dar tot dupa incarcare completa.
           o mica pauza ca piesele urcate sa ajunga pe ecran inainte sa urcam opacitatea */
        go: function (instant) {
            if (!armed) return;
            armed = false;
            clear();
            settle = setTimeout(instant ? function () { clear(); all(1); log('bord afisat (fara animatie)'); } : run, 250);
        },
        waiting: function () { return armed; },
        value: function () { return k; }
    };
}

module.exports = { create: create, wrapShader: wrapShader };
