'use strict';
/* Pasul 1 pentru "imaginea masinii din headunit": DOAR CITIRE, o singura data dupa pornire.
   Gaseste modelul masinii tinut deschis de sistemul BMW (kombi_model) si listeaza ce imagini are in el.
   Citeste numai antete si cateva zeci de KB (fara sa incarce fisierul in memorie). Nu citeste VIN. */
var fs = require('fs');

var PAINT_DIRS = ['/mnt/dataro/data/hmi/bmw/id7/widget', '/mnt/dataro/dataro1/hmi/bmw/id7/widget'];
var lines = [];
function mb(n) { return (n / 1048576).toFixed(1) + 'MB'; }

function readAt(fd, pos, len) {
  var b = Buffer.alloc(len), n = fs.readSync(fd, b, 0, len, pos);
  return n === len ? b : b.slice(0, n);
}

/* procesele sistemului care au deschis un fisier de model */
function openModel(proc) {
  var pids = fs.readdirSync(proc).filter(function (x) { return /^\d+$/.test(x); });
  var hmi = 0, denied = 0, found = [];
  pids.forEach(function (pid) {
    var comm = ''; try { comm = String(fs.readFileSync(proc + '/' + pid + '/comm')).trim(); } catch (e) { return; }
    if (!/^HmiMain/.test(comm)) return;
    hmi++;
    var fds; try { fds = fs.readdirSync(proc + '/' + pid + '/fd'); } catch (e) { denied++; return; }
    fds.forEach(function (f) {
      var l; try { l = fs.readlinkSync(proc + '/' + pid + '/fd/' + f); } catch (e) { return; }
      if (/kombi_model|\.ramres$/i.test(l) && found.indexOf(l) < 0) found.push(l);
    });
  });
  return { hmi: hmi, denied: denied, found: found };
}

/* lista din arhiva zip: doar "cuprinsul" de la sfarsitul fisierului */
function zipList(fd, size) {
  var tail = readAt(fd, Math.max(0, size - 65558), Math.min(size, 65558)), i = tail.length - 22;
  while (i >= 0 && tail.readUInt32LE(i) !== 0x06054b50) i--;
  if (i < 0) return null;
  var n = tail.readUInt16LE(i + 10), len = tail.readUInt32LE(i + 12), off = tail.readUInt32LE(i + 16);
  if (len > 2 * 1048576) return null;
  var cd = readAt(fd, off, len), p = 0, out = [];
  for (var k = 0; k < n && p + 46 <= cd.length; k++) {
    var nl = cd.readUInt16LE(p + 28);
    out.push({ name: cd.toString('utf8', p + 46, p + 46 + nl), method: cd.readUInt16LE(p + 10), csz: cd.readUInt32LE(p + 20), usz: cd.readUInt32LE(p + 24), lho: cd.readUInt32LE(p + 42) });
    p += 46 + nl + cd.readUInt16LE(p + 30) + cd.readUInt16LE(p + 32);
  }
  return out;
}

/* texturile dintr-un fisier ramres aflat la pozitia `base` (nume, dimensiuni, format) */
function ramresTextures(fd, base) {
  var head = readAt(fd, base, 200).toString('latin1'), g = head.indexOf('[GitHash:');
  if (head.indexOf('[RamsesVersion:') !== 0 || g < 0) return null;
  var end = head.indexOf(']\n', g) + 2, t = readAt(fd, base + end + 8, 8);
  var toc = t.readUInt32LE(0) + t.readUInt32LE(4) * 4294967296;
  var n = readAt(fd, base + toc, 4).readUInt32LE(0);
  if (n > 5000) return null;
  var table = readAt(fd, base + toc + 4, n * 36), out = [];
  for (var i = 0; i < n && (i + 1) * 36 <= table.length; i++) {
    var off = table.readUInt32LE(i * 36 + 28), size = table.readUInt32LE(i * 36 + 32);
    var h = readAt(fd, base + off, Math.min(size, 400));
    if (h.length < 24 || h.readUInt32LE(0) !== 3) continue;                 // 3 = textura
    var nl = h.readUInt32LE(4), o = 8 + nl;
    if (nl > 300 || o + 28 > h.length) continue;
    out.push({ name: h.toString('utf8', 8, o), comp: h.readUInt32LE(o), dsz: h.readUInt32LE(o + 8), w: h.readUInt32LE(o + 16), h: h.readUInt32LE(o + 20), fmt: h.readUInt32LE(o + 24) });
  }
  return out;
}

