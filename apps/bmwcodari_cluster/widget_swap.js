'use strict';
/**
 * widget_swap.js - schimbarea de widget dintr-o bucata. Node 8.16.2.
 * Vechiul widget ramane intreg pe ecran (piesele lui GPU inghetate, harta pe loc) cat cadrul cu widgetul nou e in drum;
 * abia dupa timpul de transfer apar textele / acele noi, harta si notificarea. Pana atunci BC nu mai schimba.
 * cluster-render nu confirma ce a primit: "gata" = socket golit + timpul de transfer estimat.
 * (Un strat ascuns in care sa urcam widgetul nu incape: serviciul are 16 MB de pixeli pentru toti, imaginile conteaza dublu.)
 *   stari: render (astept cadrul) -> load (cadrul e in drum) -> gata
 */
var MARGIN_MS = 150, STUCK_MS = 10000;

module.exports = function (o) {
    var M = {}, s = null, hist = [], done = 0, ignored = 0, now = o.now || Date.now;

    function note(t) { hist.push(t); if (hist.length > 14) hist.shift(); o.log('widget: ' + t); }
    function age() { return s ? now() - s.t0 : 0; }
    function end(how) { note('#' + s.n + ' ' + how + ' dupa ' + age() + ' ms'); s = null; done++; o.freeze(false); }

    M.busy = function () {
        if (s && age() > STUCK_MS) { end('BLOCAT in starea ' + s.stage + ', renunt'); o.onFlip(); }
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
    M.sent = function (bytes, rate) {
        if (!s || s.stage !== 'render') return;
        var t = age(), wait = bytes ? Math.round(bytes / Math.max(1, rate)) + MARGIN_MS : 0;
        s.stage = 'load'; s.due = now() + wait;
        note('#' + s.n + ' randat in ' + t + ' ms, trimit ' + Math.round(bytes / 1024) + ' KB, astept ' + wait + ' ms');
    };

    M.tick = function (blocked) {
        if (!s || s.stage !== 'load' || blocked || now() < s.due) return;
        end('gata, schimbat');
        o.onFlip();
    };

    M.abort = function (why) { if (s) end('intrerupt (' + why + ')'); };

    M.lines = function () {
        return ['NOU WIDGET: schimbari=' + done + ' apasari ignorate=' + ignored + (s ? ' | acum #' + s.n + ' ' + s.stage + ' ' + age() + ' ms' : '')]
            .concat(hist.map(function (h) { return 'NOU WIDGET ' + h; }));
    };
    return M;
};
