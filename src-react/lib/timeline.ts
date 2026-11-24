import type { Clip, ImageClip, ImageSource, Project, Source, Track, VideoClip } from '../types';

export const VIDEO_TRACK_COUNT = 1;
export const AUDIO_TRACK_COUNT = 0;
export const TRACK_HEIGHT = 56;

export interface ClipFrame {
  assetId: string | null;
  frameNumber: number;
  hold: number;
  missing: boolean;
}

export function findSource(project: Project, sourceId: string): Source | undefined {
  return project.sources.find((source) => source.id === sourceId);
}

export function isImageSource(source: Source | undefined): source is ImageSource {
  return !!source && source.type === 'images';
}

export function imageFrames(source: ImageSource, clip: ImageClip): ClipFrame[] {
  const map = new Map(source.assets.map((asset) => [asset.frameNumber, asset]));
  const frames: ClipFrame[] = [];
  for (let frame = clip.inFrame; frame <= clip.outFrame; frame++) {
    const asset = map.get(frame);
    const hold = asset
      ? Math.max(1, Number(clip.holds[asset.id] || source.defaultHold) || source.defaultHold)
      : Math.max(1, source.defaultHold);
    frames.push({
      assetId: asset ? asset.id : null,
      frameNumber: frame,
      hold,
      missing: !asset,
    });
  }
  return frames;
}

export function imageDuration(source: ImageSource, clip: ImageClip): number {
  return imageFrames(source, clip).reduce((sum, frame) => sum + frame.hold, 0);
}

export function videoDuration(clip: VideoClip): number {
  return Math.max(1, clip.outFrame - clip.inFrame);
}

export function clipDuration(clip: Clip, source: Source | undefined): number {
  if (clip.type === 'video') return videoDuration(clip);
  if (clip.type === 'audio') return Math.max(1, clip.outFrame - clip.inFrame);
  if (clip.type === 'images' && isImageSource(source)) return imageDuration(source, clip);
  return clip.duration;
}

export function clipEnd(clip: Clip): number {
  return clip.start + clip.duration;
}

export function timelineDuration(tracks: Track[]): number {
  let max = 1;
  for (const track of tracks) {
    for (const clip of track.clips) max = Math.max(max, clipEnd(clip));
  }
  return max;
}

export function activeClips(tracks: Track[], frame: number): { track: Track; clip: Clip }[] {
  const result: { track: Track; clip: Clip }[] = [];
  for (let i = tracks.length - 1; i >= 0; i--) {
    const track = tracks[i];
    if (track.type !== 'video' || track.muted) continue;
    for (const clip of track.clips) {
      if (clip.disabled) continue;
      if (frame >= clip.start && frame < clipEnd(clip)) result.push({ track, clip });
    }
  }
  return result;
}

export function imageFrameAt(source: ImageSource, clip: ImageClip, timelineFrame: number): ClipFrame | null {
  const local = timelineFrame - clip.start;
  if (local < 0 || local >= clip.duration) return null;
  const frames = imageFrames(source, clip);
  let offset = 0;
  for (const frame of frames) {
    if (local < offset + frame.hold) return frame;
    offset += frame.hold;
  }
  return null;
}

export function makeTracks(): Track[] {
  const tracks: Track[] = [];
  for (let i = VIDEO_TRACK_COUNT; i >= 1; i--) {
    tracks.push({ id: `video-${i}`, type: 'video', name: `视频 ${i}`, muted: false, volume: 100, clips: [] });
  }
  for (let i = AUDIO_TRACK_COUNT; i >= 1; i--) {
    tracks.push({ id: `audio-${i}`, type: 'audio', name: `音频 ${i}`, muted: false, volume: 100, clips: [] });
  }
  return tracks;
}

export function defaultProject(name = '未命名序列'): Project {
  return {
    version: 1,
    name,
    fps: '24',
    fpsValue: 24,
    width: 1920,
    height: 1080,
    crop: { left: 0, top: 0, right: 0, bottom: 0 },
    tracks: makeTracks(),
    sources: [],
    currentFrame: 0,
    exportRange: null,
    viewportLayout: 1,
    viewports: [null, null, null, null],
    viewportTransforms: [0, 1, 2, 3].map(() => ({ zoom: 1, panX: 0, panY: 0 })),
    markers: [],
    playQueue: [],
    queueEnabled: false,
  };
}

export function cropSize(project: Project): { x: number; y: number; width: number; height: number } {
  const c = project.crop;
  let left = Math.max(0, Math.min(0.95, c.left));
  let right = Math.max(0, Math.min(0.95, c.right));
  let top = Math.max(0, Math.min(0.95, c.top));
  let bottom = Math.max(0, Math.min(0.95, c.bottom));
  if (left + right > 0.98) {
    const scale = 0.98 / (left + right);
    left *= scale;
    right *= scale;
  }
  if (top + bottom > 0.98) {
    const scale = 0.98 / (top + bottom);
    top *= scale;
    bottom *= scale;
  }
  const x = Math.round(project.width * left);
  const y = Math.round(project.height * top);
  const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
  const width = even(project.width * (1 - left - right));
  const height = even(project.height * (1 - top - bottom));
  return { x, y, width, height };
}

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
