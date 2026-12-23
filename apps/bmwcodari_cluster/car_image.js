'use strict';
/* car_image.js: codul carimage.js din aplicatia unui prieten, preluat cu acordul lui (neschimbat). */
// carimage.js: RAMSES 19 .ramres reader + ASTC decoder + frame-96 car bitmap, plain node (8.x on the
// car, no npm deps).
// Sources: ramres layout = analysis/m-lci-cluster/convert/export19/file19.h (lz4/readBlob/readResFile).
// ASTC = JS port of Perfare/AssetStudio Texture2DDecoderNative/astc.cpp -- texture2ddecoder is what
// decoded the rsx preview PNGs, so a texel-identical port reproduces them.
// Row order: TOP-DOWN like the rsx previews. The ASTC stream stores block rows bottom-up: stream
// block row `by` lands at image rows (numBlockRows-1-by)*bh .. +bh (copy_block_buffer flips).
// Turntable atlas = the car shader's grid (G05: 8 cols x 16 rows of fw x fh; gridOf); car image = frame 96 = col 0, row 12.

// ---------- lz4 single block (file19.h lz4) ----------
function lz4Block(src, start, n, dn) {
  var d = Buffer.alloc(dn), i = start, o = 0, end = start + n;
  function extra() { var l = 0, b; do { if (i >= end) return -1; b = src[i++]; l += b; } while (b === 255); return l; }
  while (i < end) {
    var tok = src[i++], lit = tok >> 4;
    if (lit === 15) { var a = extra(); if (a < 0) return null; lit += a; }
    if (i + lit > end || o + lit > dn) return null;
    src.copy(d, o, i, i + lit); i += lit; o += lit;
    if (i === end) break;
    if (i + 2 > end) return null;
    var off = src[i] | (src[i + 1] << 8); i += 2;
    var ml = tok & 15;
    if (ml === 15) { var c = extra(); if (c < 0) return null; ml += c; }
    ml += 4;
    if (off === 0 || off > o || o + ml > dn) return null;
    for (var k = 0; k < ml; k++) { d[o] = d[o - off]; o++; }
  }
  return o === dn ? d : null;
}

// ---------- ramres reader (file19.h) ----------
function u32le(buf, o) { return buf[o] | buf[o + 1] << 8 | buf[o + 2] << 16 | buf[o + 3] << 24; }

function readBlob(buf, off, size) {
  var o = off;
  var type = u32le(buf, o); o += 4;
  var nl = u32le(buf, o); o += 4;
  var name = buf.toString('utf8', o, o + nl); o += nl;
  var comp = u32le(buf, o); o += 4;
  var csz = u32le(buf, o); o += 4;
  var dsz = u32le(buf, o); o += 4;
  o += 4; // cache flag
  var b = { type: type, name: name, w: 0, h: 0, ifmt: 0, mips: [], genMips: 0, data: null, err: null };
  if (type === 3) { // RTexture2D
    b.w = u32le(buf, o); o += 4;
    b.h = u32le(buf, o); o += 4;
    b.ifmt = u32le(buf, o); o += 4;
    var nm = u32le(buf, o); o += 4;
    for (var i = 0; i < nm; i++) { b.mips.push(u32le(buf, o)); o += 4; }
    b.genMips = buf[o]; o += 1;
  } else if (type === 1 || type === 2) { o += 8; }
  else if (type === 6) { // REffect: skip uniforms/attributes/vsLen
    for (var lst = 0; lst < 2; lst++) {
      var nn = u32le(buf, o); o += 4;
      for (var k = 0; k < nn; k++) { var l2 = u32le(buf, o); o += 4 + l2 + 16; }
    }
    o += 4;
  } else if (type === 7) { o += 1; } // RFont
  var have = off + size - o;
  if (comp ? have !== csz : have !== dsz) { b.err = 'payload ' + have + ' bytes, header says ' + (comp ? csz : dsz); return b; }
  b.data = comp ? lz4Block(buf, o, csz, dsz) : (dsz ? buf.slice(o, o + dsz) : Buffer.alloc(0));
  if (!comp && b.data === null) b.err = 'LZ4 block corrupt';
  b.ok = b.err === null && b.data !== null;
  return b;
}

// Blobs only (no HL list): the tool needs the atlas bitmap, not object ids.
function readRamres(buf) {
  var s = buf.toString('latin1', 0, Math.min(buf.length, 200));
  var v = s.indexOf('[RamsesVersion:'), g = s.indexOf('[GitHash:');
  if (v !== 0 || g < 0) throw new Error('no RAMSES version header');
  var end = s.indexOf(']\n', g) + 2;
  var toc = u32le(buf, end + 8) + u32le(buf, end + 12) * 4294967296;
  var o = toc, n = u32le(buf, o); o += 4;
  var blobs = [];
  for (var i = 0; i < n; i++) {
    o += 4 + 16 + 4 + 4; // type, hash, size, csz
    var off = u32le(buf, o); o += 4;
    var size = u32le(buf, o); o += 4;
    if (off + size > buf.length) throw new Error('resource blob outside the file');
    blobs.push(readBlob(buf, off, size));
  }
  return blobs;
}

// ---------- ASTC (port of Perfare astc.cpp) ----------
var BT = new Array(256);
(function () { for (var i = 0; i < 256; i++) { var r = 0; for (var b = 0; b < 8; b++) if ((i >> b) & 1) r |= 1 << (7 - b); BT[i] = r; } })();
var WPTA = [0, 0, 0, 3, 0, 5, 3, 0, 0, 0, 5, 3, 0, 5, 3, 0];
var WPTB = [0, 0, 1, 0, 2, 0, 1, 3, 0, 0, 1, 2, 4, 2, 3, 5];
var CEMA = [0, 3, 5, 0, 3, 5, 0, 3, 5, 0, 3, 5, 0, 3, 5, 0, 3, 0, 0];
var CEMB = [8, 6, 5, 7, 5, 4, 6, 4, 3, 5, 3, 2, 4, 2, 1, 3, 1, 2, 1];
var TRITS = [[0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,0,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,1,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,0,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,1,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2,0,1,2,0,0,1,2,1,0,1,2,2,0,1,2,2],[0,0,0,0,1,1,1,0,2,2,2,0,2,2,2,0,0,0,0,1,1,1,1,1,2,2,2,1,0,0,0,0,0,0,0,0,1,1,1,0,2,2,2,0,2,2,2,0,0,0,0,1,1,1,1,1,2,2,2,1,1,1,1,0,0,0,0,0,1,1,1,0,2,2,2,0,2,2,2,0,0,0,0,1,1,1,1,1,2,2,2,1,2,2,2,0,0,0,0,0,1,1,1,0,2,2,2,0,2,2,2,0,0,0,0,1,1,1,1,1,2,2,2,1,2,2,2,0,0,0,0,0,1,1,1,0,2,2,2,0,2,2,2,0,0,0,0,1,1,1,1,1,2,2,2,1,0,0,0,1,0,0,0,0,1,1,1,0,2,2,2,0,2,2,2,0,0,0,0,1,1,1,1,1,2,2,2,1,1,1,1,1,0,0,0,0,1,1,1,0,2,2,2,0,2,2,2,0,0,0,0,1,1,1,1,1,2,2,2,1,2,2,2,1,0,0,0,0,1,1,1,0,2,2,2,0,2,2,2,0,0,0,0,1,1,1,1,1,2,2,2,1,2,2,2,1],[0,0,0,2,0,0,0,2,0,0,0,2,2,2,2,2,1,1,1,2,1,1,1,2,1,1,1,2,0,0,0,2,0,0,0,2,0,0,0,2,0,0,0,2,2,2,2,2,1,1,1,2,1,1,1,2,1,1,1,2,0,0,0,2,0,0,0,2,0,0,0,2,0,0,0,2,2,2,2,2,1,1,1,2,1,1,1,2,1,1,1,2,0,0,0,2,0,0,0,2,0,0,0,2,0,0,0,2,2,2,2,2,1,1,1,2,1,1,1,2,1,1,1,2,2,2,2,2,0,0,0,2,0,0,0,2,0,0,0,2,2,2,2,2,1,1,1,2,1,1,1,2,1,1,1,2,1,1,1,2,0,0,0,2,0,0,0,2,0,0,0,2,2,2,2,2,1,1,1,2,1,1,1,2,1,1,1,2,1,1,1,2,0,0,0,2,0,0,0,2,0,0,0,2,2,2,2,2,1,1,1,2,1,1,1,2,1,1,1,2,1,1,1,2,0,0,0,2,0,0,0,2,0,0,0,2,2,2,2,2,1,1,1,2,1,1,1,2,1,1,1,2,2,2,2,2],[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,2,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2],[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,2,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,2,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2]];
var QUINTS = [[0,1,2,3,4,0,4,4,0,1,2,3,4,1,4,4,0,1,2,3,4,2,4,4,0,1,2,3,4,3,4,4,0,1,2,3,4,0,4,0,0,1,2,3,4,1,4,1,0,1,2,3,4,2,4,2,0,1,2,3,4,3,4,3,0,1,2,3,4,0,2,3,0,1,2,3,4,1,2,3,0,1,2,3,4,2,2,3,0,1,2,3,4,3,2,3,0,1,2,3,4,0,0,1,0,1,2,3,4,1,0,1,0,1,2,3,4,2,0,1,0,1,2,3,4,3,0,1],[0,0,0,0,0,4,4,4,1,1,1,1,1,4,4,4,2,2,2,2,2,4,4,4,3,3,3,3,3,4,4,4,0,0,0,0,0,4,0,4,1,1,1,1,1,4,1,4,2,2,2,2,2,4,2,4,3,3,3,3,3,4,3,4,0,0,0,0,0,4,0,0,1,1,1,1,1,4,1,1,2,2,2,2,2,4,2,2,3,3,3,3,3,4,3,3,0,0,0,0,0,4,0,0,1,1,1,1,1,4,1,1,2,2,2,2,2,4,2,2,3,3,3,3,3,4,3,3],[0,0,0,0,0,0,0,4,0,0,0,0,0,0,1,4,0,0,0,0,0,0,2,4,0,0,0,0,0,0,3,4,1,1,1,1,1,1,4,4,1,1,1,1,1,1,4,4,1,1,1,1,1,1,4,4,1,1,1,1,1,1,4,4,2,2,2,2,2,2,4,4,2,2,2,2,2,2,4,4,2,2,2,2,2,2,4,4,2,2,2,2,2,2,4,4,3,3,3,3,3,3,4,4,3,3,3,3,3,3,4,4,3,3,3,3,3,3,4,4,3,3,3,3,3,3,4,4]];

