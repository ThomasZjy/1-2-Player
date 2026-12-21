import type { ChangeEvent, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  RenameExecuteResult,
  RenameFileEntry,
  RenameMode,
  RenamePlan,
  RenameRules,
} from '../../shared/renameRules.js';
import { DEFAULT_RENAME_RULES, normalizeRenameRules, RULE_ORDER_HINT } from '../../shared/renameRules.js';
import * as eventsApi from '../platform/events';
import * as filesApi from '../platform/files';
import * as transcodeApi from '../platform/transcode';
import * as windowApi from '../platform/window';
import type { TranscodePlan } from '../types';
import '../t15-rename.css';

type Kind = 'video' | 'audio' | 'images' | 'image' | 'rename';

const TABS: { key: Kind; label: string }[] = [
  { key: 'video', label: '视频' },
  { key: 'audio', label: '音频' },
  { key: 'images', label: '图片序列' },
  { key: 'image', label: '图片格式' },
  { key: 'rename', label: '批量改名' },
];
type Format =
  | 'mp4'
  | 'mov'
  | 'mkv'
  | 'webm'
  | 'avi'
  | 'wav'
  | 'mp3'
  | 'm4a'
  | 'flac'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'tiff'
  | 'bmp'
  | 'tga';

const VIDEO_FORMATS: { value: Format; label: string }[] = [
  { value: 'mp4', label: 'MP4 (H.264 + AAC)' },
  { value: 'mov', label: 'MOV (H.264 + AAC)' },
  { value: 'mkv', label: 'MKV (H.264 + AAC)' },
  { value: 'webm', label: 'WebM (VP9 + Opus)' },
  { value: 'avi', label: 'AVI (H.264 + AAC)' },
];
const AUDIO_FORMATS: { value: Format; label: string }[] = [
  { value: 'wav', label: 'WAV (PCM 16-bit)' },
  { value: 'mp3', label: 'MP3 (LAME VBR)' },
  { value: 'm4a', label: 'M4A (AAC 192k)' },
  { value: 'flac', label: 'FLAC (无损)' },
];
const IMAGE_FORMATS: { value: Format; label: string }[] = [
  { value: 'png', label: 'PNG（无损，支持透明）' },
  { value: 'jpg', label: 'JPG（有损，质量可调）' },
  { value: 'webp', label: 'WebP（有损，支持透明）' },
  { value: 'tiff', label: 'TIFF（无损，Deflate）' },
  { value: 'bmp', label: 'BMP（无压缩）' },
  { value: 'tga', label: 'TGA（支持透明）' },
];

// Electron 会把主进程异常包成 "Error invoking remote method 'x': Error: 真正原因"，界面只显示真正原因。
function readableError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, '');
}

function baseName(file: string) {
  return String(file).split(/[\\/]/).pop() || 'output';
}
function withoutExt(file: string) {
  return String(file).replace(/\.[^/.\\]+$/, '');
}

