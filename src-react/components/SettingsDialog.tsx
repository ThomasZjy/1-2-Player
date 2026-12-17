import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppInfo, AppSettings, MayaBridgeStatus, MayaStatus, TimeDisplay } from '../types';
import { normalizeTimeDisplay } from '../../shared/timecode.js';
import { setLocale, translatePhrase, useT } from '../lib/i18n';
import { useEditorStore } from '../store/editorStore';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_DEFINITIONS,
  SHORTCUT_SCOPES,
  comboLabel,
  findShortcutConflict,
  listShortcutConflicts,
  normalizeCombo,
  shortcutsByScope,
  type ShortcutAction,
} from '../lib/shortcuts';
import { PRESET_OPTIONS, isPresetId } from '../lib/presets';
import { applyTheme } from '../lib/theme';
const tx = translatePhrase;

type Tab = 'load' | 'edit' | 'export' | 'maya' | 'perf' | 'keys' | 'project';

interface Props {
  initialTab?: Tab;
  mayaBridge?: MayaBridgeStatus;
  onClose: () => void;
  onSaved: (settings: AppSettings) => void;
  onNotify: (text: string, type?: 'ok' | 'error') => void;
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'load', label: '加载' },
  { id: 'edit', label: '剪辑' },
  { id: 'export', label: '导出' },
  { id: 'maya', label: 'Maya 同步' },
  { id: 'perf', label: '性能' },
  { id: 'keys', label: '快捷键' },
  { id: 'project', label: '工程 / 关于' },
];

