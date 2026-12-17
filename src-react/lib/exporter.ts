import type { Montage, Project, Track } from '../types';
import { activeClips, cropSize, imageFrameAt, isImageSource } from './timeline';
import { Compositor, type PngExportOptions } from './compositor';
import { H264StreamEncoder, WebCodecsUnavailableError, webCodecsAvailable } from './webcodecsEncoder';
import { SequentialFrameProvider } from './seqProvider';
import {
  buildReviewPlan,
  compositeProjectForSegment,
  segmentAtSequenceFrame,
  soloProjectForSegment,
  transitionProjectForSegments,
  type ReviewPlan,
} from './reviewSequence';
import { normalizeSequenceNaming, safeSequenceBase } from '../../shared/sequenceNaming.js';

interface ExportOptions {
  /** 导出加速：用顺序帧源替代逐帧 seek（默认开启，失败自动回退）。 */
  sequential?: boolean;
  /** 主音量 0–100 与预览静音；导出混音与预览一致。 */
  masterVolume?: number;
  muted?: boolean;
  project: Project;
  startFrame: number;
  endFrame: number;
  format: 'mov' | 'mp4' | 'prores' | 'dnxhr' | 'png' | 'exr' | 'tiff';
  outputPath: string;
  crf?: number;
  preset?: string;
  pngNaming?: string;
  /** 序列帧输出布局：direct=直接写入选定目录（默认）；subfolder=新建 格式_工程名_时间戳 子文件夹。 */
  sequenceLayout?: 'direct' | 'subfolder';
  /** 序列帧导出时是否同时写出 frame_map.csv（默认关闭；旧行为为始终写出）。 */
  sequenceCsv?: boolean;
  /** 新建子文件夹时使用的时间戳（由导出面板生成，保证预检与真实导出指向同一目录）。 */
  sequenceFolderStamp?: string;
  pngAlpha?: boolean;
  pngDepth?: 8 | 16;
  pngColorSpace?: 'srgb' | 'linear';
  proresProfile?: string;
  burnIn?: 'none' | 'frame' | 'timecode' | string;
  includeAudio?: boolean;
  includeAnnotations?: boolean;
  /** 视频编码管线：auto=有 WebCodecs 就用，webcodecs=强制，jpeg=经典逐帧 JPEG。 */
  pipeline?: 'auto' | 'webcodecs' | 'jpeg';
  onProgress: (current: number, total: number, message: string) => void;
  signal: { cancelled: boolean };
}

/** 导出时把工程结构压成一行写进日志，方便事后核对「导出画面不对」到底是哪一段、哪个片源。 */
function projectSummary(project: Project, startFrame: number, endFrame: number): string {
  const tracks = project.tracks.map((track) => ({
    id: track.id,
    type: track.type,
    muted: !!track.muted,
    solo: !!track.solo,
    clips: track.clips.map((clip) => ({
      id: clip.id,
      type: clip.type,
      sourceId: clip.sourceId,
      start: clip.start,
      duration: clip.duration,
      inFrame: 'inFrame' in clip ? clip.inFrame : undefined,
      outFrame: 'outFrame' in clip ? clip.outFrame : undefined,
      freeze: clip.freezeFrame || undefined,
      freezeAt: clip.freezeAt,
      reverse: clip.reverse || undefined,
      disabled: clip.disabled || undefined,
      opacity: clip.opacity,
    })),
  }));
  try {
    return JSON.stringify({
      fps: project.fpsValue,
      size: [project.width, project.height],
      crop: project.crop,
      range: [startFrame, endFrame],
      tracks,
    }).slice(0, 4000);
  } catch {
    return '';
  }
}

function safeFileBase(name: string): string {
  const base = String(name || 'frame').replace(/\.[^.]+$/, '');
  const cleaned = base.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 80) || 'frame';
}