function describeTextures(list) {
  if (!list) { lines.push('NOU MASINA: nu pare fisier ramres (alt format)'); return; }
  list.sort(function (a, b) { return b.w * b.h - a.w * a.h; });
  lines.push('NOU MASINA: ' + list.length + ' texturi; cele mai mari:');
  list.slice(0, 6).forEach(function (x) { lines.push('NOU MASINA  ' + x.name.slice(-60) + ' ' + x.w + 'x' + x.h + ' format=' + x.fmt + ' lz4=' + x.comp + ' ' + mb(x.dsz)); });
}

function probeFile(path) {
  var fd = fs.openSync(path, 'r');
  try {
    var size = fs.fstatSync(fd).size;
    lines.push('NOU MASINA: fisier ' + path + ' ' + mb(size));
    if (!/\.zip$/i.test(path)) { describeTextures(ramresTextures(fd, 0)); return; }
    var list = zipList(fd, size);
    if (!list) { lines.push('NOU MASINA: zip necitibil'); return; }
    list.sort(function (a, b) { return b.usz - a.usz; });
    list.slice(0, 4).forEach(function (e) { lines.push('NOU MASINA  in zip: ' + e.name.slice(-60) + ' ' + mb(e.usz) + (e.method ? ' comprimat ' + mb(e.csz) : ' necomprimat')); });
    var r = list.filter(function (e) { return /\.ramres$/i.test(e.name); })[0];
    if (r && r.method === 0) {
      var lh = readAt(fd, r.lho, 30);
      describeTextures(ramresTextures(fd, r.lho + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28)));
    }
  } finally { fs.closeSync(fd); }
}

function paint(dirs, coding) {
  var seen = [];
  dirs.forEach(function (d) {
    ['VEHICLE_CARPAINT_colorregistry.pbc', 'variantregistry_ext_car.pbvar'].forEach(function (f) {
      try { seen.push(f + ' ' + Math.round(fs.statSync(d + '/' + f).size / 1024) + 'KB'); } catch (e) {}
    });
  });
  var code = '?';
  try { var fd = fs.openSync(coding, 'r'); try { var b = readAt(fd, 0x68, 1); if (b.length) code = String(b[0]); } finally { fs.closeSync(fd); } } catch (e) { code = 'necitibil (' + e.code + ')'; }
  lines.push('NOU MASINA: vopsea: ' + (seen.length ? seen.join(', ') : 'tabelul nu e unde il caut') + ' | cod culoare=' + code);
}

/* cautare pe disc: folderul kombi_model si tabelul de vopsea, oriunde ar fi. Doar citire, in portii mici (ca sa nu
   incarce procesorul), cu limite: cel mult 30000 de foldere, 9 niveluri, 90 de secunde. */
var ROOTS = ['/mnt', '/opt', '/var/opt', '/usr/share'];
/* ce model e masina (ex. G02, F98): doar coduri de serie de 3 caractere, nimic altceva din fisiere (fara VIN) */
var SERIES = /(?:^|[^A-Za-z0-9])([FGU]\d{2})(?![A-Za-z0-9])/g;
function codes(text, into) { var m; SERIES.lastIndex = 0; while ((m = SERIES.exec(text))) if (into.indexOf(m[1]) < 0 && into.length < 8) into.push(m[1]); return into; }
function modelLine(o) {
  var coding = [], procs = [];
  try { coding = codes(fs.readFileSync(o.coding || '/dev/shm/rawcodingdata').slice(0, 262144).toString('latin1'), []); } catch (e) {}
  try {
    var proc = o.proc || '/proc';
    fs.readdirSync(proc).forEach(function (pid) {
      if (!/^\d+$/.test(pid)) return;
      try { var c = String(fs.readFileSync(proc + '/' + pid + '/cmdline')).slice(0, 2000), m = /kombi_model\/([^\/\0 ]+)|(?:series|baureihe|carline)[=_ :-]+([FGU]\d{2})/i.exec(c); if (m) codes(' ' + (m[1] || m[2]).toUpperCase(), procs); } catch (e) {}
    });
  } catch (e) {}
  lines.push('NOU MODEL: din codare: ' + (coding.join(' ') || '-') + ' | din procese: ' + (procs.join(' ') || '-'));
}

