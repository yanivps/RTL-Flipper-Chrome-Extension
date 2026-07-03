// Generates flat rounded-square PNG icons (no deps, pure Node) into icons/.
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

const COLOR = [79, 140, 255]; // #4f8cff
const SIZES = [16, 48, 128];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function makePng(size) {
  const r = Math.round(size * 0.22); // corner radius
  const inside = (x, y) => {
    // rounded-rect test
    const nx = Math.min(x, size - 1 - x);
    const ny = Math.min(y, size - 1 - y);
    if (nx >= r || ny >= r) return true;
    const dx = r - nx, dy = r - ny;
    return dx * dx + dy * dy <= r * r;
  };
  // White left-pointing arrow (← = right-to-left), in normalized 0..1 coords.
  const arrow = (gx, gy) => {
    const dy = Math.abs(gy - 0.5);
    const shaft = gx >= 0.34 && gx <= 0.78 && dy <= 0.085;
    const head = gx >= 0.18 && gx <= 0.46 && dy <= 0.26 * ((gx - 0.18) / (0.46 - 0.18));
    return shaft || head;
  };
  const raw = Buffer.alloc((size * 4 + 1) * size);
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      if (!inside(x, y)) { o += 4; continue; } // transparent outside rounded rect
      const white = arrow((x + 0.5) / size, (y + 0.5) / size);
      raw[o++] = white ? 255 : COLOR[0];
      raw[o++] = white ? 255 : COLOR[1];
      raw[o++] = white ? 255 : COLOR[2];
      raw[o++] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const s of SIZES) {
  fs.writeFileSync(path.join(outDir, `icon${s}.png`), makePng(s));
  console.log('wrote icons/icon' + s + '.png');
}
