import { useEffect, useState } from 'react';
import type { EffectPreset } from '../types';
import { EFFECT_PRESETS, mirrorKey, type MirrorAxis } from '../lib/effects';
import { canEditEffects } from '../lib/modePermissions';
import { useT, translatePhrase } from '../lib/i18n';
import { useEditorStore } from '../store/editorStore';

type Category = 'visual' | 'audio' | 'transition';
type AudioPreset = 'audioFadeIn' | 'audioFadeOut' | 'audioFadeInOut' | 'audioFadeOutIn';
type TransitionPreset = 'dissolve' | 'black' | 'slideLeft' | 'slideRight' | 'wipeLeft' | 'white';

const AUDIO_PRESETS: { id: AudioPreset; label: string; hint: string }[] = [
  { id: 'audioFadeIn', label: '音频淡入', hint: '从静音到原音量' },
  { id: 'audioFadeOut', label: '音频淡出', hint: '到片段末尾渐隐' },
  { id: 'audioFadeInOut', label: '音频淡入淡出', hint: '两端各 12 帧' },
  { id: 'audioFadeOutIn', label: '音频淡出淡入', hint: '中间低、两端高' },
];
const TRANSITIONS: { id: TransitionPreset; label: string }[] = [
  { id: 'dissolve', label: '叠化' },
  { id: 'black', label: '黑场' },
  { id: 'slideLeft', label: '左滑' },
  { id: 'slideRight', label: '右滑' },
  { id: 'wipeLeft', label: '划像' },
  { id: 'white', label: '白场' },
];

function MirrorIcon({ axis }: { axis: MirrorAxis }) {
  return axis === 'x' ? (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M8 1.5v13" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" opacity=".5" fill="none" />
      <path d="M6.2 3.8 1.8 8l4.4 4.2V3.8Z" fill="currentColor" opacity=".45" />
      <path d="M9.8 3.8 14.2 8l-4.4 4.2V3.8Z" fill="currentColor" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M1.5 8h13" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" opacity=".5" fill="none" />
      <path d="M3.8 6.2 8 1.8l4.2 4.4H3.8Z" fill="currentColor" opacity=".45" />
      <path d="M3.8 9.8 8 14.2l4.2-4.4H3.8Z" fill="currentColor" />
    </svg>
  );
}

