import { create } from 'zustand';
import type {
  PsdLayerInput,
  AlignmentMode,
  Annotation,
  AnnotationErasure,
  AnnotationLayer,
  AnnotationPoint,
  AudioClip,
  ChromaKeySettings,
  Clip,
  ClipTransform,
  CropRect,
  EditorMode,
  EffectPreset,
  FbxCamera,
  FbxClip,
  FbxDisplay,
  ImageClip,
  ImageSource,
  Marker,
  Keyframe,
  KeyframeProperty,
  Project,
  ReviewSegment,
  Sequence,
  SequenceClip,
  Source,
  Track,
  TimeDisplay,
  VideoClip,
} from '../types';
import {
  cropSize,
  defaultProject,
  imageDuration,
  imageFrames,
  isImageSource,
  makeId,
  timelineDuration,
} from '../lib/timeline';
import { buildEffectPatch, mirrorFlags, mirrorKey, resetEffectPatch, setMirror, type MirrorAxis } from '../lib/effects';
import { canEditTimeline, canStageMedia } from '../lib/modePermissions';
import { can as canCapability } from '../../shared/capabilities.js';
import { isVisualSource, sortSourcesForSequence } from '../lib/importPlacement';
import type { PlacementOptions, PlacementOutcome } from '../lib/importPlacement';
import { collectUsedSourceIds } from '../../shared/sourceUsage.js';
import { normalizeTimeDisplay } from '../../shared/timecode.js';
import { normalizeChromaKey } from '../../shared/chromaKey.js';
import { COMMAND_LIST, COMMANDS, authorizeCommand } from '../lib/commands';
import type { Capability, CommandErrorState, CommandResult, ProjectCommand } from '../lib/commands';

interface HistoryEntry {
  project: Project;
  label: string;
  selectedClipId: string | null;
  /** P2a：写入该条历史的命令所需能力（仅内存）；撤销/重做按条目能力动态授权，缺失的旧条目拒绝。 */
  capability?: Capability;
}

interface HistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** 连续拖拽/连续输入时合并为一次撤销。 */
  lastKey: string | null;
  lastTime: number;
}

interface ScopeEntry {
  clipId: string;
  sequenceId: string;
  /** 在本级时间线里的起点。 */
  start: number;
  /** 集合素材入点。 */
  inFrame: number;
  /** 该级时间线第 0 帧对应的根工程帧。 */
  rootStart: number;
}

interface EditorState {
  project: Project;
  scopeClipId: string | null;
  scopeSequenceId: string | null;
  scopeSequenceStart: number;
  scopeInFrame: number;
  scopeFrame: number;
  scopeStack: ScopeEntry[];
  enterSequence: (clipId: string) => void;
  exitSequence: (levels?: number) => void;
  selectedClipId: string | null;
  selectedClipIds: string[];
  selectedTrackId: string;
  playing: boolean;
  playDirection: 'forward' | 'reverse';
  masterVolume: number;
  muted: boolean;
  zoom: number;
  playbackRate: number;
  trackHeight: number;
  cropEditing: boolean;
  clipCropEditing: boolean;
  cropRatio: number | null;
  clipCropRatio: number | null;
  clipboard: Clip | null;
  clipboardCut: boolean;
  history: HistoryState;
  setProject: (project: Project) => void;
  resetProject: () => void;
  setCurrentFrame: (frame: number) => void;
  setPlaying: (playing: boolean) => void;
  setPlayDirection: (direction: 'forward' | 'reverse') => void;
  setMasterVolume: (volume: number) => void;
  toggleAudioMute: () => void;
  setZoom: (zoom: number) => void;
  setPlaybackRate: (rate: number) => void;
  setTrackHeight: (height: number) => void;
  setTrackHeightOf: (trackId: string, height: number | null) => void;
  resetTrackHeights: () => void;
  setCropEditing: (editing: boolean) => void;
  setClipCropEditing: (editing: boolean) => void;
  setCropRatio: (ratio: number | null) => void;
  setClipCropRatio: (ratio: number | null) => void;
  copyClip: (clipId: string) => void;
  cutClip: (clipId: string) => void;
  pasteClip: (trackId?: string, start?: number) => void;
  toggleClipDisabled: (clipId: string) => void;
  setClipBlend: (clipId: string, mode: import('../types').BlendMode) => void;
  setClipReverse: (clipId: string, reverse: boolean) => void;
  setClipFreeze: (clipId: string, freeze: boolean, atFrame?: number) => void;
  setClipFbx: (clipId: string, patch: { actionName?: string; camera?: FbxCamera; display?: FbxDisplay }) => void;
  replaceClipSource: (clipId: string, sourceId: string) => void;
  setViewportLayout: (layout: 1 | 2 | 4) => void;
  setViewportClip: (index: number, clipId: string | null) => void;
  setViewportTransform: (index: number, patch: { zoom?: number; panX?: number; panY?: number }) => void;
  swapViewportClips: (a: number, b: number) => void;
  setMontage: (preset: import('../types').MontagePreset | null) => void;
  setMontageSlot: (index: number, clipId: string | null) => void;
  setMontageBox: (index: number, box: { x: number; y: number; w: number; h: number } | null) => void;
  setMontageConfig: (montage: import('../types').Montage | null) => void;
  addAnnotation: (annotation: Omit<import('../types').Annotation, 'id'>) => string;
  updateAnnotation: (id: string, patch: Partial<Omit<import('../types').Annotation, 'id'>>) => void;
  removeAnnotation: (id: string) => void;
  clearAnnotations: () => void;
  clearAnnotationsAtFrame: (frame: number) => void;
  eraseAnnotations: (frame: number, layer: AnnotationLayer, points: AnnotationPoint[], width: number) => void;
  setAnnotationView: (patch: Partial<import('../types').AnnotationView>) => void;
  undoAnnotationAtFrame: (frame: number, layer?: import('../types').AnnotationLayer) => void;
  /** 把选中的片段合并成一条嵌套序列，并用一个序列片段替换它们（最多两层）。 */
  nestClips: (clipIds: string[], name?: string) => string | null;
  createMontageCollection: (clipIds: string[]) => string | null;
  dissolveNestedSequence: (clipId: string) => boolean;
  /** 在二级集合编辑器里更新某条 sequence 的轨道；coalesceKey 用于拖动时合并撤销历史。 */
  updateSequence: (sequenceId: string, updater: (sequence: Sequence) => Sequence, coalesceKey?: string) => void;
  loopPlayback: boolean;
  toggleLoop: () => void;
  /** 串播队列：按播放顺序排列的片段 id；为空时按时间线位置自动排列。 */
  playQueue: string[];
  queueEnabled: boolean;
  setPlayQueue: (clipIds: string[]) => void;
  /** 审片序列；null 清除并回退到串播/时间线。 */
  setReviewSequence: (segments: import('../types').ReviewSegment[] | null) => void;
  /** T13：把刚导入的一批素材按用户选择的摆放方式入库/入轨；一次操作只记一步撤销。 */
  placeImportedSources: (sources: Source[], options: PlacementOptions) => PlacementOutcome;
  toggleQueueEnabled: () => void;
  stepImage: (direction: number) => void;
  setFps: (fps: string) => void;
  addSource: (source: Source) => void;
  importPsdLayers: (layers: PsdLayerInput[], projectName: string) => void;
  updateSource: (sourceId: string, patch: Partial<Source>) => void;
  setSourceAlignment: (sourceId: string, alignment: AlignmentMode) => void;
  addClip: (
    sourceId: string,
    trackId?: string,
    start?: number,
    range?: { duration: number; inFrame: number },
  ) => string | null;
  removeSource: (sourceId: string) => boolean;
  cleanupUnusedSources: () => number;
  removeClip: (clipId: string) => void;
  selectClip: (clipId: string | null, options?: { additive?: boolean; toggle?: boolean }) => void;
  setSelectedClips: (clipIds: string[]) => void;
  selectAllClips: () => void;
  invertClipSelection: () => void;
  clearClipSelection: () => void;
  setClipsDuration: (clipIds: string[], duration: number) => void;
  editorMode: EditorMode;
  setEditorMode: (mode: EditorMode) => void;
  applyClipEffect: (clipId: string, preset: EffectPreset, strength: number) => void;
  applyTrackEffect: (trackId: string, preset: EffectPreset, strength: number) => void;
  applyTrackAudioFade: (trackId: string, fadeIn: number, fadeOut: number) => void;
  resetClipEffect: (clipId: string) => void;
  timeDisplay: TimeDisplay;
  setTimeDisplay: (mode: TimeDisplay) => void;
  selectTrack: (trackId: string) => void;
  toggleMute: (trackId: string) => void;
  toggleSolo: (trackId: string) => void;
  setTrackVolume: (trackId: string, volume: number) => void;
  addTrack: (type: 'video' | 'audio') => void;
  removeTrack: (trackId: string) => boolean;
  moveClip: (clipId: string, trackId: string, start: number) => void;
  moveClips: (moves: { clipId: string; trackId: string; start: number }[]) => void;
  trimClip: (clipId: string, edge: 'left' | 'right', deltaFrames: number) => void;
  splitClip: (clipId: string, frame: number) => void;
  setHolds: (clipId: string, assetId: string, hold: number) => void;
  setHoldsBulk: (clipId: string, entries: { assetId: string; hold: number }[]) => void;
  setClipOpacity: (clipId: string, opacity: number) => void;
  setClipTransform: (clipId: string, patch: Partial<ClipTransform>) => void;
  /** 切换单个片段（非音频）的水平/垂直镜像；围绕画面中心。 */
  toggleClipMirror: (clipId: string, axis: MirrorAxis) => void;
  /** 切换整轨所有非音频片段的镜像：已全部开启则全关，否则全开。 */
  toggleTrackMirror: (trackId: string, axis: MirrorAxis) => void;
  /** 设置/清除单个画面片段的超级键（色键抠像）；null 表示清除。 */
  setClipChromaKey: (clipId: string, key: ChromaKeySettings | null) => void;
  /** 设置/清除整轨所有非音频片段的超级键；null 表示清除。 */
  applyTrackChromaKey: (trackId: string, key: ChromaKeySettings | null) => void;
  keyframeClip: (clipId: string, frame: number, properties?: KeyframeProperty[]) => void;
  toggleKeyframe: (clipId: string, frame: number, properties?: KeyframeProperty[]) => void;
  pasteKeyframe: (clipId: string, frame: number, source: Keyframe) => void;
  updateKeyframe: (clipId: string, keyframeId: string, patch: Partial<Keyframe>) => void;
  removeKeyframe: (clipId: string, keyframeId: string) => void;
  setCrop: (crop: Partial<CropRect>) => void;
  setClipCrop: (clipId: string, crop: Partial<CropRect>) => void;
  setClipTransition: (clipId: string, transition: import('../types').TransitionIn | null) => void;
  setClipFade: (clipId: string, patch: { fadeIn?: number; fadeOut?: number }) => void;
  setClipAlignment: (clipId: string, alignment: AlignmentMode | null) => void;
  linkClips: (clipIds: string[]) => void;
  unlinkClip: (clipId: string) => void;
  addMarker: (note?: string, color?: string) => string;
  updateMarker: (markerId: string, patch: { frame?: number; note?: string; color?: string }) => void;
  removeMarker: (markerId: string) => void;
  resetClipCrop: (clipId: string) => void;
  setProjectSize: (width: number, height: number) => void;
  setExportRange: (range: { start: number; end: number } | null) => void;
  setName: (name: string) => void;
  endInteraction: () => void;
  undo: () => void;
  redo: () => void;
  totalDuration: () => number;
  /** P2a：统一命令入口；每个写 Project 的命令都在 shared/commands.js 声明能力并经此处校验。 */
  executeCommand: <T = unknown>(command: ProjectCommand) => CommandResult<T>;
  /** P2a：最近一次命令失败（含中文原因与递增 seq）；仅内存 UI 状态，不持久化。 */
  commandError: CommandErrorState | null;
}

const HISTORY_LIMIT = 80;
const COALESCE_MS = 900;

function zeroCrop(): CropRect {
  return { left: 0, top: 0, right: 0, bottom: 0 };
}

function clampCrop(crop: CropRect): CropRect {
  const edge = (value: number) => Math.max(0, Math.min(0.95, Number(value) || 0));
  let left = edge(crop.left);
  let top = edge(crop.top);
  let right = edge(crop.right);
  let bottom = edge(crop.bottom);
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
  return { left, top, right, bottom };
}

/** 从旧版本 localStorage 读取串播队列（工程里没有时兜底）。 */
function splitReviewSequence(project: Project, clipId: string, rightClipId: string, local: number): Project {
  if (!project.reviewSequence?.length) return project;
  const next: ReviewSegment[] = [];
  for (const segment of project.reviewSequence) {
    if (segment.clipId !== clipId) {
      next.push(segment);
      continue;
    }
    if (segment.out <= local) {
      next.push(segment);
      continue;
    }
    if (segment.in >= local) {
      next.push({ ...segment, clipId: rightClipId, in: segment.in - local, out: segment.out - local });
      continue;
    }
    next.push({ ...segment, out: local });
    next.push({ ...segment, id: makeId('seg'), clipId: rightClipId, in: 0, out: segment.out - local });
  }
  return { ...project, reviewSequence: next };
}

