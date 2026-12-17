import { useEffect, useState } from 'react';
import type { ChromaKeySettings } from '../types';
import { BLUE_COLOR, GREEN_COLOR, defaultChromaKey, normalizeChromaKey } from '../../shared/chromaKey.js';
import { canEditEffects } from '../lib/modePermissions';
import { useEditorStore } from '../store/editorStore';

const OFF_DEFAULTS: ChromaKeySettings = { enabled: false, color: GREEN_COLOR, tolerance: 44, softness: 14, spill: 60 };

type TargetMode = 'auto' | 'clip' | 'track';

/** 超级键（色键抠像）：绿幕/蓝幕/自定义键色 + 容差/柔边/溢色；片段或整轨；每次变更一步可撤销。 */
export default function ChromaKeyPanel() {
  const project = useEditorStore((state) => state.project);
  const selectedClipId = useEditorStore((state) => state.selectedClipId);
  const selectedTrackId = useEditorStore((state) => state.selectedTrackId);
  const scopeSequenceId = useEditorStore((state) => state.scopeSequenceId);
  const editorMode = useEditorStore((state) => state.editorMode);
  const setClipChromaKey = useEditorStore((state) => state.setClipChromaKey);
  const applyTrackChromaKey = useEditorStore((state) => state.applyTrackChromaKey);
  const [targetMode, setTargetMode] = useState<TargetMode>('auto');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setNotice('');
  }, [selectedClipId, selectedTrackId, targetMode]);

  const tracks = scopeSequenceId
    ? (project.sequences || []).find((item) => item.id === scopeSequenceId)?.tracks || []
    : project.tracks;
  const selected = tracks
    .flatMap((track) => track.clips.map((clip) => ({ clip, track })))
    .find((item) => item.clip.id === selectedClipId);
  const selectedTrack = tracks.find((track) => track.id === selectedTrackId) || selected?.track || null;
  const autoTrack = !!selectedTrack && (!selected || selected.track.id !== selectedTrack.id);
  const useTrack = targetMode === 'track' || (targetMode === 'auto' && autoTrack);
  const visualClips = useTrack
    ? selectedTrack
      ? selectedTrack.clips.filter((clip) => clip.type !== 'audio')
      : []
    : selected && selected.clip.type !== 'audio'
      ? [selected.clip]
      : [];
  const targetClip = visualClips[0] || null;
  const canEdit = visualClips.length > 0 && canEditEffects(editorMode);
  const stored = currentTargetKey(visualClips);
  const current = stored || OFF_DEFAULTS;
  const enabled = !!stored && stored.enabled;
  const isGreen = enabled && current.color === GREEN_COLOR;
  const isBlue = enabled && current.color === BLUE_COLOR;

  const apply = (patch: Partial<ChromaKeySettings>, label: string) => {
    if (!canEdit) {
      setNotice('先选择带画面的片段或轨道');
      return;
    }
    const next = normalizeChromaKey({ ...current, ...patch });
    if (!next) return;
    if (useTrack) {
      if (!selectedTrack) return;
      applyTrackChromaKey(selectedTrack.id, next);
    } else if (selected) {
      setClipChromaKey(selected.clip.id, next);
    }
    setNotice(label);
  };
  const clear = () => {
    if (!canEdit) {
      setNotice('先选择带画面的片段或轨道');
      return;
    }
    if (useTrack) {
      if (!selectedTrack) return;
      applyTrackChromaKey(selectedTrack.id, null);
    } else if (selected) {
      setClipChromaKey(selected.clip.id, null);
    }
    setNotice(useTrack ? '已清除整轨超级键' : '已清除片段超级键');
  };
  const targetLabel = useTrack
    ? selectedTrack
      ? '整轨 · ' + (selectedTrack.name || '未命名轨道') + ' · ' + visualClips.length + ' 个画面片段'
      : '整轨 · 先选择轨道'
    : targetClip
      ? '片段 · ' + targetClip.name
      : '片段 · 先选择带画面的片段';

  return (
    <section className="chroma-key-panel" data-chroma-panel>
      <h2 className="section-head">
        <span>超级键</span>
        <span className="muted small">色键抠像</span>
      </h2>
      <div className="ck-target">
        <span className="muted small">目标</span>
        <div className="effects-target-modes ck-target-modes" role="group" aria-label="抠像目标">
          {(['auto', 'clip', 'track'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              data-ck-target={mode}
              className={targetMode === mode ? 'active' : ''}
              aria-pressed={targetMode === mode}
              onClick={() => setTargetMode(mode)}
            >
              {mode === 'auto' ? '自动' : mode === 'clip' ? '片段' : '整轨'}
            </button>
          ))}
        </div>
      </div>
      <div className="ck-target-line" data-ck-target-label>
        {targetLabel}
      </div>
      {!targetClip && (
        <p className="ck-empty muted small">
          超级键只作用于视频、序列帧、嵌套画面或 FBX 等带画面的片段。请先在时间线选择一个带画面的片段或视频轨。
        </p>
      )}
      {targetClip && (
        <>
          <div className="ck-power-row">
            <div className="ck-power-text">
              <b>启用超级键</b>
              <span className="muted small">
                {enabled ? '已开启 · 预览与导出实时生效' : '已关闭 · 启用后自动抠掉键色'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              data-ck-enable
              data-ck-enabled={enabled ? 'true' : 'false'}
              className={'ck-switch' + (enabled ? ' active' : '')}
              disabled={!canEdit}
              onClick={() => apply({ enabled: !enabled }, enabled ? '已关闭超级键' : '已启用超级键')}
            >
              <i />
              <span>{enabled ? '已开启' : '已关闭'}</span>
            </button>
          </div>
          <div className="ck-presets" role="group" aria-label="键色预设">
            <button
              type="button"
              data-ck-preset="green"
              aria-pressed={isGreen}
              className={'ck-preset' + (isGreen ? ' active' : '')}
              disabled={!canEdit}
              title="绿幕：键色 #00B140，容差 44、柔边 14、溢色 60"
              onClick={() =>
                apply({ enabled: true, color: GREEN_COLOR, tolerance: 44, softness: 14, spill: 60 }, '已套用绿幕超级键')
              }
            >
              <i style={{ background: GREEN_COLOR }} />
              <span>绿幕</span>
              <em>#00B140</em>
            </button>
            <button
              type="button"
              data-ck-preset="blue"
              aria-pressed={isBlue}
              className={'ck-preset' + (isBlue ? ' active' : '')}
              disabled={!canEdit}
              title="蓝幕：键色 #0047BB，容差 44、柔边 14、溢色 60"
              onClick={() =>
                apply({ enabled: true, color: BLUE_COLOR, tolerance: 44, softness: 14, spill: 60 }, '已套用蓝幕超级键')
              }
            >
              <i style={{ background: BLUE_COLOR }} />
              <span>蓝幕</span>
              <em>#0047BB</em>
            </button>
            <label
              className={'ck-custom' + (enabled && !isGreen && !isBlue ? ' active' : '')}
              title="自定义键色：点色块选取画面中的幕布颜色"
            >
              <input
                type="color"
                data-ck-color
                value={current.color}
                disabled={!canEdit}
                aria-label="自定义键色"
                onChange={(event) => apply({ enabled: true, color: event.target.value }, '已更新自定义键色')}
              />
              <span>{enabled && !isGreen && !isBlue ? '自定义' : '取色'}</span>
            </label>
          </div>
          <div className="ck-sliders">
            <CkSlider
              id="tolerance"
              label="容差"
              hint="越大，越多相近颜色被键掉"
              value={current.tolerance}
              disabled={!canEdit}
              onChange={(value) => apply({ tolerance: value, enabled: true }, '超级键 · 容差 ' + value)}
            />
            <CkSlider
              id="softness"
              label="柔边"
              hint="键色边缘的过渡宽度，避免锯齿"
              value={current.softness}
              disabled={!canEdit}
              onChange={(value) => apply({ softness: value, enabled: true }, '超级键 · 柔边 ' + value)}
            />
            <CkSlider
              id="spill"
              label="溢色抑制"
              hint="压掉主体边缘的绿/蓝反光"
              value={current.spill}
              disabled={!canEdit}
              onChange={(value) => apply({ spill: value, enabled: true }, '超级键 · 溢色抑制 ' + value)}
            />
          </div>
          <div className="ck-actions">
            <button
              type="button"
              className="mini-btn ghost-btn ck-clear"
              data-ck-clear
              disabled={!canEdit || !stored}
              onClick={clear}
            >
              清除抠像
            </button>
            <span className="ck-notice muted small" data-ck-notice>
              {notice || (enabled ? '已开启 · 调参可撤销' : '选绿幕或蓝幕即可一键抠像')}
            </span>
          </div>
          <p className="ck-note muted small">
            仅对所选画面生效；绿幕/蓝幕素材可直接用预设，实拍素材可微调容差与柔边。预览与导出共用同一套色键。4K
            导出可用，实时预览速度取决于本机性能。
          </p>
        </>
      )}
    </section>
  );
}

/** 整轨时取该轨首个非音频片段的设置作为显示值；若各片段不一致，以第一个为准，修改会统一整轨。 */
function currentTargetKey(clips: { chromaKey?: ChromaKeySettings }[]): ChromaKeySettings | null {
  if (!clips.length) return null;
  const first = clips[0];
  return normalizeChromaKey(first.chromaKey);
}

function CkSlider(props: {
  id: string;
  label: string;
  hint: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="ck-slider-row" title={props.hint}>
      <label htmlFor={'ck-' + props.id}>{props.label}</label>
      <input
        id={'ck-' + props.id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={Math.round(props.value)}
        data-ck-slider={props.id}
        aria-label={props.label}
        disabled={props.disabled}
        onChange={(event) => props.onChange(Number(event.target.value))}
      />
      <output>{Math.round(props.value)}</output>
    </div>
  );
}