function clampNumber(value: string, min: number, max: number, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

export default function SettingsDialog({ initialTab, mayaBridge, onClose, onSaved, onNotify }: Props) {
  const tr = useT();
  const [tab, setTab] = useState<Tab>(initialTab || 'load');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [cacheInfo, setCacheInfo] = useState<{
    base: string;
    entries: { key: string; path: string; size: number }[];
    total: number;
  } | null>(null);
  const [mayaStatus, setMayaStatus] = useState<MayaStatus>({ state: 'disconnected', message: 'Maya 未连接' });
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagPath, setDiagPath] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [capturing, setCapturing] = useState<ShortcutAction | null>(null);
  const [shortcutWarning, setShortcutWarning] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<{ ok: boolean; port: number; detail: string } | null>(null);
  const [bridgeDiag, setBridgeDiag] = useState<MayaBridgeStatus | undefined>(mayaBridge);
  const pendingZoom = useRef<number>(0);
  const zoomTimer = useRef<number>(0);
  const toast = (message: string) => {
    if (onNotify) onNotify(message);
    else setError(message);
  };

  useEffect(() => {
    Promise.all([window.api?.getSettings(), window.api?.getAppInfo(), window.api?.getMayaStatus()])
      .then(([loaded, appInfo, status]) => {
        if (loaded) setSettings(loaded as AppSettings);
        if (appInfo) setInfo(appInfo as AppInfo);
        if (status) setMayaStatus(status as MayaStatus);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    void window.api?.p1
      .cacheStats()
      .then(setCacheInfo)
      .catch(() => {});
  }, []);

  const mayaCommand = useMemo(() => {
    const dir = info?.mayaDir || 'D:\\dsh-bin\\playbacktool\\maya';
    const port = Number(settings?.maya.port) || 17890;
    return `import sys\nsys.path.append(r"${dir}")\nimport playbacktool_bridge\nplaybacktool_bridge.start(${port})`;
  }, [info, settings?.maya.port]);

  useEffect(() => {
    setBridgeDiag(mayaBridge);
  }, [mayaBridge]);

  const selfcheckCommand = useMemo(() => {
    const dir = info?.mayaDir || 'D:\\dsh-bin\\playbacktool\\maya';
    return `import sys\nsys.path.append(r"${dir}")\nimport p12_bridge\np12_bridge.selfcheck()`;
  }, [info]);

  const bridgeCommand = useMemo(() => {
    const dir = info?.mayaDir || 'D:\\dsh-bin\\playbacktool\\maya';
    return `import sys\nsys.path.append(r"${dir}")\nimport p12_bridge\np12_bridge.start()`;
  }, [info]);

  const formatBytes = (value: number) =>
    value >= 1024 * 1024 * 1024
      ? `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`
      : value >= 1024 * 1024
        ? `${(value / 1024 / 1024).toFixed(1)} MB`
        : value >= 1024
          ? `${Math.round(value / 1024)} KB`
          : `${value} B`;
  const clearCache = async (keys: string[]) => {
    const result = await window.api?.p1.clearCache(keys);
    if (result) setCacheInfo(result);
  };
  const patch = <K extends keyof AppSettings>(section: K, value: Partial<AppSettings[K]>) => {
    setSettings((current) =>
      current
        ? ({
            ...current,
            [section]: { ...(current[section] as object), ...(value as object) },
          } as AppSettings)
        : current,
    );
  };

  const save = async (testMaya = false) => {
    if (!settings) return;
    setSaving(true);
    setError('');
    try {
      const saved = (await window.api!.updateSettings(settings)) as AppSettings;
      setSettings(saved);
      onSaved(saved);
      onNotify(testMaya ? '设置已保存，正在测试 Maya 连接…' : '设置已保存', 'ok');
      if (testMaya) {
        setTesting(true);
        await window.api!.reconnectMaya();
        window.setTimeout(async () => {
          try {
            const status = (await window.api!.getMayaStatus()) as MayaStatus;
            setMayaStatus(status || { state: 'disconnected', message: 'Maya 未连接' });
            onNotify(
              status?.state === 'connected' ? 'Maya 已连接' : 'Maya 未连接：请检查 commandPort 与启动命令',
              status?.state === 'connected' ? 'ok' : 'error',
            );
          } finally {
            setTesting(false);
          }
        }, 700);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(mayaCommand);
      onNotify('Maya 启动命令已复制', 'ok');
    } catch {
      onNotify('复制失败，请手动选择文本复制', 'error');
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal settings-modal">
        <header className="modal-header">
          <div>{tr('settings.title')}</div>
          <button className="icon-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="settings-layout">
          <nav className="settings-nav">
            {TABS.map((item) => (
              <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}>
                {tr(`settings.tab.${item.id}`)}
              </button>
            ))}
          </nav>
          <div className="settings-content">
            {!settings && <p className="muted">{tx('正在读取设置…')}</p>}
            {settings && tab === 'load' && (
              <section>
                <h2>{tx('加载')}</h2>
                <p className="section-desc">{tx('控制导入时的默认值；自定义正则在导入弹窗里也能临时修改。')}</p>
                <Row label={tx('默认一拍几')} desc={tx('导入弹窗的初始持续帧数，会记住上次确认值。')}>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={settings.import.defaultHold}
                    onChange={(event) => patch('import', { defaultHold: clampNumber(event.target.value, 1, 999, 2) })}
                  />
                </Row>
                <Row
                  label={tx('单张图片默认持续')}
                  desc={tx('拖入单张静帧时占用的帧数（类似 Premiere 的静帧默认时长）；1 帧约等于 1/fps 秒。')}
                >
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={settings.import.singleImageHold ?? 48}
                    onChange={(event) =>
                      patch('import', { singleImageHold: clampNumber(event.target.value, 1, 9999, 48) })
                    }
                  />
                </Row>
                <Row label={tx('默认帧率')} desc={tx('默认 24；支持 23.976 / 29.97 分数帧率。')}>
                  <select
                    value={settings.import.fps}
                    onChange={(event) => patch('import', { fps: event.target.value })}
                  >
                    {['24', '25', '30', '23.976', '29.97', '60'].map((fps) => (
                      <option key={fps} value={fps}>
                        {fps}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row label={tx('自定义命名正则')} desc={tx('保存最近一次正则；导入弹窗仍可逐次修改帧号组与层号组。')}>
                  <input
                    className="wide-input"
                    spellCheck={false}
                    value={settings.import.customRegex ?? ''}
                    placeholder="^([A-Za-z]+)[-_]?(\\d+)$"
                    onChange={(event) => patch('import', { customRegex: event.target.value })}
                  />
                  <span className="muted small">{tx('帧号组')}</span>
                  <input
                    className="tiny-input"
                    type="number"
                    min={1}
                    value={settings.import.customFrameGroup ?? 2}
                    onChange={(event) =>
                      patch('import', { customFrameGroup: clampNumber(event.target.value, 1, 9, 2) })
                    }
                  />
                  <span className="muted small">{tx('层号组')}</span>
                  <input
                    className="tiny-input"
                    type="number"
                    min={0}
                    value={settings.import.customPrefixGroup ?? 1}
                    onChange={(event) =>
                      patch('import', { customPrefixGroup: clampNumber(event.target.value, 0, 9, 1) })
                    }
                  />
                </Row>
              </section>
            )}
            {settings && tab === 'edit' && (
              <section>
                <h2>{tx('剪辑')}</h2>
                <p className="section-desc">
                  {tx('默认 1 条视频轨，导入时自动找空轨/新增；支持单片段 Crop、关键帧与撤销/重做。')}
                </p>
                <Row label={tx('逐秒步长')} desc={tx('Shift+方向键与双击快进共用的秒数基数。')}>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={settings.playback.seekStepSeconds}
                    onChange={(event) =>
                      patch('playback', { seekStepSeconds: clampNumber(event.target.value, 1, 60, 1) })
                    }
                  />
                  <span className="muted small">{tx('秒')}</span>
                </Row>
                <Row label={tx('双击快进 / 后退')} desc={tx('双击画面左/右半区跳转的秒数。')}>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={settings.playback.doubleClickSeekSeconds}
                    onChange={(event) =>
                      patch('playback', { doubleClickSeekSeconds: clampNumber(event.target.value, 1, 120, 5) })
                    }
                  />
                  <span className="muted small">{tx('秒')}</span>
                </Row>
                <Row
                  label={tx('时间码显示')}
                  desc={tx('时间线刻度与标注提示的显示方式：帧数适合对帧，秒+帧贴合律表，时间码按时:分:秒:帧。')}
                >
                  <select
                    value={normalizeTimeDisplay(settings.ui.timeDisplay)}
                    onChange={(event) => patch('ui', { timeDisplay: event.target.value as TimeDisplay })}
                  >
                    <option value="frames">{tx('纯帧数（Frame）')}</option>
                    <option value="secondsFrames">{tx('秒+帧（如 1s+12f，适合律表）')}</option>
                    <option value="timecode">{tx('时间码（时:分:秒:帧）')}</option>
                  </select>
                </Row>
                <Row
                  label={tx('轨道框选 / 快捷键自定义')}
                  desc={tx('时间线框选、Ctrl 加选、反选已支持；快捷键映射与冲突检测属于后续阶段。')}
                >
                  <span className="note-ok">{tx('已支持框选 / 加选')}</span>
                </Row>
                <Row
                  label={tx('单片段 Crop')}
                  desc={tx('右侧“片段”面板对当前片段独立裁切；导出与预览使用同一套合成器。')}
                >
                  <span className="note-ok">{tx('已支持')}</span>
                </Row>
                <Row label={tx('撤销 / 重做')} desc={tx('结构编辑自动记录；拖拽连续操作合并为一次撤销。')}>
                  <span className="note-ok">Ctrl+Z / Ctrl+Shift+Z</span>
                </Row>
              </section>
            )}
            {settings && tab === 'export' && (
              <section>
                <h2>{tx('导出')}</h2>
                <p className="section-desc">{tx('H.264 MOV、ProRes MOV 与 PNG 序列；导出始终使用原图，不读代理。')}</p>
                <Row label={tx('默认编码')} desc={tx('ProRes 适合交付/后期，文件更大；H.264 适合审片。')}>
                  <select
                    value={settings.export.codec || 'h264'}
                    onChange={(event) => patch('export', { codec: event.target.value })}
                  >
                    <option value="h264">H.264</option>
                    <option value="prores">ProRes</option>
                  </select>
                </Row>
                <Row label={tx('默认 ProRes 档位')} desc={tx('HQ 为常用高质量；4444 体积最大。')}>
                  <select
                    value={settings.export.proresProfile || 'hq'}
                    onChange={(event) => patch('export', { proresProfile: event.target.value })}
                  >
                    <option value="proxy">Proxy</option>
                    <option value="lt">LT</option>
                    <option value="standard">Standard</option>
                    <option value="hq">HQ</option>
                    <option value="4444">4444</option>
                  </select>
                </Row>
                <Row label={tx('默认烧录')} desc={tx('帧号或时间码烧录到画面左下角。')}>
                  <select
                    value={settings.export.burnIn || 'none'}
                    onChange={(event) => patch('export', { burnIn: event.target.value })}
                  >
                    <option value="none">{tx('不烧录')}</option>
                    <option value="frame">{tx('帧号')}</option>
                    <option value="timecode">{tx('时间码')}</option>
                  </select>
                </Row>
                <Row
                  label={tx('标注持续帧数')}
                  desc={tx('画笔标注默认从当前帧起显示多少帧，可在检查器“标注”页逐条修改。')}
                >
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={settings.annotation?.duration ?? 1}
                    onChange={(event) =>
                      patch('annotation', { duration: Math.max(1, Number(event.target.value) || 1) })
                    }
                  />
                </Row>
                <Row label={tx('PNG 透明背景')} desc={tx('序列导出时保留 Alpha 通道，方便后期合成。')}>
                  <input
                    type="checkbox"
                    checked={!!settings.export.pngAlpha}
                    onChange={(event) => patch('export', { pngAlpha: event.target.checked })}
                  />
                </Row>
                <Row label={tx('PNG 色深')} desc={tx('16 位由 8 位画布上采样，便于交付到高位深流程。')}>
                  <select
                    value={settings.export.pngDepth === 16 ? '16' : '8'}
                    onChange={(event) => patch('export', { pngDepth: event.target.value === '16' ? 16 : 8 })}
                  >
                    <option value="8">{tx('8 位 / 通道')}</option>
                    <option value="16">{tx('16 位 / 通道')}</option>
                  </select>
                </Row>
                <Row label={tx('PNG 色彩空间')} desc={tx('线性模式逐通道转换并写入 gAMA；sRGB 保持画布数值。')}>
                  <select
                    value={settings.export.pngColorSpace === 'linear' ? 'linear' : 'srgb'}
                    onChange={(event) => patch('export', { pngColorSpace: event.target.value })}
                  >
                    <option value="srgb">{tx('sRGB')}</option>
                    <option value="linear">{tx('线性 sRGB（转换像素）')}</option>
                  </select>
                </Row>
                <Row label={tx('MOV 质量 CRF')} desc={tx('H.264 专用：0–51，默认 18；越小越清晰、文件越大。')}>
                  <input
                    type="number"
                    min={0}
                    max={51}
                    value={settings.export.movCrf}
                    onChange={(event) => patch('export', { movCrf: clampNumber(event.target.value, 0, 51, 18) })}
                  />
                </Row>
                <Row label={tx('MOV 编码预设')} desc={tx('medium 平衡速度与体积；4K 可选 faster。')}>
                  <select
                    value={settings.export.movPreset}
                    onChange={(event) => patch('export', { movPreset: event.target.value })}
                  >
                    {[
                      'ultrafast',
                      'superfast',
                      'veryfast',
                      'faster',
                      'fast',
                      'medium',
                      'slow',
                      'slower',
                      'veryslow',
                    ].map((preset) => (
                      <option key={preset} value={preset}>
                        {preset}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row label={tx('H.264 背景色')} desc={tx('H.264 无 alpha；透明区域合成到此颜色。')}>
                  <input
                    type="color"
                    value={settings.export.background || '#000000'}
                    onChange={(event) => patch('export', { background: event.target.value })}
                  />
                </Row>
                <Row
                  label={tx('序列帧默认命名（PNG / EXR / TIFF）')}
                  desc={tx(
                    'Maya 只识别点号分隔的序列名：素材名.0001.png。旧版 frame_000001 与保留原图名仍可在导出面板逐次选择。',
                  )}
                >
                  <select
                    data-setting-seq-naming
                    value={
                      settings.export.pngNaming === 'legacy' || settings.export.pngNaming === 'original'
                        ? settings.export.pngNaming
                        : 'maya'
                    }
                    onChange={(event) => patch('export', { pngNaming: event.target.value })}
                  >
                    <option value="maya">{tx('素材名.0001（Maya 兼容，默认）')}</option>
                    <option value="legacy">{tx('frame_000001（旧版默认）')}</option>
                    <option value="original">{tx('保留原图名（旧，不连续）')}</option>
                  </select>
                </Row>
              </section>
            )}
            {settings && tab === 'maya' && (
              <section>
                <h2>{tx('Maya 同步')}</h2>
                <p className="section-desc">
                  {tx(
                    '播放器 ↔ Maya 双向同步：commandPort 发送当前帧，双向桥接收 Maya 时间线并回传；Maya 未开时播放器完全独立。',
                  )}
                </p>
                <Row label={tx('启用 Maya 同步')} desc={tx('关闭后不再发送帧号；主进程会忽略所有同步请求。')}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.maya.enabled}
                      onChange={(event) => patch('maya', { enabled: event.target.checked })}
                    />
                    <span>{tx('启用')}</span>
                  </label>
                </Row>
                <Row label={tx('主机 / 端口')} desc={tx('默认 127.0.0.1:17890；必须与 Maya commandPort 一致。')}>
                  <input
                    className="host-input"
                    value={settings.maya.host}
                    onChange={(event) => patch('maya', { host: event.target.value })}
                  />
                  <input
                    className="port-input"
                    type="number"
                    min={1}
                    max={65535}
                    value={settings.maya.port}
                    onChange={(event) => patch('maya', { port: clampNumber(event.target.value, 1, 65535, 17890) })}
                  />
                </Row>
                <Row label={tx('帧号偏移')} desc={tx('发送值 = 播放器帧号 + 偏移；默认 0。')}>
                  <input
                    type="number"
                    value={settings.maya.offset}
                    onChange={(event) => patch('maya', { offset: Math.round(Number(event.target.value) || 0) })}
                  />
                </Row>
                <Row label={tx('自动重连')} desc={tx('Maya 重启或端口短暂断开后自动重试，不阻塞播放。')}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.maya.autoReconnect !== false}
                      onChange={(event) => patch('maya', { autoReconnect: event.target.checked })}
                    />
                    <span>{tx('启用')}</span>
                  </label>
                </Row>
                <Row label={tx('Maya 端启动命令')} desc={tx('每次打开 Maya 后，在 Python 脚本编辑器运行一次。')}>
                  <pre className="maya-command">{mayaCommand}</pre>
                  <div className="row-actions">
                    <button className="mini-btn" onClick={() => void copyCommand()}>
                      {tx('复制命令')}
                    </button>
                    <button className="mini-btn" disabled={testing || saving} onClick={() => void save(true)}>
                      {tx(testing ? '测试中…' : '保存并测试连接')}
                    </button>
                  </div>
                </Row>
                <Row label={tx('当前状态')} desc={tx('来自 commandPort 连接状态；断开不会影响播放。')}>
                  <span className={`badge ${mayaStatus.state}`}>
                    <i className="dot" />
                    {tx(mayaStatus.message || 'Maya 未连接')}
                  </span>
                </Row>
                <Row
                  label={tx('启用双向接收')}
                  desc={tx('监听本机端口，接收 Maya 发来的当前帧；回推时自动抑制 250ms 防止循环。')}
                >
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.maya.bidirectional !== false}
                      onChange={(event) => patch('maya', { bidirectional: event.target.checked })}
                    />
                    <span>{tx('启用')}</span>
                  </label>
                </Row>
                <Row
                  label={tx('双向端口')}
                  desc={tx('仅绑定 127.0.0.1；Maya 端 p12_bridge.py 连接此端口。默认 17891。')}
                >
                  <input
                    className="port-input"
                    type="number"
                    min={1024}
                    max={65535}
                    value={settings.maya.bridgePort ?? 17891}
                    onChange={(event) =>
                      patch('maya', { bridgePort: clampNumber(event.target.value, 1024, 65535, 17891) })
                    }
                  />
                </Row>
                <Row
                  label={tx('端口自检')}
                  desc={tx('从播放器内部连一次双向端口，用来区分「端口没开」和「Maya 没连上」。')}
                >
                  <button
                    className="mini-btn"
                    disabled={probing}
                    onClick={() => {
                      setProbing(true);
                      void window.api
                        ?.probeMayaBridge?.(settings.maya.bridgePort ?? 17891)
                        .then((result) => {
                          setProbeResult(result);
                          toast(
                            result?.ok
                              ? `端口 ${result.port} 正常监听，Maya 端脚本可以连接`
                              : `端口 ${result?.port ?? ''} ${result?.detail === 'timeout' ? '连接超时' : '拒绝连接（ECONNREFUSED），说明播放器没在监听'}`,
                          );
                        })
                        .catch(() => toast('自检失败：主进程无响应'))
                        .finally(() => setProbing(false));
                    }}
                  >
                    {probing ? tx('检测中…') : tx('自检')}
                  </button>
                  {probeResult && (
                    <span className={`badge ${probeResult.ok ? 'connected' : 'disconnected'}`}>
                      <i className="dot" />
                      {probeResult.ok ? `${probeResult.port} OK` : `失败：${probeResult.detail}`}
                    </span>
                  )}
                </Row>
                <Row label={tx('双向桥状态')} desc={tx('显示监听端口与已连接的 Maya 数量。')}>
                  <span className={`badge ${mayaBridge?.state === 'listening' ? 'connected' : 'disconnected'}`}>
                    <i className="dot" />
                    {mayaBridge?.state === 'listening'
                      ? `${tx('双向桥监听中')} · ${mayaBridge.port} · ${mayaBridge.clients || 0} ${tx('个连接')}`
                      : mayaBridge?.state === 'error'
                        ? `${tx('双向桥错误')}：${mayaBridge.error || ''}`
                        : tx('双向桥未启用')}
                  </span>
                  {mayaBridge?.state === 'listening' && (
                    <button
                      className="mini-btn"
                      onClick={() => {
                        void window.api?.disconnectMayaBridge();
                      }}
                    >
                      {tx('断开')}
                    </button>
                  )}
                </Row>

                <Row
                  label={tx('脚本与诊断')}
                  desc={tx('播放器会把 Maya 脚本复制到用户目录；这里可查看端口文件、连接与拒绝记录。')}
                >
                  <div className="maya-diag">
                    <div>
                      {tx('脚本')}：{info?.mayaScriptP12 || info?.mayaDir || '—'}
                    </div>
                    <div>
                      {tx('端口文件')}：{bridgeDiag?.portFile || '—'}
                    </div>
                    <div>
                      {tx('拒绝连接')}：{bridgeDiag?.rejectCount || 0}
                      {bridgeDiag?.lastRejectAt ? ` · ${new Date(bridgeDiag.lastRejectAt).toLocaleTimeString()}` : ''}
                    </div>
                    {(bridgeDiag?.clientList || []).map((client, index) => (
                      <div key={index}>
                        {tx('客户端')} {index + 1}：{client.remoteAddress || '127.0.0.1'}:{client.remotePort || '—'} ·{' '}
                        {Math.round(client.idleMs / 1000)}s
                      </div>
                    ))}
                  </div>
                  <div className="row-actions">
                    <button
                      className="mini-btn"
                      onClick={() => {
                        void navigator.clipboard.writeText(selfcheckCommand).then(
                          () => onNotify('自检命令已复制', 'ok'),
                          () => onNotify('复制失败', 'error'),
                        );
                      }}
                    >
                      {tx('复制自检命令')}
                    </button>
                    <button
                      className="mini-btn"
                      onClick={() => {
                        void window.api?.getMayaBridgeStatus().then((status) => setBridgeDiag(status ?? undefined));
                      }}
                    >
                      {tx('刷新诊断')}
                    </button>
                  </div>
                </Row>
                <Row
                  label={tx('Maya 双向启动命令')}
                  desc={tx('与上面的 commandPort 命令一起使用；脚本兼容 Maya 2018–2024。')}
                >
                  <pre className="maya-command">{bridgeCommand}</pre>
                  <div className="row-actions">
                    <button
                      className="mini-btn"
                      onClick={() => {
                        void navigator.clipboard.writeText(bridgeCommand).then(
                          () => onNotify('双向桥启动命令已复制', 'ok'),
                          () => onNotify('复制失败，请手动选择文本复制', 'error'),
                        );
                      }}
                    >
                      {tx('复制命令')}
                    </button>
                  </div>
                </Row>
              </section>
            )}
            {settings && tab === 'perf' && (
              <section>
                <h2>{tx('性能')}</h2>
                <p className="section-desc">{tx('大文件不整段预加载；内存/磁盘缓存有上限。')}</p>
                <Row label={tx('内存缓存上限')} desc={tx('解码后的位图上限，默认 512 MB；超出后按 LRU 释放。')}>
                  <input
                    type="number"
                    min={64}
                    max={8192}
                    value={settings.performance.memoryCacheMB}
                    onChange={(event) =>
                      patch('performance', { memoryCacheMB: clampNumber(event.target.value, 64, 8192, 512) })
                    }
                  />
                  <span className="muted small">MB</span>
                </Row>
                <Row label={tx('磁盘缓存上限')} desc={tx('缩略图/代理/临时帧缓存，默认 4096 MB。')}>
                  <input
                    type="number"
                    min={256}
                    max={65536}
                    value={settings.performance.diskCacheMB}
                    onChange={(event) =>
                      patch('performance', { diskCacheMB: clampNumber(event.target.value, 256, 65536, 4096) })
                    }
                  />
                  <span className="muted small">MB</span>
                </Row>
                <Row label={tx('显示性能面板')} desc={tx('在预览右上角显示 FPS、帧耗时、丢帧与视频解码器就绪数。')}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={!!settings.performance?.showStats}
                      onChange={(event) => patch('performance', { showStats: event.target.checked })}
                    />
                    <span>{tx('开启')}</span>
                  </label>
                </Row>
                <Row
                  label={tx('代理模式')}
                  desc={tx('自动：仅 TGA/TIF 或大图生成代理；全部：所有图片；关闭：只用原图。')}
                >
                  <select
                    value={settings.performance.proxyMode}
                    onChange={(event) => patch('performance', { proxyMode: event.target.value })}
                  >
                    <option value="auto">{tx('自动（推荐）')}</option>
                    <option value="all">{tx('全部')}</option>
                    <option value="off">{tx('关闭')}</option>
                  </select>
                </Row>
                <Row label={tx('代理长边')} desc={tx('默认 1920；4K 序列播放时使用缩小后的 WebP 代理。')}>
                  <input
                    type="number"
                    min={320}
                    max={4096}
                    step={2}
                    value={settings.performance.proxyMaxEdge}
                    onChange={(event) =>
                      patch('performance', { proxyMaxEdge: clampNumber(event.target.value, 320, 4096, 1920) })
                    }
                  />
                  <span className="muted small">px</span>
                </Row>
                <Row label={tx('预取范围')} desc={tx('P0 兼容项，默认 12；React 版按需解码，大图仍以代理播放优先。')}>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={settings.playback.prefetchFrames}
                    onChange={(event) =>
                      patch('playback', { prefetchFrames: clampNumber(event.target.value, 0, 120, 12) })
                    }
                  />
                </Row>
              </section>
            )}
            {settings && tab === 'keys' && (
              <section>
                <div className="section-head">
                  <h2>{tx('快捷键')}</h2>
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => {
                      patch('shortcuts', { ...DEFAULT_SHORTCUTS });
                      setShortcutWarning(null);
                    }}
                  >
                    {tx('恢复默认')}
                  </button>
                </div>
                <p className="section-desc">{tx('点击右侧快捷键框后按下新组合；Esc 取消。设置会立即保存到本机。')}</p>
                {(() => {
                  const conflicts = listShortcutConflicts(settings.shortcuts || {});
                  return conflicts.length > 0 ? (
                    <p className="shortcut-warning">
                      {tx('检测到重复快捷键：')}
                      {conflicts
                        .map(
                          (item) =>
                            `${comboLabel(item.combo)}（${item.actions.map((id) => tx(SHORTCUT_DEFINITIONS.find((d) => d.id === id)?.label || id)).join(' / ')}）`,
                        )
                        .join('；')}
                    </p>
                  ) : null;
                })()}
                {shortcutWarning && <p className="shortcut-warning">{shortcutWarning}</p>}
                {SHORTCUT_SCOPES.map((scope) => (
                  <div key={scope.id} className="shortcut-group">
                    <p className="section-desc">
                      {tx(scope.label)} · {tx(scope.desc)}
                    </p>
                    {scope.id === 'view' && (
                      <p className="section-desc muted shortcut-gap-note">
                        {tx('当前只有 1 / 2 / 4 三种视口布局，3 键空置。')}
                      </p>
                    )}
                    {shortcutsByScope()[scope.id].map((definition) => (
                      <Row key={definition.id} label={tx(definition.label)} desc={tx(definition.hint)}>
                        <button
                          className={`shortcut-capture${capturing === definition.id ? ' capturing' : ''}`}
                          onClick={() => setCapturing(definition.id)}
                          onBlur={() => setCapturing(null)}
                          onKeyDown={(event) => {
                            if (capturing !== definition.id) return;
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              setCapturing(null);
                              return;
                            }
                            const combo = normalizeCombo(event.nativeEvent);
                            if (!combo) return;
                            event.preventDefault();
                            event.stopPropagation();
                            const conflict = findShortcutConflict(settings.shortcuts || {}, definition.id, combo);
                            if (conflict) {
                              const other = SHORTCUT_DEFINITIONS.find((item) => item.id === conflict);
                              setShortcutWarning(
                                `${tx('快捷键冲突：')}${comboLabel(combo)} ${tx('已被')}「${tx(other?.label || conflict)}」${tx('占用，请换一个组合。')}`,
                              );
                              return;
                            }
                            setShortcutWarning(null);
                            patch('shortcuts', { [definition.id]: combo });
                            setCapturing(null);
                          }}
                        >
                          {capturing === definition.id
                            ? tx('按下新快捷键…')
                            : tx(comboLabel(settings.shortcuts?.[definition.id] || ''))}
                        </button>
                      </Row>
                    ))}
                  </div>
                ))}
                <Row label={tx('S 键 K 帧属性')} desc={tx('默认全部属性；S 会按这里勾选的属性写入关键帧。')}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.keyframes?.opacity !== false}
                      onChange={(event) => patch('keyframes', { opacity: event.target.checked })}
                    />
                    <span>{tx('不透明度')}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.keyframes?.scale !== false}
                      onChange={(event) => patch('keyframes', { scale: event.target.checked })}
                    />
                    <span>{tx('缩放')}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.keyframes?.x !== false}
                      onChange={(event) => patch('keyframes', { x: event.target.checked })}
                    />
                    <span>{tx('位置 X')}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.keyframes?.y !== false}
                      onChange={(event) => patch('keyframes', { y: event.target.checked })}
                    />
                    <span>{tx('位置 Y')}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.keyframes?.rotation !== false}
                      onChange={(event) => patch('keyframes', { rotation: event.target.checked })}
                    />
                    <span>{tx('旋转')}</span>
                  </label>
                </Row>
                <Row label={tx('固定快捷键')} desc={tx('撤销/重做与入出点暂不参与自定义。')}>
                  <span className="kbd">Ctrl+Z</span>
                  <span className="kbd">Ctrl+Shift+Z</span>
                  <span className="kbd">I</span>
                  <span className="kbd">O</span>
                </Row>
                <Row label={tx('鼠标操作')} desc={tx('画面/时间线的鼠标操作不占用快捷键。')}>
                  <span className="muted small">{tx('滚轮缩放 · 左键拖动画面 · 双击左右半区快进/后退')}</span>
                </Row>
              </section>
            )}
            {settings && tab === 'project' && (
              <section>
                <h2>{tx('工程 / 关于')}</h2>
                <p className="section-desc">{tx('1-2-Player 使用无工程会话：正常退出清理，异常退出可恢复。')}</p>
                <Row label={tr('settings.language')} desc={tr('settings.languageDesc')}>
                  <select
                    value={settings.language || 'zh-CN'}
                    onChange={(event) => {
                      const language = event.target.value;
                      setLocale(language);
                      setSettings({ ...settings, language });
                    }}
                  >
                    <option value="zh-CN">{tr('lang.zh')}</option>
                    <option value="en-US">{tr('lang.en')}</option>
                    <option value="ja-JP">{tr('lang.ja')}</option>
                  </select>
                </Row>
                <Row
                  label={tx('界面预设')}
                  desc={tx('入门收起高级面板；专业开启四视口与手动时间线高度；自定义保留你手动改过的项。')}
                >
                  <select
                    value={isPresetId(settings.ui.preset) ? settings.ui.preset : 'standard'}
                    onChange={(event) => {
                      const preset = event.target.value;
                      if (!isPresetId(preset)) return;
                      patch('ui', { preset });
                    }}
                  >
                    {PRESET_OPTIONS.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </Row>
                <Row label={tr('settings.scale')} desc={tr('settings.scaleDesc')}>
                  <input
                    type="range"
                    min={80}
                    max={150}
                    step={5}
                    value={Math.round((settings.ui.scale || 1) * 100)}
                    onChange={(event) => {
                      const scale = Number(event.target.value) / 100;
                      patch('ui', { scale });
                      // 拖动时每像素都调 setZoomFactor 会让 Chromium 反复重排/重栅格化，表现为闪屏。
                      // 这里只记下目标值，停手 180ms 后再真正应用。
                      pendingZoom.current = scale;
                      if (zoomTimer.current) window.clearTimeout(zoomTimer.current);
                      zoomTimer.current = window.setTimeout(() => {
                        const target = pendingZoom.current;
                        if (target) void window.api?.setZoom(target).catch(() => undefined);
                      }, 180);
                    }}
                    onPointerUp={() => {
                      const target = pendingZoom.current;
                      if (zoomTimer.current) window.clearTimeout(zoomTimer.current);
                      if (target) void window.api?.setZoom(target).catch(() => undefined);
                    }}
                  />
                  <input
                    key={Math.round((settings.ui.scale || 1) * 100)}
                    className="zoom-input"
                    type="number"
                    min={80}
                    max={150}
                    step={1}
                    defaultValue={Math.round((settings.ui.scale || 1) * 100)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') (event.currentTarget as HTMLInputElement).blur();
                    }}
                    onBlur={(event) => {
                      const raw = Number(event.currentTarget.value);
                      const clamped = Math.max(80, Math.min(150, Number.isFinite(raw) ? Math.round(raw) : 100));
                      event.currentTarget.value = String(clamped);
                      patch('ui', { scale: clamped / 100 });
                      void window.api?.setZoom(clamped / 100).catch(() => undefined);
                    }}
                  />
                  <b>%</b>
                </Row>
                <Row label={tr('settings.theme')} desc={tr('settings.themeDesc')}>
                  <select
                    value={settings.ui.theme || 'orbit'}
                    onChange={(event) => {
                      const theme = event.target.value as 'orbit' | 'dark' | 'maya' | 'light';
                      patch('ui', { theme });
                      // 统一走 applyTheme：dark 需要同时设置 Orbit 基调，不能只写 dataset.theme。
                      applyTheme(theme);
                    }}
                  >
                    <option value="orbit">Glass Orbit</option>
                    <option value="dark">{tr('theme.dark')}</option>
                    <option value="maya">{tr('theme.maya')}</option>
                    <option value="light">{tr('theme.light')}</option>
                  </select>
                </Row>
                <Row
                  label={tx('用户数据目录')}
                  desc={tx('设置、会话、缓存和日志的根目录；权限不足时会自动退到可写目录。')}
                >
                  <input className="wide-input" readOnly value={info?.userData || tx('读取中…')} />
                  <span className={`muted small ${info?.userDataWritable ? '' : 'danger-text'}`}>
                    {info ? tx(info.userDataWritable ? '可写' : '不可写') : ''}
                  </span>
                  <button className="mini-btn" onClick={() => info?.userData && window.api?.openPath(info.userData)}>
                    {tx('打开')}
                  </button>
                </Row>
                <Row label={tx('缓存目录')} desc={tx('缩略图、代理帧和导出临时文件；可手动清理。')}>
                  <input className="wide-input" readOnly value={info?.cache || tx('读取中…')} />
                  <button className="mini-btn" onClick={() => info?.cache && window.api?.openPath(info.cache)}>
                    {tx('打开')}
                  </button>
                </Row>
                <div className="cache-cleaner">
                  <div className="section-head">
                    <h3>{tx('缓存清理')}</h3>
                    <button className="mini-btn" onClick={() => void clearCache([])}>
                      {tx('清理全部')}
                    </button>
                  </div>
                  <p className="muted small">{tx('列出各类缓存占用；可单项清理，或一次清空。当前会话不会删除。')}</p>
                  {(cacheInfo?.entries || []).map((entry) => (
                    <div className="cache-row" key={entry.key}>
                      <span>
                        {tx(
                          (
                            {
                              video: '代理视频与缩略图',
                              psd: 'PSD 图层',
                              waveform: '音频波形',
                              export: '导出临时文件',
                              session: '会话缓存',
                            } as Record<string, string>
                          )[entry.key] || entry.key,
                        )}
                      </span>
                      <b>{formatBytes(entry.size)}</b>
                      <button className="mini-btn" onClick={() => void clearCache([entry.key])}>
                        {tx('清理')}
                      </button>
                    </div>
                  ))}
                  {cacheInfo && (
                    <div className="cache-row total">
                      <span>{tx('合计')}</span>
                      <b>{formatBytes(cacheInfo.total)}</b>
                      <span />
                    </div>
                  )}
                </div>
                <Row label={tx('错误日志')} desc={tx('导出、分离音频等失败时的详细错误、FFmpeg stderr 会写入这里。')}>
                  <input
                    className="wide-input"
                    readOnly
                    value={info ? info.userData + '\\logs\\error.log' : tx('读取中…')}
                  />
                  <button className="mini-btn" onClick={() => void window.api?.openLog()}>
                    {tx('打开日志')}
                  </button>
                </Row>
                <div className="cache-cleaner">
                  <div className="section-head">
                    <h3>{tx('反馈与诊断')}</h3>
                    <button
                      className="mini-btn"
                      disabled={diagBusy}
                      onClick={() => {
                        if (diagBusy) return;
                        setDiagBusy(true);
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
                          sources: project.sources
                            .map((source) => ({ type: source.type, name: source.name }))
                            .slice(0, 200),
                        };
                        void window.api
                          ?.createDiagnostics({
                            projectSummary,
                            display: {
                              width: window.innerWidth,
                              height: window.innerHeight,
                              dpr: window.devicePixelRatio,
                            },
                          })
                          .then((result) => {
                            setDiagPath(result?.path || '');
                            onNotify(tx('诊断包已生成，请连同操作描述一起发给开发者'), 'ok');
                          })
                          .catch((error) => onNotify(String(error?.message || error), 'error'))
                          .finally(() => setDiagBusy(false));
                      }}
                    >
                      {tx(diagBusy ? '生成中…' : '生成诊断包')}
                    </button>
                  </div>
                  <p className="muted small">
                    {tx(
                      '生成一个 zip：版本与系统信息、最近日志、设置副本和当前工程摘要。不含任何素材与画面，日志中的本机路径已脱敏。出问题时请把它连同「做了什么 / 期望 / 实际」一起发给开发者。',
                    )}
                  </p>
                  {diagPath && (
                    <p className="note-ok small">
                      {tx('已生成：')}
                      {diagPath}
                      <button className="mini-btn" onClick={() => void window.api?.showItemInFolder(diagPath)}>
                        {tx('在文件夹中显示')}
                      </button>
                    </p>
                  )}
                </div>
                <div className="cache-cleaner">
                  <div className="section-head">
                    <h3>{tx('使用说明与许可')}</h3>
                    <button className="mini-btn" onClick={() => void window.api?.openUserGuide()}>
                      {tx('打开使用说明')}
                    </button>
                  </div>
                  <p className="muted small">
                    {tx(
                      '内部测试版：仅限公司内部使用，未授权不得对外发布或转发。内置 FFmpeg 为 GPLv3 构建，分发时附带许可说明与源码获取方式；本程序不采集、不上传任何素材或画面。',
                    )}
                  </p>
                </div>
                <Row label="FFmpeg" desc={tx('内置版本；H.264 / PNG / WebP 编码器在启动时检查。')}>
                  <span className="muted small">
                    {info?.ffmpegVersion || tx('读取中…')}
                    {info?.capabilities
                      ? ` · libx264:${tx(info.capabilities.libx264 ? '有' : '无')} · libwebp:${tx(info.capabilities.libwebp ? '有' : '无')}`
                      : ''}
                  </span>
                </Row>
                <Row label={tx('版本')} desc={tx('当前开发版；打包输出见“打包1-2-Player.ps1”。')}>
                  <span className="muted small">
                    1-2-Player {info?.version || '0.1.0'} · Electron {info?.electron || ''} · Chromium{' '}
                    {info?.chrome || ''}
                  </span>
                </Row>
                <Row label={tx('会话恢复')} desc={tx('异常退出后下次启动会提示恢复；正常关闭会清理快照。')}>
                  <span className="note-ok">{tx('已启用')}</span>
                </Row>
              </section>
            )}
            {error && <div className="error-line">{error}</div>}
          </div>
        </div>
        <footer className="modal-footer">
          <span className="muted small footer-left">{tx('设置会立即保存到本机。')}</span>
          <button className="mini-btn" onClick={onClose}>
            {tx('关闭')}
          </button>
          <button className="primary-btn" disabled={!settings || saving} onClick={() => void save(false)}>
            {tx(saving ? '保存中…' : '保存设置')}
          </button>
        </footer>
      </div>
    </div>
  );
}

function Row({
  label,
  desc,
  children,
  disabled,
}: {
  label: string;
  desc: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <div className={`settings-row${disabled ? ' disabled' : ''}`}>
      <div className="setting-label">
        {translatePhrase(label)}
        <small>{translatePhrase(desc)}</small>
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}