function storedQueue(): string[] {
  try {
    const raw = window.localStorage.getItem('p12.playQueue');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** 兼容旧会话：补齐 clip.crop / transform / keyframes、source.alignment 等字段。 */
export function normalizeProject(project: Project): Project {
  const crop = clampCrop(project.crop || zeroCrop());
  const seen = new Set<string>();
  const tracks = (project.tracks || []).map((track) => ({
    ...track,
    muted: !!track.muted,
    volume: typeof track.volume === 'number' ? Math.max(0, Math.min(200, track.volume)) : 100,
    clips: (track.clips || [])
      .filter((clip) => {
        if (seen.has(clip.id)) return false;
        seen.add(clip.id);
        return true;
      })
      .map((clip) => {
        const transform = clip.transform || { scale: 1, x: 0, y: 0 };
        const keyframes = (clip.keyframes || [])
          .filter((keyframe) => Number.isFinite(keyframe.frame))
          .map((keyframe) => ({
            ...keyframe,
            opacity: keyframe.opacity == null ? undefined : Math.max(0, Math.min(1, keyframe.opacity)),
            scale: keyframe.scale == null ? undefined : Math.max(0.01, keyframe.scale),
            x: keyframe.x == null ? undefined : keyframe.x,
            y: keyframe.y == null ? undefined : keyframe.y,
            rotation: keyframe.rotation == null ? undefined : Number(keyframe.rotation) || 0,
            easing: keyframe.easing || 'linear',
          }))
          .sort((a, b) => a.frame - b.frame);
        return {
          ...clip,
          opacity: typeof clip.opacity === 'number' ? clip.opacity : 1,
          crop: clampCrop(clip.crop || zeroCrop()),
          transform: {
            scale: Math.max(0.01, Number(transform.scale) || 1),
            x: Number(transform.x) || 0,
            y: Number(transform.y) || 0,
            rotation: Number(transform.rotation) || 0,
            ...mirrorFlags(transform as ClipTransform),
          },
          disabled: !!clip.disabled,
          blendMode: clip.blendMode || 'normal',
          chromaKey: normalizeChromaKey(clip.chromaKey) || undefined,
          reverse: !!clip.reverse,
          freezeFrame: !!clip.freezeFrame,
          freezeAt: clip.type === 'video' && clip.freezeAt != null ? Number(clip.freezeAt) : undefined,
          keyframes,
          holds: clip.type === 'images' ? { ...(clip.holds || {}) } : undefined,
        };
      }) as Clip[],
  }));
  return {
    ...project,
    version: 1,
    width: Math.max(64, Math.round(project.width || 1920)),
    height: Math.max(64, Math.round(project.height || 1080)),
    crop,
    tracks,
    sources: (project.sources || []).map((source) =>
      source.type === 'audio' ? source : { ...source, alignment: source.alignment || 'automatic' },
    ),
    sequences: (project.sequences || []).map((sequence) => ({
      ...sequence,
      tracks: (sequence.tracks || []).map((track) => ({ ...track, clips: track.clips || [] })),
    })),
    currentFrame: Math.max(0, Math.round(project.currentFrame || 0)),
    exportRange: project.exportRange || null,
    markers: (project.markers || [])
      .filter((marker) => marker && Number.isFinite(marker.frame))
      .map((marker) => ({
        id: String(marker.id || makeId('marker')),
        frame: Math.max(0, Math.round(marker.frame)),
        note: String(marker.note || ''),
        color: /^#[0-9a-fA-F]{6}$/.test(marker.color || '') ? marker.color : '#f0c27d',
      }))
      .sort((a, b) => a.frame - b.frame),
    reviewSequence: Array.isArray(project.reviewSequence)
      ? project.reviewSequence
          .filter((segment) => segment && typeof segment.clipId === 'string' && typeof segment.trackId === 'string')
          .map((segment, index) => ({
            id: String(segment.id || makeId('review')),
            clipId: segment.clipId,
            trackId: segment.trackId,
            in: Math.max(0, Math.round(Number(segment.in) || 0)),
            out: Math.max(0, Math.round(Number(segment.out) || 0)),
            name: segment.name ? String(segment.name) : undefined,
            transition:
              segment.transition &&
              ['dissolve', 'black', 'slideLeft', 'slideRight', 'wipeLeft', 'white'].includes(segment.transition.type)
                ? {
                    type: segment.transition.type,
                    duration: Math.max(1, Math.round(Number(segment.transition.duration) || 12)),
                  }
                : undefined,
            composite:
              segment.composite &&
              (segment.composite.layout === 'h2' ||
                segment.composite.layout === 'v2' ||
                segment.composite.layout === 'grid2x2' ||
                segment.composite.layout === 'grid3x3') &&
              Array.isArray(segment.composite.cells) &&
              segment.composite.cells.length >=
                (segment.composite.layout === 'grid3x3' ? 9 : segment.composite.layout === 'grid2x2' ? 4 : 2)
                ? {
                    layout: segment.composite.layout,
                    cells: segment.composite.cells
                      .filter((cell) => cell && typeof cell.clipId === 'string')
                      .map((cell, cellIndex) => ({
                        id: String(cell.id || `cell-${cellIndex}`),
                        clipId: cell.clipId,
                        in: Math.max(0, Math.round(Number(cell.in) || 0)),
                        out: Math.max(1, Math.round(Number(cell.out) || 1)),
                        name: cell.name ? String(cell.name) : undefined,
                        scale: Number(cell.scale) || undefined,
                        x: Number(cell.x) || undefined,
                        y: Number(cell.y) || undefined,
                        volume: Number.isFinite(Number(cell.volume))
                          ? Math.max(0, Math.min(200, Math.round(Number(cell.volume))))
                          : undefined,
                        fadeIn: Number.isFinite(Number(cell.fadeIn))
                          ? Math.max(0, Math.round(Number(cell.fadeIn)))
                          : undefined,
                        fadeOut: Number.isFinite(Number(cell.fadeOut))
                          ? Math.max(0, Math.round(Number(cell.fadeOut)))
                          : undefined,
                      })),
                  }
                : undefined,
          }))
      : undefined,
    annotationView: {
      onion: !!project.annotationView?.onion,
      onionCount: Math.max(1, Math.min(12, Math.round(Number(project.annotationView?.onionCount) || 2))),
    },
    annotations: (project.annotations || [])
      .filter((item) => item && Array.isArray(item.points) && item.points.length > 0)
      .map((item) => ({
        id: String(item.id || makeId('anno')),
        tool: (['pen', 'line', 'arrow', 'rect', 'ellipse'].includes(item.tool)
          ? item.tool
          : 'pen') as import('../types').AnnotationTool,
        color: /^#[0-9a-fA-F]{6}$/.test(item.color || '') ? item.color : '#ff4d4f',
        width: Math.max(1, Math.min(40, Number(item.width) || 4)),
        frame: Math.max(0, Math.round(item.frame || 0)),
        duration: Math.max(1, Math.round(item.duration || 1)),
        layer: (item.layer === 'background' ? 'background' : 'foreground') as import('../types').AnnotationLayer,
        opacity: Math.max(0, Math.min(100, Math.round(Number(item.opacity ?? 100)))),
        erasures: normalizeAnnotationErasures(item.erasures),
        points: item.points
          .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
          .map((point) => ({ x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) })),
      }))
      .filter((item) => item.points.length > 0)
      .sort((a, b) => a.frame - b.frame),
    montage: project.montage
      ? project.montage.mode
        ? {
            mode: project.montage.mode,
            baseClipId: project.montage.baseClipId || null,
            lines: (project.montage.lines || []).slice(0, 4).map((line) => ({
              id: String(line.id || ''),
              x1: Math.max(0, Math.min(1, Number(line.x1) || 0)),
              y1: Math.max(0, Math.min(1, Number(line.y1) || 0)),
              x2: Math.max(0, Math.min(1, Number(line.x2) || 0)),
              y2: Math.max(0, Math.min(1, Number(line.y2) || 0)),
            })),
            regions: (project.montage.regions || []).map((region) => ({
              id: String(region.id || ''),
              clipId: region.clipId || null,
              anchor: {
                x: Math.max(0, Math.min(1, Number(region.anchor?.x) || 0.5)),
                y: Math.max(0, Math.min(1, Number(region.anchor?.y) || 0.5)),
              },
            })),
            pip: project.montage.pip
              ? {
                  clipId: project.montage.pip.clipId || null,
                  x: Math.max(0, Math.min(1, Number(project.montage.pip.x) || 0)),
                  y: Math.max(0, Math.min(1, Number(project.montage.pip.y) || 0)),
                  w: Math.max(0.05, Math.min(1, Number(project.montage.pip.w) || 0.28)),
                  h: Math.max(0.05, Math.min(1, Number(project.montage.pip.h) || 0.28)),
                  radius: Math.max(0, Math.min(64, Number(project.montage.pip.radius) || 0)),
                  border: project.montage.pip.border !== false,
                  shadow: project.montage.pip.shadow !== false,
                }
              : undefined,
          }
        : {
            ...project.montage,
            boxes: project.montage.boxes?.map((box) =>
              box
                ? {
                    x: Math.max(0, Math.min(1, Number(box.x) || 0)),
                    y: Math.max(0, Math.min(1, Number(box.y) || 0)),
                    w: Math.max(0.04, Math.min(1, Number(box.w) || 1)),
                    h: Math.max(0.04, Math.min(1, Number(box.h) || 1)),
                  }
                : null,
            ),
          }
      : undefined,
    viewportLayout: project.viewportLayout === 2 || project.viewportLayout === 4 ? project.viewportLayout : 1,
    viewports: [0, 1, 2, 3].map((index) => project.viewports?.[index] || null),
    viewportTransforms: [0, 1, 2, 3].map((index) => {
      const transform = project.viewportTransforms?.[index];
      return {
        zoom: Math.max(0.25, Math.min(8, Number(transform?.zoom) || 1)),
        panX: Number(transform?.panX) || 0,
        panY: Number(transform?.panY) || 0,
      };
    }),
  };
}

function updateTracks(project: Project, updater: (tracks: Track[]) => Track[]): Project {
  return { ...project, tracks: updater(project.tracks) };
}

/** 删除片段/轨道后清理指向已删除片段的视口槽位。
 *  素材（媒体池）刻意保留：没有片段引用也留着，方便之后重新拖回时间线。 */
function syncReviewSequence(project: Project): Project {
  if (!project.reviewSequence?.length) return project;
  const clips = new Map<string, Clip>();
  for (const track of project.tracks) for (const clip of track.clips) clips.set(clip.id, clip);
  let changed = false;
  const next = project.reviewSequence.map((segment) => {
    const clip = clips.get(segment.clipId);
    if (!clip) return segment;
    const maxOut = Math.max(1, clip.duration);
    const inFrame = Math.max(0, Math.min(Math.round(segment.in), maxOut - 1));
    const outFrame = Math.max(inFrame + 1, Math.min(Math.round(segment.out), maxOut));
    if (inFrame !== segment.in || outFrame !== segment.out) {
      changed = true;
      return { ...segment, in: inFrame, out: outFrame };
    }
    return segment;
  });
  return changed ? { ...project, reviewSequence: next } : project;
}

function syncLinkedClips(previous: Project, next: Project): Project {
  const prevById = new Map<string, Clip>();
  for (const track of previous.tracks) for (const clip of track.clips) prevById.set(clip.id, clip);
  const groups = new Map<string, Clip[]>();
  for (const track of next.tracks)
    for (const clip of track.clips) {
      if (!clip.linkGroupId) continue;
      const list = groups.get(clip.linkGroupId) || [];
      list.push(clip);
      groups.set(clip.linkGroupId, list);
    }
  let updated = next;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const changed = members.find((member) => {
      const before = prevById.get(member.id);
      if (!before) return true;
      return (
        before.start !== member.start ||
        before.duration !== member.duration ||
        before.inFrame !== member.inFrame ||
        before.outFrame !== member.outFrame
      );
    });
    if (!changed || !('inFrame' in changed)) continue;
    const source = changed;
    updated = updateTracks(updated, (tracks) =>
      tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => {
          if (clip.linkGroupId !== source.linkGroupId || clip.id === source.id) return clip;
          if (clip.type !== 'video' && clip.type !== 'audio') return clip;
          return {
            ...clip,
            start: source.start,
            duration: source.duration,
            inFrame: source.inFrame,
            outFrame: source.outFrame,
          };
        }),
      })),
    );
  }
  return updated;
}

function cleanupOrphans(project: Project): Project {
  const clipIds = new Set<string>();
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      clipIds.add(clip.id);
    }
  }
  return {
    ...project,
    viewports: [0, 1, 2, 3].map((index) => {
      const id = project.viewports?.[index] || null;
      return id && clipIds.has(id) ? id : null;
    }),
    montage: project.montage
      ? project.montage.mode
        ? {
            ...project.montage,
            baseClipId:
              project.montage.baseClipId && clipIds.has(project.montage.baseClipId) ? project.montage.baseClipId : null,
            regions: (project.montage.regions || []).map((region) => ({
              ...region,
              clipId: region.clipId && clipIds.has(region.clipId) ? region.clipId : null,
            })),
            pip: project.montage.pip
              ? {
                  ...project.montage.pip,
                  clipId:
                    project.montage.pip.clipId && clipIds.has(project.montage.pip.clipId)
                      ? project.montage.pip.clipId
                      : null,
                }
              : undefined,
          }
        : { ...project.montage, slots: (project.montage.slots || []).map((id) => (id && clipIds.has(id) ? id : null)) }
      : undefined,
    sequences: (project.sequences || []).filter((sequence) =>
      project.tracks.some((track) =>
        track.clips.some((clip) => clip.type === 'sequence' && clip.sequenceId === sequence.id),
      ),
    ),
  };
}

const MONTAGE_SLOT_COUNT: Record<string, number> = { '2x2': 4, '1+2': 3, '1+3': 4, center: 5, radial: 4 };

function findClip(project: Project, clipId: string): { clip: Clip; track: Track } | null {
  for (const track of project.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { clip, track };
  }
  return null;
}

function imageRange(source: ImageSource): { first: number; last: number } {
  const numbers = source.assets.map((asset) => asset.frameNumber);
  if (!numbers.length) return { first: 0, last: 0 };
  return { first: Math.min(...numbers), last: Math.max(...numbers) };
}

function createClip(source: Source, start: number, projectFps: number): Clip | null {
  if (source.type === 'audio') {
    const duration = Math.max(1, Math.round(source.duration * projectFps));
    const clip: AudioClip = {
      id: makeId('clip'),
      type: 'audio',
      sourceId: source.id,
      name: source.name,
      start: Math.max(0, Math.round(start)),
      duration,
      opacity: 1,
      crop: zeroCrop(),
      transform: { scale: 1, x: 0, y: 0 },
      keyframes: [],
      inFrame: 0,
      outFrame: duration,
    };
    return clip;
  }
  if (source.type === 'fbx') {
    const duration = Math.max(1, Math.round(source.duration * projectFps));
    const clip: FbxClip = {
      id: makeId('clip'),
      type: 'fbx',
      sourceId: source.id,
      name: source.name,
      start: Math.max(0, Math.round(start)),
      duration,
      opacity: 1,
      crop: zeroCrop(),
      transform: { scale: 1, x: 0, y: 0 },
      keyframes: [],
      inFrame: 0,
      outFrame: duration,
      actionName: source.actionNames[0] || '',
      camera: 'persp',
      display: 'skinned',
    };
    return clip;
  }
  if (source.type === 'video') {
    const duration = Math.max(1, Math.round(source.duration * projectFps));
    const clip: VideoClip = {
      id: makeId('clip'),
      type: 'video',
      sourceId: source.id,
      name: source.name,
      start: Math.max(0, Math.round(start)),
      duration,
      opacity: 1,
      crop: zeroCrop(),
      transform: { scale: 1, x: 0, y: 0 },
      keyframes: [],
      inFrame: 0,
      outFrame: duration,
    };
    return clip;
  }
  if (source.type === 'images') {
    const range = imageRange(source);
    const clip: ImageClip = {
      id: makeId('clip'),
      type: 'images',
      sourceId: source.id,
      name: source.name,
      start: Math.max(0, Math.round(start)),
      duration: 1,
      opacity: 1,
      crop: zeroCrop(),
      transform: { scale: 1, x: 0, y: 0 },
      keyframes: [],
      inFrame: range.first,
      outFrame: range.last,
      holds: {},
    };
    clip.duration = imageDuration(source, clip);
    return clip;
  }
  return null;
}

function nextTrackNumber(tracks: Track[], type: 'video' | 'audio'): number {
  const label = type === 'video' ? '视频' : '音频';
  const usedIds = new Set(tracks.map((track) => track.id));
  const usedNames = new Set(tracks.map((track) => track.name));
  let max = 0;
  for (const track of tracks) {
    if (track.type !== type) continue;
    const idMatch = /-(\d+)$/.exec(track.id);
    if (idMatch) max = Math.max(max, Number(idMatch[1]) || 0);
    const nameMatch = /(\d+)\s*$/.exec(track.name || '');
    if (nameMatch) max = Math.max(max, Number(nameMatch[1]) || 0);
  }
  // 手工改过名字或早期版本残留的重名轨道，按 id/名称同时避让，避免出现两个“视频 1”。
  let number = max + 1;
  while (usedIds.has(`${type}-${number}`) || usedNames.has(`${label} ${number}`)) number += 1;
  return number;
}

/**
 * 跨轨拖动时不做覆盖：如果落点与目标轨已有片段重叠，
 * 就顺延到最近一段片段的结尾，形成“插入到后面”的效果。
 */
function resolveInsertStart(clips: Clip[], movingId: string, desired: number, duration: number): number {
  let next = Math.max(0, Math.round(desired));
  const others = clips.filter((clip) => clip.id !== movingId).sort((a, b) => a.start - b.start);
  for (let guard = 0; guard < others.length + 2; guard++) {
    const hit = others.find((clip) => next < clip.start + clip.duration && next + duration > clip.start);
    if (!hit) break;
    next = hit.start + hit.duration;
  }
  return next;
}

