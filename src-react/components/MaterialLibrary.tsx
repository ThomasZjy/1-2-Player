import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { collectUsedSourceIds } from '../../shared/sourceUsage.js';
import { translatePhrase, useT } from '../lib/i18n';
import { canEditTimeline } from '../lib/modePermissions';
import * as filesApi from '../platform/files';
import { useEditorStore } from '../store/editorStore';
import type { AlignmentMode, AudioSource, Source } from '../types';

const tx = translatePhrase;

const ALIGNMENTS: { value: AlignmentMode; label: string }[] = [
  { value: 'automatic', label: '自动（保持比例）' },
  { value: 'horizontal', label: '水平对齐（按宽）' },
  { value: 'vertical', label: '垂直对齐（按高）' },
  { value: 'fill', label: '填充（裁切铺满）' },
  { value: 'overscan', label: '过扫描（放大铺满）' },
];

const TYPE_FILTERS: { value: SourceFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'video', label: '视频' },
  { value: 'images', label: '图片序列' },
  { value: 'audio', label: '音频' },
  { value: 'fbx', label: 'FBX' },
];
type SourceFilter = 'all' | 'video' | 'images' | 'audio' | 'fbx';

export const SOURCE_DRAG_MIME = 'text/x-p12-source';

export interface MaterialLibraryProps {
  onImport?: (kind: string) => void;
  onNotify?: (text: string, type?: 'ok' | 'error') => void;
  /** 素材卡可拖到时间线；面板里用 true。 */
  draggable?: boolean;
}

