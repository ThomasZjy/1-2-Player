// P3a 渲染计划 parity：旧实现生成基线，迁移后逐场景 RGBA 原始字节 SHA-256 全等比对（等价 maxDiff=0）。
// 用法：node demo/tools/p3a-parity.mjs --write   （仅允许在迁移前的旧实现源码上运行并写入 tracked fixture；迁移后拒绝）
//       node demo/tools/p3a-parity.mjs           （默认 --check，只读基线；要求 0 差异，绝不写基线）
// 自建确定性 PNG / 1s testsrc 视频夹具，不依赖其他 harness 的 out 产物。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { encode } from 'fast-png';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PT_E2E_PORT || 9497);
const BASE_COMMIT = '9c6a1de82be856e65b946f977bf6118455920187';
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function assertWriteAllowed() {
  if (ONLY) throw new Error('--write 不接受 --only：基线必须整组生成');
  let head = '';
  try { head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { throw new Error('--write 需要在 git 工作树内运行'); }
  let ancestor = false;
  try { execFileSync('git', ['merge-base', '--is-ancestor', BASE_COMMIT, head], { cwd: ROOT, stdio: 'ignore' }); ancestor = true; } catch {}
  if (!ancestor) throw new Error('--write 拒绝：当前 HEAD 不包含旧实现基线提交 ' + BASE_COMMIT.slice(0, 7));
  let productChanged = false;
  try { execFileSync('git', ['diff', '--quiet', BASE_COMMIT, '--', 'src-react', 'shared'], { cwd: ROOT, stdio: 'ignore' }); } catch { productChanged = true; }
  let productStatus = '';
  try { productStatus = execFileSync('git', ['status', '--porcelain', '--', 'src-react', 'shared'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch {}
  if (productChanged || productStatus) throw new Error('--write 拒绝：src-react/shared 相对旧实现基线 ' + BASE_COMMIT.slice(0, 7) + ' 已有改动；基线只能由迁移前源码生成，check 模式绝不写基线');
  return { head };
}
const EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = path.join(ROOT, 'demo/tools/out');
const BASELINE = path.join(ROOT, 'demo/tools/fixtures/p3a-parity-baseline.json');
const RESULT = path.join(OUT, 'p3a-parity-result.json');
const ARGS = new Set(process.argv.slice(2));
const WRITE = ARGS.has('--write');
const ONLY = [...ARGS].find((a) => a.startsWith('--only='))?.slice(7) || '';
const userData = path.join(OUT, 'p3a-parity-userdata');
const assetsDir = path.join(OUT, 'p3a-assets');
const LOG = path.join(OUT, 'p3a-parity.log');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
fs.writeFileSync(LOG, '');
const log = (m) => { try { fs.appendFileSync(LOG, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const d of [userData, assetsDir]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true });

// ---------- 确定性夹具 ----------
function writePng(name, w, h, fn) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = fn(x, y, w, h); const o = (y * w + x) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = c.length > 3 ? c[3] : 255;
  }
  const file = path.join(assetsDir, name);
  fs.writeFileSync(file, encode({ width: w, height: h, data, channels: 4, depth: 8 }));
  return file;
}
const col = [[224, 40, 40], [40, 176, 76], [44, 72, 224], [244, 208, 44]];
const files = {
  quad: writePng('p3a_quad.png', 320, 180, (x, y, w, h) => col[(y < h / 2 ? 0 : 2) + (x < w / 2 ? 0 : 1)]),
  alt: writePng('p3a_alt.png', 320, 180, (x, y, w, h) => {
    const dx = x - w / 2, dy = y - h / 2; const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 55) return [250, 250, 250, 235];
    if (x > 40 && x < 150 && y > 100 && y < 168) return [255, 159, 10, 220];
    return [30 + Math.round(120 * x / w), 120 + Math.round(80 * y / h), 230, 190];
  }),
  green: writePng('p3a_green.png', 320, 180, (x, y) => {
    if (x > 95 && x < 225 && y > 40 && y < 140) return [200, 40, 40];
    if (x > 250 && y > 120) return [40, 90, 220];
    return [0, 177, 64];
  }),
  stripes: writePng('p3a_stripes.png', 320, 180, (x, y) => {
    const bands = [[255, 159, 10], [10, 132, 255], [48, 209, 88], [191, 90, 242], [255, 55, 95]];
    const i = Math.floor(x / 20) % bands.length; const k = Math.min(255, Math.round(255 * (0.45 + 0.55 * y / 180)));
    return bands[i].map((v) => Math.round(v * k / 255));
  }),
  tall: writePng('p3a_tall.png', 200, 300, (x, y, w, h) => [Math.round(255 * x / w), Math.round(255 * y / h), 120, 255]),
};
const url = (f) => 'file:///' + f.replace(/\\/g, '/');
let SEQ = 0;
function imgSource(name, key, w, h, hasAlpha = false, alignment = 'automatic') {
  const f = files[key]; const id = 'src-' + name; const aid = id + '-a1';
  return {
    id, type: 'images', name, prefix: name, fps: '24', fpsValue: 24, width: w, height: h, defaultHold: 120,
    alignment, assets: [{ id: aid, name: path.basename(f), path: f, ext: 'png', size: fs.statSync(f).size, frameNumber: 1,
      originalUrl: url(f), proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, width: w, height: h, hasAlpha }],
    missingFrames: [], missingCount: 0,
  };
}
const SOURCES = [
  imgSource('quad', 'quad', 320, 180), imgSource('alt', 'alt', 320, 180, true),
  imgSource('green', 'green', 320, 180), imgSource('stripes', 'stripes', 320, 180),
  imgSource('tall', 'tall', 200, 300),
];
const SRC = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

// 1s testsrc 视频（用于视频层/转场/画中画 parity）。
const videoPath = path.join(assetsDir, 'p3a_video.mp4').replace(/\\/g, '/');
const ff = spawnSync(path.join(ROOT, 'resources/ffmpeg/ffmpeg.exe'), ['-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=24', '-t', '1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '1', videoPath], { encoding: 'utf8', timeout: 60000 });
if (ff.status !== 0 || !fs.existsSync(videoPath)) throw new Error('parity ffmpeg failed: ' + String(ff.stderr || '').slice(-300));
const VIDEO_SOURCE = { id: 'src-video', type: 'video', name: 'video', path: videoPath, url: url(videoPath), proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 1, durationFrames: 24, fps: 24, width: 320, height: 180, alignment: 'automatic' };
SOURCES.push(VIDEO_SOURCE);
SRC['src-video'] = VIDEO_SOURCE;

const BASE_CROP = { left: 0, top: 0, right: 0, bottom: 0 };
const BASE_TR = { scale: 1, x: 0, y: 0, rotation: 0 };
function track(id, clips, type = 'video') { return { id, type, name: id, muted: false, volume: 100, clips }; }
function clip(id, sourceId, start, duration, over = {}) {
  const s = SRC[sourceId]; const isVideo = s.type === 'video';
  const base = { id, name: id, sourceId, start, duration, inFrame: isVideo ? 0 : 1, outFrame: isVideo ? duration : 1,
    opacity: 1, crop: { ...BASE_CROP }, transform: { ...BASE_TR }, keyframes: [], disabled: false, blendMode: 'normal', ...over };
  if (isVideo) return { ...base, type: 'video' };
  return { ...base, type: 'images', holds: { [s.assets[0].id]: 999 } };
}
function seqClip(id, sequenceId, start, duration, over = {}) {
  return { id, name: id, type: 'sequence', sourceId: '', sequenceId, start, duration, inFrame: 0, outFrame: duration,
    opacity: 1, crop: { ...BASE_CROP }, transform: { ...BASE_TR }, keyframes: [], disabled: false, blendMode: 'normal', ...over };
}
function project(over = {}) {
  return { version: 1, name: 'P3a parity', fps: '24', fpsValue: 24, width: 640, height: 360,
    crop: { ...BASE_CROP }, tracks: [], sources: SOURCES, currentFrame: 0, exportRange: null,
    viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }],
    markers: [], playQueue: [], queueEnabled: false, sequences: [], annotations: [], ...over };
}
function transitionProject(type, duration = 4) {
  return project({ tracks: [track('tv1', [clip('ta', 'src-quad', 0, 8), clip('tb', 'src-alt', 8, 8, { transitionIn: { type, duration } })])] });
}
function splitLines(id) {
  if (id === 'cross') return [{ id: 'ln1', x1: 0.5, y1: 0, x2: 0.5, y2: 1 }, { id: 'ln2', x1: 0, y1: 0.5, x2: 1, y2: 0.5 }];
  return [{ id: 'ln1', x1: 0, y1: 0, x2: 1, y2: 1 }, { id: 'ln2', x1: 1, y1: 0, x2: 0, y2: 1 }];
}
function splitProject(id) {
  const anchors = id === 'cross'
    ? [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.25, y: 0.75 }, { x: 0.75, y: 0.75 }]
    : [{ x: 0.5, y: 0.15 }, { x: 0.85, y: 0.5 }, { x: 0.5, y: 0.85 }, { x: 0.15, y: 0.5 }];
  const clips = [clip('sp1', 'src-quad', 0, 20), clip('sp2', 'src-alt', 0, 20), clip('sp3', 'src-green', 0, 20), clip('sp4', 'src-stripes', 0, 20)];
  return project({
    tracks: [track('tv1', [clips[0]]), track('tv2', [clips[1]]), track('tv3', [clips[2]]), track('tv4', [clips[3]])],
    montage: { mode: 'split', lines: splitLines(id), regions: anchors.map((anchor, i) => ({ id: 'rg' + i, clipId: 'sp' + (i + 1), anchor })) },
  });
}
function legacyProject(preset, slots) {
  const clips = slots.map((_, i) => clip('lg' + (i + 1), ['src-quad', 'src-alt', 'src-green', 'src-stripes', 'src-tall'][i], 0, 20));
  return project({ tracks: [track('tv1', clips)], montage: { preset, slots: slots.map((_, i) => 'lg' + (i + 1)) } });
}
const ANNOTATIONS = [
  { id: 'a1', tool: 'pen', color: '#ff453a', width: 14, frame: 0, duration: 8, points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.3 }, { x: 0.5, y: 0.15 }, { x: 0.7, y: 0.35 }], opacity: 90, layer: 'foreground', erasures: [{ points: [{ x: 0.3, y: 0.23 }, { x: 0.46, y: 0.24 }], width: 0.09 }] },
  { id: 'a2', tool: 'rect', color: '#32d74b', width: 8, frame: 0, duration: 1, points: [{ x: 0.55, y: 0.55 }, { x: 0.85, y: 0.8 }], layer: 'background', erasures: [{ points: [{ x: 0.7, y: 0.66 }, { x: 0.74, y: 0.72 }], width: 0.07 }] },
  { id: 'a3', tool: 'ellipse', color: '#0a84ff', width: 6, frame: 0, duration: 8, points: [{ x: 0.15, y: 0.55 }, { x: 0.45, y: 0.8 }], opacity: 70 },
  { id: 'a4', tool: 'arrow', color: '#ffd60a', width: 8, frame: 0, duration: 8, points: [{ x: 0.1, y: 0.9 }, { x: 0.45, y: 0.7 }] },
  { id: 'a5', tool: 'line', color: '#bf5af2', width: 4, frame: 0, duration: 8, points: [{ x: 0.5, y: 0.85 }, { x: 0.9, y: 0.9 }] },
  { id: 'a6', tool: 'pen', color: '#ffffff', width: 5, frame: 2, duration: 2, points: [{ x: 0.05, y: 0.05 }, { x: 0.25, y: 0.08 }], layer: 'background' },
];
function annotationsProject() {
  return project({ tracks: [track('tv1', [clip('c1', 'src-quad', 0, 20)])], annotations: ANNOTATIONS, annotationView: { onion: false } });
}
const baseClip = clip('c1', 'src-quad', 0, 20);
const SCENES = [
  { name: 'normal-image', frame: 2, project: project({ tracks: [track('tv1', [baseClip])] }) },
  { name: 'contain-tall-crop-transform', frame: 3, project: project({ tracks: [track('tv1', [clip('c1', 'src-tall', 0, 20, { alignment: 'automatic', crop: { left: 0.05, top: 0.05, right: 0.05, bottom: 0.05 }, transform: { scale: 1.15, x: 10, y: -8, rotation: 12, flipX: false, flipY: true } })])] }) },
  { name: 'alignment-fill-overscan', frame: 3, project: project({ tracks: [track('tv1', [clip('c1', 'src-tall', 0, 20, { alignment: 'fill', transform: { scale: 0.9, x: -6, y: 4, rotation: -15 } })])] }) },
  { name: 'layers-blend-keyframes', frame: 4, project: project({ tracks: [
    track('tv1', [clip('c1', 'src-alt', 0, 20, { opacity: 0.65, blendMode: 'screen', transform: { scale: 0.55, x: 12, y: -8, rotation: 14 }, keyframes: [{ id: 'k1', frame: 0, opacity: 0.25, scale: 0.4, x: -15, y: 0, rotation: 0, easing: 'linear' }, { id: 'k2', frame: 8, opacity: 1, scale: 0.6, x: 12, y: 6, rotation: 30, easing: 'easeInOut' }] })]),
    track('tv2', [clip('c2', 'src-quad', 0, 20, { crop: { left: 0.05, top: 0.1, right: 0.05, bottom: 0.1 }, transform: { scale: 0.9, x: 0, y: 0, rotation: -8, flipX: true } })]),
  ] }) },
  { name: 'effect-grayscale', frame: 2, project: project({ tracks: [track('tv1', [clip('c1', 'src-quad', 0, 20, { effectPreset: 'grayscale', effectStrength: 65 })])] }) },
  { name: 'effect-sepia', frame: 2, project: project({ tracks: [track('tv1', [clip('c1', 'src-alt', 0, 20, { effectPreset: 'sepia', effectStrength: 85, opacity: 0.8 })])] }) },
  // 每种转场在 start / start+tdur-1 / start+tdur 三个窗口边界采样（旧表达式用 transition.duration）。
  ...['dissolve', 'black', 'slideLeft', 'slideRight', 'wipeLeft', 'white'].flatMap((type) => [8, 11, 12].map((frame) => ({ name: 'transition-' + type + '-f' + frame, frame, project: transitionProject(type, 4) }))),
  // transition.duration = 0 / < clip.duration / > clip.duration。
  ...[[0, [8]], [2, [8, 9, 10]], [12, [8, 11, 12, 15]]].flatMap(([duration, frames]) => frames.map((frame) => ({ name: 'transition-dur' + duration + '-f' + frame, frame, project: transitionProject('dissolve', duration) }))),
  // previousClip 并列 end：严格 > 取先出现者；有间隔仍取前一个；disabled previous 跳过（单测覆盖）。
  { name: 'transition-prev-tie', frame: 5, project: project({ tracks: [track('tv1', [clip('pa', 'src-quad', 0, 4), clip('pb', 'src-alt', 0, 4), clip('pc', 'src-green', 4, 8, { transitionIn: { type: 'dissolve', duration: 4 } })])] }) },
  { name: 'transition-prev-gap', frame: 5, project: project({ tracks: [track('tv1', [clip('pa', 'src-quad', 0, 3), clip('pc', 'src-green', 4, 8, { transitionIn: { type: 'dissolve', duration: 4 } })])] }) },
  { name: 'montage-single', frame: 2, project: project({ tracks: [track('tv1', [clip('m1', 'src-quad', 0, 20)])], montage: { mode: 'single', baseClipId: 'm1' } }) },
  { name: 'montage-pip', frame: 2, project: project({ tracks: [track('tv1', [clip('m2', 'src-alt', 0, 20, { transform: { scale: 1.2, x: -10, y: 6, rotation: 8 } })]), track('tv2', [clip('m1', 'src-tall', 0, 20)])], montage: { mode: 'pip', baseClipId: 'm1', pip: { clipId: 'm2', x: 0.55, y: 0.08, w: 0.35, h: 0.42, radius: 0.05, border: true, shadow: true } } }) },
  { name: 'montage-pip-plain', frame: 2, project: project({ tracks: [track('tv1', [clip('m2', 'src-quad', 0, 20)]), track('tv2', [clip('m1', 'src-stripes', 0, 20)])], montage: { mode: 'pip', baseClipId: 'm1', pip: { clipId: 'm2', x: 0.1, y: 0.5, w: 0.3, h: 0.3, radius: 0, border: false, shadow: false } } }) },
  { name: 'montage-split-cross', frame: 2, project: splitProject('cross') },
  { name: 'montage-split-diagonal', frame: 2, project: splitProject('diagonal') },
  { name: 'legacy-2x2', frame: 2, project: legacyProject('2x2', [0, 1, 2, 3]) },
  { name: 'legacy-1plus2-custom-boxes', frame: 2, project: { ...legacyProject('1+2', [0, 1, 2]), montage: { preset: '1+2', slots: ['lg1', 'lg2', 'lg3'], boxes: [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 0.45 }, { x: 0.5, y: 0.45, w: 0.5, h: 0.55 }] } } },
  { name: 'legacy-center', frame: 2, project: legacyProject('center', [0, 1, 2, 3, 4]) },
  { name: 'legacy-radial', frame: 2, project: legacyProject('radial', [0, 1, 2, 3]) },
  // legacy active 不看 track muted/type：音频轨与静音轨上的片段仍要绘制。
  { name: 'legacy-muted-audio-tracks', frame: 2, project: project({ tracks: [track('tv1', [clip('lg1', 'src-quad', 0, 20)]), track('ta1', [clip('lg2', 'src-alt', 0, 20)], 'audio'), { ...track('tv2', [clip('lg3', 'src-green', 0, 20)]), muted: true }, track('tv4', [clip('lg4', 'src-stripes', 0, 20)])], montage: { preset: '2x2', slots: ['lg1', 'lg2', 'lg3', 'lg4'] } }) },
  { name: 'legacy-missing-preset', frame: 2, project: project({ tracks: [track('tv1', [clip('lg1', 'src-quad', 0, 20), clip('lg2', 'src-alt', 0, 20), clip('lg3', 'src-green', 0, 20), clip('lg4', 'src-stripes', 0, 20)])], montage: { slots: ['lg1', 'lg2', 'lg3', 'lg4'] } }) },
  { name: 'legacy-empty-montage', frame: 2, project: project({ tracks: [track('tv1', [clip('lg1', 'src-quad', 0, 20)])], montage: {} }) },
  { name: 'sequence-normal', frame: 2, project: project({ tracks: [track('tv1', [seqClip('r1', 'seq1', 0, 8, { transform: { scale: 0.8, x: 0, y: 0, rotation: 5 } })])], sequences: [{ id: 'seq1', name: 'Seq1', tracks: [track('sqv1', [clip('s1', 'src-quad', 0, 20), clip('s2', 'src-stripes', 6, 20)])] }] }) },
  { name: 'sequence-nested', frame: 2, project: project({ tracks: [track('tv1', [seqClip('r1', 'seq1', 0, 8)])], sequences: [{ id: 'seq1', name: 'Seq1', tracks: [track('sqv1', [seqClip('s1', 'seq2', 0, 20)])] }, { id: 'seq2', name: 'Seq2', tracks: [track('sqv2', [clip('n1', 'src-alt', 0, 20)])] }] }) },
  { name: 'sequence-pip-montage', frame: 2, project: project({ tracks: [track('tv1', [seqClip('r1', 'seq1', 0, 8, { opacity: 0.9, transform: { scale: 0.92, x: 4, y: 0, rotation: 0 } })])], sequences: [{ id: 'seq1', name: 'Seq1', tracks: [track('sqv1', [clip('s1', 'src-quad', 0, 20), clip('s3', 'src-stripes', 6, 20)]), track('sqv2', [clip('s2', 'src-alt', 0, 20)])], montage: { mode: 'pip', baseClipId: 's1', pip: { clipId: 's2', x: 0.5, y: 0.1, w: 0.4, h: 0.5, radius: 0.08, border: true, shadow: true } } }] }) },
  // sequence.montage 无 mode 时按 split；sequence 非 montage 跳过转场；嵌套 inFrame 叠加。
  { name: 'sequence-montage-no-mode-split', frame: 2, project: project({ tracks: [track('tv1', [seqClip('r1', 'seq1', 0, 8)])], sequences: [{ id: 'seq1', name: 'Seq1', tracks: [track('sqv1', [clip('s1', 'src-quad', 0, 20)]), track('sqv2', [clip('s2', 'src-alt', 0, 20)]), track('sqv3', [clip('s3', 'src-green', 0, 20)]), track('sqv4', [clip('s4', 'src-stripes', 0, 20)])], montage: { lines: splitLines('cross'), regions: [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.25, y: 0.75 }, { x: 0.75, y: 0.75 }].map((anchor, i) => ({ id: 'rg' + i, clipId: 's' + (i + 1), anchor })) } }] }) },
  { name: 'sequence-transition-ignored', frame: 5, project: project({ tracks: [track('tv1', [seqClip('r1', 'seq1', 0, 8)])], sequences: [{ id: 'seq1', name: 'Seq1', tracks: [track('sqv1', [clip('sa', 'src-quad', 0, 4), clip('sb', 'src-alt', 4, 8, { transitionIn: { type: 'dissolve', duration: 4 } })])] }] }) },
  { name: 'sequence-inframe-video', frame: 2, project: project({ tracks: [track('tv1', [seqClip('r1', 'seq1', 0, 8, { inFrame: 2, outFrame: 10 })])], sequences: [{ id: 'seq1', name: 'Seq1', tracks: [track('sqv1', [seqClip('s1', 'seq2', 0, 12, { inFrame: 3, outFrame: 15 })])] }, { id: 'seq2', name: 'Seq2', tracks: [track('sqv2', [clip('v1', 'src-video', 0, 12)])] }] }) },
  { name: 'annotations-all-tools-eraser', frame: 2, project: annotationsProject() },
  { name: 'annotations-excluded', frame: 2, includeAnnotations: false, project: annotationsProject() },
  { name: 'chroma-key', frame: 2, project: project({ tracks: [track('tv1', [clip('c1', 'src-green', 0, 20, { chromaKey: { enabled: true, color: '#00b140', tolerance: 35, softness: 15, spill: 25 } })]), track('tv2', [clip('c2', 'src-alt', 0, 20)])] }) },
  { name: 'crop-renderCropped', frame: 2, capture: 'cropped', project: project({ crop: { left: 0.05, top: 0.08, right: 0.1, bottom: 0.06 }, tracks: [track('tv1', [baseClip])] }) },
  { name: 'transparent-alpha', frame: 2, capture: 'cropped', transparent: true, includeAnnotations: false, project: project({ tracks: [track('tv1', [clip('c1', 'src-alt', 0, 20, { opacity: 0.8 })])] }) },
  { name: 'preview-compare-overlay', frame: 2, capture: 'preview', compareMode: 'overlay', project: project({ tracks: [track('tv1', [clip('c1', 'src-alt', 0, 20, { opacity: 0.7, transform: { scale: 0.6, x: 12, y: -4, rotation: 15 } })]), track('tv2', [baseClip])] }) },
  { name: 'preview-compare-difference', frame: 2, capture: 'preview', compareMode: 'difference', project: project({ tracks: [track('tv1', [clip('c1', 'src-alt', 0, 20, { opacity: 0.7, transform: { scale: 0.6, x: 12, y: -4, rotation: 15 } })]), track('tv2', [baseClip])] }) },
  { name: 'preview-crop-mask', frame: 2, capture: 'preview', project: project({ crop: { left: 0.1, top: 0.1, right: 0.1, bottom: 0.1 }, tracks: [track('tv1', [baseClip])] }) },
  // 洋葱只在预览（非导出/非播放）生效；compare 不可用（单层/montage）回退普通渲染。
  { name: 'preview-annotations-onion', frame: 2, capture: 'preview', project: project({ tracks: [track('tv1', [clip('c1', 'src-quad', 0, 20)])], annotations: ANNOTATIONS, annotationView: { onion: true, onionCount: 2 } }) },
  { name: 'preview-compare-single-layer', frame: 2, capture: 'preview', compareMode: 'overlay', project: project({ tracks: [track('tv1', [baseClip])] }) },
  { name: 'preview-compare-montage-fallback', frame: 2, capture: 'preview', compareMode: 'difference', project: legacyProject('2x2', [0, 1, 2, 3]) },
  { name: 'video-normal', frame: 4, project: project({ tracks: [track('tv1', [clip('v1', 'src-video', 0, 12)])] }) },
  { name: 'video-pip', frame: 4, project: project({ tracks: [track('tv1', [clip('v2', 'src-video', 0, 12)]), track('tv2', [clip('m1', 'src-quad', 0, 20)])], montage: { mode: 'pip', baseClipId: 'm1', pip: { clipId: 'v2', x: 0.5, y: 0.1, w: 0.4, h: 0.5, radius: 0.06, border: true, shadow: true } } }) },
].filter((s) => !ONLY || s.name === ONLY);

