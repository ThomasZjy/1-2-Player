#!/usr/bin/env node
/**
 * Spike 3: 从浮点帧验证 16 位 PNG 与 10 位 ProRes 4444 导出。
 * 输入为 convert-exr.mjs 生成的 RGBA32F 裸数据。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const ffmpeg = process.env.P12_FFMPEG || join(root, 'resources', 'ffmpeg', 'ffmpeg.exe');
const ffprobe = join(dirname(ffmpeg), 'ffprobe.exe');
const src = process.argv[2] || join(root, 'testdata', 'hdr', 'hdr-highlight.rgba32f');
const outDir = process.argv[3] || join(root, 'demo', 'tools', 'out', 'hdr-export');
const base = join(root, 'testdata', 'hdr', 'hdr-highlight.json');
if (!existsSync(src)) { console.error('缺少 RGBA32F，请先运行 convert-exr.mjs'); process.exit(2); }
const meta = JSON.parse(readFileSync(base, 'utf8'));
const w = meta.width, h = meta.height;
const floats = new Float32Array(readFileSync(src).buffer.slice(readFileSync(src).byteOffset, readFileSync(src).byteOffset + readFileSync(src).byteLength));
if (floats.length !== w * h * 4) { console.error('RGBA 尺寸不符'); process.exit(1); }

const srgb = (v) => { v = Math.max(0, Math.min(1, v)); return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; };
const aces = (x) => { x = Math.max(0, x); return Math.max(0, Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))); };
const to16 = (v) => Math.round(Math.max(0, Math.min(1, v)) * 65535);

// 两种输出：ACES 色调映射的 SDR；线性 0–1 截断（用于对照高光裁切）
const aces16 = Buffer.alloc(w * h * 6);
const linear16 = Buffer.alloc(w * h * 6);
for (let i = 0; i < w * h; i++) {
  const r = floats[i*4], g = floats[i*4+1], b = floats[i*4+2];
  const ar = srgb(aces(r)), ag = srgb(aces(g)), ab = srgb(aces(b));
  const lr = srgb(Math.max(0, Math.min(1, r))), lg = srgb(Math.max(0, Math.min(1, g))), lb = srgb(Math.max(0, Math.min(1, b)));
  aces16.writeUInt16LE(to16(ar), i*6); aces16.writeUInt16LE(to16(ag), i*6+2); aces16.writeUInt16LE(to16(ab), i*6+4);
  linear16.writeUInt16LE(to16(lr), i*6); linear16.writeUInt16LE(to16(lg), i*6+2); linear16.writeUInt16LE(to16(lb), i*6+4);
}
const rawAces = join(outDir, 'aces16.rgb48le');
const rawLinear = join(outDir, 'linear16.rgb48le');
writeFileSync(rawAces, aces16); writeFileSync(rawLinear, linear16);
const pngAces = join(outDir, 'hdr-aces-16bit.png');
const pngLinear = join(outDir, 'hdr-linear-clip-16bit.png');
const prores = join(outDir, 'hdr-aces-4444.mov');
const run = (args) => { const r = spawnSync(ffmpeg, args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr || 'ffmpeg failed'); };
run(['-y','-hide_banner','-loglevel','error','-f','rawvideo','-pix_fmt','rgb48le','-s',`${w}x${h}`,'-r','25','-i',rawAces,'-frames:v','1',pngAces]);
run(['-y','-hide_banner','-loglevel','error','-f','rawvideo','-pix_fmt','rgb48le','-s',`${w}x${h}`,'-r','25','-i',rawLinear,'-frames:v','1',pngLinear]);
// 10 位 4444 使用带 alpha 的 RGBA64LE 输入
const rgba64 = Buffer.alloc(w * h * 8);
for (let i = 0; i < w * h; i++) {
  rgba64.writeUInt16LE(aces16.readUInt16LE(i*6), i*8);
  rgba64.writeUInt16LE(aces16.readUInt16LE(i*6+2), i*8+2);
  rgba64.writeUInt16LE(aces16.readUInt16LE(i*6+4), i*8+4);
  rgba64.writeUInt16LE(65535, i*8+6);
}
const rawRgba = join(outDir, 'aces16.rgba64le'); writeFileSync(rawRgba, rgba64);
run(['-y','-hide_banner','-loglevel','error','-f','rawvideo','-pix_fmt','rgba64le','-s',`${w}x${h}`,'-r','25','-i',rawRgba,'-frames:v','1','-c:v','prores_ks','-profile:v','4444','-pix_fmt','yuva444p10le','-vendor','apl0',prores]);
const prores422 = join(outDir, 'hdr-aces-422hq.mov');
run(['-y','-hide_banner','-loglevel','error','-f','rawvideo','-pix_fmt','rgb48le','-s',`${w}x${h}`,'-r','25','-i',rawAces,'-frames:v','1','-c:v','prores_ks','-profile:v','3','-pix_fmt','yuv422p10le','-vendor','apl0',prores422]);

const probe = (file) => {
  const r = spawnSync(ffmpeg, ['-hide_banner','-i',file], { encoding:'utf8' });
  const line = (r.stderr || '').split('\n').find(l => l.includes('Video:')) || '';
  const codec = (line.match(/Video: ([a-z0-9_]+)/) || [])[1] || '';
  const dims = line.match(/, (\d+)x(\d+)/) || [];
  const profile = (line.match(/prores \(([^)]+)\)/) || [])[1] || '';
  const pixfmt = (line.match(/, ([a-z0-9]+(?:\([^)]*\))?), \d+x\d+/) || [])[1] || '';
  return { codec, profile, pix_fmt: pixfmt, width: Number(dims[1] || 0), height: Number(dims[2] || 0), probeLine: line.trim() };
};
const pngInfo = (file) => { const b = readFileSync(file); return { bitDepth: b[24], colorType: b[25], ihdr: b.subarray(16, 29).toString('hex') }; };
const decodePng = (file) => {
  const raw = file + '.decoded.rgb48le';
  const r = spawnSync(ffmpeg, ['-y','-hide_banner','-loglevel','error','-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb48le',raw], { encoding:'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  const b = readFileSync(raw); const vals = new Uint16Array(b.buffer, b.byteOffset, b.length/2);
  let non8 = 0; const uniq = new Set();
  for (let i=0;i<vals.length;i+=3) { const v=vals[i]; uniq.add(v); if (v % 257 !== 0) non8++; }
  return { bytes: b.length, uniqueR: uniq.size, nonEightBitRatio: Number((non8/(vals.length/3)).toFixed(4)) };
};
const decodeProres = (file) => {
  const raw = file + '.decoded.yuv444p10le';
  const r = spawnSync(ffmpeg, ['-y','-hide_banner','-loglevel','error','-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','yuv444p10le',raw], { encoding:'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  const b = readFileSync(raw); const vals = new Uint16Array(b.buffer, b.byteOffset, b.length/2);
  const uniq = new Set(); for (let i=0;i<vals.length;i+=3) uniq.add(vals[i]);
  return { bytes: b.length, uniqueY: uniq.size, minY: Math.min(...vals.filter((_,i)=>i%3===0).slice(0,50000)), maxY: Math.max(...vals.filter((_,i)=>i%3===0).slice(0,50000)) };
};
const result = {
  source: { width: w, height: h, max: meta.max, min: meta.min },
  pngAces: { ...probe(pngAces), ...pngInfo(pngAces), size: statSync(pngAces).size, ...decodePng(pngAces) },
  pngLinearClip: { ...probe(pngLinear), ...pngInfo(pngLinear), size: statSync(pngLinear).size, ...decodePng(pngLinear) },
  prores4444: { ...probe(prores), size: statSync(prores).size, ...decodeProres(prores) },
  prores422hq: { ...probe(prores422), size: statSync(prores422).size, ...decodeProres(prores422) },
  note: 'PNG IHDR 为 16 位 rgb48be；ProRes 4444 实际编码为 yuva444p12le，422 HQ 为 yuv422p10le。ACES 近似 Narkowicz。',
};
writeFileSync(join(outDir, 'stats.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
