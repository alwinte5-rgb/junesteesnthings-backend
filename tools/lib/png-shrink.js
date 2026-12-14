'use strict';
/* Shrinks a PNG with Node's own zlib, no image library (owner, 2026-12-14:
 * "I added one and it gave an error"). Cloudinary's Free plan refuses a
 * picture over 25 megapixels ("Maximum image size is 25 Megapixels. Requested
 * 34.5 Megapixels") or a file over 10 MB, and some Gooten blank pictures are
 * bigger than that. The designer shows a blank at most 1600px wide, so a copy
 * a few times smaller loses nothing on screen.
 *
 * Reads every non-interlaced PNG (grey, RGB, palette, grey+alpha, RGBA; 1 to
 * 16 bits; tRNS), averages it down by a whole-number box (alpha-weighted, so
 * see-through edges do not go dark) while it inflates, a row at a time, and
 * writes an 8-bit RGB or RGBA PNG. Throws on anything else. */
const zlib = require('zlib');
const { promisify } = require('util');

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const MAX_SIDE = 2400;
/* Under Cloudinary's 10 MB, with room to spare. */
const MAX_BYTES = 8000000;
const MAX_PIXELS = 200000000;
/* One row is held at a time, so a side is capped too: 200 MP in one row would be a 1.6 GB row. */
const MAX_WIDE = 50000;
const deflate = promisify(zlib.deflate);

const isPng = (buf) => Buffer.isBuffer(buf) && buf.length > 8 && buf.subarray(0, 8).equals(SIG);

class PngError extends Error {}