// 64-bit-safe helpers: stream values stay < 2^53, so doubles are exact.
function sh(d, n) { return Math.floor(d / Math.pow(2, n)); }
function bufBit(buf, o, i) { return (i >= 0 && i < 128) ? (buf[o + (i >> 3)] >> (i & 7)) & 1 : 0; }
// C getbits64: result bit p = global bit (bit+p) of the 128-bit block (0 past the end).
function getbits64(buf, o, bit, len) {
  var r = 0;
  for (var k = 0; k < len; k++) r += bufBit(buf, o, bit + k) * Math.pow(2, k);
  return r;
}
function getbits(buf, o, bit, len) {
  var i = o + (bit >> 3), v = 0;
  for (var k = 0; k < 4; k++) { var b = (i + k < buf.length) ? buf[i + k] : 0; v += b * Math.pow(2, 8 * k); }
  v = v % 4294967296;
  return sh(v, bit & 7) & ((1 << len) - 1);
}
function u16le(buf, o) { return buf[o] | buf[o + 1] << 8; }
// bit_reverse_u64 then >> (64-bits), as C does before reading a short codeword.
function brev64(v, bits) {
  var lo = v % 4294967296, hi = sh(v, 32);
  var rlo = BT[hi & 255] << 24 | BT[(hi >>> 8) & 255] << 16 | BT[(hi >>> 16) & 255] << 8 | BT[(hi >>> 24) & 255];
  var rhi = BT[lo & 255] << 24 | BT[(lo >>> 8) & 255] << 16 | BT[(lo >>> 16) & 255] << 8 | BT[(lo >>> 24) & 255];
  var s = 64 - bits;
  if (s >= 32) return (rhi >>> (s - 32)) | 0;
  return ((rlo >>> s) | (rhi << (32 - s))) | 0;
}
function brev8(c, bits) { return BT[c] >> (8 - bits); }
function clamp8(n) { return n < 0 ? 0 : n > 255 ? 255 : n; }
function clampHdr(n) { return n < 0 ? 0 : n > 0xfff ? 0xfff : n; }
function fp16tofp32(h) {
  var s = (h >> 15) & 1, e = (h >> 10) & 0x1f, m = h & 0x3ff, f;
  if (e === 0) f = m / 1024 * Math.pow(2, -14);
  else if (e === 15) f = m ? NaN : Infinity;
  else f = (1 + m / 1024) * Math.pow(2, e - 15);
  return s ? -f : f;
}
function selectColor(v0, v1, weight) {
  var c = (v0 * 257 * (64 - weight) + v1 * 257 * weight + 32) >> 6;
  return (c * 255 + 32768) / 65536 | 0;
}
function selectColorHdr(v0, v1, weight) {
  var c = ((v0 * 16 * (64 - weight) + v1 * 16 * weight + 32) >> 6) & 0xffff;
  var m = c & 0x7ff;
  if (m < 512) m *= 3; else if (m < 1536) m = 4 * m - 512; else m = 5 * m - 2048;
  var f = fp16tofp32(((c >> 1) & 0x7c00) | (m >> 3));
  return isFinite(f) ? clamp8(Math.round(f * 255)) : 255;
}
function bts(v, ai, bi) { // bit_transfer_signed(&v[ai], &v[bi])
  v[bi] = (v[bi] >> 1) | (v[ai] & 0x80);
  v[ai] = (v[ai] >> 1) & 0x3f;
  if (v[ai] & 0x20) v[ai] -= 0x40;
}
function setEndpoint(e, r1, g1, b1, a1, r2, g2, b2, a2) {
  e[0] = r1; e[1] = g1; e[2] = b1; e[3] = a1; e[4] = r2; e[5] = g2; e[6] = b2; e[7] = a2;
}
function setEndpointClamp(e, r1, g1, b1, a1, r2, g2, b2, a2) {
  e[0] = clamp8(r1); e[1] = clamp8(g1); e[2] = clamp8(b1); e[3] = clamp8(a1);
  e[4] = clamp8(r2); e[5] = clamp8(g2); e[6] = clamp8(b2); e[7] = clamp8(a2);
}
function setEndpointBlue(e, r1, g1, b1, a1, r2, g2, b2, a2) {
  e[0] = (r1 + b1) >> 1; e[1] = (g1 + b1) >> 1; e[2] = b1; e[3] = a1;
  e[4] = (r2 + b2) >> 1; e[5] = (g2 + b2) >> 1; e[6] = b2; e[7] = a2;
}
function setEndpointBlueClamp(e, r1, g1, b1, a1, r2, g2, b2, a2) {
  e[0] = clamp8((r1 + b1) >> 1); e[1] = clamp8((g1 + b1) >> 1); e[2] = clamp8(b1); e[3] = clamp8(a1);
  e[4] = clamp8((r2 + b2) >> 1); e[5] = clamp8((g2 + b2) >> 1); e[6] = clamp8(b2); e[7] = clamp8(a2);
}
function setEndpointHdr(e, r1, g1, b1, a1, r2, g2, b2, a2) {
  e[0] = r1; e[1] = g1; e[2] = b1; e[3] = a1; e[4] = r2; e[5] = g2; e[6] = b2; e[7] = a2;
}
function setEndpointHdrClamp(e, r1, g1, b1, a1, r2, g2, b2, a2) {
  e[0] = clampHdr(r1); e[1] = clampHdr(g1); e[2] = clampHdr(b1); e[3] = clampHdr(a1);
  e[4] = clampHdr(r2); e[5] = clampHdr(g2); e[6] = clampHdr(b2); e[7] = clampHdr(a2);
}

