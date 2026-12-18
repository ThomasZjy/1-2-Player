import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  AlignmentMode,
  BlendMode,
  CropRect,
  EasingMode,
  EffectPreset,
  ImageClip,
  MontagePreset,
  VideoClip,
} from '../types';
import { cropSize, imageFrames, isImageSource } from '../lib/timeline';
import { montageBoxes } from '../lib/compositor';
import { selectedClip, useEditorStore } from '../store/editorStore';
import { audioMeter } from '../lib/audioMeter';
import { translatePhrase, useT } from '../lib/i18n';
import { parse as parseExposureCsv } from '../../shared/exposureCsv.js';
import { collectUsedSourceIds } from '../../shared/sourceUsage.js';
import { EFFECT_PRESETS } from '../lib/effects';
import { canEditEffects, canEditTimeline } from '../lib/modePermissions';
import EffectsPanel from './EffectsPanel';
import ChromaKeyPanel from './ChromaKeyPanel';
const tx = translatePhrase;

interface SavedRatio {
  id: string;
  label: string;
  ratio: number;
}

interface ResolutionPreset {
  label: string;
  width: number;
  height: number;
}

const BUILTIN_RATIOS: SavedRatio[] = [
  { id: 'r16x9', label: '16:9', ratio: 16 / 9 },
  { id: 'r9x16', label: '9:16', ratio: 9 / 16 },
  { id: 'r1x1', label: '1:1', ratio: 1 },
  { id: 'r4x3', label: '4:3', ratio: 4 / 3 },
  { id: 'r239', label: '2.39:1', ratio: 2.39 },
  { id: 'r3x2', label: '3:2', ratio: 3 / 2 },
];

const BUILTIN_RESOLUTIONS: ResolutionPreset[] = [
  { label: '1920×1080', width: 1920, height: 1080 },
  { label: '2560×1440', width: 2560, height: 1440 },
  { label: '3840×2160', width: 3840, height: 2160 },
  { label: '2048×858', width: 2048, height: 858 },
  { label: '1080×1920 竖屏', width: 1080, height: 1920 },
  { label: '1080×1080 方形', width: 1080, height: 1080 },
];

const ALIGNMENTS: { value: AlignmentMode; label: string }[] = [
  { value: 'automatic', label: '自动（保持比例）' },
  { value: 'horizontal', label: '水平对齐（按宽）' },
  { value: 'vertical', label: '垂直对齐（按高）' },
  { value: 'fill', label: '填充（裁切铺满）' },
  { value: 'overscan', label: '过扫描（放大铺满）' },
];

const MONTAGE_PRESETS: { value: MontagePreset; label: string; slots: string[] }[] = [
  { value: '2x2', label: '四宫格 2×2', slots: ['左上', '右上', '左下', '右下'] },
  { value: '1+2', label: '一大两小 1+2', slots: ['左侧大格', '右上', '右下'] },
  { value: '1+3', label: '一大三小 1+3', slots: ['左侧大格', '右上', '右中', '右下'] },
  { value: 'center', label: '中心 + 四周', slots: ['中心', '左上', '右上', '左下', '右下'] },
  { value: 'radial', label: '中心放射', slots: ['上', '右', '下', '左'] },
];

