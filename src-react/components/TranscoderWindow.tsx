import { useEffect, useMemo, useRef, useState } from 'react';
import type { TranscodePlan } from '../types';

type Kind = 'video' | 'audio' | 'images' | 'image';
type Format =
  | 'mp4' | 'mov' | 'mkv' | 'webm' | 'avi'
  | 'wav' | 'mp3' | 'm4a' | 'flac'
  | 'png' | 'jpg' | 'webp' | 'tiff' | 'bmp' | 'tga';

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

  const formats = kind === 'audio' ? AUDIO_FORMATS : kind === 'image' ? IMAGE_FORMATS : VIDEO_FORMATS;

  useEffect(() => {
    const offProgress = window.api?.on('p1:transcode-progress', (data) => {
      const info = data as { percent?: number; jobId?: string; name?: string };
      if (info && typeof info.percent === 'number') setPercent(info.percent);
      if (info?.name) setMessage(`正在转换：${info.name}`);
    });
    const offDone = window.api?.on('p1:transcode-done', (data) => {
      const info = data as { ok?: boolean; output?: string; message?: string; cancelled?: boolean; size?: number };
      setBusy(false);
      setJobId(null);
      if (info?.cancelled) { setMessage('已取消'); setPercent(0); return; }
      if (info?.ok) {
        setPercent(100);
        setMessage(info.message || ('转换完成：' + (info.output || '')));
        setError('');
        if (info.output) setOutput(info.output);
      } else {
        setError(info?.message || '转换失败');
      }
    });
    return () => { offProgress?.(); offDone?.(); };
  }, []);

  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setElapsed((Date.now() - startedRef.current) / 1000), 500);
    return () => window.clearInterval(timer);
  }, [busy]);

  // 源文件/格式/处理方式变化后，让主进程探测一次并给出「直通还是重编码」的规划。
  useEffect(() => {
    if (kind !== 'video' || !source) { setPlan(null); setPlanError(''); return; }
    let alive = true;
    const timer = window.setTimeout(() => {
      const request = window.api?.p1.transcodePlan({ kind, source, format, mode });
      if (!request) return;
      request
        .then((next) => { if (!alive) return; setPlan(next); setPlanError(''); })
        .catch((err) => { if (!alive) return; setPlan(null); setPlanError(readableError(err)); });
    }, 200);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [kind, source, format, mode]);

  const defaultFormat = (next: Kind): Format => next === 'audio' ? 'wav' : next === 'image' ? 'png' : 'mp4';
  const changeKind = (next: Kind) => {
    setKind(next);
    setFormat(defaultFormat(next));
    setMode('auto');
    setPlan(null);
    setPlanError('');
    setMessage(''); setError(''); setPercent(0);
  };

  const applySource = (picked: string | null) => {
    if (!picked) return;
    setSource(picked);
    const ext = kind === 'audio' ? defaultFormat(kind) : format;
    setOutput(kind === 'images' ? `${picked.replace(/[\\/]$/, '')}\\output.${ext}` : `${withoutExt(picked)}.${ext}`);
    setMessage(''); setError('');
  };

  const pickSource = async () => {
    if (kind === 'image') {
      const picked = await window.api?.p1.pickTranscodeImages();
      if (!picked || !picked.length) return;
      setFiles(picked);
      if (!outputDir) setOutputDir(String(picked[0]).replace(/[\\/][^\\/]+$/, ''));
      setMessage(''); setError(''); setPercent(0);
      return;
    }
    const picked = await window.api?.p1.pickTranscodeSource(kind);
    applySource(picked || null);
  };

  const pickOutput = async () => {
    const picked = await window.api?.p1.pickTranscodeOutput({ defaultPath: output });
    if (picked) setOutput(picked);
  };

  const pickOutputDir = async () => {
    const picked = await window.api?.p1.pickTranscodeFolder({ defaultPath: outputDir });
    if (picked) setOutputDir(picked);
  };

  const start = async () => {
    if (busy) return;
    if (kind === 'image' && !files.length) return;
    if (kind !== 'image' && !source) return;
    setBusy(true); setPercent(0); setError(''); setMessage('正在启动…');
    startedRef.current = Date.now(); setElapsed(0);
    try {
      if (kind === 'image') {
        const result = await window.api?.p1.startImageConvert({ files, format, quality, outputDir });
        if (result?.jobId) setJobId(result.jobId);
        setMessage(files.length === 1 ? '转换中…' : `转换中…（共 ${files.length} 张）`);
        return;
      }
      const result = await window.api?.p1.startTranscode({ kind, source, format, mode, fps, output });
      if (result?.jobId) setJobId(result.jobId);
      if (result?.output) setOutput(result.output);
      setMessage('转换中…');
    } catch (err) {
      setBusy(false);
      setError(readableError(err));
    }
  };

  const cancel = async () => {
    if (jobId) await window.api?.p1.cancelTranscode(jobId);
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
  const sourceValue = kind === 'image' ? (files.length === 1 ? files[0] : files.length ? `已选择 ${files.length} 张图片` : '') : source;

  return (
    <div className="transcoder-root">
      <header className="transcoder-head">
        <div>
          <strong>格式转换</strong>
          <span className="muted small">内置 FFmpeg · 视频 / 音频 / 图片序列 / 图片格式</span>
        </div>
        <button className="mini-btn" onClick={() => window.close()}>关闭</button>
      </header>
      <main className="transcoder-body">
        <section className="transcoder-panel">
          <div className="transcoder-tabs">
            {(['video', 'audio', 'images', 'image'] as Kind[]).map((item) => (
              <button key={item} className={`seg${kind === item ? ' active' : ''}`} onClick={() => changeKind(item)}>
                {item === 'video' ? '视频' : item === 'audio' ? '音频' : item === 'images' ? '图片序列' : '图片格式'}
              </button>
            ))}
          </div>
          <label className="transcoder-field">
            <span>{sourceLabel}</span>
            <div className="inline">
              <input
                className="text-input"
                value={sourceValue}
                readOnly
                placeholder={kind === 'images' ? '选择包含图片的文件夹' : kind === 'image' ? '选择一张或多张图片' : '选择视频或音频文件'}
              />
              <button className="mini-btn" onClick={pickSource} disabled={busy}>浏览…</button>
            </div>
          </label>
          {kind === 'image' && files.length > 0 && (
            <div className="transcoder-plan" data-image-count={files.length}>
              {files.length === 1 ? `将转换：${baseName(files[0])}` : `将转换 ${files.length} 张：${files.slice(0, 3).map(baseName).join('、')}${files.length > 3 ? ' …' : ''}`}
            </div>
          )}
          <label className="transcoder-field">
            <span>输出格式</span>
            <select value={format} onChange={(event) => setFormat(event.target.value as Format)} disabled={busy}>
              {formats.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          {kind === 'video' && (
            <label className="transcoder-field">
              <span>处理方式</span>
              <select value={mode} onChange={(event) => setMode(event.target.value as 'auto' | 'copy' | 'encode')} disabled={busy}>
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
              <input type="number" min={1} max={120} value={fps} onChange={(event) => setFps(Math.max(1, Math.min(120, Number(event.target.value) || 24)))} disabled={busy} />
            </label>
          )}
          {kind === 'image' && (format === 'jpg' || format === 'webp') && (
            <label className="transcoder-field">
              <span>质量</span>
              <div className="inline">
                <input type="range" min={1} max={100} value={quality} onChange={(event) => setQuality(Math.max(1, Math.min(100, Number(event.target.value) || 92)))} disabled={busy} />
                <span className="muted small">{quality}</span>
              </div>
            </label>
          )}
          {kind === 'image' ? (
            <label className="transcoder-field">
              <span>输出文件夹</span>
              <div className="inline">
                <input className="text-input" value={outputDir} onChange={(event) => setOutputDir(event.target.value)} disabled={busy} placeholder="默认与源图同目录" />
                <button className="mini-btn" onClick={pickOutputDir} disabled={busy}>选择…</button>
              </div>
            </label>
          ) : (
            <label className="transcoder-field">
              <span>输出文件</span>
              <div className="inline">
                <input className="text-input" value={output} onChange={(event) => setOutput(event.target.value)} disabled={busy} />
                <button className="mini-btn" onClick={pickOutput} disabled={busy}>另存…</button>
              </div>
            </label>
          )}
          <div className="transcoder-hint">{codecHint}</div>
          <div className="transcoder-actions">
            {busy ? <button className="mini-btn" onClick={cancel}>取消</button> : null}
            <button className="primary-btn" onClick={start} disabled={(kind === 'image' ? !files.length : !source) || busy}>
              {busy ? '转换中…' : kind === 'image' ? '开始转换图片' : '开始转换'}
            </button>
          </div>
        </section>
        <section className="transcoder-panel">
          <div className="transcoder-preview-head">
            <span>进度</span>
            <span className="muted small">{busy ? `${percent.toFixed(1)}% · ${elapsed.toFixed(1)}s` : percent > 0 ? '完成' : '待机'}</span>
          </div>
          <div className="transcoder-progress"><i style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} /></div>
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
    </div>
  );
}
