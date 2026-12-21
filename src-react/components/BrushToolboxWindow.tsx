import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import * as toolsApi from '../platform/tools';
import type { AnnotationLayer, BrushTool } from '../types';

const COLORS = ['#ff4d4f', '#ffd166', '#4ade80', '#38bdf8', '#ffffff', '#111827'];
const TOOLS: [BrushTool, string][] = [
  ['pen', '画笔'],
  ['line', '直线'],
  ['arrow', '箭头'],
  ['rect', '矩形'],
  ['ellipse', '椭圆'],
  ['eraser', '橡皮擦'],
];

interface BrushState {
  tool: BrushTool;
  color: string;
  width: number;
  layer: AnnotationLayer;
  opacity: number;
  duration: number;
  onion: boolean;
  onionCount: number;
}

function loadState(): BrushState {
  try {
    const raw = window.localStorage.getItem('p12.brushState');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BrushState>;
      const tool = TOOLS.some(([id]) => id === parsed.tool) ? (parsed.tool as BrushTool) : 'pen';
      return {
        tool,
        color: typeof parsed.color === 'string' ? parsed.color : '#ff4d4f',
        width: Math.max(1, Math.min(24, Number(parsed.width) || 6)),
        layer: parsed.layer === 'background' ? 'background' : 'foreground',
        opacity: Math.max(0, Math.min(100, Number(parsed.opacity ?? 100))),
        duration: Math.max(1, Math.min(48, Number(parsed.duration) || 1)),
        onion: !!parsed.onion,
        onionCount: Math.max(1, Math.min(6, Number(parsed.onionCount) || 2)),
      };
    }
  } catch {}
  return {
    tool: 'pen' as BrushTool,
    color: '#ff4d4f',
    width: 6,
    layer: 'foreground',
    opacity: 100,
    duration: 1,
    onion: false,
    onionCount: 2,
  };
}

