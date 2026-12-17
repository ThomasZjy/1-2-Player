import type {
  Clip,
  Project,
  ReviewComposite,
  ReviewCompositeCell,
  ReviewSegment,
  ReviewTransition,
  Track,
} from '../types';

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
  transition?: ReviewTransition;
  composite?: ReviewComposite;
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
  if (segment.composite) {
    const rawLayout = segment.composite.layout;
    const layout =
      rawLayout === 'v2' ? 'v2' : rawLayout === 'grid2x2' ? 'grid2x2' : rawLayout === 'grid3x3' ? 'grid3x3' : 'h2';
    const cells: ReviewCompositeCell[] = [];
    for (const raw of segment.composite.cells || []) {
      const cellFound = findClip(project, raw.clipId);
      if (!cellFound || cellFound.clip.type === 'audio' || cellFound.clip.disabled) continue;
      const duration = Math.max(1, Math.round(cellFound.clip.duration));
      const inPoint = Math.max(0, Math.min(duration - 1, Math.round(raw.in || 0)));
      const outPoint = Math.max(inPoint + 1, Math.min(duration, Math.round(raw.out || duration)));
      cells.push({
        id: raw.id || `cell-${cells.length}`,
        clipId: cellFound.clip.id,
        in: inPoint,
        out: outPoint,
        name: raw.name || cellFound.clip.name,
        scale: raw.scale,
        x: raw.x,
        y: raw.y,
        volume: raw.volume,
        fadeIn: raw.fadeIn,
        fadeOut: raw.fadeOut,
      });
    }
    if (cells.length < (layout === 'grid3x3' ? 9 : layout === 'grid2x2' ? 4 : 2)) {
      invalid.count += 1;
      return null;
    }
    const first = findClip(project, cells[0].clipId);
    if (!first) {
      invalid.count += 1;
      return null;
    }
    const length = Math.max(1, ...cells.map((cell) => cell.out - cell.in));
    return {
      id: segment.id || `review-${index}-${first.clip.id}`,
      clipId: first.clip.id,
      trackId: first.track.id,
      name: segment.name ? String(segment.name) : `分屏 · ${cells.map((cell) => cell.name).join(' / ')}`,
      in: 0,
      out: length,
      length,
      sourceStart: first.clip.start,
      sourceEnd: first.clip.start + length,
      clip: first.clip,
      track: first.track,
      composite: { layout, cells },
    };
  }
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
  const transition =
    segment.transition &&
    ['dissolve', 'black', 'slideLeft', 'slideRight', 'wipeLeft', 'white'].includes(segment.transition.type)
      ? {
          type: segment.transition.type,
          duration: Math.max(2, Math.min(120, Math.round(segment.transition.duration || 12), outPoint - inPoint)),
        }
      : undefined;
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
    transition,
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
  for (let i = 1; i < planSegments.length; i += 1) {
    if (planSegments[i].composite || planSegments[i - 1].composite) planSegments[i].transition = undefined;
  }
  return { segments: planSegments, duration: cursor, source, invalid: invalid.count };
}

export function segmentAtSourceFrame(
  plan: ReviewPlan,
  frame: number,
): { segment: ReviewPlanSegment; index: number; local: number; seqFrame: number } | null {
  for (let index = 0; index < plan.segments.length; index += 1) {
    const segment = plan.segments[index];
    if (frame >= segment.sourceStart && frame < segment.sourceEnd) {
      const local = frame - segment.sourceStart;
      return { segment, index, local, seqFrame: segment.seqStart + local };
    }
  }
  return null;
}

