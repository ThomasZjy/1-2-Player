import { useEffect, useMemo, useRef, useState } from 'react';
import { translatePhrase } from '../lib/i18n';
import {
  type PendingKind,
  type PlacementMode,
  type PlacementOptions,
  type PlacementTarget,
  pendingKindLabel,
  placementSummary,
} from '../lib/importPlacement';
import * as filesApi from '../platform/files';
import * as settingsApi from '../platform/settings';
import { useEditorStore } from '../store/editorStore';
import type { AppSettings, ImageSource, NamingDetection, ScanGroup, ScanResult, ScanRule, Source } from '../types';

const tx = translatePhrase;

interface ScanProps {
  scan: ScanResult;
  onClose: () => void;
  onImported: (source: ImageSource) => void;
}

export interface PlacementSpec {
  kind: PendingKind;
  sources: Source[];
  defaultMode?: PlacementMode;
  defaultTarget?: PlacementTarget;
  defaultTrackId?: string;
  defaultStart?: number;
}

interface Props extends Partial<ScanProps> {
  onClose: () => void;
  /** T13：已导入但尚未入轨的一批素材，打开“导入摆放”确认层/序列与目标轨道。 */
  placement?: PlacementSpec;
  onPlace?: (options: PlacementOptions) => void;
  /** T16：审片模式默认仅存入素材库；选择落轨选项后主按钮变为“切到剪辑并摆放”。 */
  reviewOnly?: boolean;
}

const DEFAULT_CUSTOM_REGEX = '^([A-Za-z]+)[-_]?(\\d+)$';

export default function ImportDialog(props: Props) {
  if (props.placement) {
    return (
      <PlacementDialog
        placement={props.placement}
        onClose={props.onClose}
        onPlace={props.onPlace}
        reviewOnly={props.reviewOnly}
      />
    );
  }
  if (!props.scan || !props.onImported) return null;
  return <ScanImportDialog scan={props.scan} onClose={props.onClose} onImported={props.onImported} />;
}

const TARGET_HINTS: Record<PlacementTarget, string> = {
  auto: '有空轨就复用，否则新建轨道',
  new: '总是新建一条轨道',
  append: '接续到所选轨道已有的末尾',
  library: '只进素材库，暂不改动画布',
};

