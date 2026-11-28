#!/usr/bin/env node
/**
 * 将 EXR 解码为 RGBA32F 裸数据，供 WebGL2 浮点纹理预览。
 * 用法: node demo/hdr/convert-exr.mjs <input.exr> [output-basename]
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const input = process.argv[2];
const baseArg = process.argv[3];
if (!input) {
  console.error('usage: node demo/hdr/convert-exr.mjs <input.exr> [output-basename]');
  process.exit(2);
}
const ffmpeg = process.env.P12_FFMPEG || 'D:/dsh-bin/playbacktool/resources/ffmpeg/ffmpeg.exe';
const outBase = resolve(baseArg || input.replace(/\.exr$/i, ''));
const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', input], { encoding: 'utf8' });
const text = (probe.stderr || '') + (probe.stdout || '');
const m = text.match(/Video: exr, ([^,]+).*?, (\d+)x(\d+)/);
if (!m) {
  console.error('无法识别 EXR 尺寸/像素格式');
  process.exit(1);
}
const width = Number(m[2]);
const height = Number(m[3]);
const raw = `${outBase}.gbrpf32`;
const out = `${outBase}.rgba32f`;
const conv = spawnSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', input, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gbrpf32le', raw], { encoding: 'utf8' });
if (conv.status !== 0 || !existsSync(raw)) {
  console.error('EXR 浮点解码失败', conv.stderr);
  process.exit(1);
}
const planes = readFileSync(raw);
const pixels = width * height;
if (planes.length !== pixels * 12) {
  console.error(`裸数据尺寸不符: ${planes.length} != ${pixels * 12}`);
  process.exit(1);
}
const rgba = Buffer.allocUnsafe(pixels * 16);
let min = Infinity, max = -Infinity, maxLum = 0, overOne = 0, negative = 0, zeros = 0;
for (let i = 0; i < pixels; i++) {
  const g = planes.readFloatLE(i * 4);
  const b = planes.readFloatLE((pixels + i) * 4);
  const r = planes.readFloatLE((pixels * 2 + i) * 4);
  const o = i * 16;
  rgba.writeFloatLE(r, o);
  rgba.writeFloatLE(g, o + 4);
  rgba.writeFloatLE(b, o + 8);
  rgba.writeFloatLE(1, o + 12);
  if (r < min) min = r; if (g < min) min = g; if (b < min) min = b;
  if (r > max) max = r; if (g > max) max = g; if (b > max) max = b;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum > maxLum) maxLum = lum;
  if (r > 1 || g > 1 || b > 1) overOne++;
  if (r < 0 || g < 0 || b < 0) negative++;
  if (r === 0 && g === 0 && b === 0) zeros++;
}
writeFileSync(out, rgba);
const meta = {
  source: input.replaceAll('\\', '/'),
  pixelFormat: m[1].trim(),
  width, height,
  format: 'rgba32f',
  channels: 'G,B,R planar -> RGBA interleaved',
  min: Number(min.toFixed(6)),
  max: Number(max.toFixed(6)),
  maxLuminance: Number(maxLum.toFixed(6)),
  overOnePixels: overOne,
  negativePixels: negative,
  zeroPixels: zeros,
  pixelCount: pixels,
  overOneRatio: Number((overOne / pixels).toFixed(6)),
  derivedFrom: input,
  rawBytes: rgba.length,
  sha256: createHash('sha256').update(rgba).digest('hex'),
};
writeFileSync(`${outBase}.json`, JSON.stringify(meta, null, 2) + '\n');
console.log(JSON.stringify(meta, null, 2));
