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

function run(o) {
  o = o || {};
  lines = [];
  try {
    var m = openModel(o.proc || '/proc');
    lines.push('NOU MASINA: procese HmiMain=' + m.hmi + (m.denied ? ' (' + m.denied + ' fara acces)' : '') + ' | fisiere model deschise=' + m.found.length);
    m.found.slice(0, 4).forEach(function (p) { try { probeFile(p); } catch (e) { lines.push('NOU MASINA: ' + p + ': ' + (e.code || e.message)); } });
  } catch (e) { lines.push('NOU MASINA: nu pot citi procesele (' + (e.code || e.message) + ')'); }
  try { paint(o.paintDirs || PAINT_DIRS, o.coding || '/dev/shm/rawcodingdata'); } catch (e) { lines.push('NOU MASINA: vopsea: ' + (e.code || e.message)); }
  catalogKm(o.catalog || '/etc/oap/someip/someip-interfaces.json', o.done);
  return lines;
}

module.exports = { run: run, lines: function () { return lines; } };