const sessionProject = project({ tracks: [track('tv1', [])] });
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project: sessionProject }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));

// ---------- Electron + CDP ----------
let child = null, ctx = null;
function launch() {
  const env = { ...process.env, PT_USER_DATA: userData, PT_APP_ROOT: ROOT }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore', detached: false });
}
async function connect() {
  let page = null;
  for (let i = 0; i < 100; i++) { await sleep(350); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) break; } catch {} }
  if (!page) throw new Error('no main page at ' + PORT);
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map(); const problems = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 120000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  await send('Runtime.enable'); await send('Page.enable');
  return { ws, send, ev, problems, close: () => { try { ws.close(); } catch {} } };
}
function killProc() { try { if (child && child.pid) execFileSync('taskkill', ['/F', '/PID', String(child.pid), '/T'], { stdio: 'ignore' }); } catch {} try { if (child && !child.killed) child.kill(); } catch {} }
async function boot() {
  launch(); ctx = await connect();
  const start = Date.now(); let ready = false;
  while (Date.now() - start < 30000) { try { ready = await ctx.ev('!!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store && window.__p1Test.compositor)'); if (ready) break; } catch {} await sleep(300); }
  if (!ready) throw new Error('app not ready');
  await sleep(800);
  // 暂停 App Viewer 的预览循环：它会在 await 期间用 1920x1080 的 store 工程调用 drawPreview，改写共享 full/output 画布。
  await ctx.ev('(() => { const c = window.__p1Test.compositor; if (!window.__p1OrigDrawPreview) window.__p1OrigDrawPreview = c.drawPreview.bind(c); c.drawPreview = async () => {}; return true; })()');
  return ctx;
}