export default function BrushToolboxWindow() {
  const [state, setState] = useState(loadState);
  // DEF-003：独立窗的可见标题区自己接管拖动。用 pointer capture + 相对窗口起点移动，
  // 指针离开主窗/本窗后仍跟手；不依赖细窄的原生标题栏。
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    winX: number;
    winY: number;
    moved: boolean;
  } | null>(null);
  const send = (command: { type: string; value?: unknown }) => toolsApi.sendBrushCommand(command);

  useEffect(() => {
    window.localStorage.setItem('p12.brushState', JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'p12.brushState') setState(loadState());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const closeBrush = () => {
    const closing = toolsApi.brushClose?.();
    if (closing) void closing;
    else window.close();
  };

  useEffect(() => {
    document.title = '画笔工具箱';
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.key === 'F8') {
        event.preventDefault();
        closeBrush();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z') {
        const target = event.target;
        if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]'))
          return;
        event.preventDefault();
        send({ type: 'undo' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const update = (patch: Partial<typeof state>) => {
    const next = { ...state, ...patch };
    setState(next);
    if (patch.tool) send({ type: 'tool', value: patch.tool });
    if (patch.color) send({ type: 'color', value: patch.color });
    if (patch.width) send({ type: 'width', value: patch.width });
    if (patch.layer) send({ type: 'layer', value: patch.layer });
    if (patch.opacity !== undefined) send({ type: 'opacity', value: patch.opacity });
    if (patch.duration !== undefined) send({ type: 'duration', value: patch.duration });
    if (patch.onion !== undefined) send({ type: 'onion', value: patch.onion });
    if (patch.onionCount !== undefined) send({ type: 'onionCount', value: patch.onionCount });
  };

  const startWindowDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, input')) return;
    event.preventDefault();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.screenX,
      startY: event.screenY,
      winX: window.screenX,
      winY: window.screenY,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
  };

  const moveWindowDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = Math.round(event.screenX - drag.startX);
    const dy = Math.round(event.screenY - drag.startY);
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    if (!drag.moved) return;
    window.moveTo(drag.winX + dx, drag.winY + dy);
  };

  const endWindowDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {}
  };

  return (
    <div className="brush-os-window">
      <header
        className="brush-os-head"
        onPointerDown={startWindowDrag}
        onPointerMove={moveWindowDrag}
        onPointerUp={endWindowDrag}
        onPointerCancel={endWindowDrag}
        onLostPointerCapture={endWindowDrag}
        title="按住拖动可移动独立窗口"
        style={{ userSelect: 'none', cursor: 'move', touchAction: 'none' }}
      >
        <div>
          <b>画笔工具箱</b>
          <span>在主播放画面按住拖动绘制</span>
        </div>
        <button
          className="mini-btn"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={closeBrush}
          title="关闭并退出本次画笔（标注保留）"
        >
          关闭
        </button>
      </header>
      <div className="brush-os-body">
        <div className="brush-os-row">
          <span className="brush-os-label">图层</span>
          <button
            className={`mini-btn${state.layer === 'foreground' ? ' active' : ''}`}
            onClick={() => update({ layer: 'foreground' })}
          >
            前景
          </button>
          <button
            className={`mini-btn${state.layer === 'background' ? ' active' : ''}`}
            onClick={() => update({ layer: 'background' })}
          >
            背景
          </button>
        </div>
        <div className="brush-os-tools">
          {TOOLS.map(([id, label]) => (
            <button
              key={id}
              className={`mini-btn${state.tool === id ? ' active' : ''}`}
              onClick={() => update({ tool: id })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">颜色</span>
          <div className="brush-os-colors">
            {COLORS.map((color) => (
              <button
                key={color}
                className={`brush-os-color${state.color === color ? ' active' : ''}`}
                style={{ background: color }}
                title={color}
                onClick={() => update({ color })}
              />
            ))}
            <input
              type="color"
              value={state.color}
              onChange={(event) => update({ color: event.target.value })}
              title="自定义颜色"
            />
          </div>
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">粗细</span>
          <input
            className="brush-os-width"
            type="range"
            min={1}
            max={24}
            value={state.width}
            onChange={(event) => update({ width: Number(event.target.value) })}
          />
          <span className="brush-os-value">{state.width}px</span>
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">不透明</span>
          <input
            className="brush-os-width"
            type="range"
            min={0}
            max={100}
            value={state.opacity}
            onChange={(event) => update({ opacity: Number(event.target.value) })}
          />
          <span className="brush-os-value">{state.opacity}%</span>
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">持续</span>
          <input
            className="brush-os-width"
            type="range"
            min={1}
            max={48}
            value={state.duration}
            onChange={(event) => update({ duration: Number(event.target.value) })}
          />
          <span className="brush-os-value">{state.duration}f</span>
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">洋葱</span>
          <button className={`mini-btn${state.onion ? ' active' : ''}`} onClick={() => update({ onion: !state.onion })}>
            {state.onion ? '开' : '关'}
          </button>
          <input
            className="brush-os-width"
            type="range"
            min={1}
            max={6}
            value={state.onionCount}
            disabled={!state.onion}
            onChange={(event) => update({ onionCount: Number(event.target.value) })}
          />
          <span className="brush-os-value">{state.onionCount}f</span>
        </div>
        <div className="brush-os-note">绘制会直接写入当前播放帧；关闭窗口或按 F8 退出画笔，标注保留。</div>
        <div className="brush-os-actions">
          <button className="mini-btn" onClick={() => send({ type: 'undo' })}>
            撤销上一笔
          </button>
          <button
            className="mini-btn"
            title="一次清除全部帧、前景和背景里的所有画笔标注"
            onClick={() => send({ type: 'clearAll' })}
          >
            清空全部标注
          </button>
          <button
            className="mini-btn"
            title="清除当前帧画面可见的全部画笔标注（包括背景和跨帧持续到当前帧的笔）"
            onClick={() => send({ type: 'clearFrame' })}
          >
            清空当前帧
          </button>
          <button className="mini-btn" onClick={closeBrush}>
            退出画笔
          </button>
        </div>
      </div>
    </div>
  );
}