function decodeIntseq(buf, o, offset, a, b, count, reverse, out) {
  var mt = [0, 2, 4, 5, 7], mq = [0, 3, 5];
  if (count <= 0) return;
  var n = 0, i, p, d, x, j, mask, blockCount, lastCount, blockSize, lastSize, nowSize;
  if (a === 3) {
    mask = (1 << b) - 1;
    blockCount = Math.floor((count + 4) / 5);
    lastCount = (count + 4) % 5 + 1;
    blockSize = 8 + 5 * b;
    lastSize = Math.floor((blockSize * lastCount + 4) / 5);
    if (reverse) {
      for (i = 0, p = offset; i < blockCount; i++, p -= blockSize) {
        nowSize = (i < blockCount - 1) ? blockSize : lastSize;
        d = brev64(getbits64(buf, o, p - nowSize, nowSize), nowSize);
        x = (sh(d, b) & 3) | (sh(d, b * 2) & 0xc) | (sh(d, b * 3) & 0x10) | (sh(d, b * 4) & 0x60) | (sh(d, b * 5) & 0x80);
        for (j = 0; j < 5 && n < count; j++, n++)
          out[n] = { bits: sh(d, mt[j] + b * j) & mask, nonbits: TRITS[j][x] };
      }
    } else {
      for (i = 0, p = offset; i < blockCount; i++, p += blockSize) {
        d = getbits64(buf, o, p, (i < blockCount - 1) ? blockSize : lastSize);
        x = (sh(d, b) & 3) | (sh(d, b * 2) & 0xc) | (sh(d, b * 3) & 0x10) | (sh(d, b * 4) & 0x60) | (sh(d, b * 5) & 0x80);
        for (j = 0; j < 5 && n < count; j++, n++)
          out[n] = { bits: sh(d, mt[j] + b * j) & mask, nonbits: TRITS[j][x] };
      }
    }
  } else if (a === 5) {
    mask = (1 << b) - 1;
    blockCount = Math.floor((count + 2) / 3);
    lastCount = (count + 2) % 3 + 1;
    blockSize = 7 + 3 * b;
    lastSize = Math.floor((blockSize * lastCount + 2) / 3);
    if (reverse) {
      for (i = 0, p = offset; i < blockCount; i++, p -= blockSize) {
        nowSize = (i < blockCount - 1) ? blockSize : lastSize;
        d = brev64(getbits64(buf, o, p - nowSize, nowSize), nowSize);
        x = (sh(d, b) & 7) | (sh(d, b * 2) & 0x18) | (sh(d, b * 3) & 0x60);
        for (j = 0; j < 3 && n < count; j++, n++)
          out[n] = { bits: sh(d, mq[j] + b * j) & mask, nonbits: QUINTS[j][x] };
      }
    } else {
      for (i = 0, p = offset; i < blockCount; i++, p += blockSize) {
        d = getbits64(buf, o, p, (i < blockCount - 1) ? blockSize : lastSize);
        x = (sh(d, b) & 7) | (sh(d, b * 2) & 0x18) | (sh(d, b * 3) & 0x60);
        for (j = 0; j < 3 && n < count; j++, n++)
          out[n] = { bits: sh(d, mq[j] + b * j) & mask, nonbits: QUINTS[j][x] };
      }
    }
  } else {
    if (reverse) {
      for (p = offset - b; n < count; n++, p -= b)
        out[n] = { bits: brev8(getbits(buf, o, p, b), b), nonbits: 0 };
    } else {
      for (p = offset; n < count; n++, p += b)
        out[n] = { bits: getbits(buf, o, p, b), nonbits: 0 };
    }
  }
}

function decodeBlockParams(buf, o, bd) {
  bd.dualPlane = (buf[o + 1] & 4) ? 1 : 0;
  bd.weightRange = (buf[o] >> 4 & 1) | (buf[o + 1] << 2 & 8);
  if (buf[o] & 3) {
    bd.weightRange |= buf[o] << 1 & 6;
    switch (buf[o] & 0xc) {
    case 0:
      bd.width = (u16le(buf, o) >> 7 & 3) + 4;
      bd.height = (buf[o] >> 5 & 3) + 2;
      break;
    case 4:
      bd.width = (u16le(buf, o) >> 7 & 3) + 8;
      bd.height = (buf[o] >> 5 & 3) + 2;
      break;
    case 8:
      bd.width = (buf[o] >> 5 & 3) + 2;
      bd.height = (u16le(buf, o) >> 7 & 3) + 8;
      break;
    case 12:
      if (buf[o + 1] & 1) {
        bd.width = (buf[o] >> 7 & 1) + 2;
        bd.height = (buf[o] >> 5 & 3) + 2;
      } else {
        bd.width = (buf[o] >> 5 & 3) + 2;
        bd.height = (buf[o] >> 7 & 1) + 6;
      }
      break;
    }
  } else {
    bd.weightRange |= buf[o] >> 1 & 6;
    switch (u16le(buf, o) & 0x180) {
    case 0:
      bd.width = 12;
      bd.height = (buf[o] >> 5 & 3) + 2;
      break;
    case 0x80:
      bd.width = (buf[o] >> 5 & 3) + 2;
      bd.height = 12;
      break;
    case 0x100:
      bd.width = (buf[o] >> 5 & 3) + 6;
      bd.height = (buf[o + 1] >> 1 & 3) + 6;
      bd.dualPlane = 0;
      bd.weightRange &= 7;
      break;
    case 0x180:
      bd.width = (buf[o] & 0x20) ? 10 : 6;
      bd.height = (buf[o] & 0x20) ? 6 : 10;
      break;
    }
  }
  bd.partNum = (buf[o + 1] >> 3 & 3) + 1;
  bd.weightNum = bd.width * bd.height;
  if (bd.dualPlane) bd.weightNum *= 2;
  var weightBits, configBits, cemBase = 0, i;
  switch (WPTA[bd.weightRange]) {
  case 3:
    weightBits = bd.weightNum * WPTB[bd.weightRange] + Math.floor((bd.weightNum * 8 + 4) / 5);
    break;
  case 5:
    weightBits = bd.weightNum * WPTB[bd.weightRange] + Math.floor((bd.weightNum * 7 + 2) / 3);
    break;
  default:
    weightBits = bd.weightNum * WPTB[bd.weightRange];
  }
  if (bd.partNum === 1) {
    bd.cem[0] = u16le(buf, o + 1) >> 5 & 0xf;
    configBits = 17;
  } else {
    cemBase = u16le(buf, o + 2) >> 7 & 3;
    if (cemBase === 0) {
      var cem = buf[o + 3] >> 1 & 0xf;
      for (i = 0; i < bd.partNum; i++) bd.cem[i] = cem;
      configBits = 29;
    } else {
      for (i = 0; i < bd.partNum; i++) bd.cem[i] = ((buf[o + 3] >> (i + 1) & 1) + cemBase - 1) << 2;
      switch (bd.partNum) {
      case 2:
        bd.cem[0] |= buf[o + 3] >> 3 & 3;
        bd.cem[1] |= getbits(buf, o, 126 - weightBits, 2);
        break;
      case 3:
        bd.cem[0] |= buf[o + 3] >> 4 & 1;
        bd.cem[0] |= getbits(buf, o, 122 - weightBits, 2) & 2;
        bd.cem[1] |= getbits(buf, o, 124 - weightBits, 2);
        bd.cem[2] |= getbits(buf, o, 126 - weightBits, 2);
        break;
      case 4:
        for (i = 0; i < 4; i++) bd.cem[i] |= getbits(buf, o, 120 + i * 2 - weightBits, 2);
        break;
      }
      configBits = 25 + bd.partNum * 3;
    }
  }
  if (bd.dualPlane) {
    configBits += 2;
    bd.planeSelector = getbits(buf, o, cemBase ? 130 - weightBits - bd.partNum * 3 : 126 - weightBits, 2);
  }
  var remainBits = 128 - configBits - weightBits;
  bd.endpointValueNum = 0;
  for (i = 0; i < bd.partNum; i++) bd.endpointValueNum += (bd.cem[i] >> 1 & 6) + 2;
  for (i = 0; i < CEMA.length; i++) {
    var endpointBits;
    switch (CEMA[i]) {
    case 3:
      endpointBits = bd.endpointValueNum * CEMB[i] + Math.floor((bd.endpointValueNum * 8 + 4) / 5);
      break;
    case 5:
      endpointBits = bd.endpointValueNum * CEMB[i] + Math.floor((bd.endpointValueNum * 7 + 2) / 3);
      break;
    default:
      endpointBits = bd.endpointValueNum * CEMB[i];
    }
    if (endpointBits <= remainBits) { bd.cemRange = i; break; }
  }
}