const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: 'normal', label: '正常' },
  { value: 'multiply', label: '正片叠底' },
  { value: 'screen', label: '滤色' },
  { value: 'overlay', label: '叠加' },
  { value: 'darken', label: '变暗' },
  { value: 'lighten', label: '变亮' },
  { value: 'color-dodge', label: '颜色减淡' },
  { value: 'color-burn', label: '颜色加深' },
  { value: 'hard-light', label: '强光' },
  { value: 'soft-light', label: '柔光' },
  { value: 'difference', label: '差值' },
  { value: 'exclusion', label: '排除' },
  { value: 'hue', label: '色相' },
  { value: 'saturation', label: '饱和度' },
  { value: 'color', label: '颜色' },
  { value: 'luminosity', label: '明度' },
];
const EASINGS: { value: EasingMode; label: string }[] = [
  { value: 'linear', label: '线性' },
  { value: 'easeIn', label: '缓入' },
  { value: 'easeOut', label: '缓出' },
  { value: 'easeInOut', label: '缓入缓出' },
  { value: 'step', label: '阶梯' },
];

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export default function Inspector({
  width,
  onNotify,
  effectsRequest,
  onImport,
  onOpenLibrary,
  multiviewRequest,
}: {
  width?: number;
  onNotify?: (text: string, type?: 'ok' | 'error') => void;
  effectsRequest?: number;
  onImport?: (kind: string) => void;
  onOpenLibrary?: () => void;
  multiviewRequest?: number;
}) {
  const tr = useT();
  const tx = translatePhrase;
  const project = useEditorStore((state) => state.project);
  const selected = useEditorStore((state) => selectedClip(state));
  const selectedClipIds = useEditorStore((state) => state.selectedClipIds);
  const selectClip = useEditorStore((state) => state.selectClip);
  const setSelectedClips = useEditorStore((state) => state.setSelectedClips);
  const selectAllClips = useEditorStore((state) => state.selectAllClips);
  const invertClipSelection = useEditorStore((state) => state.invertClipSelection);
  const clearClipSelection = useEditorStore((state) => state.clearClipSelection);
  const setClipsDuration = useEditorStore((state) => state.setClipsDuration);
  const addMarker = useEditorStore((state) => state.addMarker);
  const updateMarker = useEditorStore((state) => state.updateMarker);
  const removeMarker = useEditorStore((state) => state.removeMarker);
  const setCurrentFrame = useEditorStore((state) => state.setCurrentFrame);
  const addSource = useEditorStore((state) => state.addSource);
  const updateSource = useEditorStore((state) => state.updateSource);
  const addClip = useEditorStore((state) => state.addClip);
  const linkClips = useEditorStore((state) => state.linkClips);
  const unlinkClip = useEditorStore((state) => state.unlinkClip);
  const removeSource = useEditorStore((state) => state.removeSource);
  const cleanupUnusedSources = useEditorStore((state) => state.cleanupUnusedSources);
  const setHolds = useEditorStore((state) => state.setHolds);
  const setHoldsBulk = useEditorStore((state) => state.setHoldsBulk);
  const editorMode = useEditorStore((state) => state.editorMode);
  const applyClipEffect = useEditorStore((state) => state.applyClipEffect);
  const resetClipEffect = useEditorStore((state) => state.resetClipEffect);
  const [effectPreset, setEffectPreset] = useState<EffectPreset>('fadeIn');
  const [effectStrength, setEffectStrength] = useState(70);
  const [sourceMenu, setSourceMenu] = useState(false);
  const [sourceMenuPos, setSourceMenuPos] = useState({ left: 0, top: 0 });
  useEffect(() => {
    if (!sourceMenu) return;
    const close = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.panel-import') || target?.closest('.panel-import-menu')) return;
      setSourceMenu(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSourceMenu(false);
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [sourceMenu]);

  const setClipOpacity = useEditorStore((state) => state.setClipOpacity);
  const setClipTransform = useEditorStore((state) => state.setClipTransform);
  const toggleClipMirror = useEditorStore((state) => state.toggleClipMirror);
  const setClipBlend = useEditorStore((state) => state.setClipBlend);
  const setClipCropEditing = useEditorStore((state) => state.setClipCropEditing);
  const setCropRatio = useEditorStore((state) => state.setCropRatio);
  const setClipCropRatio = useEditorStore((state) => state.setClipCropRatio);
  const setClipFbx = useEditorStore((state) => state.setClipFbx);
  const clipCropRatio = useEditorStore((state) => state.clipCropRatio);
  const clipCropEditing = useEditorStore((state) => state.clipCropEditing);
  const toggleClipDisabled = useEditorStore((state) => state.toggleClipDisabled);
  const setClipReverse = useEditorStore((state) => state.setClipReverse);
  const setClipFreeze = useEditorStore((state) => state.setClipFreeze);
  const toggleKeyframe = useEditorStore((state) => state.toggleKeyframe);
  const updateKeyframe = useEditorStore((state) => state.updateKeyframe);
  const setCrop = useEditorStore((state) => state.setCrop);
  const setClipCrop = useEditorStore((state) => state.setClipCrop);
  const setClipTransition = useEditorStore((state) => state.setClipTransition);
  const setMontage = useEditorStore((state) => state.setMontage);
  const setMontageBox = useEditorStore((state) => state.setMontageBox);
  const setMontageSlot = useEditorStore((state) => state.setMontageSlot);
  const setMontageConfig = useEditorStore((state) => state.setMontageConfig);
  const nestClips = useEditorStore((state) => state.nestClips);
  const createMontageCollection = useEditorStore((state) => state.createMontageCollection);
  const updateSequence = useEditorStore((state) => state.updateSequence);
  const setMontageRegionAudio = (
    sequenceId: string,
    regionId: string,
    patch: { volume?: number; fadeIn?: number; fadeOut?: number },
  ) => {
    updateSequence(
      sequenceId,
      (sequence) =>
        sequence.montage
          ? {
              ...sequence,
              montage: {
                ...sequence.montage,
                regions: (sequence.montage.regions || []).map((region) =>
                  region.id === regionId ? { ...region, ...patch } : region,
                ),
              },
            }
          : sequence,
      `montage-audio-${regionId}`,
    );
  };
  const selectedSequence =
    selected?.type === 'sequence'
      ? (project.sequences || []).find((sequence) => sequence.id === selected.sequenceId)
      : undefined;
  const resetClipCrop = useEditorStore((state) => state.resetClipCrop);
  const setProjectSize = useEditorStore((state) => state.setProjectSize);
  const setSourceAlignment = useEditorStore((state) => state.setSourceAlignment);
  const setClipAlignment = useEditorStore((state) => state.setClipAlignment);
  const removeAnnotation = useEditorStore((state) => state.removeAnnotation);
  const updateAnnotation = useEditorStore((state) => state.updateAnnotation);
  const clearAnnotations = useEditorStore((state) => state.clearAnnotations);
  const undo = useEditorStore((state) => state.undo);
  const setCropEditing = useEditorStore((state) => state.setCropEditing);
  const cropEditing = useEditorStore((state) => state.cropEditing);
  const masterVolume = useEditorStore((state) => state.masterVolume);
  const muted = useEditorStore((state) => state.muted);
  const setMasterVolume = useEditorStore((state) => state.setMasterVolume);
  const toggleAudioMute = useEditorStore((state) => state.toggleAudioMute);
  const setTrackVolume = useEditorStore((state) => state.setTrackVolume);
  const toggleMute = useEditorStore((state) => state.toggleMute);
  const toggleSolo = useEditorStore((state) => state.toggleSolo);
  const setClipFade = useEditorStore((state) => state.setClipFade);
  const setName = useEditorStore((state) => state.setName);
  const [tab, setTab] = useState<'clip' | 'effects' | 'key' | 'project' | 'audio' | 'markers' | 'annotations'>(
    'project',
  );
  const multiviewRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (effectsRequest) setTab('effects');
  }, [effectsRequest]);

  useEffect(() => {
    if (!multiviewRequest) return;
    setTab('project');
    const timer = window.setTimeout(() => {
      multiviewRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [multiviewRequest]);
  const [levels, setLevels] = useState({ left: 0, right: 0 });
  const [separating, setSeparating] = useState<string | null>(null);
  useEffect(() => {
    if (tab !== 'audio') return;
    let raf = 0;
    const tick = () => {
      const value = audioMeter.level;
      setLevels((prev) => ({
        left: Math.max(value, prev.left * 0.84),
        right: Math.max(value * 0.94, prev.right * 0.8),
      }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tab]);
  const [diagnostic, setDiagnostic] = useState<{
    message: string;
    code?: string | null;
    stderr?: string;
    args?: string[] | null;
    logPath?: string;
    log?: string;
  } | null>(null);
  const source = selected ? project.sources.find((item) => item.id === selected.sourceId) : undefined;
  // 根轨 + 可达嵌套序列里被引用的素材都算“已用”；孤儿序列不算。
  const usedSourceIds = collectUsedSourceIds(project);
  const unusedSourceCount = project.sources.filter((item) => !usedSourceIds.has(item.id)).length;
  const summaryThumb = (() => {
    const item =
      selected?.type === 'sequence'
        ? (() => {
            const inner = selectedSequence?.tracks
              .flatMap((track) => track.clips)
              .find((clip) => clip.type !== 'sequence');
            return inner ? project.sources.find((candidate) => candidate.id === inner.sourceId) : undefined;
          })()
        : source;
    if (!item) return '';
    if (item.type === 'images') {
      const asset = item.assets[0];
      return (
        (asset?.path ? `file:///${asset.path.replace(/\\/g, '/')}` : '') || asset?.thumbUrl || asset?.originalUrl || ''
      );
    }
    return 'thumbUrl' in item ? item.thumbUrl || '' : '';
  })();
  const fbxSource = selected?.type === 'fbx' && source?.type === 'fbx' ? source : null;
  const crop = cropSize(project);
  const montageDef = project.montage ? MONTAGE_PRESETS.find((item) => item.value === project.montage?.preset) : null;
  const montageClipOptions = project.tracks
    .filter((track) => track.type === 'video')
    .flatMap((track) =>
      track.clips
        .filter((clip) => clip.type !== 'fbx')
        .map((clip) => {
          const item = project.sources.find((candidate) => candidate.id === clip.sourceId);
          const thumbUrl =
            item && item.type === 'images'
              ? (item.assets[0]?.path ? `file:///${item.assets[0].path.replace(/\\/g, '/')}` : '') ||
                item.assets[0]?.thumbUrl ||
                item.assets[0]?.originalUrl ||
                ''
              : item && 'thumbUrl' in item
                ? item.thumbUrl || (item as { path?: string }).path || ''
                : '';
          return {
            id: clip.id,
            name: `${track.name} · ${clip.name}`,
            type: (clip.type === 'sequence' ? 'sequence' : clip.type === 'video' ? 'video' : 'images') as
              | 'video'
              | 'images'
              | 'sequence',
            start: clip.start,
            duration: clip.duration,
            inFrame: 'inFrame' in clip ? clip.inFrame : 0,
            thumbUrl,
            url:
              item && item.type === 'images'
                ? (item.assets[0]?.path ? `file:///${item.assets[0].path.replace(/\\/g, '/')}` : '') || thumbUrl
                : item && 'url' in item
                  ? item.url
                  : '',
          };
        }),
    );
  const selectedMontageClips = montageClipOptions.filter((item) => selectedClipIds.includes(item.id));
  const openMontageWindow = (selectionOnly = false) => {
    const clips = selectionOnly && selectedMontageClips.length >= 2 ? selectedMontageClips : montageClipOptions;
    void window.api?.p1.openMontageWindow({
      projectName: project.name,
      width: project.width,
      height: project.height,
      fps: project.fpsValue || 24,
      montage: project.montage || null,
      frame: project.currentFrame,
      fpsValue: project.fpsValue || 24,
      clips,
    });
  };
  const [bulkHold, setBulkHold] = useState(3);
  const [montageCollectionMsg, setMontageCollectionMsg] = useState('');
  const [csvMessage, setCsvMessage] = useState('');
  const [checkedFrames, setCheckedFrames] = useState<number[]>([]);
  const [activeFrame, setActiveFrame] = useState<number | null>(null);
  const [frameAnchor, setFrameAnchor] = useState<number | null>(null);
  const [bulkDuration, setBulkDuration] = useState(12);
  const [resW, setResW] = useState(String(project.width));
  const [resH, setResH] = useState(String(project.height));
  const [cropWText, setCropWText] = useState('');
  const [cropHText, setCropHText] = useState('');
  const [ratios, setRatios] = useState<SavedRatio[]>(() => [
    ...BUILTIN_RATIOS,
    ...loadJson<SavedRatio[]>('p12.cropRatios', []),
  ]);
  const [resolutions, setResolutions] = useState<ResolutionPreset[]>(() => [
    ...BUILTIN_RESOLUTIONS,
    ...loadJson<ResolutionPreset[]>('p12.resolutions', []),
  ]);
  const [activeRatioId, setActiveRatioId] = useState('');
  const currentFrame = project.currentFrame;
  const keyframes = selected?.keyframes || [];
  const localFrame = selected ? currentFrame - selected.start : 0;
  const currentKeyframe = keyframes.find((keyframe) => keyframe.frame === localFrame) || null;

  useEffect(() => {
    setTab((current) => (current === 'effects' ? current : selected ? 'clip' : 'project'));
  }, [selected?.id]);

  useEffect(() => {
    setResW(String(project.width));
    setResH(String(project.height));
  }, [project.width, project.height]);

  useEffect(() => {
    setCropWText(String(crop.width));
    setCropHText(String(crop.height));
  }, [crop.width, crop.height]);

  const commitCropWidth = () => {
    const maxWidth = Math.max(2, project.width - Math.round(project.width * project.crop.left));
    const value = Math.round(Number(cropWText));
    if (!Number.isFinite(value) || value < 2) {
      setCropWText(String(crop.width));
      return;
    }
    const width = Math.max(2, Math.min(maxWidth, value));
    setCrop({ right: Math.max(0, 1 - project.crop.left - width / project.width) });
    setCropWText(String(width));
  };

  const commitCropHeight = () => {
    const maxHeight = Math.max(2, project.height - Math.round(project.height * project.crop.top));
    const value = Math.round(Number(cropHText));
    if (!Number.isFinite(value) || value < 2) {
      setCropHText(String(crop.height));
      return;
    }
    const height = Math.max(2, Math.min(maxHeight, value));
    setCrop({ bottom: Math.max(0, 1 - project.crop.top - height / project.height) });
    setCropHText(String(height));
  };

  const ratioOptions = useMemo(() => ratios, [ratios]);

  const commitResolution = () => {
    const width = clamp(Math.round(Number(resW) || project.width), 64, 7680);
    const height = clamp(Math.round(Number(resH) || project.height), 64, 4320);
    setProjectSize(width, height);
    setResW(String(width));
    setResH(String(height));
  };

  const saveResolution = () => {
    const entry: ResolutionPreset = {
      label: `${project.width}×${project.height}`,
      width: project.width,
      height: project.height,
    };
    const custom = loadJson<ResolutionPreset[]>('p12.resolutions', []).filter(
      (item) => item.width !== entry.width || item.height !== entry.height,
    );
    window.localStorage.setItem('p12.resolutions', JSON.stringify([...custom, entry]));
    setResolutions([...BUILTIN_RESOLUTIONS, ...custom, entry]);
  };

  const applyRatio = (ratio: number | null, scope: 'global' | 'clip') => {
    if (!ratio) return;
    const baseWidth = scope === 'global' ? project.width : source?.width || project.width;
    const baseHeight = scope === 'global' ? project.height : source?.height || project.height;
    const baseRatio = baseWidth / baseHeight;
    let next: CropRect;
    if (ratio >= baseRatio) {
      const height = baseRatio / ratio;
      next = { left: 0, right: 0, top: (1 - height) / 2, bottom: (1 - height) / 2 };
    } else {
      const width = ratio / baseRatio;
      next = { left: (1 - width) / 2, right: (1 - width) / 2, top: 0, bottom: 0 };
    }
    if (scope === 'global') setCrop(next);
    else if (selected) setClipCrop(selected.id, next);
  };

  const saveCurrentRatio = (scope: 'global' | 'clip') => {
    const baseWidth = scope === 'global' ? project.width : source?.width || project.width;
    const baseHeight = scope === 'global' ? project.height : source?.height || project.height;
    const rect = scope === 'global' ? project.crop : selected?.crop;
    if (!rect) return;
    const pixelWidth = baseWidth * (1 - rect.left - rect.right);
    const pixelHeight = baseHeight * (1 - rect.top - rect.bottom);
    const ratio = Number((pixelWidth / pixelHeight).toFixed(4));
    const entry: SavedRatio = { id: 'c' + Date.now().toString(36), label: ratio.toFixed(2) + ':1', ratio };
    const custom = loadJson<SavedRatio[]>('p12.cropRatios', []).filter((item) => Math.abs(item.ratio - ratio) > 0.001);
    window.localStorage.setItem('p12.cropRatios', JSON.stringify([...custom, entry]));
    setRatios([...BUILTIN_RATIOS, ...custom, entry]);
    setActiveRatioId(entry.id);
    if (scope === 'global') setCropRatio(ratio);
    else setClipCropRatio(ratio);
  };

  const removeRatio = () => {
    const target = ratios.find((item) => item.id === activeRatioId);
    if (!target || BUILTIN_RATIOS.some((item) => item.id === target.id)) return;
    const custom = loadJson<SavedRatio[]>('p12.cropRatios', []).filter((item) => item.id !== target.id);
    window.localStorage.setItem('p12.cropRatios', JSON.stringify(custom));
    setRatios([...BUILTIN_RATIOS, ...custom]);
    setActiveRatioId('');
  };

  const updateSourceAlign = (sourceId: string, alignment: AlignmentMode) => setSourceAlignment(sourceId, alignment);

  const separateAudio = async (source: { id: string; path?: string; duration?: number; name: string }) => {
    if (!window.api) return;
    if (!canEditTimeline(useEditorStore.getState().editorMode)) {
      setDiagnostic({ message: '审片模式不改时间线；请切到「剪辑」后再分离音频' });
      return;
    }
    try {
      setSeparating(source.id);
      const related = project.tracks
        .flatMap((track) => track.clips)
        .find((clip) => clip.sourceId === source.id && clip.type === 'video');
      const start = related ? related.start : project.currentFrame;
      const duration = source.duration || (related ? related.duration / project.fpsValue : 1);
      const result = (await window.api.p1.separateAudio({
        sourceId: source.id,
        path: source.path,
        duration,
        fps: project.fpsValue,
      })) as {
        ok: boolean;
        source?: import('../types').AudioSource;
        error?: { message: string; code?: string | null; stderr?: string; args?: string[] | null; logPath?: string };
        log?: { path: string; text: string; truncated: boolean };
      };
      if (!result.ok || !result.source) {
        setDiagnostic({
          message: result.error?.message || '未知错误',
          code: result.error?.code,
          stderr: result.error?.stderr,
          args: result.error?.args,
          logPath: result.error?.logPath || result.log?.path,
          log: result.log?.text,
        });
        return;
      }
      const audio = result.source;
      updateSource(source.id, { audioDetached: true });
      addSource(audio);
      let audioClipId: string | null = null;
      if (related) {
        audioClipId = addClip(audio.id, undefined, related.start, {
          duration: related.duration,
          inFrame: related.type === 'video' || related.type === 'audio' ? related.inFrame : 0,
        });
      } else {
        audioClipId = addClip(audio.id, undefined, start);
      }
      if (!audioClipId) {
        // P2a：等待分离期间模式切换使 addClip 被拒时回滚标记与素材，不报成功。
        updateSource(source.id, { audioDetached: false });
        removeSource(audio.id);
        setDiagnostic({ message: '未能把分离出的音频放入音频轨（当前模式不改时间线）；请切到「剪辑」后重试' });
        return;
      }
      if (related) linkClips([related.id, audioClipId]);
      onNotify?.('已分离音频并加入音频轨：' + audio.name, 'ok');
      setTab('audio');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setDiagnostic({ message: message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, '') });
    } finally {
      setSeparating(null);
    }
  };

  const imageFrameList = useMemo(
    () => (selected && selected.type === 'images' && isImageSource(source) ? imageFrames(source, selected) : []),
    [selected, source],
  );

  useEffect(() => {
    setCheckedFrames([]);
    setActiveFrame(null);
    setFrameAnchor(null);
  }, [selected?.id]);

  const addChecked = (framesToAdd: number[]) => {
    setCheckedFrames((current) => Array.from(new Set([...current, ...framesToAdd])));
  };

  const toggleChecked = (frameNumber: number) => {
    setCheckedFrames((current) =>
      current.includes(frameNumber) ? current.filter((item) => item !== frameNumber) : [...current, frameNumber],
    );
  };

  // 整行点击只移动光标并“追加”勾选，不再清空已勾选项。
  const selectFrameRow = (frameNumber: number, shift: boolean, additive: boolean) => {
    const frames = imageFrameList.map((frame) => frame.frameNumber);
    if (shift && frameAnchor != null) {
      const from = frames.indexOf(frameAnchor);
      const to = frames.indexOf(frameNumber);
      if (from >= 0 && to >= 0) {
        const [a, b] = from < to ? [from, to] : [to, from];
        addChecked(frames.slice(a, b + 1));
        setActiveFrame(frameNumber);
        return;
      }
    }
    setActiveFrame(frameNumber);
    setFrameAnchor(frameNumber);
    if (additive) {
      toggleChecked(frameNumber);
      return;
    }
    addChecked([frameNumber]);
  };

  const onFrameCheckbox = (frameNumber: number, checked: boolean) => {
    setActiveFrame(frameNumber);
    setFrameAnchor(frameNumber);
    if (checked) addChecked([frameNumber]);
    else toggleChecked(frameNumber);
  };

  const applyBulkHold = () => {
    if (!selected || selected.type !== 'images' || !isImageSource(source)) return;
    const targets = checkedFrames.length
      ? imageFrameList.filter((frame) => checkedFrames.includes(frame.frameNumber))
      : imageFrameList;
    for (const frame of targets) {
      if (frame.assetId) setHolds(selected.id, frame.assetId, bulkHold);
    }
  };

  const importExposureCsv = async () => {
    if (!selected || selected.type !== 'images' || !isImageSource(source)) return;
    try {
      const picked = await window.api?.p1.pickExposureCsv();
      if (!picked) return;
      const parsed = parseExposureCsv(picked.text);
      const byFrame = new Map(imageFrameList.map((frame) => [frame.frameNumber, frame.assetId]));
      const entries = parsed.rows
        .map((row) => ({ assetId: byFrame.get(row.frame), hold: row.hold }))
        .filter((entry): entry is { assetId: string; hold: number } => Boolean(entry.assetId));
      if (!entries.length) {
        setCsvMessage(`CSV: 0 / ${parsed.rows.length}`);
        return;
      }
      setHoldsBulk(selected.id, entries);
      setCsvMessage(
        `CSV: ${entries.length} / ${parsed.rows.length}${parsed.skipped ? ` · skip ${parsed.skipped}` : ''}`,
      );
    } catch (error) {
      setCsvMessage(`CSV: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const invertFrameSelection = () => {
    const all = imageFrameList.map((frame) => frame.frameNumber);
    setCheckedFrames(all.filter((frame) => !checkedFrames.includes(frame)));
  };

  return (
    <>
      <aside className={`inspector mode-${editorMode}`} style={width ? { width, flexBasis: width } : undefined}>
        <div className="inspector-topline">
          <span className="eyebrow">INSPECTOR</span>
          <span className="live-state">
            <i />
            {tx('实时')}
          </span>
        </div>
        <div className="inspector-tabs">
          <button className={tab === 'clip' ? 'active' : ''} onClick={() => setTab('clip')}>
            {tr('inspector.clip')}
          </button>
          <button
            className={tab === 'project' ? 'active' : ''}
            onClick={() => setTab('project')}
            title={tx('画布管理：分辨率、帧率、多画面拼接')}
          >
            {tx('画布')}
          </button>
          <button className={tab === 'audio' ? 'active' : ''} onClick={() => setTab('audio')}>
            {tr('inspector.audio')}
          </button>
          <button className={tab === 'markers' ? 'active' : ''} onClick={() => setTab('markers')}>
            {tr('inspector.markers')}
          </button>
          <button className={tab === 'effects' ? 'active' : ''} onClick={() => setTab('effects')}>
            {tr('inspector.effects')}
          </button>
          <button
            className={tab === 'key' ? 'active' : ''}
            onClick={() => setTab('key')}
            title={tx('超级键：绿幕/蓝幕色键抠像')}
          >
            {tx('抠像')}
          </button>
        </div>
        {tab === 'effects' && <EffectsPanel />}
        {tab === 'key' && <ChromaKeyPanel />}
        {tab === 'project' && (
          <>
            <section>
              <h2 className="section-head">
                <span>{tx('素材库')}</span>
              </h2>
              <div className="library-entry" data-library-entry>
                <div className="library-entry-info">
                  <b>{tx('素材库')}</b>
                  <span className="muted small">
                    {project.sources.length} {tx('个素材')} · {unusedSourceCount} {tx('未入轨')}
                  </span>
                </div>
                <button
                  className="mini-btn primary library-entry-open"
                  onClick={() => onOpenLibrary?.()}
                  title={tx('打开素材库：搜索、筛选、重命名、分离音频；双击或拖到时间线入轨')}
                >
                  {tx('打开素材库')}（{project.sources.length}）
                </button>
                <p className="muted small">
                  {tx(
                    '素材管理与画布管理分开：素材库负责素材的导入、查找与中转；这里只管理画布。导入后先在“导入摆放”里选择作为层/序列与落点。',
                  )}
                </p>
              </div>
            </section>

            <section>
              <h2>{tx('序列 / 主分辨率')}</h2>
              <div className="field-row">
                <span>{tx('名称')}</span>
                <input
                  className="text-input"
                  value={project.name === '未命名序列' ? tx('未命名序列') : project.name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="field-row">
                <span>{tx('画面尺寸')}</span>
                <input
                  className="size-input"
                  type="number"
                  min={64}
                  max={7680}
                  value={resW}
                  onChange={(event) => setResW(event.target.value)}
                  onBlur={commitResolution}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      commitResolution();
                      event.currentTarget.blur();
                    }
                  }}
                />
                <span className="muted">×</span>
                <input
                  className="size-input"
                  type="number"
                  min={64}
                  max={4320}
                  value={resH}
                  onChange={(event) => setResH(event.target.value)}
                  onBlur={commitResolution}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      commitResolution();
                      event.currentTarget.blur();
                    }
                  }}
                />
              </div>
              <div className="field-row">
                <span>{tx('预设')}</span>
                <select
                  className="ratio-select"
                  value={`${project.width}x${project.height}`}
                  onChange={(event) => {
                    const found = resolutions.find((item) => `${item.width}x${item.height}` === event.target.value);
                    if (found) setProjectSize(found.width, found.height);
                  }}
                >
                  {!resolutions.some((item) => item.width === project.width && item.height === project.height) && (
                    <option value={`${project.width}x${project.height}`}>
                      自定义 {project.width}×{project.height}
                    </option>
                  )}
                  {resolutions.map((item) => (
                    <option key={item.label + item.width} value={`${item.width}x${item.height}`}>
                      {tx(item.label)}
                    </option>
                  ))}
                </select>
                <button className="mini-btn" onClick={saveResolution}>
                  {tx('保存')}
                </button>
              </div>
              <div className="field-row">
                <span>{tx('帧率')}</span>
                <select
                  className="ratio-select"
                  value={project.fps}
                  title={tx('持续帧数不变，总时长随帧率变化')}
                  onChange={(event) => useEditorStore.getState().setFps(event.target.value)}
                >
                  {['24', '25', '30', '23.976', '29.97', '60'].map((fps) => (
                    <option key={fps} value={fps}>
                      {fps} fps
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-row">
                <span>{tx('导出尺寸')}</span>
                <b>
                  {crop.width}×{crop.height}
                </b>
              </div>
              <p className="muted small">
                {tx(
                  '主分辨率是底片分辨率：修改后只重新适配画面空间，不改变任何片段的时长、起点或时间线位置（与 Maya / AE 的画布修改一致）。',
                )}
              </p>
            </section>

            <section ref={multiviewRef}>
              <h2>
                {tx('多画面拼接')} <span className="tag-p1">{tx('输出')}</span>
              </h2>
              <div className="field-row">
                <span>{tx('当前构图')}</span>
                <span className="muted small">
                  {project.montage?.mode === 'split'
                    ? tx('自由分割') + ` · ${project.montage.lines?.length || 0} 条线`
                    : project.montage?.mode === 'pip'
                      ? tx('画中画')
                      : project.montage?.mode === 'single'
                        ? tx('单画面')
                        : project.montage
                          ? tx('旧版预设布局')
                          : tx('关闭（按轨道叠加）')}
                </span>
              </div>
              <button className="mini-btn" onClick={() => openMontageWindow(false)}>
                {tx('编辑构图…')}
              </button>
              <button
                className="mini-btn"
                disabled={selectedMontageClips.length < 2}
                onClick={() => openMontageWindow(true)}
                title={tx('只用当前选中的视频片段拼接')}
              >
                {tx('用选中片段拼接…')}
              </button>
              <button
                className="mini-btn"
                disabled={selectedMontageClips.length < 2 || selectedMontageClips.length > 4}
                onClick={() => {
                  const id = createMontageCollection(selectedMontageClips.map((item) => item.id));
                  setMontageCollectionMsg(
                    id ? '已生成多画面集合单轨；双击该集合可进入二级编辑。' : '请选择 2–4 个视频/图片片段。',
                  );
                }}
                title={tx('把 2–4 个选中片段生成一条可进入编辑的多画面集合轨')}
              >
                {tx('生成集合单轨')}
              </button>
              {montageCollectionMsg && <p className="muted small">{montageCollectionMsg}</p>}
              {project.montage && !project.montage.mode && (
                <p className="muted small">{tx('旧版预设布局仍可预览/导出；点“编辑构图”可重建为自由分割或画中画。')}</p>
              )}
              <p className="muted small">
                {tx('在独立窗口中用直线把画面切开，或使用画中画；每个区域绑定一个片段，预览和导出共用同一套构图。')}
              </p>
            </section>

            <section>
              <h2>
                {tx('全局 Crop')} <span className="tag-p1">{tx('输出')}</span>
                <button
                  className={`mini-btn crop-edit-btn${cropEditing ? ' active' : ''}`}
                  onClick={() => setCropEditing(!cropEditing)}
                >
                  {cropEditing ? tx('结束裁剪') : tx('编辑框')}
                </button>
              </h2>
              <div className="crop-preset-row">
                <select
                  className="ratio-select"
                  value={activeRatioId}
                  onChange={(event) => {
                    const id = event.target.value;
                    setActiveRatioId(id);
                    const found = ratioOptions.find((item) => item.id === id);
                    if (found) {
                      applyRatio(found.ratio, 'global');
                      setCropRatio(found.ratio);
                    } else {
                      setCropRatio(null);
                    }
                  }}
                >
                  <option value="">{tx('自由比例')}</option>
                  {ratioOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {tx(item.label)}
                    </option>
                  ))}
                </select>
                <button className="mini-btn" onClick={() => saveCurrentRatio('global')}>
                  {tx('保存比例')}
                </button>
                <button
                  className="mini-btn danger"
                  disabled={!activeRatioId || BUILTIN_RATIOS.some((item) => item.id === activeRatioId)}
                  onClick={removeRatio}
                >
                  {tx('删除')}
                </button>
              </div>
              <div className="crop-grid">
                {(['left', 'top', 'right', 'bottom'] as const).map((edge) => (
                  <label key={edge}>
                    <span>{tx(edge === 'left' ? '左' : edge === 'top' ? '上' : edge === 'right' ? '右' : '下')}</span>
                    <input
                      type="number"
                      min={0}
                      max={95}
                      step={1}
                      value={Math.round(project.crop[edge] * 100)}
                      onChange={(event) =>
                        setCrop({ [edge]: Math.max(0, Math.min(95, Number(event.target.value) || 0)) / 100 } as Partial<
                          typeof project.crop
                        >)
                      }
                    />
                    <span className="muted">%</span>
                  </label>
                ))}
              </div>
              {activeRatioId === '' && (
                <div className="crop-size-row">
                  <span className="muted">{tx('输出')}</span>
                  <input
                    type="number"
                    min={2}
                    step={2}
                    value={cropWText}
                    onChange={(event) => setCropWText(event.target.value)}
                    onBlur={commitCropWidth}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        commitCropWidth();
                        event.currentTarget.blur();
                      }
                    }}
                    title={tx('可清空或输入大数值，失焦后按可用最大宽度收敛')}
                  />
                  <span className="muted">×</span>
                  <input
                    type="number"
                    min={2}
                    step={2}
                    value={cropHText}
                    onChange={(event) => setCropHText(event.target.value)}
                    onBlur={commitCropHeight}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        commitCropHeight();
                        event.currentTarget.blur();
                      }
                    }}
                    title={tx('可清空或输入大数值，失焦后按可用最大高度收敛')}
                  />
                  <span className="muted small">{tx('像素（可先输入超大值，失焦后取可用上限）')}</span>
                </div>
              )}
              <p className="muted small">
                {tx('“编辑框”开启后可在画面里拖动裁剪框、拖四角缩放；数字输入用于精确微调。')}
              </p>
            </section>
          </>
        )}

        {tab === 'clip' && selected?.type === 'fbx' && fbxSource && (
          <section>
            <h2>{tx('FBX 骨骼动画')}</h2>
            <div className="field-row">
              <span>{tx('文件')}</span>
              <b title={fbxSource.path}>{fbxSource.name}</b>
            </div>
            <div className="field-row">
              <span>{tx('骨骼 / 网格')}</span>
              <b>
                {fbxSource.boneCount} / {fbxSource.meshCount}
              </b>
            </div>
            <div className="field-row">
              <span>{tx('开始 / 持续')}</span>
              <b>
                {selected.start + 1} 帧 · {selected.duration} 帧
              </b>
            </div>
            <div className="field-row">
              <span>{tx('动作')}</span>
              <select
                value={selected.actionName}
                onChange={(event) => setClipFbx(selected.id, { actionName: event.target.value })}
              >
                {fbxSource.actionNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-row">
              <span>{tx('摄像机视角')}</span>
              <select
                value={selected.camera}
                onChange={(event) => setClipFbx(selected.id, { camera: event.target.value as typeof selected.camera })}
              >
                <option value="persp">{tx('透视')}</option>
                <option value="front">{tx('前视')}</option>
                <option value="side">{tx('侧视')}</option>
                <option value="top">{tx('顶视')}</option>
              </select>
            </div>
            <div className="field-row">
              <span>{tx('显示模式')}</span>
              <select
                value={selected.display}
                onChange={(event) =>
                  setClipFbx(selected.id, { display: event.target.value as typeof selected.display })
                }
              >
                <option value="skinned">{tx('带蒙皮')}</option>
                <option value="bones">{tx('纯骨骼')}</option>
                <option value="wireframe">{tx('线框')}</option>
              </select>
            </div>
            <div className="field-row">
              <span>{tx('不透明度')}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(selected.opacity * 100)}
                disabled={!canEditEffects(editorMode)}
                onChange={(event) => setClipOpacity(selected.id, Number(event.target.value) / 100)}
              />
              <b>{Math.round(selected.opacity * 100)}%</b>
            </div>
            <p className="muted small">
              {tx(
                'FBX 以透明图层叠加在画面之上，随播放头同步骨骼动作；点视口右下角“360°”可自由环绕，拖拽旋转、滚轮缩放。导出时按当前帧离屏渲染。',
              )}
            </p>
          </section>
        )}

        {tab === 'clip' && selected?.type !== 'fbx' && (
          <section>
            <h2>{tx('所有片段')}</h2>
            <div className="clip-list">
              {project.tracks.map((track) =>
                track.clips.map((clip) => (
                  <button
                    key={clip.id}
                    className={`clip-row${selectedClipIds.includes(clip.id) ? ' selected' : ''}`}
                    onClick={(event) =>
                      selectClip(clip.id, {
                        additive: event.ctrlKey || event.metaKey,
                        toggle: event.ctrlKey || event.metaKey,
                      })
                    }
                    title={tx(`${track.name} · ${clip.start + 1} 起 · ${clip.duration} 帧`)}
                  >
                    <span className={`dot ${clip.type}`} />
                    <span className="ellipsis">{clip.name}</span>
                    <span className="muted">{clip.duration}f</span>
                  </button>
                )),
              )}
            </div>
            <div className="field-row wrap">
              <button className="mini-btn" onClick={selectAllClips}>
                {tx('全选')}
              </button>
              <button className="mini-btn" onClick={invertClipSelection}>
                {tx('反选')}
              </button>
              <button className="mini-btn" onClick={clearClipSelection}>
                {tx('清空')}
              </button>
              <span className="muted small">已选 {selectedClipIds.length}</span>
            </div>
            {selectedClipIds.length > 1 && (
              <div className="inspector-bulk">
                <span>{tx('批量持续')}</span>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={bulkDuration}
                  onChange={(event) => setBulkDuration(Math.max(1, Number(event.target.value) || 1))}
                />
                <span className="muted">{tx('帧')}</span>
                <button className="mini-btn" onClick={() => setClipsDuration(selectedClipIds, bulkDuration)}>
                  {tx('应用')}
                </button>
                <button
                  className="mini-btn"
                  title={tx('把选中的视频片段合并成一个嵌套序列片段')}
                  onClick={() => {
                    const created = nestClips(selectedClipIds);
                    if (created) onNotify?.('已合并为嵌套序列', 'ok');
                  }}
                >
                  {tx('合并为嵌套序列')}
                </button>
              </div>
            )}
            <h2>{tx('片段')}</h2>
            {selected && (
              <div className="clip-summary">
                <div className={`clip-summary-thumb ${selected.type}`}>
                  {summaryThumb ? (
                    <img src={summaryThumb} alt="" />
                  ) : selected.type === 'audio' ? (
                    'AUD'
                  ) : selected.type === 'images' ? (
                    'SEQ'
                  ) : selected.type === 'sequence' ? (
                    'NST'
                  ) : (
                    'VID'
                  )}
                </div>
                <div className="clip-summary-copy">
                  <b>{selected.name}</b>
                  <span>
                    {tx(
                      selected.type === 'audio'
                        ? '音频'
                        : selected.type === 'images'
                          ? '图片序列'
                          : selected.type === 'sequence'
                            ? '嵌套序列'
                            : '视频',
                    )}{' '}
                    · {selected.duration} {tx('帧')}
                  </span>
                </div>
              </div>
            )}
            {editorMode !== 'edit' && (
              <div className="mode-notice">
                {editorMode === 'effects'
                  ? tx('效果模式：只改画面参数，结构编辑已锁定。')
                  : tx('审片模式：只读播放，结构编辑已锁定。')}
              </div>
            )}
            {selected && editorMode === 'effects' && (
              <div className="effect-strip">
                <div className="field-row">
                  <span>{tx('效果预设')}</span>
                  <select
                    value={effectPreset}
                    onChange={(event) => setEffectPreset(event.target.value as EffectPreset)}
                  >
                    {EFFECT_PRESETS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {tx(item.label)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-row">
                  <span>{tx('强度')}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={effectStrength}
                    onChange={(event) => setEffectStrength(Number(event.target.value))}
                  />
                  <b>{effectStrength}%</b>
                </div>
                <div className="effect-actions">
                  <button
                    className="btn-small"
                    onClick={() => applyClipEffect(selected.id, effectPreset, effectStrength)}
                  >
                    {tx('应用效果')}
                  </button>
                  <button className="btn-small" onClick={() => resetClipEffect(selected.id)}>
                    {tx('一键还原')}
                  </button>
                </div>
                <p className="muted small">
                  {tx('预设会生成透明度/缩放/位置关键帧，强度只影响本次预设写入的关键帧。')}
                </p>
              </div>
            )}
            {!selected && (
              <p className="muted small">{tx('在时间线上选中一个片段，可调 Crop、不透明度、画面变换与关键帧。')}</p>
            )}
            {selected && selected.type === 'sequence' && (
              <div className="sequence-info">
                <div className="field-row">
                  <span>{tx('名称')}</span>
                  <b title={selected.name}>{selected.name}</b>
                </div>
                <div className="field-row">
                  <span>{tx('类型')}</span>
                  <b>{tx('嵌套序列')}</b>
                </div>
                <div className="field-row">
                  <span>{tx('开始')}</span>
                  <b>{selected.start + 1} 帧</b>
                </div>
                <div className="field-row">
                  <span>{tx('持续')}</span>
                  <b>{selected.duration} 帧</b>
                </div>
                <div className="field-row">
                  <span>{tx('包含')}</span>
                  <b>
                    {selectedSequence ? selectedSequence.tracks.reduce((sum, track) => sum + track.clips.length, 0) : 0}{' '}
                    个片段 · {selectedSequence?.tracks.length || 0} 条轨道
                  </b>
                </div>
                <div className="field-row">
                  <span>{tx('不透明度')}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(selected.opacity * 100)}
                    disabled={!canEditEffects(editorMode)}
                    onChange={(event) => setClipOpacity(selected.id, Number(event.target.value) / 100)}
                  />
                  <b>{Math.round(selected.opacity * 100)}%</b>
                </div>
                <p className="muted small">
                  {tx('嵌套序列片段可以像视频片段一样移动、裁剪和分割；序列内部保留原来的片段与轨道，最多嵌套两层。')}
                </p>
                {selectedSequence?.montage?.regions?.length ? (
                  <div className="montage-audio">
                    <div className="montage-audio-head">{tx('多画面音频')}</div>
                    {selectedSequence.montage.regions.map((region, index) => {
                      const inner = selectedSequence.tracks
                        .flatMap((track) => track.clips)
                        .find((clip) => clip.id === region.clipId);
                      return (
                        <div className="montage-audio-row" key={region.id}>
                          <div className="montage-audio-name">
                            {index + 1} · {inner?.name || tx('空')}
                          </div>
                          <label>
                            {tx('音量')}
                            <input
                              type="range"
                              min={0}
                              max={200}
                              value={region.volume ?? 100}
                              onChange={(event) =>
                                setMontageRegionAudio(selectedSequence.id, region.id, {
                                  volume: Number(event.target.value),
                                })
                              }
                            />
                            <b>{region.volume ?? 100}%</b>
                          </label>
                          <label>
                            {tx('淡入')}
                            <input
                              type="number"
                              min={0}
                              max={120}
                              value={region.fadeIn ?? 0}
                              onChange={(event) =>
                                setMontageRegionAudio(selectedSequence.id, region.id, {
                                  fadeIn: Math.max(0, Number(event.target.value) || 0),
                                })
                              }
                            />
                            <em>{tx('帧')}</em>
                          </label>
                          <label>
                            {tx('淡出')}
                            <input
                              type="number"
                              min={0}
                              max={120}
                              value={region.fadeOut ?? 0}
                              onChange={(event) =>
                                setMontageRegionAudio(selectedSequence.id, region.id, {
                                  fadeOut: Math.max(0, Number(event.target.value) || 0),
                                })
                              }
                            />
                            <em>{tx('帧')}</em>
                          </label>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            )}
            {selected && source && (
              <>
                <div className="field-row">
                  <span>{tx('名称')}</span>
                  <b title={selected.name}>{selected.name}</b>
                </div>
                <div className="field-row">
                  <span>{tx('类型')}</span>
                  <b>
                    {tx(
                      selected.type === 'video'
                        ? '视频'
                        : selected.type === 'audio'
                          ? '音频'
                          : selected.type === 'sequence'
                            ? '嵌套序列'
                            : '序列帧',
                    )}
                  </b>
                </div>
                <div className="field-row">
                  <span>{tx('开始')}</span>
                  <b>{selected.start + 1} 帧</b>
                </div>
                <div className="field-row">
                  <span>{tx('持续')}</span>
                  <b>{selected.duration} 帧</b>
                </div>
                {source?.type === 'images' && (
                  <>
                    <div className="field-row">
                      <span>{tx('张数')}</span>
                      <b>{Math.max(1, (selected.outFrame || selected.inFrame + 1) - selected.inFrame + 1)} 张</b>
                    </div>
                    <div className="field-row">
                      <span>{tx('时长')}</span>
                      <b>{(selected.duration / (project.fpsValue || 24)).toFixed(2)} 秒</b>
                    </div>
                  </>
                )}
                {selected.type === 'video' && source?.type === 'video' && (
                  <div className="field-row">
                    <span>{tx('音频')}</span>
                    {source.audioDetached ? (
                      <b>{tx('已分离到音频轨')}</b>
                    ) : (
                      <button
                        className="mini-btn"
                        disabled={separating === source.id}
                        onClick={() => void separateAudio(source)}
                      >
                        {tx(separating === source.id ? '分离中…' : '分离音频到轨道')}
                      </button>
                    )}
                  </div>
                )}
                {(selected.type === 'audio' || selected.type === 'video') && (
                  <div className="field-row">
                    <span>{tx('链接')}</span>
                    {selected.linkGroupId ? (
                      <>
                        <b>{tx('与音频/视频同步')}</b>
                        <button
                          className="mini-btn"
                          disabled={editorMode !== 'edit'}
                          onClick={() => unlinkClip(selected.id)}
                        >
                          {tx('解除链接')}
                        </button>
                      </>
                    ) : selectedClipIds.length > 1 ? (
                      <button
                        className="mini-btn"
                        disabled={editorMode !== 'edit'}
                        onClick={() => linkClips(selectedClipIds)}
                      >
                        {tx('链接所选片段')}
                      </button>
                    ) : (
                      <b>{tx('未链接')}</b>
                    )}
                  </div>
                )}
                {(selected.type === 'audio' || selected.type === 'video') && (
                  <div className="clip-fade-row">
                    <label>
                      <span>{tx('淡入')}</span>
                      <input
                        type="number"
                        min={0}
                        max={9999}
                        step={1}
                        value={selected.fadeIn ?? 0}
                        onChange={(event) => setClipFade(selected.id, { fadeIn: Number(event.target.value) })}
                      />
                      <em>{tx('帧')}</em>
                    </label>
                    <label>
                      <span>{tx('淡出')}</span>
                      <input
                        type="number"
                        min={0}
                        max={9999}
                        step={1}
                        value={selected.fadeOut ?? 0}
                        onChange={(event) => setClipFade(selected.id, { fadeOut: Number(event.target.value) })}
                      />
                      <em>{tx('帧')}</em>
                    </label>
                    <button className="mini-btn" onClick={() => setClipFade(selected.id, { fadeIn: 12, fadeOut: 12 })}>
                      {tx('各 12 帧')}
                    </button>
                  </div>
                )}
                {selected.type === 'audio' && (
                  <div className="audio-clip-info">
                    <p className="muted small">
                      {tx(
                        '音频片段：音量使用“音频”标签的轨道音量滑杆，或在时间线音频轨上按住左键上下拖动。波形与淡入淡出已生效。',
                      )}
                    </p>
                  </div>
                )}
                {selected.type !== 'audio' && (
                  <>
                    <div className="field-row">
                      <span>{tx('不透明度')}</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(selected.opacity * 100)}
                        disabled={!canEditEffects(editorMode)}
                        onChange={(event) => setClipOpacity(selected.id, Number(event.target.value) / 100)}
                      />
                      <b>{Math.round(selected.opacity * 100)}%</b>
                      <KeyControls
                        active={!!currentKeyframe?.opacity || currentKeyframe?.opacity === 0}
                        easing={currentKeyframe?.easing || 'linear'}
                        onKey={() => toggleKeyframe(selected.id, currentFrame, ['opacity'])}
                        onEase={(easing) =>
                          currentKeyframe && updateKeyframe(selected.id, currentKeyframe.id, { easing })
                        }
                      />
                    </div>
                    <div className="field-row">
                      <span>{tx('对齐（本段）')}</span>
                      <select
                        value={selected.alignment || ''}
                        title={tx('只影响这一段；留空则跟随素材设置')}
                        onChange={(event) =>
                          setClipAlignment(selected.id, (event.target.value || null) as AlignmentMode | null)
                        }
                      >
                        <option value="">
                          {tx('跟随素材')}（
                          {tx(
                            ALIGNMENTS.find(
                              (item) =>
                                item.value === (source && source.type !== 'audio' ? source.alignment : 'automatic'),
                            )?.label || '自动',
                          )}
                          ）
                        </option>
                        {ALIGNMENTS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {tx(option.label)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field-row">
                      <span>{tx('缩放')}</span>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        step={1}
                        value={Math.round(selected.transform.scale * 100)}
                        disabled={!canEditEffects(editorMode)}
                        onChange={(event) =>
                          setClipTransform(selected.id, {
                            scale: Math.max(0.01, (Number(event.target.value) || 100) / 100),
                          })
                        }
                      />
                      <span className="muted">%</span>
                      <KeyControls
                        active={currentKeyframe?.scale != null}
                        easing={currentKeyframe?.easing || 'linear'}
                        onKey={() => toggleKeyframe(selected.id, currentFrame, ['scale'])}
                        onEase={(easing) =>
                          currentKeyframe && updateKeyframe(selected.id, currentKeyframe.id, { easing })
                        }
                      />
                    </div>
                    <div className="field-row">
                      <span>{tx('位置')}</span>
                      <input
                        type="number"
                        min={-200}
                        max={200}
                        step={1}
                        value={Math.round(selected.transform.x)}
                        disabled={!canEditEffects(editorMode)}
                        onChange={(event) => setClipTransform(selected.id, { x: Number(event.target.value) || 0 })}
                      />
                      <span className="muted">X %</span>
                      <input
                        type="number"
                        min={-200}
                        max={200}
                        step={1}
                        value={Math.round(selected.transform.y)}
                        disabled={!canEditEffects(editorMode)}
                        onChange={(event) => setClipTransform(selected.id, { y: Number(event.target.value) || 0 })}
                      />
                      <span className="muted">Y %</span>
                      <KeyControls
                        active={currentKeyframe?.x != null || currentKeyframe?.y != null}
                        easing={currentKeyframe?.easing || 'linear'}
                        onKey={() => toggleKeyframe(selected.id, currentFrame, ['x', 'y'])}
                        onEase={(easing) =>
                          currentKeyframe && updateKeyframe(selected.id, currentKeyframe.id, { easing })
                        }
                      />
                    </div>
                    <div className="field-row">
                      <span>{tr('inspector.rotation')}</span>
                      <input
                        type="number"
                        min={-3600}
                        max={3600}
                        step={1}
                        value={Math.round(selected.transform.rotation || 0)}
                        disabled={!canEditEffects(editorMode)}
                        onChange={(event) =>
                          setClipTransform(selected.id, { rotation: Number(event.target.value) || 0 })
                        }
                      />
                      <span className="muted">°</span>
                      <KeyControls
                        active={currentKeyframe?.rotation != null}
                        easing={currentKeyframe?.easing || 'linear'}
                        onKey={() => toggleKeyframe(selected.id, currentFrame, ['rotation'])}
                        onEase={(easing) =>
                          currentKeyframe && updateKeyframe(selected.id, currentKeyframe.id, { easing })
                        }
                      />
                    </div>
                    <div className="field-row clip-mirror-row">
                      <span>{tx('镜像')}</span>
                      <div className="mirror-inline" role="group" aria-label={tx('画面镜像')}>
                        <button
                          type="button"
                          className={`mini-btn${selected.transform.flipX ? ' active' : ''}`}
                          aria-pressed={!!selected.transform.flipX}
                          disabled={!canEditEffects(editorMode)}
                          title={tx('水平镜像：左右翻转当前片段，围绕画面中心；可叠加预设与旋转，单独撤销')}
                          onClick={() => toggleClipMirror(selected.id, 'x')}
                        >
                          {tx('水平镜像')}
                        </button>
                        <button
                          type="button"
                          className={`mini-btn${selected.transform.flipY ? ' active' : ''}`}
                          aria-pressed={!!selected.transform.flipY}
                          disabled={!canEditEffects(editorMode)}
                          title={tx('垂直镜像：上下翻转当前片段，围绕画面中心；可叠加预设与旋转，单独撤销')}
                          onClick={() => toggleClipMirror(selected.id, 'y')}
                        >
                          {tx('垂直镜像')}
                        </button>
                      </div>
                    </div>
                    <div className="field-row">
                      <span>{tr('inspector.blend')}</span>
                      <select
                        value={selected.blendMode || 'normal'}
                        onChange={(event) => setClipBlend(selected.id, event.target.value as BlendMode)}
                      >
                        {BLEND_MODES.map((item) => (
                          <option key={item.value} value={item.value}>
                            {tx(item.label)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field-row clip-flags">
                      <button
                        className={`mini-btn${selected.disabled ? ' active' : ''}`}
                        onClick={() => toggleClipDisabled(selected.id)}
                      >
                        {selected.disabled ? '已停用' : '停用'}
                      </button>
                      {selected.type === 'video' && (
                        <>
                          <button
                            className={`mini-btn${selected.reverse ? ' active' : ''}`}
                            onClick={() => setClipReverse(selected.id, !selected.reverse)}
                          >
                            {tx('倒放')}
                          </button>
                          <button
                            className={`mini-btn${selected.freezeFrame ? ' active' : ''}`}
                            onClick={() => setClipFreeze(selected.id, !selected.freezeFrame, currentFrame)}
                          >
                            {tx('定格')}
                          </button>
                        </>
                      )}
                    </div>
                    <div className="clip-crop">
                      <div className="clip-crop-head">
                        <span>
                          {tr('inspector.clipCrop')} <span className="tag-p1">{tx('独立')}</span>
                        </span>
                        <button
                          className={`mini-btn${clipCropEditing ? ' active' : ''}`}
                          onClick={() => setClipCropEditing(!clipCropEditing)}
                        >
                          {clipCropEditing ? tr('inspector.endCropBox') : tr('inspector.cropBox')}
                        </button>
                        <button
                          className="mini-btn"
                          onClick={() => {
                            resetClipCrop(selected.id);
                            setClipCropRatio(null);
                          }}
                        >
                          {tx('重置')}
                        </button>
                        <button
                          className="mini-btn"
                          onClick={() => {
                            if (!selected || !source) return;
                            const assets =
                              'assets' in source
                                ? source.assets.slice(0, 1).map((asset) => ({
                                    id: asset.id,
                                    thumbUrl: asset.thumbUrl || asset.originalUrl || null,
                                    originalUrl: asset.originalUrl || null,
                                  }))
                                : [];
                            void window.api?.p1.openCropWindow({
                              clipId: selected.id,
                              clip: selected,
                              source: {
                                id: source.id,
                                type: source.type,
                                name: source.name,
                                width: 'width' in source ? source.width : undefined,
                                height: 'height' in source ? source.height : undefined,
                                url: 'url' in source ? source.url : undefined,
                                assets,
                              },
                              frame: 'inFrame' in selected ? selected.inFrame : 0,
                              fps: project.fpsValue || Number(project.fps) || 24,
                            });
                          }}
                        >
                          {tx('精调裁剪…')}
                        </button>
                      </div>
                      <div className="crop-preset-row">
                        <select
                          className="ratio-select"
                          value={
                            clipCropRatio
                              ? ratioOptions.find((item) => Math.abs(item.ratio - clipCropRatio) < 1e-4)?.id || 'free'
                              : 'free'
                          }
                          onChange={(event) => {
                            const id = event.target.value;
                            const found = ratioOptions.find((item) => item.id === id);
                            if (found) {
                              applyRatio(found.ratio, 'clip');
                              setClipCropRatio(found.ratio);
                            } else if (id === 'free') {
                              setClipCropRatio(null);
                            }
                          }}
                        >
                          <option value="free">{tx('自由比例（不锁定）')}</option>
                          {ratioOptions.map((item) => (
                            <option key={item.id} value={item.id}>
                              {tx(item.label)}
                            </option>
                          ))}
                        </select>
                        <button className="mini-btn" onClick={() => saveCurrentRatio('clip')}>
                          {tx('保存比例')}
                        </button>
                      </div>
                      <div className="crop-grid">
                        {(['left', 'top', 'right', 'bottom'] as const).map((edge) => (
                          <label key={edge}>
                            <span>
                              {tx(edge === 'left' ? '左' : edge === 'top' ? '上' : edge === 'right' ? '右' : '下')}
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={95}
                              step={1}
                              value={Math.round(selected.crop[edge] * 100)}
                              onChange={(event) =>
                                setClipCrop(selected.id, {
                                  [edge]: Math.max(0, Math.min(95, Number(event.target.value) || 0)) / 100,
                                })
                              }
                            />
                            <span className="muted">%</span>
                          </label>
                        ))}
                      </div>
                      <p className="muted small">
                        {tx(
                          '开启“画面拉框”后可在画面里拖动裁剪框、拖四角缩放；也可用数值/比例精确微调。片段 Crop 不改变时长或时间线位置。',
                        )}
                      </p>
                    </div>

                    <div className="clip-transition">
                      <h3>{tx('入点转场')}</h3>
                      <div className="field-row">
                        <span>{tx('类型')}</span>
                        <select
                          value={selected.transitionIn?.type || 'none'}
                          onChange={(event) => {
                            const value = event.target.value;
                            if (value === 'none') setClipTransition(selected.id, null);
                            else
                              setClipTransition(selected.id, {
                                type: value as import('../types').TransitionType,
                                duration: selected.transitionIn?.duration ?? 12,
                              });
                          }}
                        >
                          <option value="none">{tx('无')}</option>
                          <option value="dissolve">{tx('叠化')}</option>
                          <option value="black">{tx('黑场')}</option>
                          <option value="slideLeft">{tx('左滑')}</option>
                          <option value="slideRight">{tx('右滑')}</option>
                        </select>
                      </div>
                      {selected.transitionIn && (
                        <div className="field-row">
                          <span>{tx('时长')}</span>
                          <input
                            type="number"
                            min={1}
                            max={240}
                            step={1}
                            value={selected.transitionIn.duration}
                            onChange={(event) =>
                              setClipTransition(selected.id, {
                                type: selected.transitionIn!.type,
                                duration: Math.max(1, Math.min(240, Number(event.target.value) || 1)),
                              })
                            }
                          />
                          <span className="muted">{tx('帧')}</span>
                        </div>
                      )}
                      <p className="muted small">
                        {tx(
                          '转场发生在片段入点，与同一轨道上紧挨着的前一个片段衔接；前一个片段结束处会播放它的最后几帧。',
                        )}
                      </p>
                    </div>
                    <p className="muted small">
                      {tx(
                        '关键帧显示在时间线片段的圆点上；曲线可点属性后的下拉，或右键圆点选择。S 键按设置属性切换关键帧。',
                      )}
                    </p>
                  </>
                )}

                {selected.type === 'video' && (
                  <div className="field-row">
                    <span>{tx('源入/出')}</span>
                    <b>
                      {(selected as VideoClip).inFrame + 1} – {(selected as VideoClip).outFrame}
                    </b>
                  </div>
                )}
                {selected.type === 'images' && isImageSource(source) && (
                  <div className="hold-editor">
                    <div className="hold-bulk">
                      <span>{tx('批量')}</span>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={bulkHold}
                        onChange={(event) => setBulkHold(Math.max(1, Number(event.target.value) || 1))}
                      />
                      <button className="mini-btn" onClick={applyBulkHold}>
                        {tx('全部设为')}
                      </button>
                      <button className="mini-btn" onClick={invertFrameSelection}>
                        {tx('反选')}
                      </button>
                      <button className="mini-btn" onClick={() => setCheckedFrames([])}>
                        {tx('清除勾选')}
                      </button>
                      <button
                        className="mini-btn"
                        onClick={() => void importExposureCsv()}
                        title={tx('导入律表 CSV：帧号,持续帧数')}
                      >
                        {tx('导入 CSV')}
                      </button>
                      {checkedFrames.length > 0 ? (
                        <span className="muted small">
                          已勾选 {checkedFrames.length} / {imageFrameList.length} 张
                        </span>
                      ) : (
                        <span className="muted small">{tx('未勾选 · “全部设为”作用于全部')}</span>
                      )}
                      {csvMessage && <span className="muted small">{csvMessage}</span>}
                    </div>
                    <div className="hold-head">
                      <input
                        className="hold-check"
                        type="checkbox"
                        title={tx('全选 / 取消全选')}
                        checked={imageFrameList.length > 0 && checkedFrames.length === imageFrameList.length}
                        onChange={(event) =>
                          setCheckedFrames(event.target.checked ? imageFrameList.map((frame) => frame.frameNumber) : [])
                        }
                      />
                      <span>{tx('源帧')}</span>
                      <span>{tx('文件')}</span>
                      <span>{tx('持续')}</span>
                    </div>
                    <div className="hold-scroll">
                      {imageFrameList.map((frame) => (
                        <div
                          className={`hold-row${frame.missing ? ' missing' : ''}${checkedFrames.includes(frame.frameNumber) ? ' selected' : ''}${activeFrame === frame.frameNumber ? ' active' : ''}`}
                          key={frame.frameNumber}
                          onClick={(event) =>
                            selectFrameRow(frame.frameNumber, event.shiftKey, event.ctrlKey || event.metaKey)
                          }
                        >
                          <input
                            className="hold-check"
                            type="checkbox"
                            checked={checkedFrames.includes(frame.frameNumber)}
                            onChange={(event) => onFrameCheckbox(frame.frameNumber, event.target.checked)}
                            onClick={(event) => event.stopPropagation()}
                          />
                          <span>{frame.frameNumber}</span>
                          <span className="ellipsis">
                            {frame.missing
                              ? '缺帧'
                              : source.assets.find((asset) => asset.id === frame.assetId)?.name || ''}
                          </span>
                          {frame.assetId ? (
                            <input
                              className="hold-input"
                              type="number"
                              min={1}
                              max={999}
                              value={frame.hold}
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) =>
                                setHolds(selected.id, frame.assetId!, Number(event.target.value) || 1)
                              }
                            />
                          ) : (
                            <span className="muted">-</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'markers' && (
          <>
            <section>
              <div className="section-head">
                <h2>{tr('inspector.markers')}</h2>
                <span className="muted small">{project.markers?.length || 0}</span>
              </div>
              <div className="marker-actions">
                <button type="button" className="primary" onClick={() => addMarker('', '#f0c27d')}>
                  {tx('在当前帧添加标注')}
                </button>
                <button
                  type="button"
                  disabled={!project.markers?.length}
                  onClick={async () => {
                    const res = await window.api?.p1.saveMarkersCsv({
                      name: project.name,
                      fps: project.fpsValue,
                      markers: (project.markers || []).map((marker) => ({ frame: marker.frame, note: marker.note })),
                    });
                    if (res?.ok) onNotify?.(`${tx('标注表已导出：')}${res.path}`, 'ok');
                    else if (res && !res.canceled) onNotify?.(res.error || tx('导出失败'), 'error');
                  }}
                >
                  {tx('导出标注表…')}
                </button>
              </div>
              <p className="muted small">
                {tx('标注会显示在时间线刻度上；点击可跳转。导出 CSV 包含序号、帧、时间码和备注。')}
              </p>
              <div className="marker-list">
                {(project.markers || []).map((marker) => (
                  <div className="marker-row" key={marker.id}>
                    <input
                      type="color"
                      className="marker-color"
                      value={marker.color}
                      title={tx('颜色')}
                      onChange={(event) => updateMarker(marker.id, { color: event.target.value })}
                    />
                    <input
                      type="number"
                      className="marker-frame"
                      min={0}
                      value={marker.frame}
                      title={tx('帧')}
                      onChange={(event) => updateMarker(marker.id, { frame: Number(event.target.value) || 0 })}
                    />
                    <input
                      type="text"
                      className="marker-note"
                      value={marker.note}
                      placeholder={tx('备注')}
                      onChange={(event) => updateMarker(marker.id, { note: event.target.value })}
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      title={tx('跳转')}
                      onClick={() => setCurrentFrame(marker.frame)}
                    >
                      ↦
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      title={tx('删除')}
                      onClick={() => removeMarker(marker.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
                {!project.markers?.length && (
                  <p className="muted small">{tx('还没有标注。把播放头移到需要备注的帧，再点“在当前帧添加标注”。')}</p>
                )}
              </div>
            </section>
          </>
        )}

        {tab === 'markers' && (
          <section>
            <div className="section-head">
              <h2>{tx('画笔标注')}</h2>
              <span className="muted small">{project.annotations?.length || 0}</span>
            </div>
            <p className="muted small">
              {tx(
                '在画面左上角开启“画笔”，画线/箭头/矩形/椭圆。标注从当前帧开始显示，持续帧数可在设置里改；导出时可选择是否保留。',
              )}
            </p>
            <div className="marker-actions">
              <button type="button" onClick={() => setCurrentFrame(Math.max(0, project.currentFrame))}>
                {tx('跳到当前帧')}
              </button>
              <button type="button" onClick={undo}>
                {tx('撤销')}
              </button>
              <button type="button" disabled={!project.annotations?.length} onClick={() => clearAnnotations()}>
                {tx('清空全部')}
              </button>
            </div>
            <div className="annotation-list">
              {(project.annotations || []).map((item) => (
                <div className="annotation-row" key={item.id}>
                  <span className="annotation-tool" style={{ color: item.color }}>
                    {item.tool}
                  </span>
                  <input
                    type="number"
                    min={0}
                    className="marker-frame"
                    value={item.frame}
                    title={tx('帧')}
                    onChange={(event) =>
                      updateAnnotation(item.id, { frame: Math.max(0, Number(event.target.value) || 0) })
                    }
                  />
                  <input
                    type="number"
                    min={1}
                    className="marker-frame"
                    value={item.duration}
                    title={tx('持续帧数')}
                    onChange={(event) =>
                      updateAnnotation(item.id, { duration: Math.max(1, Number(event.target.value) || 1) })
                    }
                  />
                  <input
                    type="color"
                    className="marker-color"
                    value={item.color}
                    title={tx('颜色')}
                    onChange={(event) => updateAnnotation(item.id, { color: event.target.value })}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    title={tx('跳转')}
                    onClick={() => setCurrentFrame(item.frame)}
                  >
                    ↦
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    title={tx('删除')}
                    onClick={() => removeAnnotation(item.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
              {!project.annotations?.length && <p className="muted small">{tx('还没有画笔标注。')}</p>}
            </div>
          </section>
        )}

        {tab === 'audio' && (
          <section>
            <h2>{tx('音频')}</h2>
            <p className="muted small">
              {tx('主音量与静音同时作用于预览和导出；任一轨 Solo 时非 Solo 轨静音，Mute 优先。')}
            </p>
            <div className="audio-meter">
              <span className="meter-label">L</span>
              <div className="meter-track">
                <i style={{ width: `${Math.min(100, Math.round(levels.left * 140))}%` }} />
              </div>
              <span className="meter-label">R</span>
              <div className="meter-track">
                <i style={{ width: `${Math.min(100, Math.round(levels.right * 140))}%` }} />
              </div>
            </div>
            <div className="field-row">
              <span>{tx('主音量')}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={muted ? 0 : masterVolume}
                onChange={(event) => setMasterVolume(Number(event.target.value))}
              />
              <b>{muted ? '静音' : `${masterVolume}%`}</b>
              <button className={`mini-btn${muted ? ' active' : ''}`} onClick={toggleAudioMute}>
                {muted ? tx('取消静音') : tx('静音')}
              </button>
            </div>
            <div className="field-row">
              <span>{tx('音频轨')}</span>
              <b>
                {project.tracks.filter((track) => track.type === 'audio').length} {tx('条')}
              </b>
            </div>
            {project.tracks.filter((track) => track.type === 'audio').length === 0 && (
              <p className="muted small">{tx('还没有音频轨。到“工程”页对视频点“分离音频”，或新增音频轨。')}</p>
            )}
            {project.tracks
              .filter((track) => track.type === 'audio')
              .map((track) => (
                <div className="audio-track-row" key={track.id}>
                  <span>{tx(track.name)}</span>
                  <input
                    type="range"
                    min={0}
                    max={200}
                    value={track.volume ?? 100}
                    onChange={(event) => setTrackVolume(track.id, Number(event.target.value))}
                  />
                  <span className="audio-volume">{track.volume ?? 100}%</span>
                  <button
                    className={`mini-btn${track.solo ? ' active' : ''}`}
                    title={tx('独奏：其他轨道静音')}
                    onClick={() => toggleSolo(track.id)}
                  >
                    S
                  </button>
                  <button className={`mini-btn${track.muted ? ' active' : ''}`} onClick={() => toggleMute(track.id)}>
                    {track.muted ? tx('静音') : 'M'}
                  </button>
                </div>
              ))}
            <p className="muted small">{tx('也可以直接在时间线音频轨上按住左键上下拖动快速调音量。')}</p>
          </section>
        )}
      </aside>
      {diagnostic && (
        <div className="modal-overlay">
          <div className="modal diagnostic-modal">
            <header className="modal-header">
              <div>{tx('分离音频失败 · 详细诊断')}</div>
              <button className="icon-close" onClick={() => setDiagnostic(null)}>
                ×
              </button>
            </header>
            <div className="modal-body">
              <div className="error-line" style={{ whiteSpace: 'pre-wrap' }}>
                {diagnostic.message}
              </div>
              {diagnostic.code && (
                <div className="diagnostic-meta">
                  {tx('错误码：')}
                  {diagnostic.code}
                </div>
              )}
              {diagnostic.args && (
                <div className="diagnostic-meta">
                  {tx('FFmpeg 参数：')}
                  {diagnostic.args.join(' ')}
                </div>
              )}
              {diagnostic.stderr && (
                <>
                  <div className="diagnostic-title">FFmpeg stderr</div>
                  <pre className="diagnostic-pre">{diagnostic.stderr}</pre>
                </>
              )}
              {diagnostic.logPath && (
                <div className="diagnostic-meta">
                  {tx('日志文件：')}
                  {diagnostic.logPath}
                </div>
              )}
              {diagnostic.log && (
                <>
                  <div className="diagnostic-title">{tx('最近日志')}</div>
                  <pre className="diagnostic-pre">{diagnostic.log}</pre>
                </>
              )}
            </div>
            <footer className="modal-footer">
              <button
                className="mini-btn"
                onClick={() =>
                  void navigator.clipboard.writeText(
                    [
                      diagnostic.message,
                      diagnostic.code ? '错误码：' + diagnostic.code : '',
                      diagnostic.args ? '参数：' + diagnostic.args.join(' ') : '',
                      diagnostic.stderr ? 'stderr:\n' + diagnostic.stderr : '',
                      diagnostic.log || '',
                    ]
                      .filter(Boolean)
                      .join('\n\n'),
                  )
                }
              >
                {tx('复制诊断')}
              </button>
              <button className="mini-btn" onClick={() => void window.api?.openLog()}>
                {tx('打开日志文件')}
              </button>
              <button className="mini-btn" onClick={() => setDiagnostic(null)}>
                {tx('关闭')}
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}

function KeyControls({
  active,
  easing,
  onKey,
  onEase,
}: {
  active: boolean;
  easing: EasingMode;
  onKey: () => void;
  onEase: (easing: EasingMode) => void;
}) {
  return (
    <span className="key-controls">
      <button className={`k-btn${active ? ' active' : ''}`} title={tx('在当前帧 K 这个属性')} onClick={onKey}>
        K
      </button>
      <select
        className="k-ease"
        value={easing}
        disabled={!active}
        title={active ? '当前关键帧到下一帧的补间曲线' : '先在当前帧按 K'}
        onChange={(event) => onEase(event.target.value as EasingMode)}
      >
        {EASINGS.map((item) => (
          <option key={item.value} value={item.value}>
            {translatePhrase(item.label)}
          </option>
        ))}
      </select>
    </span>
  );
}