function diskSearch(o, done) {
  var queue = (o.roots || ROOTS).map(function (r) { return { p: r, d: 0 }; }), seen = 0, t0 = Date.now(), models = [], paintDir = null, denied = [], over = '';
  function step() {
    for (var n = 0; n < 25 && queue.length; n++) {
      if (seen >= 30000 || Date.now() - t0 > 90000) { over = ' (oprita la limita)'; queue.length = 0; break; }
      var it = queue.shift(), names;
      try { names = fs.readdirSync(it.p); }
      catch (e) { if ((e.code === 'EACCES' || e.code === 'EPERM') && denied.length < 40) denied.push(it.p); continue; }
      seen++;
      for (var i = 0; i < names.length; i++) {
        var x = names[i], full = it.p + '/' + x;
        if (x === 'kombi_model') { if (models.indexOf(full) < 0) models.push(full); continue; }
        if (x === 'VEHICLE_CARPAINT_colorregistry.pbc') { paintDir = paintDir || it.p; continue; }
        if (/\.[A-Za-z0-9]{1,8}$/.test(x) || it.d >= 9) continue;           // are extensie: e fisier, nu intram
        queue.push({ p: full, d: it.d + 1 });
      }
    }
    if (queue.length) setTimeout(step, 15); else finish();
  }
  function finish() {
    try {
      lines.push('NOU DISC: ' + seen + ' foldere cautate in ' + Math.round((Date.now() - t0) / 1000) + 's' + over + ' | kombi_model=' + (models.length ? models.length : 'negasit'));
      modelLine(o);
      var hmi = denied.filter(function (p) { return /hmi|dataro|bmw/i.test(p); });
      if (denied.length) lines.push('NOU DISC: fara acces la ' + denied.length + ' foldere, ex: ' + (hmi.length ? hmi : denied).slice(0, 2).join(' , '));
      if (paintDir) { lines.push('NOU DISC: tabelul de vopsea e in ' + paintDir); paint([paintDir], o.coding || '/dev/shm/rawcodingdata'); }
      models.slice(0, 2).forEach(function (dir) { listModels(dir); });
    } catch (e) { lines.push('NOU DISC: ' + (e.code || e.message)); }
    if (done) done();
  }
  step();
}
function ls(p) { try { return fs.readdirSync(p); } catch (e) { lines.push('NOU DISC: ' + p + ': ' + (e.code || e.message)); return []; } }
function listModels(dir) {
  var series = ls(dir);
  lines.push('NOU DISC: ' + dir + ' -> ' + (series.join(' ') || 'gol').slice(0, 160));
  var mine = series.filter(function (x) { return /^(F98|G02)/i.test(x); });   // X4 M / X4
  if (!mine.length && series.length === 1) mine = series;
  mine.slice(0, 2).forEach(function (s) {
    var files = ls(dir + '/' + s);
    lines.push('NOU DISC: ' + s + ': ' + files.length + ' fisiere: ' + files.slice(0, 8).join(' ').slice(0, 150));
    var pick = files.filter(function (x) { return /\.(zip|ramres)$/i.test(x); })[0];
    if (pick) { try { probeFile(dir + '/' + s + '/' + pick); } catch (e) { lines.push('NOU MASINA: ' + pick + ': ' + (e.code || e.message)); } }
  });
}

