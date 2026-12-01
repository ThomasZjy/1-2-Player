import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Compositor } from '../lib/compositor';
import { AudioEngine } from '../lib/audioEngine';
import { setAudioMeterLevel } from '../lib/audioMeter';
import FbxLayer from './FbxLayer';
import PerfOverlay from './PerfOverlay';
import PaintOverlay from './PaintOverlay';
import BrushToolbox from './BrushToolbox';
import { recordPerfFrame, resetPerfStats } from '../lib/perfStats';
import { notePushedFrame, shouldPushFrameToMaya } from '../lib/mayaSync';
import { cropSize, timelineDuration } from '../lib/timeline';
import { buildReviewPlan, compositeProjectForSegment, segmentAtSourceFrame, soloProjectForSegment, transitionProjectForSegments } from '../lib/reviewSequence';
import { comboLabel } from '../lib/shortcuts';
import { useEditorStore } from '../store/editorStore';
import type { AnnotationLayer, AnnotationTool } from '../types';
import { useT } from '../lib/i18n';
import { translatePhrase } from '../lib/i18n';
const tx = translatePhrase;

function loadBrushState(): Record<string, unknown> {
  try { return JSON.parse(window.localStorage.getItem('p12.brushState') || '{}') as Record<string, unknown>; } catch { return {}; }
}

interface Props {
  compositor: Compositor;
  onExport: () => void;
  shortcuts: Record<string, string>;
  doubleClickSeekSeconds: number;
  showStats?: boolean;
  onToggleStats?: () => void;
  onHideStats?: () => void;
  annotationDuration?: number;
  immersive?: boolean;
  timelineVisible?: boolean;
  inspectorVisible?: boolean;
  onToggleTimeline?: () => void;
  onToggleInspector?: () => void;
  fbxVisible?: boolean;
  onToggleFbx?: () => void;
  onOpenMultiview?: () => void;
}

function formatTimecode(frame: number, fps: number): string {
  const rate = Math.max(1, fps || 24);
  const totalSeconds = Math.max(0, frame) / rate;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const frames = Math.floor(frame % rate);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}:${pad(frames)}`;
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = Math.floor(total % 60);
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${pad(minutes)}:${pad(secs)}`;
}

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;

