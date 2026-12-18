import type {
  ChromaKeySettings,
  Clip,
  FbxClip,
  FbxSource,
  ImageSource,
  Montage,
  MontagePreset,
  Project,
  Source,
  Track,
  VideoSource,
} from '../types';
import { applyChromaKey, normalizeChromaKey } from '../../shared/chromaKey.js';
import { pointInPolygon, splitRect } from './montage';
import { encode as encodePng } from 'fast-png';
import { ImageCache } from './imageCache';
import { activeClips, cropSize, imageFrameAt } from './timeline';
import {
  buildComparePlan,
  COMPARE_DIFF_GAIN,
  COMPARE_MAX_SIDE,
  COMPARE_OVERLAY_ALPHA,
  type CompareMode,
} from './viewerCompare';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 多画面拼接的格子布局；顺序与 Inspector 中格子编号一致。 */
export function montageBoxes(
  preset: MontagePreset,
  width: number,
  height: number,
  boxes?: ({ x: number; y: number; w: number; h: number } | null)[],
): Box[] {
  if (preset === 'radial') return [];
  if (boxes && boxes.length > 0) {
    return boxes.map((box) =>
      box
        ? {
            x: Math.round(box.x * width),
            y: Math.round(box.y * height),
            w: Math.round(box.w * width),
            h: Math.round(box.h * height),
          }
        : { x: 0, y: 0, w: 0, h: 0 },
    );
  }
  const gap = 10;
  const halfW = Math.round((width - gap) / 2);
  const halfH = Math.round((height - gap) / 2);
  if (preset === '2x2') {
    return [
      { x: 0, y: 0, w: halfW, h: halfH },
      { x: halfW + gap, y: 0, w: width - halfW - gap, h: halfH },
      { x: 0, y: halfH + gap, w: halfW, h: height - halfH - gap },
      { x: halfW + gap, y: halfH + gap, w: width - halfW - gap, h: height - halfH - gap },
    ];
  }
  const bigW = Math.round(width * 0.66);
  if (preset === '1+2') {
    const rightW = width - bigW - gap;
    const topH = Math.round((height - gap) / 2);
    return [
      { x: 0, y: 0, w: bigW, h: height },
      { x: bigW + gap, y: 0, w: rightW, h: topH },
      { x: bigW + gap, y: topH + gap, w: rightW, h: height - topH - gap },
    ];
  }
  if (preset === '1+3') {
    const rightW = width - bigW - gap;
    const rowH = Math.round((height - gap * 2) / 3);
    return [
      { x: 0, y: 0, w: bigW, h: height },
      { x: bigW + gap, y: 0, w: rightW, h: rowH },
      { x: bigW + gap, y: rowH + gap, w: rightW, h: rowH },
      { x: bigW + gap, y: (rowH + gap) * 2, w: rightW, h: height - (rowH + gap) * 2 },
    ];
  }
  const centerW = Math.round(width * 0.54);
  const centerH = Math.round(height * 0.56);
  const cx = Math.round((width - centerW) / 2);
  const cy = Math.round((height - centerH) / 2);
  const smallW = Math.round(width * 0.22);
  const smallH = Math.round(height * 0.24);
  const margin = 18;
  return [
    { x: cx, y: cy, w: centerW, h: centerH },
    { x: margin, y: margin, w: smallW, h: smallH },
    { x: width - smallW - margin, y: margin, w: smallW, h: smallH },
    { x: margin, y: height - smallH - margin, w: smallW, h: smallH },
    { x: width - smallW - margin, y: height - smallH - margin, w: smallW, h: smallH },
  ];
}

interface VideoEntry {
  element: HTMLVideoElement;
  url: string;
  key: string;
  cache: HTMLCanvasElement;
  cacheCtx: CanvasRenderingContext2D | null;
  hasFrame: boolean;
  captureScheduled: boolean;
  lastUsedAt: number;
}

interface SampledTransform {
  opacity: number;
  scale: number;
  x: number;
  y: number;
  rotation: number;
  flipX?: boolean;
  flipY?: boolean;
  /** 超级键（色键）参数；仅 enabled 时由 sampleClip 填入。 */
  key?: ChromaKeySettings;
}

function easeValue(mode: string, t: number): number {
  const value = Math.max(0, Math.min(1, t));
  switch (mode) {
    case 'easeIn':
      return value * value;
    case 'easeOut':
      return 1 - (1 - value) * (1 - value);
    case 'easeInOut':
      return value < 0.5 ? 2 * value * value : 1 - Math.pow(-2 * value + 2, 2) / 2;
    case 'step':
      return 0;
    default:
      return value;
  }
}

function sampleChannel(
  keyframes: Clip['keyframes'],
  property: 'opacity' | 'scale' | 'x' | 'y' | 'rotation',
  localFrame: number,
  fallback: number,
): number {
  const defined = keyframes.filter((keyframe) => keyframe[property] != null);
  if (!defined.length) return fallback;
  if (localFrame <= defined[0].frame) return defined[0][property] as number;
  if (localFrame >= defined[defined.length - 1].frame) return defined[defined.length - 1][property] as number;
  for (let i = 0; i < defined.length - 1; i++) {
    const from = defined[i];
    const to = defined[i + 1];
    if (localFrame < from.frame || localFrame > to.frame) continue;
    const span = Math.max(1, to.frame - from.frame);
    const t = easeValue(from.easing, (localFrame - from.frame) / span);
    const a = from[property] as number;
    const b = to[property] as number;
    return a + (b - a) * t;
  }
  return fallback;
}

function sampleClip(clip: Clip, localFrame: number): SampledTransform {
  const base: SampledTransform = {
    opacity: clip.opacity,
    scale: clip.transform?.scale ?? 1,
    x: clip.transform?.x ?? 0,
    y: clip.transform?.y ?? 0,
    rotation: clip.transform?.rotation ?? 0,
    flipX: !!clip.transform?.flipX,
    flipY: !!clip.transform?.flipY,
    key: clip.chromaKey && clip.chromaKey.enabled ? clip.chromaKey : undefined,
  };
  const keyframes = clip.keyframes || [];
  if (!keyframes.length) return base;
  return {
    opacity: sampleChannel(keyframes, 'opacity', localFrame, base.opacity),
    scale: sampleChannel(keyframes, 'scale', localFrame, base.scale),
    x: sampleChannel(keyframes, 'x', localFrame, base.x),
    y: sampleChannel(keyframes, 'y', localFrame, base.y),
    rotation: sampleChannel(keyframes, 'rotation', localFrame, base.rotation),
    flipX: base.flipX,
    flipY: base.flipY,
    key: base.key,
  };
}

function clipFilter(clip: Clip): string {
  const amount = Math.max(0, Math.min(100, clip.effectStrength ?? 70));
  if (clip.effectPreset === 'blur') return `blur(${Math.max(0.5, (amount / 100) * 12).toFixed(1)}px)`;
  if (clip.effectPreset === 'grayscale') return `grayscale(${Math.round(amount)}%)`;
  if (clip.effectPreset === 'sepia') return `sepia(${Math.round(amount)}%)`;
  return 'none';
}

function blendOperation(mode: string | undefined): GlobalCompositeOperation {
  const supported = new Set([
    'multiply',
    'screen',
    'overlay',
    'darken',
    'lighten',
    'color-dodge',
    'color-burn',
    'hard-light',
    'soft-light',
    'difference',
    'exclusion',
    'hue',
    'saturation',
    'color',
    'luminosity',
  ]);
  return mode && supported.has(mode) ? (mode as GlobalCompositeOperation) : 'source-over';
}

export interface PngExportOptions {
  alpha?: boolean;
  depth?: 8 | 16;
  colorSpace?: 'srgb' | 'linear';
  format?: 'png' | 'jpeg';
  quality?: number;
}

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function pngCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = PNG_CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 在 IHDR 之后插入一个 PNG 辅助块（用于写入 gAMA 色彩空间标记）。 */
function insertPngChunk(png: Uint8Array, type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const body = new Uint8Array(typeBytes.length + data.length);
  body.set(typeBytes, 0);
  body.set(data, typeBytes.length);
  const chunk = new Uint8Array(4 + body.length + 4);
  new DataView(chunk.buffer).setUint32(0, data.length);
  chunk.set(body, 4);
  new DataView(chunk.buffer).setUint32(4 + body.length, pngCrc32(body));
  const offset = 8 + 25; // signature + IHDR
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, offset), 0);
  out.set(chunk, offset);
  out.set(png.subarray(offset), offset + chunk.length);
  return out;
}

function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

