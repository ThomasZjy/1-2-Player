import { useEffect, useMemo, useState } from 'react';
import type { Project, ReviewComposite, ReviewCompositeCell } from '../types';
import { useEditorStore } from '../store/editorStore';
import { useT } from '../lib/i18n';
import MaterialLibrary from './MaterialLibrary';

export type QueueItem = {
  id: string;
  name: string;
  trackName: string;
  start: number;
  end: number;
  /** 段内入点/出点（相对片段），用于审片序列。 */
  in: number;
  out: number;
  trackId: string;
  trackIndex: number;
  transitionType: 'none' | 'dissolve' | 'black' | 'slideLeft' | 'slideRight' | 'wipeLeft' | 'white';
  transitionDuration: number;
  composite?: ReviewComposite;
};

/** 把工程里所有可用片段摊平成串播候选（保持轨道顺序，用于「按时间线重排」）。 */
export function collectQueueItems(project: Project): QueueItem[] {
  const items: QueueItem[] = [];
  project.tracks.forEach((track, trackIndex) => {
    track.clips.forEach((clip) => {
      if (clip.disabled) return;
      items.push({
        id: clip.id,
        name: clip.name,
        trackName: track.name,
        start: clip.start,
        end: clip.start + clip.duration,
        in: 0,
        out: Math.max(1, Math.round(clip.duration)),
        trackId: track.id,
        trackIndex,
        transitionType: 'none',
        transitionDuration: 12,
      });
    });
  });
  return items;
}

/** 时间线顺序：先按起点，再按轨道顺序。 */
export function timelineOrder(items: QueueItem[]): QueueItem[] {
  return [...items].sort((a, b) => a.start - b.start || a.trackIndex - b.trackIndex);
}

type Props = {
  onClose: () => void;
  initialTab?: 'library' | 'queue';
  onImport?: (kind: string) => void;
  onNotify?: (text: string, type?: 'ok' | 'error') => void;
};