function PlacementDialog({
  placement,
  onClose,
  onPlace,
  reviewOnly = false,
}: {
  placement: PlacementSpec;
  onClose: () => void;
  onPlace?: (options: PlacementOptions) => void;
  reviewOnly?: boolean;
}) {
  const project = useEditorStore((state) => state.project);
  const { kind, sources } = placement;
  const visualCount = sources.filter((item) => item.type !== 'audio').length;
  const isAudioOnly = visualCount === 0;
  const initialMode: PlacementMode = placement.defaultMode ?? 'sequence';
  const initialTarget: PlacementTarget =
    placement.defaultTarget ?? (sources.length > 1 && visualCount > 0 ? 'new' : 'auto');
  const [mode, setMode] = useState<PlacementMode>(initialMode);
  const [target, setTarget] = useState<PlacementTarget>(reviewOnly ? 'library' : initialTarget);
  const [startFrame, setStartFrame] = useState<number>(
    Math.max(0, Math.round(placement.defaultStart ?? project.currentFrame ?? 0)),
  );
  const trackType: 'video' | 'audio' = isAudioOnly ? 'audio' : 'video';
  const candidates = project.tracks.filter((track) => track.type === trackType);
  const [trackId, setTrackId] = useState<string>(() => {
    if (placement.defaultTrackId && candidates.some((track) => track.id === placement.defaultTrackId))
      return placement.defaultTrackId;
    return candidates[0]?.id || '';
  });
  const chosenTrack = candidates.find((track) => track.id === trackId) || null;
  const trackEnd = chosenTrack
    ? chosenTrack.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0)
    : 0;
  const layered = mode === 'layer' && !isAudioOnly;
  const appendOk = !layered && candidates.length > 0;
  const effectiveTarget: PlacementTarget = target === 'append' && !appendOk ? 'auto' : target;
  const effectiveMode: PlacementMode = layered ? 'layer' : 'sequence';
  const summaryText = placementSummary(sources.length, visualCount, { mode: effectiveMode, target: effectiveTarget });
  const appendTail =
    effectiveTarget === 'append' && chosenTrack ? `接续轨道：${chosenTrack.name} · 从第 ${trackEnd + 1} 帧继续` : '';

  const chooseMode = (next: PlacementMode) => {
    setMode(next);
    if (next === 'layer' && target !== 'library') setTarget('auto');
  };

  const confirm = () => {
    onPlace?.({
      mode: effectiveMode,
      target: effectiveTarget,
      trackId: effectiveTarget === 'append' ? trackId || candidates[0]?.id : undefined,
      start: Math.max(0, Math.round(startFrame)),
    });
  };

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`modal import-modal placement-modal${reviewOnly ? ' review-import' : ''}`}
        role="dialog"
        aria-label={tx('导入摆放')}
        data-placement-review={reviewOnly ? '1' : '0'}
      >
        <header className="modal-header">
          <div>{tx('导入摆放')}</div>
          <button className="icon-close" onClick={onClose} aria-label={tx('关闭')}>
            ×
          </button>
        </header>
        <div className="modal-body">
          <div className="import-summary placement-summary">
            <div>
              <b>{sources.length}</b>
              <span className="muted">
                {' '}
                {tx('个素材')} · {tx(pendingKindLabel(kind))}
              </span>
            </div>
            <span className="muted small">
              {reviewOnly
                ? tx('审片模式不改时间线：可仅存入素材库；选择落轨会切到「剪辑」并摆放。')
                : tx('文件已读取；先确认怎么摆放，取消不会改动画布。')}
            </span>
          </div>
          <div className="placement-files" title={sources.map((item) => item.name).join(' · ')}>
            {sources.map((item) => (
              <span key={item.id}>{item.name}</span>
            ))}
          </div>
          {!isAudioOnly && (
            <div className="placement-group" data-placement-mode>
              <div className="placement-label">{tx('摆放方式')}</div>
              <div className="placement-options">
                <label className={`placement-option${mode === 'sequence' ? ' active' : ''}`}>
                  <input
                    type="radio"
                    name="p12-place-mode"
                    value="sequence"
                    checked={mode === 'sequence'}
                    onChange={() => chooseMode('sequence')}
                  />
                  <span>
                    <b>{tx('作为序列')}</b>
                    <em>{tx('按文件名排序，同一轨依次接续；默认新建轨道')}</em>
                  </span>
                </label>
                <label className={`placement-option${mode === 'layer' ? ' active' : ''}`}>
                  <input
                    type="radio"
                    name="p12-place-mode"
                    value="layer"
                    checked={mode === 'layer'}
                    onChange={() => chooseMode('layer')}
                  />
                  <span>
                    <b>{tx('作为层')}</b>
                    <em>{tx('每个素材各占一条视频轨，同帧叠放；第一项在最上层')}</em>
                  </span>
                </label>
              </div>
            </div>
          )}
          <div className="placement-group" data-placement-target>
            <div className="placement-label">{tx('放在哪里')}</div>
            <div className="placement-options placement-targets">
              {(['auto', 'new', 'append', 'library'] as const).map((value) => {
                const disabled = layered ? true : value === 'append' ? !appendOk : false;
                return (
                  <label
                    key={value}
                    className={`placement-option placement-target${target === value ? ' active' : ''}${disabled ? ' disabled' : ''}`}
                  >
                    <input
                      type="radio"
                      name="p12-place-target"
                      value={value}
                      checked={target === value}
                      disabled={disabled}
                      onChange={() => setTarget(value)}
                    />
                    <span>
                      <b>
                        {value === 'auto'
                          ? tx('自动落位')
                          : value === 'new'
                            ? tx('新建轨道')
                            : value === 'append'
                              ? tx('接续到轨道…')
                              : tx('仅存入素材库')}
                      </b>
                      <em>
                        {value === 'append' && !appendOk ? tx('目前没有可接续的同类轨道') : tx(TARGET_HINTS[value])}
                      </em>
                    </span>
                  </label>
                );
              })}
            </div>
            {layered && (
              <div className="muted small placement-note">
                {tx('“作为层”总是给每个画面素材新建一条轨道；只有“仅存入素材库”会跳过入轨。')}
              </div>
            )}
            {reviewOnly && effectiveTarget !== 'library' && (
              <div className="muted small placement-note" data-placement-review-note="1">
                {tx('审片模式不改时间线：确认后会切到「剪辑」并执行本次摆放。')}
              </div>
            )}
            {reviewOnly && effectiveTarget === 'library' && (
              <div className="muted small placement-note" data-placement-review-note="1">
                {tx(
                  '审片模式仅存入素材库不会改时间线；要直接落轨，请选上面任一落轨方式，按钮会变为「切到剪辑并摆放」。',
                )}
              </div>
            )}
          </div>
          {effectiveTarget === 'append' && (
            <div className="field-row placement-track-row">
              <span>{tx('接续轨道')}</span>
              <select data-placement-track value={trackId} onChange={(event) => setTrackId(event.target.value)}>
                {candidates.map((track) => {
                  const end = track.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
                  return (
                    <option key={track.id} value={track.id}>
                      {track.name} · {track.clips.length ? `${tx('末尾第')} ${end} ${tx('帧')}` : tx('空轨')}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
          {effectiveTarget !== 'library' && effectiveTarget !== 'append' && (
            <div className="field-row placement-start-row">
              <span>{tx('起始帧')}</span>
              <input
                data-placement-start
                className="text-input"
                type="number"
                min={1}
                value={startFrame + 1}
                onChange={(event) => setStartFrame(Math.max(0, Math.round(Number(event.target.value) || 1) - 1))}
              />
              <span className="muted small">{tx('（1-based，对应时间线帧号；默认当前帧）')}</span>
            </div>
          )}
          <div className="placement-preview" data-placement-summary>
            <b>{tx('将这样摆放')}</b>
            <span>{tx(summaryText)}</span>
            {appendTail && <span>{tx(appendTail)}</span>}
            {effectiveTarget === 'library' && (
              <span>
                {reviewOnly
                  ? tx('审片模式：素材只入素材库，不改时间线；之后切到「剪辑」再双击或拖入时间线。')
                  : tx('素材留在素材库里；之后双击或拖到时间线才入轨。')}
              </span>
            )}
          </div>
          <div className="muted small placement-footnote">
            {reviewOnly
              ? tx('审片模式不改时间线：仅入库留在审片；选落轨方式则确认时自动切到剪辑并摆放。确认后只记一步撤销。')
              : tx('确认后只记一步撤销；也可以先仅存入素材库，再到素材库里双击或拖入时间线。')}
          </div>
        </div>
        <footer className="modal-footer">
          <button className="mini-btn" onClick={onClose}>
            {tx('取消')}
          </button>
          <button className="primary-btn" data-placement-confirm onClick={confirm}>
            {effectiveTarget === 'library' ? tx('存入素材库') : reviewOnly ? tx('切到剪辑并摆放') : tx('确认摆放')}
          </button>
        </footer>
      </div>
    </div>
  );
}

function ScanImportDialog({ scan, onClose, onImported }: ScanProps) {
  const [result, setResult] = useState<ScanResult>(scan);
  const [detection, setDetection] = useState<NamingDetection | undefined>(scan.detection);
  const [mode, setMode] = useState<number>(scan.detection?.segmentIndex ?? 0);
  const [ruleId, setRuleId] = useState<string>(
    scan.defaultRuleId === 'auto-detect' && scan.detection?.available ? 'auto' : scan.rules[0]?.id || '',
  );
  const [customRegex, setCustomRegex] = useState(DEFAULT_CUSTOM_REGEX);
  const [customFrameGroup, setCustomFrameGroup] = useState(2);
  const [customPrefixGroup, setCustomPrefixGroup] = useState(1);
  const [groupPrefix, setGroupPrefix] = useState<string>(scan.groups[0]?.prefix || '');
  const [hold, setHold] = useState(2);
  const [fps, setFps] = useState('24');
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const group = useMemo<ScanGroup | undefined>(
    () => result.groups.find((item) => String(item.prefix) === String(groupPrefix)) || result.groups[0],
    [result, groupPrefix],
  );
  const rule = useMemo<ScanRule>(() => {
    if (ruleId === 'custom') {
      return {
        id: 'custom',
        label: '自定义',
        regex: customRegex || DEFAULT_CUSTOM_REGEX,
        frameGroup: customFrameGroup,
        prefixGroup: customPrefixGroup,
      };
    }
    if (ruleId === 'auto') {
      return {
        id: 'auto-detect',
        label: '自动检测',
        regex: detection?.regex || result.autoRule?.regex || DEFAULT_CUSTOM_REGEX,
        frameGroup: detection?.frameGroup || result.autoRule?.frameGroup || 2,
        prefixGroup: detection?.prefixGroup || result.autoRule?.prefixGroup || 1,
      };
    }
    return result.rules.find((item) => item.id === ruleId) || result.rules[0];
  }, [customFrameGroup, customPrefixGroup, customRegex, detection, result.autoRule, result.rules, ruleId]);

  useEffect(() => {
    settingsApi
      .getSettings()
      ?.then((settings: AppSettings) => {
        if (settings.import?.defaultHold) setHold(settings.import.defaultHold);
        if (settings.import?.fps) setFps(settings.import.fps);
        if (settings.import?.customRegex) setCustomRegex(settings.import.customRegex);
        if (settings.import?.customFrameGroup) setCustomFrameGroup(settings.import.customFrameGroup);
        if (settings.import?.customPrefixGroup != null) setCustomPrefixGroup(settings.import.customPrefixGroup);
      })
      ?.catch(() => undefined);
  }, []);

  const applyScan = (next: ScanResult) => {
    setResult(next);
    setDetection(next.detection);
    setGroupPrefix(next.detection?.prefix ?? next.groups[0]?.prefix ?? '');
    if (!next.groups.length) setError('该规则没有匹配到任何文件，请检查正则与捕获组。');
  };

  const analyzeWith = async (nextRule: ScanRule) => {
    setAnalyzing(true);
    setError('');
    try {
      const next = await filesApi.analyzeImages(result.sessionId, nextRule);
      setResult(next);
      setGroupPrefix(next.groups[0]?.prefix || '');
      if (!next.groups.length) setError('该规则没有匹配到任何文件，请检查正则与捕获组。');
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setAnalyzing(false);
    }
  };

  const runDetection = async (nextMode: number) => {
    if (!filesApi.hasApi()) return;
    setAnalyzing(true);
    setError('');
    try {
      const next = await filesApi.detectNaming(result.sessionId, nextMode);
      applyScan(next);
      setMode(nextMode);
      setRuleId('auto');
      if (!next.detection?.available) setError('这个取数字方式没有识别出序列，请换一种，或改用自定义正则。');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const changeRule = async (nextId: string) => {
    if (nextId === 'custom') {
      setRuleId('custom');
      if (detection?.available) {
        setCustomRegex(detection.regex);
        setCustomPrefixGroup(detection.prefixGroup);
        setCustomFrameGroup(detection.frameGroup);
      }
      return;
    }
    if (nextId === 'auto') {
      setRuleId('auto');
      if (detection?.available) await runDetection(mode);
      return;
    }
    setRuleId(nextId);
    const nextRule = result.rules.find((item) => item.id === nextId);
    if (nextRule) await analyzeWith(nextRule);
  };

  const doImport = async () => {
    if (!group) return;
    setBusy(true);
    setError('');
    try {
      const source = (await filesApi.commitImages({
        sessionId: result.sessionId,
        prefix: group.prefix,
        rule,
        hold,
        fps,
      })) as ImageSource;
      if (ruleId === 'custom') {
        settingsApi
          .updateSettings({
            import: { customRegex, customFrameGroup, customPrefixGroup },
          })
          ?.catch(() => undefined);
      }
      onImported(source);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const custom = ruleId === 'custom';
  const auto = ruleId === 'auto';
  const currentDetection = detection;
  const segments = currentDetection?.segments?.length
    ? currentDetection.segments
    : currentDetection
      ? [{ indexFromEnd: 0, text: currentDetection.sampleFrameText, prefix: currentDetection.prefix }]
      : [];

  return (
    <div className="modal-overlay">
      <div className="modal import-modal">
        <header className="modal-header">
          <div>{tx('导入序列帧')}</div>
          <button className="icon-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="modal-body">
          <div className="import-summary">
            <div>
              <b>{result.files.length}</b>
              <span className="muted"> {tx('个文件')}</span>
            </div>
            <div className="muted">
              {result.folderLabel} · {result.groups.length} 个图层组
            </div>
          </div>
          <div className="form-grid">
            <label>{tx('图层组')}</label>
            <select value={groupPrefix} onChange={(event) => setGroupPrefix(event.target.value)}>
              {result.groups.map((item) => (
                <option key={item.prefix} value={item.prefix}>
                  {item.prefix || '（无前缀）'} · {item.count} 张 · {item.firstFrame}–{item.lastFrame}
                </option>
              ))}
              {!result.groups.length && <option value="">{tx('（没有匹配的图层组）')}</option>}
            </select>
            <label>{tx('命名规则')}</label>
            <select value={ruleId} onChange={(event) => void changeRule(event.target.value)}>
              <option value="auto" disabled={!currentDetection?.available}>
                {tx('自动检测（推荐）')}
              </option>
              {result.rules.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
              <option value="custom">{tx('自定义正则…')}</option>
            </select>
          </div>

          {auto && currentDetection && (
            <div className={`detect-card${currentDetection.available ? '' : ' bad'}`}>
              <div className="detect-head">
                <span className="detect-dot" />
                <b>{tx('自动检测')}</b>
                <span className="muted small">
                  {currentDetection.available
                    ? `已匹配 ${currentDetection.matched} / ${currentDetection.total} 个文件`
                    : '没有识别出序列'}
                </span>
                {analyzing && <span className="muted small">{tx('识别中…')}</span>}
              </div>
              <div className="detect-grid">
                <span>{tx('检测到前缀')}</span>
                <code>{currentDetection.prefix || '（无前缀）'}</code>
                <span>{tx('检测到帧号')}</span>
                <code>{currentDetection.sampleFrameText || '—'}</code>
                <span>{tx('检测到序列范围')}</span>
                <code>
                  {currentDetection.available ? `${currentDetection.firstFrame} 到 ${currentDetection.lastFrame}` : '—'}
                </code>
              </div>
              <div className="detect-mode">
                <span className="muted small">{tx('帧号取哪段数字')}</span>
                <div className="seg">
                  {segments.map((seg) => (
                    <button
                      key={seg.indexFromEnd}
                      type="button"
                      className={mode === seg.indexFromEnd ? 'active' : ''}
                      disabled={analyzing}
                      title={tx(`把倒数第 ${seg.indexFromEnd + 1} 段数字 ${seg.text} 当作帧号；它前面的文字作为前缀`)}
                      onClick={() => void runDetection(seg.indexFromEnd)}
                    >
                      {seg.text}
                      <span className="seg-note">{seg.indexFromEnd === 0 ? '末尾' : `倒${seg.indexFromEnd + 1}`}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="muted small">
                {segments.length > 1
                  ? '文件名含多段数字：点选哪一段是帧号，其余部分归入前缀或忽略。'
                  : '识别不对？切换取数字的位置，或改用“自定义正则…”微调。'}
              </div>
              {currentDetection &&
                currentDetection.available &&
                currentDetection.uniqueFrames < currentDetection.count && (
                  <div className="detect-warn">
                    这段数字在 {currentDetection.count} 个文件里只出现了 {currentDetection.uniqueFrames}{' '}
                    种，不能当作帧号；请换一段。
                  </div>
                )}
            </div>
          )}

          {custom && (
            <>
              <div className="form-grid">
                <label>{tx('正则表达式')}</label>
                <div className="custom-rule-row">
                  <input
                    className="text-input"
                    spellCheck={false}
                    value={customRegex}
                    onChange={(event) => setCustomRegex(event.target.value)}
                    placeholder="^([A-Za-z]+)[-_]?(\\d+)$"
                  />
                  <span className="muted small">{tx('帧号组')}</span>
                  <input
                    className="tiny-input"
                    type="number"
                    min={1}
                    max={9}
                    value={customFrameGroup}
                    onChange={(event) => setCustomFrameGroup(Math.max(1, Number(event.target.value) || 1))}
                  />
                  <span className="muted small">{tx('层号组')}</span>
                  <input
                    className="tiny-input"
                    type="number"
                    min={0}
                    max={9}
                    value={customPrefixGroup}
                    onChange={(event) => setCustomPrefixGroup(Math.max(0, Number(event.target.value) || 0))}
                  />
                  <button className="mini-btn" disabled={analyzing} onClick={() => void analyzeWith(rule)}>
                    {tx(analyzing ? '应用中…' : '应用')}
                  </button>
                </div>
                <span />
                <span className="muted small">
                  {detection?.available
                    ? '已按自动检测结果填入正则，可直接修改后点“应用”。'
                    : '没有可用的自动检测结果，请手动填写正则。'}
                </span>
              </div>
            </>
          )}

          <div className="form-grid import-secondary">
            <label>{tx('一拍几')}</label>
            <div className="inline">
              <input
                type="number"
                min={1}
                max={999}
                value={hold}
                onChange={(event) => setHold(Math.max(1, Number(event.target.value) || 1))}
              />
              <span className="muted small">{tx('导入后可在片段面板逐张修改')}</span>
            </div>
            <label>{tx('帧率')}</label>
            <select value={fps} onChange={(event) => setFps(event.target.value)}>
              {['24', '25', '30', '23.976', '29.97', '60'].map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          {group && (
            <div className="import-preview">
              <div className="preview-head">
                <span>{tx('帧号')}</span>
                <span>{tx('文件名')}</span>
              </div>
              {group.sample.slice(0, 6).map((item) => (
                <div className="preview-row" key={item.id}>
                  <span>{item.frameNumber}</span>
                  <span>{item.name}</span>
                </div>
              ))}
              {group.missingCount > 0 && <div className="warn-line">缺帧 {group.missingCount} 个；播放时显示黑帧</div>}
              {group.duplicates.length > 0 && <div className="error-line">{tx('存在重复帧号，不能导入')}</div>}
            </div>
          )}
          {error && <div className="error-line">{error}</div>}
        </div>
        <footer className="modal-footer">
          <button className="mini-btn" onClick={onClose}>
            {tx('取消')}
          </button>
          <button
            className="primary-btn"
            disabled={busy || analyzing || !group || group.duplicates.length > 0 || group.tooLarge}
            onClick={() => void doImport()}
          >
            {tx(busy ? '导入中…' : '导入并加入轨道')}
          </button>
        </footer>
      </div>
    </div>
  );
}