/* kilometrajul total: cautam in lista de semnale a masinii nume care seamana (doar numele, nu se citeste nicio valoare) */
function catalogKm(file, done) {
  fs.readFile(file, 'utf8', function (err, txt) {
    var found = [], total = 0;
    if (err) lines.push('NOU KM: lista de semnale nu se poate citi (' + err.code + ')');
    else {
      var re = /[A-Za-z0-9_]*(odometer|kilomet|mileage|totaldistance|distancetotal|kmstand|wegstrecke|gesamtstrecke)[A-Za-z0-9_]*/gi, m, seen = {};
      while ((m = re.exec(txt))) {
        var a = txt.lastIndexOf('"de.bmw.', m.index), iface = a < 0 ? '?' : txt.slice(a + 8, txt.indexOf('"', a + 1));
        var k = iface.slice(-50) + ' > ' + m[0];
        if (seen[k]) continue;
        seen[k] = 1; total++;
        if (found.length < 25) found.push(k);
      }
      lines.push('NOU KM: ' + total + ' nume gasite in lista de semnale' + (total > found.length ? ' (primele ' + found.length + ')' : ''));
      found.forEach(function (x) { lines.push('NOU KM  ' + x); });
    }
    if (done) done();
  });
}

/* ---- HARDWARE: procesor, memorie, placa video + test de viteza (ca sa calibram simulatorul pe PC). Doar citire,
   fara serii sau VIN. ---- */
function txt(p) { try { return String(fs.readFileSync(p, 'utf8')).trim(); } catch (e) { return e.code === 'EACCES' || e.code === 'EPERM' ? '!' : ''; } }
function ls(p) { try { return fs.readdirSync(p); } catch (e) { return []; } }
function val(p) { var v = txt(p); return v === '' ? '-' : v === '!' ? 'fara acces' : v.split('\n')[0].slice(0, 40); }

function hwInfo(root) {
  var r = root || '', out = [];
  function add(s) { out.push(('NOU HW: ' + s).slice(0, 150)); }
  try {
    var c = txt(r + '/proc/cpuinfo'), model = /(?:^|\n)(?:model name|Processor|cpu model)\s*:\s*(.+)/.exec(c), hard = /(?:^|\n)Hardware\s*:\s*(.+)/.exec(c);
    var part = /(?:^|\n)CPU part\s*:\s*(\S+)/.exec(c), n = (c.match(/(^|\n)processor\s*:/g) || []).length, mhz = /(?:^|\n)cpu MHz\s*:\s*([\d.]+)/.exec(c);
    add('procesor: ' + (model ? model[1] : (part ? 'ARM part ' + part[1] : 'necunoscut')) + (hard ? ' | ' + hard[1] : '') + ' | nuclee=' + n + (mhz ? ' | acum ' + Math.round(+mhz[1]) + ' MHz' : ''));
    var F = r + '/sys/devices/system/cpu/cpu0/cpufreq/';
    add('frecventa kHz: max=' + val(F + 'cpuinfo_max_freq') + ' acum=' + val(F + 'scaling_cur_freq') + ' regim=' + val(F + 'scaling_governor') + ' | arhitectura=' + process.arch + ' nucleu=' + (txt(r + '/proc/sys/kernel/osrelease') || '?').slice(0, 30));
    var m = txt(r + '/proc/meminfo');
    var kb = function (k) { var x = new RegExp('(?:^|\\n)' + k + ':\\s+(\\d+)').exec(m); return x ? Math.round(+x[1] / 1024) + 'MB' : '?'; };
    add('RAM: total=' + kb('MemTotal') + ' liber=' + kb('MemAvailable') + ' swap=' + kb('SwapTotal'));
    var cg = txt(r + '/proc/self/cgroup').split('\n'), dir = {}, st = txt(r + '/proc/self/status'), al = /Cpus_allowed_list:\s*(\S+)/.exec(st);
    cg.forEach(function (l) { var p = l.split(':'); if (p.length >= 3) p[1].split(',').forEach(function (k) { dir[k] = p.slice(2).join(':'); }); });
    var mem = r + '/sys/fs/cgroup/memory' + (dir.memory || ''), cpu = r + '/sys/fs/cgroup/cpu' + (dir.cpu || '');
    add('limite aplicatii: memorie=' + val(mem + '/memory.limit_in_bytes') + ' cpu_quota=' + val(cpu + '/cpu.cfs_quota_us') + ' cpu_shares=' + val(cpu + '/cpu.shares') + ' nuclee_permise=' + (al ? al[1] : '?') + ' | incarcare=' + (txt(r + '/proc/loadavg').split(' ').slice(0, 3).join(' ') || '?'));
    var gpu = [];
    ls(r + '/sys/class/drm').filter(function (x) { return /^card\d+$/.test(x); }).forEach(function (card) {
      var d = r + '/sys/class/drm/' + card, u = txt(d + '/device/uevent'), drv = /DRIVER=(\S+)/.exec(u), id = /PCI_ID=(\S+)/.exec(u), of = /OF_COMPATIBLE_0=(\S+)/.exec(u);
      var f = txt(d + '/gt_max_freq_mhz');
      gpu.push(card + ' ' + (drv ? drv[1] : '?') + (id ? ' ' + id[1] : '') + (of ? ' ' + of[1] : '') + (f && f !== '!' ? ' max ' + f + 'MHz' : ''));
    });
    var k = r + '/sys/class/kgsl/kgsl-3d0/', km = txt(k + 'gpu_model'); if (km) gpu.push('kgsl ' + km + ' ' + val(k + 'max_gpuclk'));
    var pvr = txt(r + '/proc/pvr/version'); if (pvr) gpu.push('PowerVR ' + pvr.split('\n')[0].slice(0, 50));
    var mods = txt(r + '/proc/modules').split('\n').map(function (l) { return l.split(' ')[0]; }).filter(function (x) { return /i915|pvrsrv|galcore|mali|kgsl|nvidia|nvgpu|vc4|amdgpu|virtio_gpu/i.test(x); });
    add('placa video: ' + (gpu.join(' ; ') || 'nu apare in /sys') + (mods.length ? ' | module: ' + mods.join(',') : '') + ' | /dev/dri: ' + (ls(r + '/dev/dri').join(',') || '-'));
  } catch (e) { add('eroare: ' + (e.code || e.message)); }
  return out;
}