function readChunks(buf) {
  const out = [];
  let p = 8;
  while (p + 12 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    if (p + 12 + len > buf.length) throw new PngError('the PNG is cut short');
    out.push({ type, data: buf.subarray(p + 8, p + 8 + len) });
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}

function header(chunks) {
  const ih = chunks[0] && chunks[0].type === 'IHDR' ? chunks[0].data : null;
  if (!ih || ih.length < 13) throw new PngError('the PNG has no header');
  const h = { width: ih.readUInt32BE(0), height: ih.readUInt32BE(4), depth: ih[8], type: ih[9], interlace: ih[12] };
  if (!CHANNELS[h.type] || !DEPTHS[h.type].includes(h.depth) || ih[10] !== 0 || ih[11] !== 0) throw new PngError('the PNG is of a kind this cannot read');
  if (h.interlace !== 0) throw new PngError('the PNG is interlaced');
  if (!h.width || !h.height || h.width > MAX_WIDE || h.height > MAX_WIDE || h.width * h.height > MAX_PIXELS) throw new PngError('the PNG is too large to read');
  return h;
}

const paeth = (a, b, c) => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** Undoes one row's filter in place; `prev` is the row above, already undone. */
function unfilter(kind, row, prev, bpp) {
  const n = row.length;
  switch (kind) {
    case 0: return;
    case 1: for (let i = bpp; i < n; i++) row[i] = (row[i] + row[i - bpp]) & 255; return;
    case 2: for (let i = 0; i < n; i++) row[i] = (row[i] + prev[i]) & 255; return;
    case 3: for (let i = 0; i < n; i++) row[i] = (row[i] + (((i >= bpp ? row[i - bpp] : 0) + prev[i]) >> 1)) & 255; return;
    case 4: for (let i = 0; i < n; i++) row[i] = (row[i] + paeth(i >= bpp ? row[i - bpp] : 0, prev[i], i >= bpp ? prev[i - bpp] : 0)) & 255; return;
    default: throw new PngError('the PNG has a row filter this cannot read');
  }
}

/** One row of samples as 8-bit RGBA into `rgba` (width * 4). */
function toRgba(h, row, rgba, palette, trns) {
  const { width, depth, type } = h;
  const ch = CHANNELS[type];
  const max = (1 << depth) - 1;
  const sample = (x, c) => {
    if (depth === 8) return row[x * ch + c];
    if (depth === 16) return (row[(x * ch + c) * 2] << 8) | row[(x * ch + c) * 2 + 1];
    const bit = (x * ch + c) * depth;
    return (row[bit >> 3] >> (8 - depth - (bit & 7))) & max;
  };
  const to8 = (v) => (depth === 16 ? v >> 8 : depth === 8 ? v : Math.round((v * 255) / max));
  for (let x = 0, o = 0; x < width; x++, o += 4) {
    if (type === 3) {
      const i = sample(x, 0);
      if (i * 3 + 2 >= palette.length) throw new PngError('the PNG names a colour its palette lacks');
      rgba[o] = palette[i * 3]; rgba[o + 1] = palette[i * 3 + 1]; rgba[o + 2] = palette[i * 3 + 2];
      rgba[o + 3] = trns && i < trns.length ? trns[i] : 255;
    } else if (type === 0 || type === 4) {
      const v = sample(x, 0);
      rgba[o] = rgba[o + 1] = rgba[o + 2] = to8(v);
      rgba[o + 3] = type === 4 ? to8(sample(x, 1)) : (trns && trns.length >= 2 && v === trns.readUInt16BE(0) ? 0 : 255);
    } else {
      const r = sample(x, 0), g = sample(x, 1), b = sample(x, 2);
      rgba[o] = to8(r); rgba[o + 1] = to8(g); rgba[o + 2] = to8(b);
      rgba[o + 3] = type === 6 ? to8(sample(x, 3))
        : (trns && trns.length >= 6 && r === trns.readUInt16BE(0) && g === trns.readUInt16BE(2) && b === trns.readUInt16BE(4) ? 0 : 255);
    }
  }
}

/** The smallest whole-number box that brings the longer side to `maxSide`. */
const boxFor = (w, h, maxSide) => Math.max(1, Math.ceil(Math.max(w, h) / maxSide));

/** Decodes `buf`, averaging each f x f box into one pixel as rows arrive. */
async function decodeShrunk(buf, maxSide) {
  if (!isPng(buf)) throw new PngError('not a PNG');
  const chunks = readChunks(buf);
  const h = header(chunks);
  const palette = (chunks.find((c) => c.type === 'PLTE') || {}).data || Buffer.alloc(0);
  const trns = (chunks.find((c) => c.type === 'tRNS') || {}).data || null;
  if (h.type === 3 && !palette.length) throw new PngError('the PNG has no palette');
  const idat = Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data));
  if (!idat.length) throw new PngError('the PNG has no picture data');
  const bits = CHANNELS[h.type] * h.depth;
  const bpp = Math.max(1, bits >> 3);
  const rowBytes = Math.ceil((h.width * bits) / 8);
  const f = boxFor(h.width, h.height, maxSide);
  const ow = Math.ceil(h.width / f), oh = Math.ceil(h.height / f);
  const out = Buffer.alloc(ow * oh * 4);
  const sum = new Float64Array(ow * 4), count = new Uint32Array(ow);
  const rgba = Buffer.alloc(h.width * 4);
  /* Two rows, swapped: the one being read and the one above it (zeros at first). */
  let cur = Buffer.alloc(rowBytes + 1), above = Buffer.alloc(rowBytes + 1), fill = 0, y = 0;

  const flush = (oy) => {
    for (let ox = 0; ox < ow; ox++) {
      const n = count[ox], a = sum[ox * 4 + 3], o = (oy * ow + ox) * 4;
      if (a > 0) { out[o] = Math.round(sum[ox * 4] / a); out[o + 1] = Math.round(sum[ox * 4 + 1] / a); out[o + 2] = Math.round(sum[ox * 4 + 2] / a); }
      out[o + 3] = n ? Math.round(a / n) : 0;
    }
    sum.fill(0); count.fill(0);
  };
  const takeRow = () => {
    const row = cur.subarray(1);
    unfilter(cur[0], row, above.subarray(1), bpp);
    toRgba(h, row, rgba, palette, trns);
    for (let x = 0; x < h.width; x++) {
      const ox = (x / f) | 0, i = x * 4, a = rgba[i + 3];
      sum[ox * 4] += rgba[i] * a; sum[ox * 4 + 1] += rgba[i + 1] * a; sum[ox * 4 + 2] += rgba[i + 2] * a; sum[ox * 4 + 3] += a;
      count[ox] += 1;
    }
    [cur, above] = [above, cur];
    y += 1;
    if (y % f === 0 || y === h.height) flush(Math.ceil(y / f) - 1);
  };

  const inflater = zlib.createInflate();
  inflater.end(idat);
  try {
    for await (const chunk of inflater) {
      let p = 0;
      while (p < chunk.length && y < h.height) {
        const take = Math.min(chunk.length - p, rowBytes + 1 - fill);
        chunk.copy(cur, fill, p, p + take);
        fill += take; p += take;
        if (fill === rowBytes + 1) { takeRow(); fill = 0; }
      }
      if (y >= h.height) break;
    }
  } catch (e) {
    if (e instanceof PngError) throw e;
    throw new PngError('the PNG’s picture data could not be read');
  } finally { inflater.destroy(); }
  if (y < h.height) throw new PngError('the PNG’s picture data is cut short');
  return { width: ow, height: oh, rgba: out, from: { width: h.width, height: h.height } };
}

