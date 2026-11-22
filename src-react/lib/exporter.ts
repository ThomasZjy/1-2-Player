import type { Project } from '../types';
import { activeClips, cropSize, imageFrameAt, isImageSource } from './timeline';
import { Compositor } from './compositor';

interface ExportOptions {
  /** 主音量 0–100 与预览静音；导出混音与预览一致。 */
  masterVolume?: number;
  muted?: boolean;
  project: Project;
  startFrame: number;
  endFrame: number;
  format: 'mov' | 'prores' | 'png';
  outputPath: string;
  crf?: number;
  preset?: string;
  pngNaming?: string;
  pngAlpha?: boolean;
  pngDepth?: 8 | 16;
  pngColorSpace?: 'srgb' | 'linear';
  proresProfile?: string;
  burnIn?: 'none' | 'frame' | 'timecode' | string;
  includeAudio?: boolean;
  includeAnnotations?: boolean;
  onProgress: (current: number, total: number, message: string) => void;
  signal: { cancelled: boolean };
}

function safeFileBase(name: string): string {
  const base = String(name || 'frame').replace(/\.[^.]+$/, '');
  const cleaned = base.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 80) || 'frame';
}

/** 按时间线逐帧取最上层图像片段的原图名，供 PNG“保留原图名”导出使用。 */
function pngFrameNames(project: Project, startFrame: number, endFrame: number): string[] {
  const names: string[] = [];
  const used = new Map<string, number>();
  for (let frame = startFrame; frame < endFrame; frame++) {
    let candidate = '';
    const active = activeClips(project.tracks, frame);
    for (let i = active.length - 1; i >= 0; i--) {
      const clip = active[i].clip;
      if (clip.type !== 'images') continue;
      const source = project.sources.find((item) => item.id === clip.sourceId);
      if (!isImageSource(source)) continue;
      const imageFrame = imageFrameAt(source, clip, frame);
      const asset = imageFrame && imageFrame.assetId
        ? source.assets.find((item) => item.id === imageFrame.assetId)
        : null;
      if (asset) {
        candidate = safeFileBase(asset.name);
        break;
      }
    }
    if (!candidate) candidate = 'frame_' + String(frame + 1).padStart(6, '0');
    const seen = used.get(candidate) || 0;
    used.set(candidate, seen + 1);
    names.push(seen ? `${candidate}_${String(seen + 1).padStart(3, '0')}` : candidate);
  }
  return names;
}

export interface AudioExportItem {
  path: string;
  kind: 'audio' | 'video';
  label: string;
  /** 相对导出起点的延迟（秒）。 */
  delaySeconds: number;
  /** 源文件内开始时间（秒）。 */
  sourceStartSeconds: number;
  durationSeconds: number;
  /** 轨道增益，1 = 原始音量。 */
  gain: number;
  /** 淡入/淡出（秒，相对本段）。 */
  fadeInStart?: number;
  fadeInDuration?: number;
  fadeOutStart?: number;
  fadeOutDuration?: number;
}

export interface ExportValidation {
  ok: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  videoFrames: number;
  expectedFrames: number;
  videoSeconds: number;
  audioSeconds: number;
  deltaSeconds: number;
  audioCodec: string | null;
  sampleRate: number;
  channels: string | null;
  message: string;
}

export interface ExportResult {
  outputPath: string;
  frames: number;
  validation?: ExportValidation;
}