function decodeEndpointsHdr7(e, v) {
  var modeval = (v[2] >> 4 & 0x8) | (v[1] >> 5 & 0x4) | (v[0] >> 6);
  var major, mode;
  if ((modeval & 0xc) !== 0xc) { major = modeval >> 2; mode = modeval & 3; }
  else if (modeval !== 0xf) { major = modeval & 3; mode = 4; }
  else { major = 0; mode = 5; }
  var c = [v[0] & 0x3f, v[1] & 0x1f, v[2] & 0x1f, v[3] & 0x1f];
  switch (mode) {
  case 0:
    c[3] |= v[3] & 0x60; c[0] |= v[3] >> 1 & 0x40; c[0] |= v[2] << 1 & 0x80;
    c[0] |= v[1] << 3 & 0x300; c[0] |= v[2] << 5 & 0x400;
    c[0] <<= 1; c[1] <<= 1; c[2] <<= 1; c[3] <<= 1;
    break;
  case 1:
    c[1] |= v[1] & 0x20; c[2] |= v[2] & 0x20; c[0] |= v[3] >> 1 & 0x40; c[0] |= v[2] << 1 & 0x80;
    c[0] |= v[1] << 2 & 0x100; c[0] |= v[3] << 4 & 0x600;
    c[0] <<= 1; c[1] <<= 1; c[2] <<= 1; c[3] <<= 1;
    break;
  case 2:
    c[3] |= v[3] & 0xe0; c[0] |= v[2] << 1 & 0xc0; c[0] |= v[1] << 3 & 0x300;
    c[0] <<= 2; c[1] <<= 2; c[2] <<= 2; c[3] <<= 2;
    break;
  case 3:
    c[1] |= v[1] & 0x20; c[2] |= v[2] & 0x20; c[3] |= v[3] & 0x60; c[0] |= v[3] >> 1 & 0x40;
    c[0] |= v[2] << 1 & 0x80; c[0] |= v[1] << 2 & 0x100;
    c[0] <<= 3; c[1] <<= 3; c[2] <<= 3; c[3] <<= 3;
    break;
  case 4:
    c[1] |= v[1] & 0x60; c[2] |= v[2] & 0x60; c[3] |= v[3] & 0x20; c[0] |= v[3] >> 1 & 0x40;
    c[0] |= v[3] << 1 & 0x80;
    c[0] <<= 4; c[1] <<= 4; c[2] <<= 4; c[3] <<= 4;
    break;
  case 5:
    c[1] |= v[1] & 0x60; c[2] |= v[2] & 0x60; c[3] |= v[3] & 0x60; c[0] |= v[3] >> 1 & 0x40;
    c[0] <<= 5; c[1] <<= 5; c[2] <<= 5; c[3] <<= 5;
    break;
  }
  if (mode !== 5) { c[1] = c[0] - c[1]; c[2] = c[0] - c[2]; }
  if (major === 1) setEndpointHdrClamp(e, c[1] - c[3], c[0] - c[3], c[2] - c[3], 0x780, c[1], c[0], c[2], 0x780);
  else if (major === 2) setEndpointHdrClamp(e, c[2] - c[3], c[1] - c[3], c[0] - c[3], 0x780, c[2], c[1], c[0], 0x780);
  else setEndpointHdrClamp(e, c[0] - c[3], c[1] - c[3], c[2] - c[3], 0x780, c[0], c[1], c[2], 0x780);
}

function decodeEndpointsHdr11(e, v, alpha1, alpha2) {
  var major = (v[4] >> 7) | (v[5] >> 6 & 2);
  if (major === 3) {
    setEndpointHdr(e, v[0] << 4, v[2] << 4, v[4] << 5 & 0xfe0, alpha1, v[1] << 4, v[3] << 4, v[5] << 5 & 0xfe0, alpha2);
    return;
  }
  var mode = (v[1] >> 7) | (v[2] >> 6 & 2) | (v[3] >> 5 & 4);
  var va = v[0] | (v[1] << 2 & 0x100);
  var vb0 = v[2] & 0x3f, vb1 = v[3] & 0x3f;
  var vc = v[1] & 0x3f;
  var vd0, vd1;
  switch (mode) {
  case 0: case 2:
    vd0 = v[4] & 0x7f; if (vd0 & 0x40) vd0 |= 0xff80;
    vd1 = v[5] & 0x7f; if (vd1 & 0x40) vd1 |= 0xff80;
    break;
  case 1: case 3: case 5: case 7:
    vd0 = v[4] & 0x3f; if (vd0 & 0x20) vd0 |= 0xffc0;
    vd1 = v[5] & 0x3f; if (vd1 & 0x20) vd1 |= 0xffc0;
    break;
  default:
    vd0 = v[4] & 0x1f; if (vd0 & 0x10) vd0 |= 0xffe0;
    vd1 = v[5] & 0x1f; if (vd1 & 0x10) vd1 |= 0xffe0;
    break;
  }
  switch (mode) {
  case 0:
    vb0 |= v[2] & 0x40; vb1 |= v[3] & 0x40;
    break;
  case 1:
    vb0 |= v[2] & 0x40; vb1 |= v[3] & 0x40; vb0 |= v[4] << 1 & 0x80; vb1 |= v[5] << 1 & 0x80;
    break;
  case 2:
    va |= v[2] << 3 & 0x200; vc |= v[3] & 0x40;
    break;
  case 3:
    va |= v[4] << 3 & 0x200; vc |= v[5] & 0x40; vb0 |= v[2] & 0x40; vb1 |= v[3] & 0x40;
    break;
  case 4:
    va |= v[4] << 4 & 0x200; va |= v[5] << 5 & 0x400; vb0 |= v[2] & 0x40; vb1 |= v[3] & 0x40;
    vb0 |= v[4] << 1 & 0x80; vb1 |= v[5] << 1 & 0x80;
    break;
  case 5:
    va |= v[2] << 3 & 0x200; va |= v[3] << 4 & 0x400; vc |= v[5] & 0x40; vc |= v[4] << 1 & 0x80;
    break;
  case 6:
    va |= v[4] << 4 & 0x200; va |= v[5] << 5 & 0x400; va |= v[4] << 5 & 0x800; vc |= v[5] & 0x40;
    vb0 |= v[2] & 0x40; vb1 |= v[3] & 0x40;
    break;
  case 7:
    va |= v[2] << 3 & 0x200; va |= v[3] << 4 & 0x400; va |= v[4] << 5 & 0x800; vc |= v[5] & 0x40;
    break;
  }
  var shamt = (mode >> 1) ^ 3;
  va <<= shamt; vb0 <<= shamt; vb1 <<= shamt; vc <<= shamt;
  var mult = 1 << shamt;
  vd0 *= mult; vd1 *= mult;
  if (major === 1) setEndpointHdrClamp(e, va - vb0 - vc - vd0, va - vc, va - vb1 - vc - vd1, alpha1, va - vb0, va, va - vb1, alpha2);
  else if (major === 2) setEndpointHdrClamp(e, va - vb1 - vc - vd1, va - vb0 - vc - vd0, va - vc, alpha1, va - vb1, va - vb0, va, alpha2);
  else setEndpointHdrClamp(e, va - vc, va - vb0 - vc - vd0, va - vb1 - vc - vd1, alpha1, va, va - vb0, va - vb1, alpha2);
}

