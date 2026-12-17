import * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Clip, Keyframe, Track } from '../types';
import { TRACK_HEIGHT, timelineDuration } from '../lib/timeline';
import { canRedo, canUndo, useEditorStore } from '../store/editorStore';
import { canEditTimeline } from '../lib/modePermissions';
import { replaceClipMedia, separateClipAudio } from '../lib/clipActions';
import { useT } from '../lib/i18n';
import WaveformCanvas from './WaveformCanvas';
import { translatePhrase } from '../lib/i18n';
import { formatRulerLabel, pickRulerSteps } from '../../shared/timecode.js';
const tx = translatePhrase;

type DragMode = 'move' | 'trim-left' | 'trim-right';

interface DragState {
  mode: DragMode;
  clipId: string;
  startX: number;
  startY: number;
  originalStart: number;
  duration: number;
  lastDelta: number;
  lastStart: number;
  lastTrack: string;
  snapEdges: number[];
  trackType: 'video' | 'audio';
  trackId: string;
  audioStartVolume: number;
  audioVolumeMode: boolean;
  el: HTMLDivElement | null;
  previewStart: number;
  previewTrackId: string;
  members?: { clipId: string; start: number; duration: number; trackIndex: number; el: HTMLElement | null }[];
  primaryIndex?: number;
  trackDelta?: number;
}

interface Props {
  height?: number;
  trackHeight?: number;
  onTrackHeightChange?: (height: number) => void;
  onNotify?: (text: string, type?: 'ok' | 'error') => void;
}

const HEADER_WIDTH = 112;
const RULER_HEIGHT = 17;
const OVERSCAN_FRAMES = 120;
const NEW_TRACK_ID = '__new-track__';

function insertStartFor(clips: Clip[], movingId: string, desired: number, duration: number): number {
  let next = Math.max(0, Math.round(desired));
  const others = clips.filter((clip) => clip.id !== movingId).sort((a, b) => a.start - b.start);
  for (let guard = 0; guard < others.length + 2; guard++) {
    const hit = others.find((clip) => next < clip.start + clip.duration && next + duration > clip.start);
    if (!hit) break;
    next = hit.start + hit.duration;
  }
  return next;
}
const EASING_OPTIONS = [
  ['linear', '线性'],
  ['easeIn', '缓入'],
  ['easeOut', '缓出'],
  ['easeInOut', '缓入缓出'],
  ['step', '阶梯'],
] as const;