/** Halves an RGBA picture (2 x 2 boxes, alpha-weighted). */
function halve({ width, height, rgba }) {
  const ow = Math.ceil(width / 2), oh = Math.ceil(height / 2);
  const out = Buffer.alloc(ow * oh * 4);
  for (let oy = 0; oy < oh; oy++) for (let ox = 0; ox < ow; ox++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const x = ox * 2 + dx, yy = oy * 2 + dy;
      if (x >= width || yy >= height) continue;
      const i = (yy * width + x) * 4, al = rgba[i + 3];
      r += rgba[i] * al; g += rgba[i + 1] * al; b += rgba[i + 2] * al; a += al; n += 1;
    }
    const o = (oy * ow + ox) * 4;
    if (a > 0) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); }
    out[o + 3] = Math.round(a / n);
  }
  return { width: ow, height: oh, rgba: out };
}

const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(...bufs) {
  let c = -1;
  for (const b of bufs) for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'latin1');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(t, data));
  return Buffer.concat([len, t, data, crc]);
}

/** An 8-bit PNG: RGB when every pixel is opaque, else RGBA. Each row takes
 *  the filter with the smallest sum of bytes (libpng's own rule of thumb). */
async function encode({ width, height, rgba }) {
  let opaque = true;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { opaque = false; break; }
  const ch = opaque ? 3 : 4, rowBytes = width * ch;
  const raw = Buffer.alloc((rowBytes + 1) * height);
  let prev = Buffer.alloc(rowBytes), row = Buffer.alloc(rowBytes);
  const trial = Buffer.alloc(rowBytes);
  for (let y = 0; y < height; y++) {
    /* Lets the web server answer other requests while a big picture is written. */
    if (y && y % 64 === 0) await new Promise(setImmediate);
    for (let x = 0; x < width; x++) for (let c = 0; c < ch; c++) row[x * ch + c] = rgba[(y * width + x) * 4 + c];
    let best = 0, bestSum = Infinity, bestRow = null;
    for (let kind = 0; kind < 5; kind++) {
      let s = 0;
      for (let i = 0; i < rowBytes; i++) {
        const a = i >= ch ? row[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
        const v = (row[i] - (kind === 0 ? 0 : kind === 1 ? a : kind === 2 ? b : kind === 3 ? (a + b) >> 1 : paeth(a, b, c))) & 255;
        trial[i] = v; s += v < 128 ? v : 256 - v;
      }
      if (s < bestSum) { bestSum = s; best = kind; bestRow = Buffer.from(trial); }
    }
    const o = y * (rowBytes + 1);
    raw[o] = best; bestRow.copy(raw, o + 1);
    const was = prev; prev = row; row = was;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = opaque ? 2 : 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', await deflate(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** `buf` as a PNG whose longer side is at most `maxSide` and whose file is at
 *  most `maxBytes`, halving further while the file is too big. */
async function shrinkPng(buf, { maxSide = MAX_SIDE, maxBytes = MAX_BYTES, minSide = 400 } = {}) {
  let pic = await decodeShrunk(buf, maxSide);
  const from = pic.from;
  let png = await encode(pic);
  while (png.length > maxBytes) {
    if (Math.max(pic.width, pic.height) / 2 < minSide) throw new PngError('the PNG stays too big however small it is made');
    pic = halve(pic);
    png = await encode(pic);
  }
  return { buffer: png, width: pic.width, height: pic.height, from };
}

module.exports = { isPng, shrinkPng, decodeShrunk, encode, halve, boxFor, crc32, PngError, MAX_SIDE, MAX_BYTES };