export class Compositor {
  private full: HTMLCanvasElement;
  private fullCtx: CanvasRenderingContext2D;
  private output: HTMLCanvasElement;
  private outputCtx: CanvasRenderingContext2D;
  private cache = new ImageCache();
  private videos = new Map<string, VideoEntry>();
  private fbxExport: import('./fbxExport').FbxExportRenderer | null = null;
  private projectKey = '';
  private lastPreviewFrame = -1;
  private lastPreviewAt = 0;
  private lastPreviewCanvas: HTMLCanvasElement | null = null;
  private annotationScratch: HTMLCanvasElement | null = null;
  private lastDrawKey = '';
  // 图片解码完成不会触发 React 状态变化：这里标记"素材还没就绪"，让预览循环继续重绘，避免首帧黑屏卡住。
  private previewDirty = false;
  private lastProjectRef: Project | null = null;
  private background = '#000000';
  private masterVolume = 100;
  private muted = false;
  /** 集合内部音轨由 AudioEngine 统一混音时，视频元素只出画面不出声。 */
  private suppressVideoAudio = false;
  private playbackRate = 1;
  /** 导出时 seek 未到位（浏览器把 seeked 派发给上一次请求等）的次数，用于诊断画面冻结。 */
  exportSeekMisses = 0;
  /** 导出加速：顺序帧提供者（返回 null 时回退到逐帧 seek）。 */
  exportFrameProvider: ((clip: Clip, frame: number) => Promise<ImageBitmap | null>) | null = null;
  exportStaleFrames = 0;
  private transA: HTMLCanvasElement;
  private transB: HTMLCanvasElement;
  /** 超级键离屏：视频/画布类 drawable 每帧复用同一 scratch，避免反复分配大画布。 */
  private keyScratch: HTMLCanvasElement | null = null;
  private keyScratchCtx: CanvasRenderingContext2D | null = null;
  /** 超级键离屏缓存：仅对不可变的 ImageBitmap / HTMLImageElement 生效，按 drawable 身份 + 参数签名缓存。 */
  private keyCache = new WeakMap<object, { sig: string; canvas: HTMLCanvasElement }>();
  /** T12：查看器临时对比用的离屏缓冲；只在 drawPreview 的对比分支里读写，不参与导出。 */
  private compareA: HTMLCanvasElement | null = null;
  private compareB: HTMLCanvasElement | null = null;
  private compareOut: HTMLCanvasElement | null = null;

  constructor() {
    this.full = document.createElement('canvas');
    this.full.width = 1920;
    this.full.height = 1080;
    this.fullCtx = this.full.getContext('2d')!;
    this.output = document.createElement('canvas');
    this.output.width = 1920;
    this.output.height = 1080;
    this.outputCtx = this.output.getContext('2d')!;
    this.transA = document.createElement('canvas');
    this.transA.width = 1920;
    this.transA.height = 1080;
    this.transB = document.createElement('canvas');
    this.transB.width = 1920;
    this.transB.height = 1080;
  }

  videoStats(): { total: number; ready: number } {
    let total = 0;
    let ready = 0;
    for (const entry of this.videos.values()) {
      total += 1;
      if (entry.hasFrame && entry.element.readyState >= 2) ready += 1;
    }
    return { total, ready };
  }

  setMemoryLimitMB(mb: number): void {
    this.cache.setMaxBytes(Math.max(64, Number(mb) || 512) * 1024 * 1024);
  }

  setBackground(color: string | null | undefined): void {
    this.background = color && /^#[0-9a-f]{6}$/i.test(color) ? color : '#000000';
  }

  /** 强制下一帧重绘：进入/退出集合层级时 project/currentFrame 可能不变，缓存键会误判为未变化。 */
  invalidatePreview(): void {
    this.previewDirty = true;
    this.lastDrawKey = '';
  }

  setAudioState(volume: number, muted: boolean): void {
    this.masterVolume = Math.max(0, Math.min(100, Number(volume) || 0));
    this.muted = !!muted;
    for (const entry of this.videos.values()) {
      entry.element.volume = this.masterVolume / 100;
      entry.element.muted = this.muted;
    }
  }

  setPlaybackRate(rate: number): void {
    this.playbackRate = Math.max(0.25, Math.min(4, Number(rate) || 1));
    for (const entry of this.videos.values()) entry.element.playbackRate = this.playbackRate;
  }

  private prepare(project: Project): void {
    const key = `${project.width}x${project.height}`;
    if (this.projectKey !== key) {
      this.projectKey = key;
      this.full.width = Math.max(2, project.width);
      this.full.height = Math.max(2, project.height);
      this.output.width = this.full.width;
      this.output.height = this.full.height;
    }
  }

  private source(project: Project, clip: Clip): Source | undefined {
    return project.sources.find((source) => source.id === clip.sourceId);
  }

  /** 轨道音量 × Solo/Mute × 片段淡入淡出；0–200。 */
  private trackAudioPercent(project: Project, track: Track, clip: Clip, frame: number): number {
    if (clip.disabled || track.muted) return 0;
    const anySolo = project.tracks.some((item) => item.solo);
    if (anySolo && !track.solo) return 0;
    const local = frame - clip.start;
    let factor = 1;
    if (clip.fadeIn && clip.fadeIn > 0) factor = Math.min(factor, Math.max(0, (local + 1) / clip.fadeIn));
    if (clip.fadeOut && clip.fadeOut > 0)
      factor = Math.min(factor, Math.max(0, (clip.duration - local) / clip.fadeOut));
    return Math.max(0, Math.min(200, (track.volume ?? 100) * Math.max(0, Math.min(1, factor))));
  }

  private clipById(project: Project, clipId: string): { clip: Clip; track: Project['tracks'][number] } | null {
    for (const track of project.tracks) {
      const clip = track.clips.find((item) => item.id === clipId);
      if (clip) return { clip, track };
    }
    return null;
  }

  private imageUrl(source: ImageSource, assetId: string, forExport: boolean): string | null {
    const asset = source.assets.find((item) => item.id === assetId);
    if (!asset) return null;
    const ext = String(asset.ext || '').toLowerCase();
    if (ext === 'tga' || ext === 'tif' || ext === 'tiff' || ext === 'exr' || ext === 'dpx') {
      return asset.proxyUrl || asset.originalUrl;
    }
    return forExport ? asset.originalUrl : asset.proxyUrl || asset.originalUrl;
  }