/** 按时间线逐帧取最上层图像片段的原图名，供“保留原图名”导出与导出前预览使用。 */
export function pngFrameNames(project: Project, startFrame: number, endFrame: number): string[] {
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
      const asset =
        imageFrame && imageFrame.assetId ? source.assets.find((item) => item.id === imageFrame.assetId) : null;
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

/** 取某一帧最上层可见画面片段的素材名；无画面时返回 null。仅供序列帧导出命名与预览复用。 */
function visualClipBase(project: Project, frame: number): string | null {
  const active = activeClips(project.tracks, frame);
  for (let i = active.length - 1; i >= 0; i--) {
    const clip = active[i].clip;
    if (clip.type === 'images') {
      const source = project.sources.find((item) => item.id === clip.sourceId);
      if (!isImageSource(source)) continue;
      // 序列素材的 name 是“目录 / 前缀”，逐帧文件名带尾号；base 用素材名并去掉尾号，避免把首帧号写进 base。
      return safeSequenceBase(source.name, {
        stripFrameSuffix: source.assets.length <= 1 && !source.name.includes(' / '),
      });
    }
    if (clip.type === 'video' || clip.type === 'fbx') {
      const source = project.sources.find((item) => item.id === clip.sourceId);
      return safeSequenceBase(source?.name || clip.name || '', { fallback: 'frame' });
    }
    if (clip.type === 'sequence') {
      const sequence = project.sequences?.find((item) => item.id === clip.sequenceId);
      return safeSequenceBase(sequence?.name || clip.name || '', { fallback: 'frame' });
    }
  }
  return null;
}

/** 时间线序列帧导出的文件名 base：取导出起点最上层可见画面的素材名（用户 2026-12-16 确认：base 用素材名，不用工程名）。 */
export function sequenceExportBase(project: Project, startFrame: number): string {
  return visualClipBase(project, startFrame) || safeSequenceBase(project.name);
}

/** 审片序列帧导出的文件名 base：多画面合成段没有单一素材，回退工程名；否则取首段起点最上层画面素材名。 */
export function reviewSequenceExportBase(project: Project, plan?: ReviewPlan): string {
  const resolved = plan || buildReviewPlan(project, true);
  const first = resolved.segments[0];
  if (!first || first.composite) return safeSequenceBase(project.name);
  return visualClipBase(project, first.sourceStart) || safeSequenceBase(project.name);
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
  /** 交叉淡化使用等功率曲线；缺省为线性。 */
  fadeInCurve?: 'tri' | 'qsin';
  fadeOutCurve?: 'tri' | 'qsin';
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
  /** 实际使用的视频编码管线，用于导出完成提示。 */
  encoder?: string;
}

function buildAudioPlan(
  project: Project,
  startFrame: number,
  endFrame: number,
  masterVolume = 100,
  muted = false,
): AudioExportItem[] {
  const fps = Math.max(1, project.fpsValue);
  const plan: AudioExportItem[] = [];
  if (muted) return plan;
  const master = Math.max(0, Math.min(100, masterVolume)) / 100;
  if (master <= 0) return plan;
  const addTracks = (
    tracks: Track[],
    rangeStart: number,
    rangeEnd: number,
    offsetFrames: number,
    gainScale: number,
    parentSilenced: boolean,
    montage?: Montage,
  ) => {
    const anySolo = tracks.some((track) => track.solo);
    for (const track of tracks) {
      const trackSilenced = parentSilenced || track.muted || (anySolo && !track.solo);
      const trackGain = gainScale * (Math.max(0, Math.min(200, track.volume ?? 100)) / 100);
      for (const clip of track.clips) {
        if (clip.disabled) continue;
        if (clip.type === 'sequence') {
          const sequence = (project.sequences || []).find((item) => item.id === clip.sequenceId);
          if (!sequence) continue;
          const overlapStart = Math.max(clip.start, rangeStart);
          const overlapEnd = Math.min(clip.start + clip.duration, rangeEnd);
          if (overlapEnd <= overlapStart) continue;
          const localStart = clip.inFrame + (overlapStart - clip.start);
          const localEnd = clip.inFrame + (overlapEnd - clip.start);
          addTracks(
            sequence.tracks,
            localStart,
            localEnd,
            offsetFrames + overlapStart - clip.inFrame,
            trackGain,
            trackSilenced,
            sequence.montage,
          );
          continue;
        }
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
        const region = montage?.regions?.find((item) => item.clipId === clip.id);
        const gain = trackGain * (Math.max(0, Math.min(200, region?.volume ?? 100)) / 100) * master;
        if (gain <= 0) continue;
        const overlapStart = Math.max(clip.start, rangeStart);
        const overlapEnd = Math.min(clip.start + clip.duration, rangeEnd);
        if (overlapEnd <= overlapStart) continue;
        const sourceOffset = clip.inFrame + (overlapStart - clip.start);
        const fadeIn = region?.fadeIn ?? clip.fadeIn ?? 0;
        const fadeOut = region?.fadeOut ?? clip.fadeOut ?? 0;
        plan.push({
          path: audioPath,
          kind: clip.type === 'audio' ? 'audio' : 'video',
          label: `${track.name} / ${clip.name}`,
          delaySeconds: (overlapStart + offsetFrames - startFrame) / fps,
          sourceStartSeconds: sourceOffset / fps,
          durationSeconds: (overlapEnd - overlapStart) / fps,
          gain: trackSilenced ? 0 : gain,
          fadeInStart: 0,
          fadeInDuration: Math.max(0, fadeIn / fps - (overlapStart - clip.start) / fps),
          fadeOutStart: Math.max(0, clip.duration / fps - fadeOut / fps - (overlapStart - clip.start) / fps),
          fadeOutDuration: Math.min(fadeOut / fps, (overlapEnd - overlapStart) / fps),
        });
      }
    }
  };
  addTracks(project.tracks, startFrame, endFrame, 0, 1, false);
  return plan;
}

function sourceAlignment(project: Project, clip: { sourceId: string }): string {
  const source = project.sources.find((item) => item.id === clip.sourceId);
  return source && 'alignment' in source ? source.alignment : 'automatic';
}

function directVideoPlan(project: Project, startFrame: number, endFrame: number, options: ExportOptions) {
  if (project.reviewSequence?.length) return null;
  if (options.format !== 'mov' || (options.burnIn && options.burnIn !== 'none')) return null;
  if ((window as unknown as { __PT_DISABLE_DIRECT?: boolean }).__PT_DISABLE_DIRECT) return null;
  if (project.montage || (project.annotations && project.annotations.length)) return null;
  const crop = cropSize(project);
  if (crop.width <= 0 || crop.height <= 0) return null;
  const pc = project.crop;
  if (pc && (pc.left || pc.top || pc.right || pc.bottom)) return null;
  const videoTracks = project.tracks.filter((track) => track.type === 'video');
  const nonEmpty = videoTracks.filter((track) => track.clips.length);
  if (nonEmpty.length !== 1 || nonEmpty[0].clips.length !== 1) return null;
  if (project.tracks.some((track) => track.type === 'audio' && track.clips.length)) return null;
  const track = nonEmpty[0];
  const clip = track.clips[0];
  if (clip.type !== 'video' || clip.disabled) return null;
  if (clip.start > startFrame || clip.start + clip.duration < endFrame) return null;
  if (clip.transitionIn || clip.fadeIn || clip.fadeOut) return null;
  if (clip.keyframes && clip.keyframes.length) return null;
  if (clip.opacity !== 1 || (clip.crop && (clip.crop.left || clip.crop.top || clip.crop.right || clip.crop.bottom)))
    return null;
  const transform = clip.transform;
  if (
    transform &&
    (transform.scale !== 1 || transform.x || transform.y || transform.rotation || transform.flipX || transform.flipY)
  )
    return null;
  // 超级键必须逐帧色键合成，不能走 FFmpeg 单视频直通（否则会丢抠像）。
  if (clip.chromaKey && clip.chromaKey.enabled) return null;
  if (clip.reverse || clip.freezeFrame) return null;
  if ((clip.alignment || sourceAlignment(project, clip)) !== 'automatic') return null;
  if (track.muted || track.solo) return null;
  if ((track.volume ?? 100) !== 100) return null;
  if ((options.masterVolume ?? 100) !== 100 || options.muted) return null;
  const source = project.sources.find((item) => item.id === clip.sourceId);
  if (!source || source.type !== 'video' || !source.path) return null;
  if (source.audioDetached && options.includeAudio !== false) return null;
  const fps = project.fpsValue || 24;
  const startSeconds = Math.max(0, (clip.inFrame + (startFrame - clip.start)) / fps);
  const durationSeconds = Math.max(0.001, (endFrame - startFrame) / fps);
  return {
    source: source.path,
    startSeconds,
    durationSeconds,
    width: crop.width,
    height: crop.height,
    fpsValue: fps,
    crf: options.crf,
    preset: options.preset,
    includeAudio: options.includeAudio !== false,
    volume: 1,
  };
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

async function exportWithWebCodecs(
  compositor: Compositor,
  options: ExportOptions,
  total: number,
  crop: { width: number; height: number },
  audioPlan: unknown[],
): Promise<ExportResult> {
  const { project, startFrame, outputPath, onProgress, signal } = options;
  // H.264 4:2:0 要求偶数尺寸；奇数时向下取偶，由离屏画布一次性缩放补齐。
  const width = Math.max(2, crop.width - (crop.width % 2));
  const height = Math.max(2, crop.height - (crop.height % 2));
  onProgress(0, total, '正在启动 WebCodecs 硬编管线…');
  const begin = await window.api!.p1.beginStreamExport({
    width,
    height,
    fps: project.fps,
    fpsValue: project.fpsValue,
    totalFrames: total,
    outputPath,
    name: project.name,
    includeAudio: options.includeAudio !== false,
    audioPlan,
    pipeline: 'h264',
    projectSummary: projectSummary(project, startFrame, startFrame + total),
  });
  const jobId = begin.jobId;
  try {
    const encoder = new H264StreamEncoder({
      width,
      height,
      fps: project.fpsValue,
      quantizer: Math.max(1, Math.min(51, Number(options.crf) || 18)),
      onChunk: async (bytes) => {
        await window.api!.p1.writeStreamChunk(jobId, bytes);
      },
    });
    await encoder.start();
    const sequential =
      options.sequential !== false ? new SequentialFrameProvider(project, startFrame, startFrame + total) : null;
    if (sequential) compositor.exportFrameProvider = (clip, frame) => sequential.frameAt(clip, frame);
    for (let i = 0; i < total; i++) {
      if (signal.cancelled) throw new Error('已取消导出');
      const frame = startFrame + i;
      onProgress(i, total, `正在合成 ${i + 1} / ${total} 帧（WebCodecs 硬编）`);
      const canvas = await compositor.exportedCanvas(
        project,
        frame,
        i + 1,
        burnInText(project, frame, options.burnIn),
        options.includeAnnotations !== false,
      );
      await encoder.pushFrame(canvas);
    }
    if (sequential) {
      compositor.exportFrameProvider = null;
      await sequential.close();
    }
    const stats = await encoder.finish();
    onProgress(total, total, '正在封装并混音…');
    const raw = await window.api!.p1.finishStreamExport(jobId, total, { seekMisses: compositor.exportSeekMisses });
    const result = raw as {
      outputPath: string;
      frames: number;
      validation?: ExportValidation;
      elapsedSeconds?: number;
    };
    return {
      outputPath: result.outputPath,
      frames: result.frames,
      validation: result.validation,
      encoder: `webcodecs-${stats.encoder}`,
    };
  } catch (error) {
    await window.api!.p1.cancelStreamExport(jobId).catch(() => undefined);
    throw error;
  }
}

export async function exportTimeline(compositor: Compositor, options: ExportOptions): Promise<ExportResult> {
  if (options.project.reviewSequence?.length) {
    return exportReviewSequence(compositor, options);
  }
  const { project, startFrame, endFrame, format, outputPath, onProgress, signal } = options;
  const total = Math.max(1, endFrame - startFrame);
  const crop = cropSize(project);
  const sequenceFormat = format === 'png' || format === 'exr' || format === 'tiff';
  const naming = normalizeSequenceNaming(options.pngNaming);
  const sequenceLayout = options.sequenceLayout === 'subfolder' ? 'subfolder' : 'direct';
  const names = sequenceFormat && naming === 'original' ? pngFrameNames(project, startFrame, endFrame) : undefined;
  const base = sequenceFormat ? sequenceExportBase(project, startFrame) : undefined;
  const audioPlan =
    sequenceFormat || options.includeAudio === false
      ? []
      : buildAudioPlan(project, startFrame, endFrame, options.masterVolume ?? 100, options.muted ?? false);
  const streaming = format === 'mov';
  const direct = streaming ? directVideoPlan(project, startFrame, endFrame, options) : null;
  if (direct) {
    onProgress(0, total, '正在直接编码视频（无需逐帧渲染）…');
    const result = await window.api!.p1.directVideoExport({ ...direct, outputPath });
    onProgress(total, total, '编码完成');
    return { outputPath: result.outputPath, frames: result.frames };
  }
  const wantsWebCodecs = streaming && options.pipeline !== 'jpeg' && webCodecsAvailable();
  if (wantsWebCodecs) {
    try {
      return await exportWithWebCodecs(compositor, options, total, crop, audioPlan);
    } catch (error) {
      if (!(error instanceof WebCodecsUnavailableError)) throw error;
      onProgress(0, total, 'WebCodecs 不可用，回退经典管线…');
    }
  }
  const begin = streaming
    ? await window.api!.p1.beginStreamExport({
        width: crop.width,
        height: crop.height,
        fps: project.fps,
        fpsValue: project.fpsValue,
        totalFrames: total,
        outputPath,
        name: project.name,
        crf: options.crf,
        preset: options.preset,
        includeAudio: options.includeAudio !== false,
        audioPlan,
        projectSummary: projectSummary(project, startFrame, startFrame + total),
      })
    : await window.api!.p1.beginExport({
        format,
        width: crop.width,
        height: crop.height,
        fps: project.fps,
        fpsValue: project.fpsValue,
        outputPath,
        name: project.name,
        crf: options.crf,
        preset: options.preset,
        codec: format === 'prores' ? 'prores' : format === 'dnxhr' ? 'dnxhr' : 'h264',
        proresProfile: options.proresProfile,
        includeAudio: !sequenceFormat && options.includeAudio !== false,
        names,
        base,
        totalFrames: total,
        sequenceNaming: sequenceFormat ? naming : undefined,
        sequenceLayout: sequenceFormat ? sequenceLayout : undefined,
        sequenceCsv: sequenceFormat ? options.sequenceCsv === true : undefined,
        folderStamp: sequenceFormat ? options.sequenceFolderStamp : undefined,
        audioPlan,
      });
  const jobId = begin.jobId;
  try {
    for (let i = 0; i < total; i++) {
      if (signal.cancelled) throw new Error('已取消导出');
      const frame = startFrame + i;
      onProgress(i, total, `正在渲染 ${i + 1} / ${total} 帧`);
      const frameOptions: PngExportOptions = streaming
        ? { format: 'jpeg', quality: 0.92 }
        : {
            alpha: options.pngAlpha,
            depth: format === 'exr' || format === 'tiff' ? 16 : options.pngDepth,
            colorSpace: options.pngColorSpace,
          };
      const blob = await compositor.exportedFrame(
        project,
        frame,
        i + 1,
        burnInText(project, frame, options.burnIn),
        frameOptions,
        options.includeAnnotations !== false,
      );
      const buffer = await blob.arrayBuffer();
      if (streaming) await window.api!.p1.writeStreamFrame(jobId, i + 1, buffer);
      else await window.api!.p1.writeFrame(jobId, i + 1, buffer);
    }
    onProgress(total, total, streaming ? '正在流式编码并封装…' : '正在混音并封装…');
    const raw = streaming
      ? await window.api!.p1.finishStreamExport(jobId, total, { seekMisses: compositor.exportSeekMisses })
      : await window.api!.p1.finishExport(jobId, total);
    const result = raw as { outputPath: string; frames: number; validation?: ExportValidation };
    return { outputPath: result.outputPath, frames: result.frames, validation: result.validation };
  } catch (error) {
    if (streaming) await window.api!.p1.cancelStreamExport(jobId).catch(() => undefined);
    else await window.api!.p1.cancelExport(jobId).catch(() => undefined);
    throw error;
  }
}

function reviewAudioPlan(project: Project, plan: ReviewPlan, masterVolume = 100, muted = false): AudioExportItem[] {
  const fps = Math.max(1, project.fpsValue);
  const result: AudioExportItem[] = [];
  for (const segment of plan.segments) {
    const composite = compositeProjectForSegment(project, segment);
    const source = composite?.project ?? soloProjectForSegment(project, segment);
    const start = composite ? 0 : segment.sourceStart;
    const end = composite ? composite.duration : segment.sourceEnd;
    const part = buildAudioPlan(source, start, end, masterVolume, muted);
    const transitionSeconds = segment.transition ? Math.max(0, segment.transition.duration / fps) : 0;
    const tails: AudioExportItem[] = [];
    if (transitionSeconds > 0.001) {
      const boundary = segment.seqStart / fps;
      for (const item of result) {
        const itemEnd = item.delaySeconds + item.durationSeconds;
        if (Math.abs(itemEnd - boundary) > 0.02 || item.durationSeconds <= 0.001) continue;
        const fade = Math.min(transitionSeconds, item.durationSeconds);
        if (fade <= 0.001) continue;
        // 与画面一致：转场期间重复上一段末尾 N 秒，并与下一段头部等功率交叉。
        tails.push({
          ...item,
          label: `${item.label} / transition tail`,
          delaySeconds: boundary,
          sourceStartSeconds: item.sourceStartSeconds + item.durationSeconds - fade,
          durationSeconds: fade,
          fadeInStart: 0,
          fadeInDuration: 0,
          fadeOutStart: 0,
          fadeOutDuration: fade,
          fadeOutCurve: 'qsin',
        });
      }
    }
    for (const item of part) {
      const next = {
        ...item,
        label: `${segment.name} / ${item.label}`,
        delaySeconds: item.delaySeconds + segment.seqStart / fps,
      };
      if (transitionSeconds > 0.001) {
        const fade = Math.min(transitionSeconds, next.durationSeconds);
        next.fadeInDuration = Math.max(next.fadeInDuration || 0, fade);
        next.fadeInStart = 0;
        next.fadeInCurve = 'qsin';
      }
      result.push(next);
    }
    result.push(...tails);
  }
  return result;
}

/** 审片序列导出：逐序列帧找到段，再以只含该段的工程渲染；播放/导出同源。 */
export async function exportReviewSequence(compositor: Compositor, options: ExportOptions): Promise<ExportResult> {
  const { project, format, outputPath, onProgress, signal } = options;
  const plan = buildReviewPlan(project, true);
  if (!plan.segments.length) throw new Error('审片序列为空，无法导出');
  if (plan.invalid > 0) throw new Error(`审片序列有 ${plan.invalid} 段失效，请先打开审片序列面板重排或删除`);
  const total = plan.duration;
  const crop = cropSize(project);
  const sequenceFormat = format === 'png' || format === 'exr' || format === 'tiff';
  const naming = normalizeSequenceNaming(options.pngNaming);
  const sequenceLayout = options.sequenceLayout === 'subfolder' ? 'subfolder' : 'direct';
  // 审片序列的 base 取首段起点最上层画面素材名；多画面合成段回退工程名。
  const base = sequenceFormat ? reviewSequenceExportBase(project, plan) : undefined;
  const audioPlan =
    sequenceFormat || options.includeAudio === false
      ? []
      : reviewAudioPlan(project, plan, options.masterVolume ?? 100, options.muted ?? false);
  const streaming = format === 'mov';
  const begin = streaming
    ? await window.api!.p1.beginStreamExport({
        width: crop.width,
        height: crop.height,
        fps: project.fps,
        fpsValue: project.fpsValue,
        totalFrames: total,
        outputPath,
        name: project.name,
        crf: options.crf,
        preset: options.preset,
        includeAudio: options.includeAudio !== false,
        audioPlan,
        projectSummary: projectSummary(project, 0, total),
      })
    : await window.api!.p1.beginExport({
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
        includeAudio: !sequenceFormat && options.includeAudio !== false,
        names: undefined,
        base,
        totalFrames: total,
        sequenceNaming: sequenceFormat ? naming : undefined,
        sequenceLayout: sequenceFormat ? sequenceLayout : undefined,
        sequenceCsv: sequenceFormat ? options.sequenceCsv === true : undefined,
        folderStamp: sequenceFormat ? options.sequenceFolderStamp : undefined,
        audioPlan,
      });
  const jobId = begin.jobId;
  try {
    for (let i = 0; i < total; i++) {
      if (signal.cancelled) throw new Error('已取消导出');
      const at = segmentAtSequenceFrame(plan, i);
      if (!at) throw new Error(`审片序列帧映射失败：序列第 ${i + 1} 帧`);
      onProgress(i, total, `审片 ${at.segment.name} ${i + 1} / ${total} 帧`);
      const composite = compositeProjectForSegment(project, at.segment);
      let renderProject = composite?.project ?? soloProjectForSegment(project, at.segment);
      let renderFrame = composite ? at.local : at.sourceFrame;
      if (!composite && at.index > 0 && at.segment.transition) {
        const transition = transitionProjectForSegments(project, plan.segments[at.index - 1], at.segment);
        if (transition && at.local < transition.duration) {
          renderProject = transition.project;
          renderFrame = transition.frame + at.local;
        }
      }
      const frameOptions: PngExportOptions = streaming
        ? { format: 'jpeg', quality: 0.92 }
        : {
            alpha: options.pngAlpha,
            depth: format === 'exr' || format === 'tiff' ? 16 : options.pngDepth,
            colorSpace: options.pngColorSpace,
          };
      const blob = await compositor.exportedFrame(
        renderProject,
        renderFrame,
        i + 1,
        burnInText(project, i, options.burnIn),
        frameOptions,
        options.includeAnnotations !== false,
      );
      const buffer = await blob.arrayBuffer();
      if (streaming) await window.api!.p1.writeStreamFrame(jobId, i + 1, buffer);
      else await window.api!.p1.writeFrame(jobId, i + 1, buffer);
    }
    onProgress(total, total, streaming ? '正在流式编码并封装审片序列…' : '正在混音并封装审片序列…');
    const raw = streaming
      ? await window.api!.p1.finishStreamExport(jobId, total, { seekMisses: compositor.exportSeekMisses })
      : await window.api!.p1.finishExport(jobId, total);
    const result = raw as { outputPath: string; frames: number; validation?: ExportValidation };
    return { outputPath: result.outputPath, frames: result.frames, validation: result.validation };
  } catch (error) {
    if (streaming) await window.api!.p1.cancelStreamExport(jobId).catch(() => undefined);
    else await window.api!.p1.cancelExport(jobId).catch(() => undefined);
    throw error;
  }
}
