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

/* ANIMATII DE DESCHIDERE (design.intro). k(t, info) = opacitatea stratului (0..1) la t secunde dupa ce TOT e incarcat.
   info.role: base (fundalul copt pe CPU: fundal, linii, cifre, widget imagini), bars (barele M), hl (highlight-urile
   lipite de bare), texte (texte pe GPU), misc (restul); info.x = pozitia pe orizontala (0..1920).
   Doar opacitate: pe unitate nu trimitem cadre intregi, doar cateva uniforme pe strat. */
function P(t, a, b) { var x = Math.max(0, Math.min(1, (t - a) / (b - a))); return 0.5 - 0.5 * Math.cos(Math.PI * x); }
function Pout(t, a, b) { var x = Math.max(0, Math.min(1, (t - a) / (b - a))); return 1 - Math.pow(1 - x, 3); }
var INTROS = {
    fade:   { ms: 1000, k: function (t) { return P(t, 0.05, 0.95); } },
    /* "Din centru spre margini": fundalul (cu panourile din mijloc) apare primul, barele de viteza / turatie intra din marginile
       laterale si se umplu (valorile urca spre 72 km/h / 3000 rpm si revin la cele reale), apoi highlight-urile si textele, la urma restul.
       slide(t, info) = deplasarea pe orizontala (px) a stratului; sweep(t) = valori fortate pentru bare si cifre (w = cat din ele conteaza). */
    center: { ms: 2750,
        k: function (t, i) { return i.role === 'bars' ? P(t, 0.30, 0.90) : (i.role === 'hl' || i.role === 'texte') ? P(t, 0.90, 1.45) : i.role === 'misc' ? P(t, 1.15, 1.70) : P(t, 0.05, 0.60); },
        slide: function (t, i) { return (i.role === 'bars' || i.role === 'hl') ? (i.x < 960 ? -1 : 1) * 500 * (1 - Pout(t, 0.30, 1.30)) : 0; },
        sweep: function (t) { var w = P(t, 0.8, 2.0) * (1 - P(t, 2.0, 2.7)); return w > 0 ? { v: 72, r: 3000, w: w } : null; },
        wipe: function (t) { return { a: P(t, 0.0, 0.18), r: Pout(t, 0.18, 1.45) }; } },   // cortina neagra: se inchide scurt, apoi se deschide dinspre mijloc
    sequence: { ms: 1850, k: function (t, i) {   // pe rand: fundal, bare, highlight, texte, rest
        return i.role === 'bars' ? P(t, 0.40, 0.80) : i.role === 'hl' ? P(t, 0.80, 1.10) : i.role === 'texte' ? P(t, 1.10, 1.50) : i.role === 'misc' ? P(t, 1.35, 1.80) : P(t, 0.0, 0.40); } },
    ltr:    { ms: 1900, k: function (t, i) {     // de la stanga la dreapta
        if (i.role === 'base') return P(t, 0.0, 0.55); var a = 0.2 + 0.9 * Math.max(0, Math.min(1, (i.x || 960) / 1920)); return P(t, a, a + 0.55); } }
};
var INTRO_NAMES = Object.keys(INTROS);

function create(log) {
    var layers = [], k = 1, armed = false, ramp = null, guard = null, settle = null;

    function put(l) {
        var kk = l.k == null ? k : l.k;
        try {
            if (l.image) l.client.set(l.ref, { opacity: kk });
            else l.client.uniform(l.ref, 'u_fade', [kk]);
        } catch (e) { /* strat disparut */ }
    }
    function all(v) {
        k = v;
        layers = layers.filter(function (l) { return l.client.layers.has(l.ref); });
        layers.forEach(function (l) { l.k = null; put(l); });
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
    /* animatia aleasa pe bord: fiecare strat isi are curba lui (dupa rol); un strat cu aceeasi valoare ca la pasul trecut nu se retrimite */
    function runIntro(name, roleOf, hooks) {
        var def = INTROS[name], t0 = Date.now(), SLOW = +(typeof process !== 'undefined' && process.env && process.env.BWC_INTRO_SLOW) || 1;   // SLOW: doar pentru teste in simulator (animatie incetinita)
        clear();
        layers = layers.filter(function (l) { return l.client.layers.has(l.ref); });
        layers.forEach(function (l) { var i = null; try { i = roleOf && roleOf(l.client, l.ref); } catch (e) {} l.info = i || { role: 'base', x: 960 }; l.sent = -1; l.dx = 0; try { var o0 = l.client.layers.get(l.ref).opts; l.x0 = o0.x; } catch (e2) { l.x0 = null; } });
        ramp = setInterval(function () {
            var t = (Date.now() - t0) / SLOW, done = t >= def.ms;
            layers.forEach(function (l) {
                var v = done ? 1 : Math.round(def.k(t / 1000, l.info) * 50) / 50;
                if (v !== l.sent) { l.sent = v; l.k = v; put(l); }
                if (def.slide && l.x0 != null) {
                    var dx = done ? 0 : Math.round(def.slide(t / 1000, l.info));
                    if (dx !== l.dx) { l.dx = dx; try { l.client.set(l.ref, { x: l.x0 + dx }); } catch (e3) { /* strat disparut */ } }
                }
            });
            if (hooks && hooks.sweep) hooks.sweep(done || !def.sweep ? null : def.sweep(t / 1000));
            if (hooks && hooks.curtain && def.wipe) hooks.curtain(done || t / 1000 > 1.5 ? null : def.wipe(t / 1000));
            if (done) { clear(); all(1); log('animatie "' + name + '" gata'); }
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
        go: function (intro, roleOf, hooks) {
            if (!armed) return;
            armed = false;
            clear();
            if (intro === true || !intro) { settle = setTimeout(function () { clear(); all(1); log('bord afisat (fara animatie)'); }, 250); return; }
            if (!INTROS[intro]) { settle = setTimeout(run, 250); return; }
            // tot ce e incarcat sta la 0; dupa o scurta pauza (piesele sa ajunga pe ecran) pornim animatia
            settle = setTimeout(function () { log('animatie "' + intro + '" porneste'); runIntro(intro, roleOf, hooks); }, 300);
        },
        waiting: function () { return armed; },
        value: function () { return k; }
    };
}

module.exports = { create: create, wrapShader: wrapShader, INTROS: INTRO_NAMES, DEFS: INTROS };
