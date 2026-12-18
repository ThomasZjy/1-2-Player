/** P2b：从 App.tsx 机械搬出的导入/摆放编排（状态、picker/拖入、待摆确认/取消、素材菜单 dispatch）。行为与文案保持原样。 */
import { useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import type { FbxSource, ImageSource, ScanResult, Source } from '../types';
import type { PendingImport, PlacementOptions } from '../lib/importPlacement';
import { parse as parseExposureCsv } from '../../shared/exposureCsv.js';
import { classifyDroppedPaths, isImagePath, placementDialogDefaults } from '../../shared/importRules.js';
import { loadAudioFromPath } from '../lib/clipActions';
import { useEditorStore } from '../store/editorStore';
import * as fileBridge from '../platform/files';
import * as transcodeApi from '../platform/transcode';

export interface UseImportPlacementOptions {
  workspace: 'review' | 'edit';
  singleImageHold: number;
  notify: (text: string, type?: 'ok' | 'error') => void;
  restoreEditLayout: (forcePanel?: 'timeline' | 'inspector') => void;
  setShowTimeline: (next: boolean) => void;
  workspaceTouched: { current: boolean };
  handledCommandSeq: { current: number };
  importPsdRef: { current: (filePath?: string) => void };
}

export function useImportPlacement({
  workspace,
  singleImageHold,
  notify,
  restoreEditLayout,
  setShowTimeline,
  workspaceTouched,
  handledCommandSeq,
  importPsdRef,
}: UseImportPlacementOptions) {
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [pendingQueue, setPendingQueue] = useState<PendingImport[]>([]);
  const importIntentRef = useRef<'timeline' | 'library'>('timeline');
  const [busyText, setBusyText] = useState('');
  const [dragging, setDragging] = useState(false);

  const importSequenceFolder = async () => {
    if (!fileBridge.hasApi()) return;
    try {
      const folder = await fileBridge.pickImageFolder();
      if (!folder) return;
      setBusyText('正在扫描序列…');
      const result = await fileBridge.scanImages([folder]);
      if (!result) return;
      setScan(result);
      // 导入后不再自动展开时间线（用户：别总占屏幕，需要时手动开）
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyText('');
    }
  };

  const importSequenceFiles = async () => {
    if (!fileBridge.hasApi()) return;
    try {
      const files = await fileBridge.pickImages();
      if (!files || !files.length) return;
      if (files.length === 1 && isImagePath(files[0])) {
        await importSingleImageFile(files[0]);
        return;
      }
      setBusyText('正在扫描序列…');
      const result = await fileBridge.scanImages(files);
      if (!result) return;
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
    if (!fileBridge.hasApi()) return;
    try {
      const file = filePath || (await fileBridge.pickVideo());
      if (!file) return;
      setBusyText('正在读取视频…');
      const source = await fileBridge.importVideo(file);
      if (!source) return;
      if (opts?.direct) {
        // P2a：旧直通入口统一走命令（首素材跟随画布只在 placeImportedSources 内做）。
        const placed = useEditorStore.getState().placeImportedSources([source], { mode: 'sequence', target: 'auto' });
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
    if (!fileBridge.hasApi()) return;
    try {
      const file = await fileBridge.pickAudio();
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
    const fbx = await import('../lib/fbx');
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
    if (!fileBridge.hasApi()) return;
    try {
      const file = filePath || (await fileBridge.pickFbx());
      if (!file) return;
      setBusyText('正在解析 FBX 骨骼动画…');
      const { source, meta } = await loadFbxSource(file);
      if (!opts?.direct) {
        setPendingQueue((current) => [...current, { kind: 'fbx', sources: [source] }]);
        return;
      }
      const placed = useEditorStore.getState().placeImportedSources([source], { mode: 'sequence', target: 'auto' });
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
    if (!fileBridge.hasApi()) return;
    try {
      const file = filePath || (await fileBridge.pickPsd());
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
      const raw = await fileBridge.readPsd(file);
      if (!raw) return;
      const bytes = raw.data;
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const { parsePsd } = await import('../lib/psd');
      const parsed = await parsePsd(buffer, singleImageHold);
      if (!parsed.layers.length) throw new Error('没有可导入的可见像素图层');
      const stored = await Promise.all(
        parsed.layers.map(async (layer) => {
          const dataUrl = await fileBridge.writePsdLayer(layer.dataUrl);
          if (typeof dataUrl !== 'string') throw new Error('PSD 图层写入失败');
          return { ...layer, dataUrl };
        }),
      );
      const projectName = String(raw.name || 'PSD').replace(/\.psd$/i, '');
      useEditorStore.getState().importPsdLayers(stored, projectName);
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
    if (!fileBridge.hasApi()) return;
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
      const picked = await fileBridge.pickExposureCsv();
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
      useEditorStore.getState().setHoldsBulk(clip.id, entries);
      notify(
        `CSV: ${entries.length} / ${parsed.rows.length}${parsed.skipped ? ` · 跳过 ${parsed.skipped}` : ''}`,
        'ok',
      );
    } catch (err) {
      notify('CSV 导入失败：' + (err instanceof Error ? err.message : String(err)), 'error');
    }
  };

  const importSingleImageFile = async (filePath?: string, opts?: { direct?: boolean }) => {
    if (!fileBridge.hasApi()) return;
    try {
      const file = filePath || (await fileBridge.pickSingleImage());
      if (!file) return;
      setBusyText('正在读取图片…');
      const source = await fileBridge.importSingleImage(file);
      if (!source) return;
      if (opts?.direct) {
        const placed = useEditorStore.getState().placeImportedSources([source], { mode: 'sequence', target: 'auto' });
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
      fileBridge
        .getImageSource(sourceId)
        ?.then((latest) => {
          if (!latest) return;
          useEditorStore.getState().updateSource(sourceId, { assets: latest.assets } as Partial<ImageSource>);
        })
        .catch(() => undefined);
    }, 800);
  };

  /** T13：拖入文件只读取素材，随后统一走“导入摆放”或序列帧扫描，不再静默直接入轨。 */
  const handleDrop = async (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!fileBridge.hasApi()) return;
    const paths: string[] = [];
    for (const file of Array.from(event.dataTransfer.files)) {
      try {
        const path = fileBridge.getPathForFile(file);
        if (path) paths.push(path);
      } catch {
        // 忽略拿不到路径的条目
      }
    }
    if (!paths.length) return;
    const { videos, audios, fbxes, psds, images } = classifyDroppedPaths(paths);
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
        for (const video of videos) {
          const source = await fileBridge.importVideo(video);
          if (source) sources.push(source);
        }
        if (sources.length) nextPending.push({ kind: 'video', sources });
      }
      if (nextPending.length) setPendingQueue((current) => [...current, ...nextPending]);
      if (images.length) {
        if (images.length === 1 && isImagePath(images[0])) {
          await importSingleImageFile(images[0]);
        } else {
          setBusyText('正在扫描序列…');
          const result = await fileBridge.scanImages(images);
          if (result) setScan(result);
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
    const result = useEditorStore.getState().placeImportedSources(pending.sources, options);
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

  const dispatchMaterialImport = (kind: string) => {
    if (kind === 'sequenceFolder') void importSequenceFolder();
    else if (kind === 'sequenceFiles') void importSequenceFiles();
    else if (kind === 'singleImage') void importSingleImage();
    else if (kind === 'video') void importVideo();
    else if (kind === 'audio') void importAudio();
    else if (kind === 'fbx') void importFbx();
    else if (kind === 'psd') void importPsd();
    else if (kind === 'csv') void importExposureCsv();
    else if (kind === 'transcoder') void transcodeApi.openTranscoder();
  };

  const placementDefaults = (kind: PendingImport['kind'], sourceCount: number) =>
    placementDialogDefaults({
      intent: importIntentRef.current,
      kind,
      sourceCount,
      currentFrame: useEditorStore.getState().project.currentFrame,
    });

  return {
    scan,
    setScan,
    pendingQueue,
    setPendingQueue,
    importIntentRef,
    busyText,
    dragging,
    setDragging,
    importSequenceFolder,
    importSequenceFiles,
    importSingleImage,
    importVideo,
    importAudio,
    importFbx,
    importPsd,
    importExposureCsv,
    handleDrop,
    onImportedSource,
    confirmPlacement,
    cancelPlacement,
    dispatchMaterialImport,
    placementDefaults,
  };
}
