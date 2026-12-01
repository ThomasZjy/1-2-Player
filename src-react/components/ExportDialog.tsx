import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppSettings, Project } from '../types';
import { Compositor } from '../lib/compositor';
import { cropSize, timelineDuration } from '../lib/timeline';
import { buildReviewPlan } from '../lib/reviewSequence';
import { exportTimeline } from '../lib/exporter';
import type { ExportValidation } from '../lib/exporter';
import { translatePhrase, useT } from '../lib/i18n';
import { useEditorStore } from '../store/editorStore';
const tx = translatePhrase;

interface Props {
  project: Project;
  compositor: Compositor;
  onClose: () => void;
}

export default function ExportDialog({ project, compositor, onClose }: Props) {
  useT();
  const tx = translatePhrase;
  const setPlaying = useEditorStore((state) => state.setPlaying);
  const selectedClipId = useEditorStore((state) => state.selectedClipId);
  const selectedClip = project.tracks.flatMap((track) => track.clips).find((clip) => clip.id === selectedClipId) || null;
  const total = Math.max(1, timelineDuration(project.tracks));
  const reviewTotal = project.reviewSequence?.length ? buildReviewPlan(project, false).duration : 0;
  const initialStart = project.exportRange ? project.exportRange.start + 1 : 1;
  const initialEnd = project.exportRange ? project.exportRange.end : total;
  const [format, setFormat] = useState<'mov' | 'mp4' | 'prores' | 'dnxhr' | 'png' | 'exr' | 'tiff'>('mov');
  const [proresProfile, setProresProfile] = useState('hq');
  const [burnIn, setBurnIn] = useState<'none' | 'frame' | 'timecode'>('none');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [includeAnnotations, setIncludeAnnotations] = useState(true);
  const [pngAlpha, setPngAlpha] = useState(false);
  const [pngDepth, setPngDepth] = useState<8 | 16>(8);
  const [pngColorSpace, setPngColorSpace] = useState<'srgb' | 'linear'>('srgb');
  const [start, setStart] = useState(initialStart);
  const [end, setEnd] = useState(initialEnd);
  const [outputPath, setOutputPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('准备导出');
  const [error, setError] = useState('');
  const [donePath, setDonePath] = useState('');
  const [validation, setValidation] = useState<ExportValidation | null>(null);
  const [detailedLog, setDetailedLog] = useState('');
  const [logPath, setLogPath] = useState('');
  const [showLog, setShowLog] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [crf, setCrf] = useState(18);
  const [preset, setPreset] = useState('medium');
  const [nvenc, setNvenc] = useState<boolean | null>(null);
  const [pipeline, setPipeline] = useState<'auto' | 'webcodecs' | 'jpeg'>('auto');
  const cancelRef = useRef({ cancelled: false });
  const crop = useMemo(() => cropSize(project), [project]);
  const movName = project.name.replace(/[\\/:*?"<>|]/g, '_') + (format === 'mp4' ? '.mp4' : format === 'dnxhr' ? '.mxf' : '.mov');

  useEffect(() => {
    let active = true;
    const loadDefault = async () => {
      try {
        const sequence = format === 'png' || format === 'exr' || format === 'tiff';
        const path = !sequence
          ? await window.api?.defaultMovPath(movName)
          : await window.api?.defaultPngDir();
        if (active && path) setOutputPath((current) => current || path);
      } catch {
        // Ignore default path failure; user can still browse.
      }
    };
    void loadDefault();
    return () => { active = false; };
  }, [format, movName]);

  useEffect(() => {
    window.api?.getSettings().then((loaded) => {
      setSettings(loaded as AppSettings);
      if (loaded.export.codec === 'prores') setFormat('prores');
      if (loaded.export.proresProfile) setProresProfile(loaded.export.proresProfile);
      if (loaded.export.burnIn === 'frame' || loaded.export.burnIn === 'timecode') setBurnIn(loaded.export.burnIn);
      setIncludeAnnotations(loaded.export.includeAnnotations !== false);
      setPngAlpha(!!loaded.export.pngAlpha);
      setPngDepth(loaded.export.pngDepth === 16 ? 16 : 8);
      setPngColorSpace(loaded.export.pngColorSpace === 'linear' ? 'linear' : 'srgb');
      setCrf(typeof loaded.export.movCrf === 'number' ? loaded.export.movCrf : 18);
      setPreset(loaded.export.movPreset || 'medium');
      setPipeline(loaded.export.pipeline === 'webcodecs' || loaded.export.pipeline === 'jpeg' ? loaded.export.pipeline : 'auto');
      compositor.setMemoryLimitMB((loaded as AppSettings).performance.memoryCacheMB);
      compositor.setBackground((loaded as AppSettings).export.background);
    }).catch(() => undefined);
    window.api?.getAppInfo().then((info) => {
      const caps = info?.capabilities;
      setNvenc(typeof info?.nvenc === 'boolean' ? info.nvenc : !!caps?.h264_nvenc);
    }).catch(() => setNvenc(false));
  }, [compositor]);

  // 导出面板的质量选项与设置面板共用 settings.export.movCrf / movPreset（立即写盘，下次打开仍生效）。
  const saveQuality = (next: { crf?: number; preset?: string; pipeline?: 'auto' | 'webcodecs' | 'jpeg' }) => {
    const patch: Record<string, number | string> = {};
    if (typeof next.crf === 'number') patch.movCrf = Math.max(0, Math.min(51, Math.round(next.crf)));
    if (next.preset) patch.movPreset = next.preset;
    if (next.pipeline) patch.pipeline = next.pipeline;
    void window.api?.updateSettings({ export: patch }).catch(() => undefined);
  };

  const choosePath = async () => {
    if (format !== 'png') {
      const selected = await window.api?.chooseMovPath(movName);
      if (selected) setOutputPath(selected);
    } else {
      const selected = await window.api?.chooseDir();
      if (selected) setOutputPath(selected);
    }
  };

  const startExport = async () => {
    let target = outputPath;
    if (!target && (format === 'png' || format === 'exr' || format === 'tiff')) {
      target = (await window.api?.defaultPngDir()) || '';
      if (target) setOutputPath(target);
    }
    if (!target) {
      setError('请先选择输出路径');
      return;
    }
    const from = Math.max(0, Math.min(total - 1, Math.round(start) - 1));
    const to = Math.max(from + 1, Math.min(total, Math.round(end)));
    setBusy(true);
    setError('');
    setDonePath('');
    setValidation(null);
    setDetailedLog('');
    setShowLog(false);
    setError('');
    setPlaying(false);
    cancelRef.current = { cancelled: false };
    try {
      const result = await exportTimeline(compositor, {
        project,
        startFrame: from,
        endFrame: to,
        format,
        outputPath: target,
        crf,
        preset,
        proresProfile,
        burnIn,
        includeAudio,
        includeAnnotations,
        pipeline,
        pngNaming: settings?.export.pngNaming,
        pngAlpha,
        pngDepth,
        pngColorSpace,
        masterVolume: useEditorStore.getState().masterVolume,
        muted: useEditorStore.getState().muted,
        signal: cancelRef.current,
        onProgress: (current, all, message) => {
          setProgress(all ? current / all * 100 : 0);
          setStatus(message);
        },
      });
      setProgress(100);
      setStatus('导出完成');
      setDonePath(result.outputPath);
      setValidation(result.validation || null);
      const log = await window.api?.getRecentLog().catch(() => null);
      if (log) {
        setDetailedLog(log.text);
        setLogPath(log.path);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus('导出失败');
      const log = await window.api?.getRecentLog().catch(() => null);
      if (log) {
        setDetailedLog(log.text);
        setLogPath(log.path);
      }
      setShowLog(true);
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    cancelRef.current.cancelled = true;
    setStatus('正在取消…');
  };

  return (
    <div className="modal-overlay">
      <div className="modal export-modal">
        <header className="modal-header">
          <div>{tx('导出')}</div>
          <button className="icon-close" onClick={onClose}>×</button>
        </header>
        <div className="modal-body">
          <div className="form-grid">
            <label>{tx('格式')}</label>
            <select value={format} onChange={(event) => { const next = event.target.value as 'mov' | 'mp4' | 'prores' | 'dnxhr' | 'png' | 'exr' | 'tiff'; setFormat(next); setOutputPath(''); const sequence = next === 'png' || next === 'exr' || next === 'tiff'; const request = sequence ? window.api?.defaultPngDir() : window.api?.defaultMovPath(project.name.replace(/[\\/:*?"<>|]/g, '_') + (next === 'mp4' ? '.mp4' : next === 'dnxhr' ? '.mxf' : '.mov')); if (request) void request.then((p) => { if (p) setOutputPath(p); }); }}>
              <option value="mov">{tx("H.264 MOV")}</option>
              <option value="mp4">{tx("H.264 MP4")}</option>
              <option value="prores">{tx("ProRes MOV")}</option>
              <option value="dnxhr">{tx("DNxHR HQX MXF")}</option>
              <option value="png">{tx("PNG 序列")}</option>
              <option value="exr">{tx("EXR 序列（16-bit 浮点）")}</option>
              <option value="tiff">{tx("TIFF 序列（16-bit）")}</option>
            </select>
            {format === 'prores' && (
              <>
                <label>{tx('ProRes 档位')}</label>
                <select value={proresProfile} onChange={(event) => setProresProfile(event.target.value)}>
                  <option value="proxy">{tx('Proxy（最小）')}</option>
                  <option value="lt">LT</option>
                  <option value="standard">Standard</option>
                  <option value="hq">HQ</option>
                  <option value="4444">{tx('4444（带 alpha 通道编码）')}</option>
                </select>
              </>
            )}
            <label>{tx('画笔标注')}</label>
            <label className="check-row">
              <input type="checkbox" data-include-annotations checked={includeAnnotations} onChange={(event) => setIncludeAnnotations(event.target.checked)} />
              <span>{tx('导出时保留画笔标注')}</span>
            </label>
            {(format === 'png' || format === 'exr' || format === 'tiff') && (
              <>
                <label>{tx('透明背景')}</label>
                <label className="check-row">
                  <input type="checkbox" data-png-alpha checked={pngAlpha} onChange={(event) => setPngAlpha(event.target.checked)} />
                  <span>{tx('保留 Alpha 通道')}</span>
                </label>
                <label>{tx('色深')}</label>
                <select data-png-depth value={pngDepth} onChange={(event) => setPngDepth(event.target.value === '16' ? 16 : 8)}>
                  <option value={8}>{tx('8 位 / 通道')}</option>
                  <option value={16}>{tx('16 位 / 通道')}</option>
                </select>
                <label>{tx('色彩空间')}</label>
                <select data-png-color value={pngColorSpace} onChange={(event) => setPngColorSpace(event.target.value === 'linear' ? 'linear' : 'srgb')}>
                  <option value="srgb">{tx('sRGB')}</option>
                  <option value="linear">{tx('线性 sRGB（转换像素）')}</option>
                </select>
                <span className="muted small form-span">{tx('16 位由 8 位画布上采样；线性模式会逐通道转换并写入 gAMA 标记。')}</span>
              </>
            )}
            {format !== 'png' && (
              <>
                <label>{tx('烧录')}</label>
                <div className="seg burn-seg">
                  {([['none', tx('不烧录')], ['frame', tx('帧号')], ['timecode', tx('时间码')]] as const).map(([value, label]) => (
                    <button key={value} type="button" className={burnIn === value ? 'active' : ''} data-burn={value} onClick={() => setBurnIn(value)}>{label}</button>
                  ))}
                </div>
                <label>{tx('音频')}</label>
                <label className="check-row">
                  <input type="checkbox" checked={includeAudio} onChange={(event) => setIncludeAudio(event.target.checked)} />
                  <span>{tx('包含音频轨')}</span>
                </label>
              </>
            )}
            {(format === 'mov' || format === 'mp4') && (
              <>
                <label>{tx('质量（CRF）')}</label>
                <div className="inline">
                  <input
                    type="number"
                    min={0}
                    max={51}
                    step={1}
                    data-mov-crf
                    value={crf}
                    onChange={(event) => {
                      const next = Math.max(0, Math.min(51, Math.round(Number(event.target.value) || 0)));
                      setCrf(next);
                      saveQuality({ crf: next });
                    }}
                  />
                  <span className="muted small">{tx('0–51，越小越清晰、文件越大；18 约为视觉无损。')}</span>
                </div>
                <label>{tx('编码速度')}</label>
                <div className="inline">
                  <select
                    data-mov-preset
                    value={preset}
                    onChange={(event) => {
                      setPreset(event.target.value);
                      saveQuality({ preset: event.target.value });
                    }}
                  >
                    {['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'].map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                  <span className="muted small">{tx('GPU 编码时按质量档映射；回退 CPU 时用此预设。')}</span>
                </div>
                <details className="export-advanced">
                  <summary>{tx('高级设置（编码器 / 编码管线）')}</summary>
                  <div className="advanced-body">
                    <label>{tx('编码器')}</label>
                    <div className="muted" data-encoder={nvenc ? 'nvenc' : nvenc === false ? 'cpu' : 'detect'}>
                      {nvenc === null ? tx('检测中…') : nvenc ? tx('GPU · NVENC（失败自动回退 libx264）') : tx('CPU · libx264')}
                    </div>
                    <label>{tx('编码管线')}</label>
                    <div className="inline">
                      <select
                        data-mov-pipeline
                        value={pipeline}
                        onChange={(event) => {
                          const next = event.target.value === 'webcodecs' || event.target.value === 'jpeg' ? event.target.value : 'auto';
                          setPipeline(next);
                          saveQuality({ pipeline: next });
                        }}
                      >
                        <option value="auto">{tx('自动（WebCodecs 硬编，失败回退）')}</option>
                        <option value="webcodecs">{tx('WebCodecs 硬编（强制）')}</option>
                        <option value="jpeg">{tx('经典逐帧 JPEG')}</option>
                      </select>
                      <span className="muted small">{tx('WebCodecs 直出 H.264 码流，2K 三轨工程通常快 10–20 倍。')}</span>
                    </div>
                  </div>
                </details>
              </>
            )}
            <label>{tx('范围（1-based）')}</label>
            <div className="inline">
              {reviewTotal > 0 ? (
                <>
                  <span className="muted">{tx(`整条审片序列 · ${reviewTotal} 帧（起止范围不适用于序列导出）`)}</span>
                </>
              ) : (
                <>
                  <input type="number" min={1} max={total} value={start} onChange={(event) => setStart(Number(event.target.value) || 1)} />
                  <span className="muted">–</span>
                  <input type="number" min={1} max={total} value={end} onChange={(event) => setEnd(Number(event.target.value) || total)} />
                  <span className="muted small">{tx(`共 ${Math.max(0, end - start + 1)} 帧`)}</span>
                  <button
                    className="mini-btn"
                    disabled={!selectedClip}
                    title={tx(selectedClip ? '使用当前选中片段的范围' : '先在时间线选中一个片段')}
                    onClick={() => {
                      if (!selectedClip) return;
                      setStart(selectedClip.start + 1);
                      setEnd(selectedClip.start + selectedClip.duration);
                    }}
                  >
                    {tx('选中片段')}
                  </button>
                </>
              )}
            </div>
            <label>{tx('输出尺寸')}</label>
            <div className="muted">{crop.width}×{crop.height}{tx("（已应用全局 Crop）")}</div>
            <label>{tx('输出路径')}</label>
            <div className="inline">
              <input
                className="text-input"
                value={outputPath}
                onChange={(event) => setOutputPath(event.target.value)}
                placeholder={tx((format === 'png' || format === 'exr' || format === 'tiff') ? '选择或输入序列输出目录' : format === 'mp4' ? '选择或输入 .mp4 路径' : format === 'dnxhr' ? '选择或输入 .mxf 路径' : '选择或输入 .mov 路径')}
              />
              <button className="mini-btn" onClick={() => void choosePath()}>{tx('浏览…')}</button>
            </div>
          </div>
          <div className="progress-track"><div style={{ width: `${progress}%` }} /></div>
          <div className="muted small">{tx(status)}</div>
          <div className="export-log-actions">
            <button className="mini-btn" onClick={() => setShowLog((current) => !current)}>
              {tx(showLog ? '收起详细日志' : '查看详细日志')}
            </button>
            <button className="mini-btn" onClick={() => void window.api?.openLog()}>{tx("打开日志文件")}</button>
            <button
              className="mini-btn"
              onClick={() => {
                const text = [error, detailedLog].filter(Boolean).join('\n\n');
                void navigator.clipboard.writeText(text);
              }}
            >
              {tx("复制错误与日志")}
            </button>
            {logPath && <span className="muted small ellipsis">{logPath}</span>}
          </div>
          {showLog && (
            <pre className="export-log">{detailedLog || tx('暂无日志；请先复现一次导出。')}</pre>
          )}
          {error && <div className="error-line" style={{ whiteSpace: 'pre-wrap' }}>{tx(error)}</div>}
          {donePath && (
            <div className="success-line">
              {tx("已导出：")}{donePath}
              <button className="mini-btn" onClick={() => format !== 'png' ? window.api?.showItemInFolder(donePath) : window.api?.openPath(donePath)}>{tx("打开")}</button>
            </div>
          )}
          {validation && (
            <div className={`export-validation ${validation.ok ? 'ok' : 'bad'}`}>
              <b>{tx(validation.ok ? '音视频检查通过' : '音视频检查未通过')}</b>
              <span>{tx('视频流：')}{validation.hasVideo ? tx('有') : tx('无')} · {validation.videoFrames} / {validation.expectedFrames} {tx('帧')}</span>
              <span>{tx('音频流：')}{validation.hasAudio ? `${validation.audioCodec || 'Audio'} ${validation.sampleRate ? validation.sampleRate + 'Hz' : ''} ${validation.channels || ''}` : tx('缺失')}</span>
              <span>视频 {validation.videoSeconds.toFixed(3)}s · 音频 {validation.audioSeconds.toFixed(3)}s · {tx('差值')} {validation.deltaSeconds.toFixed(3)}s</span>
              <span className="muted small">{validation.message}</span>
            </div>
          )}
        </div>
        <footer className="modal-footer">
          {busy && <button className="mini-btn danger" onClick={cancel}>{tx('取消导出')}</button>}
          <button className="mini-btn" onClick={onClose}>{tx('关闭')}</button>
          <button className="primary-btn" disabled={busy} onClick={() => void startExport()}>
            {busy ? tx('导出中…') : tx('开始导出')}
          </button>
        </footer>
      </div>
    </div>
  );
}
