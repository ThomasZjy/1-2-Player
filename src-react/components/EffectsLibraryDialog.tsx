import { useState } from 'react';
import type { EffectPreset } from '../types';
import { EFFECT_PRESETS } from '../lib/effects';
import { useT, translatePhrase } from '../lib/i18n';
import { useEditorStore } from '../store/editorStore';

interface Props { onClose: () => void; }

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
  { id: 'dissolve', label: '叠化' }, { id: 'black', label: '黑场' },
  { id: 'slideLeft', label: '左滑' }, { id: 'slideRight', label: '右滑' },
  { id: 'wipeLeft', label: '划像' }, { id: 'white', label: '白场' },
];

export default function EffectsLibraryDialog({ onClose }: Props) {
  useT();
  const tx = translatePhrase;
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const applyClipEffect = useEditorStore((s) => s.applyClipEffect);
  const setClipFade = useEditorStore((s) => s.setClipFade);
  const selected = project.tracks.flatMap((track) => track.clips.map((clip) => ({ clip, track }))).find((item) => item.clip.id === selectedClipId);
  const [category, setCategory] = useState<Category>('visual');
  const [strength, setStrength] = useState(70);
  const [active, setActive] = useState<string>('');
  const [notice, setNotice] = useState('');

  const apply = (id: string) => {
    if (!selected) { setNotice(tx('先在时间线选择一个片段')); return; }
    if (category === 'transition') { setNotice(tx('转场在审片序列的段间设置，不在单个片段上')); return; }
    if (category === 'audio') {
      if (selected.clip.type === 'images') { setNotice(tx('图片片段没有音频')); return; }
      const len = Math.min(12, Math.max(1, selected.clip.duration));
      const patch = id === 'audioFadeIn' ? { fadeIn: len, fadeOut: 0 }
        : id === 'audioFadeOut' ? { fadeIn: 0, fadeOut: len }
        : { fadeIn: len, fadeOut: len };
      setClipFade(selected.clip.id, patch);
      setNotice(tx('已应用到所选片段'));
      return;
    }
    applyClipEffect(selected.clip.id, id as EffectPreset, strength);
    setNotice(tx('已应用到所选片段'));
  };

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="effects-library" role="dialog" aria-label={tx('效果库')}>
        <div className="effects-head">
          <div><b>{tx('效果库')}</b><span className="muted small">{tx('画面 / 音频 / 转场统一入口')}</span></div>
          <button className="mini-btn" onClick={onClose}>{tx('关闭')}</button>
        </div>
        <div className="effects-body">
          <aside className="effects-cats">
            {(['visual', 'audio', 'transition'] as Category[]).map((item) => (
              <button key={item} className={category === item ? 'active' : ''} onClick={() => { setCategory(item); setActive(''); setNotice(''); }}>
                {tx(item === 'visual' ? '画面' : item === 'audio' ? '音频' : '转场')}
              </button>
            ))}
            <div className="effects-tip">{tx('选中片段后点应用；也可把效果拖到时间线片段上。')}</div>
          </aside>
          <section className="effects-main">
            <div className="effects-target">
              <span className="muted small">{tx('当前片段')}</span>
              <b>{selected?.clip.name || tx('未选择')}</b>
              {selected && <span className="muted small">{selected.track.name} · {selected.clip.duration} {tx('帧')}</span>}
            </div>
            <div className="effects-grid">
              {category === 'visual' && EFFECT_PRESETS.filter((item) => item.id !== 'none').map((item) => (
                <button key={item.id} draggable data-effect={item.id} className={`effect-card${active === item.id ? ' active' : ''}`}
                  onDragStart={(e) => e.dataTransfer.setData('text/x-p12-effect', item.id)}
                  onClick={() => setActive(item.id)} onDoubleClick={() => apply(item.id)}>
                  <b>{tx(item.label)}</b><span>{tx(item.hint)}</span>
                </button>
              ))}
              {category === 'audio' && AUDIO_PRESETS.map((item) => (
                <button key={item.id} draggable data-effect={item.id} className={`effect-card${active === item.id ? ' active' : ''}`}
                  onDragStart={(e) => e.dataTransfer.setData('text/x-p12-audio-effect', item.id)}
                  onClick={() => setActive(item.id)} onDoubleClick={() => apply(item.id)}>
                  <b>{tx(item.label)}</b><span>{tx(item.hint)}</span>
                </button>
              ))}
              {category === 'transition' && TRANSITIONS.map((item) => (
                <button key={item.id} className="effect-card" onClick={() => apply(item.id)}>
                  <b>{tx(item.label)}</b><span>{tx('在审片序列段间应用')}</span>
                </button>
              ))}
            </div>
            {category === 'visual' && (
              <label className="effects-strength">{tx('强度')} <input type="range" min={10} max={100} value={strength} onChange={(e) => setStrength(Number(e.target.value))} /> <span>{strength}%</span></label>
            )}
          </section>
        </div>
        <div className="effects-foot">
          <span className="muted small">{notice || tx('双击卡片可直接应用')}</span>
          <div className="spacer" />
          <button className="mini-btn" onClick={onClose}>{tx('取消')}</button>
          <button className="primary-btn" disabled={!selected || !active || category === 'transition'} onClick={() => apply(active)}>{tx('应用到所选片段')}</button>
        </div>
      </div>
    </div>
  );
}