/* TEST DE VITEZA: aceleasi mici calcule rulate pe PC (Node 8) dau PC_MS; raportul = de cate ori e masina mai lenta.
   Cel mai bun din 9, cate unul la 60 ms, ca sa nu blocheze bordul. */
var PC_MS = [0.17, 2.1, 1.1];   // masurate pe PC-ul cu simulatorul, Node 8.16.2
function kernels() {
  var a = Buffer.alloc(256 * 256 * 4), b = Buffer.alloc(256 * 256 * 4), big = Buffer.alloc(4 * 1048576), big2 = Buffer.alloc(4 * 1048576), i;
  for (i = 0; i < a.length; i++) a[i] = (i * 7) & 255;
  var obj = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 'x', g: 'y', h: 8, i: 9, j: 10, k: 11, l: 12 };
  return [
    function () { for (var p = 0; p < a.length; p += 4) { var s = a[p + 3], t = 255 - s; b[p] = (a[p] * s + b[p] * t) >> 8; b[p + 1] = (a[p + 1] * s + b[p + 1] * t) >> 8; b[p + 2] = (a[p + 2] * s + b[p + 2] * t) >> 8; b[p + 3] = 255; } },
    function () { var k, n, e; for (n = 0; n < 8000; n++) { e = {}; for (k in obj) e[k] = obj[k]; e.a = n; } return e; },
    function () { for (var n = 0; n < 4; n++) { big.copy(big2); big2.copy(big); } }
  ];
}
function speedTest(done) {
  var out = [], K;
  try { K = kernels(); } catch (e) { out.push('NOU HW: test viteza: ' + e.message); return done(out); }
  var best = K.map(function () { return 1e9; }), run = 0;
  function step() {
    try {
      var i = run % K.length, h = process.hrtime(); K[i](); var d = process.hrtime(h), ms = d[0] * 1000 + d[1] / 1e6;
      if (ms < best[i]) best[i] = ms;
      if (++run < K.length * 9) { var t = setTimeout(step, 60); if (t.unref) t.unref(); return; }
      var names = ['desen', 'obiecte', 'memorie'];
      out.push('NOU HW: test viteza: ' + best.map(function (v, j) { return names[j] + ' ' + v.toFixed(2) + 'ms (PC ' + PC_MS[j] + ') = x' + (v / PC_MS[j]).toFixed(1); }).join(' | '));
    } catch (e) { out.push('NOU HW: test viteza: ' + e.message); }
    done(out);
  }
  step();
}

