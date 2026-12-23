'use strict';
/* Poza masinii, in PROCES SEPARAT (decodarea tine secunde si multa memorie: nu are voie in bucla bordului).
   DOAR CITIRE: modelul deschis de iDrive (HmiMain3D, kombi_model), tabelul de vopsele al masinii si codul de culoare.
   Cum se gasesc: din aplicatia unui prieten (cu acordul lui). Iesire: <baza>.rgba + <baza>.json; pe stdout linii
   "log ...", apoi "ok ...", "wait ..." (reincerc) sau "err ...". Node 8.
   Pentru teste: CAR_RAMRES=<fisier> CARPAINT_DIR=<folder> */
var fs = require('fs');
var out = process.argv[2], WIDTH = Number(process.env.CAR_WIDTH) || 640;

function say(t) { process.stdout.write(t + '\n'); }

function findModel() {
    if (process.env.CAR_RAMRES) return process.env.CAR_RAMRES;
    var pids = fs.readdirSync('/proc').filter(function (x) { return /^\d+$/.test(x); }), hmi = 0, denied = null;
    for (var i = 0; i < pids.length; i++) {
        var comm; try { comm = fs.readFileSync('/proc/' + pids[i] + '/comm', 'latin1').trim(); } catch (e) { continue; }
        if (comm !== 'HmiMain3D') continue;
        hmi++;
        var fds; try { fds = fs.readdirSync('/proc/' + pids[i] + '/fd'); } catch (e) { denied = e.code; continue; }
        for (var k = 0; k < fds.length; k++) {
            var l; try { l = fs.readlinkSync('/proc/' + pids[i] + '/fd/' + fds[k]); } catch (e) { denied = e.code; continue; }
            if (/\/kombi_model\/.+\.(zip|ramres)$/i.test(l)) return l;
        }
    }
    say('log HmiMain3D: procese=' + hmi + (denied ? ' acces refuzat (' + denied + ')' : ' fara model deschis'));
    return null;
}

function paint() {
    var CP = require('./car_paint.js'), table = null;
    var dirs = process.env.CARPAINT_DIR ? [process.env.CARPAINT_DIR] : ['/mnt/dataro/data/hmi/bmw/id7/widget', '/mnt/dataro/dataro1/hmi/bmw/id7/widget'];
    for (var i = 0; i < dirs.length && !table; i++) {
        try {
            var reg = CP.parseRegistry(fs.readFileSync(dirs[i] + '/VEHICLE_CARPAINT_colorregistry.pbc'));
            var vars = CP.parseVariants(fs.readFileSync(dirs[i] + '/variantregistry_ext_car.pbvar'));
            if (Object.keys(reg).length) table = { reg: reg, vars: vars };
        } catch (e) { say('log vopsele ' + dirs[i] + ': ' + (e.code || e.message)); }
    }
    if (!table) return null;
    var code = null;
    try {
        var fd = fs.openSync('/dev/shm/rawcodingdata', 'r'), b = Buffer.alloc(CP.CODE_OFF + 1);
        try { code = CP.codeOf(b.slice(0, fs.readSync(fd, b, 0, b.length, 0))); } finally { fs.closeSync(fd); }
    } catch (e) { say('log cod culoare: ' + (e.code || e.message)); }
    return CP.resolve(code, table.reg, table.vars);
}

try {
    var file = findModel();
    if (!file) say('wait niciun model de masina deschis');
    else {
        var st = fs.statSync(file), p = paint();
        say('log model ' + file + ' (' + Math.round(st.size / 1048576) + ' MB)');
        say('log vopsea ' + (p ? 'cod=' + p.code + ' ' + p.name + ' -> ' + p.suffix + ' (' + p.why + ')' : 'fara tabel: culoarea din model'));
        var key = [file, st.size, st.mtime.getTime(), p ? p.suffix : '-', WIDTH].join('|'), meta = null;
        try { meta = JSON.parse(fs.readFileSync(out + '.json', 'utf8')); } catch (e) { /* prima data */ }
        if (meta && meta.key === key && fs.statSync(out + '.rgba').size === meta.w * meta.h * 4) say('ok din memorie ' + meta.w + 'x' + meta.h);
        else {
            if (st.size > 200 * 1048576) throw new Error('model prea mare');
            var t0 = Date.now(), CI = require('./car_image.js'), raw = fs.readFileSync(file);
            var ram = /\.zip$/i.test(file) ? CI.readZipRamres(raw) : raw;
            if (!ram) throw new Error('arhiva fara .ramres');
            var bm = CI.carBitmap(ram, WIDTH, p);
            if (!bm) throw new Error('nu am gasit poza in model');
            fs.writeFileSync(out + '.rgba', bm.data);
            fs.writeFileSync(out + '.json', JSON.stringify({ key: key, w: bm.w, h: bm.h }));
            say('ok decodat ' + bm.w + 'x' + bm.h + ' in ' + (Date.now() - t0) + ' ms, atlas ' + bm.atlas + ', masca ' + (bm.mask || 'nu') + ', RSS ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB');
        }
    }
} catch (e) { say('err ' + String(e && e.message || e).slice(0, 160)); }