var SEQ = [], EV = [];
function decodeEndpoints(buf, o, bd) {
  var trits = [0, 204, 93, 44, 22, 11, 5], quints = [0, 113, 54, 26, 13, 6];
  decodeIntseq(buf, o, bd.partNum === 1 ? 17 : 29, CEMA[bd.cemRange], CEMB[bd.cemRange], bd.endpointValueNum, 0, SEQ);
  var i, a, x, b, c, ca = CEMA[bd.cemRange], cb = CEMB[bd.cemRange];
  if (ca === 3) {
    for (i = 0, c = trits[cb]; i < bd.endpointValueNum; i++) {
      a = (SEQ[i].bits & 1) * 0x1ff;
      x = SEQ[i].bits >> 1;
      switch (cb) {
      case 1: b = 0; break;
      case 2: b = 0b100010110 * x; break;
      case 3: b = x << 7 | x << 2 | x; break;
      case 4: b = x << 6 | x; break;
      case 5: b = x << 5 | x >> 2; break;
      case 6: b = x << 4 | x >> 4; break;
      }
      EV[i] = (a & 0x80) | ((SEQ[i].nonbits * c + b) ^ a) >> 2;
    }
  } else if (ca === 5) {
    for (i = 0, c = quints[cb]; i < bd.endpointValueNum; i++) {
      a = (SEQ[i].bits & 1) * 0x1ff;
      x = SEQ[i].bits >> 1;
      switch (cb) {
      case 1: b = 0; break;
      case 2: b = 0b100001100 * x; break;
      case 3: b = x << 7 | x << 1 | x >> 1; break;
      case 4: b = x << 6 | x >> 1; break;
      case 5: b = x << 5 | x >> 3; break;
      }
      EV[i] = (a & 0x80) | ((SEQ[i].nonbits * c + b) ^ a) >> 2;
    }
  } else {
    switch (cb) {
    case 1: for (i = 0; i < bd.endpointValueNum; i++) EV[i] = SEQ[i].bits * 0xff; break;
    case 2: for (i = 0; i < bd.endpointValueNum; i++) EV[i] = SEQ[i].bits * 0x55; break;
    case 3: for (i = 0; i < bd.endpointValueNum; i++) EV[i] = SEQ[i].bits << 5 | SEQ[i].bits << 2 | SEQ[i].bits >> 1; break;
    case 4: for (i = 0; i < bd.endpointValueNum; i++) EV[i] = SEQ[i].bits << 4 | SEQ[i].bits; break;
    case 5: for (i = 0; i < bd.endpointValueNum; i++) EV[i] = SEQ[i].bits << 3 | SEQ[i].bits >> 2; break;
    case 6: for (i = 0; i < bd.endpointValueNum; i++) EV[i] = SEQ[i].bits << 2 | SEQ[i].bits >> 4; break;
    case 7: for (i = 0; i < bd.endpointValueNum; i++) EV[i] = SEQ[i].bits << 1 | SEQ[i].bits >> 6; break;
    case 8: for (i = 0; i < bd.endpointValueNum; i++) EV[i] = SEQ[i].bits; break;
    }
  }
  var v = 0, cem;
  for (cem = 0; cem < bd.partNum; v += ((bd.cem[cem] / 4 | 0) + 1) * 2, cem++) { // C int div: 5/4=1, JS float 1.25 drifts v
    var e = bd.endpoints[cem];
    switch (bd.cem[cem]) {
    case 0:
      setEndpoint(e, EV[v], EV[v], EV[v], 255, EV[v + 1], EV[v + 1], EV[v + 1], 255);
      break;
    case 1: {
      var l0 = (EV[v] >> 2) | (EV[v + 1] & 0xc0);
      var l1 = clamp8(l0 + (EV[v + 1] & 0x3f));
      setEndpoint(e, l0, l0, l0, 255, l1, l1, l1, 255);
    } break;
    case 2: {
      var y0, y1;
      if (EV[v] <= EV[v + 1]) { y0 = EV[v] << 4; y1 = EV[v + 1] << 4; }
      else { y0 = (EV[v + 1] << 4) + 8; y1 = (EV[v] << 4) - 8; }
      setEndpointHdr(e, y0, y0, y0, 0x780, y1, y1, y1, 0x780);
    } break;
    case 3: {
      var d;
      if (EV[v] & 0x80) { y0 = (EV[v + 1] & 0xe0) << 4 | (EV[v] & 0x7f) << 2; d = (EV[v + 1] & 0x1f) << 2; }
      else { y0 = (EV[v + 1] & 0xf0) << 4 | (EV[v] & 0x7f) << 1; d = (EV[v + 1] & 0x0f) << 1; }
      var y1h = clampHdr(y0 + d);
      setEndpointHdr(e, y0, y0, y0, 0x780, y1h, y1h, y1h, 0x780);
    } break;
    case 4:
      setEndpoint(e, EV[v], EV[v], EV[v], EV[v + 2], EV[v + 1], EV[v + 1], EV[v + 1], EV[v + 3]);
      break;
    case 5:
      bts(EV, v + 1, v);
      bts(EV, v + 3, v + 2);
      EV[v + 1] += EV[v];
      setEndpointClamp(e, EV[v], EV[v], EV[v], EV[v + 2], EV[v + 1], EV[v + 1], EV[v + 1], EV[v + 2] + EV[v + 3]);
      break;
    case 6:
      setEndpoint(e, EV[v] * EV[v + 3] >> 8, EV[v + 1] * EV[v + 3] >> 8, EV[v + 2] * EV[v + 3] >> 8, 255, EV[v], EV[v + 1], EV[v + 2], 255);
      break;
    case 7:
      decodeEndpointsHdr7(e, EV.slice(v, v + 4));
      break;
    case 8:
      if (EV[v] + EV[v + 2] + EV[v + 4] <= EV[v + 1] + EV[v + 3] + EV[v + 5])
        setEndpoint(e, EV[v], EV[v + 2], EV[v + 4], 255, EV[v + 1], EV[v + 3], EV[v + 5], 255);
      else
        setEndpointBlue(e, EV[v + 1], EV[v + 3], EV[v + 5], 255, EV[v], EV[v + 2], EV[v + 4], 255);
      break;
    case 9:
      bts(EV, v + 1, v);
      bts(EV, v + 3, v + 2);
      bts(EV, v + 5, v + 4);
      if (EV[v + 1] + EV[v + 3] + EV[v + 5] >= 0)
        setEndpointClamp(e, EV[v], EV[v + 2], EV[v + 4], 255, EV[v] + EV[v + 1], EV[v + 2] + EV[v + 3], EV[v + 4] + EV[v + 5], 255);
      else
        setEndpointBlueClamp(e, EV[v] + EV[v + 1], EV[v + 2] + EV[v + 3], EV[v + 4] + EV[v + 5], 255, EV[v], EV[v + 2], EV[v + 4], 255);
      break;
    case 10:
      setEndpoint(e, EV[v] * EV[v + 3] >> 8, EV[v + 1] * EV[v + 3] >> 8, EV[v + 2] * EV[v + 3] >> 8, EV[v + 4], EV[v], EV[v + 1], EV[v + 2], EV[v + 5]);
      break;
    case 11:
      decodeEndpointsHdr11(e, EV.slice(v, v + 6), 0x780, 0x780);
      break;
    case 12:
      if (EV[v] + EV[v + 2] + EV[v + 4] <= EV[v + 1] + EV[v + 3] + EV[v + 5])
        setEndpoint(e, EV[v], EV[v + 2], EV[v + 4], EV[v + 6], EV[v + 1], EV[v + 3], EV[v + 5], EV[v + 7]);
      else
        setEndpointBlue(e, EV[v + 1], EV[v + 3], EV[v + 5], EV[v + 7], EV[v], EV[v + 2], EV[v + 4], EV[v + 6]);
      break;
    case 13:
      bts(EV, v + 1, v);
      bts(EV, v + 3, v + 2);
      bts(EV, v + 5, v + 4);
      bts(EV, v + 7, v + 6);
      if (EV[v + 1] + EV[v + 3] + EV[v + 5] >= 0)
        setEndpointClamp(e, EV[v], EV[v + 2], EV[v + 4], EV[v + 6], EV[v] + EV[v + 1], EV[v + 2] + EV[v + 3], EV[v + 4] + EV[v + 5], EV[v + 6] + EV[v + 7]);
      else
        setEndpointBlueClamp(e, EV[v] + EV[v + 1], EV[v + 2] + EV[v + 3], EV[v + 4] + EV[v + 5], EV[v + 6] + EV[v + 7], EV[v], EV[v + 2], EV[v + 4], EV[v + 6]);
      break;
    case 14:
      decodeEndpointsHdr11(e, EV.slice(v, v + 6), EV[v + 6], EV[v + 7]);
      break;
    case 15: {
      var m15 = ((EV[v + 6] >> 7) & 1) | ((EV[v + 7] >> 6) & 2);
      EV[v + 6] &= 0x7f;
      EV[v + 7] &= 0x7f;
      if (m15 === 3) {
        decodeEndpointsHdr11(e, EV.slice(v, v + 6), EV[v + 6] << 5, EV[v + 7] << 5);
      } else {
        EV[v + 6] |= (EV[v + 7] << (m15 + 1)) & 0x780;
        EV[v + 7] = ((EV[v + 7] & (0x3f >> m15)) ^ (0x20 >> m15)) - (0x20 >> m15);
        EV[v + 6] <<= 4 - m15;
        EV[v + 7] <<= 4 - m15;
        decodeEndpointsHdr11(e, EV.slice(v, v + 6), EV[v + 6], clampHdr(EV[v + 6] + EV[v + 7]));
      }
    } break;
    }
  }
}

