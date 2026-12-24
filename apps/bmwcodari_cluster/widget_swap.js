'use strict';
/**
 * widget_swap.js - schimbarea de widget dintr-o bucata. Node 8.16.2.
 * Vechiul widget ramane intreg pe ecran (piesele lui GPU inghetate, harta pe loc) cat cadrul cu widgetul nou e in drum;
 * abia dupa timpul de transfer apar textele / acele noi, harta si notificarea. Pana atunci BC nu mai schimba.
 * cluster-render nu confirma ce a primit: "gata" = socket golit (toti octetii luati de cluster-render; 2MB in ~0,5 s,
 * fata de 1,3 s cat iesea din estimare) + MARGIN_MS ca sa-i deseneze. Fara socket de urmarit: timpul estimat.
 * (Un strat ascuns in care sa urcam widgetul nu incape: serviciul are 16 MB de pixeli pentru toti, imaginile conteaza dublu.)
 *   stari: render (astept cadrul) -> load (cadrul e in drum) -> gata
 * Cu strat ascuns (widget_curtain.js): load = urca stratul; apoi el apare, iar in `sharp` urca dedesubt cadrul intreg.
 */
var MARGIN_MS = 150, STUCK_MS = 10000;

module.exports = function (o) {
    var M = {}, s = null, hist = [], done = 0, ignored = 0, now = o.now || Date.now;

    function note(t) { hist.push(t); if (hist.length > 14) hist.shift(); o.log('widget: ' + t); }
    function age() { return s ? now() - s.t0 : 0; }
    function end(how) { note('#' + s.n + ' ' + how + ' dupa ' + age() + ' ms'); var h = s.hid; s = null; done++; o.freeze(false); if (h) h.drop(); }
    /* stratul ascuns a ajuns: apare, si abia acum trimitem cadrul intreg */
    function reveal() {
        s.stage = 'sharp'; s.out = 0; s.mark = null; s.bytes = 0; s.t1 = now();   // limita de blocaj porneste din nou
        note('#' + s.n + ' apare dupa ' + age() + ' ms (strat ascuns)');
        o.freeze(false);
        s.hid.show();                       // main trimite cadrul intreg si spune cat are
    }

    M.busy = function () {
        if (s && now() - (s.t1 || s.t0) > STUCK_MS) {
            if (s.hid && s.stage === 'load') reveal();      // cadrul intreg trebuie trimis oricum
            var flip = !s.hid;
            end('BLOCAT in starea ' + s.stage + ', renunt'); if (flip) o.onFlip();
        }
        return !!s;
    };
    M.stage = function () { return s ? s.stage : ''; };
    M.refusedPress = function (why) { ignored++; note((why || '?') + ' ignorat: ' + (s ? '#' + s.n + ' inca se incarca (' + s.stage + ', ' + age() + ' ms)' : 'bordul inca se incarca')); };

    M.start = function (label, why) {
        s = { n: done + 1, stage: 'render', t0: now() };
        o.freeze(true);
        note('#' + s.n + ' ' + (why || '?') + ' -> ' + label + ', pregatesc');
    };

    /* cadrul cu widgetul nou a fost trimis: bytes octeti, rate octeti/ms */
    M.sent = function (bytes, rate, hidden) {
        if (!s || s.stage !== 'render') return;
        var t = age(), wait = bytes ? Math.round(bytes / Math.max(1, rate)) + MARGIN_MS : 0;
        s.stage = 'load'; s.due = now() + wait;
        s.bytes = bytes; s.out = 0; s.hid = hidden || null;
        var real = !!((hidden ? hidden.pending : o.pending) && (hidden ? hidden.pending() : o.pending()) != null);
        note('#' + s.n + ' randat in ' + t + ' ms, trimit ' + Math.round(bytes / 1024) + ' KB, ' + (real ? 'astept sa plece' : 'astept ' + wait + ' ms'));
        if (real) watch(s);
    };

    /* verificare proprie la 30 ms: bucla bordului poate fi rara (la 5 FPS = 200 ms) */
    function watch(cur) {
        setTimeout(function () {
            if (s !== cur) return;
            M.tick(o.blocked ? o.blocked() : false);
            if (s === cur) watch(cur);
        }, 30);
    }

    M.tick = function (blocked) {
        if (!s || (s.stage !== 'load' && s.stage !== 'sharp')) return;
        var src = s.stage === 'load' && s.hid ? s.hid.pending : o.pending, q = src ? src() : null;
        /* in mers, dupa cadrul intreg pleaca mereu altele si coada nu se mai goleste (2-10 s in care BC era ignorat):
           urmarim doar octetii pana la sfarsitul cadrului intreg (semnul pus de o.mark) */
        if (s.stage === 'sharp' && s.bytes && o.mark) {
            if (s.mark == null) s.mark = o.mark();             // cadrul astepta in client (socket plin): semnul vine dupa
            var left = s.mark == null ? null : o.left(s.mark);
            if (left != null) { q = left; blocked = false; }
        }
        if (q == null) { if (blocked || now() < s.due) return; }
        else if (s.bytes) {
            if (blocked || q > 0) { s.out = 0; return; }
            if (!s.out) s.out = now();
            if (now() - s.out < MARGIN_MS) return;
        }
        if (s.stage === 'sharp') return end('clar, gata');
        if (s.hid) return reveal();
        end('gata, schimbat');
        o.onFlip();
    };

    /* cat are de trimis cadrul intreg, dupa aparitia stratului ascuns (pentru cand socketul nu spune) */
    M.base = function (bytes, rate) { if (s && s.stage === 'sharp') { s.bytes = bytes; s.due = now() + Math.round(bytes / Math.max(1, rate)) + MARGIN_MS; s.mark = o.mark ? o.mark() : null; } };

    M.abort = function (why) { if (s) end('intrerupt (' + why + ')'); };

    M.lines = function () {
        return ['NOU WIDGET: schimbari=' + done + ' apasari ignorate=' + ignored + (s ? ' | acum #' + s.n + ' ' + s.stage + ' ' + age() + ' ms' : '')]
            .concat(hist.map(function (h) { return 'NOU WIDGET ' + h; }));
    };
    return M;
};
