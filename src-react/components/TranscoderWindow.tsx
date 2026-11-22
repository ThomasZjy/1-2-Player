import { useEffect, useMemo, useRef, useState } from 'react';

type Kind = 'video' | 'audio' | 'images';
type Format = 'mp4' | 'mov' | 'mkv' | 'webm' | 'avi' | 'wav' | 'mp3' | 'm4a' | 'flac';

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
  const [remux, setRemux] = useState(false);
  const [fps, setFps] = useState(24);
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [percent, setPercent] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const startedRef = useRef(0);

  const formats = kind === 'audio' ? AUDIO_FORMATS : VIDEO_FORMATS;

  useEffect(() => {
    const offProgress = window.api?.on('p1:transcode-progress', (data) => {
      const info = data as { percent?: number; jobId?: string };
      if (info && typeof info.percent === 'number') setPercent(info.percent);
    });
    const offDone = window.api?.on('p1:transcode-done', (data) => {
      const info = data as { ok?: boolean; output?: string; message?: string; cancelled?: boolean; size?: number };
      setBusy(false);
      setJobId(null);
      if (info?.cancelled) { setMessage('已取消'); setPercent(0); return; }
      if (info?.ok) {
        setPercent(100);
        setMessage('转换完成：' + (info.output || ''));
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

  const defaultFormat = (next: Kind): Format => next === 'audio' ? 'wav' : 'mp4';
  const changeKind = (next: Kind) => {
    setKind(next);
    setFormat(defaultFormat(next));
    setRemux(false);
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
    const picked = await window.api?.p1.pickTranscodeSource(kind);
    applySource(picked || null);
  };

  const pickOutput = async () => {
    const picked = await window.api?.p1.pickTranscodeOutput({ defaultPath: output });
    if (picked) setOutput(picked);
  };

  const start = async () => {
    if (!source || busy) return;
    setBusy(true); setPercent(0); setError(''); setMessage('正在启动…');
    startedRef.current = Date.now(); setElapsed(0);
    try {
      const result = await window.api?.p1.startTranscode({ kind, source, format, remux, fps, output });
      if (result?.jobId) setJobId(result.jobId);
      if (result?.output) setOutput(result.output);
      setMessage('转换中…');
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const cancel = async () => {
    if (jobId) await window.api?.p1.cancelTranscode(jobId);
  };

  const codecHint = useMemo(() => {
    if (kind === 'images') return '图片序列按文件名排序，默认 24 fps，使用 NVENC（不支持时自动回退 libx264）。';
    if (kind === 'audio') return '只提取音频流；不支持编码的源会给出 FFmpeg 错误。';
    if (remux) return '流复制：只换容器，不重编码，最快；仅适合编码兼容的源。';
    if (format === 'webm') return 'WebM 使用 VP9 + Opus 软件编码。';
    return 'H.264 优先 NVENC，失败自动回退 libx264；音频 AAC 192k。';
  }, [kind, remux, format]);

  return (
    <div className="transcoder-root">
      <header className="transcoder-head">
        <div>
          <strong>格式转换</strong>
          <span className="muted small">内置 FFmpeg · 视频 / 音频 / 图片序列</span>
        </div>
        <button className="mini-btn" onClick={() => window.close()}>关闭</button>
      </header>
      <main className="transcoder-body">
        <section className="transcoder-panel">
          <div className="transcoder-tabs">
            {(['video', 'audio', 'images'] as Kind[]).map((item) => (
              <button key={item} className={`seg${kind === item ? ' active' : ''}`} onClick={() => changeKind(item)}>
                {item === 'video' ? '视频' : item === 'audio' ? '音频' : '图片序列'}
              </button>
            ))}
          </div>
          <label className="transcoder-field">
            <span>{kind === 'images' ? '图片文件夹' : '源文件'}</span>
            <div className="inline">
              <input className="text-input" value={source} readOnly placeholder={kind === 'images' ? '选择包含图片的文件夹' : '选择视频或音频文件'} />
              <button className="mini-btn" onClick={pickSource} disabled={busy}>浏览…</button>
            </div>
          </label>
          <label className="transcoder-field">
            <span>输出格式</span>
            <select value={format} onChange={(event) => setFormat(event.target.value as Format)} disabled={busy}>
              {formats.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          {kind !== 'images' && (
            <label className="transcoder-check">
              <input type="checkbox" checked={remux} onChange={(event) => setRemux(event.target.checked)} disabled={busy || format === 'webm'} />
              流复制（Remux，不重编码）
            </label>
          )}
          {kind === 'images' && (
            <label className="transcoder-field">
              <span>帧率</span>
              <input type="number" min={1} max={120} value={fps} onChange={(event) => setFps(Math.max(1, Math.min(120, Number(event.target.value) || 24)))} disabled={busy} />
            </label>
          )}
          <label className="transcoder-field">
            <span>输出文件</span>
            <div className="inline">
              <input className="text-input" value={output} onChange={(event) => setOutput(event.target.value)} disabled={busy} />
              <button className="mini-btn" onClick={pickOutput} disabled={busy}>另存…</button>
            </div>
          </label>
          <div className="transcoder-hint">{codecHint}</div>
          <div className="transcoder-actions">
            {busy ? <button className="mini-btn" onClick={cancel}>取消</button> : null}
            <button className="primary-btn" onClick={start} disabled={!source || busy}>{busy ? '转换中…' : '开始转换'}</button>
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
            <p>流复制只换容器，不重编码；不兼容时会直接报 FFmpeg 错误。</p>
          </div>
        </section>
      </main>
    </div>
  );
}