  private drawContain(
    ctx: CanvasRenderingContext2D,
    drawable: CanvasImageSource,
    width: number,
    height: number,
    opacity: number,
    crop?: Clip['crop'],
    alignment: string = 'automatic',
    transform?: SampledTransform,
    blendMode?: string,
    box?: { x: number; y: number; w: number; h: number },
    filter: string = 'none',
  ): void {
    const canvasWidth = box ? box.w : this.full.width;
    const canvasHeight = box ? box.h : this.full.height;
    const originX = box ? box.x : 0;
    const originY = box ? box.y : 0;
    const c = crop || { left: 0, top: 0, right: 0, bottom: 0 };
    const sx = Math.max(0, Math.min(1, c.left)) * width;
    const sy = Math.max(0, Math.min(1, c.top)) * height;
    const sw = Math.max(1, width * (1 - Math.min(0.9, c.left + c.right)));
    const sh = Math.max(1, height * (1 - Math.min(0.9, c.top + c.bottom)));
    const fit = Math.min(canvasWidth / sw, canvasHeight / sh);
    let scale = fit;
    if (alignment === 'horizontal') scale = canvasWidth / sw;
    else if (alignment === 'vertical') scale = canvasHeight / sh;
    else if (alignment === 'fill') scale = Math.max(canvasWidth / sw, canvasHeight / sh);
    else if (alignment === 'overscan') scale = Math.max(canvasWidth / sw, canvasHeight / sh) * 1.05;
    const zoom = transform ? Math.max(0.01, transform.scale) : 1;
    const dw = sw * scale * zoom;
    const dh = sh * scale * zoom;
    const offsetX = transform ? (transform.x / 100) * canvasWidth : 0;
    const offsetY = transform ? (transform.y / 100) * canvasHeight : 0;
    const cx = originX + canvasWidth / 2 + offsetX;
    const cy = originY + canvasHeight / 2 + offsetY;
    const rotation = transform ? ((transform.rotation || 0) * Math.PI) / 180 : 0;
    // 超级键：先按源像素做色度键控，再把抠好的透明画布按原几何（裁剪/旋转/镜像/缩放）绘制。
    const drawable2 = transform?.key ? this.keyedDrawable(drawable, width, height, transform.key) : drawable;
    ctx.save();
    ctx.globalCompositeOperation = blendOperation(blendMode);
    ctx.globalAlpha = Math.max(0, Math.min(1, transform ? transform.opacity : opacity));
    if (filter && filter !== 'none') ctx.filter = filter;
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    // 镜像在片段自身坐标系内完成，再随旋转一起呈现；缩放/位置/裁剪/不透明度不变。
    if (transform?.flipX || transform?.flipY) {
      ctx.scale(transform.flipX ? -1 : 1, transform.flipY ? -1 : 1);
    }
    ctx.drawImage(drawable2, sx, sy, Math.min(sw, width - sx), Math.min(sh, height - sy), -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  /** 对单个 drawable 做色键，返回带透明度的画布（与源同尺寸、同坐标，供 drawContain 按原裁剪参数取用）。 */
  private keyedDrawable(
    drawable: CanvasImageSource,
    width: number,
    height: number,
    rawKey: ChromaKeySettings,
  ): CanvasImageSource {
    const key = normalizeChromaKey(rawKey);
    if (!key || !key.enabled) return drawable;
    const w = Math.max(1, Math.round(width || 0));
    const h = Math.max(1, Math.round(height || 0));
    const sig = key.color + '|' + key.tolerance + '|' + key.softness + '|' + key.spill + '|' + w + 'x' + h;
    const cacheable =
      (typeof ImageBitmap !== 'undefined' && drawable instanceof ImageBitmap) ||
      (typeof HTMLImageElement !== 'undefined' && drawable instanceof HTMLImageElement);
    let canvas: HTMLCanvasElement;
    let kctx: CanvasRenderingContext2D | null;
    if (cacheable) {
      const hit = this.keyCache.get(drawable as object);
      if (hit && hit.sig === sig) return hit.canvas;
      canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      kctx = canvas.getContext('2d', { willReadFrequently: true });
    } else {
      // 视频/嵌套集合画布/多画面画布每帧内容都不同：不缓存结果，只复用 scratch 画布。
      if (!this.keyScratch) {
        this.keyScratch = document.createElement('canvas');
        this.keyScratchCtx = this.keyScratch.getContext('2d', { willReadFrequently: true });
      }
      canvas = this.keyScratch;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      kctx = this.keyScratchCtx;
      if (!kctx) return drawable;
      kctx.clearRect(0, 0, w, h);
    }
    if (!kctx) return drawable;
    kctx.save();
    kctx.globalCompositeOperation = 'copy';
    kctx.globalAlpha = 1;
    kctx.filter = 'none';
    kctx.drawImage(drawable, 0, 0, w, h);
    kctx.restore();
    const image = kctx.getImageData(0, 0, w, h);
    applyChromaKey(image.data, key);
    kctx.putImageData(image, 0, 0);
    if (cacheable) this.keyCache.set(drawable as object, { sig, canvas });
    return canvas;
  }

  /** 导出时把 FBX 片段离屏渲染成透明画布，再按片段裁剪/变换/不透明度叠加。 */
  private async drawFbx(
    project: Project,
    clip: FbxClip,
    source: FbxSource,
    frame: number,
    forExport: boolean,
    target: CanvasRenderingContext2D,
    box?: { x: number; y: number; w: number; h: number },
  ): Promise<void> {
    if (!forExport) return;
    const width = Math.max(1, Math.round(box ? box.w : this.full.width));
    const height = Math.max(1, Math.round(box ? box.h : this.full.height));
    if (!this.fbxExport) {
      // T10：只有导出 FBX 片段时才加载 three 导出渲染器。
      const { FbxExportRenderer } = await import('./fbxExport');
      this.fbxExport = new FbxExportRenderer();
    }
    const canvas = await this.fbxExport.render(project, clip, source, width, height, frame);
    if (!canvas) return;
    const sampled = sampleClip(clip, frame - clip.start);
    this.drawContain(
      target,
      canvas,
      canvas.width,
      canvas.height,
      sampled.opacity,
      clip.crop,
      clip.alignment || source.alignment,
      sampled,
      clip.blendMode,
      box,
      clipFilter(clip),
    );
  }

  private async drawImages(
    clip: Clip,
    source: ImageSource,
    frame: number,
    forExport: boolean,
    target: CanvasRenderingContext2D = this.fullCtx,
    box?: { x: number; y: number; w: number; h: number },
  ): Promise<void> {
    if (clip.type !== 'images') return;
    const imageFrame = imageFrameAt(source, clip, frame);
    if (!imageFrame || !imageFrame.assetId) return;
    const url = this.imageUrl(source, imageFrame.assetId, forExport);
    if (!url) return;
    this.cache.pin(url);
    let bitmap = this.cache.peek(url);
    if (!bitmap) {
      if (!forExport) {
        this.previewDirty = true;
        void this.cache.load(url, true).catch(() => undefined);
        if (this.lastPreviewCanvas) {
          if (box) target.drawImage(this.lastPreviewCanvas, box.x, box.y, box.w, box.h);
          else target.drawImage(this.lastPreviewCanvas, 0, 0);
        }
        return;
      }
      try {
        bitmap = await this.cache.load(url, true);
      } catch {
        return;
      }
    }
    if (!bitmap) return;
    try {
      const sampled = sampleClip(clip, frame - clip.start);
      this.drawContain(
        target,
        bitmap,
        bitmap.width,
        bitmap.height,
        sampled.opacity,
        clip.crop,
        clip.alignment || source.alignment,
        sampled,
        clip.blendMode,
        box,
        clipFilter(clip),
      );
    } catch {
      // TGA without proxy / missing file: skip frame.
    }
  }

  private videoUrl(source: VideoSource, forExport: boolean): string {
    return forExport ? source.url : source.proxyUrl || source.url;
  }

  private videoKey(clip: Clip, source: VideoSource, forExport: boolean): string {
    // 预览与导出必须分开用各自 <video>：共用时预览循环会把元素 seek 回播放头，
    // 导出刚设好的时间被覆盖，导出结果会整段重复预览帧（实测 81/99 帧重复）。
    // 元素按 (片段, 模式) 缓存并复用；只有 URL 变化（生成代理）才淘汰。
    return `${clip.id}|${forExport ? 'export' : 'preview'}|${this.videoUrl(source, forExport)}`;
  }

  private ensureVideo(clip: Clip, source: VideoSource, forExport: boolean): VideoEntry {
    const url = this.videoUrl(source, forExport);
    const key = this.videoKey(clip, source, forExport);
    const existing = this.videos.get(key);
    if (existing) return existing;
    // 同一片段的旧解码器（例如代理视频生成后 URL 变了）要彻底释放，避免后台重复解码拖慢播放。
    for (const [oldKey, old] of [...this.videos]) {
      if (oldKey !== key && old.url !== url && oldKey.startsWith(clip.id + '|')) {
        try {
          old.element.pause();
        } catch {}
        try {
          old.element.removeAttribute('src');
          old.element.load();
        } catch {}
        try {
          old.element.remove();
        } catch {}
        this.videos.delete(oldKey);
      }
    }
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.src = url;
    video.muted = this.muted;
    video.volume = this.masterVolume / 100;
    video.playsInline = true;
    video.preload = 'auto';
    document.body.appendChild(video);
    video.style.position = 'fixed';
    video.style.left = '-10px';
    video.style.top = '-10px';
    video.style.width = '2px';
    video.style.height = '2px';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';
    const cache = document.createElement('canvas');
    cache.width = 2;
    cache.height = 2;
    const entry: VideoEntry = {
      element: video,
      url,
      key,
      cache,
      cacheCtx: cache.getContext('2d', { alpha: false }),
      hasFrame: false,
      captureScheduled: false,
      lastUsedAt: 0,
    };
    this.videos.set(key, entry);
    // 隐藏的 <video> 偶尔会在 readyState=4 时 drawImage 出黑帧；用 rVFC 把每个真正呈现的帧
    // 先拷进离屏 canvas，合成时只用 cache，解码跟不上就自然保留上一帧。
    const loop = () => {
      entry.captureScheduled = false;
      this.captureEntryFrame(entry);
      if (this.videos.get(key) !== entry) return;
      this.scheduleVideoCapture(entry, loop);
    };
    video.addEventListener('loadeddata', () => {
      void this.waitPresentedFrame(video, 180).then(() => {
        if (this.videos.get(entry.key) !== entry) return;
        this.captureEntryFrame(entry);
        this.previewDirty = true;
      });
      this.scheduleVideoCapture(entry, loop);
    });
    video.addEventListener('seeked', () => {
      // seeked 时解码器还没把目标帧交给合成器，立即截图会缓存黑帧。
      void this.waitPresentedFrame(video, 180).then(() => {
        if (this.videos.get(entry.key) !== entry) return;
        this.captureEntryFrame(entry);
        this.previewDirty = true;
      });
    });
    this.scheduleVideoCapture(entry, loop);
    // 缓存命中的视频可能在监听器挂上之前就完成 loadeddata，导致首帧永远不进 cache。
    if (video.readyState >= 2) {
      void this.waitPresentedFrame(video, 180).then(() => {
        if (this.videos.get(entry.key) !== entry) return;
        this.captureEntryFrame(entry);
        this.previewDirty = true;
      });
    }
    return entry;
  }

  private scheduleVideoCapture(entry: VideoEntry, loop: () => void): void {
    if (entry.captureScheduled) return;
    if (this.videos.get(entry.key) !== entry) return;
    entry.captureScheduled = true;
    const video = entry.element;
    const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number })
      .requestVideoFrameCallback;
    if (typeof rvfc === 'function') {
      rvfc.call(video, loop);
    } else {
      window.setTimeout(loop, 40);
    }
  }

