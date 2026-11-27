import type { Clip, Project, ReviewSegment, Track } from '../types';

export interface ReviewPlanSegment {
  id: string;
  clipId: string;
  trackId: string;
  name: string;
  in: number;
  out: number;
  length: number;
  /** 序列时间（从 0 开始累计）。 */
  seqStart: number;
  seqEnd: number;
  /** 源时间线范围。 */
  sourceStart: number;
  sourceEnd: number;
  clip: Clip;
  track: Track;
}

export interface ReviewPlan {
  segments: ReviewPlanSegment[];
  duration: number;
  source: 'explicit' | 'queue' | 'timeline';
  invalid: number;
}

type FoundClip = { clip: Clip; track: Track; trackIndex: number };

function findClip(project: Project, clipId: string): FoundClip | null {
  for (let trackIndex = 0; trackIndex < project.tracks.length; trackIndex++) {
    const track = project.tracks[trackIndex];
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { clip, track, trackIndex };
  }
  return null;
}

function visualClips(project: Project): FoundClip[] {
  const result: FoundClip[] = [];
  project.tracks.forEach((track, trackIndex) => {
    if (track.type !== 'video') return;
    for (const clip of track.clips) {
      if (clip.disabled || clip.type === 'audio') continue;
      result.push({ clip, track, trackIndex });
    }
  });
  return result;
}

function timelineClips(project: Project): FoundClip[] {
  return visualClips(project).sort((a, b) => a.clip.start - b.clip.start || a.trackIndex - b.trackIndex);
}

function normalizeSegment(
  project: Project,
  segment: ReviewSegment,
  index: number,
  invalid: { count: number },
): Omit<ReviewPlanSegment, 'seqStart' | 'seqEnd'> | null {
  const found = findClip(project, segment.clipId);
  if (!found || found.clip.type === 'audio' || found.clip.disabled) {
    invalid.count += 1;
    return null;
  }
  const duration = Math.max(1, Math.round(found.clip.duration));
  const start = Number.isFinite(segment.in) ? Math.round(segment.in) : 0;
  const end = Number.isFinite(segment.out) ? Math.round(segment.out) : duration;
  const inPoint = Math.max(0, Math.min(duration - 1, start));
  const outPoint = Math.max(inPoint + 1, Math.min(duration, end));
  if (outPoint <= inPoint) {
    invalid.count += 1;
    return null;
  }
  return {
    id: segment.id || `review-${index}-${found.clip.id}`,
    clipId: found.clip.id,
    trackId: found.track.id,
    name: segment.name ? String(segment.name) : found.clip.name,
    in: inPoint,
    out: outPoint,
    length: outPoint - inPoint,
    sourceStart: found.clip.start + inPoint,
    sourceEnd: found.clip.start + outPoint,
    clip: found.clip,
    track: found.track,
  };
}

/**
 * 审片序列的唯一定义：
 * 1. 显式 reviewSequence；
 * 2. 旧串播队列（仅在 queueEnabled 打开时）；
 * 3. 时间线顺序。
 * 结果只读，seqStart/seqEnd 每次现算，不写回工程。
 */
export function buildReviewPlan(project: Project, legacyQueueEnabled = true): ReviewPlan {
  const invalid = { count: 0 };
  const explicit = Array.isArray(project.reviewSequence) ? project.reviewSequence : [];
  let source: ReviewPlan['source'] = 'explicit';
  let segments: Array<Omit<ReviewPlanSegment, 'seqStart' | 'seqEnd'>> = [];

  if (explicit.length) {
    segments = explicit
      .map((segment, index) => normalizeSegment(project, segment, index, invalid))
      .filter((segment): segment is Omit<ReviewPlanSegment, 'seqStart' | 'seqEnd'> => Boolean(segment));
  } else {
    source = 'queue';
    const queue = legacyQueueEnabled && Array.isArray(project.playQueue) ? project.playQueue : [];
    const byId = new Map(visualClips(project).map((entry) => [entry.clip.id, entry]));
    const ordered = queue.map((id) => byId.get(id)).filter((entry): entry is FoundClip => Boolean(entry));
    if (ordered.length) {
      for (const entry of ordered) {
        segments.push({
          id: `queue-${entry.clip.id}`,
          clipId: entry.clip.id,
          trackId: entry.track.id,
          name: entry.clip.name,
          in: 0,
          out: Math.max(1, Math.round(entry.clip.duration)),
          length: Math.max(1, Math.round(entry.clip.duration)),
          sourceStart: entry.clip.start,
          sourceEnd: entry.clip.start + Math.max(1, Math.round(entry.clip.duration)),
          clip: entry.clip,
          track: entry.track,
        });
      }
    } else {
      source = 'timeline';
      for (const entry of timelineClips(project)) {
        const length = Math.max(1, Math.round(entry.clip.duration));
        segments.push({
          id: `timeline-${entry.clip.id}`,
          clipId: entry.clip.id,
          trackId: entry.track.id,
          name: entry.clip.name,
          in: 0,
          out: length,
          length,
          sourceStart: entry.clip.start,
          sourceEnd: entry.clip.start + length,
          clip: entry.clip,
          track: entry.track,
        });
      }
    }
  }

  let cursor = 0;
  const planSegments = segments.map((segment) => {
    const seqStart = cursor;
    cursor += segment.length;
    return { ...segment, seqStart, seqEnd: cursor };
  });
  return { segments: planSegments, duration: cursor, source, invalid: invalid.count };
}

export function segmentAtSourceFrame(plan: ReviewPlan, frame: number): { segment: ReviewPlanSegment; index: number; local: number; seqFrame: number } | null {
  for (let index = 0; index < plan.segments.length; index += 1) {
    const segment = plan.segments[index];
    if (frame >= segment.sourceStart && frame < segment.sourceEnd) {
      const local = frame - segment.sourceStart;
      return { segment, index, local, seqFrame: segment.seqStart + local };
    }
  }
  return null;
}

export function segmentAtSequenceFrame(plan: ReviewPlan, frame: number): { segment: ReviewPlanSegment; local: number; sourceFrame: number } | null {
  for (const segment of plan.segments) {
    if (frame >= segment.seqStart && frame < segment.seqEnd) {
      const local = frame - segment.seqStart;
      return { segment, local, sourceFrame: segment.sourceStart + local };
    }
  }
  return null;
}

/** 只保留当前段片段；用于审片预览，保证预览与导出同源。 */
export function soloProjectForSegment(project: Project, segment: ReviewPlanSegment): Project {
  const clip: Clip = { ...segment.clip, disabled: false };
  const track: Track = { ...segment.track, muted: false, clips: [clip] };
  return {
    ...project,
    tracks: [track],
    montage: undefined,
    reviewSequence: undefined,
    playQueue: undefined,
    queueEnabled: false,
    currentFrame: segment.sourceStart,
  };
}
