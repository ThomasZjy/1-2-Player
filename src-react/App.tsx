import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Viewer from './components/Viewer';
import Timeline from './components/Timeline';
import Inspector from './components/Inspector';
import { Compositor } from './lib/compositor';
import { timelineDuration } from './lib/timeline';
import { mayaSyncDebug, noteMayaInbound } from './lib/mayaSync';
import { loadAudioFromPath } from './lib/clipActions';
import { parse as parseExposureCsv } from '../shared/exposureCsv.js';
import { normalizeTimeDisplay } from '../shared/timecode.js';
import { setLocale } from './lib/i18n';
import { useT } from './lib/i18n';
import { translatePhrase } from './lib/i18n';
import { canRedo, canUndo, selectedClip, useEditorStore } from './store/editorStore';
import { useApplyPreset } from './lib/presets';
import type {
  AppSettings,
  CropRect,
  FbxSource,
  ImageSource,
  KeyframeProperty,
  MayaBridgeStatus,
  MayaStatus,
  Project,
  ScanResult,
  Source,
} from './types';
import { buildReviewPlan, segmentAtSourceFrame } from './lib/reviewSequence';
import { applyTheme, isOrbitTheme, nextToggleTheme } from './lib/theme';
import type { PendingImport, PendingKind, PlacementOptions } from './lib/importPlacement';

// T10：弹窗与仅在导入/导出/转码时才用到的重模块按需加载，减少启动时下载与解析量。
const ImportDialog = lazy(() => import('./components/ImportDialog'));
const ExportDialog = lazy(() => import('./components/ExportDialog'));
const SettingsDialog = lazy(() => import('./components/SettingsDialog'));
const QueueDialog = lazy(() => import('./components/QueueDialog'));
const tx = translatePhrase;
import { DEFAULT_SHORTCUTS, comboLabel, isEditableTarget, normalizeCombo } from './lib/shortcuts';

interface ProxyUpdate {
  assetId: string;
  proxyUrl?: string;
  proxyPath?: string;
  thumbUrl?: string;
  thumbPath?: string;
}

type SettingsTab = 'load' | 'edit' | 'export' | 'maya' | 'perf' | 'keys' | 'project';
type WorkspaceMode = 'review' | 'edit';

/** 剪辑布局快照：进审片前存下，回剪辑/刷新后恢复；不再用 custom 当持久模式。 */
type EditLayoutSnapshot = {
  showTimeline: boolean;
  showInspector: boolean;
  timelineHeight: number;
  inspectorWidth: number;
  timelineManual: boolean;
};
const EDIT_LAYOUT_KEY = 'p12.editLayout';

function normalizeWorkspace(value: string | null | undefined): WorkspaceMode {
  return value === 'review' ? 'review' : 'edit';
}