export default function Timeline({ height, trackHeight, onTrackHeightChange, onNotify }: Props) {
  const tr = useT();
  const tx = translatePhrase;
  const rootProject = useEditorStore((state) => state.project);
  const scopeClipId = useEditorStore((state) => state.scopeClipId);
  const scopeSequenceId = useEditorStore((state) => state.scopeSequenceId);
  const scopeFrame = useEditorStore((state) => state.scopeFrame);
  const scopeStack = useEditorStore((state) => state.scopeStack);
  const enterSequence = useEditorStore((state) => state.enterSequence);
  const exitSequence = useEditorStore((state) => state.exitSequence);
  const scopeSequence = useMemo(
    () =>
      scopeSequenceId ? (rootProject.sequences || []).find((sequence) => sequence.id === scopeSequenceId) : undefined,
    [rootProject.sequences, scopeSequenceId],
  );
  const project = useMemo(
    () =>
      scopeSequence
        ? {
            ...rootProject,
            tracks: scopeSequence.tracks,
            currentFrame: scopeFrame,
            montage: scopeSequence.montage ?? null,
          }
        : rootProject,
    [rootProject, scopeSequence, scopeFrame],
  );
  const currentFrame = project.currentFrame;
  const setExportRange = useEditorStore((state) => state.setExportRange);
  const rangeStart = project.exportRange ? project.exportRange.start + 1 : 0;
  const rangeEnd = project.exportRange ? project.exportRange.end : 0;
  const playing = useEditorStore((state) => state.playing);
  const selectedClipId = useEditorStore((state) => state.selectedClipId);
  const selectedClipIds = useEditorStore((state) => state.selectedClipIds);
  const editorMode = useEditorStore((state) => state.editorMode);
  const setSelectedClips = useEditorStore((state) => state.setSelectedClips);
  const selectedTrackId = useEditorStore((state) => state.selectedTrackId);
  const moveClips = useEditorStore((state) => state.moveClips);
  const zoom = useEditorStore((state) => state.zoom);
  const timeDisplay = useEditorStore((state) => state.timeDisplay);
  const undoable = useEditorStore(canUndo);
  const redoable = useEditorStore(canRedo);
  const setCurrentFrame = useEditorStore((state) => state.setCurrentFrame);
  const setPlaying = useEditorStore((state) => state.setPlaying);
  const setZoom = useEditorStore((state) => state.setZoom);
  const addClip = useEditorStore((state) => state.addClip);
  const selectClip = useEditorStore((state) => state.selectClip);
  const selectTrack = useEditorStore((state) => state.selectTrack);
  const moveClip = useEditorStore((state) => state.moveClip);
  const trimClip = useEditorStore((state) => state.trimClip);
  const splitClip = useEditorStore((state) => state.splitClip);
  const removeClip = useEditorStore((state) => state.removeClip);
  const toggleMute = useEditorStore((state) => state.toggleMute);
  const toggleSolo = useEditorStore((state) => state.toggleSolo);
  const setTrackVolume = useEditorStore((state) => state.setTrackVolume);
  const linkClips = useEditorStore((state) => state.linkClips);
  const unlinkClip = useEditorStore((state) => state.unlinkClip);
  const nestClips = useEditorStore((state) => state.nestClips);
  const dissolveNestedSequence = useEditorStore((state) => state.dissolveNestedSequence);
  const applyClipEffect = useEditorStore((state) => state.applyClipEffect);
  const applyTrackEffect = useEditorStore((state) => state.applyTrackEffect);
  const applyTrackAudioFade = useEditorStore((state) => state.applyTrackAudioFade);
  const setClipFade = useEditorStore((state) => state.setClipFade);
  const addTrack = useEditorStore((state) => state.addTrack);
  const removeTrack = useEditorStore((state) => state.removeTrack);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const endInteraction = useEditorStore((state) => state.endInteraction);
  const setTrackHeightOf = useEditorStore((state) => state.setTrackHeightOf);
  const resetTrackHeights = useEditorStore((state) => state.resetTrackHeights);
  const updateKeyframe = useEditorStore((state) => state.updateKeyframe);
  const removeKeyframe = useEditorStore((state) => state.removeKeyframe);
  const pasteKeyframe = useEditorStore((state) => state.pasteKeyframe);
  const copyClip = useEditorStore((state) => state.copyClip);
  const cutClip = useEditorStore((state) => state.cutClip);
  const pasteClip = useEditorStore((state) => state.pasteClip);
  const clipboard = useEditorStore((state) => state.clipboard);
  const toggleClipDisabled = useEditorStore((state) => state.toggleClipDisabled);
  const setClipReverse = useEditorStore((state) => state.setClipReverse);
  const setClipFreeze = useEditorStore((state) => state.setClipFreeze);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headersRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const scrubbingRef = useRef(false);
  const [scroll, setScroll] = useState({ left: 0, width: 1200 });
  const [snapEnabled, setSnapEnabled] = useState(() => window.localStorage.getItem('p12.snap') !== '0');
  const [snapFrame, setSnapFrame] = useState<number | null>(null);
  const [kfMenu, setKfMenu] = useState<{ x: number; y: number; clipId: string; keyframeId: string } | null>(null);
  const [clipMenu, setClipMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);
  const [linkMenu, setLinkMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);
  const [trackMenu, setTrackMenu] = useState<{ x: number; y: number; trackId: string } | null>(null);
  const [laneMenu, setLaneMenu] = useState<{ x: number; y: number; frame: number; trackId: string } | null>(null);

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.kf-menu, .context-menu, .menu')) return;
      setKfMenu(null);
      setClipMenu(null);
      setLaneMenu(null);
      setLinkMenu(null);
      setAudioHint(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setKfMenu(null);
        setClipMenu(null);
        setLaneMenu(null);
        setAudioHint(null);
      }
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  const [audioHint, setAudioHint] = useState<{ x: number; y: number; text: string } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [dragGhosts, setDragGhosts] = useState<
    { id: string; left: number; top: number; width: number; height: number }[]
  >([]);
  const marqueeRef = useRef<{
    x: number;
    y: number;
    base: string[];
    additive: boolean;
    active: boolean;
    rect: DOMRect;
  } | null>(null);
  const kfClipboard = useRef<Keyframe | null>(null);
  const navDrag = useRef<{
    mode: 'move' | 'left' | 'right';
    startX: number;
    startScroll: number;
    startZoom: number;
    navWidth: number;
  } | null>(null);
  const total = Math.max(1, timelineDuration(project.tracks));
  const viewWidth = Math.max(1, scroll.width);
  // PR 式横向滚动条：zoom 表示每帧像素数，内容宽度严格等于总帧数×zoom，不留额外尾部。
  const laneWidth = Math.max(120, viewWidth - HEADER_WIDTH);
  const fitZoom = Math.max(0.002, Math.min(64, laneWidth / Math.max(1, total)));
  const [halfFit, setHalfFit] = useState(() => window.localStorage.getItem('p12.timelineHalf') !== '0');
  const autoFitRef = useRef(true);
  const homeZoom = Math.max(0.002, Math.min(64, (halfFit ? laneWidth * 0.5 : laneWidth) / Math.max(1, total)));
  useEffect(() => {
    if (autoFitRef.current) setZoom(homeZoom);
  }, [homeZoom, setZoom]);
  const minZoom = fitZoom;
  const contentWidth = Math.max(laneWidth, Math.ceil(total * zoom));
  const rowHeight = Math.max(24, Math.min(110, trackHeight || TRACK_HEIGHT));
  const [resizingTrack, setResizingTrack] = useState<{ id: string; height: number } | null>(null);
  const resizeState = useRef<{ id: string; startY: number; startHeight: number; height: number } | null>(null);
  const trackHeights = project.tracks.map((track) => {
    const base = project.trackHeights?.[track.id] ?? rowHeight;
    const value = resizingTrack?.id === track.id ? resizingTrack.height : base;
    return Math.max(28, Math.min(320, value));
  });
  const trackTops: number[] = [];
  let trackAcc = 0;
  for (const value of trackHeights) {
    trackTops.push(trackAcc);
    trackAcc += value;
  }
  const tracksHeight = trackHeights.reduce((sum, value) => sum + value, 0);
  const topOf = (index: number) => (index < trackTops.length ? trackTops[index] : tracksHeight);
  const heightOf = (index: number) => trackHeights[index] ?? rowHeight;
  const orbitLayout = document.documentElement.dataset.theme === 'orbit';
  const clipHeightOf = (index: number) => Math.max(18, heightOf(index) - (orbitLayout ? 8 : 16));
  const indexAtY = (y: number) => {
    for (let index = 0; index < trackHeights.length; index += 1) {
      if (y < trackTops[index] + trackHeights[index]) return index;
    }
    return -1;
  };
  const startTrackResize = (event: React.PointerEvent, track: Track) => {
    event.preventDefault();
    event.stopPropagation();
    const index = project.tracks.findIndex((item) => item.id === track.id);
    const startHeight = heightOf(index);
    resizeState.current = { id: track.id, startY: event.clientY, startHeight, height: startHeight };
    setResizingTrack({ id: track.id, height: startHeight });
    const onMove = (moveEvent: PointerEvent) => {
      const state = resizeState.current;
      if (!state) return;
      const next = Math.max(28, Math.min(320, state.startHeight + (moveEvent.clientY - state.startY)));
      state.height = next;
      setResizingTrack({ id: state.id, height: next });
    };
    const onUp = () => {
      const state = resizeState.current;
      resizeState.current = null;
      if (state) setTrackHeightOf(state.id, state.height);
      setResizingTrack(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // 虚拟化：只渲染视口附近的片段与刻度。
  const visibleStart = Math.max(0, Math.floor((scroll.left - HEADER_WIDTH - 240) / zoom));
  const visibleEnd = Math.ceil((scroll.left + scroll.width + 240) / zoom);
  const viewStart = Math.max(0, Math.floor(visibleStart / 12) * 12 - OVERSCAN_FRAMES);
  const viewEnd = Math.min(total + 1, visibleEnd + OVERSCAN_FRAMES);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    // 轨道头不参与 React 渲染节奏，直接同步 transform，滚动时零延迟。
    const paintHeaders = () => {
      if (headersRef.current) headersRef.current.style.transform = `translateX(${element.scrollLeft}px)`;
    };
    const update = () => {
      setScroll({ left: element.scrollLeft, width: element.clientWidth });
      paintHeaders();
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, []);

  // 播放时按 PR 的方式整页跟随：播放头越过可视区 90% 时翻一页，倒退时贴左。
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !playing) return;
    const lane = Math.max(120, element.clientWidth - HEADER_WIDTH);
    const x = currentFrame * zoom;
    const left = element.scrollLeft;
    const maxScroll = Math.max(0, total * zoom - lane);
    if (x < left || x > left + lane * 0.9) {
      const next = x < left ? x : left + lane;
      element.scrollLeft = Math.max(0, Math.min(maxScroll, next));
    }
  }, [currentFrame, playing, zoom, total]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = 0;
  }, [scopeSequenceId]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.altKey) return;
      event.preventDefault();
      const current = useEditorStore.getState().zoom;
      const st = useEditorStore.getState();
      const totalFrames = Math.max(
        1,
        st.project.tracks.reduce(
          (max, track) => Math.max(max, ...track.clips.map((clip) => clip.start + clip.duration)),
          0,
        ),
      );
      const lane = Math.max(120, (element.clientWidth || 1) - HEADER_WIDTH);
      const fit = Math.max(0.002, Math.min(64, lane / Math.max(1, totalFrames)));
      // 以鼠标下方的帧为锚点缩放，避免缩放时内容整体从光标下跑掉。
      const rect = element.getBoundingClientRect();
      const anchorPx = Math.max(0, Math.min(lane, event.clientX - rect.left - HEADER_WIDTH));
      const anchorFrame = (element.scrollLeft + anchorPx) / current;
      const next = Math.max(fit, Math.min(64, current * (event.deltaY < 0 ? 1.15 : 0.87)));
      autoFitRef.current = false;
      setZoom(next);
      const applyScroll = () => {
        const maxScroll = Math.max(0, element.scrollWidth - element.clientWidth);
        element.scrollLeft = Math.max(0, Math.min(maxScroll, anchorFrame * next - anchorPx));
        if (headersRef.current) headersRef.current.style.transform = `translateX(${element.scrollLeft}px)`;
        setScroll({ left: element.scrollLeft, width: element.clientWidth });
      };
      window.requestAnimationFrame(() => window.requestAnimationFrame(applyScroll));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  useEffect(() => {
    if (!kfMenu) return;
    const close = (event: PointerEvent) => {
      if (!(event.target as HTMLElement | null)?.closest('.kf-menu')) setKfMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setKfMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [kfMenu]);

  useEffect(() => {
    if (!laneMenu) return;
    const close = (event: PointerEvent) => {
      if (!(event.target as HTMLElement | null)?.closest('.kf-menu')) setLaneMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLaneMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [laneMenu]);

  const startAudioVolumeDrag = (event: React.PointerEvent<HTMLElement>, track: Track) => {
    event.preventDefault();
    event.stopPropagation();
    const startY = event.clientY;
    const startVolume = track.volume;
    const move = (ev: PointerEvent) => {
      const next = Math.max(0, Math.min(200, Math.round(startVolume + (startY - ev.clientY))));
      setTrackVolume(track.id, next);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      endInteraction();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startKeyframeDrag = (event: React.PointerEvent<HTMLElement>, clip: Clip, keyframe: Keyframe) => {
    event.stopPropagation();
    event.preventDefault();
    const clipElement = event.currentTarget.closest('.timeline-clip') as HTMLElement | null;
    if (!clipElement) return;
    const rect = clipElement.getBoundingClientRect();
    const move = (moveEvent: PointerEvent) => {
      const local = Math.max(0, Math.min(clip.duration, Math.round((moveEvent.clientX - rect.left) / zoom)));
      updateKeyframe(clip.id, keyframe.id, { frame: local });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      endInteraction();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const menuKeyframe = (() => {
    if (!kfMenu) return null;
    const clip = project.tracks.flatMap((track) => track.clips).find((item) => item.id === kfMenu.clipId);
    const keyframe = clip?.keyframes.find((item) => item.id === kfMenu.keyframeId);
    return clip && keyframe ? { clip, keyframe } : null;
  })();

  const frameFromClientX = (clientX: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    return Math.max(0, Math.min(total - 1, Math.round((clientX - rect.left) / zoom)));
  };

  const onRulerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    setPlaying(false);
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubbingRef.current = true;
    setCurrentFrame(frameFromClientX(event.clientX, event.currentTarget));
  };

  const onRulerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    setCurrentFrame(frameFromClientX(event.clientX, event.currentTarget));
  };

  const onRulerUp = () => {
    scrubbingRef.current = false;
  };

  const onClipPointerDown = (event: React.PointerEvent<HTMLDivElement>, clip: Clip) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    if (editorMode !== 'edit') {
      useEditorStore.getState().selectClip(clip.id);
      return;
    }
    setPlaying(false);
    const additive = event.ctrlKey || event.metaKey;
    const range = event.shiftKey && selectedClipId && selectedClipId !== clip.id;
    if (range) {
      const track = project.tracks.find((item) => item.clips.some((c) => c.id === clip.id));
      const anchorTrack = project.tracks.find((item) => item.clips.some((c) => c.id === selectedClipId));
      if (track && anchorTrack && track.id === anchorTrack.id) {
        const from = track.clips.findIndex((c) => c.id === selectedClipId);
        const to = track.clips.findIndex((c) => c.id === clip.id);
        const [a, b] = from < to ? [from, to] : [to, from];
        setSelectedClips(track.clips.slice(a, b + 1).map((c) => c.id));
        return;
      }
    }
    if (additive) {
      selectClip(clip.id, { toggle: true });
      return;
    }
    if (!selectedClipIds.includes(clip.id)) selectClip(clip.id);
    const dragIds = selectedClipIds.includes(clip.id) ? selectedClipIds : [clip.id];
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 合成事件无活动指针 */
    }
    const sourceTrack = project.tracks.find((track) => track.clips.some((item) => item.id === clip.id));
    selectTrack(sourceTrack?.id || selectedTrackId);
    const snapEdges = [0, currentFrame];
    if (project.exportRange) snapEdges.push(project.exportRange.start, project.exportRange.end);
    for (const track of project.tracks) {
      for (const item of track.clips) {
        if (item.id === clip.id) continue;
        snapEdges.push(item.start, item.start + item.duration);
      }
    }
    dragRef.current = {
      mode: 'move',
      clipId: clip.id,
      startX: event.clientX,
      startY: event.clientY,
      originalStart: clip.start,
      duration: clip.duration,
      lastDelta: 0,
      lastStart: clip.start,
      lastTrack: sourceTrack?.id || selectedTrackId,
      snapEdges,
      trackType: sourceTrack?.type || 'video',
      trackId: sourceTrack?.id || selectedTrackId,
      audioStartVolume: sourceTrack?.volume ?? 100,
      audioVolumeMode: !!event.altKey && sourceTrack?.type === 'audio',
      el: event.currentTarget,
      previewStart: clip.start,
      previewTrackId: sourceTrack?.id || selectedTrackId,
      members: dragIds
        .map((id) => {
          const memberTrack = project.tracks.find((item) => item.clips.some((c) => c.id === id));
          const memberClip = memberTrack?.clips.find((c) => c.id === id);
          if (!memberTrack || !memberClip) return null;
          return {
            clipId: id,
            start: memberClip.start,
            duration: memberClip.duration,
            trackIndex: project.tracks.indexOf(memberTrack),
            el: document.querySelector<HTMLElement>(`[data-clip-id="${id}"]`),
          };
        })
        .filter(Boolean) as {
        clipId: string;
        start: number;
        duration: number;
        trackIndex: number;
        el: HTMLElement | null;
      }[],
      primaryIndex: dragIds.indexOf(clip.id),
      trackDelta: 0,
    };
  };

  const onTrimPointerDown = (event: React.PointerEvent<HTMLDivElement>, clip: Clip, mode: DragMode) => {
    event.stopPropagation();
    setPlaying(false);
    event.currentTarget.setPointerCapture(event.pointerId);
    const sourceTrack = project.tracks.find((track) => track.clips.some((item) => item.id === clip.id));
    dragRef.current = {
      mode,
      clipId: clip.id,
      startX: event.clientX,
      startY: event.clientY,
      originalStart: clip.start,
      duration: clip.duration,
      lastDelta: 0,
      lastStart: clip.start,
      lastTrack: sourceTrack?.id || selectedTrackId,
      snapEdges: [],
      trackType: sourceTrack?.type || 'video',
      trackId: sourceTrack?.id || selectedTrackId,
      audioStartVolume: sourceTrack?.volume ?? 100,
      audioVolumeMode: false,
      el: event.currentTarget,
      previewStart: clip.start,
      previewTrackId: sourceTrack?.id || selectedTrackId,
    };
  };

  const onClipPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const delta = Math.round(dx / zoom);
    if (drag.trackType === 'audio' && drag.mode === 'move' && drag.audioVolumeMode) {
      const track = project.tracks.find((item) => item.id === drag.trackId);
      const next = Math.max(0, Math.min(200, Math.round(drag.audioStartVolume - dy)));
      if (track) setTrackVolume(track.id, next);
      setAudioHint({ x: event.clientX, y: event.clientY - 14, text: `${track?.name || '音频'}  ${next}%` });
      return;
    }
    if (drag.mode === 'move') {
      let targetTrackId = drag.lastTrack;
      const lane = event.currentTarget.closest('.lane-stack') as HTMLElement | null;
      if (lane) {
        const rect = lane.getBoundingClientRect();
        const index = indexAtY(event.clientY - rect.top);
        const hovered = index >= 0 ? project.tracks[index] : null;
        if (hovered && hovered.type === drag.trackType) targetTrackId = hovered.id;
        else if ((!hovered && event.clientY > rect.top + tracksHeight) || event.clientY > rect.bottom - 12) {
          // 拖到所有轨道下方的空白区域：松手时自动补一条同类型轨道。
          targetTrackId = NEW_TRACK_ID;
        }
      }
      let nextStart = Math.max(0, drag.originalStart + delta);
      let guide: number | null = null;
      if (snapEnabled) {
        const tolerance = Math.max(1, 8 / zoom);
        const edges = drag.snapEdges;
        let best = tolerance + 1;
        for (const edge of edges) {
          if (Math.abs(nextStart - edge) < best) {
            best = Math.abs(nextStart - edge);
            nextStart = edge;
            guide = edge;
          }
          const end = nextStart + drag.duration;
          if (Math.abs(end - edge) < best) {
            best = Math.abs(end - edge);
            nextStart = edge - drag.duration;
            guide = edge;
          }
        }
        nextStart = Math.max(0, nextStart);
      }
      setSnapFrame(guide);
      if (targetTrackId !== NEW_TRACK_ID && targetTrackId !== drag.trackId) {
        const hoveredTrack = project.tracks.find((track) => track.id === targetTrackId);
        if (hoveredTrack && hoveredTrack.type === drag.trackType) {
          nextStart = insertStartFor(hoveredTrack.clips, drag.clipId, nextStart, drag.duration);
        }
      }
      drag.previewStart = nextStart;
      drag.previewTrackId = targetTrackId;
      drag.lastStart = nextStart;
      const targetIndex =
        targetTrackId === NEW_TRACK_ID
          ? project.tracks.length
          : Math.max(
              0,
              project.tracks.findIndex((track) => track.id === targetTrackId),
            );
      const primaryIndex = drag.primaryIndex ?? 0;
      const primaryMember = drag.members?.[primaryIndex];
      const trackDelta = primaryMember ? targetIndex - primaryMember.trackIndex : 0;
      drag.trackDelta = trackDelta;
      const deltaFrames = nextStart - drag.originalStart;
      if (drag.members && drag.members.length > 1) {
        const ghosts: { id: string; left: number; top: number; width: number; height: number }[] = [];
        for (const member of drag.members) {
          const memberStart = Math.max(0, member.start + deltaFrames);
          const memberIndex = Math.max(0, Math.min(project.tracks.length, member.trackIndex + trackDelta));
          const memberTrack = project.tracks[memberIndex];
          const typeOk =
            memberIndex >= project.tracks.length ||
            (!!memberTrack && (memberTrack.type === 'audio') === (drag.trackType === 'audio'));
          const appliedIndex = typeOk ? memberIndex : member.trackIndex;
          if (member.el) member.el.style.transform = `translateX(${(memberStart - member.start) * zoom}px)`;
          ghosts.push({
            id: member.clipId,
            left: memberStart * zoom,
            top: topOf(appliedIndex) + 8,
            width: Math.max(12, member.duration * zoom),
            height: clipHeightOf(appliedIndex),
          });
        }
        setDragGhosts(ghosts);
      } else if (drag.el) {
        // 单个片段同样显示落点幽灵，落点轨道与多选保持一致。
        drag.el.style.transform = `translateX(${(nextStart - drag.originalStart) * zoom}px)`;
        setDragGhosts([
          {
            id: drag.clipId,
            left: nextStart * zoom,
            top: topOf(targetTrackId === NEW_TRACK_ID ? project.tracks.length : targetIndex) + 8,
            width: Math.max(12, drag.duration * zoom),
            height: clipHeightOf(targetTrackId === NEW_TRACK_ID ? project.tracks.length : targetIndex),
          },
        ]);
      }
      drag.lastTrack = targetTrackId;
    } else {
      const edge = drag.mode === 'trim-left' ? 'left' : 'right';
      trimClip(drag.clipId, edge, delta - drag.lastDelta);
      drag.lastDelta = delta;
    }
  };

  const onClipPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setSnapFrame(null);
    setAudioHint(null);
    setDragGhosts([]);
    if (drag) {
      if (drag.el) drag.el.style.transform = '';
      if (drag.mode === 'move' && !drag.audioVolumeMode) {
        const deltaFrames = drag.previewStart - drag.originalStart;
        const trackDelta = drag.trackDelta || 0;
        const changed = deltaFrames !== 0 || trackDelta !== 0;
        let createdTrackId: string | null = null;
        if (changed && drag.previewTrackId === NEW_TRACK_ID) {
          addTrack(drag.trackType as 'video' | 'audio');
          const sameType = project.tracks.filter(
            (track) => track.type === (drag.trackType === 'audio' ? 'audio' : 'video'),
          );
          createdTrackId = sameType[sameType.length - 1]?.id || null;
        }
        if (changed && drag.members && drag.members.length > 1) {
          const moves: { clipId: string; trackId: string; start: number }[] = [];
          for (const member of drag.members) {
            const nextIndex = Math.max(0, Math.min(project.tracks.length, member.trackIndex + trackDelta));
            const nextTrack = project.tracks[nextIndex];
            const originalTrack = project.tracks[member.trackIndex];
            const sameType = !!nextTrack && !!originalTrack && nextTrack.type === originalTrack.type;
            moves.push({
              clipId: member.clipId,
              trackId:
                nextIndex >= project.tracks.length && createdTrackId
                  ? createdTrackId
                  : sameType
                    ? nextTrack.id
                    : originalTrack.id,
              start: Math.max(0, member.start + deltaFrames),
            });
            if (member.el) member.el.style.transform = '';
          }
          moveClips(moves);
        } else if (changed) {
          moveClip(drag.clipId, createdTrackId || drag.previewTrackId, drag.previewStart);
        } else {
          endInteraction();
        }
      } else {
        endInteraction();
      }
    } else {
      endInteraction();
    }
  };

  const onMarqueeDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.timeline-clip, .context-menu, button')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    marqueeRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      base: selectedClipIds,
      additive: event.ctrlKey || event.metaKey,
      active: false,
      rect,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 合成事件无活动指针 */
    }
    setPlaying(false);
  };

  const onMarqueeMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = marqueeRef.current;
    if (!state) return;
    const x = event.clientX - state.rect.left;
    const y = event.clientY - state.rect.top;
    const dx = x - state.x;
    const dy = y - state.y;
    if (!state.active && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    state.active = true;
    const left = Math.min(state.x, x);
    const top = Math.min(state.y, y);
    const w = Math.abs(dx);
    const h = Math.abs(dy);
    setMarquee({ x: left, y: top, w, h });
    const ids: string[] = [];
    project.tracks.forEach((track, index) => {
      track.clips.forEach((clip) => {
        const cx0 = clip.start * zoom;
        const cx1 = (clip.start + clip.duration) * zoom;
        const cy0 = topOf(index);
        const cy1 = cy0 + heightOf(index);
        if (cx1 >= left && cx0 <= left + w && cy1 >= top && cy0 <= top + h) ids.push(clip.id);
      });
    });
    setSelectedClips(state.additive ? [...new Set([...state.base, ...ids])] : ids);
  };

  const onMarqueeUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = marqueeRef.current;
    marqueeRef.current = null;
    setMarquee(null);
    if (!state) return;
    if (!state.active) setCurrentFrame(frameFromClientX(event.clientX, contentRef.current || event.currentTarget));
    endInteraction();
  };

  const onLaneContextMenu = (event: React.MouseEvent<HTMLDivElement>, track: Track) => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    const rect = contentRef.current?.getBoundingClientRect();
    const frame = rect ? frameFromClientX(event.clientX, contentRef.current as HTMLElement) : currentFrame;
    setKfMenu(null);
    setClipMenu(null);
    setLaneMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 240)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 220)),
      frame,
      trackId: track.id,
    });
  };

  const secondFrames = Math.max(1, Math.round(project.fpsValue || 24));
  const minorPx = 10;
  const labelPx = 56;
  // 刻度步长抽到共享纯函数：标签间距 ≥ labelPx、次刻度间距 ≥ minorPx，次刻度整除标签步长（长序列/半屏适配不再只剩 0 标签）。
  const { minorStep, tickStep } = pickRulerSteps(zoom, minorPx, labelPx);
  const minorTicks: number[] = [];
  for (let frame = Math.max(0, Math.floor(viewStart / minorStep) * minorStep); frame <= viewEnd; frame += minorStep) {
    if (frame % tickStep !== 0) minorTicks.push(frame);
  }
  const ticks: number[] = [];
  for (let frame = Math.max(0, Math.floor(viewStart / tickStep) * tickStep); frame <= viewEnd; frame += tickStep) {
    ticks.push(frame);
  }

  const clipsVisible = useMemo(() => {
    const map = new Map<string, Clip[]>();
    for (const track of project.tracks) {
      map.set(
        track.id,
        track.clips.filter((clip) => clip.start + clip.duration >= viewStart && clip.start <= viewEnd),
      );
    }
    return map;
  }, [project.tracks, viewStart, viewEnd]);

  const onTimelineScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    if (headersRef.current) headersRef.current.style.transform = `translateX(${element.scrollLeft}px)`;
    setScroll({ left: element.scrollLeft, width: element.clientWidth });
  };

  const visibleStartFrame = Math.max(0, Math.min(total, scroll.left / Math.max(0.002, zoom)));
  const visibleEndFrame = Math.max(
    visibleStartFrame,
    Math.min(total, (scroll.left + laneWidth) / Math.max(0.002, zoom)),
  );
  // PR 滚动条：滑块宽度与位置严格按可视范围占序列总长的比例，不再有 10% 尾部或 2% 下限。
  const navWidth = Math.min(100, Math.max(0.3, ((visibleEndFrame - visibleStartFrame) / total) * 100));
  const navLeft = Math.min(100 - navWidth, Math.max(0, (visibleStartFrame / total) * 100));

  const laneTrack = laneMenu ? project.tracks.find((track) => track.id === laneMenu.trackId) : undefined;
  const clipboardType = clipboard ? (clipboard.type === 'audio' ? 'audio' : 'video') : null;
  const canPasteHere = Boolean(laneTrack && clipboardType && laneTrack.type === clipboardType);

  const startNavDrag = (event: React.PointerEvent<HTMLElement>, mode: 'move' | 'left' | 'right') => {
    event.preventDefault();
    event.stopPropagation();
    const nav = event.currentTarget.closest('.timeline-nav') as HTMLElement | null;
    if (!nav) return;
    navDrag.current = {
      mode,
      startX: event.clientX,
      startScroll: scrollRef.current?.scrollLeft || 0,
      startZoom: zoom,
      navWidth: Math.max(1, nav.getBoundingClientRect().width),
    };
    const move = (moveEvent: PointerEvent) => {
      const drag = navDrag.current;
      const element = scrollRef.current;
      if (!drag || !element) return;
      const lane = Math.max(120, (element.clientWidth || scroll.width) - HEADER_WIDTH);
      const frameDelta = ((moveEvent.clientX - drag.startX) / drag.navWidth) * total;
      const start = drag.startScroll / drag.startZoom;
      const visible = Math.max(1, lane / drag.startZoom);
      if (drag.mode === 'move') {
        const nextStart = Math.max(0, Math.min(Math.max(0, total - visible), start + frameDelta));
        element.scrollLeft = nextStart * drag.startZoom;
        // 滚动事件是异步派发的，这里立刻把轨道头拉回原位，避免拖动 PR 条时轨道头晚一帧、看起来左右跳。
        if (headersRef.current) headersRef.current.style.transform = `translateX(${element.scrollLeft}px)`;
        setScroll({ left: element.scrollLeft, width: element.clientWidth });
        return;
      }
      const minFrames = Math.min(4, total);
      let nextStart = start;
      let nextVisible = visible;
      if (drag.mode === 'left') {
        nextStart = Math.max(0, Math.min(start + visible - minFrames, start + frameDelta));
        nextVisible = start + visible - nextStart;
      } else {
        const nextEnd = Math.max(start + minFrames, Math.min(total, start + visible + frameDelta));
        nextVisible = nextEnd - start;
      }
      const nextZoom = Math.max(minZoom, Math.min(64, lane / nextVisible));
      setZoom(nextZoom);
      const applyScroll = () => {
        const maxScroll = Math.max(0, element.scrollWidth - element.clientWidth);
        element.scrollLeft = Math.max(0, Math.min(maxScroll, nextStart * nextZoom));
        if (headersRef.current) headersRef.current.style.transform = `translateX(${element.scrollLeft}px)`;
        setScroll({ left: element.scrollLeft, width: element.clientWidth });
      };
      window.requestAnimationFrame(() => window.requestAnimationFrame(applyScroll));
    };
    const up = () => {
      navDrag.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const paneStyle = height ? { height, flexBasis: height } : undefined;
  const menuClip = clipMenu
    ? project.tracks.flatMap((track) => track.clips).find((clip) => clip.id === clipMenu.clipId) || null
    : null;
  const allClips = project.tracks.flatMap((track) => track.clips.map((clip) => ({ clip, track })));
  const anchorClip = linkMenu ? allClips.find((item) => item.clip.id === linkMenu.clipId)?.clip : null;
  const linkCandidates =
    linkMenu && anchorClip
      ? allClips
          .filter(
            (item) =>
              item.clip.id !== anchorClip.id &&
              item.clip.type !== 'sequence' &&
              item.clip.type !== 'fbx' &&
              item.clip.type !== anchorClip.type,
          )
          .sort((a, b) => Math.abs(a.clip.start - anchorClip.start) - Math.abs(b.clip.start - anchorClip.start))
          .slice(0, 10)
      : [];
  const trackMenuClip =
    trackMenu && selectedClipId
      ? allClips.find((item) => item.clip.id === selectedClipId && item.track.id === trackMenu.trackId)?.clip || null
      : null;
  const runClipAction = async (action: () => Promise<string> | string) => {
    setClipMenu(null);
    try {
      const message = await action();
      if (message) onNotify?.(message, 'ok');
    } catch (error) {
      onNotify?.(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  return (
    <section
      className={`timeline-pane mode-${editorMode}${scopeSequenceId ? ' scope-open' : ''}`}
      style={paneStyle}
      onDragOver={(event) => {
        const types = Array.from(event.dataTransfer.types || []);
        if (!types.some((type) => type.includes('p12-effect') || type === 'text/x-p12-source')) return;
        event.preventDefault();
        const sourceDrag = types.includes('text/x-p12-source');
        event.dataTransfer.dropEffect = sourceDrag && !canEditTimeline(editorMode) ? 'none' : 'copy';
      }}
      onDrop={(event) => {
        // T13：素材库/待播面板里的素材可直接拖到视频轨或音频轨，落点即起始帧；拖动时不会触发文件投递遮罩。
        const sourceId = event.dataTransfer.getData('text/x-p12-source');
        if (sourceId) {
          event.preventDefault();
          event.stopPropagation();
          // T16/ADR-0002：审片不改时间线结构；拖入素材必须受 timeline.edit 门禁（UI+store 双重）。
          if (!canEditTimeline(editorMode)) {
            onNotify?.(tx('审片模式不改时间线；请切到「剪辑」后再拖入素材'), 'error');
            return;
          }
          if (scopeSequenceId) {
            onNotify?.(tx('嵌套集合内暂不支持直接拖入素材，请先回到主时间线'), 'error');
            return;
          }
          const source = project.sources.find((item) => item.id === sourceId);
          if (!source) {
            onNotify?.(tx('找不到该素材，可能已被移除'), 'error');
            return;
          }
          const dropTarget = event.target as HTMLElement;
          const dropTrackId = dropTarget.closest('[data-track-id]')?.getAttribute('data-track-id');
          const dropTrack = dropTrackId ? project.tracks.find((track) => track.id === dropTrackId) : null;
          if (dropTrack) {
            const isAudioSource = source.type === 'audio';
            if (isAudioSource !== (dropTrack.type === 'audio')) {
              onNotify?.(tx(isAudioSource ? '音频素材只能放到音频轨' : '画面素材只能放到视频轨'), 'error');
              return;
            }
          }
          const frame =
            dropTrack && contentRef.current
              ? frameFromClientX(event.clientX, contentRef.current)
              : project.currentFrame;
          const clipId = addClip(sourceId, dropTrack ? dropTrack.id : undefined, frame);
          if (clipId) onNotify?.(tx('已加入轨道：' + source.name), 'ok');
          else onNotify?.(tx('未能加入轨道：目标轨道类型不匹配或当前模式不可编辑'), 'error');
          return;
        }
        const visual = event.dataTransfer.getData('text/x-p12-effect');
        const audio = event.dataTransfer.getData('text/x-p12-audio-effect');
        if (!visual && !audio) return;
        event.preventDefault();
        const target = event.target as HTMLElement;
        const clipId = target.closest('[data-clip-id]')?.getAttribute('data-clip-id');
        const trackId = target.closest('[data-track-id]')?.getAttribute('data-track-id');
        if (!clipId && !trackId) {
          onNotify?.(tx('请把效果拖到片段或轨道上'), 'error');
          return;
        }
        if (visual) {
          if (clipId) applyClipEffect(clipId, visual as import('../types').EffectPreset, 70);
          else if (trackId) applyTrackEffect(trackId, visual as import('../types').EffectPreset, 70);
        }
        if (audio) {
          const len = 12;
          if (clipId) {
            setClipFade(
              clipId,
              audio === 'audioFadeIn'
                ? { fadeIn: len, fadeOut: 0 }
                : audio === 'audioFadeOut'
                  ? { fadeIn: 0, fadeOut: len }
                  : { fadeIn: len, fadeOut: len },
            );
          } else if (trackId) {
            applyTrackAudioFade(trackId, audio === 'audioFadeOut' ? 0 : len, audio === 'audioFadeIn' ? 0 : len);
          }
        }
        onNotify?.(tx('效果已应用'), 'ok');
      }}
    >
      <div className="timeline-tools">
        <div className="timeline-tabs" role="tablist" aria-label={tx('时间线标签')}>
          <button
            className={`timeline-tab${!scopeSequenceId ? ' active' : ''}`}
            role="tab"
            aria-selected={!scopeSequenceId}
            onClick={() => exitSequence(scopeStack.length)}
          >
            {tx('主时间线')}
          </button>
          {scopeStack.map((entry, index) => {
            const active = index === scopeStack.length - 1;
            const name =
              (rootProject.sequences || []).find((sequence) => sequence.id === entry.sequenceId)?.name || tx('未命名');
            return (
              <div
                key={`${entry.sequenceId}-${entry.clipId}`}
                className={`timeline-tab${active ? ' active' : ''}`}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (!active) exitSequence(scopeStack.length - 1 - index);
                }}
              >
                <span>
                  {tx('集合')} · {name}
                </span>
                {active && (
                  <button
                    className="timeline-tab-close"
                    title={tx('返回上一层')}
                    onClick={(event) => {
                      event.stopPropagation();
                      exitSequence(1);
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
          <span className="spacer" />
        </div>
        <span className="timeline-title">
          {tx(`${project.tracks.reduce((sum, track) => sum + track.clips.length, 0)} 片段 · ${total} 帧`)}
        </span>
        <div className="spacer" />
        <button className="mini-btn timeline-undo" disabled={!undoable} onClick={undo} title={tx('撤销 Ctrl+Z')}>
          {tr('timeline.undo')}
        </button>
        <button className="mini-btn orbit-extra" disabled={!redoable} onClick={redo} title={tx('重做 Ctrl+Shift+Z')}>
          {tr('timeline.redo')}
        </button>
        <span className="tool-sep" />
        <button
          className="mini-btn timeline-add-video"
          disabled={editorMode !== 'edit'}
          onClick={() => addTrack('video')}
          title={tx('在最上层新增视频轨')}
        >
          {tr('timeline.videoTrack')}
        </button>
        <button
          className="mini-btn timeline-add-audio"
          disabled={editorMode !== 'edit'}
          onClick={() => addTrack('audio')}
          title={tx('在底部新增音频轨')}
        >
          {tr('timeline.audioTrack')}
        </button>
        <button
          className="mini-btn orbit-extra timeline-delete-track"
          disabled={editorMode !== 'edit' || !selectedTrackId}
          onClick={() => selectedTrackId && removeTrack(selectedTrackId)}
          title={tx('删除选中轨道（连同其上的片段，可撤销）')}
        >
          {tx('删除轨道')}
        </button>
        <span className="tool-sep range-sep" />
        <span className="range-tools">
          <span className="muted small">{tx('导出范围')}</span>
          <button
            className="mini-btn"
            title={tx('把当前帧设为入点')}
            onClick={() => setExportRange({ start: currentFrame, end: Math.max(currentFrame + 1, rangeEnd || total) })}
          >
            {tx('入点')}
          </button>
          <span className="zoom-label">{project.exportRange ? `${rangeStart}–${rangeEnd}` : tx('全部')}</span>
          <button
            className="mini-btn"
            title={tx('把当前帧设为出点')}
            onClick={() => setExportRange({ start: rangeStart ? rangeStart - 1 : 0, end: currentFrame + 1 })}
          >
            {tx('出点')}
          </button>
          <button className="mini-btn" disabled={!project.exportRange} onClick={() => setExportRange(null)}>
            {tx('清除')}
          </button>
        </span>
        <span className="tool-sep range-sep" />
        <button
          className={`mini-btn orbit-extra${halfFit ? ' active' : ''}`}
          title={tx('默认半宽：最长片段不超过时间线一半；关闭则整段适配')}
          onClick={() => {
            const next = !halfFit;
            setHalfFit(next);
            autoFitRef.current = true;
            window.localStorage.setItem('p12.timelineHalf', next ? '1' : '0');
            setZoom(Math.max(0.002, Math.min(64, (next ? laneWidth * 0.5 : laneWidth) / Math.max(1, total))));
          }}
        >
          {halfFit ? tx('半宽') : tx('全宽')}
        </button>
        <span className="zoom-label orbit-extra" title={tx('滚轮 + Ctrl 缩放')}>
          {tx(`缩放 ${zoom.toFixed(1)}×`)}
        </span>
        <span className="zoom-label orbit-zoom">{tx(`缩放 ${zoom.toFixed(1)}×`)}</span>
        <span className="tool-sep" />
        <span className="muted small orbit-extra">{tx('轨高')}</span>
        <button
          className="mini-btn orbit-extra"
          onClick={() => {
            resetTrackHeights();
            onTrackHeightChange?.(rowHeight - 8);
          }}
          disabled={!onTrackHeightChange}
        >
          −
        </button>
        <span className="zoom-label orbit-extra">{rowHeight}</span>
        <button
          className="mini-btn orbit-extra"
          onClick={() => {
            resetTrackHeights();
            onTrackHeightChange?.(rowHeight + 8);
          }}
          disabled={!onTrackHeightChange}
        >
          ＋
        </button>
        <button
          className={`mini-btn timeline-snap${snapEnabled ? ' active' : ''}`}
          title={tx('吸附到播放头、片段边缘和入出点')}
          onClick={() => {
            setSnapEnabled((current) => {
              const next = !current;
              window.localStorage.setItem('p12.snap', next ? '1' : '0');
              return next;
            });
          }}
        >
          {tx('吸附')}
        </button>
        <span className="tool-sep" />
        <button
          className="mini-btn timeline-split"
          disabled={editorMode !== 'edit' || !selectedClipId}
          onClick={() => selectedClipId && splitClip(selectedClipId, currentFrame)}
        >
          {tx('分割')}
        </button>
        <button
          className="mini-btn danger timeline-delete"
          disabled={editorMode !== 'edit' || selectedClipIds.length === 0}
          onClick={() => {
            for (const id of [...selectedClipIds]) removeClip(id);
          }}
        >
          {tx('删除')}
        </button>
      </div>

      <div className="timeline-body">
        <div className="timeline-scroll" ref={scrollRef} onScroll={onTimelineScroll}>
          <div className="timeline-grid" style={{ minHeight: RULER_HEIGHT + Math.max(tracksHeight, rowHeight) }}>
            <div className="track-headers" ref={headersRef} style={{ width: HEADER_WIDTH }}>
              <div className="ruler-spacer" />
              {project.tracks.map((track, index) => (
                <TrackHeader
                  key={track.id}
                  track={track}
                  rowHeight={heightOf(index)}
                  active={selectedTrackId === track.id}
                  onSelect={() => {
                    selectTrack(track.id);
                    selectClip(null);
                  }}
                  onMute={() => toggleMute(track.id)}
                  onSolo={() => toggleSolo(track.id)}
                  onResize={(event) => startTrackResize(event, track)}
                  onMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    selectTrack(track.id);
                    setTrackMenu({
                      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 220)),
                      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 240)),
                      trackId: track.id,
                    });
                  }}
                />
              ))}
            </div>

            <div className="timeline-content" ref={contentRef} style={{ width: contentWidth }}>
              <div className="ruler" onPointerDown={onRulerDown} onPointerMove={onRulerMove} onPointerUp={onRulerUp}>
                {minorTicks.map((frame) => (
                  <i key={`m${frame}`} className="ruler-minor" style={{ left: frame * zoom }} />
                ))}
                {ticks.map((frame) => (
                  <span key={frame} style={{ left: frame * zoom }}>
                    {formatRulerLabel(frame, project.fpsValue, timeDisplay)}
                  </span>
                ))}
                {(project.markers || []).map((marker) => (
                  <button
                    key={marker.id}
                    type="button"
                    className="ruler-marker"
                    style={{ left: marker.frame * zoom, borderColor: marker.color, color: marker.color }}
                    title={`${formatRulerLabel(marker.frame, project.fpsValue, timeDisplay)}${marker.note ? ' · ' + marker.note : ''}`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      setCurrentFrame(Math.max(0, Math.min(total - 1, marker.frame)));
                    }}
                  />
                ))}
              </div>

              <div
                className="lane-stack"
                onPointerDown={onMarqueeDown}
                onPointerMove={onMarqueeMove}
                onPointerUp={onMarqueeUp}
                onPointerCancel={onMarqueeUp}
              >
                {project.tracks.map((track, trackIndex) => (
                  <div
                    key={track.id}
                    data-track-id={track.id}
                    className={`lane ${track.type}${track.muted ? ' muted' : ''}`}
                    style={{ height: heightOf(trackIndex) }}
                    onContextMenu={(event) => onLaneContextMenu(event, track)}
                  >
                    {(clipsVisible.get(track.id) || []).map((clip) => {
                      const clipSource = project.sources.find((source) => source.id === clip.sourceId);
                      const audioSource = clipSource && clipSource.type === 'audio' ? clipSource : null;
                      // 序列帧片段：把「张数 / 帧数 / 秒数」直接显示出来，解释一拍二导致的换算。
                      const clipStats =
                        clipSource && clipSource.type === 'images'
                          ? (() => {
                              const count = Math.max(1, (clip.outFrame || clip.inFrame + 1) - clip.inFrame + 1);
                              const seconds = clip.duration / (project.fpsValue || 24);
                              return `${clip.name} · ${count} 张 / ${clip.duration} 帧 / ${seconds.toFixed(1)}s`;
                            })()
                          : clip.name;
                      return (
                        <div
                          key={clip.id}
                          data-clip-id={clip.id}
                          className={`timeline-clip ${selectedClipIds.includes(clip.id) ? 'selected' : ''} ${clip.type}${clip.disabled ? ' disabled' : ''}`}
                          style={{
                            left: clip.start * zoom,
                            width: Math.max(12, clip.duration * zoom),
                            top: orbitLayout ? 4 : 8,
                            height: clipHeightOf(trackIndex),
                            lineHeight: `${clipHeightOf(trackIndex)}px`,
                          }}
                          onPointerDown={(event) => onClipPointerDown(event, clip)}
                          onPointerMove={onClipPointerMove}
                          onPointerUp={onClipPointerUp}
                          onPointerCancel={onClipPointerUp}
                          onDoubleClick={() => {
                            if (clip.type === 'sequence') enterSequence(clip.id);
                          }}
                          title={clip.type === 'audio' ? '按住 Alt 上下拖动调节音量；直接拖动移动片段' : undefined}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            selectClip(clip.id);
                            setClipMenu({
                              x: Math.max(8, Math.min(event.clientX, window.innerWidth - 220)),
                              y: Math.max(8, Math.min(event.clientY, window.innerHeight - 300)),
                              clipId: clip.id,
                            });
                          }}
                        >
                          {clip.type === 'audio' && audioSource && 'outFrame' in clip && (
                            <WaveformCanvas
                              path={audioSource.path}
                              width={Math.max(12, clip.duration * zoom)}
                              height={Math.max(12, clipHeightOf(trackIndex))}
                              start={Math.max(0, clip.inFrame / Math.max(1, audioSource.durationFrames || 1))}
                              end={Math.min(1, (clip.outFrame + 1) / Math.max(1, audioSource.durationFrames || 1))}
                            />
                          )}
                          {clip.type === 'audio' && (
                            <>
                              <span className="audio-centerline" />
                              <span
                                className="audio-vol-line"
                                style={{ bottom: `${Math.max(0, Math.min(100, track.volume / 2))}%` }}
                                onPointerDown={(event) => startAudioVolumeDrag(event, track)}
                                title={tx('上下拖动调节轨道音量')}
                              />
                              <span className="audio-vol-tag">{track.volume}%</span>
                            </>
                          )}
                          {clip.disabled && <span className="clip-badge disabled">{tx('停用')}</span>}
                          {clip.type === 'fbx' && <span className="clip-badge fbx">FBX</span>}
                          {clip.type === 'sequence' && (
                            <span className="clip-badge sequence" title={tx(`嵌套序列 · ${clip.name}`)}>
                              {tx('嵌套')}
                            </span>
                          )}
                          {clip.reverse && <span className="clip-badge reverse">{tx('倒放')}</span>}
                          {clip.freezeFrame && <span className="clip-badge freeze">{tx('定格')}</span>}
                          {clip.transitionIn && (
                            <span
                              className="clip-badge transition"
                              title={tx(`入点转场 · ${clip.transitionIn.type} · ${clip.transitionIn.duration} 帧`)}
                            >
                              {tx('转场')}
                            </span>
                          )}
                          {clip.blendMode && clip.blendMode !== 'normal' && (
                            <span className="clip-badge blend">{clip.blendMode}</span>
                          )}
                          <div
                            className="trim-handle left"
                            onPointerDown={(event) => onTrimPointerDown(event, clip, 'trim-left')}
                            onPointerMove={(event) => {
                              event.stopPropagation();
                              onClipPointerMove(event);
                            }}
                            onPointerUp={(event) => {
                              event.stopPropagation();
                              onClipPointerUp();
                            }}
                          />
                          <span className="clip-label" title={clipStats}>
                            {clipStats}
                          </span>
                          {selectedClipId === clip.id && clip.keyframes.length > 0 && (
                            <div className="clip-kf-row">
                              {clip.keyframes.map((keyframe) => (
                                <i
                                  key={keyframe.id}
                                  className={`clip-kf-dot${keyframe.easing !== 'linear' ? ' eased' : ''}`}
                                  style={{
                                    left: `${clip.duration ? Math.min(99.5, (keyframe.frame / clip.duration) * 100) : 0}%`,
                                  }}
                                  title={tx(`关键帧 ${clip.start + keyframe.frame + 1} · ${keyframe.easing}`)}
                                  onPointerDown={(event) => startKeyframeDrag(event, clip, keyframe)}
                                  onContextMenu={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setKfMenu({
                                      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 190)),
                                      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 230)),
                                      clipId: clip.id,
                                      keyframeId: keyframe.id,
                                    });
                                  }}
                                />
                              ))}
                            </div>
                          )}
                          <div
                            className="trim-handle right"
                            onPointerDown={(event) => onTrimPointerDown(event, clip, 'trim-right')}
                            onPointerMove={(event) => {
                              event.stopPropagation();
                              onClipPointerMove(event);
                            }}
                            onPointerUp={(event) => {
                              event.stopPropagation();
                              onClipPointerUp();
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                ))}
                <div
                  className={`lane drop-zone${dragGhosts.some((ghost) => ghost.top >= tracksHeight) ? ' active' : ''}`}
                  style={{ height: 44 }}
                  title={tx('拖到这里会自动新建一条同类型轨道')}
                >
                  <span>{tx('拖到此处新建轨道')}</span>
                </div>
                {marquee && (
                  <div
                    className="marquee-box"
                    style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
                  />
                )}
                {dragGhosts.map((ghost) => (
                  <div
                    key={ghost.id}
                    className="drag-ghost"
                    style={{ left: ghost.left, top: ghost.top, width: ghost.width, height: ghost.height }}
                  />
                ))}
                <div className="playhead" style={{ left: currentFrame * zoom }} />
                {snapFrame != null && <div className="snap-guide" style={{ left: snapFrame * zoom }} />}
                {project.exportRange && (
                  <div
                    className="export-range"
                    style={{
                      left: project.exportRange.start * zoom,
                      width: Math.max(1, (project.exportRange.end - project.exportRange.start) * zoom),
                    }}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="timeline-nav" title={tx('PR 式滚动条：拖两端缩放可视范围，拖中间平移；上方刻度跟随可视范围')}>
        <div className="timeline-nav-rail">
          <div className="timeline-nav-track" />
          {navWidth < 96 && (
            <>
              <span className="nav-range-label start" style={{ left: `${navLeft}%` }}>
                {Math.max(1, Math.round(visibleStartFrame) + 1)}
              </span>
              <span className="nav-range-label end" style={{ left: `${Math.min(100, navLeft + navWidth)}%` }}>
                {Math.max(1, Math.round(visibleEndFrame))}
              </span>
            </>
          )}
          <div className="timeline-nav-thumb" style={{ left: `${navLeft}%`, width: `${navWidth}%` }}>
            <i className="timeline-nav-handle left" onPointerDown={(event) => startNavDrag(event, 'left')} />
            <div className="timeline-nav-body" onPointerDown={(event) => startNavDrag(event, 'move')}>
              <span className="nav-grip" aria-hidden="true">
                ⋮⋮
              </span>
            </div>
            <i className="timeline-nav-handle right" onPointerDown={(event) => startNavDrag(event, 'right')} />
          </div>
        </div>
      </div>
      {audioHint && (
        <div className="audio-hint" style={{ left: audioHint.x, top: audioHint.y }}>
          {audioHint.text}
        </div>
      )}
      {kfMenu && menuKeyframe && (
        <div
          className="kf-menu"
          style={{ left: kfMenu.x, top: kfMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button
            onClick={() => {
              setCurrentFrame(menuKeyframe.clip.start + menuKeyframe.keyframe.frame);
              setKfMenu(null);
            }}
          >
            {tx('跳到关键帧')}
          </button>
          <button
            onClick={() => {
              kfClipboard.current = menuKeyframe.keyframe;
              setKfMenu(null);
            }}
          >
            {tx('复制')}
          </button>
          <button
            disabled={!kfClipboard.current}
            onClick={() => {
              if (kfClipboard.current) pasteKeyframe(menuKeyframe.clip.id, currentFrame, kfClipboard.current);
              setKfMenu(null);
            }}
          >
            {tx('粘贴到当前帧')}
          </button>
          <button
            onClick={() => {
              removeKeyframe(menuKeyframe.clip.id, menuKeyframe.keyframe.id);
              setKfMenu(null);
            }}
          >
            {tx('删除')}
          </button>
          <div className="kf-menu-sep" />
          <div className="kf-sub">
            <span>{tx('补间曲线 ▸')}</span>
            <div className="kf-submenu">
              {EASING_OPTIONS.map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => {
                    updateKeyframe(menuKeyframe.clip.id, menuKeyframe.keyframe.id, { easing: value });
                    setKfMenu(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {clipMenu && menuClip && (
        <div
          className="kf-menu clip-menu"
          style={{ left: clipMenu.x, top: clipMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          {menuClip.type === 'video' && (
            <button onClick={() => void runClipAction(() => separateClipAudio(menuClip.id))}>
              {tr('clip.separateAudio')}
            </button>
          )}
          <button
            onClick={() => {
              copyClip(menuClip.id);
              setClipMenu(null);
              onNotify?.('已复制片段', 'ok');
            }}
          >
            {tr('common.copy')}
          </button>
          <button
            onClick={() => {
              cutClip(menuClip.id);
              setClipMenu(null);
              onNotify?.('已剪切片段', 'ok');
            }}
          >
            {tr('common.cut')}
          </button>
          <button
            disabled={!clipboard}
            onClick={() => {
              pasteClip();
              setClipMenu(null);
            }}
          >
            {tr('clip.pasteAtPlayhead')}
          </button>
          <div className="kf-menu-sep" />
          {menuClip.linkGroupId ? (
            <button
              onClick={() => {
                unlinkClip(menuClip.id);
                setClipMenu(null);
              }}
            >
              {tx('解除音视频链接')}
            </button>
          ) : (
            <button
              onClick={() => {
                setLinkMenu({ x: clipMenu.x + 8, y: clipMenu.y + 8, clipId: menuClip.id });
                setClipMenu(null);
              }}
            >
              {tx('链接音视频…')}
            </button>
          )}
          {selectedClipIds.length >= 2 && !scopeSequenceId && (
            <button
              onClick={() => {
                const id = nestClips(selectedClipIds);
                setClipMenu(null);
                if (id) onNotify?.(tx('已合并为集合单轨'), 'ok');
              }}
            >
              {tx('合并为集合单轨')}
            </button>
          )}
          {menuClip.type === 'sequence' && (
            <button
              onClick={() => {
                enterSequence(menuClip.id);
                setClipMenu(null);
              }}
            >
              {tx('进入集合单轨')}
            </button>
          )}
          {menuClip.type === 'sequence' && (
            <button
              onClick={() => {
                const ok = dissolveNestedSequence(menuClip.id);
                setClipMenu(null);
                if (ok) onNotify?.(tx('已解散集合单轨'), 'ok');
              }}
            >
              {tx('解散集合单轨')}
            </button>
          )}
          <button
            onClick={() => {
              toggleClipDisabled(menuClip.id);
              setClipMenu(null);
            }}
          >
            {menuClip.disabled ? tr('clip.enable') : tr('clip.disable')}
          </button>
          <button onClick={() => void runClipAction(() => replaceClipMedia(menuClip.id))}>{tr('clip.replace')}</button>
          {menuClip.type === 'video' && (
            <>
              <button
                onClick={() => {
                  setClipFreeze(menuClip.id, !menuClip.freezeFrame, currentFrame);
                  setClipMenu(null);
                }}
              >
                {menuClip.freezeFrame ? tr('clip.unfreeze') : tr('clip.freeze')}
              </button>
              <button
                onClick={() => {
                  setClipReverse(menuClip.id, !menuClip.reverse);
                  setClipMenu(null);
                }}
              >
                {menuClip.reverse ? tr('clip.unreverse') : tr('clip.reverse')}
              </button>
            </>
          )}
          <div className="kf-menu-sep" />
          <button
            className="danger"
            onClick={() => {
              removeClip(menuClip.id);
              setClipMenu(null);
            }}
          >
            {tr('clip.delete')}
          </button>
        </div>
      )}
      {linkMenu && (
        <div
          className="kf-menu clip-menu"
          style={{ left: linkMenu.x, top: linkMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="menu-caption">{tx('选择要链接的片段')}</div>
          {linkCandidates.length === 0 && <div className="menu-hint">{tx('没有可链接的反向类型片段')}</div>}
          {linkCandidates.map(({ clip, track }) => (
            <button
              key={clip.id}
              onClick={() => {
                linkClips([linkMenu.clipId, clip.id]);
                setLinkMenu(null);
              }}
            >
              {track.name} · {clip.name} · {clip.start + 1}
            </button>
          ))}
          <div className="kf-menu-sep" />
          <button onClick={() => setLinkMenu(null)}>{tx('取消')}</button>
        </div>
      )}
      {trackMenu && (
        <div
          className="kf-menu clip-menu"
          style={{ left: trackMenu.x, top: trackMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="menu-caption">
            {project.tracks.find((track) => track.id === trackMenu.trackId)?.name || trackMenu.trackId}
          </div>
          {trackMenuClip &&
            (trackMenuClip.type === 'video' || trackMenuClip.type === 'audio') &&
            (trackMenuClip.linkGroupId ? (
              <button
                onClick={() => {
                  unlinkClip(trackMenuClip.id);
                  setTrackMenu(null);
                  setClipMenu(null);
                }}
              >
                解除音视频链接
              </button>
            ) : (
              <button
                onClick={() => {
                  setLinkMenu({ x: trackMenu.x + 8, y: trackMenu.y + 8, clipId: trackMenuClip.id });
                  setTrackMenu(null);
                }}
              >
                链接音视频…
              </button>
            ))}
          <button
            onClick={() => {
              const ids =
                project.tracks.find((track) => track.id === trackMenu.trackId)?.clips.map((clip) => clip.id) || [];
              setSelectedClips(ids);
              setTrackMenu(null);
            }}
          >
            选择该轨全部片段
          </button>
          <button
            onClick={() => {
              const ids = selectedClipIds.length > 1 ? selectedClipIds : [];
              if (!scopeSequenceId && ids.length >= 2) {
                nestClips(ids);
              }
              setTrackMenu(null);
            }}
            disabled={selectedClipIds.length < 2 || !!scopeSequenceId}
          >
            合并选中片段为集合单轨
          </button>
        </div>
      )}

      {laneMenu && (
        <div
          className="kf-menu clip-menu"
          style={{ left: laneMenu.x, top: laneMenu.y }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="menu-caption">
            {tx(`第 ${laneMenu.frame + 1} 帧`)} · {laneTrack?.name || ''}
          </div>
          {clipboard && laneTrack && !canPasteHere && (
            <div className="menu-hint">
              剪贴板是{clipboard.type === 'audio' ? '音频' : '视频'}片段，不能粘贴到
              {laneTrack.type === 'audio' ? '音频' : '视频'}轨
            </div>
          )}
          <button
            disabled={!canPasteHere}
            onClick={() => {
              pasteClip(laneMenu.trackId, laneMenu.frame);
              setLaneMenu(null);
            }}
          >
            {tx('粘贴到此位置')}
          </button>
          <button
            disabled={!canPasteHere}
            onClick={() => {
              pasteClip(laneMenu.trackId, currentFrame);
              setLaneMenu(null);
            }}
          >
            {tr('clip.pasteAtPlayhead')}
          </button>
        </div>
      )}
    </section>
  );
}

function TrackHeader({
  track,
  rowHeight,
  active,
  onSelect,
  onMute,
  onSolo,
  onResize,
  onMenu,
}: {
  track: Track;
  rowHeight: number;
  active: boolean;
  onSelect: () => void;
  onMute: () => void;
  onSolo: () => void;
  onResize: (event: React.PointerEvent) => void;
  onMenu: (event: React.MouseEvent) => void;
}) {
  return (
    <div
      className={`track-header ${track.type}${active ? ' active' : ''}`}
      data-track-id={track.id}
      style={{ height: rowHeight }}
      onClick={onSelect}
      onContextMenu={onMenu}
    >
      <span className="track-kind">{track.type === 'video' ? 'V' : 'A'}</span>
      <span className="track-name">{tx(track.name)}</span>
      {track.type === 'audio' && (
        <button
          className={`solo-btn${track.solo ? ' active' : ''}`}
          title={tx(track.solo ? '取消独奏：恢复其它音频轨' : '独奏：其他轨道静音')}
          aria-label={tx('独奏')}
          aria-pressed={!!track.solo}
          onClick={(event) => {
            event.stopPropagation();
            onSolo();
          }}
        >
          S
        </button>
      )}
      <button
        className={`mute-btn${track.muted ? ' muted' : ''}`}
        title={tx(
          track.type === 'audio'
            ? track.muted
              ? '取消静音：恢复这条音频轨'
              : '静音：这条音频轨不出声，导出同样生效'
            : track.muted
              ? '恢复该轨画面与内嵌声音'
              : '静音：隐藏该轨画面并静音内嵌音频，导出同样生效',
        )}
        aria-label={tx('静音')}
        aria-pressed={!!track.muted}
        onClick={(event) => {
          event.stopPropagation();
          onMute();
        }}
      >
        M
      </button>
      <span className="track-resize" title={tx('拖动调整这条轨道的高度')} onPointerDown={onResize} />
    </div>
  );
}