export default function QueueDialog({ onClose, initialTab = 'queue', onImport, onNotify }: Props) {
  const t = useT();
  const [tab, setTab] = useState<'library' | 'queue'>(initialTab);
  const project = useEditorStore((state) => state.project);
  const setReviewSequence = useEditorStore((state) => state.setReviewSequence);
  const selectedClipIds = useEditorStore((state) => state.selectedClipIds);
  const setCurrentFrame = useEditorStore((state) => state.setCurrentFrame);
  const setPlaying = useEditorStore((state) => state.setPlaying);
  const setPlayDirection = useEditorStore((state) => state.setPlayDirection);
  const setPlaybackRate = useEditorStore((state) => state.setPlaybackRate);

  const allItems = useMemo(() => collectQueueItems(project), [project]);
  const byId = useMemo(() => new Map(allItems.map((item) => [item.id, item])), [allItems]);
  const [tick, setTick] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [compositeLeft, setCompositeLeft] = useState('');
  const [compositeRight, setCompositeRight] = useState('');
  const [compositeThird, setCompositeThird] = useState('');
  const [compositeFourth, setCompositeFourth] = useState('');
  const [compositeLayout, setCompositeLayout] = useState<'h2' | 'v2' | 'grid2x2' | 'grid3x3'>('h2');
  const [editingComposite, setEditingComposite] = useState('');

  // 队列里只保留仍然存在的片段；为空时用时间线顺序兜底展示。
  const ordered = useMemo(() => {
    const sequence = project.reviewSequence || [];
    if (sequence.length) {
      return sequence
        .map((segment): QueueItem | null => {
          const item = byId.get(segment.clipId);
          if (!item) return null;
          return {
            ...item,
            name: segment.name || item.name,
            start: item.start + segment.in,
            end: item.start + segment.out,
            in: segment.in,
            out: segment.out,
            trackId: segment.trackId || item.trackId,
            transitionType: segment.transition?.type || 'none',
            transitionDuration: segment.transition?.duration || 12,
            composite: segment.composite,
          };
        })
        .filter((item): item is QueueItem => item !== null);
    }
    return timelineOrder(allItems);
  }, [project.reviewSequence, byId, allItems, tick]);

  const orderedIds = new Set(ordered.map((item) => item.id));
  const missing = allItems.filter((item) => !orderedIds.has(item.id));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const apply = (items: QueueItem[]) => {
    setReviewSequence(
      items.map((item, index) => ({
        id: `rv-${Date.now()}-${index}`,
        clipId: item.composite ? item.composite.cells[0].clipId : item.id,
        trackId: item.trackId,
        in: item.composite ? 0 : item.in,
        out: item.composite ? item.end - item.start : item.out,
        name: item.name,
        composite: item.composite,
        transition:
          item.composite || items[index - 1]?.composite || item.transitionType === 'none'
            ? undefined
            : { type: item.transitionType, duration: Math.max(1, Math.round(item.transitionDuration)) },
      })),
    );
    setTick((value) => value + 1);
  };

  const move = (index: number, offset: number) => {
    const next = [...ordered];
    const target = index + offset;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    apply(next);
  };

  const remove = (index: number) => {
    apply(ordered.filter((_, i) => i !== index));
  };

  const resetTimeline = () => apply(timelineOrder(allItems));

  const appendSelected = () => {
    const picked = allItems.filter((item) => selectedClipIds.includes(item.id));
    if (!picked.length) return;
    const next = [...ordered];
    picked.forEach((item) => {
      if (!next.some((exist) => exist.id === item.id)) next.push(item);
    });
    apply(next);
  };

  const appendMissing = () => apply([...ordered, ...missing]);

  const addComposite = () => {
    const available = ordered.filter((item) => !item.composite);
    const picked =
      compositeLayout === 'grid3x3'
        ? available.slice(0, 9)
        : [compositeLeft, compositeRight, compositeThird, compositeFourth]
            .map((id) => byId.get(id))
            .filter((item): item is QueueItem => !!item);
    const need = compositeLayout === 'grid3x3' ? 9 : compositeLayout === 'grid2x2' ? 4 : 2;
    if (picked.length < need || new Set(picked.map((item) => item.id)).size !== picked.length) return;
    const cells = picked.slice(0, need);
    const length = Math.max(1, Math.min(...cells.map((item) => item.out - item.in)));
    const item: QueueItem = {
      ...cells[0],
      id: `composite-${Date.now()}`,
      name: `${t('分屏对比')} · ${cells.map((cell) => cell.name).join(' / ')}`,
      trackName: t('分屏'),
      start: 0,
      end: length,
      in: 0,
      out: length,
      composite: {
        layout: compositeLayout,
        cells: cells.map((cell, index) => ({
          id: `cell-${index}`,
          clipId: cell.id,
          in: cell.in,
          out: cell.in + length,
          name: cell.name,
        })),
      },
    };
    apply([...ordered, item]);
  };

  const play = () => {
    const first = ordered[0];
    if (!first) return;
    // 从审片队列进入播放时统一正放 1×：否则上一次倒放 / 加速的状态会让首段开播即停或越播越快。
    setPlaybackRate(1);
    setPlayDirection('forward');
    setCurrentFrame(first.start);
    setPlaying(true);
    onClose();
  };

  const fps = project.fpsValue || 24;

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal queue-modal" role="dialog" aria-label={t('素材库与待播')}>
        <header className="modal-header">
          <span>{t('素材库与待播')}</span>
          <div className="queue-tabs" role="tablist" aria-label={t('素材库与待播')}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'library'}
              className={tab === 'library' ? 'active' : ''}
              onClick={() => setTab('library')}
            >
              {t('素材库')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'queue'}
              className={tab === 'queue' ? 'active' : ''}
              onClick={() => setTab('queue')}
            >
              {t('待播序列')}
            </button>
          </div>
          <span className="spacer" />
          <button className="mini-btn" onClick={onClose} title={t('关闭')}>
            ×
          </button>
        </header>
        {tab === 'library' ? (
          <>
            <div className="modal-body queue-body library-body">
              <MaterialLibrary onImport={onImport} onNotify={onNotify} draggable />
            </div>
            <footer className="modal-footer queue-footer">
              <span className="muted small">
                {t('素材库只是暂存与中转：双击或拖到时间线才会入轨；“待播序列”决定审片顺序。')}
              </span>
              <span className="spacer" />
              <button className="ghost-btn" onClick={() => setTab('queue')}>
                {t('查看待播序列')}
              </button>
              <button className="ghost-btn" onClick={onClose}>
                {t('关闭')}
              </button>
            </footer>
          </>
        ) : (
          <>
            <div className="modal-body queue-body">
              <p className="queue-hint">
                {t('审片序列决定成片顺序：按下面的顺序逐段播放，不改动时间线；清空后按时间线播放。')}
              </p>
              {ordered.length === 0 ? (
                <p className="queue-empty">{t('工程里还没有片段，先在时间线放几段再回来。')}</p>
              ) : (
                <ol className="queue-list">
                  {ordered.map((item, index) => (
                    <li
                      key={item.id}
                      className={`queue-item${dragIndex === index ? ' dragging' : ''}`}
                      draggable
                      onDragStart={() => setDragIndex(index)}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={() => {
                        if (dragIndex === null || dragIndex === index) return;
                        const next = [...ordered];
                        const [moved] = next.splice(dragIndex, 1);
                        next.splice(index, 0, moved);
                        setDragIndex(null);
                        apply(next);
                      }}
                      onDragEnd={() => setDragIndex(null)}
                    >
                      <span className="queue-index">{index + 1}</span>
                      <span className="queue-name" title={item.name}>
                        {item.name}
                      </span>
                      <span className="queue-meta">
                        {item.trackName} · {item.start + 1}–{item.end} 帧 · {(item.end - item.start) / fps}s
                      </span>
                      <span className="queue-actions">
                        {index > 0 && (
                          <>
                            <select
                              className="transition-select"
                              value={item.transitionType}
                              title={t('入点转场')}
                              disabled={!!item.composite}
                              onChange={(event) => {
                                const next = ordered.map((row, i) =>
                                  i === index
                                    ? {
                                        ...row,
                                        transitionType: event.target.value as
                                          | 'none'
                                          | 'dissolve'
                                          | 'black'
                                          | 'slideLeft'
                                          | 'slideRight'
                                          | 'wipeLeft'
                                          | 'white',
                                      }
                                    : row,
                                );
                                apply(next);
                              }}
                            >
                              <option value="none">{t('无转场')}</option>
                              <option value="dissolve">{t('叠化')}</option>
                              <option value="black">{t('黑场')}</option>
                              <option value="slideLeft">{t('左滑')}</option>
                              <option value="slideRight">{t('右滑')}</option>
                              <option value="wipeLeft">{t('划像')}</option>
                              <option value="white">{t('白场')}</option>
                            </select>
                            <input
                              className="transition-frames"
                              type="number"
                              min={2}
                              max={120}
                              value={item.transitionDuration}
                              title={t('转场帧数')}
                              onChange={(event) => {
                                const next = ordered.map((row, i) =>
                                  i === index ? { ...row, transitionDuration: Number(event.target.value) || 12 } : row,
                                );
                                apply(next);
                              }}
                            />
                          </>
                        )}
                        {item.composite && (
                          <button
                            className={`mini-btn${editingComposite === item.id ? ' active' : ''}`}
                            title={t('单格调节')}
                            onClick={() => setEditingComposite(editingComposite === item.id ? '' : item.id)}
                          >
                            {t('调节')}
                          </button>
                        )}
                        <button
                          className="mini-btn"
                          title={t('上移')}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        >
                          ↑
                        </button>
                        <button
                          className="mini-btn"
                          title={t('下移')}
                          disabled={index === ordered.length - 1}
                          onClick={() => move(index, 1)}
                        >
                          ↓
                        </button>
                        <button className="mini-btn" title={t('移出队列')} onClick={() => remove(index)}>
                          ✕
                        </button>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {missing.length > 0 && (
                <p className="queue-hint">
                  {t(`还有 ${missing.length} 个片段不在队列里`)}
                  <button className="link-btn" onClick={appendMissing}>
                    {t('全部追加到末尾')}
                  </button>
                </p>
              )}
            </div>
            {(() => {
              const editing = ordered.find((row) => row.id === editingComposite);
              if (!editing?.composite) return null;
              const patchCell = (cellIndex: number, patch: Partial<ReviewCompositeCell>) => {
                const next = ordered.map((row) =>
                  row.id !== editing.id || !row.composite
                    ? row
                    : {
                        ...row,
                        composite: {
                          ...row.composite,
                          cells: row.composite.cells.map((cell, i) => (i === cellIndex ? { ...cell, ...patch } : cell)),
                        },
                      },
                );
                apply(next);
              };
              return (
                <div className="composite-editor">
                  <div className="composite-editor-head">
                    <span>{t('单格调节')}</span>
                    <span className="muted">{editing.name}</span>
                    <button className="mini-btn" onClick={() => setEditingComposite('')}>
                      ✕
                    </button>
                  </div>
                  {editing.composite.cells.map((cell, cellIndex) => (
                    <div className="composite-cell-row" key={cell.id}>
                      <span className="composite-cell-name">{cell.name || `${t('格子')} ${cellIndex + 1}`}</span>
                      <label>
                        {t('尺寸')}
                        <input
                          type="number"
                          min={10}
                          max={200}
                          value={Math.round((cell.scale ?? 1) * 100)}
                          onChange={(event) =>
                            patchCell(cellIndex, {
                              scale: Math.max(0.1, Math.min(2, (Number(event.target.value) || 100) / 100)),
                            })
                          }
                        />
                        %
                      </label>
                      <label>
                        {t('水平')}
                        <input
                          type="number"
                          min={-50}
                          max={50}
                          value={Math.round(cell.x ?? 0)}
                          onChange={(event) =>
                            patchCell(cellIndex, { x: Math.max(-50, Math.min(50, Number(event.target.value) || 0)) })
                          }
                        />
                      </label>
                      <label>
                        {t('垂直')}
                        <input
                          type="number"
                          min={-50}
                          max={50}
                          value={Math.round(cell.y ?? 0)}
                          onChange={(event) =>
                            patchCell(cellIndex, { y: Math.max(-50, Math.min(50, Number(event.target.value) || 0)) })
                          }
                        />
                      </label>
                      <label>
                        {t('音量')}
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={Math.round(cell.volume ?? 100)}
                          onChange={(event) =>
                            patchCell(cellIndex, {
                              volume: Math.max(0, Math.min(200, Number(event.target.value) || 0)),
                            })
                          }
                        />
                        %
                      </label>
                      <label>
                        {t('淡入')}
                        <input
                          type="number"
                          min={0}
                          max={480}
                          value={Math.round(cell.fadeIn ?? 0)}
                          onChange={(event) =>
                            patchCell(cellIndex, {
                              fadeIn: Math.max(0, Math.min(480, Number(event.target.value) || 0)),
                            })
                          }
                        />
                        {t('帧')}
                      </label>
                      <label>
                        {t('淡出')}
                        <input
                          type="number"
                          min={0}
                          max={480}
                          value={Math.round(cell.fadeOut ?? 0)}
                          onChange={(event) =>
                            patchCell(cellIndex, {
                              fadeOut: Math.max(0, Math.min(480, Number(event.target.value) || 0)),
                            })
                          }
                        />
                        {t('帧')}
                      </label>
                    </div>
                  ))}
                </div>
              );
            })()}
            <div className="composite-builder">
              <span>{t('分屏对比')}</span>
              {compositeLayout !== 'grid3x3' && (
                <>
                  <select value={compositeLeft} onChange={(event) => setCompositeLeft(event.target.value)}>
                    <option value="">{t('左/上片段')}</option>
                    {allItems.map((item) => (
                      <option key={`l-${item.id}`} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                  <select value={compositeRight} onChange={(event) => setCompositeRight(event.target.value)}>
                    <option value="">{t('右/下片段')}</option>
                    {allItems.map((item) => (
                      <option key={`r-${item.id}`} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {compositeLayout === 'grid3x3' && <span className="muted">{t('取序列前 9 段，重复片段会被跳过')}</span>}
              {compositeLayout === 'grid2x2' && (
                <>
                  <select value={compositeThird} onChange={(event) => setCompositeThird(event.target.value)}>
                    <option value="">{t('第三片段')}</option>
                    {allItems.map((item) => (
                      <option key={`t-${item.id}`} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                  <select value={compositeFourth} onChange={(event) => setCompositeFourth(event.target.value)}>
                    <option value="">{t('第四片段')}</option>
                    {allItems.map((item) => (
                      <option key={`f-${item.id}`} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <select
                value={compositeLayout}
                onChange={(event) => setCompositeLayout(event.target.value as 'h2' | 'v2' | 'grid2x2' | 'grid3x3')}
              >
                <option value="h2">{t('左右')}</option>
                <option value="v2">{t('上下')}</option>
                <option value="grid2x2">{t('四宫格')}</option>
                <option value="grid3x3">{t('九宫格（取前 9 段）')}</option>
              </select>
              <button
                className="ghost-btn"
                onClick={addComposite}
                disabled={
                  compositeLayout === 'grid3x3'
                    ? ordered.filter((item) => !item.composite).length < 9
                    : compositeLayout === 'grid2x2'
                      ? !compositeLeft || !compositeRight || !compositeThird || !compositeFourth
                      : !compositeLeft || !compositeRight || compositeLeft === compositeRight
                }
              >
                {t('添加分屏')}
              </button>
            </div>
            <footer className="modal-footer queue-footer">
              <button className="ghost-btn" onClick={appendSelected} disabled={!selectedClipIds.length}>
                {t('加入选中片段')}
              </button>
              <button className="ghost-btn" onClick={resetTimeline}>
                {t('按时间线重排')}
              </button>
              <span className="spacer" />
              <button className="ghost-btn" onClick={onClose}>
                {t('关闭')}
              </button>
              <button className="primary-btn" onClick={play} disabled={!ordered.length}>
                {t('从第一段播放')}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