var WV = [], WSEQ = [];
function decodeWeights(buf, o, bd) {
  decodeIntseq(buf, o, 128, WPTA[bd.weightRange], WPTB[bd.weightRange], bd.weightNum, 1, WSEQ);
  var i;
  for (i = 0; i < 128; i++) WV[i] = 0; // C zero-inits wv[128] per call; bilinear can read past weightNum
  if (WPTA[bd.weightRange] === 0) {
    switch (WPTB[bd.weightRange]) {
    case 1: for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].bits ? 63 : 0; break;
    case 2: for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].bits << 4 | WSEQ[i].bits << 2 | WSEQ[i].bits; break;
    case 3: for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].bits << 3 | WSEQ[i].bits; break;
    case 4: for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].bits << 2 | WSEQ[i].bits >> 2; break;
    case 5: for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].bits << 1 | WSEQ[i].bits >> 4; break;
    }
    for (i = 0; i < bd.weightNum; i++) if (WV[i] > 32) ++WV[i];
  } else if (WPTB[bd.weightRange] === 0) {
    var s = WPTA[bd.weightRange] === 3 ? 32 : 16;
    for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].nonbits * s;
  } else {
    if (WPTA[bd.weightRange] === 3) {
      switch (WPTB[bd.weightRange]) {
      case 1: for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].nonbits * 50; break;
      case 2: for (i = 0; i < bd.weightNum; i++) { WV[i] = WSEQ[i].nonbits * 23; if (WSEQ[i].bits & 2) WV[i] += 0b1000101; } break;
      case 3: for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].nonbits * 11 + ((WSEQ[i].bits << 4 | WSEQ[i].bits >> 1) & 0b1100011); break;
      }
    } else if (WPTA[bd.weightRange] === 5) {
      switch (WPTB[bd.weightRange]) {
      case 1: for (i = 0; i < bd.weightNum; i++) WV[i] = WSEQ[i].nonbits * 28; break;
      case 2: for (i = 0; i < bd.weightNum; i++) { WV[i] = WSEQ[i].nonbits * 13; if (WSEQ[i].bits & 2) WV[i] += 0b1000010; } break;
      }
    }
    for (i = 0; i < bd.weightNum; i++) {
      var a = (WSEQ[i].bits & 1) * 0x7f;
      WV[i] = (a & 0x20) | ((WV[i] ^ a) >> 2);
      if (WV[i] > 32) ++WV[i];
    }
  }
  var ds = Math.floor((1024 + (bd.bw >> 1)) / (bd.bw - 1));
  var dt = Math.floor((1024 + (bd.bh >> 1)) / (bd.bh - 1));
  var pn = bd.dualPlane ? 2 : 1;
  for (var t = 0, idx = 0; t < bd.bh; t++) {
    for (var sx = 0; sx < bd.bw; sx++, idx++) {
      var gs = (ds * sx * (bd.width - 1) + 32) >> 6;
      var gt = (dt * t * (bd.height - 1) + 32) >> 6;
      var fs = gs & 0xf;
      var ft = gt & 0xf;
      var v = (gs >> 4) + (gt >> 4) * bd.width;
      var w11 = (fs * ft + 8) >> 4;
      var w10 = ft - w11;
      var w01 = fs - w11;
      var w00 = 16 - fs - ft + w11;
      for (var p = 0; p < pn; p++) {
        var p00 = WV[v * pn + p];
        var p01 = WV[(v + 1) * pn + p];
        var p10 = WV[(v + bd.width) * pn + p];
        var p11 = WV[(v + bd.width + 1) * pn + p];
        bd.weights[idx][p] = (p00 * w00 + p01 * w01 + p10 * w10 + p11 * w11 + 8) >> 4;
      }
    }
  }
}

function selectPartition(buf, o, bd) {
  var smallBlock = bd.bw * bd.bh < 31;
  var iv = (buf[o] | buf[o + 1] << 8 | buf[o + 2] << 16 | buf[o + 3] << 24) | 0;
  var seed = ((iv >> 13) & 0x3ff) | ((bd.partNum - 1) << 10);
  var rnum = seed;
  // C rnum is uint32_t: logical shifts throughout (JS >> would sign-fill).
  rnum = (rnum ^ (rnum >>> 15)) | 0;
  rnum = (rnum - (rnum << 17)) | 0;
  rnum = (rnum + (rnum << 7)) | 0;
  rnum = (rnum + (rnum << 4)) | 0;
  rnum = (rnum ^ (rnum >>> 5)) | 0;
  rnum = (rnum + (rnum << 16)) | 0;
  rnum = (rnum ^ (rnum >>> 7)) | 0;
  rnum = (rnum ^ (rnum >>> 3)) | 0;
  rnum = (rnum ^ (rnum << 6)) | 0;
  rnum = (rnum ^ (rnum >>> 17)) | 0;
  var seeds = [], i;
  for (i = 0; i < 8; i++) { seeds[i] = (rnum >>> (i * 4)) & 0xF; seeds[i] *= seeds[i]; }
  var sh2 = [seed & 2 ? 4 : 5, bd.partNum === 3 ? 6 : 5];
  if (seed & 1) for (i = 0; i < 8; i++) seeds[i] >>= sh2[i % 2];
  else for (i = 0; i < 8; i++) seeds[i] >>= sh2[1 - i % 2];
  for (var t = 0, idx = 0; t < bd.bh; t++) {
    for (var sx = 0; sx < bd.bw; sx++, idx++) {
      var x = smallBlock ? sx << 1 : sx;
      var y = smallBlock ? t << 1 : t;
      var a = (seeds[0] * x + seeds[1] * y + (rnum >>> 14)) & 0x3f;
      var b = (seeds[2] * x + seeds[3] * y + (rnum >>> 10)) & 0x3f;
      var c = bd.partNum < 3 ? 0 : (seeds[4] * x + seeds[5] * y + (rnum >>> 6)) & 0x3f;
      var d = bd.partNum < 4 ? 0 : (seeds[6] * x + seeds[7] * y + (rnum >>> 2)) & 0x3f;
      bd.partition[idx] = (a >= b && a >= c && a >= d) ? 0 : (b >= c && b >= d) ? 1 : (c >= d) ? 2 : 3;
    }
  }
}

var FTC = [selectColor, selectColor, selectColorHdr, selectColorHdr, selectColor, selectColor, selectColor, selectColorHdr, selectColor, selectColor, selectColor, selectColorHdr, selectColor, selectColor, selectColorHdr, selectColorHdr];
var FTA = [selectColor, selectColor, selectColorHdr, selectColorHdr, selectColor, selectColor, selectColor, selectColorHdr, selectColor, selectColor, selectColor, selectColorHdr, selectColor, selectColor, selectColor, selectColorHdr];

function applicateColor(bd, out) {
  var i, r, g, bl, a;
  if (bd.dualPlane) {
    var ps = [0, 0, 0, 0];
    ps[bd.planeSelector] = 1;
    if (bd.partNum > 1) {
      for (i = 0; i < bd.bw * bd.bh; i++) {
        var p = bd.partition[i];
        r = FTC[bd.cem[p]](bd.endpoints[p][0], bd.endpoints[p][4], bd.weights[i][ps[0]]);
        g = FTC[bd.cem[p]](bd.endpoints[p][1], bd.endpoints[p][5], bd.weights[i][ps[1]]);
        bl = FTC[bd.cem[p]](bd.endpoints[p][2], bd.endpoints[p][6], bd.weights[i][ps[2]]);
        a = FTA[bd.cem[p]](bd.endpoints[p][3], bd.endpoints[p][7], bd.weights[i][ps[3]]);
        out[i] = bl | g << 8 | r << 16 | a << 24;
      }
    } else {
      for (i = 0; i < bd.bw * bd.bh; i++) {
        r = FTC[bd.cem[0]](bd.endpoints[0][0], bd.endpoints[0][4], bd.weights[i][ps[0]]);
        g = FTC[bd.cem[0]](bd.endpoints[0][1], bd.endpoints[0][5], bd.weights[i][ps[1]]);
        bl = FTC[bd.cem[0]](bd.endpoints[0][2], bd.endpoints[0][6], bd.weights[i][ps[2]]);
        a = FTA[bd.cem[0]](bd.endpoints[0][3], bd.endpoints[0][7], bd.weights[i][ps[3]]);
        out[i] = bl | g << 8 | r << 16 | a << 24;
      }
    }
  } else if (bd.partNum > 1) {
    for (i = 0; i < bd.bw * bd.bh; i++) {
      var p3 = bd.partition[i];
      r = FTC[bd.cem[p3]](bd.endpoints[p3][0], bd.endpoints[p3][4], bd.weights[i][0]);
      g = FTC[bd.cem[p3]](bd.endpoints[p3][1], bd.endpoints[p3][5], bd.weights[i][0]);
      bl = FTC[bd.cem[p3]](bd.endpoints[p3][2], bd.endpoints[p3][6], bd.weights[i][0]);
      a = FTA[bd.cem[p3]](bd.endpoints[p3][3], bd.endpoints[p3][7], bd.weights[i][0]);
      out[i] = bl | g << 8 | r << 16 | a << 24;
    }
  } else {
    for (i = 0; i < bd.bw * bd.bh; i++) {
      r = FTC[bd.cem[0]](bd.endpoints[0][0], bd.endpoints[0][4], bd.weights[i][0]);
      g = FTC[bd.cem[0]](bd.endpoints[0][1], bd.endpoints[0][5], bd.weights[i][0]);
      bl = FTC[bd.cem[0]](bd.endpoints[0][2], bd.endpoints[0][6], bd.weights[i][0]);
      a = FTA[bd.cem[0]](bd.endpoints[0][3], bd.endpoints[0][7], bd.weights[i][0]);
      out[i] = bl | g << 8 | r << 16 | a << 24;
    }
  }
}

