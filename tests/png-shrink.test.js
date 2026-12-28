'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../tools/lib/png-shrink');

/** An RGBA picture filled by `fn(x, y)` -> [r, g, b, a]. */
function pic(width, height, fn) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set(fn(x, y), (y * width + x) * 4);
  return { width, height, rgba };
}

test('png-shrink: what it writes it reads back exactly, RGB when opaque, RGBA when not', async () => {
  const see = pic(37, 23, (x, y) => [(x * 7) & 255, (y * 11) & 255, (x * y) & 255, (x + y) % 5 ? 255 : 90]);
  const png = await P.encode(see);
  assert.ok(P.isPng(png));
  assert.strictEqual(png[25], 6, 'colour type RGBA');
  const back = await P.decodeShrunk(png, 1000);
  assert.deepStrictEqual([back.width, back.height], [37, 23]);
  assert.ok(back.rgba.equals(see.rgba));
  const solid = pic(9, 4, (x) => [x * 20, 1, 2, 255]);
  const png2 = await P.encode(solid);
  assert.strictEqual(png2[25], 2, 'colour type RGB: no alpha to keep');
  assert.ok((await P.decodeShrunk(png2, 1000)).rgba.equals(solid.rgba));
});

test('png-shrink: averages whole boxes; a see-through pixel does not darken its box', async () => {
  /* 4 x 2, box 2: left box = white + see-through black, right box = red + blue. */
  const src = pic(4, 2, (x, y) => (x < 2 ? (x === 0 && y === 0 ? [0, 0, 0, 0] : [255, 255, 255, 255]) : (y ? [0, 0, 255, 255] : [255, 0, 0, 255])));
  const d = await P.decodeShrunk(await P.encode(src), 2);
  assert.deepStrictEqual([d.width, d.height], [2, 1]);
  assert.deepStrictEqual([...d.rgba], [255, 255, 255, 191, 128, 0, 128, 255]);
  assert.strictEqual(P.boxFor(5874, 5874, 2400), 3);
  assert.strictEqual(P.boxFor(2400, 100, 2400), 1, 'already small enough: left as it is');
  assert.strictEqual(P.boxFor(2401, 100, 2400), 2);
});

test('png-shrink: a big picture comes back no longer than maxSide, and under maxBytes', async () => {
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 255;
  const big = pic(301, 120, () => [noise(), noise(), noise(), 255]);
  const r = await P.shrinkPng(await P.encode(big), { maxSide: 100 });
  assert.deepStrictEqual([r.width, r.height, r.from.width, r.from.height], [76, 30, 301, 120], 'box 4');
  const tiny = await P.shrinkPng(await P.encode(big), { maxSide: 400, maxBytes: 30000, minSide: 10 });
  assert.ok(tiny.buffer.length <= 30000 && tiny.width < 301, 'halved until the file fits');
  await assert.rejects(P.shrinkPng(await P.encode(big), { maxSide: 400, maxBytes: 10, minSide: 200 }), P.PngError);
});

test('png-shrink: refuses what it cannot read, by name', async () => {
  await assert.rejects(P.decodeShrunk(Buffer.from('not a picture'), 100), /not a PNG/);
  const png = await P.encode(pic(20, 20, (x) => [x, x, x, 255]));
  await assert.rejects(P.decodeShrunk(png.subarray(0, png.length - 30), 100), /cut short/);
  const inter = Buffer.from(png);
  inter[28] = 1;                                     // IHDR interlace byte
  inter.writeUInt32BE(P.crc32(inter.subarray(12, 29)), 29);
  await assert.rejects(P.decodeShrunk(inter, 100), /interlaced/);
  const huge = Buffer.from(png);
  huge.writeUInt32BE(20000, 16); huge.writeUInt32BE(20000, 20);
  await assert.rejects(P.decodeShrunk(huge, 100), /too large to read/);
  const long = Buffer.from(png);
  long.writeUInt32BE(60000, 16); long.writeUInt32BE(1, 20);
  await assert.rejects(P.decodeShrunk(long, 100), /too large to read/, 'a 60000 x 1 picture is few pixels but one huge row');
  assert.strictEqual(P.crc32(Buffer.from('IEND', 'latin1')), 0xae426082, 'the PNG checksum of an empty IEND');
});
