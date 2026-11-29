import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditorStore } from '../store/editorStore';
import { translatePhrase } from '../lib/i18n';
import { Compositor } from '../lib/compositor';
import type { Clip, Project, Sequence, SequenceClip, Track } from '../types';

const tx = translatePhrase;
const PX = 4;
const MIN_LANE = 560;

interface Props {
  clipId: string;
  onClose: () => void;
  embedded?: boolean;
}

interface StackItem {
  sequenceId: string;
  name: string;
}

interface DragState {
  mode: 'move' | 'trim-left' | 'trim-right';
  clipId: string;
  originX: number;
  start: number;
  duration: number;
  inFrame: number;
  hasInOut: boolean;
}

function findClip(project: Project, clipId: string) {
  for (const track of project.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) return { clip, track };
  }
  return null;
}

function sequenceTotal(sequence: Sequence | undefined) {
  if (!sequence) return 1;
  return Math.max(1, ...sequence.tracks.flatMap((track) => track.clips.map((clip) => clip.start + clip.duration)));
}

function clipHasInOut(clip: Clip): clip is Exclude<Clip, { type: 'images' }> {
  return 'inFrame' in clip && 'outFrame' in clip;
}

export default function NestedSequenceDialog({ clipId, onClose, embedded = false }: Props) {
  const project = useEditorStore((state) => state.project);
  const updateSequence = useEditorStore((state) => state.updateSequence);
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [frame, setFrame] = useState(0);
  const [message, setMessage] = useState('');
  const dragRef = useRef<DragState | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const compositorRef = useRef<Compositor | null>(null);
  const total = sequenceTotal(current);
  const selected = current?.tracks.flatMap((track) => track.clips).find((clip) => clip.id === selectedId);

  useEffect(() => {
    setSelectedId(null);
    setFrame(0);
  }, [stack.length, stack[stack.length - 1]?.sequenceId]);

  useEffect(() => {
    setFrame((value) => Math.max(0, Math.min(total - 1, value)));
  }, [total]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 1600);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    const sequence = current;
    if (!sequence) return;
    const canvas = previewRef.current;
    if (!canvas) return;
    let cancelled = false;
    const compositor = compositorRef.current || (compositorRef.current = new Compositor());
    const temp = { ...project, montage: sequence.montage, tracks: sequence.tracks, currentFrame: frame } as Project;
    void compositor.renderFull(temp, frame, false, false).then((full) => {
      if (cancelled) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(full, 0, 0, canvas.width, canvas.height);
    }).catch(() => {
      // 单帧预览失败时保留上一帧，不阻断编辑。
    });
    return () => { cancelled = true; };
  }, [current, frame, project]);

  const patchClip = (id: string, patch: Partial<Clip>) => {
    if (!current) return;
    updateSequence(current.id, (sequence) => ({
      ...sequence,
      tracks: sequence.tracks.map((track) => ({
        ...track,
        clips: track.clips.map((clip) => clip.id === id ? ({ ...clip, ...patch } as Clip) : clip),
      })),
    }), `nested-${current.id}-${id}`);
  };

  const onClipDown = (event: React.PointerEvent<HTMLDivElement>, clip: Clip, mode: DragState['mode']) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(clip.id);
    dragRef.current = { mode, clipId: clip.id, originX: event.clientX, start: clip.start, duration: clip.duration, inFrame: clipHasInOut(clip) ? clip.inFrame : 0, hasInOut: clipHasInOut(clip) };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic events */ }
  };

  const onClipMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !current) return;
    event.preventDefault();
    const delta = Math.round((event.clientX - drag.originX) / PX);
    if (drag.mode === 'move') {
      patchClip(drag.clipId, { start: Math.max(0, drag.start + delta) } as Partial<Clip>);
      return;
    }
    if (drag.mode === 'trim-left') {
      const maxDelta = drag.duration - 1;
      const nextDelta = Math.max(-drag.start, Math.min(maxDelta, delta));
      const nextDuration = drag.duration - nextDelta;
      patchClip(drag.clipId, {
        start: drag.start + nextDelta,
        duration: nextDuration,
        ...(drag.hasInOut ? { inFrame: Math.max(0, drag.inFrame + nextDelta), outFrame: Math.max(0, drag.inFrame + nextDelta + nextDuration - 1) } : {}),
      } as Partial<Clip>);
      return;
    }
    const nextDuration = Math.max(1, drag.duration + delta);
    patchClip(drag.clipId, {
      duration: nextDuration,
      ...(drag.hasInOut ? { outFrame: Math.max(0, drag.inFrame + nextDuration - 1) } : {}),
    } as Partial<Clip>);
  };

  const onClipUp = () => { dragRef.current = null; };

  const addTrack = (type: 'video' | 'audio') => {
    if (!current) return;
    const id = `ntrack-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    updateSequence(current.id, (sequence) => ({
      ...sequence,
      tracks: [...sequence.tracks, { id, name: `${type === 'video' ? '视频' : '音频'} ${sequence.tracks.length + 1}`, type, muted: false, volume: 100, clips: [] }],
    }));
    setMessage(tx(type === 'video' ? '已添加视频轨' : '已添加音频轨'));
  };

  const removeEmptyTrack = (track: Track) => {
    if (!current || track.clips.length) return;
    updateSequence(current.id, (sequence) => ({ ...sequence, tracks: sequence.tracks.filter((item) => item.id !== track.id) }));
  };

  const deleteSelected = () => {
    if (!current || !selectedId) return;
    updateSequence(current.id, (sequence) => ({
      ...sequence,
      tracks: sequence.tracks.map((track) => ({ ...track, clips: track.clips.filter((clip) => clip.id !== selectedId) })),
    }));
    setSelectedId(null);
    setMessage(tx('已删除选中的嵌套片段'));
  };

  const splitSelected = () => {
    if (!current || !selected) return;
    const local = frame - selected.start;
    if (local <= 0 || local >= selected.duration) {
      setMessage(tx('把播放头移到片段内部再分割'));
      return;
    }
    const rightId = `${selected.id}-r${Date.now()}`;
    const source = selected;
    updateSequence(current.id, (sequence) => ({
      ...sequence,
      tracks: sequence.tracks.map((track) => {
        const index = track.clips.findIndex((clip) => clip.id === source.id);
        if (index < 0) return track;
        const left = { ...source, duration: local } as Clip;
        const right = {
          ...source,
          id: rightId,
          start: source.start + local,
          duration: source.duration - local,
          ...(clipHasInOut(source) ? { inFrame: source.inFrame + local, outFrame: source.inFrame + local + (source.duration - local) - 1 } : {}),
        } as Clip;
        if (clipHasInOut(source)) {
          (left as unknown as { outFrame: number }).outFrame = source.inFrame + local - 1;
        }
        const clips = [...track.clips];
        clips.splice(index, 1, left, right);
        return { ...track, clips };
      }),
    }));
    setSelectedId(rightId);
    setMessage(tx('已在播放头分割片段'));
  };

  const openChild = (clip: SequenceClip) => {
    const sequence = (project.sequences || []).find((item) => item.id === clip.sequenceId);
    if (!sequence) return;
    setStack((items) => [...items, { sequenceId: sequence.id, name: sequence.name }]);
  };

  const locateRoot = () => {
    if (!rootClip) return;
    selectClip(rootClip.id);
    setCurrentFrame(rootClip.start + frame);
    onClose();
  };

  if (!rootClip || rootClip.type !== 'sequence' || !rootSequence) {
    return null;
  }

  const width = Math.max(MIN_LANE, total * PX + 40);
  const tickStep = total > 600 ? 100 : total > 240 ? 50 : total > 80 ? 20 : 10;
  const ticks: number[] = [];
  for (let value = 0; value <= total; value += tickStep) ticks.push(value);

  return (
    <div className={`nested-editor${embedded ? ' embedded' : ''}`}>
        <header className="nested-head">
          <div>
            <b>{tx('集合单轨')} · {current?.name || ''}</b>
            <span>{tx('可直接拖动、裁剪、分割和删除；双击内层集合可继续进入。')}</span>
          </div>
          {!embedded && <button className="mini-btn" onClick={onClose}>{tx('关闭')}</button>}
        </header>
        <nav className="nested-breadcrumb">
          <button className="mini-btn" onClick={onClose}>{tx('主时间线')}</button>
          {stack.map((item, index) => (
            <span key={item.sequenceId + index}>
              <i>›</i>
              <button className="mini-btn" onClick={() => setStack(stack.slice(0, index + 1))}>{item.name}</button>
            </span>
          ))}
          {embedded && (
            <span className="nested-breadcrumb-actions">
              <button className="mini-btn" onClick={() => addTrack('video')}>+ {tx('视频轨')}</button>
              <button className="mini-btn" onClick={() => addTrack('audio')}>+ {tx('音频轨')}</button>
              <button className="mini-btn" disabled={!selectedId || !selected || frame <= selected.start || frame >= selected.start + selected.duration} onClick={splitSelected}>{tx('分割')}</button>
              <button className="mini-btn" disabled={!selectedId} onClick={deleteSelected}>{tx('删除')}</button>
            </span>
          )}
          <span className="nested-breadcrumb-spacer" />
          <span className="nested-breadcrumb-meta">{current?.tracks.length || 0} {tx('轨')} · {total} {tx('帧')}</span>
        </nav>
        <div className="nested-editor-body">
          <section className="nested-preview">
            <canvas ref={previewRef} width={640} height={360} />
            <div className="nested-preview-info">
              <b>{tx('集合预览')}</b>
              <span>{tx('第')} {frame + 1} / {total} {tx('帧')}</span>
            </div>
            <div className="nested-preview-tip">{tx('在右侧轨道上拖动片段；点标尺移动播放头。')}</div>
          </section>
          <section className="nested-editor-side">
            <div className="nested-toolbar">
              <button className="mini-btn" onClick={() => addTrack('video')}>+ {tx('视频轨')}</button>
              <button className="mini-btn" onClick={() => addTrack('audio')}>+ {tx('音频轨')}</button>
              <button className="mini-btn" disabled={!selectedId || !selected || frame <= selected.start || frame >= selected.start + selected.duration} onClick={splitSelected}>{tx('分割')}</button>
              <button className="mini-btn" disabled={!selectedId} onClick={deleteSelected}>{tx('删除')}</button>
              <span className="nested-toolbar-meta">{selected ? `${selected.name} · ${selected.start + 1}–${selected.start + selected.duration} · ${selected.duration}f` : tx('选择片段后可编辑')}</span>
            </div>
            <div className="nested-timeline-scroll" ref={scrollRef}>
              <div className="nested-ruler" style={{ width: width + 96 }} onPointerDown={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setFrame(Math.max(0, Math.min(total - 1, Math.floor((event.clientX - rect.left - 96) / PX))));
              }}>
                <span className="nested-ruler-spacer" />
                <div className="nested-ruler-inner" style={{ width }}>
                  {ticks.map((tick) => <i key={tick} style={{ left: tick * PX }}>{tick}</i>)}
                </div>
              </div>
              <div className="nested-lanes" style={{ width: width + 96 }}>
                {current?.tracks.map((track) => (
                  <div className="nested-row" key={track.id}>
                    <div className="nested-row-head">
                      <b>{track.name}</b>
                      <span>{track.clips.length} {tx('段')}</span>
                      {!track.clips.length && <button className="mini-btn nested-remove-track" onClick={() => removeEmptyTrack(track)} title={tx('删除空轨道')}>×</button>}
                    </div>
                    <div
                      className="nested-lane"
                      style={{ width }}
                      onPointerDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        const rect = event.currentTarget.getBoundingClientRect();
                        setFrame(Math.max(0, Math.min(total - 1, Math.floor((event.clientX - rect.left) / PX))));
                      }}
                    >
                      {track.clips.map((clip) => (
                        <div
                          key={clip.id}
                          className={`nested-clip ${clip.type}${clip.type === 'sequence' ? ' sequence' : ''}${selectedId === clip.id ? ' selected' : ''}`}
                          style={{ left: clip.start * PX, width: Math.max(10, clip.duration * PX) }}
                          title={clip.type === 'sequence' ? tx('双击进入下一层') : tx('拖动移动；拖两端裁剪')}
                          onPointerDown={(event) => onClipDown(event, clip, 'move')}
                          onPointerMove={onClipMove}
                          onPointerUp={onClipUp}
                          onPointerCancel={onClipUp}
                          onClick={() => setSelectedId(clip.id)}
                          onDoubleClick={(event) => {
                            event.stopPropagation();
                            if (clip.type === 'sequence') openChild(clip as SequenceClip);
                          }}
                        >
                          <div className="nested-clip-handle left" onPointerDown={(event) => onClipDown(event, clip, 'trim-left')} onPointerMove={onClipMove} onPointerUp={onClipUp} />
                          <b>{clip.name}</b>
                          <span>{clip.type === 'sequence' ? `${clip.duration}f · 集合` : `${clip.duration}f`}</span>
                          <div className="nested-clip-handle right" onPointerDown={(event) => onClipDown(event, clip, 'trim-right')} onPointerMove={onClipMove} onPointerUp={onClipUp} />
                        </div>
                      ))}
                      <span className="nested-playhead" style={{ left: frame * PX }} />
                    </div>
                  </div>
                ))}
                {!current?.tracks.length && <div className="nested-empty">{tx('这个集合还没有轨道')}</div>}
              </div>
            </div>
          </section>
        </div>
        <footer className="nested-foot">
          <span>{message || tx('所有改动直接写入工程；关闭后仍在。')}</span>
          <div className="nested-foot-actions">
            <button className="mini-btn" onClick={locateRoot}>{tx('在主时间线定位')}</button>
            <button className="mini-btn danger" onClick={() => { if (dissolveNestedSequence(clipId)) onClose(); }}>{tx('解散当前集合')}</button>
          </div>
        </footer>
    </div>
  );
}