export function segmentAtSequenceFrame(
  plan: ReviewPlan,
  frame: number,
): { segment: ReviewPlanSegment; index: number; local: number; sourceFrame: number } | null {
  for (let index = 0; index < plan.segments.length; index += 1) {
    const segment = plan.segments[index];
    if (frame >= segment.seqStart && frame < segment.seqEnd) {
      const local = frame - segment.seqStart;
      return { segment, index, local, sourceFrame: segment.sourceStart + local };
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

/** 把分屏复合段展开成多条轨道：每格一段，用 clip transform 摆到左/右或上/下。 */
export function compositeProjectForSegment(
  project: Project,
  segment: ReviewPlanSegment,
): { project: Project; frame: number; duration: number } | null {
  if (!segment.composite) return null;
  const cells = segment.composite.cells;
  const duration = Math.max(1, ...cells.map((cell) => cell.out - cell.in));
  const tracks: Track[] = [];
  const seenClips = new Set<string>();
  cells.forEach((cell, index) => {
    const found = findClip(project, cell.clipId);
    if (!found) return;
    const layout = segment.composite!.layout;
    const positions: Array<[number, number]> =
      layout === 'h2'
        ? [
            [-25, 0],
            [25, 0],
          ]
        : layout === 'v2'
          ? [
              [0, -25],
              [0, 25],
            ]
          : layout === 'grid3x3'
            ? [
                [-33.3333, -33.3333],
                [0, -33.3333],
                [33.3333, -33.3333],
                [-33.3333, 0],
                [0, 0],
                [33.3333, 0],
                [-33.3333, 33.3333],
                [0, 33.3333],
                [33.3333, 33.3333],
              ]
            : [
                [-25, -25],
                [25, -25],
                [-25, 25],
                [25, 25],
              ];
    const [baseX, baseY] = positions[index] || [0, 0];
    const baseScale = layout === 'grid3x3' ? 1 / 3 : 0.5;
    const scale = baseScale * Math.max(0.05, cell.scale ?? 1);
    const clip: Clip = {
      ...found.clip,
      id: `${found.clip.id}__cell_${index}`,
      start: 0,
      duration: Math.min(duration, cell.out - cell.in),
      inFrame: found.clip.inFrame + cell.in,
      outFrame: found.clip.inFrame + cell.out,
      transitionIn: undefined,
      keyframes: [],
      effectPreset: undefined,
      effectKeyframeIds: undefined,
      transform: {
        ...found.clip.transform,
        scale,
        x: baseX + (cell.x ?? 0),
        y: baseY + (cell.y ?? 0),
      },
    };
    const duplicate = seenClips.has(found.clip.id);
    seenClips.add(found.clip.id);
    tracks.push({
      ...found.track,
      id: `cell-${index}-${found.track.id}`,
      name: cell.name || found.track.name,
      muted: duplicate,
      solo: false,
      volume: Math.max(0, Math.min(200, Math.round(cell.volume ?? 100))),
      clips: [
        {
          ...clip,
          fadeIn: Math.max(0, Math.min(clip.duration, Math.round(cell.fadeIn ?? 0))),
          fadeOut: Math.max(0, Math.min(clip.duration, Math.round(cell.fadeOut ?? 0))),
        },
      ],
    });
  });
  if (tracks.length < 2) return null;
  return {
    project: {
      ...project,
      tracks,
      montage: undefined,
      reviewSequence: undefined,
      playQueue: undefined,
      queueEnabled: false,
      currentFrame: 0,
    },
    frame: 0,
    duration,
  };
}

/** 段间叠化：把上一段尾部与当前段头部放到同一轨，复用现有 clip transitionIn 双绘。 */
export function transitionProjectForSegments(
  project: Project,
  previous: ReviewPlanSegment,
  current: ReviewPlanSegment,
): { project: Project; frame: number; duration: number } | null {
  const transition = current.transition;
  if (!transition) return null;
  const duration = Math.max(1, Math.min(transition.duration, previous.length, current.length));
  if (duration < 2) return null;
  const a: Clip = {
    ...previous.clip,
    id: `${previous.clip.id}__trans_a`,
    start: 0,
    duration: previous.length,
    inFrame: previous.clip.inFrame + previous.in,
    outFrame: previous.clip.inFrame + previous.out,
    transitionIn: undefined,
    keyframes: [],
    effectKeyframeIds: undefined,
    effectPreset: undefined,
  };
  const b: Clip = {
    ...current.clip,
    id: `${current.clip.id}__trans_b`,
    start: previous.length,
    duration: current.length,
    inFrame: current.clip.inFrame + current.in,
    outFrame: current.clip.inFrame + current.out,
    transitionIn: { type: transition.type, duration },
    keyframes: [],
    effectKeyframeIds: undefined,
    effectPreset: undefined,
  };
  const track: Track = { ...current.track, muted: false, clips: [a, b] };
  return {
    project: {
      ...project,
      tracks: [track],
      montage: undefined,
      reviewSequence: undefined,
      playQueue: undefined,
      queueEnabled: false,
    },
    frame: previous.length,
    duration,
  };
}
