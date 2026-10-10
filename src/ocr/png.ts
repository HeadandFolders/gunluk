/**
 * Uncompressed grayscale PNG. Finger writing has no canvas library, so the
 * strokes are painted into a bitmap and wrapped in a PNG the vision model can read.
 */

const CRC_TABLE = makeCrcTable();

export function renderInkPng(
  width: number,
  height: number,
  strokes: { x: number; y: number }[][],
): Uint8Array {
  const gray = new Uint8Array(width * height);
  gray.fill(255);
  for (const stroke of strokes) {
    if (!stroke.length) continue;
    stamp(gray, width, height, stroke[0].x, stroke[0].y);
    for (let i = 1; i < stroke.length; i++) {
      const from = stroke[i - 1];
      const to = stroke[i];
      trace(gray, width, height, from.x, from.y, to.x, to.y);
    }
  }
  return encodeGrayPng(width, height, gray);
}

function stamp(gray: Uint8Array, width: number, height: number, x: number, y: number) {
  const cx = Math.round(x);
  const cy = Math.round(y);
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dy * dy > 5) continue;
      const px = cx + dx;
      const py = cy + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      gray[py * width + px] = 0;
    }
  }
}

function trace(
  gray: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stamp(gray, width, height, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
  }
}

function encodeGrayPng(width: number, height: number, gray: Uint8Array): Uint8Array {
  const raw = new Uint8Array(height * (width + 1));
  for (let y = 0; y < height; y++) {
    const row = y * (width + 1);
    raw[row] = 0;
    raw.set(gray.subarray(y * width, (y + 1) * width), row + 1);
  }

  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 0;

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [signature, chunk('IHDR', ihdr), chunk('IDAT', zlibStore(raw)), chunk('IEND', new Uint8Array())];
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function zlibStore(data: Uint8Array): Uint8Array {
  const blocks: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  let offset = 0;
  while (offset < data.length) {
    const n = Math.min(65535, data.length - offset);
    const last = offset + n >= data.length;
    const header = new Uint8Array(5 + n);
    header[0] = last ? 0x01 : 0x00;
    header[1] = n & 0xff;
    header[2] = (n >> 8) & 0xff;
    const nlen = (~n) & 0xffff;
    header[3] = nlen & 0xff;
    header[4] = (nlen >> 8) & 0xff;
    header.set(data.subarray(offset, offset + n), 5);
    blocks.push(header);
    offset += n;
  }
  blocks.push(adler32(data));
  const size = blocks.reduce((sum, block) => sum + block.length, 0);
  const out = new Uint8Array(size);
  let at = 0;
  for (const block of blocks) {
    out.set(block, at);
    at += block.length;
  }
  return out;
}

function adler32(data: Uint8Array): Uint8Array {
  let s1 = 1;
  let s2 = 0;
  for (const byte of data) {
    s1 = (s1 + byte) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  const out = new Uint8Array(4);
  const sum = ((s2 << 16) | s1) >>> 0;
  new DataView(out.buffer).setUint32(0, sum);
  return out;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function makeCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}