var BLK = { bw: 4, bh: 4, width: 0, height: 0, partNum: 1, dualPlane: 0, planeSelector: 0, weightRange: 0, weightNum: 0, cem: [0, 0, 0, 0], cemRange: 0, endpointValueNum: 0, endpoints: [[0,0,0,0,0,0,0,0],[0,0,0,0,0,0,0,0],[0,0,0,0,0,0,0,0],[0,0,0,0,0,0,0,0]], weights: [], partition: [] };
for (var _wi = 0; _wi < 144; _wi++) { BLK.weights.push([0, 0]); BLK.partition.push(0); }
var BLKOUT = new Int32Array(144);

function decodeBlock(buf, o, bw, bh, out) {
  if (buf[o] === 0xfc && (buf[o + 1] & 1) === 1) { // void block
    var col;
    if (buf[o + 1] & 2) { // float16 channels
      var f = function (off) { var x = fp16tofp32(u16le(buf, o + off)); return isFinite(x) ? clamp8(Math.round(x * 255)) : 255; };
      col = f(12) | f(10) << 8 | f(8) << 16 | f(14) << 24;
    } else {
      col = buf[o + 13] | buf[o + 11] << 8 | buf[o + 9] << 16 | buf[o + 15] << 24;
    }
    for (var i = 0; i < bw * bh; i++) out[i] = col;
    return;
  }
  if (((buf[o] & 0xc3) === 0xc0 && (buf[o + 1] & 1) === 1) || (buf[o] & 0xf) === 0) { // extinct -> magenta
    var cm = 255 | 0 << 8 | 255 << 16 | 255 << 24;
    for (var j = 0; j < bw * bh; j++) out[j] = cm;
    return;
  }
  var bd = BLK;
  bd.bw = bw; bd.bh = bh;
  decodeBlockParams(buf, o, bd);
  decodeEndpoints(buf, o, bd);
  decodeWeights(buf, o, bd);
  if (bd.partNum > 1) selectPartition(buf, o, bd);
  applicateColor(bd, BLKOUT);
  for (var k = 0; k < bw * bh; k++) out[k] = BLKOUT[k];
}

