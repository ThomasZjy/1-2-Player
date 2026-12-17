'use strict';

const fs = require('node:fs');

async function readAt(fd, length, position) {
  const target = Buffer.alloc(length);
  try {
    const result = await fd.read(target, 0, length, position);
    return target.subarray(0, result.bytesRead);
  } catch {
    return null;
  }
}

function parsePng(buf) {
  if (!buf || buf.length < 26) return null;
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colorType = buf[25];
  return { width, height, hasAlpha: colorType === 4 || colorType === 6 };
}

function parseJpeg(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      i += 2;
      continue;
    }
    const length = buf.readUInt16BE(i + 2);
    if (length < 2) return null;
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5), hasAlpha: false };
    }
    i += 2 + length;
  }
  return null;
}

function parseTga(buf) {
  if (!buf || buf.length < 18) return null;
  const imageType = buf[2];
  if (![2, 3, 10, 11].includes(imageType)) return null;
  const width = buf.readUInt16LE(12);
  const height = buf.readUInt16LE(14);
  const bpp = buf[16];
  if (!width || !height) return null;
  return { width, height, hasAlpha: bpp === 32 };
}

function parseTiff(buf) {
  if (!buf || buf.length < 8) return null;
  const le = buf.toString('ascii', 0, 2) === 'II';
  const be = buf.toString('ascii', 0, 2) === 'MM';
  if (!le && !be) return null;
  const u16 = (off) => (le ? buf.readUInt16LE(off) : buf.readUInt16BE(off));
  const u32 = (off) => (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off));
  const ifd = u32(4);
  if (ifd + 2 > buf.length) return null;
  const count = u16(ifd);
  let width = null;
  let height = null;
  for (let i = 0; i < count; i++) {
    const off = ifd + 2 + i * 12;
    if (off + 12 > buf.length) break;
    const tag = u16(off);
    if (tag === 256) width = u16(off + 8);
    if (tag === 257) height = u16(off + 8);
  }
  if (!width || !height) return null;
  return { width, height, hasAlpha: true };
}

function parseExr(buf) {
  if (!buf || buf.length < 32 || buf.readUInt32LE(0) !== 20000630) return null;
  const name = Buffer.from('dataWindow', 'ascii');
  const at = buf.indexOf(name);
  if (at < 0) return null;
  const type = buf.indexOf(Buffer.from('box2i\0', 'ascii'), at + name.length + 1);
  if (type < 0) return null;
  const sizeAt = type + 6;
  if (sizeAt + 20 > buf.length) return null;
  const size = buf.readUInt32LE(sizeAt);
  if (size < 16) return null;
  const xMin = buf.readInt32LE(sizeAt + 4);
  const yMin = buf.readInt32LE(sizeAt + 8);
  const xMax = buf.readInt32LE(sizeAt + 12);
  const yMax = buf.readInt32LE(sizeAt + 16);
  const width = xMax - xMin + 1;
  const height = yMax - yMin + 1;
  if (width <= 0 || height <= 0) return null;
  return { width, height, hasAlpha: true };
}

function parseDpx(buf) {
  if (!buf || buf.length < 800) return null;
  const magic = buf.toString('ascii', 0, 4);
  if (magic !== 'SDPX' && magic !== 'XPDS') return null;
  const be = magic === 'SDPX';
  const u32 = (off) => (be ? buf.readUInt32BE(off) : buf.readUInt32LE(off));
  const width = u32(772);
  const height = u32(776);
  if (!width || !height || width > 65535 || height > 65535) return null;
  const descriptor = buf[792];
  return { width, height, hasAlpha: descriptor === 51 };
}

async function readImageMeta(filePath) {
  let fd;
  try {
    fd = await fs.promises.open(filePath, 'r');
    const header = await readAt(fd, 65536, 0);
    if (!header) return null;
    const ext = filePath.slice(filePath.lastIndexOf('.') + 1).toLowerCase();
    let meta = null;
    if (ext === 'png') meta = parsePng(header);
    else if (ext === 'jpg' || ext === 'jpeg') meta = parseJpeg(header);
    else if (ext === 'tga') meta = parseTga(header);
    else if (ext === 'tif' || ext === 'tiff') meta = parseTiff(header);
    else if (ext === 'exr') meta = parseExr(header);
    else if (ext === 'dpx') meta = parseDpx(header);
    if (meta && meta.width && meta.height) return meta;
    return null;
  } catch {
    return null;
  } finally {
    if (fd) await fd.close().catch(() => {});
  }
}

module.exports = { readImageMeta };
