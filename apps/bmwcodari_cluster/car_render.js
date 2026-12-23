'use strict';
/* Stratul "Masina mea": porneste car_worker.js (proces separat, cu prioritate mica), ia poza gata facuta si o da
   motorului ca imagine. Pornit numai cand bordul are stratul. Node 8. */
var fs = require('fs'), path = require('path'), spawn = require('child_process').spawn;
var DELAY_MS = 8000, RETRY_MS = 30000, TRIES = 20, KILL_MS = 150000, KEY = 'car:1';

module.exports = function (deps) {
    var M = {}, img = null, state = 'nepornit', logs = [], started = false, tries = 0, child = null;
    var base = (deps.dir || '/tmp') + '/bmwcodari_car', delay = deps.delay === undefined ? DELAY_MS : deps.delay;

    function note(t) { logs.push(t); if (logs.length > 8) logs.shift(); deps.note('masina: ' + t); }
    function later(ms) { var t = setTimeout(run, ms); if (t.unref) t.unref(); }
    function load() {
        var m = JSON.parse(fs.readFileSync(base + '.json', 'utf8')), d = fs.readFileSync(base + '.rgba');
        if (d.length !== m.w * m.h * 4) throw new Error('poza incompleta');
        img = { w: m.w, h: m.h, data: new Uint8Array(d.buffer, d.byteOffset, d.length) };
    }
    function finish(text) {
        var lines = text.split('\n').filter(Boolean), last = lines.pop() || 'err fara raspuns';
        lines.forEach(function (l) { note(l.replace(/^log /, '')); });
        note(last);
        if (/^ok /.test(last)) { try { load(); state = 'gata ' + img.w + 'x' + img.h; } catch (e) { state = 'eroare: ' + e.message; note(state); } return; }
        if (/^wait /.test(last) && ++tries < TRIES) { state = 'astept modelul (' + tries + ')'; later(RETRY_MS); return; }
        state = last.slice(0, 120);
    }
    function start(cmd, args) {
        var out = '', done = false, kill = null;
        function end(text) { if (done) return; done = true; clearTimeout(kill); child = null; finish(text); }
        child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        child.stdout.on('data', function (d) { out += d; });
        child.stderr.on('data', function (d) { out += 'log stderr ' + String(d).split('\n')[0].slice(0, 120) + '\n'; });
        child.on('error', function (e) {
            if (cmd === 'nice' && !done) { done = true; clearTimeout(kill); start(args[2], args.slice(3)); return; }   // fara nice: direct
            end(out + 'err nu porneste: ' + (e.code || e.message));
        });
        child.on('close', function (code) { end(out || 'err oprit cu codul ' + code); });
        kill = setTimeout(function () { if (child) child.kill('SIGKILL'); end(out + 'err a durat peste ' + KILL_MS / 1000 + ' s'); }, KILL_MS);
        if (kill.unref) kill.unref();
    }
    function run() {
        state = 'lucrez';
        try { start('nice', ['-n', '19', process.execPath, path.join(__dirname, 'car_worker.js'), base]); }
        catch (e) { state = 'eroare: ' + e.message; note(state); }
    }

    M.start = function () { if (started) return; started = true; state = 'pornesc'; later(delay); };
    M.fill = function (o) {
        if (img) { if (!deps.R.hasImage(KEY)) deps.R.putImage(KEY, img.data, img.w, img.h); o.car_src = KEY; o.car_asp = img.h / img.w; o.car_lipsa = false; }
        else { o.car_src = null; o.car_lipsa = true; }
        return o;
    };
    M.line = function () { return ['NOU MASINA: ' + state].concat(logs.map(function (l) { return 'NOU MASINA ' + l.slice(0, 150); })); };
    M.state = function () { return state; };
    return M;
};
