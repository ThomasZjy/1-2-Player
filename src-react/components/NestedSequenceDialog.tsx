import { useMemo, useState } from 'react';
import { useEditorStore } from '../store/editorStore';
import { translatePhrase } from '../lib/i18n';
import type { Sequence, SequenceClip } from '../types';

const tx = translatePhrase;

interface Props {
  clipId: string;
  onClose: () => void;
}

interface StackItem {
  sequenceId: string;
  name: string;
}

function findClip(project: ReturnType<typeof useEditorStore.getState>['project'], clipId: string) {
  for (const track of project.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { clip, track };
  }
  return null;
}

export default function NestedSequenceDialog({ clipId, onClose }: Props) {
  const project = useEditorStore((state) => state.project);
  const dissolveNestedSequence = useEditorStore((state) => state.dissolveNestedSequence);
  const selectClip = useEditorStore((state) => state.selectClip);
  const setCurrentFrame = useEditorStore((state) => state.setCurrentFrame);
  const root = useMemo(() => findClip(project, clipId), [project, clipId]);
  const rootClip = root?.clip;
  const rootSequence = rootClip?.type === 'sequence'
    ? (project.sequences || []).find((item) => item.id === rootClip.sequenceId)
    : undefined;
  const [stack, setStack] = useState<StackItem[]>(() => rootSequence ? [{ sequenceId: rootSequence.id, name: rootSequence.name }] : []);
  const current = stack.length ? (project.sequences || []).find((item) => item.id === stack[stack.length - 1].sequenceId) : rootSequence;

  const openChild = (clip: SequenceClip) => {
    const sequence = (project.sequences || []).find((item) => item.id === clip.sequenceId);
    if (!sequence) return;
    setStack((items) => [...items, { sequenceId: sequence.id, name: sequence.name }]);
  };

  const locate = (clip: { start: number; id: string }) => {
    selectClip(clip.id);
    setCurrentFrame(clip.start);
    onClose();
  };

  if (!rootClip || rootClip.type !== 'sequence' || !rootSequence) {
    return null;
  }

  return (
    <div className="modal-overlay" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="nested-dialog" onPointerDown={(event) => event.stopPropagation()}>
        <header className="nested-head">
          <div>
            <b>{tx('集合单轨')}</b>
            <span>{tx('双击内层集合继续进入；面包屑可返回上层')}</span>
          </div>
          <button className="mini-btn" onClick={onClose}>{tx('关闭')}</button>
        </header>
        <nav className="nested-breadcrumb">
          <button className="mini-btn" onClick={() => setStack([])}>{tx('主时间线')}</button>
          {stack.map((item, index) => (
            <span key={item.sequenceId + index}>
              <i>›</i>
              <button className="mini-btn" onClick={() => setStack(stack.slice(0, index + 1))}>{item.name}</button>
            </span>
          ))}
        </nav>
        <div className="nested-tracks">
          {current ? (
            current.tracks.map((track) => (
              <div className="nested-track" key={track.id}>
                <div className="nested-track-head">
                  <b>{track.name}</b>
                  <span>{track.clips.length} {tx('段')}</span>
                </div>
                <div className="nested-lane">
                  {track.clips.map((clip) => (
                    <button
                      key={clip.id}
                      className={`nested-clip ${clip.type}${clip.type === 'sequence' ? ' sequence' : ''}`}
                      style={{ left: `${clip.start * 4}px`, width: `${Math.max(34, clip.duration * 4)}px` }}
                      title={clip.type === 'sequence' ? tx('双击进入下一层') : tx('点击定位到时间线')}
                      onClick={() => {
                        if (clip.type === 'sequence') return;
                        locate(clip);
                      }}
                      onDoubleClick={() => { if (clip.type === 'sequence') openChild(clip as SequenceClip); }}
                    >
                      <b>{clip.name}</b>
                      <span>{clip.duration}f</span>
                    </button>
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className="nested-empty">{tx('集合已失效')}</div>
          )}
        </div>
        <footer className="nested-foot">
          <span>{current ? `${current.tracks.length} ${tx('轨')}` : ''} · {tx('该窗口用于查看层级；拖拽编辑仍在主时间线')}</span>
          <button
            className="mini-btn"
            onClick={() => {
              if (dissolveNestedSequence(clipId)) onClose();
            }}
          >{tx('解散当前集合')}</button>
        </footer>
      </div>
    </div>
  );
}
