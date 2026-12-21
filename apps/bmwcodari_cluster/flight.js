'use strict';
/* ============================================================================
   flight.js - "cutia neagra" care afla CUM a murit aplicatia.
   - SIGTERM / iesire: daca platforma cere oprirea, notam. Daca nu ramane nimic notat,
     a fost omorata fortat (memorie sau watchdog).
   - limita de memorie a aplicatiei (cgroup) si memoria libera a sistemului (doar citire).
   - dupa o cadere: liniile din jurnalul unitatii despre omorarea aplicatiei.
   Fara VIN / date personale: orice sir care arata a VIN este mascat.
   ============================================================================ */
var fs = require('fs');

var DEATH = '/tmp/bmwcodari_death.txt';

function read(p) { try { return String(fs.readFileSync(p, 'utf8')); } catch (e) { return ''; } }
function mask(s) { return String(s).replace(/\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}\b/g, '<VIN>'); }
function mb(n) { return (n > 0 && n < 1e12) ? Math.round(n / 1048576) : null; }
function show(v) { return v == null ? '?' : v; }

/* cgroup v1 (memory.limit_in_bytes) sau v2 (memory.max). Pe PC nu exista -> '?' */
var cgDir = null, cgV2 = false;
function findCgroup() {
  if (cgDir !== null) return cgDir;
  cgDir = '';
  read('/proc/self/cgroup').split('\n').forEach(function (l) {
    var p = l.split(':'); if (p.length < 3) return;
    var path = p.slice(2).join(':');
    if (p[1].split(',').indexOf('memory') >= 0) {
      [ '/sys/fs/cgroup/memory' + path, '/sys/fs/cgroup/memory' ].forEach(function (d) { if (!cgDir && read(d + '/memory.limit_in_bytes')) cgDir = d; });
    } else if (p[0] === '0' && !cgDir && read('/sys/fs/cgroup' + path + '/memory.max')) { cgDir = '/sys/fs/cgroup' + path; cgV2 = true; }
  });
  return cgDir;
}
function memInfo() {
  var o = { limit: null, used: null, fail: null, free: null }, d = findCgroup();
  if (d) {
    o.limit = mb(parseFloat(read(d + (cgV2 ? '/memory.max' : '/memory.limit_in_bytes'))));
    o.used = mb(parseFloat(read(d + (cgV2 ? '/memory.current' : '/memory.usage_in_bytes'))));
    if (cgV2) { var m = /(?:^|\n)max (\d+)/.exec(read(d + '/memory.events')); o.fail = m ? +m[1] : null; }
    else { var f = parseInt(read(d + '/memory.failcnt'), 10); o.fail = isFinite(f) ? f : null; }
  }
  var a = /MemAvailable:\s+(\d+)/.exec(read('/proc/meminfo'));
  if (a) o.free = Math.round(+a[1] / 1024);
  return o;
}
function memText() { var m = memInfo(); return 'limita aplicatie=' + show(m.limit) + 'MB folosit=' + show(m.used) + 'MB refuzuri=' + show(m.fail) + ' | liber in sistem=' + show(m.free) + 'MB'; }

/* ---- cum s-a oprit sesiunea anterioara ---- */
var prevDeath = read(DEATH).trim();
try { fs.unlinkSync(DEATH); } catch (e) {}
var hooked = false;
function note(s) { try { fs.appendFileSync(DEATH, new Date().toISOString().slice(11, 19) + ' ' + s + '\n'); } catch (e) {} }
function hook() {
  if (hooked) return; hooked = true;
  ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGQUIT'].forEach(function (sig) {
    try {
      process.on(sig, function () {
        note('SEMNAL ' + sig + ' | ' + memText());
        if (process.listeners(sig).length <= 1) process.exit(143);   // nimeni altcineva nu il trateaza: ne oprim, ca inainte
      });
    } catch (e) {}
  });
  process.on('exit', function (code) { note('IESIRE cod=' + code); });
}

function verdict() {
  if (/SEMNAL/.test(prevDeath)) return 'PLATFORMA A CERUT OPRIREA (' + (/SEMNAL (\w+)/.exec(prevDeath) || [])[1] + ') - nu e eroare de memorie din kernel';
  if (/IESIRE/.test(prevDeath)) return 'APLICATIA S-A INCHIS SINGURA (' + (/IESIRE (cod=\d+)/.exec(prevDeath) || [])[1] + ')';
  return 'OMORATA FORTAT, fara avertisment (memorie plina sau watchdog)';
}

/* pagina CADERE: construita din liniile cutiei negre ale sesiunii anterioare */
function postmortem(prevBB, prevEV, crashNote) {
  var last = prevBB[prevBB.length - 1] || '';
  if (!last || /bord=OFF/.test(last)) return null;
  var started = null, wasOff = false;
  prevBB.forEach(function (l) {
    var m = /rpm=(\d+)/.exec(l); if (!m) return;
    if (+m[1] < 300) wasOff = true; else if (wasOff && !started) started = l.slice(0, 8);
  });
  var L = [];
  L.push('VERDICT: ' + verdict());
  if (crashNote) L.push(crashNote);
  L.push('motor: ' + (started ? 'a PORNIT la ' + started + ', inainte de oprire' : (/rpm=(\d+)/.test(last) && +/rpm=(\d+)/.exec(last)[1] >= 300 ? 'era pornit' : 'era oprit / fara turatie')) + ' | ultima secunda scrisa: ' + last.slice(0, 8));
  if (prevDeath) L.push('la oprire: ' + prevDeath.split('\n').slice(-2).join(' ; '));
  prevBB.slice(-5).forEach(function (l) { L.push(l); });
  prevEV.slice(-3).forEach(function (l) { L.push('ev ' + l); });
  return L.map(mask);
}

/* dupa o cadere: cine a omorat-o, din jurnalul unitatii (doar citire, asincron) */
var KILL = /out of memory|oom[-_ ]?(kill|reaper)|invoked oom|killed process|lowmemory|memory pressure|watchdog|bmwcodari/i;
function journal(cb) {
  try {
    require('child_process').execFile('journalctl', ['--no-pager', '-n', '3000', '-o', 'short'], { timeout: 8000, maxBuffer: 6 * 1048576 }, function (err, out) {
      var all = String(out || '').split('\n').filter(function (l) { return KILL.test(l) && !/BWCDBG/.test(l); });
      if (all.length) return cb(all.slice(-5).map(function (l) { return mask('jurnal: ' + l.replace(/^\w+ +\d+ /, '').slice(0, 108)); }));
      cb([ 'jurnal: ' + (err ? 'nu pot citi (' + String(err.code || err.message).slice(0, 40) + ')' : 'nimic despre omorarea aplicatiei') ]);
    });
  } catch (e) { cb([ 'jurnal: nu pot citi' ]); }
}

module.exports = { hook: hook, memInfo: memInfo, memText: memText, postmortem: postmortem, journal: journal, mask: mask };