export default function EffectsPanel() {
  useT();
  const tx = translatePhrase;
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const selectedTrackId = useEditorStore((s) => s.selectedTrackId);
  const applyClipEffect = useEditorStore((s) => s.applyClipEffect);
  const applyTrackEffect = useEditorStore((s) => s.applyTrackEffect);
  const applyTrackAudioFade = useEditorStore((s) => s.applyTrackAudioFade);
  const setClipFade = useEditorStore((s) => s.setClipFade);
  const toggleClipMirror = useEditorStore((s) => s.toggleClipMirror);
  const toggleTrackMirror = useEditorStore((s) => s.toggleTrackMirror);
  const editorMode = useEditorStore((s) => s.editorMode);
  const selected = project.tracks
    .flatMap((track) => track.clips.map((clip) => ({ clip, track })))
    .find((item) => item.clip.id === selectedClipId);
  const selectedTrack = project.tracks.find((track) => track.id === selectedTrackId) || selected?.track;
  const [category, setCategory] = useState<Category>('visual');
  const [strength, setStrength] = useState(70);
  const [active, setActive] = useState<string>('');
  const [notice, setNotice] = useState('');
  const [targetMode, setTargetMode] = useState<'auto' | 'clip' | 'track'>('auto');
  // 切换片段/轨道/目标时清掉上一次操作的提示，避免在音频轨上还显示“整轨关闭水平镜像”等旧文案。
  useEffect(() => {
    setNotice('');
  }, [selectedClipId, selectedTrackId, targetMode]);
  const autoTrack = !!selectedTrack && (!selected || selected.track.id !== selectedTrack.id);
  const useTrack = targetMode === 'track' || (targetMode === 'auto' && autoTrack);
  const canApply = category === 'transition' ? false : useTrack ? !!selectedTrack : !!selected;
  // 镜像按当前“效果目标”（自动/片段/整轨）求值；音频片段与音频轨没有画面可镜像。
  const visualClips = useTrack
    ? selectedTrack
      ? selectedTrack.clips.filter((clip) => clip.type !== 'audio')
      : []
    : selected && selected.clip.type !== 'audio'
      ? [selected.clip]
      : [];
  const canMirror = category === 'visual' && visualClips.length > 0 && canEditEffects(editorMode);
  const mirrorOn = (axis: MirrorAxis) =>
    visualClips.length > 0 && visualClips.every((clip) => !!clip.transform?.[mirrorKey(axis)]);
  const mirrorX = mirrorOn('x');
  const mirrorY = mirrorOn('y');

  const toggleMirror = (axis: MirrorAxis) => {
    if (!canMirror) {
      setNotice(tx('先选择带画面的片段或轨道'));
      return;
    }
    const nextOn = !mirrorOn(axis);
    const label = `${useTrack ? '整轨' : '片段'}${nextOn ? '开启' : '关闭'}${axis === 'x' ? '水平' : '垂直'}镜像`;
    if (useTrack) {
      if (!selectedTrack) return;
      toggleTrackMirror(selectedTrack.id, axis);
    } else if (selected) {
      toggleClipMirror(selected.clip.id, axis);
    } else {
      return;
    }
    setNotice(tx(label));
  };

  const apply = (id: string) => {
    if (useTrack) {
      if (!selectedTrack) {
        setNotice(tx('先在时间线选择轨道'));
        return;
      }
      if (category === 'transition') {
        setNotice(tx('转场在审片序列的段间设置，不在轨道上'));
        return;
      }
      if (category === 'visual' && selectedTrack.type === 'audio') {
        setNotice(tx('音频轨道没有画面效果'));
        return;
      }
      if (category === 'audio') {
        const len = 12;
        const fadeIn = id === 'audioFadeOut' ? 0 : len;
        const fadeOut = id === 'audioFadeIn' ? 0 : len;
        applyTrackAudioFade(selectedTrack.id, fadeIn, fadeOut);
        setNotice(tx('已应用到整条轨道'));
        return;
      }
      applyTrackEffect(selectedTrack.id, id as EffectPreset, strength);
      setNotice(tx('已应用到整条轨道'));
      return;
    }
    if (!selected) {
      setNotice(tx('先在时间线选择片段或轨道'));
      return;
    }
    if (category === 'transition') {
      setNotice(tx('转场在审片序列的段间设置，不在单个片段上'));
      return;
    }
    if (category === 'audio') {
      if (selected.clip.type === 'images') {
        setNotice(tx('图片片段没有音频'));
        return;
      }
      const len = Math.min(12, Math.max(1, selected.clip.duration));
      const patch =
        id === 'audioFadeIn'
          ? { fadeIn: len, fadeOut: 0 }
          : id === 'audioFadeOut'
            ? { fadeIn: 0, fadeOut: len }
            : { fadeIn: len, fadeOut: len };
      setClipFade(selected.clip.id, patch);
      setNotice(tx('已应用到所选片段'));
      return;
    }
    applyClipEffect(selected.clip.id, id as EffectPreset, strength);
    setNotice(tx('已应用到所选片段'));
  };

  return (
    <div className="effects-panel">
      <div className="effects-panel-head">
        <div>
          <b>{tx('效果库')}</b>
          <span className="muted small">{tx('画面 / 音频 / 转场')}</span>
        </div>
      </div>
      <div className="effects-cats">
        {(['visual', 'audio', 'transition'] as Category[]).map((item) => (
          <button
            key={item}
            className={category === item ? 'active' : ''}
            onClick={() => {
              setCategory(item);
              setTargetMode('auto');
              setActive('');
              setNotice('');
            }}
          >
            {tx(item === 'visual' ? '画面' : item === 'audio' ? '音频' : '转场')}
          </button>
        ))}
      </div>
      <div className="effects-target">
        <span className="muted small">{tx('目标')}</span>
        {category !== 'transition' && (
          <div className="effects-target-modes" role="group" aria-label={tx('效果目标')}>
            {(['auto', 'clip', 'track'] as const).map((mode) => (
              <button
                key={mode}
                className={targetMode === mode ? 'active' : ''}
                disabled={(mode === 'clip' && !selected) || (mode === 'track' && !selectedTrack)}
                onClick={() => {
                  setTargetMode(mode);
                  setNotice('');
                }}
              >
                {tx(mode === 'auto' ? '自动' : mode === 'clip' ? '片段' : '整轨')}
              </button>
            ))}
          </div>
        )}
        <b>{useTrack ? selectedTrack?.name || tx('未选择轨道') : selected?.clip.name || tx('未选择片段')}</b>
        {useTrack && selectedTrack && (
          <span className="muted small">
            {selectedTrack.clips.length} {tx('片段')}
          </span>
        )}
        {!useTrack && selected && (
          <span className="muted small">
            {selected.track.name} · {selected.clip.duration} {tx('帧')}
          </span>
        )}
        <span className="effects-target-hint muted small">{useTrack ? tx('整轨 · 一次撤销') : tx('仅当前片段')}</span>
      </div>
      {category === 'visual' && (
        <div className="effects-mirror" role="group" aria-label={tx('画面镜像')}>
          <div className="effects-mirror-head">
            <span>{tx('画面镜像')}</span>
            <span className="muted small">{tx('单击切换 · 不随预设重置')}</span>
          </div>
          <div className="effects-mirror-btns">
            {(['x', 'y'] as const).map((axis) => {
              const on = axis === 'x' ? mirrorX : mirrorY;
              return (
                <button
                  key={axis}
                  type="button"
                  data-mirror={axis}
                  aria-pressed={on}
                  className={`mirror-btn${on ? ' active' : ''}`}
                  disabled={!canMirror}
                  title={tx(
                    axis === 'x'
                      ? '水平镜像：左右翻转当前目标，围绕画面中心；与预设、旋转、裁剪叠加生效'
                      : '垂直镜像：上下翻转当前目标，围绕画面中心；与预设、旋转、裁剪叠加生效',
                  )}
                  onClick={() => toggleMirror(axis)}
                >
                  <MirrorIcon axis={axis} />
                  <span>{tx(axis === 'x' ? '水平镜像' : '垂直镜像')}</span>
                  <em>{on ? tx('开') : tx('关')}</em>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="effects-grid">
        {category === 'visual' &&
          EFFECT_PRESETS.filter((item) => item.id !== 'none').map((item) => (
            <button
              key={item.id}
              draggable
              data-effect={item.id}
              className={`effect-card${active === item.id ? ' active' : ''}`}
              onDragStart={(e) => e.dataTransfer.setData('text/x-p12-effect', item.id)}
              onClick={() => setActive(item.id)}
              onDoubleClick={() => apply(item.id)}
            >
              <b>{tx(item.label)}</b>
              <span>{tx(item.hint)}</span>
            </button>
          ))}
        {category === 'audio' &&
          AUDIO_PRESETS.map((item) => (
            <button
              key={item.id}
              draggable
              data-effect={item.id}
              className={`effect-card${active === item.id ? ' active' : ''}`}
              onDragStart={(e) => e.dataTransfer.setData('text/x-p12-audio-effect', item.id)}
              onClick={() => setActive(item.id)}
              onDoubleClick={() => apply(item.id)}
            >
              <b>{tx(item.label)}</b>
              <span>{tx(item.hint)}</span>
            </button>
          ))}
        {category === 'transition' &&
          TRANSITIONS.map((item) => (
            <button key={item.id} className="effect-card" onClick={() => apply(item.id)}>
              <b>{tx(item.label)}</b>
              <span>{tx('在审片序列段间应用')}</span>
            </button>
          ))}
      </div>
      {category === 'visual' && (
        <label className="effects-strength">
          {tx('强度')}{' '}
          <input
            type="range"
            min={10}
            max={100}
            value={strength}
            onChange={(e) => setStrength(Number(e.target.value))}
          />{' '}
          <span>{strength}%</span>
        </label>
      )}
      <div className="effects-panel-foot">
        <span className="muted small" title={notice || tx('双击预设应用；镜像单击切换；也能拖到片段')}>
          {notice || tx('双击预设应用；镜像单击切换；也能拖到片段')}
        </span>
        <button className="primary-btn" disabled={!canApply || !active} onClick={() => apply(active)}>
          {useTrack ? tx('应用到整轨') : tx('应用到片段')}
        </button>
      </div>
    </div>
  );
}