const exprFor = (s) => '(async () => { const c = window.__p1Test.compositor; const P = ' + JSON.stringify(s.project) + '; const frame = ' + s.frame + '; const include = ' + (s.includeAnnotations !== false) + '; let cv; const cap = ' + JSON.stringify(s.capture || 'full') + '; if (cap === "full") { cv = await c.renderFull(P, frame, true, false, ' + !!s.transparent + ', include); } else if (cap === "cropped") { cv = await c.renderCropped(P, frame, ' + !!s.transparent + ', include); } else if (cap === "preview") { cv = document.createElement("canvas"); cv.width = 320; cv.height = 180; const pctx = cv.getContext("2d", { willReadFrequently: true }); await c.renderFull(P, frame, true, false, false, false); await window.__p1OrigDrawPreview(pctx, 320, 180, P, frame, false, { zoom: 1, panX: 0, panY: 0 }, ' + JSON.stringify(s.compareMode || 'off') + '); } const ictx = cv.getContext("2d", { willReadFrequently: true }); const d = ictx.getImageData(0, 0, cv.width, cv.height).data; let str = ""; const CH = 0x8000; for (let i = 0; i < d.length; i += CH) str += String.fromCharCode.apply(null, d.subarray(i, i + CH)); return { w: cv.width, h: cv.height, b64: btoa(str) }; })()';