function nextSpeed(current: number, direction: number): number {
  const index = SPEEDS.findIndex((value) => Math.abs(value - current) < 0.001);
  const nextIndex = Math.max(0, Math.min(SPEEDS.length - 1, (index < 0 ? SPEEDS.indexOf(1) : index) + direction));
  return SPEEDS[nextIndex];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

function constrainCornerCrop(
  start: { left: number; top: number; right: number; bottom: number },
  handle: Exclude<CropHandle, 'move'>,
  dx: number,
  dy: number,
  k: number,
  min = 0.03,
) {
  const west = handle.includes('w');
  const north = handle.includes('n');
  const anchorX = west ? 1 - start.right : start.left;
  const anchorY = north ? 1 - start.bottom : start.top;
  const rawW = west
    ? clamp(anchorX - (start.left + dx), min, anchorX)
    : clamp((1 - start.right) + dx - anchorX, min, 1 - anchorX);
  const rawH = north
    ? clamp(anchorY - (start.top + dy), min, anchorY)
    : clamp((1 - start.bottom) + dy - anchorY, min, 1 - anchorY);

  let w = rawW;
  let h = w * k;
  if (Math.abs(dy) > Math.abs(dx)) {
    h = rawH;
    w = h / k;
  }

  const maxW = west ? anchorX : 1 - anchorX;
  const maxH = north ? anchorY : 1 - anchorY;
  if (w > maxW) { w = maxW; h = w * k; }
  if (h > maxH) { h = maxH; w = h / k; }
  if (w < min) { w = min; h = w * k; }
  if (h < min) { h = min; w = h / k; }
  if (w > maxW || h > maxH) {
    const scale = Math.min(maxW / Math.max(w, 1e-6), maxH / Math.max(h, 1e-6));
    w *= scale;
    h *= scale;
  }

  const left = west ? anchorX - w : anchorX;
  const top = north ? anchorY - h : anchorY;
  return {
    left: clamp(left, 0, 1),
    top: clamp(top, 0, 1),
    right: clamp(1 - left - w, 0, 1),
    bottom: clamp(1 - top - h, 0, 1),
  };
}

export default function Viewer({ compositor, onExport, shortcuts, doubleClickSeekSeconds, showStats, onHideStats, onToggleStats, annotationDuration = 1, immersive = false, timelineVisible = true, inspectorVisible = true, onToggleTimeline, onToggleInspector, fbxVisible = true, onToggleFbx, onOpenMultiview }: Props) {
  const tr = useT();
  const tx = translatePhrase;
  const project = useEditorStore((state) => state.project);
  const playing = useEditorStore((state) => state.playing);
  const playDirection = useEditorStore((state) => state.playDirection);
  const setPlayDirection = useEditorStore((state) => state.setPlayDirection);
  const setPlaying = useEditorStore((state) => state.setPlaying);
  const setCurrentFrame = useEditorStore((state) => state.setCurrentFrame);
  const setExportRange = useEditorStore((state) => state.setExportRange);
  const playbackRate = useEditorStore((state) => state.playbackRate);
  const setPlaybackRate = useEditorStore((state) => state.setPlaybackRate);
  const masterVolume = useEditorStore((state) => state.masterVolume);
  const muted = useEditorStore((state) => state.muted);
  const setMasterVolume = useEditorStore((state) => state.setMasterVolume);
  const toggleAudioMute = useEditorStore((state) => state.toggleAudioMute);
  const loopPlayback = useEditorStore((state) => state.loopPlayback);
  const toggleLoop = useEditorStore((state) => state.toggleLoop);
  const cropEditing = useEditorStore((state) => state.cropEditing);
  const clipCropEditing = useEditorStore((state) => state.clipCropEditing);
  const cropRatio = useEditorStore((state) => state.cropRatio);
  const clipCropRatio = useEditorStore((state) => state.clipCropRatio);
  const setClipCrop = useEditorStore((state) => state.setClipCrop);
  const setCropEditing = useEditorStore((state) => state.setCropEditing);
  const setClipCropEditing = useEditorStore((state) => state.setClipCropEditing);
  const selectedClipId = useEditorStore((state) => state.selectedClipId);
  const selectedClip = useEditorStore((state) => state.selectedClipId ? state.project.tracks.flatMap((track) => track.clips).find((clip) => clip.id === state.selectedClipId) || null : null);
  const setCrop = useEditorStore((state) => state.setCrop);
  const setViewportLayout = useEditorStore((state) => state.setViewportLayout);
  const setViewportClip = useEditorStore((state) => state.setViewportClip);
  const setViewportTransform = useEditorStore((state) => state.setViewportTransform);
  const swapViewportClips = useEditorStore((state) => state.swapViewportClips);
  const endInteraction = useEditorStore((state) => state.endInteraction);
  const scopeSequenceId = useEditorStore((state) => state.scopeSequenceId);
  const scopeInFrame = useEditorStore((state) => state.scopeInFrame);
  const scopeDepth = useEditorStore((state) => state.scopeStack.length);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const extraCanvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const extraDragRef = useRef<{ slot: number; startX: number; startY: number; panX: number; panY: number } | null>(null);
  const audioRef = useRef<AudioEngine | null>(null);
  const [frameText, setFrameText] = useState(String(project.currentFrame + 1));
  const [viewSize, setViewSize] = useState({ width: 1, height: 1 });
  const [viewZoom, setViewZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [viewMode, setViewMode] = useState(() => window.localStorage.getItem('p12.viewMode') === '1');
  const brushDefaults = useRef(loadBrushState()).current;
  const [paintActive, setPaintActive] = useState(false);
  const [paintTool, setPaintTool] = useState<AnnotationTool>((brushDefaults.tool as AnnotationTool) || 'pen');
  const [paintColor, setPaintColor] = useState(String(brushDefaults.color || '#ff4d4f'));
  const [paintWidth, setPaintWidth] = useState(Number(brushDefaults.width) || 6);
  const [paintLayer, setPaintLayer] = useState<AnnotationLayer>((brushDefaults.layer as AnnotationLayer) || 'foreground');
  const [paintOpacity, setPaintOpacity] = useState(Number.isFinite(Number(brushDefaults.opacity)) ? Math.max(0, Math.min(100, Number(brushDefaults.opacity))) : 100);
  const [paintDuration, setPaintDuration] = useState(Math.max(1, Number(brushDefaults.duration) || annotationDuration));
  const [paintOnion, setPaintOnion] = useState(!!(project.annotationView?.onion ?? brushDefaults.onion));
  const [paintOnionCount, setPaintOnionCount] = useState(Math.max(1, Math.min(6, Number(project.annotationView?.onionCount ?? brushDefaults.onionCount) || 2)));
  const [brushDetached, setBrushDetached] = useState(false);
  const addAnnotation = useEditorStore((state) => state.addAnnotation);
  const setAnnotationView = useEditorStore((state) => state.setAnnotationView);
  const undoAnnotationAtFrame = useEditorStore((state) => state.undoAnnotationAtFrame);

  useEffect(() => {
    window.localStorage.setItem('p12.brushState', JSON.stringify({ tool: paintTool, color: paintColor, width: paintWidth, layer: paintLayer, opacity: paintOpacity, duration: paintDuration, onion: paintOnion, onionCount: paintOnionCount }));
  }, [paintTool, paintColor, paintWidth, paintLayer, paintOpacity, paintDuration, paintOnion, paintOnionCount]);

  useEffect(() => {
    // 进入/退出集合层级时根工程与帧号可能都不变，清空预览缓存键强制重绘。
    compositor.invalidatePreview();
  }, [compositor, scopeSequenceId, scopeInFrame, scopeDepth, project.viewportLayout]);

  useEffect(() => {
    const view = project.annotationView;
    if (!view) return;
    if (typeof view.onion === 'boolean') setPaintOnion(view.onion);
    if (view.onionCount != null) setPaintOnionCount(Math.max(1, Math.min(6, Number(view.onionCount) || 2)));
  }, [project.annotationView?.onion, project.annotationView?.onionCount]);


  useEffect(() => {
    const off = window.api?.on('p1:brush-command', (data) => {
      const command = data as { type?: string; value?: unknown };
      if (command?.type === 'tool') setPaintTool(command.value as AnnotationTool);
      else if (command?.type === 'color') setPaintColor(String(command.value || '#ff4d4f'));
      else if (command?.type === 'width') setPaintWidth(Math.max(1, Math.min(24, Number(command.value) || 6)));
      else if (command?.type === 'layer') setPaintLayer(command.value === 'background' ? 'background' : 'foreground');
      else if (command?.type === 'opacity') setPaintOpacity(Math.max(0, Math.min(100, Number(command.value) || 0)));
      else if (command?.type === 'duration') setPaintDuration(Math.max(1, Math.min(48, Number(command.value) || 1)));
      else if (command?.type === 'onion') {
        const value = !!command.value;
        setPaintOnion(value);
        setAnnotationView({ onion: value, onionCount: paintOnionCount });
      }
      else if (command?.type === 'onionCount') {
        const value = Math.max(1, Math.min(6, Number(command.value) || 2));
        setPaintOnionCount(value);
        setAnnotationView({ onion: paintOnion, onionCount: value });
      }
      else if (command?.type === 'undo') undoAnnotationAtFrame(project.currentFrame, paintLayer);
      else if (command?.type === 'active') setPaintActive(!!command.value);
      else if (command?.type === 'detached') {
        setBrushDetached(!!command.value);
        if (command.value) setPaintActive(true);
      }
    });
    return off;
  }, [undoAnnotationAtFrame, project.currentFrame, paintLayer]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F8' || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('.modal-overlay')) return;
      event.preventDefault();
      setPaintActive((value) => !value);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const viewRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  const panRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);
  const total = Math.max(1, timelineDuration(project.tracks));
  const queueEnabled = useEditorStore((state) => state.queueEnabled);
  const reviewPlan = useMemo(() => buildReviewPlan(project, false), [project, queueEnabled]);
  const reviewInfo = useMemo(() => {
    if (reviewPlan.source === 'timeline' || !reviewPlan.segments.length) return null;
    const at = segmentAtSourceFrame(reviewPlan, project.currentFrame);
    if (!at) return null;
    const index = reviewPlan.segments.indexOf(at.segment);
    return {
      kind: reviewPlan.source === 'explicit' ? '审片' : '串播',
      index: index + 1,
      total: reviewPlan.segments.length,
      name: at.segment.name,
      local: at.local + 1,
      length: at.segment.length,
      seq: at.seqFrame + 1,
      duration: reviewPlan.duration,
    };
  }, [reviewPlan, project.currentFrame]);
  const rangeStart = project.exportRange ? project.exportRange.start + 1 : 0;
  const rangeEnd = project.exportRange ? project.exportRange.end : 0;
  const crop = cropSize(project);
  const layout = project.viewportLayout === 4 ? 4 : project.viewportLayout === 2 ? 2 : 1;
  const columns = layout === 1 ? 1 : 2;
  const rows = layout === 4 ? 2 : 1;
  const viewports = project.viewports || [null, null, null, null];
  const viewportTransforms = project.viewportTransforms || [0, 1, 2, 3].map(() => ({ zoom: 1, panX: 0, panY: 0 }));
  const videoTracksTop = project.tracks.filter((track) => track.type === 'video');
  const mainClip = layout > 1
    ? videoTracksTop[0]?.clips.find((clip) => clip.start <= project.currentFrame && project.currentFrame < clip.start + clip.duration) || null
    : null;
  const clipOptions = project.tracks
    .flatMap((track) => track.clips)
    .filter((clip) => clip.type !== 'audio');
  const clipChoices = project.tracks
    .filter((track) => track.type === 'video')
    .flatMap((track) => track.clips
      .filter((clip) => clip.type !== 'audio')
      .map((clip) => ({ clip, track })));
  const manualMainChoice = viewports[0]
    ? clipChoices.find((entry) => entry.clip.id === viewports[0]) || null
    : null;
  const mainLabelSuffix = manualMainChoice
    ? manualMainChoice.clip.name
    : layout > 1
      ? videoTracksTop[0]?.name || '无对应轨道'
      : '';
  const cellWidth = Math.max(1, viewSize.width / columns);
  const cellHeight = Math.max(1, viewSize.height / rows);

  const baseScale = Math.min(cellWidth / project.width, cellHeight / project.height);
  const previewScale = baseScale * (cropEditing || clipCropEditing ? 1 : viewZoom);
  const display = {
    width: project.width * previewScale,
    height: project.height * previewScale,
    x: (cellWidth - project.width * previewScale) / 2 + (cropEditing || clipCropEditing ? 0 : pan.x),
    y: (cellHeight - project.height * previewScale) / 2 + (cropEditing || clipCropEditing ? 0 : pan.y),
  };
  const cropBox = {
    x: display.x + project.crop.left * display.width,
    y: display.y + project.crop.top * display.height,
    width: display.width * (1 - project.crop.left - project.crop.right),
    height: display.height * (1 - project.crop.top - project.crop.bottom),
  };
  const selectedClipCrop = selectedClip?.crop || { left: 0, top: 0, right: 0, bottom: 0 };
  const clipCropBox = {
    x: display.x + selectedClipCrop.left * display.width,
    y: display.y + selectedClipCrop.top * display.height,
    width: display.width * (1 - selectedClipCrop.left - selectedClipCrop.right),
    height: display.height * (1 - selectedClipCrop.top - selectedClipCrop.bottom),
  };

  viewRef.current = { zoom: cropEditing || clipCropEditing ? 1 : viewZoom, panX: cropEditing || clipCropEditing ? 0 : pan.x, panY: cropEditing || clipCropEditing ? 0 : pan.y };

  useEffect(() => {
    setFrameText(String(project.currentFrame + 1));
  }, [project.currentFrame]);

  useEffect(() => {
    if (cropEditing || clipCropEditing) {
      setViewZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [cropEditing, clipCropEditing]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const resize = () => {
      const width = Math.max(1, wrap.clientWidth);
      const height = Math.max(1, wrap.clientHeight);
      const cw = Math.max(1, width / columns);
      const ch = Math.max(1, height / rows);
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = cw;
        canvas.height = ch;
      }
      for (const extra of extraCanvasRefs.current) {
        if (!extra) continue;
        extra.width = cw;
        extra.height = ch;
      }
      setViewSize({ width, height });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [columns, rows]);

  useEffect(() => {
    audioRef.current = new AudioEngine();
    return () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let busy = false;
    let raf = 0;
    let lastFrameAt = 0;
    const extraCache = { project: null as typeof project | null, frame: -1, layout: 0, sizes: '' };
    const loop = async () => {
      if (!active) return;
      const loopStart = performance.now();
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const state = useEditorStore.getState();
      const reviewActive = Boolean(state.project.reviewSequence?.length) || (state.queueEnabled && Boolean(state.project.playQueue?.length));
      const reviewPlanNow = reviewActive ? buildReviewPlan(state.project, false) : null;
      const activeReview = reviewPlanNow ? segmentAtSourceFrame(reviewPlanNow, state.project.currentFrame) : null;
      const composite = activeReview ? compositeProjectForSegment(state.project, activeReview.segment) : null;
      const activeProject = composite?.project ?? (activeReview ? soloProjectForSegment(state.project, activeReview.segment) : state.project);
      let previewProject = activeProject;
      let previewFrame = composite ? activeReview!.local : state.project.currentFrame;
      if (!composite && activeReview && activeReview.index > 0 && activeReview.segment.transition) {
        previewProject = activeProject;
        const transition = transitionProjectForSegments(state.project, reviewPlanNow!.segments[activeReview.index - 1], activeReview.segment);
        if (transition && activeReview.local < transition.duration) {
          previewProject = transition.project;
          previewFrame = transition.frame + activeReview.local;
        }
      }
      try {
        audioRef.current?.sync(
          activeProject,
          state.project.currentFrame,
          state.playing && state.playDirection === 'forward',
          state.playbackRate,
          state.masterVolume,
          state.muted,
        );
      } catch {
        // Audio errors must not block preview rendering.
      }
      setAudioMeterLevel(audioRef.current?.level() ?? 0);
      if (canvas && ctx && !busy) {
        busy = true;
        try {
          compositor.setPlaybackRate(state.playbackRate);
          const slotsNow = state.project.viewportLayout === 4 ? 4 : state.project.viewportLayout === 2 ? 2 : 1;
          const videoTracks = state.project.tracks.filter((track) => track.type === 'video');
          const manualMain = state.project.viewports?.[0]
            ? state.project.tracks.flatMap((track) => track.clips.map((clip) => ({ clip, track })))
              .find((entry) => entry.clip.id === state.project.viewports?.[0]) || null
            : null;
          const mainTrack = manualMain?.track || (slotsNow > 1 ? videoTracks[0] || null : null);
          const soloClip = manualMain?.clip || (mainTrack
            ? mainTrack.clips.find((clip) => clip.start <= state.project.currentFrame && state.project.currentFrame < clip.start + clip.duration) || null
            : null);
          if (activeReview) {
            await compositor.drawPreview(
              ctx,
              canvas.width,
              canvas.height,
              previewProject,
              previewFrame,
              state.playing && state.playDirection === 'forward',
              viewRef.current,
            );
          } else if (mainTrack && soloClip) {
            const tempProject = {
              ...state.project,
              tracks: [{ ...mainTrack, muted: false, clips: [soloClip] }],
            };
            await compositor.drawPreview(
              ctx,
              canvas.width,
              canvas.height,
              tempProject,
              state.project.currentFrame,
              state.playing && state.playDirection === 'forward',
              viewRef.current,
            );
          } else {
            await compositor.drawPreview(
              ctx,
              canvas.width,
              canvas.height,
              state.project,
              state.project.currentFrame,
              state.playing && state.playDirection === 'forward',
              viewRef.current,
            );
          }
          const slots = slotsNow;
          const extraSizes = [1, 2, 3]
            .map((slot) => { const el = extraCanvasRefs.current[slot]; return el ? `${el.width}x${el.height}` : ''; })
            .join(',');
          const extrasNeedDraw = slots > 1 && (
            state.project !== extraCache.project
            || state.project.currentFrame !== extraCache.frame
            || state.project.viewportLayout !== extraCache.layout
            || extraSizes !== extraCache.sizes
          );
          for (let slot = 1; extrasNeedDraw && slot < slots; slot++) {
            const extra = extraCanvasRefs.current[slot];
            if (!extra) continue;
            const extraCtx = extra.getContext('2d');
            if (!extraCtx) continue;
            const manualId = state.project.viewports?.[slot] || null;
            const manualClip = manualId
              ? state.project.tracks.flatMap((track) => track.clips).find((item) => item.id === manualId && item.type !== 'audio') || null
              : null;
            const manualTrack = manualClip
              ? state.project.tracks.find((track) => track.clips.some((item) => item.id === manualClip.id)) || null
              : null;
            const foundTrack = manualTrack || videoTracks[slot] || null;
            const clip = manualClip || (foundTrack
              ? foundTrack.clips.find((item) => item.start <= state.project.currentFrame && state.project.currentFrame < item.start + item.duration) || null
              : null);
            if (!foundTrack || !clip) {
              extraCtx.fillStyle = '#0b0c0f';
              extraCtx.fillRect(0, 0, extra.width, extra.height);
              extraCtx.fillStyle = '#6b7482';
              extraCtx.font = '12px sans-serif';
              extraCtx.textAlign = 'center';
              extraCtx.fillText(foundTrack ? '该轨道当前帧无片段' : '无对应轨道', extra.width / 2, extra.height / 2);
              continue;
            }
            const tempProject = {
              ...state.project,
              tracks: [{ ...foundTrack, muted: false, clips: [clip] }],
            };
            const extraFull = await compositor.renderFull(tempProject, state.project.currentFrame, false, state.playing && state.playDirection === 'forward');
            extraCtx.fillStyle = '#0b0c0f';
            extraCtx.fillRect(0, 0, extra.width, extra.height);
            const transform = state.project.viewportTransforms?.[slot] || { zoom: 1, panX: 0, panY: 0 };
            const scale = Math.min(extra.width / extraFull.width, extra.height / extraFull.height) * Math.max(0.25, Math.min(8, transform.zoom || 1));
            const dw = extraFull.width * scale;
            const dh = extraFull.height * scale;
            const dx = (extra.width - dw) / 2 + (transform.panX || 0);
            const dy = (extra.height - dh) / 2 + (transform.panY || 0);
            extraCtx.drawImage(extraFull, dx, dy, dw, dh);
          }
          if (extrasNeedDraw) {
            extraCache.project = state.project;
            extraCache.frame = state.project.currentFrame;
            extraCache.layout = state.project.viewportLayout ?? 1;
            extraCache.sizes = extraSizes;
          }
        } catch {
          // Keep the last frame on transient decode failure.
        } finally {
          busy = false;
        }
      }
      if (lastFrameAt) recordPerfFrame(loopStart - lastFrameAt, performance.now() - loopStart, project.fpsValue || 24);
      lastFrameAt = loopStart;
      raf = requestAnimationFrame(loop);
    };
    resetPerfStats();
    raf = requestAnimationFrame(loop);
    return () => {
      active = false;
      cancelAnimationFrame(raf);
    };
  }, [compositor]);

  useEffect(() => {
    // 只在「本机在驱动 + 非播放 + Maya 没在推帧」时回推，避免与 Maya 的
    // timeChanged 形成正反馈（否则 Maya 时间轴会自己一路往右跑）。
    const frame = project.currentFrame;
    if (!shouldPushFrameToMaya(frame)) return;
    notePushedFrame(frame);
    window.api?.setMayaFrame(frame + 1).catch(() => undefined);
  }, [project.currentFrame, playing]);

  // 滚轮：视图模式缩放；关闭视图模式时恢复滚轮调速。
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onWheel = (event: WheelEvent) => {
      if (cropEditing) return;
      if (!viewMode) {
        const current = useEditorStore.getState().playbackRate;
        setPlaybackRate(nextSpeed(current, event.deltaY < 0 ? 1 : -1));
        return;
      }
      event.preventDefault();
      const rect = wrap.getBoundingClientRect();
      const currentZoom = viewRef.current.zoom;
      const currentPanX = viewRef.current.panX;
      const currentPanY = viewRef.current.panY;
      const base = Math.min(rect.width / project.width, rect.height / project.height);
      const nextZoom = clamp(currentZoom * Math.exp(-event.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const oldW = project.width * base * currentZoom;
      const oldH = project.height * base * currentZoom;
      const oldX = (rect.width - oldW) / 2 + currentPanX;
      const oldY = (rect.height - oldH) / 2 + currentPanY;
      const u = clamp((px - oldX) / oldW, 0, 1);
      const v = clamp((py - oldY) / oldH, 0, 1);
      const newW = project.width * base * nextZoom;
      const newH = project.height * base * nextZoom;
      setViewZoom(nextZoom);
      setPan({
        x: px - u * newW - (rect.width - newW) / 2,
        y: py - v * newH - (rect.height - newH) / 2,
      });
    };
    wrap.addEventListener('wheel', onWheel, { passive: false });
    return () => wrap.removeEventListener('wheel', onWheel);
  }, [cropEditing, project.height, project.width, setPlaybackRate, viewMode]);

  const setPanMode = (next: boolean) => {
    setViewMode(next);
    window.localStorage.setItem('p12.viewMode', next ? '1' : '0');
  };

  const toggleViewMode = () => {
    setPanMode(!viewMode);
  };

  const onWrapPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!viewMode || cropEditing || event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.crop-overlay, .view-controls, .viewport-select')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    panRef.current = { startX: event.clientX, startY: event.clientY, panX: pan.x, panY: pan.y };
  };

  const onWrapPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panRef.current;
    if (!drag) return;
    setPan({ x: drag.panX + event.clientX - drag.startX, y: drag.panY + event.clientY - drag.startY });
  };

  const onWrapPointerUp = () => { panRef.current = null; };

  const startCropDrag = (event: React.PointerEvent<HTMLElement>, handle: CropHandle) => {
    event.stopPropagation();
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY, crop: { ...project.crop } };
    const width = Math.max(1, display.width);
    const height = Math.max(1, display.height);
    const min = 0.03;
    const onMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - start.x) / width;
      const dy = (moveEvent.clientY - start.y) / height;
      const next = { ...start.crop };
      if (handle === 'move') {
        const boxWidth = 1 - start.crop.left - start.crop.right;
        const boxHeight = 1 - start.crop.top - start.crop.bottom;
        const nextLeft = clamp(start.crop.left + dx, 0, Math.max(0, 1 - boxWidth));
        const nextTop = clamp(start.crop.top + dy, 0, Math.max(0, 1 - boxHeight));
        next.left = nextLeft;
        next.right = Math.max(0, 1 - nextLeft - boxWidth);
        next.top = nextTop;
        next.bottom = Math.max(0, 1 - nextTop - boxHeight);
      } else if (cropRatio) {
        setCrop(constrainCornerCrop(start.crop, handle, dx, dy, (project.width / Math.max(1, project.height)) / cropRatio));
        return;
      } else {
        if (handle.includes('w')) next.left = clamp(start.crop.left + dx, 0, 1 - start.crop.right - min);
        if (handle.includes('e')) next.right = clamp(start.crop.right - dx, 0, 1 - start.crop.left - min);
        if (handle.includes('n')) next.top = clamp(start.crop.top + dy, 0, 1 - start.crop.bottom - min);
        if (handle.includes('s')) next.bottom = clamp(start.crop.bottom - dy, 0, 1 - start.crop.top - min);
      }
      setCrop(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      endInteraction();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startClipCropDrag = (event: React.PointerEvent<HTMLElement>, handle: CropHandle) => {
    if (!selectedClip) return;
    event.stopPropagation();
    event.preventDefault();
    const start = { x: event.clientX, y: event.clientY, crop: { ...selectedClip.crop } };
    const width = Math.max(1, display.width);
    const height = Math.max(1, display.height);
    const min = 0.03;
    const clipSource = project.sources.find((item) => item.id === selectedClip.sourceId);
    const clipBaseRatio = clipSource && clipSource.width && clipSource.height
      ? clipSource.width / clipSource.height
      : project.width / Math.max(1, project.height);
    const onMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - start.x) / width;
      const dy = (moveEvent.clientY - start.y) / height;
      const next = { ...start.crop };
      if (handle === 'move') {
        const boxWidth = 1 - start.crop.left - start.crop.right;
        const boxHeight = 1 - start.crop.top - start.crop.bottom;
        const nextLeft = clamp(start.crop.left + dx, 0, Math.max(0, 1 - boxWidth));
        const nextTop = clamp(start.crop.top + dy, 0, Math.max(0, 1 - boxHeight));
        next.left = nextLeft;
        next.right = Math.max(0, 1 - nextLeft - boxWidth);
        next.top = nextTop;
        next.bottom = Math.max(0, 1 - nextTop - boxHeight);
      } else if (clipCropRatio) {
        setClipCrop(selectedClip.id, constrainCornerCrop(start.crop, handle, dx, dy, clipBaseRatio / clipCropRatio));
        return;
      } else {
        if (handle.includes('w')) next.left = clamp(start.crop.left + dx, 0, 1 - start.crop.right - min);
        if (handle.includes('e')) next.right = clamp(start.crop.right - dx, 0, 1 - start.crop.left - min);
        if (handle.includes('n')) next.top = clamp(start.crop.top + dy, 0, 1 - start.crop.bottom - min);
        if (handle.includes('s')) next.bottom = clamp(start.crop.bottom - dy, 0, 1 - start.crop.top - min);
      }
      setClipCrop(selectedClip.id, next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      endInteraction();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const resetView = () => {
    setViewZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const onExtraWheel = (event: React.WheelEvent<HTMLCanvasElement>, slot: number) => {
    event.preventDefault();
    event.stopPropagation();
    const current = viewportTransforms[slot] || { zoom: 1, panX: 0, panY: 0 };
    const factor = event.deltaY < 0 ? 1.1 : 0.9;
    setViewportTransform(slot, { zoom: Math.max(0.25, Math.min(8, current.zoom * factor)) });
  };

  const onExtraPointerDown = (event: React.PointerEvent<HTMLCanvasElement>, slot: number) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const current = viewportTransforms[slot] || { zoom: 1, panX: 0, panY: 0 };
    extraDragRef.current = { slot, startX: event.clientX, startY: event.clientY, panX: current.panX, panY: current.panY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onExtraPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = extraDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    setViewportTransform(drag.slot, {
      panX: drag.panX + event.clientX - drag.startX,
      panY: drag.panY + event.clientY - drag.startY,
    });
  };

  const onExtraPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!extraDragRef.current) return;
    event.stopPropagation();
    extraDragRef.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
  };

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (playDirection === 'reverse' && project.currentFrame <= 0) setCurrentFrame(total - 1);
    if (playDirection !== 'reverse' && project.currentFrame >= total - 1) setCurrentFrame(0);
    setPlayDirection('forward');
    setPlaying(true);
  };

  const startReverse = () => {
    if (project.currentFrame <= 0) setCurrentFrame(total - 1);
    setPlayDirection('reverse');
    setPlaying(true);
  };

  const stepFrame = (delta: number) => {
    setPlaying(false);
    setCurrentFrame(project.currentFrame + delta);
  };

  const seekBySeconds = (seconds: number) => {
    setPlaying(false);
    setCurrentFrame(project.currentFrame + Math.round(project.fpsValue * seconds));
  };

  const onViewerDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (cropEditing || clipCropEditing) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const backward = event.clientX - rect.left < rect.width / 2;
    seekBySeconds((backward ? -1 : 1) * doubleClickSeekSeconds);
  };

  const commitFrame = () => {
    const value = Number(frameText);
    if (!Number.isFinite(value)) {
      setFrameText(String(project.currentFrame + 1));
      return;
    }
    setPlaying(false);
    setCurrentFrame(value - 1);
  };

  return (
    <section className="viewer-pane">
      <div className="viewer-head">
        <span className="viewer-title"><i className="dot" />{tx('主监视器')}</span>
        <span className="viewer-meta">REC.709 · {project.fps} P · {tx('预览')}</span>
      </div>
      <div
        className={`viewer-wrap${viewMode ? ' pannable' : ''}`}
        ref={wrapRef}
        onPointerDown={onWrapPointerDown}
        onPointerMove={onWrapPointerMove}
        onPointerUp={onWrapPointerUp}
        onPointerCancel={onWrapPointerUp}
        onDoubleClick={onViewerDoubleClick}
      >
        <div
          className={`viewport-grid layout-${layout}`}
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
        >
          <div className="viewport-cell main">
            <canvas ref={canvasRef} />
            <FbxLayer slot={0} clipId={viewports[0] || null} visible={fbxVisible} />
            <PaintOverlay
              project={project}
              active={paintActive && !cropEditing && !clipCropEditing}
              tool={paintTool}
              color={paintColor}
              width={paintWidth}
              duration={paintDuration}
              view={viewRef.current}
              onCommit={(points) => addAnnotation({
                tool: paintTool,
                color: paintColor,
                width: paintWidth,
                frame: project.currentFrame,
                duration: Math.max(1, Math.round(paintDuration || 1)),
                layer: paintLayer,
                opacity: paintOpacity,
                points,
              })}
            />
            {showStats && <PerfOverlay compositor={compositor} onClose={onHideStats} />}
            <span className="viewport-label">
              {layout > 1 || manualMainChoice ? `主 · ${mainLabelSuffix}` : tr('viewer.main')}
            </span>
            <button
              type="button"
              className="viewport-select viewport-main-btn"
              title={tx("从检查器的多画面拼接选择主视口画面")}
              onClick={onOpenMultiview}
            >
              <span>{layout > 1 ? tx(`主 · ${mainLabelSuffix}`) : tx('主合成（全部轨道）')}</span>
              <span className="viewport-main-chevron">⌄</span>
            </button>
            {project.sources.length === 0 && (
              <div className="viewer-empty">
                <div className="viewer-icon">◫</div>
                <h1>{tx("多轨审片工作台")}</h1>
                <p>{tx("导入序列帧或视频，然后从右侧素材列表加入轨道。")}</p>
              </div>
            )}
            {cropEditing && (
              <div
                className="crop-overlay"
                style={{ left: cropBox.x, top: cropBox.y, width: cropBox.width, height: cropBox.height }}
                onPointerDown={(event) => startCropDrag(event, 'move')}
              >
                <span className="crop-size">{Math.round((1 - project.crop.left - project.crop.right) * 100)}% × {Math.round((1 - project.crop.top - project.crop.bottom) * 100)}%</span>
                {(['nw', 'ne', 'sw', 'se'] as CropHandle[]).map((handle) => (
                  <i key={handle} className={`crop-handle ${handle}`} onPointerDown={(event) => startCropDrag(event, handle)} />
                ))}
              </div>
            )}
            {clipCropEditing && selectedClip && selectedClip.type !== 'audio' && (
              <div
                className="crop-overlay clip-crop-overlay"
                style={{ left: clipCropBox.x, top: clipCropBox.y, width: clipCropBox.width, height: clipCropBox.height }}
                onPointerDown={(event) => startClipCropDrag(event, 'move')}
              >
                <span className="crop-size">片段 {Math.round((1 - selectedClipCrop.left - selectedClipCrop.right) * 100)}% × {Math.round((1 - selectedClipCrop.top - selectedClipCrop.bottom) * 100)}%</span>
                {(['nw', 'ne', 'sw', 'se'] as CropHandle[]).map((handle) => (
                  <i key={handle} className={`crop-handle ${handle}`} onPointerDown={(event) => startClipCropDrag(event, handle)} />
                ))}
              </div>
            )}
          </div>
          {Array.from({ length: layout - 1 }, (_, index) => {
            const slot = index + 1;
            return (
              <div className="viewport-cell extra" key={slot}>
                <canvas
                  ref={(node) => { extraCanvasRefs.current[slot] = node; }}
                  onWheel={(event) => onExtraWheel(event, slot)}
                  onPointerDown={(event) => onExtraPointerDown(event, slot)}
                  onPointerMove={onExtraPointerMove}
                  onPointerUp={onExtraPointerUp}
                  onPointerCancel={onExtraPointerUp}
                />
                <FbxLayer slot={slot} clipId={viewports[slot] || null} visible={fbxVisible} />
                {!videoTracksTop[slot] && (
                  <div className="viewport-empty">
                    {tx('无对应轨道')}<br />{tx('在检查器选择片段')}
                  </div>
                )}
                {videoTracksTop[slot] && (
                  <>
                    <span className="viewport-label">{tr('viewer.compare')} {slot} · {videoTracksTop[slot].name}</span>
                    <select
                      className="viewport-select"
                      value={viewports[slot] || ''}
                      title={tx("手动指定这一格显示哪个片段；留空则按轨道顺序自动分配")}
                      onChange={(event) => setViewportClip(slot, event.target.value || null)}
                    >
                      <option value="">自动 · {videoTracksTop[slot].name}</option>
                      {clipChoices.map(({ clip, track }) => (
                        <option key={clip.id} value={clip.id}>{track.name} · {clip.name}（{clip.start + 1}f）</option>
                      ))}
                    </select>
                    <div className="viewport-tools">
                      <span>{Math.round((viewportTransforms[slot]?.zoom || 1) * 100)}%</span>
                      <button className="mini-btn" onClick={() => setViewportTransform(slot, { zoom: 1, panX: 0, panY: 0 })}>{tx('适配')}</button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="view-controls">
          <span className="muted small">{tr('viewer.layout')}</span>
          {[1, 2, 4].map((value) => (
            <button
              key={value}
              className={`mini-btn${layout === value ? ' active' : ''}`}
              onClick={() => setViewportLayout(value as 1 | 2 | 4)}
            >
              {value}
            </button>
          ))}
          <button className={`mini-btn${viewMode ? ' active' : ''}`} onClick={toggleViewMode} title={tx("开启后滚轮缩放、左键拖动画面")}>
            {tx(viewMode ? '视图开' : '视图关')}
          </button>
          <span className="view-zoom">{Math.round(viewZoom * 100)}%</span>
          <button className="mini-btn" onClick={resetView} title={tx("恢复 100% 并居中")}>{tr('viewer.fit')}</button>
          <span className="tool-sep" />
          <button
            className={`mini-btn${showStats ? ' active' : ''}`}
            onClick={onToggleStats}
            title={tx("显示/隐藏性能信息")}
          >{tx('性能')}</button>
          <button className={`mini-btn${paintActive ? ' active' : ''}`} onClick={() => setPaintActive((value) => !value)} title={tx("在画面上画线、箭头、矩形、椭圆；Ctrl+Z 撤销")}>
            {tx('画笔')}
          </button>
          <button className={`mini-btn${fbxVisible ? ' active' : ''}`} onClick={onToggleFbx} title={tx('显示/隐藏 FBX 层；360° 按钮仍可环绕查看')}>
            FBX
          </button>
        </div>

        {!brushDetached && <BrushToolbox
          active={paintActive}
          tool={paintTool}
          color={paintColor}
          width={paintWidth}
          frame={project.currentFrame}
          total={total}
          duration={paintDuration}
          layer={paintLayer}
          opacity={paintOpacity}
          onion={paintOnion}
          onionCount={paintOnionCount}
          tx={tx}
          onTool={setPaintTool}
          onColor={setPaintColor}
          onWidth={setPaintWidth}
          onLayer={setPaintLayer}
          onOpacity={setPaintOpacity}
          onDuration={setPaintDuration}
          onOnion={(value) => { setPaintOnion(value); setAnnotationView({ onion: value, onionCount: paintOnionCount }); }}
          onOnionCount={(value) => { setPaintOnionCount(value); setAnnotationView({ onion: paintOnion, onionCount: value }); }}
          onUndo={() => undoAnnotationAtFrame(project.currentFrame, paintLayer)}
          onClose={() => setPaintActive(false)}
          onDetach={() => { void window.api?.p1.openBrushToolbox(); }}
        />}

        {cropEditing && <div className="crop-hint">{tr('viewer.cropHint')}</div>}
        {clipCropEditing && <div className="crop-hint clip">{tr('viewer.clipCropHint')}</div>}

        <div className="viewer-hud">
          {reviewInfo && (
            <span className="queue-hud" data-review-segment={`${reviewInfo.index}/${reviewInfo.total}`}>
              {tx(reviewInfo.kind)} {reviewInfo.index}/{reviewInfo.total}
              {reviewInfo.name ? ` · ${reviewInfo.name}` : ''}
              {` · ${tx('段内')} ${reviewInfo.local}/${reviewInfo.length} · ${tx('序列')} ${reviewInfo.seq}/${reviewInfo.duration}`}
            </span>
          )}
          <span>{tx(`第 ${project.currentFrame + 1} / ${total} 帧`)} · {formatTimecode(project.currentFrame, project.fpsValue)} / {formatTimecode(total, project.fpsValue)}</span>
          <span>{project.width}×{project.height} · {project.fps} fps · {tx(`${project.tracks.filter((track) => track.clips.length).length} 条轨`)}{crop.width !== project.width || crop.height !== project.height ? ` · ${tx(`输出 ${crop.width}×${crop.height}`)}` : ''}</span>
          <span className="speed-hud">{tx(playDirection === 'reverse' && playing ? '倒放' : playing ? '播放' : '暂停')} · {playbackRate.toFixed(2)}×</span>
        </div>
      </div>

      <div className="seekbar-row">
        <span className="timecode">{formatTimecode(project.currentFrame, project.fpsValue)}</span>
        <input
          className="seekbar"
          type="range"
          min={0}
          max={Math.max(0, total - 1)}
          value={Math.min(project.currentFrame, Math.max(0, total - 1))}
          onChange={(event) => {
            setPlaying(false);
            setCurrentFrame(Number(event.target.value));
          }}
        />
        <span className="timecode muted">{formatTimecode(total, project.fpsValue)} · {formatDuration(total / project.fpsValue)}</span>
      </div>

      <div className="immersive-scrub" aria-hidden={!immersive}>
        <span className="timecode">{formatTimecode(project.currentFrame, project.fpsValue)}</span>
        <input
          className="seekbar"
          type="range"
          min={0}
          max={Math.max(0, total - 1)}
          value={Math.min(project.currentFrame, Math.max(0, total - 1))}
          onChange={(event) => {
            setPlaying(false);
            setCurrentFrame(Number(event.target.value));
          }}
        />
        <span className="timecode muted">{formatTimecode(total, project.fpsValue)}</span>
      </div>

      <div className="transport">
        <div className="play-group">
          <button className="mini-btn" title={tx(`跳到序列头 (${comboLabel(shortcuts.jumpStart)})`)} onClick={() => { setPlaying(false); setCurrentFrame(0); }}>⏮</button>
          <button
            className={`mini-btn${playing && playDirection === 'reverse' ? ' active' : ''}`}
            title={tx(`倒放 / 加速 (${comboLabel(shortcuts.reverse)})`)}
            onClick={() => {
              if (playing && playDirection === 'reverse') setPlaybackRate(Math.min(4, playbackRate * 2));
              else startReverse();
            }}
          >
            J
          </button>
          <button className="mini-btn" title={tx(`上一帧 (${comboLabel(shortcuts.framePrev)})，长按连续`)} onClick={() => stepFrame(-1)}>◀</button>
          <button className="play-btn" title={tx(`播放 / 暂停 (${comboLabel(shortcuts.playPause)})`)} onClick={togglePlay}>{playing ? '❚❚' : '▶'}</button>
          <button className="mini-btn" title={tx(`下一帧 (${comboLabel(shortcuts.frameNext)})，长按连续`)} onClick={() => stepFrame(1)}>▶</button>
          <button
            className={`mini-btn${playing && playDirection === 'forward' ? ' active' : ''}`}
            title={tx(`正放 / 加速 (${comboLabel(shortcuts.forward)})`)}
            onClick={() => {
              if (playing && playDirection === 'forward') setPlaybackRate(Math.min(4, playbackRate * 2));
              else {
                if (project.currentFrame >= total - 1) setCurrentFrame(0);
                setPlayDirection('forward');
                setPlaying(true);
              }
            }}
          >
            L
          </button>
          <button className="mini-btn" title={tx(`跳到序列尾 (${comboLabel(shortcuts.jumpEnd)})`)} onClick={() => { setPlaying(false); setCurrentFrame(total - 1); }}>⏭</button>
        </div>
        <div className="frame-group">
          <span className="muted">{tx('帧')}</span>
          <input
            className="frame-input"
            value={frameText}
            onChange={(event) => setFrameText(event.target.value)}
            onBlur={commitFrame}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                commitFrame();
                event.currentTarget.blur();
              }
            }}
          />
          <span className="muted">/ {total}</span>
        </div>
        <button
          className={`mini-btn${loopPlayback ? ' active' : ''}`}
          title={tx(project.exportRange ? '循环播放当前导出范围' : '循环播放整个时间线')}
          onClick={toggleLoop}
        >🔁</button>
        <div className="speed-group" onWheel={(event) => {
          const current = useEditorStore.getState().playbackRate;
          setPlaybackRate(nextSpeed(current, event.deltaY < 0 ? 1 : -1));
        }}>
          <span className="muted">{tx('速度')}</span>
          <select
            className="speed-select"
            value={String(playbackRate)}
            onChange={(event) => setPlaybackRate(Number(event.target.value))}
            title={tx("滚轮可直接调速")}
          >
            {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
          </select>
        </div>
        <div className="volume-group" title={tx(`静音 (${comboLabel(shortcuts.mute)})`)}>
          <button className="mini-btn" onClick={toggleAudioMute}>{muted || masterVolume === 0 ? '🔇' : '🔊'}</button>
          <input
            type="range"
            className="volume-slider"
            min={0}
            max={100}
            value={muted ? 0 : masterVolume}
            onChange={(event) => setMasterVolume(Number(event.target.value))}
          />
          <span className="volume-label">{muted ? tx('静音') : `${masterVolume}%`}</span>
        </div>
        <div className="transport-spacer" />
        <button
          className={`mini-btn icon-btn${timelineVisible ? ' active' : ''}`}
          title={tx('显示/隐藏时间线')}
          onClick={onToggleTimeline}
        >时</button>
        <button
          className={`mini-btn icon-btn${inspectorVisible ? ' active' : ''}`}
          title={tx('显示/隐藏检查器')}
          onClick={onToggleInspector}
        >查</button>
        <button className="primary-btn" onClick={onExport}>{tx('导出')}</button>
      </div>
    </section>
  );
}
