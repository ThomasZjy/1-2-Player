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
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0xd9) { i += 2; continue; }
    const length = buf.readUInt16BE(i + 2);
    if (length < 2) return null;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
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
    if (meta && meta.width && meta.height) return meta;
    return null;
  } catch {
    return null;
  } finally {
    if (fd) await fd.close().catch(() => {});
  }
}

module.exports = { readImageMeta };