function readEditLayoutSnapshot(): Partial<EditLayoutSnapshot> | null {
  try {
    const raw = window.localStorage.getItem(EDIT_LAYOUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EditLayoutSnapshot> | null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];

/** 启动计时（写入主进程日志；仅记录、不改变启动流程）。 */
function bootMark(operation: string, extra: Record<string, unknown> = {}) {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    window.api?.logRendererEvent?.(operation, {
      ms: Math.round(performance.now()),
      dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: nav ? Math.round(nav.loadEventEnd) : null,
      ...extra,
    });
  } catch {
    /* 计时失败不影响启动 */
  }
}
const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'];
const FBX_EXTENSIONS = ['fbx'];
const PSD_EXTENSIONS = ['psd'];
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'tga', 'tif', 'tiff', 'bmp', 'webp', 'exr', 'dpx'];
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function storedNumber(key: string, fallback: number): number {
  const raw = window.localStorage.getItem(key);
  const value = raw == null ? NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export default function App() {
  const tr = useT();
  const tx = translatePhrase;
  const project = useEditorStore((state) => state.project);
  const setClipCrop = useEditorStore((state) => state.setClipCrop);
  const setMontageConfig = useEditorStore((state) => state.setMontageConfig);
  const addAnnotation = useEditorStore((state) => state.addAnnotation);
  const importPsdLayers = useEditorStore((state) => state.importPsdLayers);
  const playing = useEditorStore((state) => state.playing);
  const playbackRate = useEditorStore((state) => state.playbackRate);
  const playDirection = useEditorStore((state) => state.playDirection);
  const loopPlayback = useEditorStore((state) => state.loopPlayback);
  const selectedTrackId = useEditorStore((state) => state.selectedTrackId);
  const masterVolume = useEditorStore((state) => state.masterVolume);
  const muted = useEditorStore((state) => state.muted);
  const trackHeight = useEditorStore((state) => state.trackHeight);
  const setTrackHeight = useEditorStore((state) => state.setTrackHeight);
  const setCropEditing = useEditorStore((state) => state.setCropEditing);
  const setPlaying = useEditorStore((state) => state.setPlaying);
  const setPlayDirection = useEditorStore((state) => state.setPlayDirection);
  const setPlaybackRate = useEditorStore((state) => state.setPlaybackRate);
  const toggleKeyframe = useEditorStore((state) => state.toggleKeyframe);
  const setCurrentFrame = useEditorStore((state) => state.setCurrentFrame);
  const setProject = useEditorStore((state) => state.setProject);
  const placeImportedSources = useEditorStore((state) => state.placeImportedSources);
  const updateSource = useEditorStore((state) => state.updateSource);
  const removeClip = useEditorStore((state) => state.removeClip);
  const splitClip = useEditorStore((state) => state.splitClip);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const selectedClipId = useEditorStore((state) => state.selectedClipId);
  const setHoldsBulk = useEditorStore((state) => state.setHoldsBulk);
  const selectedClipIds = useEditorStore((state) => state.selectedClipIds);
  const setTimeDisplay = useEditorStore((state) => state.setTimeDisplay);
  const undoable = useEditorStore(canUndo);
  const redoable = useEditorStore(canRedo);
  const commandError = useEditorStore((state) => state.commandError);
  const compositor = useMemo(() => new Compositor(), []);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [exporting, setExporting] = useState(false);
  const [multiviewRequest, setMultiviewRequest] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueTab, setQueueTab] = useState<'library' | 'queue'>('queue');
  const [pendingQueue, setPendingQueue] = useState<PendingImport[]>([]);
  const importIntentRef = useRef<'timeline' | 'library'>('timeline');
  const openQueue = (tab: 'library' | 'queue') => {
    setQueueTab(tab);
    setQueueOpen(true);
  };
  const [winState, setWinState] = useState({ fullscreen: false, alwaysOnTop: false });
  const [singleImageHold, setSingleImageHold] = useState(48);
  const [annotationDuration, setAnnotationDuration] = useState(1);
  const importPsdRef = useRef<(filePath?: string) => void>(() => {});
  const [showStats, setShowStats] = useState(false);
  const [fbxVisible, setFbxVisible] = useState(() => {
    try {
      return window.localStorage.getItem('p12.fbxVisible') !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('p12.fbxVisible', fbxVisible ? '1' : '0');
    } catch {}
  }, [fbxVisible]);
  const [proxyMode, setProxyMode] = useState<'auto' | 'all' | 'off'>('auto');
  const toggleFullscreenWindow = () => {
    void window.api
      ?.toggleFullscreen?.()
      .then((next) => {
        if (next) setWinState(next);
      })
      .catch(() => undefined);
  };
  const toggleAlwaysOnTop = () => {
    void window.api
      ?.setAlwaysOnTop?.(!winState.alwaysOnTop)
      .then((next) => {
        if (next) setWinState(next);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    let alive = true;
    void window.api
      ?.getWindowState?.()
      .then((next) => {
        if (alive && next) setWinState(next);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const toggleStats = (next: boolean) => {
    setShowStats(next);
    void window.api?.getSettings().then((current) => {
      if (!current) return;
      void window.api?.updateSettings({ ...current, performance: { ...current.performance, showStats: next } });
    });
  };
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('load');
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  useApplyPreset(appSettings, (values, _surface, previous) => {
    // 界面项直接应用；与 main 设置耦合的三项只在「用户没改过」时覆盖
    // （当前值等于上一档的值，视为沿用预设），避免冲掉用户显式选择。
    setTimelineManual(values.timelineHeight === 'manual');
    if (values.timelineHeight === 'manual') window.localStorage.setItem('p12.timelineManual', '1');
    else window.localStorage.removeItem('p12.timelineManual');
    setTrackHeight(values.trackHeight);
    const untouched = (current: unknown, previousValue: unknown) =>
      !current || (previousValue != null && current === previousValue);
    const proxy = appSettings?.performance?.proxyMode;
    if (untouched(proxy, previous?.proxyPolicy)) {
      setProxyMode(values.proxyPolicy);
      void window.api?.updateSettings({ performance: { proxyMode: values.proxyPolicy } }).catch(() => undefined);
    }
    const pipeline = appSettings?.export?.pipeline;
    if (untouched(pipeline, previous?.exportPipeline)) {
      void window.api?.updateSettings({ export: { pipeline: values.exportPipeline } }).catch(() => undefined);
    }
    const hold = appSettings?.import?.defaultHold;
    if (untouched(hold, previous?.defaultHold)) {
      void window.api?.updateSettings({ import: { defaultHold: values.defaultHold } }).catch(() => undefined);
    }
  });
  const [busyText, setBusyText] = useState('');
  const [toast, setToast] = useState<{ text: string; type?: 'ok' | 'error' } | null>(null);
  const [safeMode, setSafeMode] = useState(false);
  const [recoverable, setRecoverable] = useState<{ savedAt: number; project: Project } | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [pendingPlay, setPendingPlay] = useState(false);
  const [proxyStatus, setProxyStatus] = useState<Record<string, { done: number; total: number }>>({});
  const [mayaStatus, setMayaStatus] = useState<MayaStatus>({ state: 'disconnected', message: 'Maya 未连接' });
  const [mayaBridge, setMayaBridge] = useState<MayaBridgeStatus>({ state: 'stopped', message: '双向桥未启用' });
  const [shortcuts, setShortcuts] = useState<Record<string, string>>({ ...DEFAULT_SHORTCUTS });
  const [seekStepSeconds, setSeekStepSeconds] = useState(1);
  const [doubleClickSeekSeconds, setDoubleClickSeekSeconds] = useState(5);
  const [keyframeProperties, setKeyframeProperties] = useState<KeyframeProperty[]>([
    'opacity',
    'scale',
    'x',
    'y',
    'rotation',
  ]);
  const [dragging, setDragging] = useState(false);
  const [inspectorWidth, setInspectorWidth] = useState(() => {
    const ratio = storedNumber('p12.inspectorRatio', 0);
    if (ratio >= 0.15 && ratio <= 0.45) return clamp(Math.round(window.innerWidth * ratio), 240, 560);
    return clamp(storedNumber('p12.inspectorWidth', 318), 240, 560);
  });
  const [timelineHeight, setTimelineHeight] = useState(() => clamp(storedNumber('p12.timelineHeight', 400), 160, 800));
  const [timelineManual, setTimelineManual] = useState(() => window.localStorage.getItem('p12.timelineManual') === '1');
  const [showTimeline, setShowTimeline] = useState(() =>
    normalizeWorkspace(window.localStorage.getItem('p12.workspace')) === 'review'
      ? false
      : window.localStorage.getItem('p12.showTimeline') === '1',
  );
  const [immersive, setImmersive] = useState(false); // 沉浸全屏：只留画面
  const [peek, setPeek] = useState<'none' | 'top' | 'bottom'>('none'); // 沉浸模式鼠标贴边唤出
  // T11：审片导航可收起为一行紧凑条（只留段号/段名），状态记在本机
  const [reviewDockCollapsed, setReviewDockCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem('p12.reviewDockCollapsed') === '1';
    } catch {
      return false;
    }
  });

  // 沉浸模式：鼠标移到屏幕顶部/底部时浮出顶栏与传输条，移开淡出
  useEffect(() => {
    if (!immersive) {
      setPeek('none');
      return undefined;
    }
    let timer = 0;
    const onMove = (event: MouseEvent) => {
      const y = event.clientY;
      if (y <= 6) setPeek('top');
      else if (y >= window.innerHeight - 44) setPeek('bottom');
      else {
        if (timer) window.clearTimeout(timer);
        timer = window.setTimeout(() => setPeek('none'), 300);
        return;
      }
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setPeek('none'), 1200);
    };
    window.addEventListener('mousemove', onMove);
    return () => {
      window.removeEventListener('mousemove', onMove);
      if (timer) window.clearTimeout(timer);
    };
  }, [immersive]);

  // 检查器宽度按窗口比例记忆：窗口放大/缩小时保持相近的屏占比
  useEffect(() => {
    const onResize = () => {
      const ratio = storedNumber('p12.inspectorRatio', 0);
      if (ratio >= 0.15 && ratio <= 0.45) setInspectorWidth(clamp(Math.round(window.innerWidth * ratio), 240, 560));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // F11：由主进程转发到渲染层，和其他入口走同一套开关
  useEffect(() => {
    const off = window.api?.onToggleFullscreenShortcut?.(() => {
      const next = !(immersive || winState.fullscreen);
      setImmersive(next);
      if (next !== winState.fullscreen) void toggleFullscreenWindow();
    });
    return () => off?.();
  }, [immersive, winState.fullscreen]);

  // 窗口状态同步：F11 / 系统全屏由主进程切换，这里轮询保持状态一致
  useEffect(() => {
    const tick = () => {
      void window.api
        ?.getWindowState?.()
        .then((next) => setWinState(next))
        .catch(() => undefined);
    };
    const timer = window.setInterval(tick, 800);
    return () => window.clearInterval(timer);
  }, []);

  // 沉浸模式：Esc 始终可退出（独立监听，避免闭包拿到旧状态）
  useEffect(() => {
    if (!immersive && !winState.fullscreen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setImmersive(false);
      // F11 进的全屏也要能 Esc 退出：以主进程的真实状态为准
      if (winState.fullscreen) void toggleFullscreenWindow();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [immersive, winState.fullscreen]);
  const [showInspector, setShowInspector] = useState(() => {
    if (normalizeWorkspace(window.localStorage.getItem('p12.workspace')) === 'review') return false;
    const stored = window.localStorage.getItem('p12.showInspector');
    return stored === '1';
  });
  const [workspace, setWorkspace] = useState<WorkspaceMode>(() =>
    normalizeWorkspace(window.localStorage.getItem('p12.workspace')),
  );
  useEffect(() => {
    useEditorStore.getState().setEditorMode(workspace === 'review' ? 'review' : 'edit');
  }, [workspace]);
  const [uiScale, setUiScale] = useState(1);
  const [importMenu, setImportMenu] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(() => window.innerHeight);
  const total = Math.max(1, timelineDuration(project.tracks));
  const toastTimer = useRef<number | null>(null);
  const handledCommandSeq = useRef(0);
  const workspaceTouched = useRef(false);
  const projectRef = useRef(project);
  projectRef.current = project;

  // 时间线高度固定为视口比例，轨道变高/变多时只在时间线内部滚动，不挤压画面与底部按键。
  const autoTimelineHeight = Math.round(
    Math.min(
      viewportHeight * 0.35,
      Math.max(150, 96 + project.tracks.length * 44 + Math.min(6, Math.max(0, project.tracks.length - 3)) * 6),
    ),
  );
  const orbitTheme = isOrbitTheme(appSettings?.ui?.theme);
  const effectiveTimelineHeight = orbitTheme
    ? 198
    : timelineManual
      ? timelineHeight
      : Math.max(120, autoTimelineHeight);

  const notify = useCallback((text: string, type?: 'ok' | 'error') => {
    setToast({ text: translatePhrase(text), type });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  // P2a：统一命令入口的失败原因经既有 toast 呈现；同一 seq 只提示一次（由调用方主动提示过的会先登记）。
  useEffect(() => {
    if (!commandError?.message || handledCommandSeq.current === commandError.seq) return;
    handledCommandSeq.current = commandError.seq;
    notify(commandError.message, 'error');
  }, [commandError, notify]);

  const reviewPlan = workspace === 'review' ? buildReviewPlan(project, false) : null;
  const reviewAt = reviewPlan ? segmentAtSourceFrame(reviewPlan, project.currentFrame) : null;
  const reviewIndex = reviewAt ? reviewAt.index + 1 : 0;

  const jumpReviewSegment = useCallback((direction: -1 | 1) => {
    const state = useEditorStore.getState();
    const plan = state.project.reviewSequence?.length ? buildReviewPlan(state.project, false) : null;
    if (!plan?.segments.length) return;
    const at = segmentAtSourceFrame(plan, state.project.currentFrame);
    const nextIndex = at ? Math.max(0, Math.min(plan.segments.length - 1, at.index + direction)) : 0;
    state.setPlaying(false);
    state.setCurrentFrame(plan.segments[nextIndex].sourceStart);
  }, []);

  const toggleReviewDock = () => {
    setReviewDockCollapsed((current) => {
      const next = !current;
      try {
        window.localStorage.setItem('p12.reviewDockCollapsed', next ? '1' : '0');
      } catch {
        /* 隐私模式忽略 */
      }
      return next;
    });
  };

  const reviewInvalid = project.reviewSequence?.length ? buildReviewPlan(project, false).invalid : 0;
  useEffect(() => {
    if (reviewInvalid > 0)
      notify(`审片序列有 ${reviewInvalid} 段引用的片段已失效，已跳过；请打开串播/审片面板重排。`, 'error');
  }, [reviewInvalid, notify]);

  const saveProjectFile = useCallback(async () => {
    const state = useEditorStore.getState();
    try {
      const { playQueue: _legacyQueue, queueEnabled: _legacyQueueEnabled, ...cleanProject } = state.project;
      const result = await window.api?.saveProject(cleanProject as typeof state.project);
      if (!result) return;
      if (!result.canceled) notify(`${tx('工程已保存')}：${result.filePath || ''}`, 'ok');
    } catch (error) {
      notify(`${tx('保存工程失败')}：${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  }, [notify, tx]);

  const openProjectFile = useCallback(async () => {
    try {
      const result = await window.api?.openProject();
      if (!result) return;
      if (result.canceled || !result.project) return;
      useEditorStore.getState().setProject(result.project as Project);
      const missing = result.missing || [];
      if (missing.length) {
        const names = missing
          .slice(0, 3)
          .map((item) => item.name)
          .join('、');
        notify(
          `${tx('工程已打开')}：${missing.length} 个素材未找到（${names}${missing.length > 3 ? ' 等' : ''}），可重新导入后替换`,
          'error',
        );
      } else {
        notify(`${tx('工程已打开')}：${result.filePath || ''}`, 'ok');
      }
    } catch (error) {
      notify(`${tx('打开工程失败')}：${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  }, [notify, tx]);

  /** 回到剪辑：恢复上次进审片前的面板开合/宽度/高度；从审片里点“时/查”则强制打开对应面板。 */
  const restoreEditLayout = (forcePanel?: 'timeline' | 'inspector') => {
    const snapshot = readEditLayoutSnapshot();
    const nextTimeline =
      forcePanel === 'timeline' ? true : typeof snapshot?.showTimeline === 'boolean' ? snapshot.showTimeline : true;
    const nextInspector =
      forcePanel === 'inspector' ? true : typeof snapshot?.showInspector === 'boolean' ? snapshot.showInspector : true;
    setWorkspace('edit');
    window.localStorage.setItem('p12.workspace', 'edit');
    useEditorStore.getState().setEditorMode('edit');
    setShowTimeline(nextTimeline);
    setShowInspector(nextInspector);
    window.localStorage.setItem('p12.showTimeline', nextTimeline ? '1' : '0');
    window.localStorage.setItem('p12.showInspector', nextInspector ? '1' : '0');
    if (!nextInspector) setCropEditing(false);
    if (typeof snapshot?.timelineHeight === 'number') {
      const height = clamp(snapshot.timelineHeight, 160, 800);
      setTimelineHeight(height);
      window.localStorage.setItem('p12.timelineHeight', String(height));
    }
    if (typeof snapshot?.inspectorWidth === 'number') {
      const width = clamp(snapshot.inspectorWidth, 240, 560);
      setInspectorWidth(width);
      window.localStorage.setItem('p12.inspectorWidth', String(width));
    }
    if (typeof snapshot?.timelineManual === 'boolean') setTimelineManual(snapshot.timelineManual);
  };

  const toggleTimeline = () => {
    workspaceTouched.current = true;
    if (workspace === 'review') {
      restoreEditLayout('timeline');
      return;
    }
    // 剪辑模式下面板开关只改显隐，不退出剪辑、不丢审片/剪辑模式身份。
    setShowTimeline((current) => {
      const next = !current;
      window.localStorage.setItem('p12.showTimeline', next ? '1' : '0');
      return next;
    });
  };

  const toggleInspector = () => {
    workspaceTouched.current = true;
    if (workspace === 'review') {
      restoreEditLayout('inspector');
      return;
    }
    setShowInspector((current) => {
      const next = !current;
      window.localStorage.setItem('p12.showInspector', next ? '1' : '0');
      if (!next) setCropEditing(false);
      return next;
    });
  };

  const applyWorkspace = (mode: 'review' | 'edit') => {
    workspaceTouched.current = true;
    const nextMode = normalizeWorkspace(mode);
    if (nextMode === workspace) return;
    if (nextMode === 'review') {
      // 进审片前把当前剪辑布局存成快照；审片本身只留画面 + dock，绝不改写这些偏好。
      try {
        window.localStorage.setItem(
          EDIT_LAYOUT_KEY,
          JSON.stringify({
            showTimeline,
            showInspector,
            timelineHeight,
            inspectorWidth,
            timelineManual,
          } satisfies EditLayoutSnapshot),
        );
      } catch {
        /* 隐私模式忽略 */
      }
      setWorkspace('review');
      window.localStorage.setItem('p12.workspace', 'review');
      useEditorStore.getState().setEditorMode('review');
      setShowTimeline(false);
      setShowInspector(false);
      setCropEditing(false);
      return;
    }
    restoreEditLayout();
  };

  useEffect(() => {
    if (!importMenu) return;
    const close = (event: PointerEvent) => {
      if (!(event.target as HTMLElement | null)?.closest('.import-menu-wrap')) setImportMenu(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [importMenu]);

  useEffect(() => {
    if (project.currentFrame >= total) setCurrentFrame(total - 1);
  }, [project.currentFrame, setCurrentFrame, total]);

  useEffect(() => {
    const onResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // 启动时检查上次崩溃恢复快照。
  useEffect(() => {
    window.api?.p1
      .loadSession()
      .then((data) => {
        if (data && data.project) {
          setRecoverable({ savedAt: data.savedAt, project: data.project as Project });
        }
        setSessionLoaded(true);
        bootMark('renderer.sessionChecked', { hasRecovery: !!(data && data.project) });
      })
      .catch(() => {
        setSessionLoaded(true);
        bootMark('renderer.sessionChecked', { hasRecovery: false, failed: true });
      });
  }, []);

  // 自动保存；等待用户处理恢复快照时不覆盖旧快照。
  useEffect(() => {
    if (!sessionLoaded || recoverable) return;
    const timer = window.setTimeout(() => {
      window.api?.p1.saveSession(projectRef.current).catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [project, sessionLoaded, recoverable]);

  // 项目帧率 × 播放速度时钟；正放/倒放共用。开启串播时按队列逐段接续（只改播放层，不动时间线）。
  useEffect(() => {
    if (!playing) return;
    let anchorTime = performance.now();
    let anchorFrame = useEditorStore.getState().project.currentFrame;
    let segmentId: string | null = null;
    let raf = 0;
    let lastFrame = -1;
    const tick = (now: number) => {
      const state = useEditorStore.getState();
      const reverse = state.playDirection === 'reverse';
      const duration = Math.max(1, timelineDuration(state.project.tracks));
      const delta = ((now - anchorTime) / 1000) * state.project.fpsValue * state.playbackRate;
      const plan = state.project.reviewSequence?.length ? buildReviewPlan(state.project, false) : null;
      const segments = plan?.segments || [];
      let raw = reverse ? anchorFrame - delta : anchorFrame + delta;
      const jumpTo = (frame: number) => {
        anchorTime = now;
        anchorFrame = frame;
        raw = frame;
      };

      if (plan && !segments.length) {
        setPlaying(false);
        return;
      }
      if (segments.length) {
        let segmentIndex = segmentId ? segments.findIndex((segment) => segment.id === segmentId) : -1;
        if (segmentIndex < 0) {
          const found = segments.findIndex(
            (segment) => anchorFrame >= segment.sourceStart && anchorFrame < segment.sourceEnd,
          );
          segmentIndex = found >= 0 ? found : 0;
          segmentId = segments[segmentIndex].id;
          const first = segments[segmentIndex];
          if (anchorFrame < first.sourceStart || anchorFrame >= first.sourceEnd) {
            jumpTo(reverse ? Math.max(0, first.sourceEnd - 1) : first.sourceStart);
          }
        }
        let guard = 0;
        while (guard++ < 64) {
          const segment = segments[segmentIndex];
          if (!segment) break;
          if (!reverse && raw < segment.sourceEnd) break;
          if (reverse && raw >= segment.sourceStart) break;
          if (!reverse) {
            const next = segments[segmentIndex + 1];
            if (next) {
              segmentIndex += 1;
              segmentId = next.id;
              jumpTo(next.sourceStart);
              continue;
            }
            if (state.loopPlayback) {
              segmentIndex = 0;
              segmentId = segments[0].id;
              jumpTo(segments[0].sourceStart);
              continue;
            }
            setCurrentFrame(Math.max(0, segment.sourceEnd - 1));
            setPlaying(false);
            return;
          }
          const prev = segments[segmentIndex - 1];
          if (prev) {
            segmentIndex -= 1;
            segmentId = prev.id;
            jumpTo(Math.max(0, prev.sourceEnd - 1));
            continue;
          }
          if (state.loopPlayback) {
            segmentIndex = segments.length - 1;
            segmentId = segments[segmentIndex].id;
            jumpTo(Math.max(0, segments[segmentIndex].sourceEnd - 1));
            continue;
          }
          setCurrentFrame(segments[0].sourceStart);
          setPlaying(false);
          return;
        }
      } else if (state.loopPlayback) {
        const range = state.project.exportRange;
        const from = Math.max(0, Math.min(duration - 1, range ? range.start : 0));
        const to = Math.max(from + 1, Math.min(duration, range ? range.end : duration));
        const span = Math.max(1, to - from);
        // 播放头原本在循环范围外（或刚改过导出范围）时先跳进范围，避免「先播一遍范围外内容」的假循环。
        if (anchorFrame < from || anchorFrame >= to) {
          const start = reverse ? Math.max(from, to - 1) : from;
          anchorFrame = start;
          anchorTime = now;
          raw = start;
        }
        if (!reverse && raw >= to) raw = from + ((raw - from) % span);
        if (reverse && raw < from) raw = to - ((to - raw) % span);
      } else if (reverse ? raw <= 0 : raw >= duration - 1) {
        setCurrentFrame(reverse ? 0 : duration - 1);
        setPlaying(false);
        return;
      }

      const frame = Math.floor(raw);
      if (frame !== lastFrame) {
        lastFrame = frame;
        setCurrentFrame(frame);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, playDirection, setCurrentFrame, setPlaying, playbackRate, loopPlayback]);

  /**
   * 只有渲染层真解不了的格式（TGA/TIF）才需要等代理；PNG/JPG 不管多大都直接用原图播，
   * 代理在后台生成、就绪后自动切过去。代理模式=关闭时永不拦截。
   */
  const sourcesNeedProxy = () => {
    if (proxyMode === 'off') return false;
    const state = useEditorStore.getState();
    return state.project.sources.some((source) => {
      if (source.type !== 'images') return false;
      return source.assets.some((asset) => {
        const ext = String(asset.ext || '').toLowerCase();
        const undecodable = ext === 'tga' || ext === 'tif' || ext === 'tiff';
        return undecodable && !asset.proxyUrl;
      });
    });
  };

  useEffect(() => {
    if (playing && sourcesNeedProxy()) {
      setPlaying(false);
      setPendingPlay(true);
      notify('TGA/TIF 序列需要先转代理，完成后自动播放', 'ok');
    }
  }, [playing, project.sources, proxyMode, setPlaying, notify]);

  useEffect(() => {
    if (pendingPlay && !sourcesNeedProxy()) {
      setPendingPlay(false);
      notify('代理已就绪，开始播放', 'ok');
      setPlaying(true);
    }
  }, [pendingPlay, project.sources, proxyMode, setPlaying, notify]);

  // 代理更新与视频缩略图/代理。
  useEffect(() => {
    if (!window.api) return;
    const offProxy = window.api.on('proxy:updates', (payload) => {
      const data = payload as { sequenceId: string; updates: ProxyUpdate[] };
      const state = useEditorStore.getState();
      const source = state.project.sources.find((item) => item.id === data.sequenceId);
      if (source && source.type === 'images') {
        const assets = source.assets.map((asset) => {
          const update = data.updates.find((item) => item.assetId === asset.id);
          return update
            ? {
                ...asset,
                proxyUrl: update.proxyUrl || asset.proxyUrl,
                proxyPath: update.proxyPath || asset.proxyPath,
                thumbUrl: update.thumbUrl || asset.thumbUrl,
                thumbPath: update.thumbPath || asset.thumbPath,
              }
            : asset;
        });
        updateSource(source.id, { assets } as Partial<ImageSource>);
      }
    });
    const offProgress = window.api.on('proxy:progress', (payload) => {
      const data = payload as { sequenceId: string; done: number; total: number };
      setProxyStatus((current) => ({ ...current, [data.sequenceId]: { done: data.done, total: data.total } }));
    });
    const offError = window.api.on('proxy:error', (payload) => {
      setPendingPlay(false);
      notify((payload as { message?: string }).message || '代理生成失败', 'error');
    });
    const offVideo = window.api.on('video:derivative', (payload) => {
      const data = payload as {
        sourceId: string;
        thumbUrl?: string;
        thumbPath?: string;
        proxyUrl?: string;
        proxyPath?: string;
      };
      updateSource(data.sourceId, {
        thumbUrl: data.thumbUrl || null,
        thumbPath: data.thumbPath || null,
        proxyUrl: data.proxyUrl || null,
        proxyPath: data.proxyPath || null,
      } as Partial<Source>);
    });
    const offMaya = window.api.on('maya:status', (payload) => {
      if (payload) setMayaStatus(payload as MayaStatus);
    });
    const offMayaBridge = window.api.on('maya:bridge', (payload) => {
      if (payload) setMayaBridge(payload as MayaBridgeStatus);
    });
    // Maya 推帧跟随：不再「每帧暂停+seek」，也不自动进入播放状态（那条路会让 Maya
    // 的 timeChanged 与播放器回推形成正反馈，时间轴自己往右跑）。
    // 现在把推帧目标合并到下一帧再应用：一帧内来多少帧都只用最新的那个，
    // 向前/向后拖动都只做一次对齐，反向拖动不会再排队一堆 seek 而卡顿。
    let mayaScrubLogAt = performance.now();
    const mayaScrub = { target: -1, raf: 0, received: 0, applied: 0 };
    const flushMayaScrub = () => {
      mayaScrub.raf = 0;
      const target = mayaScrub.target;
      mayaScrub.target = -1;
      if (target < 0) return;
      const state = useEditorStore.getState();
      if (state.playing) state.setPlaying(false);
      if (state.project.currentFrame !== target) {
        state.setCurrentFrame(target);
        mayaScrub.applied += 1;
      }
      // 每 2 秒记一次「收到多少帧 / 实际对齐多少次」，方便下次排查卡顿。
      const now = performance.now();
      if (now - mayaScrubLogAt >= 2000) {
        if (mayaScrub.received > 0) {
          window.api?.logRendererEvent?.('maya.scrub', { received: mayaScrub.received, applied: mayaScrub.applied });
        }
        mayaScrub.received = 0;
        mayaScrub.applied = 0;
        mayaScrubLogAt = now;
      }
    };
    const offMayaFrame = window.api.on('p1:maya-frame', (payload) => {
      const data = payload as { frame?: number; playing?: boolean };
      if (!data || typeof data.frame !== 'number') return;
      const target = Math.max(0, Math.round(data.frame) - 1);
      // 自己 goto 的回声：不跟帧、不暂停，否则播放时会被回声拖回去。
      if (!noteMayaInbound(target, useEditorStore.getState().project.currentFrame)) return;
      mayaScrub.target = target;
      mayaScrub.received += 1;
      if (!mayaScrub.raf) mayaScrub.raf = window.requestAnimationFrame(flushMayaScrub);
    });
    const offSafe = window.api.on('p1:safe-mode', (payload) => {
      setSafeMode(!!(payload as { enabled?: boolean } | null)?.enabled);
    });
    const offCrop = window.api.on('p1:crop-apply', (payload) => {
      const data = payload as { clipId?: string; crop?: CropRect };
      if (data.clipId && data.crop) setClipCrop(data.clipId, data.crop);
    });
    const offPaint = window.api.on('p1:paint-apply', (payload) => {
      const data = payload as {
        tool?: import('./types').AnnotationTool;
        color?: string;
        width?: number;
        frame?: number;
        duration?: number;
        points?: import('./types').AnnotationPoint[];
      };
      if (!data || !data.points?.length) return;
      addAnnotation({
        tool: data.tool || 'pen',
        color: data.color || '#ffcf33',
        width: Math.max(1, Number(data.width) || 6),
        frame: Math.max(0, Math.round(Number(data.frame) || 0)),
        duration: Math.max(1, Math.round(Number(data.duration) || 1)),
        points: data.points,
      });
      notify('画笔标注已应用');
    });
    const offMontage = window.api.on('p1:montage-apply', (payload) => {
      setMontageConfig((payload || null) as import('./types').Montage | null);
      notify('多画面构图已应用');
    });
    const offPsd = window.api.on('p1:open-psd', (payload) => {
      if (typeof payload === 'string' && payload) importPsdRef.current(payload);
    });
    return () => {
      offProxy();
      offProgress();
      offError();
      offVideo();
      offMaya();
      offMayaBridge();
      if (mayaScrub.raf) window.cancelAnimationFrame(mayaScrub.raf);
      offMayaFrame();
      offSafe();
      offCrop();
      offMontage();
      offPaint();
      offPsd();
    };
  }, [notify, updateSource, setClipCrop, setMontageConfig]);

  // 设置与 Maya 状态。
  useEffect(() => {
    window.api
      ?.getSettings()
      .then((settings) => {
        const loaded = settings as AppSettings;
        const migrated = !window.localStorage.getItem('p12.orbitMigrated');
        // 旧版本从未选过主题时默认迁到浅色 Orbit；已选 dark 的用户保留夜间（现在是 Orbit 深色基调）。
        const useOrbit = migrated && !loaded?.ui?.theme;
        const effective: AppSettings = useOrbit ? { ...loaded, ui: { ...(loaded.ui || {}), theme: 'orbit' } } : loaded;
        if (migrated) {
          window.localStorage.setItem('p12.orbitMigrated', '1');
          if (useOrbit) void window.api?.updateSettings({ ui: { theme: 'orbit' } });
        }
        setAppSettings(effective);
        if (effective?.ui?.inspectorWidth) setInspectorWidth(clamp(effective.ui.inspectorWidth, 240, 560));
        if (loaded?.ui?.scale) {
          const scale = clamp(loaded.ui.scale, 0.8, 1.5);
          setUiScale(scale);
          void window.api?.setZoom(scale).catch(() => undefined);
        }
        applyTheme(effective?.ui?.theme);
        setTimeDisplay(
          normalizeTimeDisplay(effective?.ui?.timeDisplay ?? window.localStorage.getItem('p12.timeDisplay')),
        );
        // 旧版把“手动开关面板”存成 custom/effects；启动归一为 edit，不再作为持久模式。
        const rawWorkspace = window.localStorage.getItem('p12.workspace');
        if (rawWorkspace === 'custom' || rawWorkspace === 'effects')
          window.localStorage.setItem('p12.workspace', 'edit');
        const editWorkspaceAtLoad = rawWorkspace !== 'review';
        if (isOrbitTheme(effective?.ui?.theme)) {
          if (!rawWorkspace) {
            setWorkspace('edit');
            window.localStorage.setItem('p12.workspace', 'edit');
          }
          if (editWorkspaceAtLoad) {
            if (window.localStorage.getItem('p12.showTimeline') === null) {
              setShowTimeline(true);
              window.localStorage.setItem('p12.showTimeline', '1');
            }
            if (window.localStorage.getItem('p12.showInspector') === null) {
              setShowInspector(true);
              window.localStorage.setItem('p12.showInspector', '1');
            }
            if (!window.localStorage.getItem('p12.orbitInspectorApplied')) {
              setInspectorWidth(318);
              window.localStorage.setItem('p12.orbitInspectorApplied', '1');
            }
          } else {
            // 刷新后保持审片模式：不要把面板默认迁移回来打开。
            setShowTimeline(false);
            setShowInspector(false);
          }
        }
        if (loaded?.performance?.memoryCacheMB) compositor.setMemoryLimitMB(loaded.performance.memoryCacheMB);
        setShowStats(!!loaded?.performance?.showStats);
        setProxyMode((loaded?.performance?.proxyMode as 'auto' | 'all' | 'off') || 'auto');
        if (loaded?.import?.singleImageHold) setSingleImageHold(loaded.import.singleImageHold);
        if (loaded?.annotation?.duration) setAnnotationDuration(Math.max(1, loaded.annotation.duration));
        compositor.setBackground(loaded?.export?.background);
        setLocale(loaded?.language);
        if (loaded?.shortcuts) setShortcuts({ ...DEFAULT_SHORTCUTS, ...loaded.shortcuts });
        if (typeof loaded?.ui?.timelineHeight === 'number' && loaded.ui.timelineHeight > 0) {
          setTimelineHeight(clamp(loaded.ui.timelineHeight, 160, 800));
        }
        if (loaded?.ui?.timelineManual) setTimelineManual(true);
        if (typeof loaded?.ui?.trackHeight === 'number' && loaded.ui.trackHeight > 0) {
          useEditorStore.getState().setTrackHeight(loaded.ui.trackHeight);
        }
        if (loaded?.playback?.seekStepSeconds) setSeekStepSeconds(loaded.playback.seekStepSeconds);
        if (loaded?.playback?.doubleClickSeekSeconds) setDoubleClickSeekSeconds(loaded.playback.doubleClickSeekSeconds);
        if (loaded?.keyframes) {
          const next: KeyframeProperty[] = [];
          if (loaded.keyframes.opacity) next.push('opacity');
          if (loaded.keyframes.scale) next.push('scale');
          if (loaded.keyframes.x) next.push('x');
          if (loaded.keyframes.y) next.push('y');
          if (loaded.keyframes.rotation) next.push('rotation');
          setKeyframeProperties(next.length ? next : ['opacity', 'scale', 'x', 'y', 'rotation']);
        }
      })
      .then(() => bootMark('renderer.settingsApplied'))
      .catch(() => undefined);
    window.api
      ?.getMayaStatus()
      .then((status) => {
        if (status) setMayaStatus(status as MayaStatus);
      })
      .catch(() => undefined);
    window.api
      ?.getMayaBridgeStatus()
      .then((status) => {
        if (status) setMayaBridge(status as MayaBridgeStatus);
      })
      .catch(() => undefined);
    const timer = window.setInterval(() => {
      window.api
        ?.getMayaStatus()
        .then((status) => {
          if (status) setMayaStatus(status as MayaStatus);
        })
        .catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [compositor]);

  const repeatRef = useRef<{ timeout: number | null; interval: number | null }>({ timeout: null, interval: null });

  const stopRepeat = useCallback(() => {
    if (repeatRef.current.timeout) window.clearTimeout(repeatRef.current.timeout);
    if (repeatRef.current.interval) window.clearInterval(repeatRef.current.interval);
    repeatRef.current = { timeout: null, interval: null };
  }, []);

  // 可配置快捷键：播放、逐帧、首尾、倒放/正放、静音、K 帧、分割、删除。
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      // 输入法组合中（含旧浏览器 keyCode 229）不触发全局快捷键；编辑器内数字/空格仍归输入法。
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape' && immersive) {
        setImmersive(false);
        if (winState.fullscreen) void toggleFullscreenWindow();
        return;
      }
      // 保留原有“所有 input/select/textarea 都拦截”的语义，并补上 contenteditable。
      const target = event.target as HTMLElement | null;
      const inField =
        isEditableTarget(event.target) ||
        !!(target && typeof target.closest === 'function' && target.closest('input, select, textarea'));
      if (inField) {
        if (event.key === 'Escape') {
          setCropEditing(false);
          setPlaying(false);
        }
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        const current = useEditorStore.getState();
        if (current.project.reviewSequence?.length) {
          const planNow = buildReviewPlan(current.project, false);
          const at = segmentAtSourceFrame(planNow, current.project.currentFrame);
          if (at) {
            const list = [...current.project.reviewSequence];
            const index = list.findIndex((segment) => segment.id === at.segment.id);
            const next = event.key === 'ArrowUp' ? index - 1 : index + 1;
            if (index >= 0 && next >= 0 && next < list.length) {
              [list[index], list[next]] = [list[next], list[index]];
              current.setReviewSequence(list);
              event.preventDefault();
              return;
            }
          }
        }
      }
      if (event.ctrlKey || event.metaKey) {
        const key = event.key.toLowerCase();
        if (key === 'z') {
          event.preventDefault();
          if (event.shiftKey) redo();
          else undo();
          return;
        }
        if (key === 'y') {
          event.preventDefault();
          redo();
          return;
        }
        if (key === 'd' && event.shiftKey) {
          event.preventDefault();
          const project = useEditorStore.getState().project;
          const clips = project.tracks.flatMap((track) => track.clips);
          const projectSummary = {
            fps: project.fpsValue,
            size: `${project.width}×${project.height}`,
            duration: clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0),
            tracks: project.tracks.map((track) => ({ type: track.type, clips: track.clips.length })),
            clips: clips.slice(0, 200).map((clip) => ({
              type: clip.type,
              sourceId: clip.sourceId,
              start: clip.start,
              duration: clip.duration,
              inFrame: clip.inFrame,
            })),
            sources: project.sources.map((source) => ({ type: source.type, name: source.name })).slice(0, 200),
          };
          void window.api
            ?.createDiagnostics({
              projectSummary,
              display: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio },
            })
            .then((result) => notify(`诊断包已生成：${result?.path || ''}`, 'ok'))
            .catch((error) => notify(String(error?.message || error), 'error'));
          return;
        }
      }
      if (event.key === 'Escape') {
        setCropEditing(false);
        setPlaying(false);
        return;
      }
      if (event.key === 'i' || event.key === 'I') {
        event.preventDefault();
        const state = useEditorStore.getState();
        const frame = state.project.currentFrame;
        state.setExportRange({
          start: frame,
          end: Math.max(
            frame + 1,
            state.project.exportRange ? state.project.exportRange.end : timelineDuration(state.project.tracks),
          ),
        });
        return;
      }
      if (event.key === 'o' || event.key === 'O') {
        event.preventDefault();
        const state = useEditorStore.getState();
        state.setExportRange({
          start: state.project.exportRange ? state.project.exportRange.start : 0,
          end: state.project.currentFrame + 1,
        });
        return;
      }

      const combo = normalizeCombo(event);
      if (!combo) return;
      const action =
        (Object.keys(shortcuts) as (keyof typeof shortcuts)[]).find((key) => shortcuts[key] === combo) ??
        ((combo === 'Ctrl+B' && shortcuts.split === 'B') ||
        (combo === 'B' &&
          !Object.values(shortcuts).includes('B') &&
          (shortcuts.split === 'B' || shortcuts.split === 'Ctrl+B'))
          ? 'split'
          : undefined);
      if (!action) return;
      // Frame step uses the OS key-repeat stream directly; a custom 320ms timer
      // could swallow fast taps or fire an extra step after the key was released.
      if (event.repeat && action !== 'framePrev' && action !== 'frameNext') {
        event.preventDefault();
        return;
      }
      const state = useEditorStore.getState();
      const startDirection = (direction: 'forward' | 'reverse') => {
        if (state.playing && state.playDirection === direction) {
          state.setPlaybackRate(Math.min(4, state.playbackRate * 2));
          return;
        }
        const hasVideo = state.project.tracks.some(
          (track) =>
            track.type === 'video' &&
            track.clips.some(
              (clip) =>
                clip.type === 'video' &&
                state.project.currentFrame >= clip.start &&
                state.project.currentFrame < clip.start + clip.duration,
            ),
        );
        if (direction === 'reverse' && hasVideo) notify('视频倒放会降级为逐帧后退，可能较慢', 'ok');
        state.setPlaybackRate(1);
        state.setPlayDirection(direction);
        state.setPlaying(true);
      };
      const stepFrame = (delta: number) => {
        const current = useEditorStore.getState();
        current.setPlaying(false);
        current.setCurrentFrame(current.project.currentFrame + delta);
      };
      const findTarget = () => {
        if (state.selectedClipId) {
          const clip = selectedClip(state);
          if (clip) return clip;
        }
        const track = state.project.tracks.find((item) => item.id === state.selectedTrackId);
        return (
          track?.clips.find(
            (clip) =>
              state.project.currentFrame >= clip.start && state.project.currentFrame < clip.start + clip.duration,
          ) || null
        );
      };
      const frameStep = Math.max(1, Math.round(state.project.fpsValue * seekStepSeconds));

      switch (action) {
        case 'playPause':
          event.preventDefault();
          if (state.playing) state.setPlaying(false);
          else startDirection('forward');
          break;
        case 'framePrev':
          event.preventDefault();
          stepFrame(-1);
          break;
        case 'frameNext':
          event.preventDefault();
          stepFrame(1);
          break;
        case 'secondPrev':
          event.preventDefault();
          stepFrame(-frameStep);
          break;
        case 'secondNext':
          event.preventDefault();
          stepFrame(frameStep);
          break;
        case 'jumpStart':
          event.preventDefault();
          state.setPlaying(false);
          state.setCurrentFrame(0);
          break;
        case 'jumpEnd':
          event.preventDefault();
          state.setPlaying(false);
          state.setCurrentFrame(Math.max(0, timelineDuration(state.project.tracks) - 1));
          break;
        case 'reverse':
          event.preventDefault();
          startDirection('reverse');
          break;
        case 'forward':
          event.preventDefault();
          startDirection('forward');
          break;
        case 'pause':
          event.preventDefault();
          state.setPlaying(false);
          break;
        case 'mute':
          event.preventDefault();
          state.toggleAudioMute();
          break;
        case 'keyframe': {
          event.preventDefault();
          const clip = findTarget();
          if (!clip) {
            notify('请先选中片段或在播放头下放置片段', 'error');
            break;
          }
          toggleKeyframe(clip.id, state.project.currentFrame, keyframeProperties);
          break;
        }
        case 'split': {
          event.preventDefault();
          const clip = findTarget();
          if (clip) splitClip(clip.id, state.project.currentFrame);
          break;
        }
        case 'segmentPrev': {
          event.preventDefault();
          const planPrev = state.project.reviewSequence?.length ? buildReviewPlan(state.project, false) : null;
          if (planPrev?.segments.length) {
            const at = segmentAtSourceFrame(planPrev, state.project.currentFrame);
            const index = at ? Math.max(0, at.index - 1) : 0;
            state.setPlaying(false);
            state.setCurrentFrame(planPrev.segments[index].sourceStart);
          }
          break;
        }
        case 'segmentNext': {
          event.preventDefault();
          const planNext = state.project.reviewSequence?.length ? buildReviewPlan(state.project, false) : null;
          if (planNext?.segments.length) {
            const at = segmentAtSourceFrame(planNext, state.project.currentFrame);
            const index = at ? Math.min(planNext.segments.length - 1, at.index + 1) : 0;
            state.setPlaying(false);
            state.setCurrentFrame(planNext.segments[index].sourceStart);
          }
          break;
        }
        case 'viewport1':
        case 'viewport2':
        case 'viewport4':
          event.preventDefault();
          state.setViewportLayout(action === 'viewport1' ? 1 : action === 'viewport2' ? 2 : 4);
          break;
        case 'deleteClip':
          event.preventDefault();
          {
            const ids = state.selectedClipIds?.length
              ? state.selectedClipIds
              : state.selectedClipId
                ? [state.selectedClipId]
                : [];
            for (const id of ids) removeClip(id);
          }
          break;
        default:
          break;
      }
    };
    const onKeyUp = () => stopRepeat();
    window.addEventListener('keydown', handler);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopRepeat);
    return () => {
      window.removeEventListener('keydown', handler);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopRepeat);
      stopRepeat();
    };
  }, [
    redo,
    removeClip,
    selectedClipId,
    selectedClipIds,
    setCropEditing,
    setCurrentFrame,
    setPlaying,
    splitClip,
    toggleKeyframe,
    keyframeProperties,
    seekStepSeconds,
    shortcuts,
    stopRepeat,
    undo,
    notify,
  ]);

  useEffect(() => {
    bootMark('renderer.mount');
    // 本地开发/截图测试入口，不参与正常交互。
    (window as unknown as { __p1Test?: unknown }).__p1Test = {
      store: useEditorStore,
      mayaSyncDebug,
      compositor,
      importFbx: (filePath?: string) => importFbx(filePath, { direct: true }),
      importVideo: (filePath?: string) => importVideo(filePath, { direct: true }),
      // T13 验证入口：把已读取的素材送入与正常导入相同的“导入摆放”确认流程（不绕过预览面板）。
      queueSources: (sources: Source[], kind: PendingKind = 'single', intent: 'timeline' | 'library' = 'timeline') => {
        importIntentRef.current = intent;
        setPendingQueue((current) => [...current, { kind, sources }]);
      },
      openImport: (nextScan: ScanResult) => setScan(nextScan),
      openExport: () => setExporting(true),
      openSettings: (tab: SettingsTab) => {
        setSettingsTab(tab);
        setSettingsOpen(true);
      },
      export: async (
        outputPath: string,
        format: 'mov' | 'png',
        start = 0,
        end = 0,
        pngNaming = 'numbered',
        pipeline?: 'auto' | 'webcodecs' | 'jpeg',
      ) => {
        const { exportTimeline } = await import('./lib/exporter');
        const state = useEditorStore.getState();
        const duration = Math.max(1, timelineDuration(state.project.tracks));
        return exportTimeline(compositor, {
          project: state.project,
          startFrame: start,
          endFrame: end || duration,
          format,
          outputPath,
          pngNaming,
          pipeline,
          masterVolume: state.masterVolume,
          muted: state.muted,
          signal: { cancelled: false },
          onProgress: () => undefined,
        });
      },
    };
  }, [compositor]);

  useEffect(() => () => compositor.dispose(), [compositor]);

  useEffect(() => {
    compositor.setAudioState(masterVolume, muted);
  }, [compositor, masterVolume, muted]);

  const importSequenceFolder = async () => {
    if (!window.api) return;
    try {
      const folder = await window.api.p1.pickImageFolder();
      if (!folder) return;
      setBusyText('正在扫描序列…');
      const result = await window.api.p1.scanImages([folder]);
      setScan(result);
      // 导入后不再自动展开时间线（用户：别总占屏幕，需要时手动开）
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyText('');
    }
  };

  const importSequenceFiles = async () => {
    if (!window.api) return;
    try {
      const files = await window.api.p1.pickImages();
      if (!files || !files.length) return;
      if (files.length === 1 && IMAGE_EXTENSIONS.includes(files[0].split('.').pop()?.toLowerCase() || '')) {
        await importSingleImageFile(files[0]);
        return;
      }
      setBusyText('正在扫描序列…');
      const result = await window.api.p1.scanImages(files);
      setScan(result);
      // 导入后不再自动展开时间线（用户：别总占屏幕，需要时手动开）
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyText('');
    }
  };

  /** T13：读取视频素材；direct=true 仅供测试/旧直通路径直接入轨，其余进入导入摆放面板。 */
  const importVideo = async (filePath?: string, opts?: { direct?: boolean }) => {
    if (!window.api) return;
    try {
      const file = filePath || (await window.api.p1.pickVideo());
      if (!file) return;
      setBusyText('正在读取视频…');
      const source = (await window.api.p1.importVideo(file)) as Source;
      if (opts?.direct) {
        // P2a：旧直通入口统一走命令（首素材跟随画布只在 placeImportedSources 内做）。
        const placed = placeImportedSources([source], { mode: 'sequence', target: 'auto' });
        if (placed.ok) notify('已导入视频：' + source.name, 'ok');
      } else {
        setPendingQueue((current) => [...current, { kind: 'video', sources: [source] }]);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyText('');
    }
  };

  const importAudio = async () => {
    if (!window.api) return;
    try {
      const file = await window.api.p1.pickAudio();
      if (!file) return;
      setBusyText('正在读取音频…');
      const source = await loadAudioFromPath(file);
      setPendingQueue((current) => [...current, { kind: 'audio', sources: [source] }]);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyText('');
    }
  };

  const loadFbxSource = async (file: string) => {
    const fbx = await import('./lib/fbx');
    const parsed = await fbx.parseFbx(file);
    const meta = parsed.meta;
    const fpsValue = useEditorStore.getState().project.fpsValue || 24;
    fbx.disposeFbxObject(parsed.object);
    const name = file.split(/[\\/]/).pop() || 'FBX';
    const source: FbxSource = {
      id: 'fbx-' + Date.now().toString(36),
      type: 'fbx',
      name,
      path: file,
      duration: Math.max(meta.duration, 1 / fpsValue),
      durationFrames: Math.max(1, Math.round(meta.duration * fpsValue)),
      fps: fpsValue,
      width: useEditorStore.getState().project.width,
      height: useEditorStore.getState().project.height,
      alignment: 'automatic',
      actionNames: meta.actionNames.length ? meta.actionNames : ['默认动作'],
      boneCount: meta.boneCount,
      meshCount: meta.meshCount,
    };
    return { source, meta };
  };

  /** 只有骨骼动画的 FBX（常见于 Mixamo 的 anim-only 文件）在「蒙皮」模式下什么都看不到，自动切到骨骼显示。 */
  const applyFbxBonesIfNeeded = (source: FbxSource, clipIds?: string[]) => {
    if (source.meshCount !== 0) return false;
    const created = useEditorStore
      .getState()
      .project.tracks.flatMap((track) => track.clips)
      .find((clip) => clip.type === 'fbx' && clip.sourceId === source.id && (!clipIds || clipIds.includes(clip.id)));
    if (!created) return false;
    useEditorStore.getState().setClipFbx(created.id, { display: 'bones' });
    return true;
  };

  /** T13：读取 FBX；direct=true 仅供测试/旧直通路径直接入轨，其余进入导入摆放面板。 */
  const importFbx = async (filePath?: string, opts?: { direct?: boolean }) => {
    if (!window.api) return;
    try {
      const file = filePath || (await window.api.p1.pickFbx());
      if (!file) return;
      setBusyText('正在解析 FBX 骨骼动画…');
      const { source, meta } = await loadFbxSource(file);
      if (!opts?.direct) {
        setPendingQueue((current) => [...current, { kind: 'fbx', sources: [source] }]);
        return;
      }
      const placed = placeImportedSources([source], { mode: 'sequence', target: 'auto' });
      if (!placed.ok) return;
      if (applyFbxBonesIfNeeded(source)) {
        notify(
          `已导入 FBX：${source.name}（${meta.boneCount} 骨骼 / 无网格）——该文件只有骨骼动画，已切换成「骨骼」显示`,
          'ok',
        );
        return;
      }
      notify(
        `已导入 FBX：${source.name}（${meta.boneCount} 骨骼 / ${meta.meshCount} 网格 / ${meta.actionNames.length} 动作）`,
        'ok',
      );
    } catch (err) {
      notify('FBX 解析失败：' + (err instanceof Error ? err.message : String(err)), 'error');
    } finally {
      setBusyText('');
    }
  };

  const importPsd = async (filePath?: string) => {
    if (!window.api) return;
    try {
      const file = filePath || (await window.api.p1.pickPsd());
      if (!file) return;
      // 写层/清空工程前先确认：取消时尚未读取、发送图层或 mutate，零副作用。
      const currentProject = useEditorStore.getState().project;
      const replaceCounts = {
        sources: currentProject.sources.length,
        clips: currentProject.tracks.reduce((sum, track) => sum + track.clips.length, 0),
        sequences: currentProject.sequences?.length || 0,
        markers: currentProject.markers?.length || 0,
      };
      const replaceSummary =
        replaceCounts.sources || replaceCounts.clips || replaceCounts.sequences || replaceCounts.markers
          ? `将替换当前工程：${replaceCounts.sources} 个素材、${replaceCounts.clips} 个片段、${replaceCounts.sequences} 个嵌套/多画面序列、${replaceCounts.markers} 个标注；轨道、审片序列、导出范围与撤销历史也会重置。`
          : '将按 PSD 图层重建当前工程的时间线。';
      if (!window.confirm(`导入 PSD 会覆盖当前工程\n${replaceSummary}\n确定继续？`)) return;
      setBusyText('正在解析 PSD 分层…');
      const raw = await window.api.p1.readPsd(file);
      const bytes = raw.data;
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const { parsePsd } = await import('./lib/psd');
      const parsed = await parsePsd(buffer, singleImageHold);
      if (!parsed.layers.length) throw new Error('没有可导入的可见像素图层');
      const api = window.api;
      const stored = await Promise.all(
        parsed.layers.map(async (layer) => ({
          ...layer,
          dataUrl: await api.p1.writePsdLayer(layer.dataUrl),
        })),
      );
      const projectName = String(raw.name || 'PSD').replace(/\.psd$/i, '');
      importPsdLayers(stored, projectName);
      // 导入后不再自动展开时间线（用户：别总占屏幕，需要时手动开）
      const skip = parsed.skipped.length
        ? `，跳过 ${parsed.skipped.length} 层（${parsed.skipped.slice(0, 3).join('、')}${parsed.skipped.length > 3 ? '…' : ''}）`
        : '';
      notify(`已导入 PSD：${parsed.layers.length} 个图层${skip}`, 'ok');
    } catch (err) {
      notify('PSD 解析失败：' + (err instanceof Error ? err.message : String(err)), 'error');
    } finally {
      setBusyText('');
    }
  };

  importPsdRef.current = (path) => {
    void importPsd(path);
  };

  const importExposureCsv = async () => {
    if (!window.api) return;
    const state = useEditorStore.getState();
    const clip = state.selectedClipId
      ? state.project.tracks.flatMap((track) => track.clips).find((item) => item.id === state.selectedClipId)
      : null;
    const source = clip ? state.project.sources.find((item) => item.id === clip.sourceId) : null;
    if (!clip || clip.type !== 'images' || !source || source.type !== 'images') {
      notify('请先选中一个图片序列片段，再导入律表 CSV', 'error');
      return;
    }
    try {
      const picked = await window.api.p1.pickExposureCsv();
      if (!picked) return;
      const parsed = parseExposureCsv(picked.text);
      const byFrame = new Map(source.assets.map((asset) => [asset.frameNumber, asset.id]));
      const entries = parsed.rows
        .map((row) => ({ assetId: byFrame.get(row.frame), hold: row.hold }))
        .filter((entry): entry is { assetId: string; hold: number } => Boolean(entry.assetId));
      if (!entries.length) {
        notify(`CSV: 0 / ${parsed.rows.length}，没有匹配到当前片段`, 'error');
        return;
      }
      setHoldsBulk(clip.id, entries);
      notify(
        `CSV: ${entries.length} / ${parsed.rows.length}${parsed.skipped ? ` · 跳过 ${parsed.skipped}` : ''}`,
        'ok',
      );
    } catch (err) {
      notify('CSV 导入失败：' + (err instanceof Error ? err.message : String(err)), 'error');
    }
  };

  const importSingleImageFile = async (filePath?: string, opts?: { direct?: boolean }) => {
    if (!window.api) return;
    try {
      const file = filePath || (await window.api.p1.pickSingleImage());
      if (!file) return;
      setBusyText('正在读取图片…');
      const source = (await window.api.p1.importSingleImage(file)) as Source;
      if (opts?.direct) {
        const placed = placeImportedSources([source], { mode: 'sequence', target: 'auto' });
        if (placed.ok) notify('已导入单张图片：' + source.name, 'ok');
      } else {
        setPendingQueue((current) => [...current, { kind: 'single', sources: [source] }]);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyText('');
    }
  };

  const importSingleImage = async () => importSingleImageFile();

  const refreshImageSource = (sourceId: string) => {
    // 小图/TGA 的代理可能在 React 加 source 之前就完成，摆放入库后补一次当前快照。
    window.setTimeout(() => {
      window.api?.p1
        .getImageSource(sourceId)
        .then((latest) => {
          if (!latest) return;
          const next = latest as ImageSource;
          updateSource(sourceId, { assets: next.assets } as Partial<ImageSource>);
        })
        .catch(() => undefined);
    }, 800);
  };

  /** T13：拖入文件只读取素材，随后统一走“导入摆放”或序列帧扫描，不再静默直接入轨。 */
  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!window.api) return;
    const paths: string[] = [];
    for (const file of Array.from(event.dataTransfer.files)) {
      try {
        const path = window.api.getPathForFile(file);
        if (path) paths.push(path);
      } catch {
        // 忽略拿不到路径的条目
      }
    }
    if (!paths.length) return;
    const videos = paths.filter((path) => VIDEO_EXTENSIONS.includes(path.split('.').pop()?.toLowerCase() || ''));
    const audios = paths.filter((path) => AUDIO_EXTENSIONS.includes(path.split('.').pop()?.toLowerCase() || ''));
    const fbxes = paths.filter((path) => FBX_EXTENSIONS.includes(path.split('.').pop()?.toLowerCase() || ''));
    const psds = paths.filter((path) => PSD_EXTENSIONS.includes(path.split('.').pop()?.toLowerCase() || ''));
    const images = paths.filter((path) => !videos.includes(path) && !audios.includes(path) && !fbxes.includes(path));
    try {
      if (psds.length) {
        await importPsd(psds[0]);
        if (psds.length > 1) notify('一次只能导入一个 PSD，其余已忽略', 'error');
      }
      const nextPending: PendingImport[] = [];
      if (fbxes.length) {
        setBusyText('正在解析 FBX 骨骼动画…');
        const sources: Source[] = [];
        for (const fbx of fbxes) {
          try {
            const { source } = await loadFbxSource(fbx);
            sources.push(source);
          } catch (err) {
            notify('FBX 解析失败：' + (err instanceof Error ? err.message : String(err)), 'error');
          }
        }
        if (sources.length) nextPending.push({ kind: 'fbx', sources });
      }
      if (audios.length) {
        setBusyText('正在读取音频…');
        const sources: Source[] = [];
        for (const audio of audios) sources.push(await loadAudioFromPath(audio));
        if (sources.length) nextPending.push({ kind: 'audio', sources });
      }
      if (videos.length) {
        setBusyText('正在读取视频…');
        const sources: Source[] = [];
        for (const video of videos) sources.push((await window.api.p1.importVideo(video)) as Source);
        if (sources.length) nextPending.push({ kind: 'video', sources });
      }
      if (nextPending.length) setPendingQueue((current) => [...current, ...nextPending]);
      if (images.length) {
        if (images.length === 1 && IMAGE_EXTENSIONS.includes(images[0].split('.').pop()?.toLowerCase() || '')) {
          await importSingleImageFile(images[0]);
        } else {
          setBusyText('正在扫描序列…');
          const result = await window.api.p1.scanImages(images);
          setScan(result);
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyText('');
    }
  };

  const onImportedSource = (source: ImageSource) => {
    setScan(null);
    setPendingQueue((current) => [...current, { kind: 'images', sources: [source] }]);
  };

  /** 导入摆放：确认后一次性入素材库并按所选方式落轨/接续；可一次撤销。 */
  const confirmPlacement = (options: PlacementOptions) => {
    const pending = pendingQueue[0];
    if (!pending) return;
    // T16 修订（U 复核）：审片弹窗允许直接选落轨方式；确认时先同步切到剪辑（时间线打开），
    // 再执行摆放。仅入库则留在审片。这样弹窗不再只有一个选项；要播放新素材也只需这一步。
    if (workspace === 'review' && options.target !== 'library') {
      workspaceTouched.current = true;
      restoreEditLayout('timeline');
    }
    const seqBefore = useEditorStore.getState().commandError?.seq ?? 0;
    const result = placeImportedSources(pending.sources, options);
    if (!result.ok) {
      // T16：失败必须保留待摆队列与素材；只有成功或用户主动取消才出队。
      // P2a：命令失败已写 commandError；这里用更具体的“待摆队列”文案，先登记 seq 避免被通用提示覆盖。
      const seqNow = useEditorStore.getState().commandError?.seq ?? 0;
      if (seqNow !== seqBefore) handledCommandSeq.current = seqNow;
      if (result.reason === 'need-timeline-edit') {
        notify('当前不能落轨；请切到「剪辑」后再摆放（素材仍在待摆队列）', 'error');
      } else {
        notify(result.message || '摆放失败；素材仍保留在待摆队列，请重试', 'error');
      }
      return;
    }
    if (pending.kind === 'fbx') {
      for (const source of pending.sources) {
        if (source.type === 'fbx') applyFbxBonesIfNeeded(source, result.clipIds);
      }
    }
    if (options.target !== 'library') setShowTimeline(true);
    for (const source of pending.sources) {
      if (source.type === 'images') refreshImageSource(source.id);
    }
    setPendingQueue((current) => current.slice(1));
    importIntentRef.current = 'timeline';
    if (result.clipIds.length) {
      const head = pending.sources[0]?.name || '';
      notify(
        `已摆放 ${result.clipIds.length} 个片段：${head}${pending.sources.length > 1 ? ` 等 ${pending.sources.length} 个素材` : ''}`,
        'ok',
      );
    } else {
      notify(`已存入素材库：${pending.sources.length} 个素材（未入轨）`, 'ok');
    }
  };

  const cancelPlacement = () => {
    setPendingQueue([]);
    importIntentRef.current = 'timeline';
  };

  const restoreSession = () => {
    if (!recoverable) return;
    setProject(recoverable.project);
    setRecoverable(null);
    requestAnimationFrame(() => bootMark('renderer.sessionRestored'));
    notify('已恢复上次会话', 'ok');
  };

  const discardSession = async () => {
    await window.api?.p1.clearSession().catch(() => undefined);
    setRecoverable(null);
    notify('已丢弃恢复快照');
  };

  const startInspectorDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = inspectorWidth;
    let current = startWidth;
    const move = (ev: PointerEvent) => {
      current = clamp(startWidth - (ev.clientX - startX), 240, 560);
      setInspectorWidth(current);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.localStorage.setItem('p12.inspectorWidth', String(current));
      window.localStorage.setItem(
        'p12.inspectorRatio',
        String(Math.round((current / Math.max(1, window.innerWidth)) * 10000) / 10000),
      );
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startTimelineDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = effectiveTimelineHeight;
    setTimelineManual(true);
    let current = startHeight;
    const move = (ev: PointerEvent) => {
      current = clamp(startHeight - (ev.clientY - startY), 160, Math.round(window.innerHeight * 0.72));
      setTimelineHeight(current);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.localStorage.setItem('p12.timelineHeight', String(current));
      window.localStorage.setItem('p12.timelineManual', '1');
      void window.api?.updateSettings({ ui: { timelineHeight: current, timelineManual: true } });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const resetTimelineHeight = () => {
    setTimelineManual(false);
    window.localStorage.removeItem('p12.timelineManual');
  };

  const toggleTimelineHeight = () => {
    const target = timelineHeight >= 360 ? 240 : 480;
    setTimelineHeight(target);
    setTimelineManual(true);
    window.localStorage.setItem('p12.timelineHeight', String(target));
    window.localStorage.setItem('p12.timelineManual', '1');
    void window.api?.updateSettings({ ui: { timelineHeight: target, timelineManual: true } });
  };

  const dispatchMaterialImport = (kind: string) => {
    if (kind === 'sequenceFolder') void importSequenceFolder();
    else if (kind === 'sequenceFiles') void importSequenceFiles();
    else if (kind === 'singleImage') void importSingleImage();
    else if (kind === 'video') void importVideo();
    else if (kind === 'audio') void importAudio();
    else if (kind === 'fbx') void importFbx();
    else if (kind === 'psd') void importPsd();
    else if (kind === 'csv') void importExposureCsv();
    else if (kind === 'transcoder') void window.api?.p1.openTranscoder();
  };

  const handleMaterialImport = (kind: string) => {
    setImportMenu(false);
    importIntentRef.current = 'timeline';
    dispatchMaterialImport(kind);
  };

  /** 从素材库面板发起导入：默认落位为“仅存入素材库”，不打扰画布。 */
  const handleLibraryImport = (kind: string) => {
    setQueueOpen(false);
    importIntentRef.current = 'library';
    dispatchMaterialImport(kind);
  };

  const proxyEntries = Object.entries(proxyStatus).filter(([, value]) => value.done < value.total);
  const currentClip = project.tracks
    .flatMap((track) => track.clips)
    .find((clip) => project.currentFrame >= clip.start && project.currentFrame < clip.start + clip.duration);

  const mayaConnected = mayaStatus.state === 'connected' || (mayaBridge.clients || 0) > 0;
  const mayaBridgeOn = Boolean(appSettings?.maya?.enabled);
  const toggleMayaBridge = async () => {
    const next = mayaBridge.state !== 'listening'; // 以桥的真实状态为准，避免状态滞后导致点两次才生效
    await window.api?.updateSettings({ maya: { enabled: next } });
    notify(next ? 'Maya 双向桥已开启' : 'Maya 双向桥已关闭', 'ok');
  };
  const mayaLabel = mayaConnected ? 'Maya 已连接' : mayaStatus.state === 'connecting' ? '连接中' : 'Maya 未连接';

  return (
    <div
      className={`p1-shell${dragging ? ' dragging' : ''}${workspace === 'review' ? ' review-mode' : ''}${immersive ? ' immersive' : ''}${peek === 'top' ? ' peek-top' : ''}${peek === 'bottom' ? ' peek-bottom' : ''}`}
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types || []).includes('Files')) {
          event.preventDefault();
          if (!dragging) setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false);
      }}
      onDrop={(event) => void handleDrop(event)}
    >
      <div className="title-drag" title={tx('拖动此处移动窗口')} />
      {safeMode && (
        <div className="safe-badge" title={tx('安全模式：已关闭硬件加速、跳过会话恢复与 Maya 同步。重启可恢复正常。')}>
          {tx('安全模式')}
        </div>
      )}
      <header className="topbar">
        <div className="brand">
          <span>▶</span> 1-2-Player <small>{tr('app.subtitle')}</small>
        </div>
        <div className="top-center">
          <span className="project-dot" aria-hidden="true" />
          <input
            className="project-name"
            title={project.name}
            aria-label={tx('工程名称')}
            value={project.name === '未命名序列' ? tx('未命名序列') : project.name}
            onChange={(event) => useEditorStore.getState().setName(event.target.value)}
          />
          <span className="project-fps">{project.fps} fps</span>
          <span className="muted small" title={tx(`第 ${project.currentFrame + 1} / ${total} 帧`)}>
            {project.currentFrame + 1} / {total} 帧
          </span>
        </div>
        <div className="workspace-switch" role="group" aria-label={tx('编辑模式')}>
          <button
            className={`mini-btn${workspace === 'review' ? ' active' : ''}`}
            onClick={() => applyWorkspace('review')}
          >
            {tr('workspace.review')}
          </button>
          <button className={`mini-btn${workspace === 'edit' ? ' active' : ''}`} onClick={() => applyWorkspace('edit')}>
            {tr('workspace.edit')}
          </button>
        </div>
        <select
          className="workspace-select"
          value={workspace === 'review' ? 'review' : 'edit'}
          onChange={(event) => applyWorkspace(event.target.value as 'review' | 'edit')}
          title={tx('编辑模式')}
        >
          <option value="review">{tr('workspace.review')}</option>
          <option value="edit">{tr('workspace.edit')}</option>
        </select>
        <div className="top-actions">
          {busyText && <span className="muted small">{tx(busyText)}</span>}
          <span className="top-sep" />
          <button
            className={`maya-badge ${mayaConnected ? 'connected' : mayaStatus.state}`}
            title={tx(
              `Maya 同步设置 · commandPort ${mayaStatus.state === 'connected' ? '已连接' : '未连接'} · 双向桥 ${(mayaBridge.clients || 0) > 0 ? `${mayaBridge.clients} 个连接` : mayaBridge.state === 'listening' ? '监听中' : '未启用'}`,
            )}
            onClick={() => {
              void toggleMayaBridge();
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setSettingsTab('maya');
              setSettingsOpen(true);
            }}
          >
            <i className="dot" />
            {mayaLabel}
          </button>
          <button className="mini-btn" title={tx('打开工程')} onClick={openProjectFile}>
            {tx('打开')}
          </button>
          <button className="mini-btn" title={tx('保存工程')} onClick={saveProjectFile}>
            {tx('保存')}
          </button>
          <span className="save-status">{tx('已保存')}</span>
          <button
            className="mini-btn theme-toggle"
            title={tx('切换主题（浅色 / 夜间）')}
            onClick={() => {
              const applied = document.documentElement.dataset;
              const currentTheme = applied.tone === 'dark' ? 'dark' : applied.theme;
              const nextTheme = nextToggleTheme(currentTheme);
              applyTheme(nextTheme);
              setAppSettings((prev) => (prev ? { ...prev, ui: { ...prev.ui, theme: nextTheme } } : prev));
              void window.api?.updateSettings({ ui: { theme: nextTheme } });
            }}
            aria-label={tx('切换主题')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
            </svg>
          </button>
          <span className="top-sep" />
          <button
            className="mini-btn"
            title={tr('app.settings')}
            onClick={() => {
              setSettingsTab('load');
              setSettingsOpen(true);
            }}
          >
            ⚙
          </button>
          <button
            className={`mini-btn${queueOpen ? ' active' : ''}`}
            title={tx('素材库与待播：统一素材管理、导入中转与审片序列（不改时间线）')}
            onClick={() => openQueue('library')}
          >
            {tx('素材库')}
          </button>
          <div className="import-menu-wrap">
            <button
              className="mini-btn top-plus"
              title={tx('导入素材（序列帧、视频、音频、FBX、PSD、律表 CSV）')}
              aria-label={tx('导入素材')}
              aria-haspopup="menu"
              aria-expanded={importMenu}
              onClick={() => setImportMenu((current) => !current)}
              disabled={!!busyText}
            >
              +
            </button>
            {importMenu && (
              <div className="import-menu" role="menu" onMouseLeave={() => setImportMenu(false)}>
                <button
                  role="menuitem"
                  onClick={() => {
                    setImportMenu(false);
                    void importSequenceFolder();
                  }}
                >
                  {tx('序列帧文件夹…')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setImportMenu(false);
                    void importSequenceFiles();
                  }}
                >
                  {tx('批量图片…')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setImportMenu(false);
                    void importSingleImage();
                  }}
                >
                  {tx('单张图片…')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setImportMenu(false);
                    void importVideo();
                  }}
                >
                  {tx('视频文件…')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setImportMenu(false);
                    void importAudio();
                  }}
                >
                  {tx('音频文件（mp3/wav）…')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setImportMenu(false);
                    void importFbx();
                  }}
                >
                  {tx('FBX 骨骼动画…')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setImportMenu(false);
                    void importPsd();
                  }}
                >
                  {tx('PSD 分层…')}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setImportMenu(false);
                    void importExposureCsv();
                  }}
                >
                  {tx('导入律表 CSV…')}
                </button>
              </div>
            )}
          </div>
          <button
            className="mini-btn top-convert"
            title={tx('格式转换 / 批量改名（独立转码窗口）')}
            aria-label={tx('格式转换与批量改名')}
            onClick={() => {
              setImportMenu(false);
              void window.api?.p1.openTranscoder();
            }}
            disabled={!!busyText}
          >
            {tx('转')}
          </button>
          <button
            className="mini-btn top-export"
            onClick={() => setExporting(true)}
            disabled={project.tracks.every((track) => track.clips.length === 0)}
          >
            {tr('app.export')}
          </button>
        </div>
        <div className="win-controls">
          <button
            className={winState.alwaysOnTop ? 'active' : ''}
            title={tx('窗口置顶：始终显示在最前面')}
            onClick={() => void toggleAlwaysOnTop()}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 17v5" />
              <path d="M8 3h8l-1 6 3 3v3H6v-3l3-3-1-6Z" />
            </svg>
          </button>
          <button title={tx('最小化')} onClick={() => window.api?.windowControl('minimize')}>
            —
          </button>
          <button title={tx('最大化')} onClick={() => window.api?.windowControl('maximize')}>
            □
          </button>
          <button
            title={tx('沉浸全屏（只显示画面，Esc 退出）')}
            onClick={() => {
              const next = !(immersive || winState.fullscreen);
              setImmersive(next);
              if (next !== winState.fullscreen) void toggleFullscreenWindow();
            }}
          >
            {immersive || winState.fullscreen ? '⛗' : '⛶'}
          </button>
          <button className="close" title={tx('关闭')} onClick={() => window.api?.windowControl('close')}>
            ×
          </button>
        </div>
      </header>

      {(recoverable || proxyEntries.length > 0 || pendingPlay) && (
        <div className="recovery-banner">
          {recoverable && (
            <>
              <span>
                {tx('发现上次未正常退出的会话')}（{new Date(recoverable.savedAt).toLocaleString()}）
              </span>
              <button className="mini-btn" onClick={restoreSession}>
                {tx('恢复')}
              </button>
              <button className="mini-btn" onClick={() => void discardSession()}>
                {tx('丢弃')}
              </button>
            </>
          )}
          {!recoverable && pendingPlay && <span>{tx('代理生成中，完成后会自动播放…')}</span>}
          {!recoverable && !pendingPlay && proxyEntries.length > 0 && <span>{tx('代理后台生成中，不影响播放')}</span>}
          {!recoverable &&
            proxyEntries.map(([id, value]) => (
              <span key={id} className="muted small">
                代理 {value.done}/{value.total}
              </span>
            ))}
        </div>
      )}

      <main className="workspace">
        <Viewer
          annotationDuration={annotationDuration}
          compositor={compositor}
          onExport={() => setExporting(true)}
          onOpenMultiview={() => {
            setShowInspector(true);
            setMultiviewRequest((value) => value + 1);
          }}
          timelineVisible={showTimeline}
          fbxVisible={fbxVisible}
          onToggleFbx={() => setFbxVisible((value) => !value)}
          inspectorVisible={showInspector}
          onToggleTimeline={toggleTimeline}
          onToggleInspector={toggleInspector}
          shortcuts={shortcuts}
          doubleClickSeekSeconds={doubleClickSeekSeconds}
          showStats={showStats}
          immersive={immersive}
          reviewMode={workspace === 'review'}
          onToggleStats={() => toggleStats(!showStats)}
          onHideStats={() => toggleStats(false)}
        />
        {showInspector && (
          <>
            <div
              className="splitter-v"
              onPointerDown={startInspectorDrag}
              title={tx('拖动调整画面/检查器宽度，双击恢复')}
              onDoubleClick={() => {
                setInspectorWidth(318);
                window.localStorage.removeItem('p12.inspectorWidth');
                window.localStorage.removeItem('p12.inspectorRatio');
              }}
            />
            <Inspector
              width={inspectorWidth}
              onNotify={notify}
              onImport={handleMaterialImport}
              onOpenLibrary={() => openQueue('library')}
              multiviewRequest={multiviewRequest}
            />
          </>
        )}
      </main>

      {/* T11：审片导航独立成行（正常文档流，不再绝对定位压住画面/HUD）；可收起为紧凑条并记忆。 */}
      {workspace === 'review' && reviewPlan && reviewPlan.segments.length > 0 && (
        <div
          className={`review-dock${reviewDockCollapsed ? ' collapsed' : ''}`}
          role="status"
          aria-label={tx('审片导航')}
        >
          <span className="review-dock-badge">{tx('审片')}</span>
          <b>{reviewAt ? `${reviewIndex}/${reviewPlan.segments.length}` : `-/${reviewPlan.segments.length}`}</b>
          <span className="review-dock-name">{reviewAt ? reviewAt.segment.name : tx('当前帧不在审片段内')}</span>
          {!reviewDockCollapsed && (
            <span className="muted small review-dock-meta">
              {Math.round(reviewPlan.duration / Math.max(1, project.fpsValue || 25))}s · {project.fpsValue || 25} fps
            </span>
          )}
          <span className="spacer" />
          {!reviewDockCollapsed && (
            <>
              <button
                className="mini-btn"
                onClick={() => jumpReviewSegment(-1)}
                disabled={!reviewAt || reviewIndex <= 1}
              >
                {tx('上一段')}
              </button>
              <button
                className="mini-btn"
                onClick={() => jumpReviewSegment(1)}
                disabled={!reviewAt || reviewIndex >= reviewPlan.segments.length}
              >
                {tx('下一段')}
              </button>
              <button className="mini-btn primary" onClick={() => openQueue('queue')}>
                {tx('队列')}
              </button>
            </>
          )}
          <button
            type="button"
            className="mini-btn review-dock-toggle"
            aria-expanded={!reviewDockCollapsed}
            aria-label={tx(reviewDockCollapsed ? '展开审片导航' : '收起审片导航')}
            title={tx(
              reviewDockCollapsed
                ? '展开审片导航（上一段 / 下一段 / 队列）；也可用 Alt+←/→ 切段'
                : '收起审片导航，只留当前段号；Alt+←/→ 仍可切段',
            )}
            onClick={toggleReviewDock}
          >
            {tx(reviewDockCollapsed ? '展开' : '收起')}
          </button>
        </div>
      )}

      {showTimeline ? (
        <>
          <div
            className="splitter-h"
            onPointerDown={startTimelineDrag}
            onDoubleClick={toggleTimelineHeight}
            title={tx('拖动调整时间线高度，双击在 240 / 480 两档切换')}
          />
          <Timeline
            height={effectiveTimelineHeight}
            trackHeight={orbitTheme ? 32 : trackHeight}
            onTrackHeightChange={setTrackHeight}
            onNotify={notify}
          />
        </>
      ) : workspace === 'review' ? null : (
        <div className="timeline-collapsed">
          <span className="timeline-title">{tx('时间线')}</span>
          <span className="muted small">
            {tx(
              `${project.tracks.reduce((sum, track) => sum + track.clips.length, 0)} 个片段 · ${project.tracks.length} 条轨`,
            )}
          </span>
          <div className="spacer" />
          <button className="mini-btn" onClick={toggleTimeline}>
            {tx('展开时间线')}
          </button>
        </div>
      )}

      <div className="app-foot">
        <span className="foot-dot" />
        {tx('工程已保存')}
        <span className="spacer" />
        <span>
          {tx('缓存已启用')} · {project.fpsValue || 25} fps · Rec.709
        </span>
      </div>

      <Suspense fallback={null}>
        {pendingQueue[0] && (
          <ImportDialog
            placement={{
              kind: pendingQueue[0].kind,
              sources: pendingQueue[0].sources,
              defaultMode: 'sequence',
              defaultTarget:
                importIntentRef.current === 'library'
                  ? 'library'
                  : pendingQueue[0].sources.length > 1 && pendingQueue[0].kind !== 'audio'
                    ? 'new'
                    : 'auto',
              defaultStart: useEditorStore.getState().project.currentFrame,
            }}
            reviewOnly={workspace === 'review'}
            onClose={cancelPlacement}
            onPlace={confirmPlacement}
          />
        )}
        {scan && (
          <ImportDialog
            scan={scan}
            onClose={() => {
              setScan(null);
              importIntentRef.current = 'timeline';
            }}
            onImported={onImportedSource}
          />
        )}
        {queueOpen && (
          <QueueDialog
            initialTab={queueTab}
            onClose={() => setQueueOpen(false)}
            onImport={handleLibraryImport}
            onNotify={notify}
          />
        )}
        {exporting && <ExportDialog project={project} compositor={compositor} onClose={() => setExporting(false)} />}
        {settingsOpen && (
          <SettingsDialog
            mayaBridge={mayaBridge}
            initialTab={settingsTab}
            onClose={() => setSettingsOpen(false)}
            onSaved={(settings) => {
              setAppSettings(settings);
              if (settings.performance?.memoryCacheMB) compositor.setMemoryLimitMB(settings.performance.memoryCacheMB);
              setShowStats(!!settings.performance?.showStats);
              setProxyMode((settings.performance?.proxyMode as 'auto' | 'all' | 'off') || 'auto');
              if (settings.import?.singleImageHold) setSingleImageHold(settings.import.singleImageHold);
              if (settings.annotation?.duration) setAnnotationDuration(Math.max(1, settings.annotation.duration));
              compositor.setBackground(settings.export?.background);
              setLocale(settings.language);
              if (settings.ui?.scale) {
                const scale = clamp(settings.ui.scale, 0.8, 1.5);
                setUiScale(scale);
                void window.api?.setZoom(scale).catch(() => undefined);
              }
              applyTheme(settings.ui?.theme);
              setTimeDisplay(settings.ui?.timeDisplay || 'frames');
              setShortcuts({ ...DEFAULT_SHORTCUTS, ...settings.shortcuts });
              setSeekStepSeconds(settings.playback?.seekStepSeconds || 1);
              setDoubleClickSeekSeconds(settings.playback?.doubleClickSeekSeconds || 5);
              const props: KeyframeProperty[] = [];
              if (settings.keyframes?.opacity) props.push('opacity');
              if (settings.keyframes?.scale) props.push('scale');
              if (settings.keyframes?.x) props.push('x');
              if (settings.keyframes?.y) props.push('y');
              if (settings.keyframes?.rotation) props.push('rotation');
              setKeyframeProperties(props.length ? props : ['opacity', 'scale', 'x', 'y', 'rotation']);
            }}
            onNotify={notify}
          />
        )}
        {toast && <div className={`toast ${toast.type || ''}`}>{toast.text}</div>}
        {dragging && (
          <div className="drop-overlay">
            <div>{tx('松开以导入序列帧、视频、音频或 FBX')}</div>
          </div>
        )}
      </Suspense>
    </div>
  );
}