/* root ssh: doar o incercare de conectare TCP pe portul 22, local. Nu dovedeste ca merge cheia root,
   doar ca ceva asculta pe 22 (semn ca unealta de SSH root e activa). Niciun login, doar citire. */
function sshCheck(done) {
  var net = require('net'), finished = false, sock;
  function finish(ok, why) {
    if (finished) return; finished = true;
    try { if (sock) sock.destroy(); } catch (e) {}
    lines.push('NOU SSH: root ssh=' + (ok ? 'true' : 'false') + ' (portul 22 local ' + (ok ? 'raspunde' : 'nu raspunde' + (why ? ' (' + why + ')' : '')) + ')');
    done();
  }
  try {
    sock = net.connect({ host: '127.0.0.1', port: 22 });
    sock.setTimeout(800);
    sock.on('connect', function () { finish(true); });
    sock.on('timeout', function () { finish(false, 'timeout'); });
    sock.on('error', function (e) { finish(false, e.code || e.message); });
  } catch (e) { finish(false, e.code || e.message); }
}

/* poza masinii: doar citire, niciun SSH de-aici -- spune daca fisierul pus de extract-car-image
   chiar a ajuns in datele aplicatiei, si de ce lipseste cand lipseste. */
function carPhotoCheck(file) {
  if (!file) { lines.push('NOU MASINA-POZA: nefolosit (fara cale de fisier)'); return; }
  try {
    var fs = require('fs'), st = fs.statSync(file);
    lines.push('NOU MASINA-POZA: gasita (' + Math.round(st.size / 1024) + ' KB, ' + st.mtime.toISOString().slice(0, 16).replace('T', ' ') + ')');
  } catch (e) {
    lines.push('NOU MASINA-POZA: NU FUNCTIONEAZA -- lipseste ' + file + ' (' + (e.code || e.message) + '); ruleaza extract-car-image pe aceasta masina');
  }
}

function run(o) {
  o = o || {};
  lines = [];
  hwInfo(o.root).forEach(function (l) { lines.push(l); });
  if (o.renderer) lines.push(('NOU HW: afisare ceasuri: ' + JSON.stringify(o.renderer)).slice(0, 150));
  carPhotoCheck(o.carPhoto);
  try {
    var m = openModel(o.proc || '/proc');
    lines.push('NOU MASINA: procese HmiMain=' + m.hmi + (m.denied ? ' (' + m.denied + ' fara acces)' : '') + ' | fisiere model deschise=' + m.found.length);
    m.found.slice(0, 4).forEach(function (p) { try { probeFile(p); } catch (e) { lines.push('NOU MASINA: ' + p + ': ' + (e.code || e.message)); } });
  } catch (e) { lines.push('NOU MASINA: nu pot citi procesele (' + (e.code || e.message) + ')'); }
  try { paint(o.paintDirs || PAINT_DIRS, o.coding || '/dev/shm/rawcodingdata'); } catch (e) { lines.push('NOU MASINA: vopsea: ' + (e.code || e.message)); }
  sshCheck(function () {
    speedTest(function (out) {
      out.forEach(function (l) { lines.push(l); });
      diskSearch(o, function () { catalogKm(o.catalog || '/etc/oap/someip/someip-interfaces.json', o.done); });
    });
  });
  return lines;
}

module.exports = { run: run, lines: function () { return lines; } };