// Standard ASTC 2D block dims; pick the one whose block count matches the payload size.
var DIMS = [[4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [8, 5], [8, 6], [8, 8], [10, 5], [10, 6], [10, 8], [12, 10], [12, 12]];
function pickBlockDims(w, h, nbytes) {
  var n = nbytes / 16;
  for (var i = 0; i < DIMS.length; i++) {
    if (Math.ceil(w / DIMS[i][0]) * Math.ceil(h / DIMS[i][1]) === n) return DIMS[i];
  }
  return null;
}

// Decode an image-space rect [x0,x1) x [y0,y1) of a w x h ASTC texture to top-down packed RGBA
// (b | g<<8 | r<<16 | a<<24), like the rsx preview PNGs.
function decodeAstcRegion(data, w, h, bw, bh, x0, x1, y0, y1) {
  var numBX = Math.ceil(w / bw), numBY = Math.ceil(h / bh);
  var bxLo = Math.floor(x0 / bw), bxHi = Math.floor((x1 - 1) / bw);
  var byLo = numBY - 1 - Math.floor((y1 - 1) / bh);
  var byHi = numBY - 1 - Math.floor(y0 / bh);
  var ow = x1 - x0, oh = y1 - y0;
  var out = new Int32Array(ow * oh);
  var blk = new Int32Array(bw * bh);
  for (var by = byLo; by <= byHi; by++) {
    var imgRow = (numBY - 1 - by) * bh;
    for (var bx = bxLo; bx <= bxHi; bx++) {
      decodeBlock(data, (by * numBX + bx) * 16, bw, bh, blk);
      for (var t = 0; t < bh; t++) {
        var ir = imgRow + (bh - 1 - t); // full flip: stream is bottom-up, texels too
        if (ir < y0 || ir >= y1) continue;
        for (var s = 0; s < bw; s++) {
          var ix = bx * bw + s;
          if (ix < x0 || ix >= x1) continue;
          out[(ir - y0) * ow + (ix - x0)] = blk[t * bw + s];
        }
      }
    }
  }
  return { w: ow, h: oh, rgba: out };
}

// Frame 96 of the turntable atlas: 8 cols x 16 rows, col 0 row 12, alpha-bbox cropped and
// box-resized to targetW. Returns {w, h, data: RGBA8 top-down straight alpha} or null.
// r94 (owner 2026-12-18 "build it with the exact shader and ID7 table"): BMW's fx_welcome car shader, line for line
// (analysis/id7-cluster/shaders/VehicleFallback/fx_welcome_G05_TRIMA.frag; u_DiffuseValues / u_SpecularValues /
// u_ReflectionValues = the head unit's CARPAINT_BASE / SPEC / REFL vec4s, carpaint.js):
//   carpaintLin = pow(pow(mask.rgb, 2), (1/2, 1/12.5, 1)); out.rgb = beauty.rgb^2 * (1 - mask.a)
//     + (D.rgb^2 * carpaintLin.r^D.w + S.rgb^2 * carpaintLin.g^S.w + R.rgb^2 * carpaintLin.b) * mask.a; out = sqrt(out),
//   alpha too (out.w = beauty.a before the sqrt). b, m: 0xAARRGGBB texels -> the same packing.
function shadePixel(b, m, paint) {
  var ch = function (v, s) { return ((v >>> s) & 255) / 255; };
  var ma = ch(m, 24), mr = ch(m, 16), mg = ch(m, 8), mb = ch(m, 0);
  var kr = Math.pow(mr * mr, 0.5), kg = Math.pow(mg * mg, 1 / 12.5), kb = mb * mb;
  var D = paint.base, S = paint.spec, R = paint.refl, out = 0;
  for (var k = 0; k < 3; k++) {
    var sh8 = 16 - 8 * k, bc = ch(b, sh8);
    var c = bc * bc * (1 - ma) + (D[k] * D[k] * Math.pow(kr, D[3]) + S[k] * S[k] * Math.pow(kg, S[3]) + R[k] * R[k] * kb) * ma;
    var q = Math.round(Math.sqrt(c) * 255);
    out |= (q > 255 ? 255 : q) << sh8;
  }
  return (out | (Math.round(Math.sqrt(ch(b, 24)) * 255) << 24)) >>> 0;
}
// the turntable grid of the car shader in the same ramres (its vertex shader text bakes u_colNum / u_rowNum; G05: 8 x 16)
function gridOf(blobs) {
  for (var i = 0; i < blobs.length; i++) {
    if (blobs[i].type !== 6 || !blobs[i].ok || !blobs[i].data) continue;
    var t = Buffer.from(blobs[i].data).toString('latin1');
    var c = /u_colNum\s*=\s*float\(\s*([0-9.]+)\s*\)/.exec(t), r = /u_rowNum\s*=\s*float\(\s*([0-9.]+)\s*\)/.exec(t);
    if (c && r && /u_DiffuseValues/.test(t) && +c[1] >= 1 && +r[1] >= 1) return [Math.round(+c[1]), Math.round(+r[1])];
  }
  return [8, 16];
}
var FRAME = 96;   // the front 3/4 view (G05: col 0, row 12), the frame the owner approved (r93)
// Frame FRAME of the turntable atlas, alpha-bbox cropped and box-resized to targetW; paint ({base, spec, refl}: vec4s)
// recolours it with shadePixel through the atlas's paint mask. Returns {w, h, data: RGBA8 top-down straight alpha, grid,
// atlas, mask} or null.
// the turntable atlas (the largest welcome / beauty texture, else a square one of 2048+) and its paint mask: the same size,
// 'mask' in its name and the rest of its name the atlas's (G05 tex_..._welcome_..._bitmap / _mask_bitmap, G20-era
// tex_<trim>_beauty_bitmap / tex_<trim>_mask_bitmap), else the only same-size mask. blobs: readRamres -> { atlas, mask }
function pickTextures(blobs) {
  var tex = blobs.filter(function (b) { return b.type === 3 && b.ok && b.w > 0 && b.h > 0; }), atlas = null, i;
  for (i = 0; i < tex.length; i++) if (/welcome|beauty/i.test(tex[i].name) && !/mask/i.test(tex[i].name) && (!atlas || tex[i].w * tex[i].h > atlas.w * atlas.h)) atlas = tex[i];   // the largest one
  for (i = 0; i < tex.length && !atlas; i++) if (tex[i].w === tex[i].h && !/mask/i.test(tex[i].name) && tex[i].w >= 2048) atlas = tex[i];
  if (!atlas) return { atlas: null, mask: null };
  var stem = function (n) { return n.toLowerCase().replace(/_?(beauty|mask)/g, ''); };
  var same = tex.filter(function (t) { return t !== atlas && /mask/i.test(t.name) && t.w === atlas.w && t.h === atlas.h; });
  return { atlas: atlas, mask: same.filter(function (t) { return stem(t.name) === stem(atlas.name); })[0] || (same.length === 1 ? same[0] : null) };
}
function carBitmap(ramresBuf, targetW, paint) {
  var blobs = readRamres(ramresBuf), pick = pickTextures(blobs), atlas = pick.atlas, i;
  if (!atlas) return null;
  var dims = pickBlockDims(atlas.w, atlas.h, atlas.data.length);
  if (!dims) return null;
  var g = gridOf(blobs), idx = FRAME < g[0] * g[1] ? FRAME : 0, col = idx % g[0], row = Math.floor(idx / g[0]);
  var fw = Math.floor(atlas.w / g[0]), fh = Math.floor(atlas.h / g[1]);
  var x0 = col * fw, y0 = row * fh;
  var reg = decodeAstcRegion(atlas.data, atlas.w, atlas.h, dims[0], dims[1], x0, x0 + fw, y0, y0 + fh);
  var mask = paint ? pick.mask : null;
  if (mask) {
    var md = pickBlockDims(mask.w, mask.h, mask.data.length);
    var mreg = md && decodeAstcRegion(mask.data, mask.w, mask.h, md[0], md[1], x0, x0 + fw, y0, y0 + fh);
    if (mreg) for (i = 0; i < fw * fh; i++) reg.rgba[i] = shadePixel(reg.rgba[i], mreg.rgba[i], paint);
    else mask = null;
  }
  // alpha bbox
  var minX = fw, minY = fh, maxX = -1, maxY = -1;
  for (var y = 0; y < fh; y++) {
    for (var x = 0; x < fw; x++) {
      if (((reg.rgba[y * fw + x] >>> 24) & 255) > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null; // fully transparent frame
  var cw = maxX - minX + 1, ch = maxY - minY + 1;
  // box-resize to targetW, keep aspect (0.3.89: the aspect the model's own quad shows a frame at, quadStretch)
  var tw = Math.min(targetW, cw);
  var th = Math.max(1, Math.round(ch * tw / cw * quadStretch(blobs, fw / fh)));
  var data = Buffer.alloc(tw * th * 4);
  for (var oy = 0; oy < th; oy++) {
    var sy0 = Math.floor(oy * ch / th), sy1 = Math.max(sy0 + 1, Math.floor((oy + 1) * ch / th));
    for (var ox = 0; ox < tw; ox++) {
      var sx0 = Math.floor(ox * cw / tw), sx1 = Math.max(sx0 + 1, Math.floor((ox + 1) * cw / tw));
      var rs = 0, gs = 0, bs = 0, as = 0, cnt = 0;
      for (var sy = sy0; sy < sy1 && sy <= maxY - minY; sy++) {
        for (var sx = sx0; sx < sx1 && sx <= maxX - minX; sx++) {
          var v = reg.rgba[(minY + sy) * fw + minX + sx];
          rs += (v >> 16) & 255; gs += (v >> 8) & 255; bs += v & 255; as += (v >>> 24) & 255; cnt++;
        }
      }
      var q = (oy * tw + ox) * 4;
      if (cnt) { data[q] = rs / cnt | 0; data[q + 1] = gs / cnt | 0; data[q + 2] = bs / cnt | 0; data[q + 3] = as / cnt | 0; }
    }
  }
  return { w: tw, h: th, data: data, grid: g, atlas: atlas.name, mask: mask ? mask.name : null };
}

// 0.3.89 (owner 2026-12-18, a G16 photo: the car stretched): the height factor a frame is shown at: the model's welcome quad
// (vehicle_welcomeShape, x / z extents; G05 and G20: 512 x 256 = the cell's 2:1, so 1) over the atlas cell's shape (cellAsp = w / h);
// 1 without a quad or for an odd one (outside 0.25 - 4)
function quadStretch(blobs, cellAsp) {
  for (var i = 0; i < blobs.length; i++) {
    var b = blobs[i];
    if (b.type !== 1 || !b.data || !/welcomeShape_Vec3Buffer$/.test(b.name || '') || b.data.length < 36 || b.data.length % 12) continue;
    var d = Buffer.from(b.data), x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (var o = 0; o < d.length; o += 12) { var x = d.readFloatLE(o), z = d.readFloatLE(o + 8); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    var s = (z1 - z0) / (x1 - x0) * cellAsp;
    return s > 0.25 && s < 4 ? s : 1;
  }
  return 1;
}
// 0.3.89: rect r [x, y, w, h] for a picture of aspect asp (h / w) inside it, its shape kept: a flatter one the full width on the
// rect's floor (bottom), a taller one the full height, centred
function fitBox(r, asp) {
  if (!(asp > 0)) return r.slice();
  if (asp <= r[3] / r[2]) { var h = Math.max(1, Math.round(r[2] * asp)); return [r[0], r[1] + r[3] - h, r[2], h]; }
  var w = Math.max(1, Math.round(r[3] / asp)); return [r[0] + Math.round((r[2] - w) / 2), r[1], w, r[3]];
}

// r94: the car ramres out of a kombi_model Trim zip (G20-era head units, ariciu 2026-12-17: TrimJ.zip): the zip's
// central directory (sizes stay right with a data descriptor), its largest *.ramres member, stored (0) or deflated (8).
// -> Buffer | null
function readZipRamres(buf) {
  var zlib = require('zlib'), e = -1;
  for (var o = buf.length - 22; o >= Math.max(0, buf.length - 65557); o--) if (buf.readUInt32LE(o) === 0x06054b50) { e = o; break; }
  if (e < 0) return null;
  var n = buf.readUInt16LE(e + 10), p = buf.readUInt32LE(e + 16), best = null;
  for (var k = 0; k < n && p + 46 <= buf.length; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    var method = buf.readUInt16LE(p + 10), csz = buf.readUInt32LE(p + 20), usz = buf.readUInt32LE(p + 24);
    var nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    var name = buf.toString('latin1', p + 46, p + 46 + nl);
    if (/\.ramres$/i.test(name) && (method === 0 || method === 8) && (!best || usz > best.usz)) best = { method: method, csz: csz, usz: usz, lo: lo };
    p += 46 + nl + xl + cl;
  }
  if (!best || best.lo + 30 > buf.length || buf.readUInt32LE(best.lo) !== 0x04034b50) return null;
  var d = best.lo + 30 + buf.readUInt16LE(best.lo + 26) + buf.readUInt16LE(best.lo + 28);
  if (d + best.csz > buf.length) return null;
  var raw = buf.slice(d, d + best.csz);
  return best.method === 8 ? zlib.inflateRawSync(raw) : raw;
}

module.exports = { readRamres: readRamres, readBlob: readBlob, lz4Block: lz4Block, decodeBlock: decodeBlock, decodeAstcRegion: decodeAstcRegion, pickBlockDims: pickBlockDims, carBitmap: carBitmap, pickTextures: pickTextures, shadePixel: shadePixel, gridOf: gridOf, readZipRamres: readZipRamres, quadStretch: quadStretch, fitBox: fitBox, FRAME: FRAME };