  private captureEntryFrame(entry: VideoEntry): void {
    const video = entry.element;
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    if (entry.cache.width !== video.videoWidth || entry.cache.height !== video.videoHeight) {
      entry.cache.width = video.videoWidth;
      entry.cache.height = video.videoHeight;
    }
    if (!entry.cacheCtx) return;
    try {
      entry.cacheCtx.drawImage(video, 0, 0, entry.cache.width, entry.cache.height);
      entry.hasFrame = true;
    } catch {
      // ignore transient decode errors
    }
  }

  private waitEvent(target: HTMLVideoElement, event: string, timeout = 1500): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        target.removeEventListener(event, finish);
        resolve();
      };
      target.addEventListener(event, finish, { once: true });
      window.setTimeout(finish, timeout);
    });
  }

  /** 等待浏览器真正呈现一帧（含 seek 后的帧）；不支持 rVFC 时立即返回 false。 */
  private waitPresentedFrame(video: HTMLVideoElement, timeout = 150): Promise<boolean> {
    const withRvfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    if (typeof withRvfc.requestVideoFrameCallback !== 'function') return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        resolve(ok);
      };
      try {
        const handle = withRvfc.requestVideoFrameCallback!(() => finish(true));
        window.setTimeout(() => {
          try {
            withRvfc.cancelVideoFrameCallback?.(handle);
          } catch {}
          finish(false);
        }, timeout);
      } catch {
        finish(false);
      }
    });
  }

  private async seekVideo(video: HTMLVideoElement, time: number, tolerance = 0.02): Promise<boolean> {
    const target = Math.max(0, time);
    if (video.readyState < 1) await this.waitEvent(video, 'loadeddata');
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (Math.abs(video.currentTime - target) <= 0.002) return true;
      try {
        video.currentTime = target;
      } catch {
        return false;
      }
      await this.waitEvent(video, 'seeked');
      // 连续快速 seek 时浏览器可能把 'seeked' 事件派发给上一次请求，currentTime 还没到目标。
      if (Math.abs(video.currentTime - target) <= tolerance) return true;
    }
    return Math.abs(video.currentTime - target) <= tolerance;
  }

  private async drawVideo(
    clip: Clip,
    source: VideoSource,
    project: Project,
    frame: number,
    forExport: boolean,
    playing: boolean,
    trackVolume: number,
    target: CanvasRenderingContext2D = this.fullCtx,
    box?: { x: number; y: number; w: number; h: number },
    audioGain = 1,
    forceSeek = false,
  ): Promise<void> {
    if (clip.type !== 'video') return;
    const local = frame - clip.start;
    const frozen = !!clip.freezeFrame;
    const reversing = !!clip.reverse && !frozen;
    const timelineFrame = frozen
      ? (clip.freezeAt ?? (clip.reverse ? Math.max(clip.inFrame, clip.outFrame - 1) : clip.inFrame))
      : reversing
        ? Math.max(clip.inFrame, clip.outFrame - 1 - local)
        : clip.inFrame + local;
    // Video clip in/out are timeline frames (project fps), not source frames.
    const sourceFps = project.fpsValue || 24;
    const outLimit = Number.isFinite(clip.outFrame) ? clip.outFrame : clip.inFrame + Math.max(1, clip.duration);
    const time = Math.max(clip.inFrame, Math.min(outLimit - 1, timelineFrame)) / sourceFps;
    if (!Number.isFinite(time)) {
      // 工程数据异常（inFrame/outFrame 缺失）时不要 seek 到 NaN，直接跳过这一层。
      if (forExport) this.exportSeekMisses += 1;
      return;
    }
    const key = this.videoKey(clip, source, forExport);
    const existed = this.videos.has(key);
    const entry = this.ensureVideo(clip, source, forExport);
    const video = entry.element;
    if (!existed && !playing && !forExport && video.readyState < 2) {
      // 新挂载的 <video> 在首帧解码完成前不要直接跳过，否则会闪黑。
      await this.waitEvent(video, 'loadeddata', 600);
    }
    let clipGain = 1;
    if ((clip.fadeIn ?? 0) > 0) clipGain = Math.min(clipGain, Math.max(0, (local + 1) / Math.max(1, clip.fadeIn ?? 0)));
    if ((clip.fadeOut ?? 0) > 0)
      clipGain = Math.min(clipGain, Math.max(0, (clip.duration - local) / Math.max(1, clip.fadeOut ?? 0)));
    const gain = Math.max(
      0,
      Math.min(
        1,
        (this.masterVolume / 100) * (Math.max(0, Math.min(200, trackVolume)) / 100) * Math.max(0, audioGain) * clipGain,
      ),
    );
    video.muted = this.muted || this.suppressVideoAudio || !!source.audioDetached || reversing || frozen;
    video.volume = gain;
    if (playing) video.playbackRate = this.playbackRate;
    if (forExport && this.exportFrameProvider) {
      const bitmap = await this.exportFrameProvider(clip, frame);
      if (bitmap) {
        const sampled = sampleClip(clip, frame - clip.start);
        this.drawContain(
          target,
          bitmap as unknown as HTMLCanvasElement,
          bitmap.width,
          bitmap.height,
          sampled.opacity,
          clip.crop,
          clip.alignment || source.alignment,
          sampled,
          clip.blendMode,
          box,
          clipFilter(clip),
        );
        bitmap.close();
        entry.lastUsedAt = performance.now();
        return;
      }
    }
    if (forExport || reversing || frozen) {
      video.pause();
      const reached = await this.seekVideo(video, time, forExport ? 0.5 / (project.fpsValue || 24) : 0.02);
      if (forExport) {
        if (!reached) {
          this.exportSeekMisses += 1;
          // 再等一次真正呈现的帧（rVFC），比直接复用上一帧可靠。
          await this.waitPresentedFrame(video, 150);
        }
        this.captureEntryFrame(entry);
      }
    } else if (playing) {
      // 播放中只纠正明显漂移；频繁 seek 会让解码器丢帧并闪黑。
      if (forceSeek || Math.abs(video.currentTime - time) > 0.5) {
        try {
          video.currentTime = time;
        } catch {}
      }
      if (video.paused) {
        void video.play().catch(() => {});
      }
    } else {
      video.pause();
      if (Math.abs(video.currentTime - time) > 0.03) {
        try {
          video.currentTime = time;
        } catch {}
        // 暂停态必须等 seeked 再截图，否则首帧/跨帧会拿到旧画面或黑帧。
        await this.waitEvent(video, 'seeked', 500);
        // seeked 只代表定位完成，真正呈现给合成器还要一帧；否则会缓存黑帧。
        await this.waitPresentedFrame(video, 160);
      } else if (!entry.hasFrame && video.readyState >= 2) {
        await this.waitPresentedFrame(video, 120);
      }
      if (!entry.hasFrame) {
        if (video.readyState < 2) await this.waitEvent(video, 'loadeddata', 400);
        if (video.readyState >= 2) await this.waitPresentedFrame(video, 160);
        this.captureEntryFrame(entry);
      }
    }
    entry.lastUsedAt = performance.now();
    if (playing && !forExport) this.captureEntryFrame(entry);
    if (entry.hasFrame) {
      const sampled = sampleClip(clip, frame - clip.start);
      this.drawContain(
        target,
        entry.cache,
        entry.cache.width || source.width,
        entry.cache.height || source.height,
        sampled.opacity,
        clip.crop,
        clip.alignment || source.alignment,
        sampled,
        clip.blendMode,
        box,
        clipFilter(clip),
      );
    } else if (video.readyState >= 2) {
      const sampled = sampleClip(clip, frame - clip.start);
      this.drawContain(
        target,
        video,
        video.videoWidth || source.width,
        video.videoHeight || source.height,
        sampled.opacity,
        clip.crop,
        clip.alignment || source.alignment,
        sampled,
        clip.blendMode,
        box,
        clipFilter(clip),
      );
    }
  }

  private previousClip(track: { clips: Clip[] }, clip: Clip): Clip | null {
    let best: Clip | null = null;
    for (const candidate of track.clips) {
      if (candidate.id === clip.id || candidate.disabled) continue;
      const end = candidate.start + candidate.duration;
      if (candidate.start >= clip.start) continue;
      if (end > clip.start) continue;
      if (!best || end > best.start + best.duration) best = candidate;
    }
    return best;
  }

  private async drawTransition(
    ctx: CanvasRenderingContext2D,
    clip: Clip,
    source: Source,
    previous: Clip,
    previousSource: Source,
    project: Project,
    frame: number,
    forExport: boolean,
    playing: boolean,
    trackVolume: number,
  ): Promise<void> {
    const transition = clip.transitionIn;
    if (!transition) return;
    const duration = Math.max(1, Math.round(transition.duration));
    const elapsed = Math.max(0, frame - clip.start);
    const beforeLocal = Math.min(
      Math.max(0, previous.duration - 1),
      Math.max(0, previous.duration - duration + elapsed),
    );
    const beforeFrame = previous.start + beforeLocal;
    if (this.transA.width !== this.full.width || this.transA.height !== this.full.height) {
      this.transA.width = this.full.width;
      this.transA.height = this.full.height;
      this.transB.width = this.full.width;
      this.transB.height = this.full.height;
    }
    const ctxA = this.transA.getContext('2d');
    const ctxB = this.transB.getContext('2d');
    if (!ctxA || !ctxB) return;
    for (const target of [ctxA, ctxB]) {
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.globalAlpha = 1;
      target.clearRect(0, 0, this.transA.width, this.transA.height);
    }
    const t = Math.max(0, Math.min(1, (elapsed + 1) / duration));
    const gainA = Math.cos((Math.PI / 2) * t);
    const gainB = Math.sin((Math.PI / 2) * t);
    const drawInto = async (
      target: CanvasRenderingContext2D,
      item: Clip,
      itemSource: Source,
      itemFrame: number,
      audioGain: number,
    ) => {
      if (itemSource.type === 'images' && item.type === 'images') {
        await this.drawImages(item, itemSource, itemFrame, forExport, target);
      } else if (itemSource.type === 'video' && item.type === 'video') {
        await this.drawVideo(
          item,
          itemSource,
          project,
          itemFrame,
          forExport,
          playing,
          trackVolume,
          target,
          undefined,
          audioGain,
          elapsed === 0,
        );
      }
    };
    await drawInto(ctxA, previous, previousSource, beforeFrame, gainA);
    await drawInto(ctxB, clip, source, frame, gainB);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    const width = this.full.width;
    if (transition.type === 'dissolve') {
      ctx.drawImage(this.transA, 0, 0);
      ctx.globalAlpha = t;
      ctx.drawImage(this.transB, 0, 0);
    } else if (transition.type === 'black') {
      if (t < 0.5) {
        ctx.globalAlpha = 1 - t * 2;
        ctx.drawImage(this.transA, 0, 0);
      } else {
        ctx.globalAlpha = (t - 0.5) * 2;
        ctx.drawImage(this.transB, 0, 0);
      }
    } else if (transition.type === 'slideLeft') {
      ctx.drawImage(this.transA, -width * t, 0);
      ctx.drawImage(this.transB, width * (1 - t), 0);
    } else if (transition.type === 'slideRight') {
      ctx.drawImage(this.transA, width * t, 0);
      ctx.drawImage(this.transB, -width * (1 - t), 0);
    } else if (transition.type === 'wipeLeft') {
      ctx.drawImage(this.transA, 0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width * t, this.full.height);
      ctx.clip();
      ctx.drawImage(this.transB, 0, 0);
      ctx.restore();
    } else {
      if (t < 0.5) {
        ctx.drawImage(this.transA, 0, 0);
        ctx.globalAlpha = 1 - t * 2;
      } else {
        ctx.drawImage(this.transB, 0, 0);
        ctx.globalAlpha = (t - 0.5) * 2;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, this.full.height);
    }
    ctx.restore();
  }

  private nestedCanvases: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null }[] = [];
  private nestedDepth = 0;

  /** 集合内部的视频元素同样需要预热；根层判断 pending 时必须递归，否则会先把 full 清黑。 */
  private hasPendingVideo(project: Project, tracks: Project['tracks'], frame: number): boolean {
    for (const item of activeClips(tracks, frame)) {
      if (item.clip.type === 'sequence') {
        const sequence = (project.sequences || []).find(
          (entry) => entry.id === (item.clip as Extract<Clip, { type: 'sequence' }>).sequenceId,
        );
        if (!sequence) continue;
        const localFrame = item.clip.inFrame + Math.max(0, frame - item.clip.start);
        if (this.hasPendingVideo(project, sequence.tracks, localFrame)) return true;
        continue;
      }
      if (item.clip.type !== 'video') continue;
      const source = this.source(project, item.clip);
      if (source?.type !== 'video') continue;
      const entry = this.videos.get(this.videoKey(item.clip, source, false));
      if (!entry || !entry.hasFrame) return true;
    }
    return false;
  }

  /** 递归渲染嵌套序列：先画到离屏画布，再按片段自身的不透明度/裁剪/变换叠到目标画布。 */
  private async drawSequence(
    target: CanvasRenderingContext2D,
    project: Project,
    clip: Extract<Clip, { type: 'sequence' }>,
    frame: number,
    forExport: boolean,
    playing: boolean,
    box?: Box,
  ): Promise<void> {
    const sequence = (project.sequences || []).find((item) => item.id === clip.sequenceId);
    if (!sequence) return;
    const depth = this.nestedDepth;
    this.nestedDepth += 1;
    let slot = this.nestedCanvases[depth];
    if (!slot) {
      slot = { canvas: document.createElement('canvas'), ctx: null };
      this.nestedCanvases[depth] = slot;
    }
    if (slot.canvas.width !== this.full.width || slot.canvas.height !== this.full.height) {
      slot.canvas.width = this.full.width;
      slot.canvas.height = this.full.height;
      slot.ctx = null;
    }
    if (!slot.ctx) slot.ctx = slot.canvas.getContext('2d');
    const surface = slot.ctx;
    if (!surface) {
      this.nestedDepth -= 1;
      return;
    }
    surface.setTransform(1, 0, 0, 1, 0, 0);
    surface.globalAlpha = 1;
    surface.clearRect(0, 0, slot.canvas.width, slot.canvas.height);
    const localFrame = clip.inFrame + Math.max(0, frame - clip.start);
    const previousSuppressAudio = this.suppressVideoAudio;
    if (!forExport) this.suppressVideoAudio = true;
    try {
      if (sequence.montage) {
        await this.drawMontageNew(
          surface,
          { ...project, tracks: sequence.tracks, montage: sequence.montage },
          sequence.montage,
          localFrame,
          forExport,
          playing,
        );
      } else {
        const items = activeClips(sequence.tracks, localFrame);
        for (const item of items) {
          if (item.clip.type === 'sequence') {
            await this.drawSequence(surface, project, item.clip, localFrame, forExport, playing);
            continue;
          }
          const source = this.source(project, item.clip);
          if (!source) continue;
          if (source.type === 'images' && item.clip.type === 'images') {
            await this.drawImages(item.clip, source, localFrame, forExport, surface);
          } else if (source.type === 'video' && item.clip.type === 'video') {
            await this.drawVideo(
              item.clip,
              source,
              project,
              localFrame,
              forExport,
              playing,
              this.trackAudioPercent(project, item.track, item.clip, localFrame),
              surface,
            );
          }
        }
      }
    } finally {
      this.suppressVideoAudio = previousSuppressAudio;
      this.nestedDepth -= 1;
    }
    try {
      const sampled = sampleClip(clip, frame - clip.start);
      this.drawContain(
        target,
        slot.canvas,
        slot.canvas.width,
        slot.canvas.height,
        sampled.opacity,
        clip.crop,
        'automatic',
        sampled,
        clip.blendMode,
        box,
        clipFilter(clip),
      );
    } catch {
      // 序列片段本身不可绘制时跳过。
    }
  }

  private async drawOneClip(
    ctx: CanvasRenderingContext2D,
    project: Project,
    item: { clip: Clip; track: Project['tracks'][number] },
    frame: number,
    forExport: boolean,
    playing: boolean,
    box?: { x: number; y: number; w: number; h: number },
  ): Promise<void> {
    const { clip, track } = item;
    if (clip.type === 'sequence') {
      await this.drawSequence(ctx, project, clip, frame, forExport, playing, box);
      return;
    }
    const source = this.source(project, clip);
    if (!source) return;
    if (source.type === 'images' && clip.type === 'images') {
      await this.drawImages(clip, source, frame, forExport, ctx, box);
    } else if (source.type === 'fbx' && clip.type === 'fbx') {
      await this.drawFbx(project, clip, source, frame, forExport, ctx, box);
    } else if (source.type === 'video' && clip.type === 'video') {
      await this.drawVideo(
        clip,
        source,
        project,
        frame,
        forExport,
        playing,
        this.trackAudioPercent(project, track, clip, frame),
        ctx,
        box,
      );
    }
  }

  private async drawMontageNew(
    ctx: CanvasRenderingContext2D,
    project: Project,
    montage: Montage,
    frame: number,
    forExport: boolean,
    playing: boolean,
  ): Promise<void> {
    const find = (id: string | null | undefined) => (id ? this.clipById(project, id) : null);
    const active = (item: { clip: Clip } | null) =>
      !!item && !item.clip.disabled && frame >= item.clip.start && frame < item.clip.start + item.clip.duration;
    if (montage.mode === 'single') {
      const base = find(montage.baseClipId);
      if (active(base)) await this.drawOneClip(ctx, project, base!, frame, forExport, playing);
      return;
    }
    if (montage.mode === 'pip') {
      const base = find(montage.baseClipId);
      if (active(base)) await this.drawOneClip(ctx, project, base!, frame, forExport, playing);
      const pipItem = find(montage.pip?.clipId);
      const pip = montage.pip;
      if (!pip || !active(pipItem)) return;
      const x = Math.round(pip.x * this.full.width);
      const y = Math.round(pip.y * this.full.height);
      const w = Math.max(2, Math.round(pip.w * this.full.width));
      const h = Math.max(2, Math.round(pip.h * this.full.height));
      ctx.save();
      if (pip.shadow !== false) {
        ctx.shadowColor = 'rgba(0,0,0,.55)';
        ctx.shadowBlur = Math.max(6, Math.round(this.full.width * 0.012));
        ctx.shadowOffsetY = Math.max(2, Math.round(this.full.height * 0.006));
      }
      ctx.beginPath();
      const radius = Math.max(0, Math.min(pip.radius || 0, Math.min(w, h) / 2));
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
      ctx.clip();
      await this.drawOneClip(ctx, project, pipItem!, frame, forExport, playing, { x, y, w, h });
      ctx.restore();
      if (pip.border !== false) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = Math.max(2, Math.round(this.full.width * 0.002));
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      }
      return;
    }
    const polys = splitRect(montage.lines || []);
    const regions = montage.regions || [];
    for (let index = 0; index < polys.length; index += 1) {
      const poly = polys[index];
      const region = regions.find((item) => pointInPolygon(item.anchor, poly)) || regions[index];
      const item = find(region?.clipId);
      if (!active(item)) continue;
      ctx.save();
      ctx.beginPath();
      poly.forEach((point, i) => {
        const px = point.x * this.full.width;
        const py = point.y * this.full.height;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.clip();
      await this.drawOneClip(ctx, project, item!, frame, forExport, playing);
      ctx.restore();
    }
  }

  async renderFull(
    project: Project,
    frame: number,
    forExport: boolean,
    playing: boolean,
    transparent = false,
    includeAnnotations = true,
  ): Promise<HTMLCanvasElement> {
    this.prepare(project);
    const frameChanged = !forExport && frame !== this.lastPreviewFrame;
    if (frameChanged) {
      const now = performance.now();
      const jump = Math.abs(frame - this.lastPreviewFrame);
      // 连续逐帧/长按时不要每帧清空排队任务，否则解码永远追不上导致黑屏。
      if (jump > 3 || now - this.lastPreviewAt > 300) this.cache.dropQueued();
      this.lastPreviewFrame = frame;
      this.lastPreviewAt = now;
    }
    const active = activeClips(project.tracks, frame);
    const montage = project.montage;
    const legacyMontage = !!montage && !montage.mode;
    const montageItems =
      legacyMontage && montage
        ? (montage.slots || []).map((clipId) => (clipId ? this.clipById(project, clipId) : null))
        : [];
    const newMontageItems: { clip: Clip; track: Project['tracks'][number] }[] = [];
    if (montage?.mode) {
      const ids = new Set<string>();
      if (montage.baseClipId) ids.add(montage.baseClipId);
      if (montage.pip?.clipId) ids.add(montage.pip.clipId);
      for (const region of montage.regions || []) if (region.clipId) ids.add(region.clipId);
      for (const id of ids) {
        const item = this.clipById(project, id);
        if (item) newMontageItems.push(item);
      }
    }
    const activeMontageItems = (items: typeof montageItems) =>
      items.filter(
        (item): item is { clip: Clip; track: Project['tracks'][number] } =>
          !!item && !item.clip.disabled && frame >= item.clip.start && frame < item.clip.start + item.clip.duration,
      );
    const montageActive = legacyMontage ? activeMontageItems(montageItems) : activeMontageItems(newMontageItems);
    const useMontage = !!montage;
    const renderItems = useMontage ? montageActive : active;
    let videoPending = false;
    if (!forExport) {
      for (const item of renderItems) {
        if (item.clip.type === 'sequence') {
          const sequence = (project.sequences || []).find(
            (entry) => entry.id === (item.clip as Extract<Clip, { type: 'sequence' }>).sequenceId,
          );
          if (!sequence) continue;
          const localFrame = item.clip.inFrame + Math.max(0, frame - item.clip.start);
          if (this.hasPendingVideo(project, sequence.tracks, localFrame)) {
            videoPending = true;
            break;
          }
          continue;
        }
        if (item.clip.type !== 'video') continue;
        const pendingSource = this.source(project, item.clip);
        if (pendingSource?.type !== 'video') continue;
        const entry = this.videos.get(this.videoKey(item.clip, pendingSource, false));
        // 元素/首帧尚未就绪也视为未就绪，避免第一帧被清成黑屏。
        if (!entry || !entry.hasFrame) {
          videoPending = true;
          break;
        }
      }
    }
    const ctx = this.fullCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (videoPending && this.lastPreviewCanvas) {
      // 视频解码暂时跟不上时沿用上一帧，避免每帧被清成黑屏。
      ctx.drawImage(this.lastPreviewCanvas, 0, 0);
    } else if (transparent) {
      ctx.clearRect(0, 0, this.full.width, this.full.height);
    } else {
      ctx.fillStyle = this.background;
      ctx.fillRect(0, 0, this.full.width, this.full.height);
    }
    if (useMontage && montage && montage.mode) {
      await this.drawMontageNew(ctx, project, montage, frame, forExport, playing);
    } else if (useMontage && montage && montage.preset === 'radial') {
      const cx = this.full.width / 2;
      const cy = this.full.height / 2;
      const corners = [
        { x: 0, y: 0 },
        { x: this.full.width, y: 0 },
        { x: this.full.width, y: this.full.height },
        { x: 0, y: this.full.height },
      ];
      for (let index = 0; index < 4; index += 1) {
        const item = montageItems[index];
        if (!item || !montageActive.includes(item)) continue;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(corners[index].x, corners[index].y);
        ctx.lineTo(corners[(index + 1) % 4].x, corners[(index + 1) % 4].y);
        ctx.closePath();
        ctx.clip();
        await this.drawOneClip(ctx, project, item, frame, forExport, playing);
        ctx.restore();
      }
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 2;
      for (const corner of corners) {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(corner.x, corner.y);
        ctx.stroke();
      }
      ctx.restore();
    } else if (useMontage && montage) {
      const preset = (montage.preset || '2x2') as MontagePreset;
      const slots = montage.slots || [];
      const boxes = montageBoxes(preset, this.full.width, this.full.height, montage.boxes);
      // 中心+四周：先画四角小格，再画中心大格，重叠区域由中心覆盖。
      const order = preset === 'center' ? [1, 2, 3, 4, 0] : boxes.map((_, index) => index);
      for (const index of order) {
        const item = montageItems[index];
        if (!item || !montageActive.includes(item)) continue;
        const box = boxes[index];
        if (!box) continue;
        if (item.clip.type === 'sequence') {
          await this.drawSequence(ctx, project, item.clip, frame, forExport, playing, box);
          continue;
        }
        const source = this.source(project, item.clip);
        if (!source) continue;
        if (source.type === 'images' && item.clip.type === 'images') {
          await this.drawImages(item.clip, source, frame, forExport, ctx, box);
        } else if (source.type === 'fbx' && item.clip.type === 'fbx') {
          await this.drawFbx(project, item.clip, source, frame, forExport, ctx);
        } else if (source.type === 'video' && item.clip.type === 'video') {
          await this.drawVideo(
            item.clip,
            source,
            project,
            frame,
            forExport,
            playing,
            this.trackAudioPercent(project, item.track, item.clip, frame),
            ctx,
            box,
          );
        }
      }
      void slots;
    } else {
      for (const item of active) {
        if (item.clip.type === 'sequence') {
          await this.drawSequence(ctx, project, item.clip, frame, forExport, playing);
          continue;
        }
        const source = this.source(project, item.clip);
        if (!source) continue;
        if (source.type === 'fbx' && item.clip.type === 'fbx') {
          await this.drawFbx(project, item.clip, source, frame, forExport, ctx);
          continue;
        }
        const transition = item.clip.transitionIn;
        const transitionActive =
          !!transition &&
          transition.duration > 0 &&
          frame >= item.clip.start &&
          frame < item.clip.start + transition.duration;
        const previous = transitionActive ? this.previousClip(item.track, item.clip) : null;
        if (previous) {
          const previousSource = this.source(project, previous);
          if (previousSource) {
            await this.drawTransition(
              ctx,
              item.clip,
              source,
              previous,
              previousSource,
              project,
              frame,
              forExport,
              playing,
              this.trackAudioPercent(project, item.track, item.clip, frame),
            );
            continue;
          }
        }
        if (source.type === 'images' && item.clip.type === 'images') {
          await this.drawImages(item.clip, source, frame, forExport, ctx);
        } else if (source.type === 'video' && item.clip.type === 'video') {
          await this.drawVideo(
            item.clip,
            source,
            project,
            frame,
            forExport,
            playing,
            this.trackAudioPercent(project, item.track, item.clip, frame),
            ctx,
          );
        }
      }
    }
    // 多视口会逐格调用 renderFull：播放中绝不按“本格活跃视频”暂停其他视口的解码器，
    // 否则会反复 pause/play，表现为卡顿、拖影和音频抖动。只清理已经不在工程里的片段。
    if (!playing || forExport) {
      const liveIds = new Set<string>();
      for (const track of project.tracks) for (const clip of track.clips) liveIds.add(clip.id);
      for (const entry of this.videos.values()) {
        if (!liveIds.has(entry.key.split('|')[0])) entry.element.pause();
      }
    } else {
      // 转场克隆只在转场工程里存在；切回正常工程后必须停掉，否则残留音轨会重复播放。
      const liveIds = new Set<string>();
      for (const track of project.tracks) for (const clip of track.clips) liveIds.add(clip.id);
      for (const entry of this.videos.values()) {
        const id = entry.key.split('|')[0];
        if (id.includes('__trans_') && !liveIds.has(id)) entry.element.pause();
      }
    }
    if (includeAnnotations) this.drawAnnotations(project, frame, ctx, forExport, playing);
    // 视频首帧未就绪时 full 只有上一帧或背景，不能把黑帧写成新的兜底帧。
    if (frameChanged && !videoPending) this.captureLastFrame();
    return this.full;
  }

  private drawAnnotations(
    project: Project,
    frame: number,
    ctx: CanvasRenderingContext2D,
    forExport: boolean,
    playing: boolean,
  ): void {
    const items = project.annotations || [];
    if (items.length === 0) return;
    const width = this.full.width;
    const height = this.full.height;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const rawStroke = (
      item: NonNullable<Project['annotations']>[number],
      alpha: number,
      target: CanvasRenderingContext2D,
    ) => {
      const points = item.points.map((point) => ({ x: point.x * width, y: point.y * height }));
      if (points.length === 0) return;
      target.save();
      target.globalAlpha = Math.max(0, Math.min(1, alpha));
      target.strokeStyle = item.color;
      target.fillStyle = item.color;
      target.lineWidth = Math.max(1, item.width * (width / Math.max(1, project.width)));
      target.beginPath();
      if (item.tool === 'pen') {
        target.moveTo(points[0].x, points[0].y);
        for (let index = 1; index < points.length; index += 1) target.lineTo(points[index].x, points[index].y);
        target.stroke();
      } else if (item.tool === 'line' || item.tool === 'arrow') {
        const start = points[0];
        const end = points[points.length - 1];
        target.moveTo(start.x, start.y);
        target.lineTo(end.x, end.y);
        target.stroke();
        if (item.tool === 'arrow') {
          const angle = Math.atan2(end.y - start.y, end.x - start.x);
          const head = Math.max(12, target.lineWidth * 5);
          target.beginPath();
          target.moveTo(end.x, end.y);
          target.lineTo(end.x - head * Math.cos(angle - Math.PI / 7), end.y - head * Math.sin(angle - Math.PI / 7));
          target.lineTo(end.x - head * Math.cos(angle + Math.PI / 7), end.y - head * Math.sin(angle + Math.PI / 7));
          target.closePath();
          target.fill();
        }
      } else {
        const start = points[0];
        const end = points[points.length - 1];
        const x = Math.min(start.x, end.x);
        const y = Math.min(start.y, end.y);
        const w = Math.abs(end.x - start.x);
        const h = Math.abs(end.y - start.y);
        if (item.tool === 'rect') target.strokeRect(x, y, w, h);
        else {
          target.beginPath();
          target.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
          target.stroke();
        }
      }
      target.restore();
    };

    const stroke = (item: NonNullable<Project['annotations']>[number], alpha: number) => {
      const masks = item.erasures || [];
      if (masks.length === 0) {
        rawStroke(item, alpha, ctx);
        return;
      }
      if (!this.annotationScratch) this.annotationScratch = document.createElement('canvas');
      const scratch = this.annotationScratch;
      if (scratch.width !== width || scratch.height !== height) {
        scratch.width = width;
        scratch.height = height;
      }
      const sctx = scratch.getContext('2d');
      if (!sctx) {
        rawStroke(item, alpha, ctx);
        return;
      }
      sctx.save();
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.globalCompositeOperation = 'source-over';
      sctx.globalAlpha = 1;
      sctx.clearRect(0, 0, width, height);
      rawStroke(item, 1, sctx);
      sctx.globalCompositeOperation = 'destination-out';
      sctx.globalAlpha = 1;
      sctx.lineCap = 'round';
      sctx.lineJoin = 'round';
      for (const mask of masks) {
        if (!Array.isArray(mask.points) || mask.points.length < 2) continue;
        sctx.lineWidth = Math.max(1, Math.max(1, Number(mask.width) || 24) * (width / Math.max(1, project.width)));
        sctx.beginPath();
        sctx.moveTo(mask.points[0].x * width, mask.points[0].y * height);
        for (let index = 1; index < mask.points.length; index += 1) {
          sctx.lineTo(mask.points[index].x * width, mask.points[index].y * height);
        }
        sctx.stroke();
      }
      sctx.restore();
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.drawImage(scratch, 0, 0);
      ctx.restore();
    };

    const activeAt = (item: NonNullable<Project['annotations']>[number], at: number) => {
      const itemLayer = item.layer || 'foreground';
      if (itemLayer === 'background') return true;
      return at >= item.frame && at < item.frame + Math.max(1, item.duration);
    };
    const opacity = (item: NonNullable<Project['annotations']>[number]) =>
      Math.max(0, Math.min(1, (item.opacity ?? 100) / 100));

    for (const item of items) {
      if ((item.layer || 'foreground') === 'background') stroke(item, opacity(item));
    }
    for (const item of items) {
      if ((item.layer || 'foreground') !== 'background' && activeAt(item, frame)) stroke(item, opacity(item));
    }

    const onion = project.annotationView;
    if (!forExport && !playing && onion?.onion) {
      const count = Math.max(1, Math.min(12, Math.round(onion.onionCount ?? 2)));
      for (let delta = count; delta >= 1; delta -= 1) {
        const alpha = 0.42 / delta;
        for (const item of items) {
          if ((item.layer || 'foreground') === 'background') continue;
          if (activeAt(item, frame - delta) || activeAt(item, frame + delta)) stroke(item, alpha * opacity(item));
        }
      }
    }
    ctx.restore();
  }

  private captureLastFrame(): void {
    if (!this.lastPreviewCanvas) this.lastPreviewCanvas = document.createElement('canvas');
    if (this.lastPreviewCanvas.width !== this.full.width || this.lastPreviewCanvas.height !== this.full.height) {
      this.lastPreviewCanvas.width = this.full.width;
      this.lastPreviewCanvas.height = this.full.height;
    }
    const ctx = this.lastPreviewCanvas.getContext('2d');
    if (ctx) ctx.drawImage(this.full, 0, 0);
  }

  async drawPreview(
    ctx: CanvasRenderingContext2D,
    viewWidth: number,
    viewHeight: number,
    project: Project,
    frame: number,
    playing: boolean,
    view?: { zoom: number; panX: number; panY: number },
    compareMode: CompareMode = 'off',
  ): Promise<void> {
    // 只在画面真的会变化时重绘：视频解码时钟、帧号、播放状态、视图缩放、工程变更或对比模式。
    let videoClock = 0;
    for (const entry of this.videos.values()) {
      const value = entry.element.currentTime;
      videoClock += Number.isFinite(value) ? value : 0;
    }
    const drawKey = `${frame}|${playing ? 1 : 0}|${viewWidth}x${viewHeight}|${view?.zoom || 1}|${view?.panX || 0}|${view?.panY || 0}|${project.width}x${project.height}|${videoClock.toFixed(3)}|cmp:${compareMode}`;
    const projectChanged = project !== this.lastProjectRef;
    if (!projectChanged && drawKey === this.lastDrawKey && !this.previewDirty) {
      return;
    }
    this.previewDirty = false;
    this.lastProjectRef = project;
    this.lastDrawKey = drawKey;
    // T12：RV 式临时对比。只在此处（预览）生效：把 A=最上层可见画面、B=其余层合成分别交给
    // renderFull 渲染到离屏缓冲，再按模式做 50% 叠画面或 |A−B|×增益 差值；原始工程、片段混合模式与
    // 导出路径（renderFull / renderCropped / exportedCanvas）完全不变。
    const plan = buildComparePlan(project, frame, compareMode);
    let full: HTMLCanvasElement;
    if (plan) {
      const fullW = this.full.width;
      const fullH = this.full.height;
      const vs = Math.min(1, COMPARE_MAX_SIDE / Math.max(1, fullW, fullH));
      const cw = Math.max(2, Math.round(fullW * vs));
      const ch = Math.max(2, Math.round(fullH * vs));
      if (!this.compareA) this.compareA = document.createElement('canvas');
      if (!this.compareB) this.compareB = document.createElement('canvas');
      if (!this.compareOut) this.compareOut = document.createElement('canvas');
      for (const cv of [this.compareA, this.compareB, this.compareOut]) {
        if (cv.width !== cw || cv.height !== ch) {
          cv.width = cw;
          cv.height = ch;
        }
      }
      const aCtx = this.compareA.getContext('2d', { willReadFrequently: true });
      const bCtx = this.compareB.getContext('2d', { willReadFrequently: true });
      const outCtx = this.compareOut.getContext('2d');
      const aSrc = await this.renderFull(plan.topProject, frame, false, playing, false, false);
      aCtx?.drawImage(aSrc, 0, 0, cw, ch);
      const bSrc = await this.renderFull(plan.bottomProject, frame, false, playing, false, false);
      bCtx?.drawImage(bSrc, 0, 0, cw, ch);
      if (aCtx && bCtx && outCtx) {
        const aData = aCtx.getImageData(0, 0, cw, ch);
        const bData = bCtx.getImageData(0, 0, cw, ch);
        const outData = outCtx.createImageData(cw, ch);
        const ad = aData.data;
        const bd = bData.data;
        const od = outData.data;
        const alpha = COMPARE_OVERLAY_ALPHA;
        for (let i = 0; i < ad.length; i += 4) {
          if (plan.mode === 'overlay') {
            od[i] = Math.round(ad[i] * alpha + bd[i] * (1 - alpha));
            od[i + 1] = Math.round(ad[i + 1] * alpha + bd[i + 1] * (1 - alpha));
            od[i + 2] = Math.round(ad[i + 2] * alpha + bd[i + 2] * (1 - alpha));
          } else {
            od[i] = Math.min(255, Math.abs(ad[i] - bd[i]) * COMPARE_DIFF_GAIN);
            od[i + 1] = Math.min(255, Math.abs(ad[i + 1] - bd[i + 1]) * COMPARE_DIFF_GAIN);
            od[i + 2] = Math.min(255, Math.abs(ad[i + 2] - bd[i + 2]) * COMPARE_DIFF_GAIN);
          }
          od[i + 3] = 255;
        }
        outCtx.putImageData(outData, 0, 0);
        full = this.compareOut;
      } else {
        // 极端情况下取不到 2D 上下文：退回普通预览，不影响主流程。
        full = await this.renderFull(project, frame, false, playing);
      }
    } else {
      full = await this.renderFull(project, frame, false, playing);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, viewWidth, viewHeight);
    ctx.fillStyle = '#0b0c0f';
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    const zoom = view ? Math.max(0.1, view.zoom) : 1;
    const baseScale = Math.min(viewWidth / full.width, viewHeight / full.height);
    const scale = baseScale * zoom;
    const dw = Math.floor(full.width * scale);
    const dh = Math.floor(full.height * scale);
    const dx = Math.floor((viewWidth - dw) / 2 + (view?.panX || 0));
    const dy = Math.floor((viewHeight - dh) / 2 + (view?.panY || 0));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(full, dx, dy, dw, dh);

    const crop = cropSize(project);
    if (crop.x > 0 || crop.y > 0 || crop.width < full.width || crop.height < full.height) {
      const x1 = dx + crop.x * scale;
      const y1 = dy + crop.y * scale;
      const x2 = x1 + crop.width * scale;
      const y2 = y1 + crop.height * scale;
      ctx.fillStyle = 'rgba(0, 0, 0, .64)';
      ctx.fillRect(dx, dy, dw, Math.max(0, y1 - dy));
      ctx.fillRect(dx, y2, dw, Math.max(0, dy + dh - y2));
      ctx.fillRect(dx, y1, Math.max(0, x1 - dx), Math.max(0, y2 - y1));
      ctx.fillRect(x2, y1, Math.max(0, dx + dw - x2), Math.max(0, y2 - y1));
      ctx.strokeStyle = '#e3a44a';
      ctx.lineWidth = 1;
      ctx.strokeRect(x1 + 0.5, y1 + 0.5, Math.max(0, x2 - x1 - 1), Math.max(0, y2 - y1 - 1));
    }
  }

  async renderCropped(
    project: Project,
    frame: number,
    transparent = false,
    includeAnnotations = true,
  ): Promise<HTMLCanvasElement> {
    const full = await this.renderFull(project, frame, true, false, transparent, includeAnnotations);
    const crop = cropSize(project);
    this.output.width = crop.width;
    this.output.height = crop.height;
    this.outputCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.outputCtx.clearRect(0, 0, crop.width, crop.height);
    this.outputCtx.drawImage(full, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return this.output;
  }

  /** WebCodecs 管线用：直接返回合成后的画布（含烧录文字），由调用方决定编码方式。 */
  async exportedCanvas(
    project: Project,
    frame: number,
    _index: number,
    overlayText?: string,
    includeAnnotations = true,
  ): Promise<HTMLCanvasElement> {
    const canvas = await this.renderCropped(project, frame, false, includeAnnotations);
    if (overlayText) this.drawOverlay(canvas, overlayText);
    return canvas;
  }

  async exportedFrame(
    project: Project,
    frame: number,
    index: number,
    overlayText?: string,
    png?: PngExportOptions,
    includeAnnotations = true,
  ): Promise<Blob> {
    const jpeg = png?.format === 'jpeg';
    const alpha = jpeg ? false : !!png?.alpha;
    const depth = jpeg ? 8 : png?.depth === 16 ? 16 : 8;
    const linear = jpeg ? false : png?.colorSpace === 'linear';
    const canvas = await this.renderCropped(project, frame, alpha, includeAnnotations);
    if (overlayText) this.drawOverlay(canvas, overlayText);
    if (depth === 8 && !linear) {
      const quality = Math.max(0.5, Math.min(0.98, Number(png?.quality) || 0.92));
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, jpeg ? 'image/jpeg' : 'image/png', quality),
      );
      if (!blob) throw new Error('无法生成导出帧 ' + index);
      return blob;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法读取导出帧 ' + index);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const pixels =
      depth === 16
        ? new Uint16Array(canvas.width * canvas.height * 4)
        : new Uint8Array(canvas.width * canvas.height * 4);
    const max = depth === 16 ? 65535 : 255;
    for (let i = 0; i < image.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const value = linear ? srgbToLinear(image[i + c] / 255) : image[i + c] / 255;
        pixels[i + c] = Math.round(value * max);
      }
      pixels[i + 3] = depth === 16 ? image[i + 3] * 257 : image[i + 3];
    }
    let bytes = encodePng({ width: canvas.width, height: canvas.height, data: pixels, depth, channels: 4 });
    if (linear) bytes = insertPngChunk(bytes, 'gAMA', new Uint8Array([0x00, 0x01, 0x86, 0xa0]));
    return new Blob([bytes.slice().buffer], { type: 'image/png' });
  }

  /** 烧录帧号/时间码：左下角半透明底条 + 描边文字，保证深色和浅色画面都可读。 */
  private drawOverlay(canvas: HTMLCanvasElement, text: string): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = Math.max(14, Math.round(canvas.width * 0.026));
    const padX = Math.round(size * 0.55);
    const padY = Math.round(size * 0.35);
    const margin = Math.round(size * 0.9);
    ctx.save();
    ctx.font = `600 ${size}px "Segoe UI", "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = 'alphabetic';
    const width = ctx.measureText(text).width;
    const height = size + padY * 2;
    const x = margin;
    const y = canvas.height - margin - height;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x - padX, y, width + padX * 2, height);
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = Math.max(2, Math.round(size * 0.14));
    ctx.strokeText(text, x, y + padY + size * 0.86);
    ctx.fillStyle = '#f5f0e6';
    ctx.fillText(text, x, y + padY + size * 0.86);
    ctx.restore();
  }

  dispose(): void {
    this.cache.clear();
    for (const entry of this.videos.values()) {
      entry.element.pause();
      entry.element.remove();
    }
    this.videos.clear();
  }
}