export default function TranscoderWindow() {
  const [kind, setKind] = useState<Kind>('video');
  const [source, setSource] = useState('');
  const [format, setFormat] = useState<Format>('mp4');
  const [mode, setMode] = useState<'auto' | 'copy' | 'encode'>('auto');
  const [plan, setPlan] = useState<TranscodePlan | null>(null);
  const [planError, setPlanError] = useState('');
  const [fps, setFps] = useState(24);
  const [output, setOutput] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [quality, setQuality] = useState(92);
  const [outputDir, setOutputDir] = useState('');
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [percent, setPercent] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const startedRef = useRef(0);

  // T15 批量改名：状态提升到父组件，切到别的页签再回来时文件/规则/结果不丢。
  const rename = useRenameTool(kind === 'rename');

  const formats = kind === 'audio' ? AUDIO_FORMATS : kind === 'image' ? IMAGE_FORMATS : VIDEO_FORMATS;

  useEffect(() => {
    const offProgress = eventsApi.on('p1:transcode-progress', (data) => {
      const info = data as { percent?: number; jobId?: string; name?: string };
      if (info && typeof info.percent === 'number') setPercent(info.percent);
      if (info?.name) setMessage(`正在转换：${info.name}`);
    });
    const offDone = eventsApi.on('p1:transcode-done', (data) => {
      const info = data as { ok?: boolean; output?: string; message?: string; cancelled?: boolean; size?: number };
      setBusy(false);
      setJobId(null);
      if (info?.cancelled) {
        setMessage('已取消');
        setPercent(0);
        return;
      }
      if (info?.ok) {
        setPercent(100);
        setMessage(info.message || '转换完成：' + (info.output || ''));
        setError('');
        if (info.output) setOutput(info.output);
      } else {
        setError(info?.message || '转换失败');
      }
    });
    return () => {
      offProgress?.();
      offDone?.();
    };
  }, []);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setElapsed((Date.now() - startedRef.current) / 1000), 500);
    return () => window.clearInterval(timer);
  }, [busy]);

  // 源文件/格式/处理方式变化后，让主进程探测一次并给出「直通还是重编码」的规划。
  useEffect(() => {
    if (kind !== 'video' || !source) {
      setPlan(null);
      setPlanError('');
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      const request = transcodeApi.transcodePlan({ kind, source, format, mode });
      if (!request) return;
      request
        .then((next) => {
          if (!alive) return;
          setPlan(next);
          setPlanError('');
        })
        .catch((err) => {
          if (!alive) return;
          setPlan(null);
          setPlanError(readableError(err));
        });
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [kind, source, format, mode]);

  const defaultFormat = (next: Kind): Format => (next === 'audio' ? 'wav' : next === 'image' ? 'png' : 'mp4');
  const changeKind = (next: Kind) => {
    setKind(next);
    setFormat(defaultFormat(next));
    setMode('auto');
    setPlan(null);
    setPlanError('');
    setMessage('');
    setError('');
    setPercent(0);
  };

  const applySource = (picked: string | null) => {
    if (!picked) return;
    setSource(picked);
    const ext = kind === 'audio' ? defaultFormat(kind) : format;
    setOutput(kind === 'images' ? `${picked.replace(/[\\/]$/, '')}\\output.${ext}` : `${withoutExt(picked)}.${ext}`);
    setMessage('');
    setError('');
  };

  const pickSource = async () => {
    if (kind === 'image') {
      const picked = await transcodeApi.pickTranscodeImages();
      if (!picked || !picked.length) return;
      setFiles(picked);
      if (!outputDir) setOutputDir(String(picked[0]).replace(/[\\/][^\\/]+$/, ''));
      setMessage('');
      setError('');
      setPercent(0);
      return;
    }
    const picked = await transcodeApi.pickTranscodeSource(
      kind === 'audio' ? 'audio' : kind === 'images' ? 'images' : 'video',
    );
    applySource(picked || null);
  };

  const pickOutput = async () => {
    const picked = await transcodeApi.pickTranscodeOutput({ defaultPath: output });
    if (picked) setOutput(picked);
  };

  const pickOutputDir = async () => {
    const picked = await transcodeApi.pickTranscodeFolder({ defaultPath: outputDir });
    if (picked) setOutputDir(picked);
  };

  const start = async () => {
    if (busy) return;
    if (kind === 'image' && !files.length) return;
    if (kind !== 'image' && !source) return;
    setBusy(true);
    setPercent(0);
    setError('');
    setMessage('正在启动…');
    startedRef.current = Date.now();
    setElapsed(0);
    try {
      if (kind === 'image') {
        const result = await transcodeApi.startImageConvert({ files, format, quality, outputDir });
        if (result?.jobId) setJobId(result.jobId);
        setMessage(files.length === 1 ? '转换中…' : `转换中…（共 ${files.length} 张）`);
        return;
      }
      const result = await transcodeApi.startTranscode({ kind, source, format, mode, fps, output });
      if (result?.jobId) setJobId(result.jobId);
      if (result?.output) setOutput(result.output);
      setMessage('转换中…');
    } catch (err) {
      setBusy(false);
      setError(readableError(err));
    }
  };

  const cancel = async () => {
    if (jobId) await transcodeApi.cancelTranscode(jobId);
  };

  const codecHint = useMemo(() => {
    if (kind === 'image') {
      return '整批按顺序逐张转换：PNG / TIFF 无损，JPG / WebP 可调质量；支持透明通道（JPG 会拍平背景）。输出文件与源同名，已存在时自动加 -converted，不会覆盖源图。';
    }
    if (kind === 'images') return '图片序列按文件名排序，默认 24 fps，使用 NVENC（不支持时自动回退 libx264）。';
    if (kind === 'audio') return '只提取音频流；不支持编码的源会给出 FFmpeg 错误。';
    if (mode === 'copy') return '强制直通：只换容器、不重编码；源编码与目标容器不兼容时 FFmpeg 会报错。';
    if (mode === 'encode') return '强制重编码：H.264 优先 NVENC，失败自动回退 libx264；音频 AAC 192k。';
    if (format === 'webm') return '自动：VP9/AV1 源可直通，其余用 VP9 软件编码 + Opus。';
    return '自动：能直通就直通（只换容器、几秒完成），不兼容才重编码。';
  }, [kind, mode, format]);

  const sourceLabel = kind === 'images' ? '图片文件夹' : kind === 'image' ? '源图片（可多选）' : '源文件';
  const sourceValue =
    kind === 'image' ? (files.length === 1 ? files[0] : files.length ? `已选择 ${files.length} 张图片` : '') : source;

  const tabsBar = (
    <div className="transcoder-tabs" role="tablist" aria-label="转换工具">
      {TABS.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={kind === item.key}
          className={'seg' + (kind === item.key ? ' active' : '')}
          data-rename-tab={item.key === 'rename' ? '1' : undefined}
          onClick={() => changeKind(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className={'transcoder-root' + (kind === 'rename' ? ' rename-mode' : '')}>
      <header className="transcoder-head">
        <div>
          <strong>{kind === 'rename' ? '批量改名' : '格式转换'}</strong>
          <span className="muted small">
            {kind === 'rename'
              ? '批量规则 · 实时预览 · 冲突检测 · 默认复制不覆盖源文件'
              : '内置 FFmpeg · 视频 / 音频 / 图片序列 / 图片格式'}
          </span>
        </div>
        <button className="mini-btn" onClick={() => window.close()}>
          关闭
        </button>
      </header>
      {kind === 'rename' ? (
        <RenameView r={rename} tabs={tabsBar} />
      ) : (
        <main className="transcoder-body">
          <section className="transcoder-panel">
            {tabsBar}
            <label className="transcoder-field">
              <span>{sourceLabel}</span>
              <div className="inline">
                <input
                  className="text-input"
                  value={sourceValue}
                  readOnly
                  placeholder={
                    kind === 'images'
                      ? '选择包含图片的文件夹'
                      : kind === 'image'
                        ? '选择一张或多张图片'
                        : '选择视频或音频文件'
                  }
                />
                <button className="mini-btn" onClick={pickSource} disabled={busy}>
                  浏览…
                </button>
              </div>
            </label>
            {kind === 'image' && files.length > 0 && (
              <div className="transcoder-plan" data-image-count={files.length}>
                {files.length === 1
                  ? `将转换：${baseName(files[0])}`
                  : `将转换 ${files.length} 张：${files.slice(0, 3).map(baseName).join('、')}${files.length > 3 ? ' …' : ''}`}
              </div>
            )}
            <label className="transcoder-field">
              <span>输出格式</span>
              <select value={format} onChange={(event) => setFormat(event.target.value as Format)} disabled={busy}>
                {formats.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            {kind === 'video' && (
              <label className="transcoder-field">
                <span>处理方式</span>
                <select
                  value={mode}
                  onChange={(event) => setMode(event.target.value as 'auto' | 'copy' | 'encode')}
                  disabled={busy}
                >
                  <option value="auto">自动（能复制就复制，推荐）</option>
                  <option value="copy">直通复制（只换容器，不重编码）</option>
                  <option value="encode">重新编码（H.264）</option>
                </select>
              </label>
            )}
            {kind === 'video' && source && (
              <div
                className={`transcoder-plan${planError ? ' error' : ''}`}
                data-transcode-plan={plan ? `${plan.video}/${plan.audio}` : 'pending'}
              >
                {planError ? `探测失败：${planError}` : plan ? plan.summary : '正在探测源文件…'}
              </div>
            )}
            {kind === 'images' && (
              <label className="transcoder-field">
                <span>帧率</span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={fps}
                  onChange={(event) => setFps(Math.max(1, Math.min(120, Number(event.target.value) || 24)))}
                  disabled={busy}
                />
              </label>
            )}
            {kind === 'image' && (format === 'jpg' || format === 'webp') && (
              <label className="transcoder-field">
                <span>质量</span>
                <div className="inline">
                  <input
                    type="range"
                    min={1}
                    max={100}
                    value={quality}
                    onChange={(event) => setQuality(Math.max(1, Math.min(100, Number(event.target.value) || 92)))}
                    disabled={busy}
                  />
                  <span className="muted small">{quality}</span>
                </div>
              </label>
            )}
            {kind === 'image' ? (
              <label className="transcoder-field">
                <span>输出文件夹</span>
                <div className="inline">
                  <input
                    className="text-input"
                    value={outputDir}
                    onChange={(event) => setOutputDir(event.target.value)}
                    disabled={busy}
                    placeholder="默认与源图同目录"
                  />
                  <button className="mini-btn" onClick={pickOutputDir} disabled={busy}>
                    选择…
                  </button>
                </div>
              </label>
            ) : (
              <label className="transcoder-field">
                <span>输出文件</span>
                <div className="inline">
                  <input
                    className="text-input"
                    value={output}
                    onChange={(event) => setOutput(event.target.value)}
                    disabled={busy}
                  />
                  <button className="mini-btn" onClick={pickOutput} disabled={busy}>
                    另存…
                  </button>
                </div>
              </label>
            )}
            <div className="transcoder-hint">{codecHint}</div>
            <div className="transcoder-actions">
              {busy ? (
                <button className="mini-btn" onClick={cancel}>
                  取消
                </button>
              ) : null}
              <button
                className="primary-btn"
                onClick={start}
                disabled={(kind === 'image' ? !files.length : !source) || busy}
              >
                {busy ? '转换中…' : kind === 'image' ? '开始转换图片' : '开始转换'}
              </button>
            </div>
          </section>
          <section className="transcoder-panel">
            <div className="transcoder-preview-head">
              <span>进度</span>
              <span className="muted small">
                {busy ? `${percent.toFixed(1)}% · ${elapsed.toFixed(1)}s` : percent > 0 ? '完成' : '待机'}
              </span>
            </div>
            <div className="transcoder-progress">
              <i style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
            </div>
            <div className="transcoder-status">{message || '选择源文件与输出格式，然后开始转换。'}</div>
            {error && <div className="transcoder-error">{error}</div>}
            <div className="transcoder-tips">
              <p>视频：MP4 / MOV / MKV / WebM / AVI（H.264 优先 NVENC）</p>
              <p>音频：WAV / MP3 / M4A / FLAC</p>
              <p>图片序列：PNG / JPG / TGA / TIFF / WebP → 视频</p>
              <p>图片格式：单张或批量 PNG / JPG / WebP / TIFF / BMP / TGA 互转</p>
              <p>「自动」先比对源编码与目标容器：能直通就只换容器（几秒完成），不兼容才重编码。</p>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}

// ====================== T15 批量改名（与转码并列的第 5 个页签） ======================

type SignedRenamePlan = RenamePlan & { signature: string };
type RenameViewState = 'idle' | 'checking' | 'ready' | 'error';

function renameDirOf(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'));
  return idx > 0 ? filePath.slice(0, idx) : '';
}

function renameDisplayDir(f: RenameFileEntry): string {
  let rel = f.path;
  const root = f.root || '';
  if (root && rel.toLowerCase().startsWith(root.toLowerCase())) rel = rel.slice(root.length);
  rel = rel.replace(/^[\\/]+/, '');
  const dir = renameDirOf(rel);
  if (!dir) return root && root !== renameDirOf(f.path) ? '（根目录）' : '（所在目录）';
  return dir;
}

// 浏览器文件输入（含 E2E 通过 CDP 设置的文件）→ { path, root }。真正的「添加文件…/添加文件夹…」按钮走主进程对话框。
function renameInputEntries(list: FileList | null, directory: boolean): RenameFileEntry[] {
  const out: RenameFileEntry[] = [];
  if (!list) return out;
  for (const file of Array.from(list)) {
    let full = '';
    try {
      full = filesApi.getPathForFileStrict(file);
    } catch {
      full = '';
    }
    if (!full) continue;
    let root = renameDirOf(full);
    if (directory) {
      const rel = String((file as File & { webkitRelativePath?: string }).webkitRelativePath || '');
      const parts = rel.split('/').filter(Boolean);
      if (parts.length > 1) {
        const suffix = parts.slice(0, -1).join('\\');
        if (full.toLowerCase().endsWith(('\\' + suffix).toLowerCase()))
          root = full.slice(0, full.length - suffix.length - 1);
      }
    }
    out.push({ path: full, root });
  }
  return out;
}

function useRenameTool(active: boolean) {
  const [files, setFiles] = useState<RenameFileEntry[]>([]);
  const [rules, setRules] = useState<RenameRules>(() => ({ ...DEFAULT_RENAME_RULES }));
  const [mode, setModeState] = useState<RenameMode>('copy');
  const [outputDir, setOutputDirState] = useState('');
  const [keepStructure, setKeepStructureState] = useState(true);
  const [skipConflicts, setSkipConflictsState] = useState(false);
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [plan, setPlan] = useState<SignedRenamePlan | null>(null);
  const [planError, setPlanError] = useState('');
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [result, setResult] = useState<RenameExecuteResult | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dirInputRef = useRef<HTMLInputElement | null>(null);
  const seqRef = useRef(0);

  const cleanRules = useMemo(() => normalizeRenameRules(rules), [rules]);
  const signature = useMemo(
    () =>
      JSON.stringify({
        files: files.map((f) => f.path),
        rules: cleanRules,
        mode,
        outputDir,
        keepStructure,
        skipConflicts,
      }),
    [files, cleanRules, mode, outputDir, keepStructure, skipConflicts],
  );

  // 用户改动了输入/规则/输出设置时，清掉上一次的执行结果与弹窗（执行完成后的预览刷新不会清）。
  const touch = () => {
    setResult(null);
    setNotice('');
    setError('');
    setPlanError('');
    setConfirmOpen(false);
  };

  useEffect(() => {
    const el = dirInputRef.current;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, [active]);

  // 实时预览：输入/规则/输出方式变化后（防抖 140ms）请主进程重新检查目标（含 fs.existsSync）。
  useEffect(() => {
    if (!active) return;
    if (!files.length) {
      seqRef.current += 1;
      setPlan(null);
      setPlanError('');
      setChecking(false);
      return;
    }
    let alive = true;
    const seq = ++seqRef.current;
    setChecking(true);
    const timer = window.setTimeout(() => {
      const request = transcodeApi.renameCheckTargets({
        files,
        rules: cleanRules,
        mode,
        outputDir,
        keepStructure,
        skipConflicts,
      });
      if (!request) {
        setChecking(false);
        setPlanError('未找到主进程接口，无法检查目标文件');
        return;
      }
      request
        .then((next) => {
          if (!alive || seqRef.current !== seq) return;
          setPlan({ ...next, signature });
          setPlanError('');
          setChecking(false);
        })
        .catch((err) => {
          if (!alive || seqRef.current !== seq) return;
          setPlanError(readableError(err));
          setChecking(false);
        });
    }, 140);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [active, signature, refreshTick]);

  const activePlan = plan && plan.signature === signature ? plan : null;
  const viewPlan = activePlan || plan;
  const summary = viewPlan ? viewPlan.summary : null;
  const ready = !!activePlan && !checking && !planError;
  const canExecute = ready && !!activePlan && activePlan.summary.canExecute;
  const total = summary ? summary.total : 0;
  const willRun = ready && summary ? summary.willRun : 0;
  const state: RenameViewState = !files.length ? 'idle' : planError ? 'error' : ready ? 'ready' : 'checking';

  let conflictBreakdown = '';
  if (summary) {
    const parts: string[] = [];
    if (summary.duplicates) parts.push('批内重名 ' + summary.duplicates);
    if (summary.exists) parts.push('目标已存在 ' + summary.exists);
    if (summary.invalid) parts.push('无效文件名 ' + summary.invalid);
    if (summary.ruleErrors) parts.push('规则错误 ' + summary.ruleErrors);
    if (summary.missingSources) parts.push('源缺失 ' + summary.missingSources);
    if (summary.unchanged) parts.push('新名与原名相同 ' + summary.unchanged);
    if (summary.sameSource) parts.push('目标与源相同 ' + summary.sameSource);
    conflictBreakdown = parts.join('、');
  }

  let execLabel: string;
  if (busy) execLabel = '正在执行…';
  else if (!files.length) execLabel = mode === 'rename' ? '直接重命名' : '开始复制';
  else if (planError) execLabel = '无法执行';
  else if (!ready) execLabel = '正在检查冲突…';
  else if (!activePlan || !activePlan.summary.canExecute)
    execLabel =
      activePlan && activePlan.summary.conflicts > 0
        ? '有 ' + activePlan.summary.conflicts + ' 项冲突，禁止执行'
        : '没有可执行的项';
  else if (mode === 'rename')
    execLabel = riskAccepted ? '直接重命名（' + activePlan.summary.willRun + ' 项）' : '直接重命名（请先勾选确认）';
  else execLabel = '开始复制（' + activePlan.summary.willRun + ' 项）';

  const addEntries = (incoming: RenameFileEntry[]) => {
    const clean = (Array.isArray(incoming) ? incoming : []).filter((f) => f && typeof f.path === 'string' && f.path);
    if (!clean.length) return;
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => f.path.toLowerCase()));
      const next = [...prev];
      for (const f of clean) {
        const key = f.path.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ path: f.path, root: typeof f.root === 'string' && f.root ? f.root : renameDirOf(f.path) });
      }
      return next;
    });
    touch();
  };

  const pickFiles = async () => {
    if (picking || busy) return;
    setPicking(true);
    try {
      const picked = await transcodeApi.renamePickFiles();
      addEntries(picked || []);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setPicking(false);
    }
  };

  const pickFolder = async () => {
    if (picking || busy) return;
    setPicking(true);
    try {
      const picked = await transcodeApi.renamePickFolder();
      if (picked && Array.isArray(picked.files)) addEntries(picked.files);
    } catch (err) {
      setError(readableError(err));
    } finally {
      setPicking(false);
    }
  };

  const pickOutputDir = async () => {
    if (picking || busy) return;
    setPicking(true);
    try {
      const picked = await transcodeApi.renamePickOutputDir({ defaultPath: outputDir || undefined });
      if (picked) {
        setOutputDirState(picked);
        touch();
      }
    } catch (err) {
      setError(readableError(err));
    } finally {
      setPicking(false);
    }
  };

  const onFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    addEntries(renameInputEntries(event.target.files, false));
    event.target.value = '';
  };
  const onDirInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    addEntries(renameInputEntries(event.target.files, true));
    event.target.value = '';
  };

  const patchRules = (patch: Partial<RenameRules>) => {
    setRules((prev) => ({ ...prev, ...patch }));
    touch();
  };
  const resetRules = () => {
    setRules({ ...DEFAULT_RENAME_RULES });
    touch();
  };

  const changeMode = (next: RenameMode) => {
    if (next === mode) return;
    setModeState(next);
    setRiskAccepted(false);
    touch();
  };
  const changeOutputDir = (value: string) => {
    setOutputDirState(value);
    touch();
  };
  const changeKeepStructure = (value: boolean) => {
    setKeepStructureState(value);
    touch();
  };
  const changeSkipConflicts = (value: boolean) => {
    setSkipConflictsState(value);
    touch();
  };

  const removeFileAt = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    touch();
  };
  const clearFiles = () => {
    if (!files.length || busy) return;
    setFiles([]);
    setPlan(null);
    setPlanError('');
    touch();
  };

  const execute = async (confirmed: boolean) => {
    if (busy) return;
    if (!confirmed) {
      if (!ready || !activePlan || !canExecute) return;
      if (mode === 'rename') {
        if (!riskAccepted) {
          setError('请先勾选确认：直接重命名会修改源文件名且不可撤销');
          return;
        }
        setError('');
        setConfirmOpen(true);
        return;
      }
    }
    setBusy(true);
    setError('');
    setNotice('');
    setResult(null);
    setConfirmOpen(false);
    try {
      const res = await transcodeApi.renameExecute({
        files,
        rules: cleanRules,
        mode,
        outputDir,
        keepStructure,
        skipConflicts,
        confirmRename: mode === 'rename' && confirmed,
      });
      if (!res) throw new Error('未找到主进程接口，无法执行');
      setResult(res);
      setNotice(res.message || '');
      if (mode === 'rename') {
        const moved = new Map<string, string>();
        for (const item of res.items || [])
          if (item.status === 'ok' && item.source && item.target) moved.set(item.source, item.target);
        if (moved.size)
          setFiles((prev) => prev.map((f) => (moved.has(f.path) ? { ...f, path: moved.get(f.path) as string } : f)));
      }
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(readableError(err));
      setRefreshTick((t) => t + 1);
    } finally {
      setBusy(false);
    }
  };

  const openOutput = async () => {
    if (!result || !result.openDir) return;
    try {
      await windowApi.openPath(result.openDir);
    } catch (err) {
      setError(readableError(err));
    }
  };

  const runItems = viewPlan ? viewPlan.items.filter((it) => it.conflicts.length === 0) : [];

  return {
    files,
    rules,
    mode,
    outputDir,
    keepStructure,
    skipConflicts,
    riskAccepted,
    viewPlan,
    planError,
    checking,
    busy,
    picking,
    result,
    error,
    notice,
    confirmOpen,
    fileInputRef,
    dirInputRef,
    state,
    ready,
    canExecute,
    total,
    willRun,
    summary,
    conflictBreakdown,
    execLabel,
    runItems,
    pickFiles,
    pickFolder,
    pickOutputDir,
    onFileInputChange,
    onDirInputChange,
    patchRules,
    resetRules,
    changeMode,
    changeOutputDir,
    changeKeepStructure,
    changeSkipConflicts,
    removeFileAt,
    clearFiles,
    execute,
    openOutput,
    closeConfirm: () => setConfirmOpen(false),
    setRisk: setRiskAccepted,
  };
}

type RenameTool = ReturnType<typeof useRenameTool>;

function renameClampInt(raw: string, fallback: number, min: number, max: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function RenameView({ r, tabs }: { r: RenameTool; tabs: ReactNode }) {
  const s = r.summary;
  const conflicts = s ? s.conflicts : 0;
  const total = s ? s.total : 0;
  const skippedCount = s ? s.skipped : 0;
  const canRun = r.ready && !!s && s.canExecute;
  const result = r.result;
  const resultBad = result ? result.items.filter((it) => it.status !== 'ok') : [];
  const skipActive = r.skipConflicts && conflicts > 0;
  const blockKind = r.ready && s && conflicts > 0 ? (skipActive ? 'warn' : 'blocked') : '';

  return (
    <main className="transcoder-body rename-layout">
      <section className="transcoder-panel rename-panel">
        {tabs}

        <div className="rename-section-head">
          <span className="rename-section-title">源文件</span>
          <em className="rename-count" data-rename-file-count={r.files.length}>
            {r.files.length} 个文件
          </em>
        </div>
        <div className="rename-btn-row">
          <button
            type="button"
            className="mini-btn"
            data-rename-pick-files="1"
            onClick={() => {
              void r.pickFiles();
            }}
            disabled={r.busy || r.picking}
          >
            添加文件…
          </button>
          <button
            type="button"
            className="mini-btn"
            data-rename-pick-folder="1"
            onClick={() => {
              void r.pickFolder();
            }}
            disabled={r.busy || r.picking}
          >
            添加文件夹…
          </button>
          <button
            type="button"
            className="mini-btn"
            data-rename-clear="1"
            onClick={r.clearFiles}
            disabled={r.busy || !r.files.length}
          >
            清空
          </button>
        </div>
        <div className="rename-files" data-rename-files="1">
          {!r.files.length ? (
            <div className="rename-empty">
              还没有文件。用「添加文件…」多选文件，或用「添加文件夹…」递归读取整个文件夹（自然序）。
            </div>
          ) : null}
          {r.files.map((f, index) => (
            <div key={f.path} className="rename-file-row" data-rename-file="1" data-source={f.path} title={f.path}>
              <span className="rename-file-index">{index + 1}</span>
              <span className="rename-file-name">{baseName(f.path)}</span>
              <span className="rename-file-dir" title={f.root || ''}>
                {renameDisplayDir(f)}
              </span>
              <button
                type="button"
                className="mini-btn rename-remove"
                data-rename-remove={index}
                onClick={() => r.removeFileAt(index)}
                disabled={r.busy}
                title="移除这一项"
                aria-label={'移除 ' + baseName(f.path)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <input
          ref={r.fileInputRef}
          type="file"
          multiple
          className="rename-file-input"
          data-rename-file-input="1"
          tabIndex={-1}
          aria-hidden="true"
          onChange={r.onFileInputChange}
        />
        <input
          ref={r.dirInputRef}
          type="file"
          multiple
          className="rename-file-input"
          data-rename-dir-input="1"
          tabIndex={-1}
          aria-hidden="true"
          onChange={r.onDirInputChange}
        />

        <div className="rename-divider" />
        <div className="rename-section-head">
          <span className="rename-section-title">重命名规则</span>
          <button
            type="button"
            className="mini-btn"
            data-rename-rules-reset="1"
            onClick={r.resetRules}
            disabled={r.busy}
          >
            重置规则
          </button>
        </div>
        <div className="rename-order" data-rename-order="1">
          {RULE_ORDER_HINT}
        </div>

        <div className="rename-subhead">1 · 查找替换</div>
        <div className="rename-row2">
          <label className="rename-mini-field">
            <span>查找</span>
            <input
              className="text-input"
              data-rename-find="1"
              value={r.rules.find}
              placeholder="要查找的文本"
              onChange={(e) => r.patchRules({ find: e.target.value })}
              disabled={r.busy}
            />
          </label>
          <label className="rename-mini-field">
            <span>替换为</span>
            <input
              className="text-input"
              data-rename-replace="1"
              value={r.rules.replace}
              placeholder="留空 = 删除匹配内容"
              onChange={(e) => r.patchRules({ replace: e.target.value })}
              disabled={r.busy}
            />
          </label>
        </div>
        <div className="rename-checks">
          <label className="rename-check">
            <input
              type="checkbox"
              data-rename-regex="1"
              checked={r.rules.regex}
              onChange={(e) => r.patchRules({ regex: e.target.checked })}
              disabled={r.busy}
            />
            正则表达式
          </label>
          <label className="rename-check">
            <input
              type="checkbox"
              data-rename-case-sensitive="1"
              checked={r.rules.caseSensitive}
              onChange={(e) => r.patchRules({ caseSensitive: e.target.checked })}
              disabled={r.busy}
            />
            区分大小写
          </label>
        </div>
        <div className="rename-hint">
          只作用于文件名主干（不含扩展名）。普通文本按字面替换；正则可用 $1 引用捕获组，非法正则会标红并阻止执行。
        </div>

        <div className="rename-subhead">2 · 大小写</div>
        <div className="rename-row2">
          <label className="rename-mini-field">
            <span>文件名主干</span>
            <select
              className="text-input"
              data-rename-case-mode="1"
              value={r.rules.caseMode}
              onChange={(e) => r.patchRules({ caseMode: e.target.value as RenameRules['caseMode'] })}
              disabled={r.busy}
            >
              <option value="keep">保持原样</option>
              <option value="lower">全小写</option>
              <option value="upper">全大写</option>
            </select>
          </label>
        </div>

        <div className="rename-subhead">3 · 添加前缀 / 后缀</div>
        <div className="rename-row2">
          <label className="rename-mini-field">
            <span>前缀（加到开头）</span>
            <input
              className="text-input"
              data-rename-prefix="1"
              value={r.rules.prefix}
              placeholder="例如 sh_"
              onChange={(e) => r.patchRules({ prefix: e.target.value })}
              disabled={r.busy}
            />
          </label>
          <label className="rename-mini-field">
            <span>后缀（加在扩展名前）</span>
            <input
              className="text-input"
              data-rename-suffix="1"
              value={r.rules.suffix}
              placeholder="例如 _final"
              onChange={(e) => r.patchRules({ suffix: e.target.value })}
              disabled={r.busy}
            />
          </label>
        </div>
        <div className="rename-hint">
          前缀/后缀直接拼接，不会自动补分隔符；后缀落在扩展名之前（shot.exr → shot_final.exr）。
        </div>

        <div className="rename-subhead">4 · 序号编号</div>
        <div className="rename-checks">
          <label className="rename-check">
            <input
              type="checkbox"
              data-rename-number-enabled="1"
              checked={r.rules.numberEnabled || r.rules.maya}
              disabled={r.busy || r.rules.maya}
              onChange={(e) => r.patchRules({ numberEnabled: e.target.checked })}
            />
            启用序号编号
          </label>
        </div>
        <div className="rename-row3">
          <label className="rename-mini-field">
            <span>起始值</span>
            <input
              type="number"
              className="text-input"
              data-rename-number-start="1"
              min={-999999}
              max={999999}
              step={1}
              value={r.rules.numberStart}
              onChange={(e) =>
                r.patchRules({ numberStart: renameClampInt(e.target.value, r.rules.numberStart, -999999, 999999) })
              }
              disabled={r.busy}
            />
          </label>
          <label className="rename-mini-field">
            <span>步长</span>
            <input
              type="number"
              className="text-input"
              data-rename-number-step="1"
              min={1}
              max={9999}
              step={1}
              value={r.rules.numberStep}
              onChange={(e) =>
                r.patchRules({ numberStep: renameClampInt(e.target.value, r.rules.numberStep, 1, 9999) })
              }
              disabled={r.busy}
            />
          </label>
          <label className="rename-mini-field">
            <span>位数（补零）</span>
            <input
              type="number"
              className="text-input"
              data-rename-number-padding="1"
              min={1}
              max={8}
              step={1}
              value={r.rules.numberPadding}
              onChange={(e) =>
                r.patchRules({ numberPadding: renameClampInt(e.target.value, r.rules.numberPadding, 1, 8) })
              }
              disabled={r.busy}
            />
          </label>
        </div>
        <div className="rename-row2">
          <label className="rename-mini-field">
            <span>插入位置（Maya 模式固定为点号后缀）</span>
            <select
              className="text-input"
              data-rename-number-position="1"
              value={r.rules.numberPosition}
              onChange={(e) => r.patchRules({ numberPosition: e.target.value as RenameRules['numberPosition'] })}
              disabled={r.busy || r.rules.maya}
            >
              <option value="suffix">后缀（文件名 + 序号）</option>
              <option value="prefix">前缀（序号 + 文件名）</option>
            </select>
          </label>
        </div>
        <div className="rename-hint">
          序号 = 起始值 + 当前列表顺序 × 步长（第一项顺序为 0，按添加顺序/自然序）。普通编号不自动加分隔符，需要 _ 或 -
          请写进前缀/后缀。
        </div>
        <div className="rename-checks">
          <label className="rename-check">
            <input
              type="checkbox"
              data-rename-maya="1"
              checked={r.rules.maya}
              onChange={(e) => r.patchRules({ maya: e.target.checked })}
              disabled={r.busy}
            />
            Maya 点号序列（base.0001.ext）
          </label>
        </div>
        {r.rules.maya ? (
          <div className="rename-maya-box" data-rename-maya-box="1">
            <div className="rename-hint">
              Maya 模式强制编号并忽略「插入位置」：输出固定为
              base.0001.ext，扩展名始终在最后。查找替换/大小写/前后缀作用于 base；base
              取下面的自定义值，留空则自动从原文件名去掉末尾数字与分隔符推导（shot_v2_0010 → shot_v2；纯数字文件名回退为
              file）。
            </div>
            <label className="rename-mini-field">
              <span>自定义 base（可选）</span>
              <input
                className="text-input"
                data-rename-maya-base="1"
                value={r.rules.mayaBase}
                placeholder="留空自动提取，例如 shot"
                onChange={(e) => r.patchRules({ mayaBase: e.target.value })}
                disabled={r.busy}
              />
            </label>
          </div>
        ) : null}

        <div className="rename-subhead">5 · 扩展名规范化</div>
        <div className="rename-row2">
          <label className="rename-mini-field">
            <span>扩展名</span>
            <select
              className="text-input"
              data-rename-ext-mode="1"
              value={r.rules.extMode}
              onChange={(e) => r.patchRules({ extMode: e.target.value as RenameRules['extMode'] })}
              disabled={r.busy}
            >
              <option value="keep">保持原样</option>
              <option value="lower">全小写</option>
              <option value="upper">全大写</option>
            </select>
          </label>
        </div>

        <div className="rename-divider" />
        <div className="rename-section-head">
          <span className="rename-section-title">输出方式</span>
        </div>
        <div className="rename-output-box">
          <label className="rename-radio">
            <input
              type="radio"
              name="rename-mode"
              data-rename-mode="copy"
              checked={r.mode === 'copy'}
              onChange={() => r.changeMode('copy')}
              disabled={r.busy}
            />
            <span>
              <b>复制为新文件</b>（保留源文件，推荐）
            </span>
          </label>
          <label className="rename-radio">
            <input
              type="radio"
              name="rename-mode"
              data-rename-mode="rename"
              checked={r.mode === 'rename'}
              onChange={() => r.changeMode('rename')}
              disabled={r.busy}
            />
            <span>
              <b>直接重命名源文件</b>（原地改源文件名，不可撤销）
            </span>
          </label>
          {r.mode === 'copy' ? (
            <div className="rename-output-inner">
              <div className="rename-mini-field">
                <span>复制到目录（留空 = 源文件所在目录，生成同目录副本）</span>
                <div className="rename-dir-row">
                  <input
                    className="text-input"
                    data-rename-output-dir="1"
                    value={r.outputDir}
                    placeholder="留空 = 源文件所在目录"
                    onChange={(e) => r.changeOutputDir(e.target.value)}
                    disabled={r.busy}
                  />
                  <button
                    type="button"
                    className="mini-btn"
                    data-rename-pick-output="1"
                    onClick={() => {
                      void r.pickOutputDir();
                    }}
                    disabled={r.busy || r.picking}
                  >
                    复制到目录…
                  </button>
                  {r.outputDir ? (
                    <button
                      type="button"
                      className="mini-btn"
                      data-rename-clear-output="1"
                      onClick={() => r.changeOutputDir('')}
                      disabled={r.busy}
                    >
                      清除
                    </button>
                  ) : null}
                </div>
              </div>
              {r.outputDir.trim() ? (
                <label className="rename-check">
                  <input
                    type="checkbox"
                    data-rename-keep-structure="1"
                    checked={r.keepStructure}
                    onChange={(e) => r.changeKeepStructure(e.target.checked)}
                    disabled={r.busy}
                  />
                  保留相对目录结构（取消勾选 = 全部平铺到输出目录根下）
                </label>
              ) : null}
              <div className="rename-hint">
                {r.outputDir.trim()
                  ? r.keepStructure
                    ? '目标 = 输出目录 / 源文件相对子目录 / 新文件名；输出目录不存在时会自动创建；同名目标不会覆盖。'
                    : '目标 = 输出目录 / 新文件名（忽略原来的子目录，全部平铺）；同名目标会判为冲突而不覆盖。'
                  : '目标 = 源文件所在目录 / 新文件名；源文件保持不动、内容不变，遇到同名文件会阻止执行而不是覆盖。'}
              </div>
            </div>
          ) : (
            <div className="rename-danger" data-rename-danger="1">
              <div>
                <b>危险操作：</b>直接重命名会修改磁盘上的源文件名且<b>不可撤销</b>
                ；本工具不备份、不进入回收站，也不会保留原文件。目标若已存在会报错而不会覆盖；跨磁盘/分区会直接报错（不会自动复制+删除）。
              </div>
              <label className="rename-check rename-risk-check">
                <input
                  type="checkbox"
                  data-rename-risk="1"
                  checked={r.riskAccepted}
                  onChange={(e) => r.setRisk(e.target.checked)}
                  disabled={r.busy}
                />
                我已知悉：直接重命名不可撤销，源文件名会被修改
              </label>
            </div>
          )}
          <label className="rename-check">
            <input
              type="checkbox"
              data-rename-skip-conflicts="1"
              checked={r.skipConflicts}
              onChange={(e) => r.changeSkipConflicts(e.target.checked)}
              disabled={r.busy}
            />
            跳过冲突项，只执行无冲突的文件（默认关闭：有冲突就整批禁止执行）
          </label>
        </div>

        <div className="rename-exec-row">
          <button
            type="button"
            className={'primary-btn' + (r.mode === 'rename' ? ' rename-danger-btn' : '')}
            data-rename-exec="1"
            onClick={() => {
              void r.execute(false);
            }}
            disabled={!r.canExecute || r.busy || (r.mode === 'rename' && !r.riskAccepted)}
          >
            {r.execLabel}
          </button>
        </div>
        {r.error ? (
          <div className="transcoder-error" data-rename-error="1">
            {r.error}
          </div>
        ) : null}
        {r.notice ? (
          <div className="rename-notice" data-rename-notice="1">
            {r.notice}
          </div>
        ) : null}
        {result ? (
          <div
            className={'rename-result' + (result.ok ? '' : ' warn')}
            data-rename-result="1"
            data-result-ok={result.ok ? 'true' : 'false'}
            data-succeeded={result.succeeded}
            data-failed={result.failed}
            data-skipped={result.skipped}
          >
            <div className="rename-result-head">
              执行结果：成功 {result.succeeded} · 失败 {result.failed} · 跳过 {result.skipped}
            </div>
            {resultBad.length ? (
              <ul className="rename-result-list" data-rename-failures="1">
                {resultBad.map((it, idx) => (
                  <li key={it.id + '-' + idx} data-result-item={it.status}>
                    <span className={'rename-badge ' + it.status}>{it.status === 'failed' ? '失败' : '跳过'}</span>
                    <span className="rename-result-msg">
                      <b>{it.sourceName}</b> → {it.newName}：{it.message}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {result.openDir ? (
              <div className="rename-result-actions">
                <button
                  type="button"
                  className="mini-btn"
                  data-rename-open-output="1"
                  onClick={() => {
                    void r.openOutput();
                  }}
                >
                  打开输出目录
                </button>
                <span className="rename-open-path" title={result.openDir}>
                  {result.openDir}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section
        className="transcoder-panel rename-panel rename-preview-panel"
        data-rename-table="1"
        data-rename-state={r.state}
        data-rename-summary="1"
        data-total={r.total}
        data-will-run={r.willRun}
        data-conflicts={conflicts}
        data-skipped={skippedCount}
        data-can-execute={canRun ? 'true' : 'false'}
      >
        <div className="transcoder-preview-head">
          <span>
            实时预览 <span className="muted small">原文件名 → 新文件名 · 目标相对路径</span>
          </span>
          {r.viewPlan && s ? (
            <span className="rename-counts" data-rename-counts="1">
              共 {s.total} 项 · 可执行 {r.ready ? s.willRun : 0} 项 · 冲突 {s.conflicts} 项
              {s.skipped ? ' · 将跳过 ' + s.skipped + ' 项' : ''}
            </span>
          ) : null}
        </div>
        {r.planError ? (
          <div className="transcoder-error" data-rename-plan-error="1">
            {r.planError}
          </div>
        ) : null}
        {blockKind === 'warn' && s ? (
          <div className="rename-banner warn" data-rename-block="warn">
            {canRun
              ? '存在 ' +
                s.conflicts +
                ' 项冲突，将跳过 ' +
                s.skipped +
                ' 项，仅执行其余 ' +
                s.willRun +
                ' 项（已勾选「跳过冲突项」）。'
              : '存在 ' +
                s.conflicts +
                ' 项冲突，已勾选「跳过冲突项」，但全部 ' +
                s.skipped +
                ' 项都会被跳过，没有可执行的项。'}
          </div>
        ) : null}
        {blockKind === 'blocked' && s ? (
          <div className="rename-banner blocked" data-rename-block="blocked">
            存在 {s.conflicts} 项冲突，已禁止执行{r.conflictBreakdown ? '：' + r.conflictBreakdown : ''}
            。请调整规则，或勾选「跳过冲突项」后只执行无冲突的项。
          </div>
        ) : null}
        {r.ready && s && s.conflicts === 0 && s.total > 0 ? (
          <div className="rename-banner ok" data-rename-block="clear">
            检查通过：{s.total} 项均可执行，无冲突。
            {r.mode === 'copy'
              ? '将复制为新文件，源文件不会被修改。'
              : '将直接重命名源文件（不可撤销），请确认后再执行。'}
            目标：{s.targetLabel}
          </div>
        ) : null}

        {r.viewPlan && r.viewPlan.items.length ? (
          <div className="rename-table-wrap">
            <table className="rename-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>原文件名 → 新文件名</th>
                  <th>目标位置</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {r.viewPlan.items.map((item, idx) => {
                  const bad = item.conflicts.length > 0;
                  const cls = 'rename-row' + (bad ? (item.willSkip ? ' skipped' : ' conflict') : '');
                  const status = bad ? (item.willSkip ? 'skip' : 'conflict') : 'ok';
                  return (
                    <tr
                      key={item.id + '-' + idx}
                      className={cls}
                      data-rename-row="1"
                      data-source={item.source}
                      data-new-name={item.newName}
                      data-target={item.target}
                      data-rel={item.rel}
                      data-status={status}
                      data-will-skip={item.willSkip ? 'true' : 'false'}
                    >
                      <td className="rename-index">{idx + 1}</td>
                      <td>
                        <div className="rename-orig" title={item.source}>
                          {item.sourceName}
                        </div>
                        <div className="rename-arrow">
                          {'→ '}
                          <span className="rename-new" data-rename-preview-name="1">
                            {item.newName}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="rename-rel" data-rename-preview-rel="1">
                          {item.rel}
                        </div>
                        <div className="rename-abs" title={item.target}>
                          {item.sourceRel !== item.rel ? '源：' + item.sourceRel : item.target}
                        </div>
                      </td>
                      <td>
                        {!bad ? (
                          <span className="rename-ok" data-conflict-empty="1">
                            ✓ 可执行
                          </span>
                        ) : (
                          item.conflicts.map((c, ci) => (
                            <span
                              key={ci}
                              className={'rename-conflict' + (item.willSkip ? ' skipped' : '')}
                              data-conflict={c.code}
                              data-conflict-code={c.code}
                              title={c.message}
                            >
                              {c.message}
                            </span>
                          ))
                        )}
                        {bad && item.willSkip ? <span className="rename-skip-tag">将跳过</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {r.files.length > 0 && !r.viewPlan && !r.planError ? (
          <div className="rename-empty rename-empty-big">正在计算预览…</div>
        ) : null}
        {!r.files.length ? (
          <div className="rename-empty rename-empty-big" data-rename-empty="1">
            还没有添加文件。点击左侧「添加文件…」或「添加文件夹…」开始；默认复制为新文件，不会改动源文件。
          </div>
        ) : null}
        <div className="transcoder-tips rename-tips">
          <p>
            默认「复制为新文件」：源文件保持不动、内容不变；目标已存在时阻止执行，绝不覆盖。需要原地改名时再选「直接重命名源文件」。
          </p>
          <p>
            预览随规则实时刷新；真正执行前主进程会再次预检，若期间出现同名或已存在目标，会阻止执行或按「跳过冲突项」跳过并列明原因。
          </p>
          <p>
            「添加文件夹…」会递归读取子目录（自然序）并保留相对目录结构；序号 = 起始值 + 当前列表顺序 × 步长，从 0
            开始。
          </p>
          <p>
            Maya 点号序列固定输出 base.0001.ext（位数可调）；查找替换/大小写/前后缀作用于
            base，扩展名最后按「扩展名规范化」处理。
          </p>
        </div>
      </section>

      {r.confirmOpen && r.mode === 'rename' ? (
        <div
          className="rename-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !r.busy) r.closeConfirm();
          }}
        >
          <div
            className="rename-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-confirm-title"
            data-rename-confirm-dialog="1"
          >
            <h3 id="rename-confirm-title">确认直接重命名源文件？</h3>
            <p>
              即将<b>直接重命名 {r.willRun} 项源文件</b>。此操作会修改磁盘上的源文件名，
              <b className="rename-danger-text">不会保留原文件，且不可撤销</b>；本工具不备份、不进入回收站。
            </p>
            <p className="rename-muted">
              目标位置已存在的文件不会被覆盖（预览后被创建的会失败并逐项列明）；跨磁盘会报错，不会自动复制或删除。
            </p>
            {r.runItems.length ? (
              <ul className="rename-modal-list">
                {r.runItems.slice(0, 6).map((item, idx) => (
                  <li key={item.id + '-' + idx}>
                    <span className="rename-orig">{item.sourceName}</span>
                    {' → '}
                    <span className="rename-new">{item.newName}</span>
                  </li>
                ))}
                {r.runItems.length > 6 ? <li className="muted">…还有 {r.runItems.length - 6} 项</li> : null}
              </ul>
            ) : null}
            <div className="rename-modal-actions">
              <button
                type="button"
                className="mini-btn"
                data-rename-confirm-cancel="1"
                onClick={r.closeConfirm}
                disabled={r.busy}
              >
                取消
              </button>
              <button
                type="button"
                className="primary-btn rename-danger-btn"
                data-rename-confirm-ok="1"
                onClick={() => {
                  void r.execute(true);
                }}
                disabled={r.busy}
              >
                {r.busy ? '正在重命名…' : '确认直接重命名（' + r.willRun + ' 项）'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