function annotationNearEraser(
  item: Annotation,
  stroke: AnnotationPoint[],
  eraserWidth: number,
  projectWidth: number,
  projectHeight: number,
): boolean {
  if (!item.points.length) return false;
  let ax0 = Infinity,
    ay0 = Infinity,
    ax1 = -Infinity,
    ay1 = -Infinity;
  for (const point of item.points) {
    if (point.x < ax0) ax0 = point.x;
    if (point.x > ax1) ax1 = point.x;
    if (point.y < ay0) ay0 = point.y;
    if (point.y > ay1) ay1 = point.y;
  }
  let ex0 = Infinity,
    ey0 = Infinity,
    ex1 = -Infinity,
    ey1 = -Infinity;
  for (const point of stroke) {
    if (point.x < ex0) ex0 = point.x;
    if (point.x > ex1) ex1 = point.x;
    if (point.y < ey0) ey0 = point.y;
    if (point.y > ey1) ey1 = point.y;
  }
  const half = (item.width + eraserWidth) / 2;
  const padX = half / Math.max(1, projectWidth);
  const padY = half / Math.max(1, projectHeight);
  return ax0 - padX <= ex1 && ax1 + padX >= ex0 && ay0 - padY <= ey1 && ay1 + padY >= ey0;
}

function normalizeAnnotationErasures(list: AnnotationErasure[] | undefined): AnnotationErasure[] | undefined {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  const cleaned: AnnotationErasure[] = [];
  for (const erasure of list) {
    if (!erasure || !Array.isArray(erasure.points)) continue;
    const points = erasure.points
      .filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y))
      .map((point) => ({ x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) }));
    if (points.length < 2) continue;
    cleaned.push({ points, width: Math.max(1, Math.min(500, Number(erasure.width) || 24)) });
  }
  return cleaned.length ? cleaned.slice(-200) : undefined;
}

