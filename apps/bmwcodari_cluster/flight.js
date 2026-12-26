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
    o.raw = mb(parseFloat(read(d + (cgV2 ? '/memory.current' : '/memory.usage_in_bytes'))));
    /* memory.usage_in_bytes numara si cache-ul de fisiere: Linux il umple pana la limita si il elibereaza singur cand e nevoie, deci aratau mereu ~99% 'plin'.
       Memoria cu adevarat folosita = total - cache inactiv (acesta se da inapoi fara nicio problema). Pe ea se iau toate deciziile. */
    var inact = /(?:^|\n)(?:total_)?inactive_file (\d+)/.exec(read(d + '/memory.stat'));
    o.cache = inact ? mb(+inact[1]) : null;
    o.used = (o.raw != null && o.cache != null) ? Math.max(0, o.raw - o.cache) : o.raw;
    if (cgV2) { var m = /(?:^|\n)max (\d+)/.exec(read(d + '/memory.events')); o.fail = m ? +m[1] : null; }
    else { var f = parseInt(read(d + '/memory.failcnt'), 10); o.fail = isFinite(f) ? f : null; }
  }
  var a = /MemAvailable:\s+(\d+)/.exec(read('/proc/meminfo'));
  if (a) o.free = Math.round(+a[1] / 1024);
  return o;
}
function memText() { var m = memInfo(); return 'limita aplicatie=' + show(m.limit) + 'MB folosit=' + show(m.used) + 'MB (cu cache=' + show(m.raw) + 'MB) refuzuri=' + show(m.fail) + ' | liber in sistem=' + show(m.free) + 'MB'; }

/* numele aplicatiei fiecarui proces, citit o singura data: /proc/<pid>/cmdline se citeste din memoria acelui proces,
   deci pentru unul mutat in swap ar fi adus inapoi de pe disc la fiecare citire */
var APPS = {};
function appOf(pid, name) {
  var key = pid + ':' + name;
  if (APPS[key] !== undefined) return APPS[key];
  var cmd = read('/proc/' + pid + '/cmdline').split('\u0000').slice(1).join(' ');
  var cwd = ''; try { cwd = fs.readlinkSync('/proc/' + pid + '/cwd'); } catch (e) {}
  var app = /apps?\/([A-Za-z0-9_.\-]+)/.exec(cmd) || /apps?\/([A-Za-z0-9_.\-]+)/.exec(cwd);
  if (!app) { var last = cmd.split(' ').filter(function (a) { return a && a.charAt(0) !== '-'; })[0] || cwd; last = last.replace(/\/+$/, '').split('/').slice(-2).join('/'); if (last) app = [last, last]; }
  return (APPS[key] = app ? app[1] : (name || '?'));
}

/* ce umple limita de memorie: felurile de memorie din cgroup si cele mai mari procese din el */
function cgDetail() {
  var d = findCgroup(), L = [];
  if (!d) return L;
  var st = {};
  read(d + '/memory.stat').split('\n').forEach(function (l) { var p = l.split(' '); if (p.length === 2) st[p[0]] = +p[1]; });
  function k(a, b) { var v = st['total_' + a] != null ? st['total_' + a] : (st[a] != null ? st[a] : st[b]); return show(v == null ? null : Math.round(v / 1048576)); }
  L.push('in limita: programe=' + k('rss', 'anon') + 'MB cache=' + k('cache', 'file') + 'MB partajat(shm)=' + k('shmem', 'shmem') + 'MB cache inactiv=' + k('inactive_file', 'inactive_file') + 'MB');
  var procs = read(d + '/cgroup.procs').split('\n').filter(Boolean), list = [], n = 0;
  for (var i = 0; i < procs.length && i < 150; i++) {
    var s = read('/proc/' + procs[i] + '/status'), r = /VmRSS:\s+(\d+)/.exec(s), nm = /Name:\s+(.+)/.exec(s);
    if (!r) continue;
    list.push({ mb: Math.round(+r[1] / 1024), nm: appOf(procs[i], nm ? nm[1] : '?') + (+procs[i] === process.pid ? '(noi)' : '') }); n++;
  }
  list.sort(function (a, b) { return b.mb - a.mb; });
  if (n) L.push('procese(' + n + '): ' + list.slice(0, 8).map(function (p) { return p.nm + '=' + p.mb; }).join(' '));
  return L.map(mask);
}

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
        try { cgDetail().forEach(function (l) { note(l); }); } catch (e) {}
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
function postmortem(prevBB, prevEV, crashNote, prevCG) {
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
  if (prevDeath) prevDeath.split('\n').slice(0, 5).forEach(function (l) { L.push('la oprire: ' + l); });
  prevBB.slice(-3).forEach(function (l) { L.push(l); });
  prevEV.slice(-3).forEach(function (l) { L.push('ev ' + l); });
  if (prevCG && prevCG.at) {
    L.push('=== CE UMPLEA MEMORIA (ultima citire, acum ' + prevCG.at + ', folosit/limita=' + prevCG.limit + '):');
    (prevCG.lines || []).forEach(function (l) { L.push(l); });
  }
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

module.exports = { hook: hook, memInfo: memInfo, memText: memText, cgDetail: cgDetail, postmortem: postmortem, journal: journal, mask: mask };