async function main() {
  const writeGuard = WRITE ? assertWriteAllowed() : null;
  log('launch parity ' + (WRITE ? 'WRITE' : 'CHECK') + ' scenes=' + SCENES.length);
  await boot();
  const userAgent = await ctx.ev('navigator.userAgent');
  const observed = [];
  for (const s of SCENES) {
    const t0 = Date.now();
    const EX = exprFor(s); log('EXPR ' + s.name + ' len=' + EX.length + ' head=' + EX.slice(0, 80)); const r = await ctx.ev(EX);
    const raw = Buffer.from(r.b64, 'base64');
    const sha = crypto.createHash('sha256').update(raw).digest('hex');
    const n = raw.length / 4;
    const samples = [0, Math.floor(n / 2), n - 1].map((i) => [raw[i * 4], raw[i * 4 + 1], raw[i * 4 + 2], raw[i * 4 + 3]]);
    let alphaMin = 255; for (let i = 3; i < raw.length; i += 4) if (raw[i] < alphaMin) alphaMin = raw[i];
    observed.push({ name: s.name, sha256: sha, width: r.w, height: r.h, samples, alphaMin });
    log('SCENE ' + s.name + ' ' + r.w + 'x' + r.h + ' ' + sha.slice(0, 16) + ' ' + (Date.now() - t0) + 'ms');
  }
  let baseline = null; try { baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8')); } catch {}
  if (WRITE) {
    const fixtures = [...Object.entries(files).map(([key, file]) => ({ name: key, sha256: sha256(fs.readFileSync(file)) })), { name: 'video', sha256: sha256(fs.readFileSync(videoPath)) }];
    const doc = { schema: 2, note: 'P3a buildRenderPlan parity baseline：迁移前旧 compositor 在 forExport 真路径的 RGBA 原始字节 SHA-256；全等即 maxDiff=0。未保存像素矩阵，差异只能判不等，不计算 diffPixels。', generatedAt: new Date().toISOString(), command: 'node demo/tools/p3a-parity.mjs --write', baseCommit: BASE_COMMIT, generatedFromHead: writeGuard.head, environment: { node: process.version, userAgent }, fixtures, compare: 'sha256-raw-rgba-exact', canvas: { width: 640, height: 360 }, scenes: observed };
    const pass = ctx.problems.length === 0;
    fs.writeFileSync(BASELINE, JSON.stringify(doc, null, 2) + '\n');
    fs.writeFileSync(RESULT, JSON.stringify({ mode: 'write', pass, scenes: observed.length, problems: ctx.problems }, null, 2));
    console.log('P3A_PARITY_' + (pass ? 'WRITE' : 'WRITE_FAIL') + ' ' + JSON.stringify({ scenes: observed.length, baseline: path.relative(ROOT, BASELINE), problems: ctx.problems.length }));
    return pass ? 0 : 1;
  }
  if (!baseline) throw new Error('baseline missing: run --write with pre-migration implementation first');
  if (ONLY && SCENES.length === 0) throw new Error('--only 未匹配任何已登记场景：' + ONLY);
  const byName = new Map((baseline.scenes || []).map((x) => [x.name, x]));
  // --only 是定向复检：仅比较选中场景（未选中的基线场景不算 missing-scene）。
  const expectedScenes = ONLY ? (baseline.scenes || []).filter((x) => x.name === ONLY) : (baseline.scenes || []);
  if (ONLY && expectedScenes.length === 0) throw new Error('--only 选中的场景不在基线中：' + ONLY);
  const diffs = [];
  for (const o of observed) {
    const e = byName.get(o.name);
    if (!e) diffs.push({ name: o.name, reason: 'missing-baseline' });
    else if (e.sha256 !== o.sha256) diffs.push({ name: o.name, reason: 'sha-mismatch', expected: e.sha256, actual: o.sha256, expectedSamples: e.samples, actualSamples: o.samples });
    else if (e.width !== o.width || e.height !== o.height) diffs.push({ name: o.name, reason: 'size-mismatch', expected: [e.width, e.height], actual: [o.width, o.height] });
  }
  for (const e of expectedScenes) if (!observed.some((o) => o.name === e.name)) diffs.push({ name: e.name, reason: 'missing-scene' });
  const pass = diffs.length === 0 && ctx.problems.length === 0 && baseline.schema === 2;
  fs.writeFileSync(RESULT, JSON.stringify({ mode: 'check', pass, only: ONLY || null, baselineScenes: (baseline.scenes || []).length, checkedScenes: expectedScenes.length, observedScenes: observed.length, baselineBaseCommit: baseline.baseCommit || null, compare: 'sha256-raw-rgba-exact', diffs, problems: ctx.problems }, null, 2));
  console.log('P3A_PARITY_' + (pass ? 'OK' : 'FAIL') + ' ' + JSON.stringify({ baselineScenes: (baseline.scenes || []).length, checkedScenes: expectedScenes.length, observedScenes: observed.length, diffs: diffs.length, problems: ctx.problems.length }));
  if (diffs.length) console.log(JSON.stringify(diffs, null, 2));
  return pass ? 0 : 1;
}
let code = 1;
try { code = await main(); } catch (e) { console.error('P3A_PARITY_FATAL', e && e.stack || e); fs.writeFileSync(RESULT, JSON.stringify({ pass: false, fatal: String(e && e.stack || e) }, null, 2)); } finally { try { ctx && ctx.close(); } catch {} killProc(); }
process.exit(code);