function buildAudioPlan(project: Project, startFrame: number, endFrame: number, masterVolume = 100, muted = false): AudioExportItem[] {
  const fps = Math.max(1, project.fpsValue);
  const plan: AudioExportItem[] = [];
  if (muted) return plan;
  const master = Math.max(0, Math.min(100, masterVolume)) / 100;
  if (master <= 0) return plan;
  const anySolo = project.tracks.some((track) => track.solo);
  for (const track of project.tracks) {
    if (track.muted || (anySolo && !track.solo)) continue;
    const gain = (Math.max(0, Math.min(200, track.volume ?? 100)) / 100) * master;
    if (gain <= 0) continue;
    for (const clip of track.clips) {
      if (clip.disabled) continue;
      if (clip.type !== 'audio' && clip.type !== 'video') continue;
      if (clip.type === 'video' && (clip.reverse || clip.freezeFrame)) continue;
      const source = project.sources.find((item) => item.id === clip.sourceId);
      if (!source) continue;
      let audioPath = '';
      if (clip.type === 'video') {
        if (source.type !== 'video' || source.audioDetached) continue;
        audioPath = source.path;
      } else if (clip.type === 'audio') {
        if (source.type !== 'audio') continue;
        audioPath = source.path;
      } else {
        continue;
      }
      const clipStart = clip.start;
      const clipEnd = clip.start + clip.duration;
      const overlapStart = Math.max(clipStart, startFrame);
      const overlapEnd = Math.min(clipEnd, endFrame);
      if (overlapEnd <= overlapStart) continue;
      const sourceOffset = clip.type === 'audio' || clip.type === 'video'
        ? clip.inFrame + (overlapStart - clipStart)
        : 0;
      plan.push({
        path: audioPath,
        kind: clip.type === 'audio' ? 'audio' : 'video',
        label: `${track.name} / ${clip.name}`,
        delaySeconds: (overlapStart - startFrame) / fps,
        sourceStartSeconds: sourceOffset / fps,
        durationSeconds: (overlapEnd - overlapStart) / fps,
        gain,
        fadeInStart: 0,
        fadeInDuration: Math.max(0, (clip.fadeIn ?? 0) / fps - (overlapStart - clipStart) / fps),
        fadeOutStart: Math.max(0, (clipEnd - clip.start) / fps - (clip.fadeOut ?? 0) / fps - (overlapStart - clipStart) / fps),
        fadeOutDuration: Math.min((clip.fadeOut ?? 0) / fps, (overlapEnd - overlapStart) / fps),
      });
    }
  }
  return plan;
}

function burnInText(project: Project, frame: number, mode?: string): string | undefined {
  if (!mode || mode === 'none') return undefined;
  if (mode === 'timecode') {
    const fps = Math.max(1, Math.round(project.fpsValue));
    const total = Math.max(0, frame);
    const hh = Math.floor(total / (fps * 3600));
    const mm = Math.floor(total / (fps * 60)) % 60;
    const ss = Math.floor(total / fps) % 60;
    const ff = total % fps;
    return [hh, mm, ss, ff].map((value) => String(value).padStart(2, '0')).join(':');
  }
  return String(frame + 1);
}

export async function exportTimeline(compositor: Compositor, options: ExportOptions): Promise<ExportResult> {
  const { project, startFrame, endFrame, format, outputPath, onProgress, signal } = options;
  const total = Math.max(1, endFrame - startFrame);
  const crop = cropSize(project);
  const names = format === 'png' && options.pngNaming === 'original'
    ? pngFrameNames(project, startFrame, endFrame)
    : undefined;
  const audioPlan = format === 'png' || options.includeAudio === false ? [] : buildAudioPlan(project, startFrame, endFrame, options.masterVolume ?? 100, options.muted ?? false);
  const begin = await window.api!.p1.beginExport({
    format,
    width: crop.width,
    height: crop.height,
    fps: project.fps,
    fpsValue: project.fpsValue,
    outputPath,
    name: project.name,
    crf: options.crf,
    preset: options.preset,
    codec: format === 'prores' ? 'prores' : 'h264',
    proresProfile: options.proresProfile,
    includeAudio: format !== 'png' && options.includeAudio !== false,
    names,
    audioPlan,
  });
  const jobId = begin.jobId;
  try {
    for (let i = 0; i < total; i++) {
      if (signal.cancelled) throw new Error('已取消导出');
      const frame = startFrame + i;
      onProgress(i, total, `正在渲染 ${i + 1} / ${total} 帧`);
      const blob = await compositor.exportedFrame(project, frame, i + 1, burnInText(project, frame, options.burnIn), {
        alpha: options.pngAlpha,
        depth: options.pngDepth,
        colorSpace: options.pngColorSpace,
      }, options.includeAnnotations !== false);
      const buffer = await blob.arrayBuffer();
      await window.api!.p1.writeFrame(jobId, i + 1, buffer);
    }
    onProgress(total, total, '正在混音并封装…');
    const result = await window.api!.p1.finishExport(jobId, total) as {
      outputPath: string;
      frames: number;
      validation?: ExportValidation;
    };
    return { outputPath: result.outputPath, frames: result.frames, validation: result.validation };
  } catch (error) {
    await window.api!.p1.cancelExport(jobId).catch(() => undefined);
    throw error;
  }
}