/** T13：素材库（唯一管理素材的地方）。画布检查器只保留入口，不再堆素材卡。 */
export default function MaterialLibrary({ onImport, onNotify, draggable = true }: MaterialLibraryProps) {
  const t = useT();
  const project = useEditorStore((state) => state.project);
  const addClip = useEditorStore((state) => state.addClip);
  const editorMode = useEditorStore((state) => state.editorMode);
  const canPlaceTimeline = canEditTimeline(editorMode);
  const removeSource = useEditorStore((state) => state.removeSource);
  const cleanupUnusedSources = useEditorStore((state) => state.cleanupUnusedSources);
  const updateSource = useEditorStore((state) => state.updateSource);
  const setSourceAlignment = useEditorStore((state) => state.setSourceAlignment);
  const addSource = useEditorStore((state) => state.addSource);
  const linkClips = useEditorStore((state) => state.linkClips);
  const usedSourceIds = useMemo(() => collectUsedSourceIds(project), [project]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ left: 0, top: 0 });
  const [separating, setSeparating] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [onlyUnused, setOnlyUnused] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);
  const renameDoneRef = useRef(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const unusedCount = project.sources.filter((item) => !usedSourceIds.has(item.id)).length;
  const filtered = project.sources.filter((item) => {
    if (filter !== 'all' && item.type !== filter) return false;
    if (onlyUnused && usedSourceIds.has(item.id)) return false;
    if (query.trim() && !item.name.toLowerCase().includes(query.trim().toLowerCase())) return false;
    return true;
  });

  const addToTimeline = (item: Source) => {
    if (!canPlaceTimeline) {
      onNotify?.('审片模式不改时间线；请切到「剪辑」后再双击素材入轨', 'error');
      return;
    }
    const id = addClip(item.id);
    if (id) onNotify?.('已加入轨道：' + item.name, 'ok');
  };

  const commitRename = (item: Source) => {
    if (renameDoneRef.current) return;
    renameDoneRef.current = true;
    const next = renameDraft.trim();
    if (next && next !== item.name) updateSource(item.id, { name: next } as Partial<Source>);
    setRenamingId(null);
  };

  const updateSourceAlign = (sourceId: string, alignment: AlignmentMode) => setSourceAlignment(sourceId, alignment);

  const separateAudio = async (source: Source) => {
    if (!canPlaceTimeline) {
      onNotify?.('审片模式不改时间线；请切到「剪辑」后再分离音频', 'error');
      return;
    }
    if (!filesApi.hasApi() || source.type !== 'video') return;
    try {
      setSeparating(source.id);
      const related = project.tracks
        .flatMap((track) => track.clips)
        .find((clip) => clip.sourceId === source.id && clip.type === 'video');
      const start = related ? related.start : project.currentFrame;
      const duration = source.duration || (related ? related.duration / project.fpsValue : 1);
      const result = (await filesApi.separateAudio({
        sourceId: source.id,
        path: source.path,
        duration,
        fps: project.fpsValue,
      })) as { ok: boolean; source?: AudioSource; error?: { message: string }; log?: { path: string } };
      if (!result.ok || !result.source) {
        onNotify?.('分离音频失败：' + (result.error?.message || '未知错误'), 'error');
        return;
      }
      const audio = result.source;
      updateSource(source.id, { audioDetached: true });
      addSource(audio);
      let audioClipId: string | null = null;
      if (related) {
        audioClipId = addClip(audio.id, undefined, related.start, {
          duration: related.duration,
          inFrame: related.type === 'video' || related.type === 'audio' ? related.inFrame : 0,
        });
      } else {
        audioClipId = addClip(audio.id, undefined, start);
      }
      if (!audioClipId) {
        // P2a：等待分离期间模式切换使 addClip 被拒时回滚标记与素材，不报成功。
        updateSource(source.id, { audioDetached: false });
        removeSource(audio.id);
        onNotify?.('未能把分离出的音频放入音频轨（当前模式不改时间线）；请切到「剪辑」后重试', 'error');
        return;
      }
      if (related) linkClips([related.id, audioClipId]);
      onNotify?.('已分离音频并加入音频轨：' + audio.name, 'ok');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      onNotify?.('分离音频失败：' + message.replace(/^Error invoking remote method '[^']+':\s*Error:\s*/, ''), 'error');
    } finally {
      setSeparating(null);
    }
  };

  const badge = (item: Source) => {
    if (item.type === 'video') return item.thumbUrl ? <img src={item.thumbUrl} alt="" draggable={false} /> : 'VID';
    if (item.type === 'images') return 'SEQ';
    if (item.type === 'audio') return 'AUD';
    return 'FBX';
  };

  const meta = (item: Source) => {
    if (item.type === 'images') return `${item.assets.length} 张 · ${item.width}×${item.height}`;
    if (item.type === 'audio')
      return `${item.duration.toFixed(1)}s · 音频${item.fromVideoSourceId ? '（已分离）' : ''}`;
    if (item.type === 'fbx') return `${item.duration.toFixed(1)}s · FBX 骨骼动画`;
    return `${item.duration.toFixed(1)}s · ${item.width}×${item.height}`;
  };

  return (
    <div className="material-library">
      <div className="library-toolbar">
        <div className="library-search">
          <input
            className="text-input"
            value={query}
            placeholder={tx('搜索素材名称…')}
            aria-label={tx('搜索素材')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="panel-import library-import">
          <button
            className="mini-btn primary library-add-btn"
            title={tx('导入素材到素材库')}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setMenuPos({
                left: Math.max(8, Math.min(window.innerWidth - 228, rect.right - 220)),
                top: rect.bottom + 4,
              });
              setMenuOpen((v) => !v);
            }}
          >
            + {tx('导入素材')}
          </button>
          {menuOpen &&
            createPortal(
              <div
                className="import-menu panel-import-menu"
                ref={menuRef}
                style={{
                  position: 'fixed',
                  left: menuPos.left,
                  right: 'auto',
                  width: 220,
                  top: menuPos.top,
                  zIndex: 9999,
                }}
              >
                {[
                  ['sequenceFolder', tx('序列帧文件夹…')],
                  ['sequenceFiles', tx('批量图片…')],
                  ['singleImage', tx('单张图片…')],
                  ['video', tx('视频文件…')],
                  ['audio', tx('音频文件…')],
                  ['fbx', tx('FBX 骨骼动画…')],
                  ['psd', tx('PSD 分层…')],
                  ['csv', tx('导入律表 CSV…')],
                ].map(([kind, label]) => (
                  <button
                    key={kind}
                    onClick={() => {
                      setMenuOpen(false);
                      onImport?.(kind);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>,
              document.body,
            )}
        </div>
      </div>
      <div className="library-filters">
        <div className="library-type-tabs" role="tablist" aria-label={tx('素材类型')}>
          {TYPE_FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={filter === option.value}
              className={filter === option.value ? 'active' : ''}
              onClick={() => setFilter(option.value)}
            >
              {tx(option.label)}
            </button>
          ))}
        </div>
        <label className="library-unused-toggle" title={tx('只显示没有片段引用的素材')}>
          <input type="checkbox" checked={onlyUnused} onChange={(event) => setOnlyUnused(event.target.checked)} />
          {tx('仅未入轨')}
        </label>
      </div>
      <div className="library-summary">
        <span>
          {tx('素材库')} · {project.sources.length} {tx('个素材')} · {unusedCount} {tx('未入轨')}
        </span>
        {unusedCount > 0 && (
          <button
            className="mini-btn"
            title={tx('移除所有没有片段引用的素材（不影响磁盘上的文件）')}
            onClick={() => {
              if (window.confirm(`${tx('确定从媒体池移除')} ${unusedCount} ${tx('个未入轨素材？')}`))
                cleanupUnusedSources();
            }}
          >
            {tx('清理未入轨')}
          </button>
        )}
      </div>
      {!canPlaceTimeline && (
        <div className="muted small library-review-note" data-library-review-note="1">
          {tx('审片模式只收素材，不改时间线；切到「剪辑」后可双击或拖到时间线。')}
        </div>
      )}
      {project.sources.length === 0 ? (
        <div className="library-empty">
          <p className="muted">
            {tx('素材库还是空的。点“+ 导入素材”，或直接把文件拖进窗口；素材先存放在这里，不会自动改变画布。')}
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="library-empty">
          <p className="muted">{tx('没有符合筛选条件的素材。')}</p>
        </div>
      ) : (
        <div className="source-list library-list">
          {filtered.map((item) => {
            const unused = !usedSourceIds.has(item.id);
            const renaming = renamingId === item.id;
            return (
              <div
                className={`source-card library-card${unused ? ' is-unused' : ''}`}
                key={item.id}
                data-source-id={item.id}
                draggable={draggable && !renaming && canPlaceTimeline}
                title={
                  canPlaceTimeline
                    ? tx('双击加入时间线，或拖到指定轨道 / 位置')
                    : tx('审片模式：切到「剪辑」后可双击或拖到时间线')
                }
                onDragStart={(event) => {
                  if (!draggable || !canPlaceTimeline) return;
                  event.dataTransfer.setData(SOURCE_DRAG_MIME, item.id);
                  event.dataTransfer.setData('text/plain', item.name);
                  event.dataTransfer.effectAllowed = 'copy';
                }}
                onDoubleClick={(event) => {
                  if ((event.target as HTMLElement).closest('button,select,input,label')) return;
                  addToTimeline(item);
                }}
              >
                <div className="source-thumb">{badge(item)}</div>
                <div className="source-meta">
                  {renaming ? (
                    <input
                      className="text-input source-rename-input"
                      autoFocus
                      value={renameDraft}
                      aria-label={tx('重命名素材')}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          commitRename(item);
                        }
                        if (event.key === 'Escape') {
                          renameDoneRef.current = true;
                          setRenamingId(null);
                        }
                      }}
                      onBlur={() => commitRename(item)}
                    />
                  ) : (
                    <div className="source-name" title={item.name}>
                      <span>{item.name}</span>
                      <button
                        type="button"
                        className="source-rename-btn"
                        title={tx('重命名素材')}
                        aria-label={tx('重命名素材')}
                        onClick={() => {
                          renameDoneRef.current = false;
                          setRenamingId(item.id);
                          setRenameDraft(item.name);
                        }}
                      >
                        ✎
                      </button>
                    </div>
                  )}
                  <div className="muted small">{meta(item)}</div>
                  {item.type !== 'audio' && (
                    <select
                      className="source-align"
                      value={item.alignment || 'automatic'}
                      title={tx('该素材在底片上的对齐方式')}
                      onChange={(event) => updateSourceAlign(item.id, event.target.value as AlignmentMode)}
                    >
                      {ALIGNMENTS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {tx(option.label)}
                        </option>
                      ))}
                    </select>
                  )}
                  {item.type === 'video' && (
                    <div className="source-actions">
                      {item.audioDetached ? (
                        <span className="muted small">{tx('音频已分离')}</span>
                      ) : (
                        <button
                          className="mini-btn"
                          disabled={separating === item.id || !canPlaceTimeline}
                          title={canPlaceTimeline ? undefined : tx('审片模式不改时间线；请切到「剪辑」后再分离音频')}
                          onClick={() => void separateAudio(item)}
                        >
                          {tx(separating === item.id ? '分离中…' : '分离音频')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="source-buttons">
                  <button
                    className="mini-btn source-add-track"
                    disabled={!canPlaceTimeline}
                    title={
                      canPlaceTimeline
                        ? tx('加入时间线：自动找空轨，必要时新建轨道')
                        : tx('审片模式不改时间线；请切到「剪辑」后再加入轨道')
                    }
                    onClick={() => addToTimeline(item)}
                  >
                    {tx('入轨')}
                  </button>
                  <button
                    className="mini-btn"
                    disabled={!unused}
                    title={
                      !unused
                        ? tx('该素材仍被片段引用，先从时间线移除片段再移除素材')
                        : tx('从素材库移除（不影响磁盘上的文件）')
                    }
                    onClick={() => removeSource(item.id)}
                  >
                    ✕
                  </button>
                  {unused && <span className="muted small">{tx('未入轨')}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