export const useEditorStore = create<EditorState>()((set, get) => {
  const emptyHistory = (): HistoryState => ({ past: [], future: [], lastKey: null, lastTime: 0 });

  const clampFrameFor = (project: Project) => {
    const max = Math.max(1, timelineDuration(project.tracks));
    return { ...project, currentFrame: Math.max(0, Math.min(max - 1, project.currentFrame || 0)) };
  };

  // P2a：当前正在执行命令的能力（仅内存、按调用栈）；mutate/直接 push 历史都记录它。
  // 栈为空只可能是 store 创建期的 raw 调用兜底；正常写操作都经 executeCommand 压栈。
  const commandStack: Capability[] = [];
  let commandErrorSeq = 0;
  const currentCapability = (): Capability => commandStack[commandStack.length - 1] ?? 'timeline.edit';
  const activeTracksFor = (state: EditorState) => {
    if (state.scopeSequenceId) {
      const sequence = (state.project.sequences || []).find((item) => item.id === state.scopeSequenceId);
      if (sequence) return sequence.tracks;
    }
    return state.project.tracks;
  };
  const mutate = (label: string, updater: (project: Project) => Project, coalesceKey?: string) => {
    const state = get();
    // P2a：权限只由 executeCommand 按命令目录统一判定；这里不再按中文 label 拦截。
    if (state.scopeSequenceId) {
      const sequence = (state.project.sequences || []).find((item) => item.id === state.scopeSequenceId);
      if (!sequence) {
        set({
          scopeClipId: null,
          scopeSequenceId: null,
          scopeSequenceStart: 0,
          scopeInFrame: 0,
          scopeFrame: 0,
          scopeStack: [],
        });
        return;
      }
      const scoped = { ...state.project, tracks: sequence.tracks, currentFrame: state.scopeFrame };
      const nextScoped = syncLinkedClips(scoped, updater(scoped));
      if (nextScoped === scoped) return;
      const project = {
        ...state.project,
        sequences: (state.project.sequences || []).map((item) =>
          item.id === sequence.id ? { ...item, tracks: nextScoped.tracks } : item,
        ),
        currentFrame: Math.max(0, state.scopeSequenceStart + (state.scopeFrame - state.scopeInFrame)),
      };
      const now = Date.now();
      const capability = currentCapability();
      const same =
        !!coalesceKey &&
        state.history.lastKey === coalesceKey &&
        now - state.history.lastTime < COALESCE_MS &&
        state.history.past[state.history.past.length - 1]?.capability === capability;
      const past = same
        ? state.history.past
        : [
            ...state.history.past,
            { project: state.project, label, selectedClipId: state.selectedClipId, capability },
          ].slice(-HISTORY_LIMIT);
      set({ project, history: { past, future: [], lastKey: coalesceKey || null, lastTime: now } });
      return;
    }
    const nextRaw = syncReviewSequence(syncLinkedClips(state.project, updater(state.project)));
    if (nextRaw === state.project) return;
    const next = clampFrameFor(nextRaw);
    const now = Date.now();
    const capability = currentCapability();
    const same =
      !!coalesceKey &&
      state.history.lastKey === coalesceKey &&
      now - state.history.lastTime < COALESCE_MS &&
      state.history.past[state.history.past.length - 1]?.capability === capability;
    const past = same
      ? state.history.past
      : [
          ...state.history.past,
          { project: state.project, label, selectedClipId: state.selectedClipId, capability },
        ].slice(-HISTORY_LIMIT);
    set({
      project: next,
      history: { past, future: [], lastKey: coalesceKey || null, lastTime: now },
    });
  };

  const restore = (target: Project, selectedId: string | null) => {
    const current = get();
    const project = clampFrameFor(
      normalizeProject({ ...target, playQueue: current.playQueue, queueEnabled: current.queueEnabled }),
    );
    const exists = !!selectedId && project.tracks.some((track) => track.clips.some((clip) => clip.id === selectedId));
    const nextSelected = exists ? selectedId : null;
    set({ project, selectedClipId: nextSelected, selectedClipIds: nextSelected ? [nextSelected] : [], playing: false });
    return project;
  };

  const rawActions: Omit<EditorState, 'executeCommand' | 'commandError'> = {
    project: defaultProject(),
    scopeClipId: null,
    scopeSequenceId: null,
    scopeSequenceStart: 0,
    scopeInFrame: 0,
    scopeFrame: 0,
    scopeStack: [],
    selectedClipId: null,
    selectedClipIds: [],
    timeDisplay: normalizeTimeDisplay(window.localStorage.getItem('p12.timeDisplay')),
    editorMode: 'edit',
    selectedTrackId: 'video-1',
    playing: false,
    playDirection: 'forward',
    masterVolume: (() => {
      const raw = window.localStorage.getItem('p12.masterVolume');
      const stored = raw == null ? 100 : Number(raw);
      return Number.isFinite(stored) ? Math.max(0, Math.min(100, stored)) : 100;
    })(),
    muted: window.localStorage.getItem('p12.muted') === '1',
    zoom: 8,
    playbackRate: 1,
    trackHeight: (() => {
      const stored = Number(window.localStorage.getItem('p12.trackHeight'));
      return Number.isFinite(stored) && stored >= 32 ? Math.min(110, stored) : 56;
    })(),
    cropEditing: false,
    clipCropEditing: false,
    cropRatio: null,
    clipCropRatio: null,
    clipboard: null,
    clipboardCut: false,
    loopPlayback: false,
    playQueue: storedQueue(),
    queueEnabled: window.localStorage.getItem('p12.queueEnabled') === '1',
    history: emptyHistory(),
    setProject: (project) => {
      const normalized = clampFrameFor(normalizeProject(project));
      const liveClipIds = new Set(normalized.tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
      const queue = (Array.isArray(normalized.playQueue) ? normalized.playQueue : storedQueue()).filter((id) =>
        liveClipIds.has(id),
      );
      set({
        project: normalized,
        playQueue: queue,
        queueEnabled: !!normalized.queueEnabled,
        scopeClipId: null,
        scopeSequenceId: null,
        scopeSequenceStart: 0,
        scopeInFrame: 0,
        scopeFrame: 0,
        scopeStack: [],
        selectedClipId: null,
        selectedTrackId: normalized.tracks.find((track) => track.type === 'video')?.id || 'video-1',
        playing: false,
        zoom: 8,
        history: emptyHistory(),
      });
    },
    resetProject: () =>
      set({
        project: defaultProject(),
        scopeClipId: null,
        scopeSequenceId: null,
        scopeSequenceStart: 0,
        scopeInFrame: 0,
        scopeFrame: 0,
        scopeStack: [],
        selectedClipId: null,
        selectedTrackId: 'video-1',
        playing: false,
        zoom: 8,
        history: emptyHistory(),
      }),
    setCurrentFrame: (frame) =>
      set((state) => {
        if (state.scopeSequenceId) {
          const sequence = (state.project.sequences || []).find((item) => item.id === state.scopeSequenceId);
          if (sequence) {
            const max = Math.max(1, timelineDuration(sequence.tracks));
            const local = state.playing
              ? state.scopeInFrame + Math.round(frame) - state.scopeSequenceStart
              : Math.round(frame);
            const nextFrame = Math.max(0, Math.min(max - 1, local));
            return {
              scopeFrame: nextFrame,
              project: {
                ...state.project,
                currentFrame: Math.max(0, state.scopeSequenceStart + (nextFrame - state.scopeInFrame)),
              },
            };
          }
        }
        const max = Math.max(1, timelineDuration(state.project.tracks));
        return { project: { ...state.project, currentFrame: Math.max(0, Math.min(max - 1, Math.round(frame))) } };
      }),
    enterSequence: (clipId) => {
      const state = get();
      const tracks = state.scopeSequenceId
        ? (state.project.sequences || []).find((item) => item.id === state.scopeSequenceId)?.tracks || []
        : state.project.tracks;
      const clip = tracks
        .flatMap((track) => track.clips)
        .find((item) => item.id === clipId && item.type === 'sequence') as SequenceClip | undefined;
      if (!clip) return;
      const sequence = (state.project.sequences || []).find((item) => item.id === clip.sequenceId);
      if (!sequence) return;
      const parent = state.scopeStack[state.scopeStack.length - 1];
      const inFrame = clip.inFrame ?? 0;
      const rootStart = parent ? parent.rootStart + (clip.start - parent.inFrame) : clip.start;
      const entry: ScopeEntry = { clipId: clip.id, sequenceId: sequence.id, start: clip.start, inFrame, rootStart };
      set({
        scopeClipId: clip.id,
        scopeSequenceId: sequence.id,
        scopeSequenceStart: rootStart,
        scopeInFrame: inFrame,
        scopeFrame: inFrame,
        scopeStack: [...state.scopeStack, entry],
        project: { ...state.project, currentFrame: rootStart },
        selectedClipId: null,
        selectedClipIds: [],
        selectedTrackId:
          sequence.tracks.find((track) => track.type === 'video')?.id || sequence.tracks[0]?.id || 'video-1',
        clipCropEditing: false,
        cropEditing: false,
      });
    },
    exitSequence: (levels = 1) => {
      const state = get();
      const stack = state.scopeStack;
      if (!stack.length) return;
      const count = Math.max(1, Math.min(levels, stack.length));
      const target = stack.length - count - 1;
      let local = state.scopeFrame;
      for (let i = stack.length - 1; i > target; i -= 1) {
        local = stack[i].start + (local - stack[i].inFrame);
      }
      if (target < 0) {
        const rootClipId = stack[0].clipId;
        set({
          scopeClipId: null,
          scopeSequenceId: null,
          scopeSequenceStart: 0,
          scopeInFrame: 0,
          scopeFrame: 0,
          scopeStack: [],
          project: { ...state.project, currentFrame: Math.max(0, local) },
          selectedClipId: rootClipId,
          selectedClipIds: rootClipId ? [rootClipId] : [],
        });
        return;
      }
      const parent = stack[target];
      set({
        scopeClipId: parent.clipId,
        scopeSequenceId: parent.sequenceId,
        scopeSequenceStart: parent.rootStart,
        scopeInFrame: parent.inFrame,
        scopeFrame: local,
        scopeStack: stack.slice(0, target + 1),
        project: { ...state.project, currentFrame: Math.max(0, parent.rootStart + (local - parent.inFrame)) },
        selectedClipId: null,
        selectedClipIds: [],
      });
    },
    setPlaying: (playing) => set({ playing }),
    setPlayDirection: (direction) => set({ playDirection: direction }),
    setMasterVolume: (volume) => {
      const next = Math.max(0, Math.min(100, Math.round(Number(volume) || 0)));
      window.localStorage.setItem('p12.masterVolume', String(next));
      set({ masterVolume: next });
    },
    toggleAudioMute: () => {
      set((state) => {
        window.localStorage.setItem('p12.muted', state.muted ? '0' : '1');
        return { muted: !state.muted };
      });
    },
    setZoom: (zoom) => set({ zoom: Math.max(0.002, Math.min(64, zoom)) }),
    setPlaybackRate: (rate) => {
      const value = Math.max(0.1, Math.min(4, Number(rate) || 1));
      set({ playbackRate: Math.round(value * 100) / 100 });
    },
    setTrackHeight: (height) => {
      const next = Math.max(32, Math.min(110, Math.round(Number(height) || 56)));
      window.localStorage.setItem('p12.trackHeight', String(next));
      void window.api?.updateSettings({ ui: { trackHeight: next } });
      set({ trackHeight: next });
    },
    resetTrackHeights: () => {
      mutate('重置轨道高度', (project) => ({ ...project, trackHeights: {} }));
    },
    setTrackHeightOf: (trackId, height) => {
      mutate('调整轨道高度', (project) => {
        const trackHeights = { ...(project.trackHeights || {}) };
        if (height == null) delete trackHeights[trackId];
        else trackHeights[trackId] = Math.max(28, Math.min(320, Math.round(Number(height) || 56)));
        return { ...project, trackHeights };
      });
    },
    setCropEditing: (editing) =>
      set((state) => ({ cropEditing: !!editing, clipCropEditing: editing ? false : state.clipCropEditing })),
    setClipCropEditing: (editing) =>
      set((state) => ({ clipCropEditing: !!editing, cropEditing: editing ? false : state.cropEditing })),
    setCropRatio: (ratio) => set({ cropRatio: ratio && ratio > 0 ? ratio : null }),
    setClipCropRatio: (ratio) => set({ clipCropRatio: ratio && ratio > 0 ? ratio : null }),
    copyClip: (clipId) => {
      const found = findClip(get().project, clipId);
      if (!found) return;
      set({ clipboard: JSON.parse(JSON.stringify(found.clip)) as Clip, clipboardCut: false });
    },
    cutClip: (clipId) => {
      const found = findClip(get().project, clipId);
      if (!found) return;
      set({ clipboard: JSON.parse(JSON.stringify(found.clip)) as Clip, clipboardCut: true });
      get().removeClip(clipId);
    },
    pasteClip: (trackId, start) => {
      const state = get();
      const sourceClip = state.clipboard;
      if (!sourceClip) return;
      const type: 'video' | 'audio' = sourceClip.type === 'audio' ? 'audio' : 'video';
      // 显式指定轨道时只认该轨，类型不匹配就放弃，避免“粘到别的轨”这种意外
      const explicit = trackId
        ? state.project.tracks.find((track) => track.id === trackId && track.type === type)
        : undefined;
      if (trackId && !explicit) return;
      const target =
        explicit ||
        state.project.tracks.find((track) => track.id === state.selectedTrackId && track.type === type) ||
        state.project.tracks.find((track) => track.type === type);
      if (!target) return;
      const clip = JSON.parse(JSON.stringify(sourceClip)) as Clip;
      clip.id = makeId('clip');
      clip.start = Math.max(0, Math.round(start == null ? state.project.currentFrame : start));
      clip.keyframes = clip.keyframes.map((keyframe) => ({ ...keyframe, id: makeId('kf') }));
      const project = updateTracks(state.project, (tracks) =>
        tracks.map((track) => (track.id === target.id ? { ...track, clips: [...track.clips, clip] } : track)),
      );
      set({
        project: clampFrameFor(project),
        selectedClipId: clip.id,
        selectedTrackId: target.id,
        history: {
          past: [
            ...state.history.past,
            {
              project: state.project,
              label: '粘贴片段',
              selectedClipId: state.selectedClipId,
              capability: currentCapability(),
            },
          ].slice(-HISTORY_LIMIT),
          future: [],
          lastKey: null,
          lastTime: Date.now(),
        },
      });
      if (state.clipboardCut) set({ clipboardCut: false });
    },
    toggleClipDisabled: (clipId) =>
      mutate('停用/启用片段', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, disabled: !clip.disabled } : clip)),
          })),
        ),
      ),
    setClipBlend: (clipId, mode) =>
      mutate('修改混合模式', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, blendMode: mode } : clip)),
          })),
        ),
      ),
    setClipReverse: (clipId, reverse) =>
      mutate(reverse ? '片段倒放' : '取消倒放', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) =>
              clip.id === clipId && clip.type === 'video' ? { ...clip, reverse } : clip,
            ),
          })),
        ),
      ),
    setClipFreeze: (clipId, freeze, atFrame) =>
      mutate(freeze ? '片段定格' : '取消定格', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => {
              if (clip.id !== clipId || clip.type !== 'video') return clip;
              const freezeAt =
                atFrame == null
                  ? clip.freezeAt
                  : Math.max(
                      clip.inFrame,
                      Math.min(clip.outFrame - 1, Math.round(atFrame - clip.start + clip.inFrame)),
                    );
              return { ...clip, freezeFrame: freeze, freezeAt: freeze ? freezeAt : undefined };
            }),
          })),
        ),
      ),
    setClipFbx: (clipId, patch) =>
      mutate('调整 FBX 片段', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) =>
              clip.id === clipId && clip.type === 'fbx' ? { ...clip, ...patch } : clip,
            ),
          })),
        ),
      ),
    replaceClipSource: (clipId, sourceId) =>
      mutate('替换片段素材', (project) => {
        const found = findClip(project, clipId);
        const source = project.sources.find((item) => item.id === sourceId);
        if (!found || !source) return project;
        const { clip } = found;
        if ((clip.type === 'audio') !== (source.type === 'audio')) return project;
        const next: Clip = { ...clip, sourceId, name: source.name };
        if (next.type === 'video' || next.type === 'audio') {
          const maxDuration =
            source.type === 'video' || source.type === 'audio'
              ? Math.max(1, Math.round(source.duration * project.fpsValue))
              : next.duration;
          next.duration = Math.max(1, Math.min(next.duration, maxDuration));
          next.inFrame = 0;
          next.outFrame = next.duration;
        } else if (next.type === 'images' && source.type === 'images') {
          const range = imageRange(source);
          next.inFrame = range.first;
          next.outFrame = range.last;
          next.holds = {};
          next.duration = imageDuration(source, next);
        }
        return updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((item) => (item.id === clipId ? next : item)),
          })),
        );
      }),
    setViewportLayout: (layout) =>
      set((state) => ({
        project: {
          ...state.project,
          viewportLayout: layout === 2 || layout === 4 ? layout : 1,
          viewports: [0, 1, 2, 3].map((index) => state.project.viewports?.[index] || null),
        },
      })),
    setViewportClip: (index, clipId) =>
      set((state) => {
        const viewports = [0, 1, 2, 3].map((slot) => state.project.viewports?.[slot] || null);
        viewports[Math.max(0, Math.min(3, index))] = clipId;
        return { project: { ...state.project, viewports } };
      }),
    setViewportTransform: (index, patch) =>
      set((state) => {
        const transforms = [0, 1, 2, 3].map((slot) => {
          const current = state.project.viewportTransforms?.[slot] || { zoom: 1, panX: 0, panY: 0 };
          return slot === index
            ? {
                zoom: Math.max(0.25, Math.min(8, patch.zoom == null ? current.zoom : patch.zoom)),
                panX: patch.panX == null ? current.panX : patch.panX,
                panY: patch.panY == null ? current.panY : patch.panY,
              }
            : { ...current };
        });
        return { project: { ...state.project, viewportTransforms: transforms } };
      }),
    swapViewportClips: (a, b) =>
      set((state) => {
        if (a === b) return {};
        const viewports = [0, 1, 2, 3].map((slot) => state.project.viewports?.[slot] || null);
        const left = Math.max(0, Math.min(3, a));
        const right = Math.max(0, Math.min(3, b));
        [viewports[left], viewports[right]] = [viewports[right], viewports[left]];
        return { project: { ...state.project, viewports } };
      }),
    setMontage: (preset) =>
      set((state) => {
        if (!preset) return { project: { ...state.project, montage: undefined } };
        const count = MONTAGE_SLOT_COUNT[preset] ?? 4;
        const existing = state.project.montage?.slots ?? [];
        const ordered = state.project.tracks
          .filter((track) => track.type === 'video')
          .flatMap((track) => track.clips)
          .sort((a, b) => a.start - b.start);
        const slots = Array.from({ length: count }, (_, index) => existing[index] ?? ordered[index]?.id ?? null);
        const boxes = state.project.montage?.preset === preset ? state.project.montage?.boxes : undefined;
        return { project: { ...state.project, montage: { preset, slots, boxes } } };
      }),
    setMontageSlot: (index, clipId) =>
      set((state) => {
        if (!state.project.montage) return {};
        const slots = (state.project.montage.slots || []).slice();
        slots[Math.max(0, Math.min(slots.length - 1, index))] = clipId;
        return { project: { ...state.project, montage: { ...state.project.montage, slots } } };
      }),
    setMontageBox: (index, box) =>
      set((state) => {
        if (!state.project.montage) return {};
        const boxes = (state.project.montage.boxes || []).slice();
        while (boxes.length < (state.project.montage.slots || []).length) boxes.push(null);
        boxes[Math.max(0, Math.min(boxes.length - 1, index))] = box
          ? {
              x: Math.max(0, Math.min(1, box.x)),
              y: Math.max(0, Math.min(1, box.y)),
              w: Math.max(0.04, Math.min(1 - Math.max(0, box.x), box.w)),
              h: Math.max(0.04, Math.min(1 - Math.max(0, box.y), box.h)),
            }
          : null;
        return { project: { ...state.project, montage: { ...state.project.montage, boxes } } };
      }),
    setMontageConfig: (montage) =>
      set((state) => {
        if (!montage) return { project: { ...state.project, montage: undefined } };
        return { project: { ...state.project, montage } };
      }),
    addAnnotation: (annotation) => {
      const id = makeId('anno');
      mutate('添加画笔标注', (project) => ({
        ...project,
        annotations: [
          ...(project.annotations || []),
          {
            ...annotation,
            id,
            duration: Math.max(1, Math.round(annotation.duration || 1)),
            layer: annotation.layer || 'foreground',
            opacity: Math.max(0, Math.min(100, Math.round(annotation.opacity ?? 100))),
            points: annotation.points.map((point) => ({
              x: Math.max(0, Math.min(1, point.x)),
              y: Math.max(0, Math.min(1, point.y)),
            })),
          },
        ],
      }));
      return id;
    },
    updateAnnotation: (id, patch) =>
      mutate('修改画笔标注', (project) => ({
        ...project,
        annotations: (project.annotations || []).map((item) => (item.id === id ? { ...item, ...patch } : item)),
      })),
    removeAnnotation: (id) =>
      mutate('删除画笔标注', (project) => ({
        ...project,
        annotations: (project.annotations || []).filter((item) => item.id !== id),
      })),
    clearAnnotations: () => mutate('清空画笔标注', (project) => ({ ...project, annotations: [] })),
    clearAnnotationsAtFrame: (frame) =>
      mutate('清空当前帧标注', (project) => {
        const annotations = project.annotations || [];
        const next = annotations.filter((item) => {
          const itemLayer = item.layer || 'foreground';
          if (itemLayer === 'background') return false;
          const end = item.frame + Math.max(1, item.duration);
          return frame < item.frame || frame >= end;
        });
        if (next.length === annotations.length) return project;
        return { ...project, annotations: next };
      }),
    eraseAnnotations: (frame, layer, points, width) =>
      mutate('橡皮擦标注', (project) => {
        const stroke = points
          .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
          .map((point) => ({ x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) }));
        if (stroke.length < 2) return project;
        const annotations = project.annotations || [];
        const eraserWidth = Math.max(1, Math.min(500, Number(width) || 24));
        const next = annotations.map((item) => {
          const itemLayer = item.layer || 'foreground';
          if (itemLayer !== layer) return item;
          if (itemLayer === 'foreground') {
            const end = item.frame + Math.max(1, item.duration);
            if (frame < item.frame || frame >= end) return item;
          }
          if (!annotationNearEraser(item, stroke, eraserWidth, project.width, project.height)) return item;
          return { ...item, erasures: [...(item.erasures || []), { points: stroke, width: eraserWidth }] };
        });
        if (next.every((item, index) => item === annotations[index])) return project;
        return { ...project, annotations: next };
      }),
    setAnnotationView: (patch) =>
      mutate('调整标注显示', (project) => ({
        ...project,
        annotationView: { ...(project.annotationView || {}), ...patch },
      })),
    undoAnnotationAtFrame: (frame, layer) =>
      mutate('撤销当前帧标注', (project) => {
        const annotations = project.annotations || [];
        let index = -1;
        for (let i = annotations.length - 1; i >= 0; i -= 1) {
          const item = annotations[i];
          const itemLayer = item.layer || 'foreground';
          if (layer && itemLayer !== layer) continue;
          if (itemLayer === 'background' || item.frame === frame) {
            index = i;
            break;
          }
        }
        if (index < 0) return project;
        return { ...project, annotations: annotations.filter((_, i) => i !== index) };
      }),
    nestClips: (clipIds, name) => {
      const wanted = new Set(clipIds);
      const picked: { id: string; trackId: string; start: number; duration: number }[] = [];
      for (const track of get().project.tracks) {
        if (track.type !== 'video') continue;
        for (const clip of track.clips) {
          if (!wanted.has(clip.id) || clip.type === 'sequence') continue;
          picked.push({ id: clip.id, trackId: track.id, start: clip.start, duration: clip.duration });
        }
      }
      // 只允许把普通片段合并成一层；序列片段不能再被嵌套（最多两层）。
      if (!picked.length) return null;
      const rangeStart = Math.min(...picked.map((item) => item.start));
      const rangeEnd = Math.max(...picked.map((item) => item.start + item.duration));
      const duration = Math.max(1, rangeEnd - rangeStart);
      const sequenceId = makeId('seq');
      const sequenceClipId = makeId('clip');
      const sequenceClip: Clip = {
        id: sequenceClipId,
        sourceId: '',
        name: name?.trim() || `嵌套序列 ${(get().project.sequences?.length || 0) + 1}`,
        type: 'sequence',
        sequenceId,
        start: rangeStart,
        duration,
        inFrame: 0,
        outFrame: duration - 1,
        opacity: 1,
        crop: zeroCrop(),
        transform: { scale: 1, x: 0, y: 0, rotation: 0 },
        keyframes: [],
      };
      mutate('合并为嵌套序列', (project) => {
        const sequenceTracks = project.tracks
          .filter((track) => track.type === 'video' && track.clips.some((clip) => wanted.has(clip.id)))
          .map((track) => ({
            ...track,
            id: makeId('ntrack'),
            clips: track.clips
              .filter((clip) => wanted.has(clip.id) && clip.type !== 'sequence')
              .map((clip) => ({ ...clip, start: Math.max(0, clip.start - rangeStart) })),
          }))
          .filter((track) => track.clips.length > 0);
        const targetTrackId = picked[0].trackId;
        const tracks = project.tracks.map((track) => {
          const clips = track.clips.filter((clip) => !wanted.has(clip.id));
          if (track.id === targetTrackId) clips.push(sequenceClip);
          return { ...track, clips };
        });
        const sequence = { id: sequenceId, name: sequenceClip.name, tracks: sequenceTracks };
        return { ...project, tracks, sequences: [...(project.sequences || []), sequence] };
      });
      set({ selectedClipId: sequenceClipId, selectedClipIds: [sequenceClipId] });
      return sequenceClipId;
    },
    createMontageCollection: (clipIds) => {
      const wanted = new Set(clipIds);
      const picked: { clip: Clip; track: Track }[] = [];
      for (const track of get().project.tracks) {
        if (track.type !== 'video') continue;
        for (const clip of track.clips) {
          if (!wanted.has(clip.id) || clip.type === 'sequence') continue;
          if (clip.type !== 'video' && clip.type !== 'images' && clip.type !== 'fbx') continue;
          picked.push({ clip, track });
        }
      }
      if (picked.length < 2 || picked.length > 4) return null;
      const first = picked[0];
      const rangeStart = Math.min(...picked.map((item) => item.clip.start));
      const maxDuration = Math.max(...picked.map((item) => item.clip.duration));
      const sequenceId = makeId('seq');
      const sequenceClipId = makeId('clip');
      const lines =
        picked.length === 2
          ? [{ id: makeId('line'), x1: 0.5, y1: 0, x2: 0.5, y2: 1 }]
          : picked.length === 3
            ? [
                { id: makeId('line'), x1: 1 / 3, y1: 0, x2: 1 / 3, y2: 1 },
                { id: makeId('line'), x1: 2 / 3, y1: 0, x2: 2 / 3, y2: 1 },
              ]
            : [
                { id: makeId('line'), x1: 0.5, y1: 0, x2: 0.5, y2: 1 },
                { id: makeId('line'), x1: 0, y1: 0.5, x2: 1, y2: 0.5 },
              ];
      const anchors =
        picked.length === 2
          ? [
              { x: 0.25, y: 0.5 },
              { x: 0.75, y: 0.5 },
            ]
          : picked.length === 3
            ? [
                { x: 1 / 6, y: 0.5 },
                { x: 0.5, y: 0.5 },
                { x: 5 / 6, y: 0.5 },
              ]
            : [
                { x: 0.25, y: 0.25 },
                { x: 0.75, y: 0.25 },
                { x: 0.25, y: 0.75 },
                { x: 0.75, y: 0.75 },
              ];
      const regions = picked.map((item, index) => ({
        id: makeId('region'),
        clipId: item.clip.id,
        anchor: anchors[index],
        volume: 100,
        fadeIn: 0,
        fadeOut: 0,
      }));
      const name = `多画面集合 ${(get().project.sequences?.length || 0) + 1}`;
      const sequenceClip: Clip = {
        id: sequenceClipId,
        sourceId: '',
        name,
        type: 'sequence',
        sequenceId,
        start: rangeStart,
        duration: maxDuration,
        inFrame: 0,
        outFrame: maxDuration - 1,
        opacity: 1,
        crop: zeroCrop(),
        transform: { scale: 1, x: 0, y: 0, rotation: 0 },
        keyframes: [],
      };
      const sequence: Sequence = {
        id: sequenceId,
        name,
        tracks: picked.map((item, index) => ({
          ...item.track,
          id: makeId('ntrack'),
          name: `画面 ${index + 1}`,
          clips: [
            {
              ...item.clip,
              start: 0,
              duration: maxDuration,
              ...('inFrame' in item.clip ? { outFrame: item.clip.inFrame + maxDuration - 1 } : {}),
            } as Clip,
          ],
        })),
        montage: { mode: 'split', lines, regions },
      };
      mutate('生成多画面集合', (project) => ({
        ...project,
        tracks: [
          {
            id: makeId('track'),
            type: 'video',
            name: '多画面集合',
            muted: false,
            volume: 100,
            clips: [sequenceClip],
          },
          ...project.tracks
            .map((track) => ({ ...track, clips: track.clips.filter((clip) => !wanted.has(clip.id)) }))
            .filter((track) => track.clips.length > 0),
        ],
        sequences: [...(project.sequences || []), sequence],
      }));
      set({ selectedClipId: sequenceClipId, selectedClipIds: [sequenceClipId] });
      return sequenceClipId;
    },
    dissolveNestedSequence: (clipId) => {
      const project = get().project;
      let found: { clip: Clip; trackId: string } | null = null;
      for (const track of project.tracks) {
        const clip = track.clips.find((item) => item.id === clipId);
        if (clip) found = { clip, trackId: track.id };
      }
      if (!found || found.clip.type !== 'sequence') return false;
      const sequence = (project.sequences || []).find((item) => item.id === (found!.clip as SequenceClip).sequenceId);
      if (!sequence) return false;
      const offset = found.clip.start - ((found.clip as SequenceClip).inFrame || 0);
      const restored = sequence.tracks
        .map((track) => ({
          ...track,
          id: makeId('track'),
          name: `${sequence.name} / ${track.name}`,
          clips: track.clips.map((clip) => ({ ...clip, start: Math.max(0, clip.start + offset) })),
        }))
        .filter((track) => track.clips.length > 0);
      const innerIds = restored.flatMap((track) => track.clips.map((clip) => clip.id));
      mutate('解散嵌套序列', (current) => ({
        ...current,
        tracks: [
          ...current.tracks.map((track) => ({ ...track, clips: track.clips.filter((clip) => clip.id !== clipId) })),
          ...restored,
        ],
        sequences: (current.sequences || []).filter((item) => item.id !== sequence.id),
      }));
      set({ selectedClipId: innerIds[0] || null, selectedClipIds: innerIds.slice(0, 1) });
      return true;
    },
    updateSequence: (sequenceId, updater, coalesceKey) => {
      mutate(
        '编辑嵌套序列',
        (project) => ({
          ...project,
          sequences: (project.sequences || []).map((sequence) =>
            sequence.id === sequenceId ? updater(sequence) : sequence,
          ),
        }),
        coalesceKey,
      );
    },
    toggleLoop: () => set((state) => ({ loopPlayback: !state.loopPlayback })),
    setReviewSequence: (segments) => {
      const state = get();
      const next = segments
        ? segments.map((segment) => ({
            id: segment.id || makeId('review'),
            clipId: segment.clipId,
            trackId: segment.trackId,
            in: Math.max(0, Math.round(segment.in)),
            out: Math.max(0, Math.round(segment.out)),
            name: segment.name,
            transition: segment.transition,
            composite: segment.composite,
          }))
        : undefined;
      if (JSON.stringify(state.project.reviewSequence || null) === JSON.stringify(next || null)) return;
      // T13：待播序列编辑纳入同一撤销栈。不走 mutate：嵌套作用域里 mutate 只回收 tracks，会漏掉 reviewSequence。
      set({
        project: { ...state.project, reviewSequence: next },
        history: {
          past: [
            ...state.history.past,
            {
              project: state.project,
              label: '编辑待播序列',
              selectedClipId: state.selectedClipId,
              capability: currentCapability(),
            },
          ].slice(-HISTORY_LIMIT),
          future: [],
          lastKey: null,
          lastTime: Date.now(),
        },
      });
    },
    setPlayQueue: (clipIds) => {
      const next = clipIds.filter((id) => typeof id === 'string');
      window.localStorage.setItem('p12.playQueue', JSON.stringify(next));
      set({ playQueue: next });
    },
    toggleQueueEnabled: () =>
      set((state) => {
        const next = !state.queueEnabled;
        window.localStorage.setItem('p12.queueEnabled', next ? '1' : '0');
        return { queueEnabled: next };
      }),
    stepImage: (direction) => {
      const state = get();
      const frame = state.project.currentFrame;
      for (const track of state.project.tracks) {
        if (track.type !== 'video' || track.muted) continue;
        for (const clip of track.clips) {
          if (clip.type !== 'images') continue;
          if (frame < clip.start || frame >= clip.start + clip.duration) continue;
          const source = state.project.sources.find((item) => item.id === clip.sourceId);
          if (!isImageSource(source)) continue;
          const frames = imageFrames(source, clip);
          const positions: number[] = [];
          let offset = 0;
          for (const item of frames) {
            positions.push(clip.start + offset);
            offset += item.hold;
          }
          const index = positions.findIndex(
            (position, i) =>
              frame >= position && frame < (positions[i + 1] == null ? clip.start + clip.duration : positions[i + 1]),
          );
          if (index < 0) continue;
          const nextIndex = Math.max(0, Math.min(positions.length - 1, index + direction));
          set({ project: { ...state.project, currentFrame: positions[nextIndex] }, playing: false });
          return;
        }
      }
      const max = Math.max(1, timelineDuration(state.project.tracks));
      set({
        project: { ...state.project, currentFrame: Math.max(0, Math.min(max - 1, frame + direction)) },
        playing: false,
      });
    },
    setFps: (fps) => {
      const value = String(fps);
      const parsed =
        value === '23.976' ? (24 * 1000) / 1001 : value === '29.97' ? (30 * 1000) / 1001 : Number(value) || 24;
      mutate('修改帧率', (project) => ({ ...project, fps: value, fpsValue: parsed }));
    },
    addSource: (source) =>
      set((state) => {
        // P2a：addSource 只登记素材，画布保持中立（不改工程名/帧率/尺寸）。
        // 空画布首次入轨时跟随首个素材尺寸/帧率/名称的逻辑只在 placeImportedSources（非 library）里做。
        return { project: { ...state.project, sources: [...state.project.sources, source] } };
      }),
    placeImportedSources: (sources, options) => {
      const state = get();
      options = options || ({} as PlacementOptions);
      if (!sources.length) return { ok: false, reason: 'empty', message: '没有可摆放的素材' };
      const target = options.target || 'auto';
      // T16/ADR-0002：审片可 media.stage（仅入库/暂存，不改时间线）；落轨必须 timeline.edit（仅剪辑）。
      if (target === 'library' ? !canStageMedia(state.editorMode) : !canEditTimeline(state.editorMode)) {
        return target === 'library'
          ? { ok: false, reason: 'forbidden-media-stage', message: '当前模式不能管理素材' }
          : { ok: false, reason: 'need-timeline-edit', message: '审片模式不改时间线；请切到「剪辑」后再摆放' };
      }
      const prev = state.project;
      const ordered = sortSourcesForSequence(sources);
      const mode = options.mode === 'layer' ? 'layer' : 'sequence';
      let fps = prev.fpsValue || 24;
      const requestedStart = Number(options.start);
      const start = Math.max(0, Math.round(Number.isFinite(requestedStart) ? requestedStart : prev.currentFrame || 0));
      let base: Project = { ...prev, sources: [...prev.sources, ...ordered] };
      // T13 自审：素材管理与画布管理分开——只有“仍是未命名空画布”的首次入轨才跟随首个素材的尺寸/帧率/名称；
      // 仅存入素材库（library）、已有内容的工程、已命名工程一律保持原画布，尺寸/帧率只通过“画布/工程”显式修改。
      const canvasUntouched = prev.sources.length === 0 && !prev.tracks.some((track) => track.clips.length > 0);
      const canvasUnnamed = prev.name === '未命名序列' || !prev.name;
      if (target !== 'library' && canvasUntouched && canvasUnnamed) {
        const first = ordered.find((item) => (item.width || 0) > 0 && (item.height || 0) > 0);
        if (first) {
          const firstFps = first.type === 'images' ? first.fpsValue : first.fps;
          const nextFps = firstFps > 0 ? firstFps : prev.fpsValue;
          base = {
            ...base,
            name: first.name || prev.name,
            fps: first.type === 'images' ? first.fps : String(first.fps),
            fpsValue: nextFps,
            width: Math.max(2, Math.floor(first.width / 2) * 2),
            height: Math.max(2, Math.floor(first.height / 2) * 2),
          };
          if (nextFps > 0) fps = nextFps;
        }
      }
      const sourceIds = ordered.map((item) => item.id);
      const commit = (label: string, nextProject: Project, clipIds: string[], lastTrackId?: string) => {
        set({
          project: nextProject,
          history: {
            past: [
              ...state.history.past,
              { project: prev, label, selectedClipId: state.selectedClipId, capability: currentCapability() },
            ].slice(-HISTORY_LIMIT),
            future: [],
            lastKey: null,
            lastTime: Date.now(),
          },
          ...(clipIds.length
            ? {
                selectedClipId: clipIds[0],
                selectedClipIds: clipIds,
                selectedTrackId: lastTrackId || state.selectedTrackId,
              }
            : {}),
        });
      };
      if (target === 'library') {
        commit('导入到素材库', base, []);
        return { ok: true, sourceIds, clipIds: [] };
      }
      const tracks: Track[] = prev.tracks.map((track) => ({ ...track, clips: [...track.clips] }));
      const newVideo: Track[] = [];
      const newAudio: Track[] = [];
      const allTracks = () => [...tracks, ...newVideo, ...newAudio];
      const makeTrack = (type: 'video' | 'audio'): Track => {
        const number = nextTrackNumber(allTracks(), type);
        const track: Track = {
          id: `${type}-${number}`,
          type,
          name: `${type === 'video' ? '视频' : '音频'} ${number}`,
          muted: false,
          volume: 100,
          clips: [],
        };
        (type === 'video' ? newVideo : newAudio).push(track);
        return track;
      };
      const clipIds: string[] = [];
      let lastTrackId: string | undefined;
      const pushClip = (track: Track, source: Source, at: number): number => {
        const clip = createClip(source, at, fps);
        if (!clip) return 0;
        track.clips.push(clip);
        clipIds.push(clip.id);
        lastTrackId = track.id;
        return clip.duration;
      };
      const trackEnd = (track: Track) =>
        track.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
      const hasRoom = (track: Track, at: number, duration: number) =>
        !track.clips.some((clip) => clip.start < at + duration && clip.start + clip.duration > at);
      const visual = ordered.filter(isVisualSource);
      const audio = ordered.filter((item) => item.type === 'audio');
      if (mode === 'layer') {
        // 作为层：每个画面素材各占一条新视频轨，同一帧叠放；新轨块按素材顺序排在现有轨之前（第一项在最上层）。
        for (const source of visual) pushClip(makeTrack('video'), source, start);
        for (const source of audio) pushClip(makeTrack('audio'), source, start);
      } else {
        // 作为序列：同类素材同轨首尾相接；新轨块前置/音频追加。
        const placeSequence = (items: Source[], type: 'video' | 'audio') => {
          if (!items.length) return;
          let track: Track | undefined;
          let cursor = start;
          if (target === 'append') {
            track = options.trackId
              ? allTracks().find((item) => item.id === options.trackId && item.type === type)
              : undefined;
            if (track) cursor = trackEnd(track);
            else track = makeTrack(type);
          } else if (target === 'new') {
            track = makeTrack(type);
          } else {
            const firstClip = createClip(items[0], start, fps);
            track = allTracks().find(
              (item) => item.type === type && hasRoom(item, start, firstClip ? firstClip.duration : 1),
            );
            if (!track) track = makeTrack(type);
          }
          for (const source of items) {
            const at = cursor;
            const duration = pushClip(track, source, at);
            cursor = at + Math.max(1, duration);
          }
        };
        placeSequence(visual, 'video');
        placeSequence(audio, 'audio');
      }
      const merged = [...newVideo, ...tracks, ...newAudio];
      const nextProject = clampFrameFor(syncReviewSequence(syncLinkedClips(prev, { ...base, tracks: merged })));
      commit('导入并摆放素材', nextProject, clipIds, lastTrackId);
      return { ok: true, sourceIds, clipIds, trackId: lastTrackId };
    },
    importPsdLayers: (layers, projectName) => {
      if (!layers.length) return;
      const base = get().project;
      const width = Math.max(1, Math.round(layers[0].width || base.width));
      const height = Math.max(1, Math.round(layers[0].height || base.height));
      const sources: Source[] = layers.map((layer, index) => ({
        id: `psd-src-${index + 1}`,
        type: 'images',
        name: layer.name,
        path: `psd://${layer.name}`,
        fps: base.fps,
        fpsValue: base.fpsValue,
        defaultHold: Math.max(1, Math.round(layer.duration)),
        width,
        height,
        alignment: 'automatic',
        prefix: layer.name,
        missingFrames: [],
        missingCount: 0,
        assets: [
          {
            id: `psd-asset-${index + 1}`,
            name: layer.name,
            path: `psd://${layer.name}`,
            ext: 'png',
            size: 0,
            frameNumber: 1,
            originalUrl: layer.dataUrl,
            proxyUrl: null,
            proxyPath: null,
            thumbUrl: layer.dataUrl,
            thumbPath: null,
            width,
            height,
            hasAlpha: true,
          },
        ],
      }));
      const tracks: Track[] = layers.map((layer, index) => {
        const duration = Math.max(1, Math.round(layer.duration));
        return {
          id: `psd-track-${layers.length - index}`,
          type: 'video',
          name: layer.name,
          muted: false,
          volume: 100,
          clips: [
            {
              id: `psd-clip-${index + 1}`,
              sourceId: `psd-src-${index + 1}`,
              type: 'images',
              name: layer.name,
              start: 0,
              duration,
              inFrame: 1,
              outFrame: 1,
              opacity: Math.max(0, Math.min(1, layer.opacity)),
              crop: zeroCrop(),
              transform: { scale: 1, x: 0, y: 0 },
              keyframes: [],
              holds: { [`psd-asset-${index + 1}`]: duration },
            },
          ],
        };
      });
      mutate('导入 PSD 分层', (project) => ({
        ...project,
        name: projectName,
        width,
        height,
        sources,
        tracks,
        currentFrame: 0,
        markers: [],
        sequences: [],
        montage: undefined,
        viewports: [null],
      }));
      const first = tracks[0]?.clips[0]?.id || null;
      set({
        selectedClipId: first,
        selectedClipIds: first ? [first] : [],
        selectedTrackId: tracks[0]?.id,
        playing: false,
      });
    },
    updateSource: (sourceId, patch) =>
      set((state) => ({
        project: {
          ...state.project,
          sources: state.project.sources.map((source) =>
            source.id === sourceId ? ({ ...source, ...patch } as Source) : source,
          ),
        },
      })),
    setSourceAlignment: (sourceId, alignment) =>
      mutate('设置画面对齐', (project) => ({
        ...project,
        sources: project.sources.map((source) =>
          source.id === sourceId ? ({ ...source, alignment } as Source) : source,
        ),
      })),
    addClip: (sourceId, trackId, start, range) => {
      const state = get();
      // T16/ADR-0002：防绕过——审片只读时间线结构；直接调用也必须被拒（不入历史、不改 project）。
      if (!canEditTimeline(state.editorMode)) return null;
      const source = state.project.sources.find((item) => item.id === sourceId);
      if (!source) return null;
      const clip = createClip(source, start == null ? state.project.currentFrame : start, state.project.fpsValue);
      if (!clip) return null;
      if (range) {
        clip.duration = Math.max(1, Math.round(range.duration));
        if (clip.type === 'audio' || clip.type === 'video') {
          // 调用方没给 inFrame 时按 0 处理，避免 NaN 传染到 outFrame / 导出 seek 时间。
          clip.inFrame = Number.isFinite(range.inFrame) ? Math.max(0, Math.round(range.inFrame)) : 0;
          clip.outFrame = clip.inFrame + clip.duration;
        }
      }
      let targetId = trackId;
      const targetType: 'video' | 'audio' = source.type === 'audio' ? 'audio' : 'video';
      let target = targetId
        ? state.project.tracks.find((track) => track.id === targetId && track.type === targetType)
        : undefined;
      let baseTracks = state.project.tracks;
      if (!target) {
        const clipEnd = clip.start + clip.duration;
        const candidates = baseTracks.filter((track) => track.type === targetType);
        target = candidates.find(
          (track) => !track.clips.some((item) => item.start < clipEnd && item.start + item.duration > clip.start),
        );
        if (!target) {
          const number = nextTrackNumber(baseTracks, targetType);
          const created: Track = {
            id: `${targetType}-${number}`,
            type: targetType,
            name: `${targetType === 'video' ? '视频' : '音频'} ${number}`,
            muted: false,
            volume: 100,
            clips: [],
          };
          baseTracks = targetType === 'video' ? [created, ...baseTracks] : [...baseTracks, created];
          target = created;
        }
        targetId = target.id;
      }
      const project = updateTracks({ ...state.project, tracks: baseTracks }, (tracks) =>
        tracks.map((track) => (track.id === targetId ? { ...track, clips: [...track.clips, clip] } : track)),
      );
      set({
        project,
        history: {
          past: [
            ...state.history.past,
            {
              project: state.project,
              label: '添加片段',
              selectedClipId: state.selectedClipId,
              capability: currentCapability(),
            },
          ].slice(-HISTORY_LIMIT),
          future: [],
          lastKey: null,
          lastTime: Date.now(),
        },
        selectedClipId: clip.id,
        selectedClipIds: [clip.id],
        selectedTrackId: targetId,
      });
      return clip.id;
    },
    cleanupUnusedSources: () => {
      const project = get().project;
      // 与检查器“未入轨”标签共用同一口径：只被嵌套序列引用的素材同样受保护。
      const used = collectUsedSourceIds(project);
      const unused = project.sources.filter((source) => !used.has(source.id));
      if (!unused.length) return 0;
      mutate(`清理未使用素材（${unused.length}）`, (current) => ({
        ...current,
        sources: current.sources.filter((source) => used.has(source.id)),
      }));
      return unused.length;
    },
    removeSource: (sourceId) => {
      const project = get().project;
      const used = collectUsedSourceIds(project).has(sourceId);
      if (used) return false;
      mutate('移除素材', (current) => ({
        ...current,
        sources: current.sources.filter((source) => source.id !== sourceId),
      }));
      return true;
    },
    removeClip: (clipId) => {
      const before = get();
      const removing = findClip({ ...before.project, tracks: activeTracksFor(before) }, clipId);
      if (!removing) return;
      const group = removing.clip.linkGroupId;
      mutate('删除片段', (project) =>
        cleanupOrphans(
          updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.filter((clip) => clip.id !== clipId && (!group || clip.linkGroupId !== group)),
            })),
          ),
        ),
      );
      const next = get();
      if (next.selectedClipIds.includes(clipId)) {
        const ids = next.selectedClipIds.filter((id) => id !== clipId);
        set({ selectedClipIds: ids, selectedClipId: ids[ids.length - 1] || null });
      }
      const nextTracks = activeTracksFor(next);
      if (!nextTracks.some((track) => track.id === next.selectedTrackId)) {
        set({ selectedTrackId: nextTracks.find((track) => track.type === 'video')?.id || 'video-1' });
      }
    },
    selectClip: (clipId, options) => {
      const state = get();
      if (!clipId) {
        set({ selectedClipId: null, selectedClipIds: [] });
        return;
      }
      if (options?.toggle) {
        const ids = state.selectedClipIds.includes(clipId)
          ? state.selectedClipIds.filter((id) => id !== clipId)
          : [...state.selectedClipIds, clipId];
        set({ selectedClipIds: ids, selectedClipId: ids[ids.length - 1] || null });
        return;
      }
      if (options?.additive) {
        const ids = state.selectedClipIds.includes(clipId) ? state.selectedClipIds : [...state.selectedClipIds, clipId];
        set({ selectedClipIds: ids, selectedClipId: clipId });
        return;
      }
      set({ selectedClipId: clipId, selectedClipIds: [clipId] });
    },
    setSelectedClips: (clipIds) => {
      const unique = [...new Set(clipIds)];
      set({ selectedClipIds: unique, selectedClipId: unique[unique.length - 1] || null });
    },
    selectAllClips: () => {
      const ids = get().project.tracks.flatMap((track) => track.clips.map((clip) => clip.id));
      set({ selectedClipIds: ids, selectedClipId: ids[ids.length - 1] || null });
    },
    invertClipSelection: () => {
      const state = get();
      const all = state.project.tracks.flatMap((track) => track.clips.map((clip) => clip.id));
      const ids = all.filter((id) => !state.selectedClipIds.includes(id));
      set({ selectedClipIds: ids, selectedClipId: ids[ids.length - 1] || null });
    },
    clearClipSelection: () => set({ selectedClipId: null, selectedClipIds: [] }),
    setClipsDuration: (clipIds, duration) => {
      const target = Math.max(1, Math.round(duration));
      const wanted = new Set(clipIds);
      mutate('批量修改持续帧数', (project) => ({
        ...project,
        tracks: project.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((clip) => {
            if (!wanted.has(clip.id)) return clip;
            const sequenceTotal =
              clip.type === 'sequence'
                ? Math.max(
                    0,
                    ...(project.sequences || [])
                      .filter((sequence) => sequence.id === clip.sequenceId)
                      .flatMap((sequence) =>
                        sequence.tracks.flatMap((item) => item.clips.map((child) => child.start + child.duration)),
                      ),
                  )
                : 0;
            const maxDuration =
              clip.type === 'images'
                ? undefined
                : clip.type === 'sequence'
                  ? Math.max(1, sequenceTotal - clip.inFrame)
                  : Math.max(1, (clip.outFrame ?? clip.duration) - clip.inFrame);
            const next = maxDuration ? Math.min(target, maxDuration) : target;
            if (clip.type === 'sequence') return { ...clip, duration: next, outFrame: clip.inFrame + next - 1 };
            return { ...clip, duration: next };
          }),
        })),
      }));
    },
    addMarker: (note, color) => {
      const id = makeId('marker');
      mutate('添加标注', (project) => ({
        ...project,
        markers: [
          ...(project.markers || []),
          {
            id,
            frame: Math.max(0, Math.round(project.currentFrame)),
            note: note ?? '',
            color: color ?? '#f0c27d',
          },
        ].sort((a, b) => a.frame - b.frame),
      }));
      return id;
    },
    updateMarker: (markerId, patch) =>
      mutate(
        '修改标注',
        (project) => ({
          ...project,
          markers: (project.markers || [])
            .map((marker) =>
              marker.id === markerId
                ? {
                    ...marker,
                    frame: patch.frame == null ? marker.frame : Math.max(0, Math.round(patch.frame)),
                    note: patch.note == null ? marker.note : patch.note,
                    color: patch.color == null ? marker.color : patch.color,
                  }
                : marker,
            )
            .sort((a, b) => a.frame - b.frame),
        }),
        `marker:${markerId}`,
      ),
    removeMarker: (markerId) =>
      mutate('删除标注', (project) => ({
        ...project,
        markers: (project.markers || []).filter((marker) => marker.id !== markerId),
      })),
    setEditorMode: (mode) => set({ editorMode: mode }),
    setTimeDisplay: (mode) => {
      window.localStorage.setItem('p12.timeDisplay', mode);
      set({ timeDisplay: mode });
    },
    selectTrack: (trackId) => set({ selectedTrackId: trackId }),
    toggleSolo: (trackId) =>
      mutate('独奏轨道', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => (track.id === trackId ? { ...track, solo: !track.solo } : track)),
        ),
      ),
    toggleMute: (trackId) =>
      mutate('静音轨道', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => (track.id === trackId ? { ...track, muted: !track.muted } : track)),
        ),
      ),
    setTrackVolume: (trackId, volume) =>
      mutate(
        '调整轨道音量',
        (project) =>
          updateTracks(project, (tracks) =>
            tracks.map((track) =>
              track.id === trackId
                ? { ...track, volume: Math.max(0, Math.min(200, Math.round(Number(volume) || 0))) }
                : track,
            ),
          ),
        `volume:${trackId}`,
      ),
    addTrack: (type) =>
      mutate(type === 'video' ? '添加视频轨' : '添加音频轨', (project) => {
        const number = nextTrackNumber(project.tracks, type);
        const track: Track = {
          id: `${type}-${number}`,
          type,
          name: `${type === 'video' ? '视频' : '音频'} ${number}`,
          muted: false,
          volume: 100,
          clips: [],
        };
        const tracks = type === 'video' ? [track, ...project.tracks] : [...project.tracks, track];
        return { ...project, tracks };
      }),
    removeTrack: (trackId) => {
      const state = get();
      const tracks = activeTracksFor(state);
      const track = tracks.find((item) => item.id === trackId);
      if (!track) return false;
      const remaining = tracks.filter((item) => item.id !== trackId);
      // 至少保留一条视频轨，避免时间线失去落点。
      if (!remaining.some((item) => item.type === 'video')) return false;
      // 轨道上的片段一起删除，并清理失去引用的素材与视口槽位。
      mutate('删除轨道', (project) =>
        cleanupOrphans({
          ...project,
          tracks: project.tracks.filter((item) => item.id !== trackId),
        }),
      );
      const next = get();
      const alive = new Set(next.project.tracks.flatMap((item) => item.clips.map((clip) => clip.id)));
      const ids = next.selectedClipIds.filter((id) => alive.has(id));
      if (ids.length !== next.selectedClipIds.length) {
        set({ selectedClipIds: ids, selectedClipId: ids[ids.length - 1] || null });
      }
      if (state.selectedTrackId === trackId) {
        set({ selectedTrackId: next.project.tracks.find((item) => item.type === 'video')?.id || 'video-1' });
      }
      return true;
    },
    moveClip: (clipId, trackId, start) =>
      mutate(
        '移动片段',
        (project) => {
          const found = findClip(project, clipId);
          if (!found) return project;
          const target = project.tracks.find((track) => track.id === trackId);
          if (!target) return project;
          if ((found.clip.type === 'audio') !== (target.type === 'audio')) return project;
          const crossTrack = found.track.id !== trackId;
          const desired = crossTrack ? resolveInsertStart(target.clips, clipId, start, found.clip.duration) : start;
          const moved: Clip = { ...found.clip, start: Math.max(0, Math.round(desired)) };
          return updateTracks(project, (tracks) =>
            tracks.map((track) => {
              const without = track.clips.filter((clip) => clip.id !== clipId);
              if (track.id !== trackId) return { ...track, clips: without };
              const next = [...without, moved];
              const unique = next.filter((clip, index) => next.findIndex((item) => item.id === clip.id) === index);
              return { ...track, clips: unique };
            }),
          );
        },
        `move:${clipId}`,
      ),
    moveClips: (moves) =>
      mutate(
        '移动多个片段',
        (project) => {
          let next = project;
          for (const move of moves) {
            const found = findClip(next, move.clipId);
            if (!found) continue;
            const target = next.tracks.find((track) => track.id === move.trackId);
            if (!target) continue;
            if ((found.clip.type === 'audio') !== (target.type === 'audio')) continue;
            const crossTrack = found.track.id !== move.trackId;
            const desired = crossTrack
              ? resolveInsertStart(target.clips, move.clipId, move.start, found.clip.duration)
              : move.start;
            const moved: Clip = { ...found.clip, start: Math.max(0, Math.round(desired)) };
            next = updateTracks(next, (tracks) =>
              tracks.map((track) => {
                const without = track.clips.filter((clip) => clip.id !== move.clipId);
                if (track.id !== move.trackId) return { ...track, clips: without };
                const unique = [...without, moved].filter(
                  (clip, index, all) => all.findIndex((item) => item.id === clip.id) === index,
                );
                return { ...track, clips: unique };
              }),
            );
          }
          return next;
        },
        `move-many:${moves.map((move) => move.clipId).join(',')}`,
      ),
    trimClip: (clipId, edge, deltaFrames) =>
      mutate(
        '裁剪片段',
        (project) => {
          const found = findClip(project, clipId);
          if (!found) return project;
          const { clip, track } = found;
          const source = project.sources.find((item) => item.id === clip.sourceId);
          if (clip.type === 'video' || clip.type === 'audio' || clip.type === 'fbx' || clip.type === 'sequence') {
            const delta = Math.round(deltaFrames);
            if (delta === 0) return project;
            if (edge === 'left') {
              const maxDelta = clip.duration - 1;
              // 向左扩时，起点最多到 0；不能让“起点被夹住、时长却继续增加”，否则右端会跟着伸长。
              const applied = Math.max(-clip.start, -clip.inFrame, Math.min(maxDelta, delta));
              if (!applied) return project;
              const next: Clip = {
                ...clip,
                start: Math.max(0, clip.start + applied),
                inFrame: clip.inFrame + applied,
                duration: clip.duration - applied,
              };
              return updateTracks(project, (tracks) =>
                tracks.map((item) =>
                  item.id === track.id ? { ...item, clips: item.clips.map((c) => (c.id === clipId ? next : c)) } : item,
                ),
              );
            }
            const sequenceTotal =
              clip.type === 'sequence'
                ? Math.max(
                    1,
                    Math.max(
                      0,
                      ...(project.sequences || [])
                        .filter((sequence) => sequence.id === clip.sequenceId)
                        .flatMap((sequence) =>
                          sequence.tracks.flatMap((item) => item.clips.map((child) => child.start + child.duration)),
                        ),
                    ),
                  )
                : 0;
            const sourceDuration =
              clip.type === 'sequence'
                ? sequenceTotal
                : source && (source.type === 'video' || source.type === 'audio' || source.type === 'fbx')
                  ? Math.max(1, Math.round(source.duration * project.fpsValue))
                  : clip.outFrame;
            const maxExtend = Math.max(1, sourceDuration - clip.outFrame);
            const applied = Math.max(-clip.duration + 1, Math.min(maxExtend, delta));
            if (!applied) return project;
            const next: Clip = {
              ...clip,
              outFrame: clip.outFrame + applied,
              duration: clip.duration + applied,
            };
            return updateTracks(project, (tracks) =>
              tracks.map((item) =>
                item.id === track.id ? { ...item, clips: item.clips.map((c) => (c.id === clipId ? next : c)) } : item,
              ),
            );
          }
          if (clip.type !== 'images') return project;
          if (!isImageSource(source)) return project;
          const frames = imageFrames(source, clip);
          const delta = Math.round(deltaFrames);
          if (frames.length === 1) {
            // 单张静帧没有“下一帧”可裁，按 PR 静帧逻辑直接改这一张的持续帧数。
            const frame = frames[0];
            const assetId = frame.assetId;
            if (!assetId) return project;
            const hold = Math.max(1, Math.round(clip.holds?.[assetId] ?? frame.hold ?? source.defaultHold ?? 1));
            if (!delta) return project;
            if (edge === 'left') {
              const applied = Math.max(-clip.start, -(hold - 1), Math.min(hold - 1, delta));
              if (!applied) return project;
              const next: ImageClip = {
                ...clip,
                start: Math.max(0, clip.start + applied),
                duration: Math.max(1, clip.duration - applied),
                holds: { ...(clip.holds || {}), [assetId]: hold - applied },
              };
              return updateTracks(project, (tracks) =>
                tracks.map((item) =>
                  item.id === track.id ? { ...item, clips: item.clips.map((c) => (c.id === clipId ? next : c)) } : item,
                ),
              );
            }
            const applied = Math.max(-(hold - 1), Math.min(9999, delta));
            if (!applied) return project;
            const next: ImageClip = {
              ...clip,
              duration: Math.max(1, clip.duration + applied),
              holds: { ...(clip.holds || {}), [assetId]: hold + applied },
            };
            return updateTracks(project, (tracks) =>
              tracks.map((item) =>
                item.id === track.id ? { ...item, clips: item.clips.map((c) => (c.id === clipId ? next : c)) } : item,
              ),
            );
          }
          if (edge === 'left') {
            const remove = Math.max(0, Math.min(frames.length - 1, delta));
            if (!remove) return project;
            const removedDuration = frames.slice(0, remove).reduce((sum, frame) => sum + frame.hold, 0);
            const next: ImageClip = {
              ...clip,
              start: clip.start + removedDuration,
              duration: clip.duration - removedDuration,
              inFrame: frames[remove].frameNumber,
            };
            return updateTracks(project, (tracks) =>
              tracks.map((item) =>
                item.id === track.id ? { ...item, clips: item.clips.map((c) => (c.id === clipId ? next : c)) } : item,
              ),
            );
          }
          const remove = Math.max(0, Math.min(frames.length - 1, delta));
          if (!remove) return project;
          const removedDuration = frames.slice(frames.length - remove).reduce((sum, frame) => sum + frame.hold, 0);
          const next: ImageClip = {
            ...clip,
            duration: clip.duration - removedDuration,
            outFrame: frames[frames.length - remove - 1].frameNumber,
          };
          return updateTracks(project, (tracks) =>
            tracks.map((item) =>
              item.id === track.id ? { ...item, clips: item.clips.map((c) => (c.id === clipId ? next : c)) } : item,
            ),
          );
        },
        `trim:${clipId}:${edge}`,
      ),
    splitClip: (clipId, frame) =>
      mutate('分割片段', (project) => {
        const found = findClip(project, clipId);
        if (!found) return project;
        const { clip, track } = found;
        const local = Math.round(frame - clip.start);
        if (local <= 0 || local >= clip.duration) return project;
        if (clip.type === 'video' || clip.type === 'audio' || clip.type === 'fbx' || clip.type === 'sequence') {
          const left: Clip = { ...clip, duration: local, outFrame: clip.inFrame + local };
          const nextLinkGroup = clip.linkGroupId ? makeId('link') : undefined;
          const right: Clip = {
            ...clip,
            id: makeId('clip'),
            start: clip.start + local,
            duration: clip.duration - local,
            inFrame: clip.inFrame + local,
            ...(nextLinkGroup ? { linkGroupId: nextLinkGroup } : {}),
          };
          let updated = updateTracks(project, (tracks) =>
            tracks.map((item) =>
              item.id === track.id
                ? { ...item, clips: item.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])) }
                : item,
            ),
          );
          if (clip.linkGroupId && nextLinkGroup) {
            updated = updateTracks(updated, (tracks) =>
              tracks.map((item) => ({
                ...item,
                clips: item.clips.flatMap((c) => {
                  if (c.id === clipId || c.linkGroupId !== clip.linkGroupId) return [c];
                  const memberLocal = Math.round(frame - c.start);
                  if (memberLocal <= 0 || memberLocal >= c.duration) return [c];
                  const leftMember: Clip = {
                    ...c,
                    duration: memberLocal,
                    ...(c.type === 'video' || c.type === 'audio' ? { outFrame: c.inFrame + memberLocal } : {}),
                  };
                  const rightMember: Clip = {
                    ...c,
                    id: makeId('clip'),
                    start: c.start + memberLocal,
                    duration: c.duration - memberLocal,
                    ...(c.type === 'video' || c.type === 'audio' ? { inFrame: c.inFrame + memberLocal } : {}),
                    linkGroupId: nextLinkGroup,
                  };
                  return [leftMember, rightMember];
                }),
              })),
            );
          }
          return splitReviewSequence(updated, clipId, right.id, local);
        }
        const source = project.sources.find((item) => item.id === clip.sourceId);
        if (clip.type !== 'images') return project;
        if (!isImageSource(source)) return project;
        const frames = imageFrames(source, clip);
        let offset = 0;
        let splitIndex = 0;
        for (let i = 0; i < frames.length; i++) {
          if (offset >= local) {
            splitIndex = i;
            break;
          }
          offset += frames[i].hold;
        }
        if (splitIndex <= 0 || splitIndex >= frames.length) return project;
        const leftDuration = offset;
        const left: ImageClip = {
          ...clip,
          duration: leftDuration,
          outFrame: frames[splitIndex - 1].frameNumber,
        };
        const right: ImageClip = {
          ...clip,
          id: makeId('clip'),
          start: clip.start + leftDuration,
          duration: clip.duration - leftDuration,
          inFrame: frames[splitIndex].frameNumber,
        };
        return updateTracks(project, (tracks) =>
          tracks.map((item) =>
            item.id === track.id
              ? { ...item, clips: item.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c])) }
              : item,
          ),
        );
      }),
    setHolds: (clipId, assetId, hold) =>
      mutate(
        '修改持续帧数',
        (project) => {
          const found = findClip(project, clipId);
          if (!found || found.clip.type !== 'images') return project;
          const source = project.sources.find((item) => item.id === found.clip.sourceId);
          if (!isImageSource(source)) return project;
          const nextHold = Math.max(1, Math.min(999, Math.round(hold)));
          const nextClip: ImageClip = {
            ...found.clip,
            holds: { ...found.clip.holds, [assetId]: nextHold },
          };
          nextClip.duration = imageDuration(source, nextClip);
          return updateTracks(project, (tracks) =>
            tracks.map((track) =>
              track.id === found.track.id
                ? { ...track, clips: track.clips.map((clip) => (clip.id === clipId ? nextClip : clip)) }
                : track,
            ),
          );
        },
        `hold:${clipId}:${assetId}`,
      ),
    setHoldsBulk: (clipId, entries) =>
      mutate('批量修改持续帧数', (project) => {
        const found = findClip(project, clipId);
        if (!found || found.clip.type !== 'images' || !entries.length) return project;
        const source = project.sources.find((item) => item.id === found.clip.sourceId);
        if (!isImageSource(source)) return project;
        const holds = { ...found.clip.holds };
        for (const entry of entries) {
          if (!entry || !entry.assetId) continue;
          holds[entry.assetId] = Math.max(1, Math.min(999, Math.round(entry.hold)));
        }
        const nextClip: ImageClip = { ...found.clip, holds };
        nextClip.duration = imageDuration(source, nextClip);
        return updateTracks(project, (tracks) =>
          tracks.map((track) =>
            track.id === found.track.id
              ? { ...track, clips: track.clips.map((clip) => (clip.id === clipId ? nextClip : clip)) }
              : track,
          ),
        );
      }),
    setClipOpacity: (clipId, opacity) =>
      mutate(
        '修改不透明度',
        (project) =>
          updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === clipId ? { ...clip, opacity: Math.max(0, Math.min(1, opacity)) } : clip,
              ),
            })),
          ),
        `opacity:${clipId}`,
      ),
    setClipTransform: (clipId, patch) =>
      mutate(
        '修改画面变换',
        (project) =>
          updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === clipId
                  ? {
                      ...clip,
                      transform: {
                        scale: Math.max(0.01, Math.min(10, patch.scale == null ? clip.transform.scale : patch.scale)),
                        x: Math.max(-200, Math.min(200, patch.x == null ? clip.transform.x : patch.x)),
                        y: Math.max(-200, Math.min(200, patch.y == null ? clip.transform.y : patch.y)),
                        rotation: Math.max(
                          -3600,
                          Math.min(3600, patch.rotation == null ? clip.transform.rotation || 0 : patch.rotation),
                        ),
                        ...mirrorFlags(clip.transform),
                        ...(patch.flipX === undefined ? {} : { flipX: !!patch.flipX }),
                        ...(patch.flipY === undefined ? {} : { flipY: !!patch.flipY }),
                      },
                    }
                  : clip,
              ),
            })),
          ),
        `transform:${clipId}`,
      ),
    toggleClipMirror: (clipId, axis) => {
      const key = mirrorKey(axis);
      mutate(`镜像画面 · ${axis === 'x' ? '水平' : '垂直'}`, (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => {
              if (clip.id !== clipId || clip.type === 'audio') return clip;
              const nextOn = !clip.transform?.[key];
              return { ...clip, transform: setMirror(clip.transform, axis, nextOn) } as Clip;
            }),
          })),
        ),
      );
    },
    toggleTrackMirror: (trackId, axis) => {
      const key = mirrorKey(axis);
      mutate(`镜像画面 · 整轨${axis === 'x' ? '水平' : '垂直'}`, (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => {
            if (track.id !== trackId) return track;
            const visual = track.clips.filter((clip) => clip.type !== 'audio');
            if (!visual.length) return track;
            const nextOn = !visual.every((clip) => !!clip.transform?.[key]);
            return {
              ...track,
              clips: track.clips.map((clip) =>
                clip.type === 'audio'
                  ? clip
                  : ({ ...clip, transform: setMirror(clip.transform, axis, nextOn) } as Clip),
              ),
            };
          }),
        ),
      );
    },
    setClipChromaKey: (clipId, key) => {
      const normalized = key ? normalizeChromaKey(key) : null;
      mutate(
        '超级键 · 片段',
        (project) =>
          updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === clipId && clip.type !== 'audio'
                  ? ({ ...clip, chromaKey: normalized || undefined } as Clip)
                  : clip,
              ),
            })),
          ),
        `chroma:${clipId}`,
      );
    },
    applyTrackChromaKey: (trackId, key) => {
      const normalized = key ? normalizeChromaKey(key) : null;
      mutate(
        '超级键 · 整轨',
        (project) =>
          updateTracks(project, (tracks) =>
            tracks.map((track) =>
              track.id !== trackId
                ? track
                : {
                    ...track,
                    clips: track.clips.map((clip) =>
                      clip.type === 'audio' ? clip : ({ ...clip, chromaKey: normalized || undefined } as Clip),
                    ),
                  },
            ),
          ),
        `chroma-track:${trackId}`,
      );
    },
    keyframeClip: (clipId, frame, properties) => {
      const props: KeyframeProperty[] =
        properties && properties.length ? properties : ['opacity', 'scale', 'x', 'y', 'rotation'];
      mutate('打关键帧', (project) => {
        const found = findClip(project, clipId);
        if (!found) return project;
        const { clip } = found;
        const at = Math.round(frame - clip.start);
        if (at < 0 || at > clip.duration) return project;
        const values: Pick<Keyframe, 'opacity' | 'scale' | 'x' | 'y' | 'rotation'> = {};
        if (props.includes('opacity')) values.opacity = clip.opacity;
        if (props.includes('scale')) values.scale = clip.transform.scale;
        if (props.includes('x')) values.x = clip.transform.x;
        if (props.includes('y')) values.y = clip.transform.y;
        if (props.includes('rotation')) values.rotation = clip.transform.rotation || 0;
        const existing = clip.keyframes.find((keyframe) => keyframe.frame === at);
        const next: Keyframe = existing
          ? { ...existing, ...values }
          : { id: makeId('kf'), frame: at, easing: 'linear', ...values };
        return updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((item) =>
              item.id === clipId
                ? {
                    ...item,
                    keyframes: (existing
                      ? item.keyframes.map((keyframe) => (keyframe.id === existing.id ? next : keyframe))
                      : [...item.keyframes, next]
                    ).sort((a, b) => a.frame - b.frame),
                  }
                : item,
            ),
          })),
        );
      });
    },
    toggleKeyframe: (clipId, frame, properties) => {
      const props: KeyframeProperty[] =
        properties && properties.length ? properties : ['opacity', 'scale', 'x', 'y', 'rotation'];
      mutate('切换关键帧', (project) => {
        const found = findClip(project, clipId);
        if (!found) return project;
        const { clip } = found;
        const at = Math.round(frame - clip.start);
        if (at < 0 || at > clip.duration) return project;
        const existing = clip.keyframes.find((keyframe) => keyframe.frame === at);
        if (!existing) {
          const values: Pick<Keyframe, 'opacity' | 'scale' | 'x' | 'y' | 'rotation'> = {};
          if (props.includes('opacity')) values.opacity = clip.opacity;
          if (props.includes('scale')) values.scale = clip.transform.scale;
          if (props.includes('x')) values.x = clip.transform.x;
          if (props.includes('y')) values.y = clip.transform.y;
          if (props.includes('rotation')) values.rotation = clip.transform.rotation || 0;
          const next: Keyframe = { id: makeId('kf'), frame: at, easing: 'linear', ...values };
          return updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.map((item) =>
                item.id === clipId
                  ? { ...item, keyframes: [...item.keyframes, next].sort((a, b) => a.frame - b.frame) }
                  : item,
              ),
            })),
          );
        }
        const next: Keyframe = { ...existing };
        const anyPresent = props.some((property) => next[property] != null);
        if (anyPresent) {
          for (const property of props) delete next[property];
        } else {
          if (props.includes('opacity')) next.opacity = clip.opacity;
          if (props.includes('scale')) next.scale = clip.transform.scale;
          if (props.includes('x')) next.x = clip.transform.x;
          if (props.includes('y')) next.y = clip.transform.y;
          if (props.includes('rotation')) next.rotation = clip.transform.rotation || 0;
        }
        const hasChannels =
          next.opacity != null || next.scale != null || next.x != null || next.y != null || next.rotation != null;
        if (!hasChannels) {
          return updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.map((item) =>
                item.id === clipId
                  ? { ...item, keyframes: item.keyframes.filter((keyframe) => keyframe.id !== existing.id) }
                  : item,
              ),
            })),
          );
        }
        return updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((item) =>
              item.id === clipId
                ? {
                    ...item,
                    keyframes: item.keyframes.map((keyframe) => (keyframe.id === existing.id ? next : keyframe)),
                  }
                : item,
            ),
          })),
        );
      });
    },
    pasteKeyframe: (clipId, frame, source) =>
      mutate('粘贴关键帧', (project) => {
        const found = findClip(project, clipId);
        if (!found) return project;
        const at = Math.max(0, Math.min(found.clip.duration, Math.round(frame - found.clip.start)));
        const existing = found.clip.keyframes.find((keyframe) => keyframe.frame === at);
        const channels: Partial<Keyframe> = {};
        if (source.opacity != null) channels.opacity = source.opacity;
        if (source.scale != null) channels.scale = source.scale;
        if (source.x != null) channels.x = source.x;
        if (source.y != null) channels.y = source.y;
        const next: Keyframe = existing
          ? { ...existing, ...channels, easing: source.easing }
          : { id: makeId('kf'), frame: at, easing: source.easing, ...channels };
        return updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((item) =>
              item.id === clipId
                ? {
                    ...item,
                    keyframes: (existing
                      ? item.keyframes.map((keyframe) => (keyframe.id === existing.id ? next : keyframe))
                      : [...item.keyframes, next]
                    ).sort((a, b) => a.frame - b.frame),
                  }
                : item,
            ),
          })),
        );
      }),
    updateKeyframe: (clipId, keyframeId, patch) =>
      mutate(
        '修改关键帧',
        (project) =>
          updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === clipId
                  ? {
                      ...clip,
                      keyframes: clip.keyframes
                        .map((keyframe) =>
                          keyframe.id === keyframeId
                            ? {
                                ...keyframe,
                                frame: patch.frame == null ? keyframe.frame : Math.round(patch.frame),
                                opacity:
                                  patch.opacity == null ? keyframe.opacity : Math.max(0, Math.min(1, patch.opacity)),
                                scale: patch.scale == null ? keyframe.scale : Math.max(0.01, patch.scale),
                                x: patch.x == null ? keyframe.x : patch.x,
                                y: patch.y == null ? keyframe.y : patch.y,
                                easing: patch.easing || keyframe.easing,
                              }
                            : keyframe,
                        )
                        .sort((a, b) => a.frame - b.frame),
                    }
                  : clip,
              ),
            })),
          ),
        `keyframe:${clipId}:${keyframeId}`,
      ),
    removeKeyframe: (clipId, keyframeId) =>
      mutate('删除关键帧', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) =>
              clip.id === clipId
                ? { ...clip, keyframes: clip.keyframes.filter((keyframe) => keyframe.id !== keyframeId) }
                : clip,
            ),
          })),
        ),
      ),
    setCrop: (crop) =>
      mutate(
        '全局 Crop',
        (project) => ({
          ...project,
          crop: clampCrop({
            left: crop.left == null ? project.crop.left : crop.left,
            top: crop.top == null ? project.crop.top : crop.top,
            right: crop.right == null ? project.crop.right : crop.right,
            bottom: crop.bottom == null ? project.crop.bottom : crop.bottom,
          }),
        }),
        'crop:global',
      ),
    setClipAlignment: (clipId, alignment) =>
      mutate('片段对齐', (project) => ({
        ...project,
        tracks: project.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((clip) => {
            if (clip.id !== clipId) return clip;
            if (alignment == null) {
              const next = { ...clip };
              delete next.alignment;
              return next;
            }
            return { ...clip, alignment };
          }),
        })),
      })),
    linkClips: (clipIds) => {
      const ids = [...new Set(clipIds)];
      if (ids.length < 2) return;
      const valid = ids.filter((id) => {
        const clip = findClip(get().project, id)?.clip;
        return clip && (clip.type === 'video' || clip.type === 'audio');
      });
      if (valid.length < 2) return;
      const groupId = makeId('link');
      mutate('链接片段', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => (valid.includes(clip.id) ? { ...clip, linkGroupId: groupId } : clip)),
          })),
        ),
      );
    },
    unlinkClip: (clipId) => {
      const found = findClip(get().project, clipId);
      const group = found?.clip.linkGroupId;
      if (!group) return;
      mutate('解除链接', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => {
              if (clip.linkGroupId !== group) return clip;
              const next = { ...clip };
              delete next.linkGroupId;
              return next;
            }),
          })),
        ),
      );
    },
    applyClipEffect: (clipId, preset, strength) =>
      mutate('应用效果预设', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) =>
              clip.id === clipId
                ? ({ ...clip, ...buildEffectPatch(clip, preset, strength, () => makeId('kf')) } as Clip)
                : clip,
            ),
          })),
        ),
      ),
    applyTrackEffect: (trackId, preset, strength) =>
      mutate('应用轨道效果', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) =>
            track.id !== trackId
              ? track
              : {
                  ...track,
                  clips: track.clips.map((clip) =>
                    clip.type === 'audio'
                      ? clip
                      : ({ ...clip, ...buildEffectPatch(clip, preset, strength, () => makeId('kf')) } as Clip),
                  ),
                },
          ),
        ),
      ),
    applyTrackAudioFade: (trackId, fadeIn, fadeOut) =>
      mutate('应用轨道淡入淡出', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) =>
            track.id !== trackId
              ? track
              : {
                  ...track,
                  clips: track.clips.map((clip) => {
                    if (clip.type === 'images') return clip;
                    const clamp = (value: number) => Math.max(0, Math.min(9999, Math.round(value)));
                    return { ...clip, fadeIn: clamp(fadeIn), fadeOut: clamp(fadeOut) } as Clip;
                  }),
                },
          ),
        ),
      ),
    resetClipEffect: (clipId) =>
      mutate('重置片段效果', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) =>
              clip.id === clipId ? ({ ...clip, ...resetEffectPatch(clip) } as Clip) : clip,
            ),
          })),
        ),
      ),
    setClipFade: (clipId, patch) =>
      mutate(
        '片段淡入淡出',
        (project) =>
          updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.map((clip) => {
                if (clip.id !== clipId) return clip;
                const clamp = (value: number | undefined, fallback: number) =>
                  value == null ? fallback : Math.max(0, Math.min(9999, Math.round(value)));
                const fadeIn = clamp(patch.fadeIn, clip.fadeIn ?? 0);
                const fadeOut = clamp(patch.fadeOut, clip.fadeOut ?? 0);
                const next = { ...clip };
                if (fadeIn > 0) next.fadeIn = fadeIn;
                else delete next.fadeIn;
                if (fadeOut > 0) next.fadeOut = fadeOut;
                else delete next.fadeOut;
                return next;
              }),
            })),
          ),
        `fade:${clipId}`,
      ),
    setClipTransition: (clipId, transition) =>
      mutate('片段转场', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => {
              if (clip.id !== clipId) return clip;
              if (!transition) {
                const next = { ...clip };
                delete next.transitionIn;
                return next;
              }
              return {
                ...clip,
                transitionIn: {
                  type: transition.type,
                  duration: Math.max(1, Math.min(240, Math.round(transition.duration))),
                },
              };
            }),
          })),
        ),
      ),
    setClipCrop: (clipId, crop) =>
      mutate(
        '片段 Crop',
        (project) =>
          updateTracks(project, (tracks) =>
            tracks.map((track) => ({
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === clipId
                  ? {
                      ...clip,
                      crop: clampCrop({
                        left: crop.left == null ? clip.crop.left : crop.left,
                        top: crop.top == null ? clip.crop.top : crop.top,
                        right: crop.right == null ? clip.crop.right : crop.right,
                        bottom: crop.bottom == null ? clip.crop.bottom : crop.bottom,
                      }),
                    }
                  : clip,
              ),
            })),
          ),
        `clip-crop:${clipId}`,
      ),
    resetClipCrop: (clipId) =>
      mutate('重置片段 Crop', (project) =>
        updateTracks(project, (tracks) =>
          tracks.map((track) => ({
            ...track,
            clips: track.clips.map((clip) => (clip.id === clipId ? { ...clip, crop: zeroCrop() } : clip)),
          })),
        ),
      ),
    setProjectSize: (width, height) =>
      // 只改底片分辨率：不触碰 clip.start / duration / keyframes / 时间线结构。
      mutate(
        '修改画面尺寸',
        (project) => ({
          ...project,
          width: Math.max(64, Math.min(7680, Math.round(width / 2) * 2)),
          height: Math.max(64, Math.min(4320, Math.round(height / 2) * 2)),
        }),
        'project-size',
      ),
    setExportRange: (range) => mutate('设置导出范围', (project) => ({ ...project, exportRange: range })),
    setName: (name) => mutate('重命名序列', (project) => ({ ...project, name }), 'name'),
    endInteraction: () => set((state) => ({ history: { ...state.history, lastKey: null, lastTime: 0 } })),
    undo: () => {
      const state = get();
      const entry = state.history.past[state.history.past.length - 1];
      if (!entry || !entry.capability) return;
      const rest = state.history.past.slice(0, -1);
      const project = restore(entry.project, entry.selectedClipId);
      set({
        history: {
          past: rest,
          future: [
            {
              project: state.project,
              label: entry.label,
              selectedClipId: state.selectedClipId,
              capability: entry.capability,
            },
            ...state.history.future,
          ].slice(0, HISTORY_LIMIT),
          lastKey: null,
          lastTime: 0,
        },
        project,
      });
    },
    redo: () => {
      const state = get();
      const entry = state.history.future[0];
      if (!entry || !entry.capability) return;
      const rest = state.history.future.slice(1);
      const project = restore(entry.project, entry.selectedClipId);
      set({
        history: {
          past: [
            ...state.history.past,
            {
              project: state.project,
              label: entry.label,
              selectedClipId: state.selectedClipId,
              capability: entry.capability,
            },
          ].slice(-HISTORY_LIMIT),
          future: rest,
          lastKey: null,
          lastTime: 0,
        },
        project,
      });
    },
    totalDuration: () => timelineDuration(get().project.tracks),
  };

  // ————————————————— P2a：统一命令入口 executeCommand/Result 与旧 action facade —————————————————
  const fail = <T>(
    reason: 'forbidden' | 'invalid' | 'failed',
    message: string,
    capability?: Capability,
  ): CommandResult<T> => {
    set({ commandError: { seq: ++commandErrorSeq, message } });
    return capability ? { ok: false, reason, capability, message } : { ok: false, reason, message };
  };

  const executeCommand = <T = unknown>(command: ProjectCommand): CommandResult<T> => {
    const state = get();
    const type = command && typeof command === 'object' ? command.type : undefined;
    if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(COMMANDS, type)) {
      return fail<T>('invalid', `未知命令：${String(type)}；请刷新界面后重试。`);
    }
    const def = COMMANDS[type];
    // 历史命令：先看栈顶条目；空栈是幂等 no-op；非空但缺 capability 的条目由授权拒绝（不 fallback）。
    const isUndo = type === 'history.undo';
    const historyEntry =
      def.dynamic === 'history'
        ? isUndo
          ? state.history.past[state.history.past.length - 1]
          : state.history.future[0]
        : undefined;
    if (def.dynamic === 'history' && !historyEntry) return { ok: true, value: undefined as T };
    const auth = authorizeCommand(
      state.editorMode,
      type,
      command,
      def.dynamic === 'history' ? { historyCapability: historyEntry?.capability } : undefined,
      canCapability,
    );
    if (!auth.ok) return fail<T>(auth.reason, auth.message, auth.capability ?? undefined);
    const invalid = (detail: string) => fail<T>('invalid', `无法执行「${def.label}」：${detail}`);
    // 轻量入参校验：授权之后才检查，保证审片下空/坏参数也先得到 forbidden。
    if (type === 'media.addSource') {
      const source = command.source as { id?: unknown } | null | undefined;
      if (!source || typeof source !== 'object' || typeof source.id !== 'string' || !source.id) {
        return invalid('缺少素材对象或素材 id。');
      }
    }
    if (type === 'media.updateSource') {
      if (typeof command.sourceId !== 'string' || !command.sourceId) return invalid('缺少要修改的素材 id。');
      if (!command.patch || typeof command.patch !== 'object' || Array.isArray(command.patch)) {
        return invalid('缺少要修改的素材内容。');
      }
      if (!state.project.sources.some((source) => source.id === command.sourceId)) {
        return invalid('目标素材不存在；请刷新素材库后重试。');
      }
    }
    if (type === 'media.placeImportedSources' || type === 'timeline.placeImportedSources') {
      if (!Array.isArray(command.sources)) return invalid('缺少素材列表。');
      if (command.options != null && (typeof command.options !== 'object' || Array.isArray(command.options))) {
        return invalid('摆放选项格式不正确。');
      }
    }
    if (type === 'timeline.importPsdLayers') {
      if (!Array.isArray(command.layers)) return invalid('缺少 PSD 图层列表。');
      if (command.layers.length === 0) return invalid('PSD 中没有可导入的图层。');
    }
    const raw = rawActions as unknown as Record<string, (...args: unknown[]) => unknown>;
    commandStack.push(auth.capability);
    let thrown: unknown = null;
    let value: unknown;
    try {
      value = raw[def.action](...def.args.map((key) => command[key]));
    } catch (error) {
      thrown = error;
    }
    commandStack.pop();
    if (thrown) {
      const detail = thrown instanceof Error ? thrown.message : String(thrown);
      return fail<T>('failed', `执行「${def.label}」失败：${detail}。请检查输入后重试。`, auth.capability);
    }
    const unchanged = get().project === state.project;
    // 旧 action 以 falsy 表示业务失败：映射为 invalid 并统一提示；facade 再按旧约定返回兜底值。
    if (type === 'timeline.addClip' && typeof value !== 'string') {
      return invalid('片段未能添加：素材不存在、无法创建片段，或缺少时间线编辑能力。');
    }
    if (type === 'timeline.nestClips' && typeof value !== 'string') {
      return invalid('未找到可合并的普通视频/图片/FBX 片段（序列片段不能再次嵌套）。');
    }
    if (type === 'timeline.createMontageCollection' && typeof value !== 'string') {
      return invalid('请选择 2–4 个可用的视频/图片/FBX 普通片段后再生成多画面集合。');
    }
    if (type === 'timeline.dissolveNestedSequence' && value !== true) {
      return invalid('目标不是嵌套序列，或其内部序列已不存在。');
    }
    if (type === 'media.removeSource' && value !== true) {
      return invalid('素材仍被时间线引用，无法移除；请先删除相关片段后再试。');
    }
    if (type === 'timeline.removeTrack' && value !== true) {
      return invalid('轨道不存在，或这是最后一条视频轨；至少保留一条视频轨。');
    }
    if (type === 'timeline.pasteClip' && unchanged) {
      return invalid('剪贴板为空，或所选目标轨道不可用。');
    }
    if (type === 'timeline.removeClip' && unchanged) return invalid('未找到要删除的片段；它可能已被删除。');
    if (
      (type === 'annotation.add' || type === 'annotation.addMarker' || type === 'timeline.importPsdLayers') &&
      unchanged
    ) {
      return invalid('当前没有可写入的时间线上下文；请退出嵌套序列或刷新工程后重试。');
    }
    return { ok: true, value: value as T };
  };

  const legacyFailure = (action: string, result: Extract<CommandResult, { ok: false }>): unknown => {
    void result;
    switch (action) {
      case 'addClip':
      case 'nestClips':
      case 'createMontageCollection':
        return null;
      case 'dissolveNestedSequence':
      case 'removeSource':
      case 'removeTrack':
        return false;
      case 'cleanupUnusedSources':
        return 0;
      case 'addAnnotation':
      case 'addMarker':
        return '';
      default:
        return undefined;
    }
  };

  const facades: Record<string, (...args: unknown[]) => unknown> = {};
  for (const def of COMMAND_LIST) {
    if (def.action === 'placeImportedSources') continue;
    facades[def.action] = (...args: unknown[]) => {
      const command: ProjectCommand = { type: def.type };
      def.args.forEach((key, index) => {
        command[key] = args[index];
      });
      const result = executeCommand(command);
      return result.ok ? result.value : legacyFailure(def.action, result);
    };
  }
  // 落位双命令：target==='library' 走 media.stage，其余走 timeline.edit；失败保持旧 PlacementOutcome 语义。
  facades.placeImportedSources = (sources: unknown, options?: unknown) => {
    const target = options && typeof options === 'object' ? (options as { target?: unknown }).target : undefined;
    const type = target === 'library' ? 'media.placeImportedSources' : 'timeline.placeImportedSources';
    const result = executeCommand<PlacementOutcome>({ type, sources, options });
    if (result.ok) return result.value;
    if (result.reason === 'invalid') return { ok: false, reason: 'empty', message: result.message };
    return {
      ok: false,
      reason: type === 'media.placeImportedSources' ? 'forbidden-media-stage' : 'need-timeline-edit',
      message: result.message,
    };
  };

  return {
    ...rawActions,
    ...facades,
    executeCommand,
    commandError: null,
  } as unknown as EditorState;
});

export function selectedClip(state: EditorState): Clip | null {
  if (!state.selectedClipId) return null;
  const tracks = state.scopeSequenceId
    ? (state.project.sequences || []).find((item) => item.id === state.scopeSequenceId)?.tracks || []
    : state.project.tracks;
  for (const track of tracks) {
    const clip = track.clips.find((item) => item.id === state.selectedClipId);
    if (clip) return clip;
  }
  return null;
}

export function selectedClipEnd(state: EditorState): number {
  const clip = selectedClip(state);
  return clip ? clip.start + clip.duration : 0;
}

export function canUndo(state: EditorState): boolean {
  return state.history.past.length > 0;
}

export function canRedo(state: EditorState): boolean {
  return state.history.future.length > 0;
}

export function projectOutputSize(project: Project): { width: number; height: number } {
  return cropSize(project);
}
