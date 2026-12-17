import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { AnnotationLayer, AnnotationTool } from '../types';

type Dock = 'left' | 'right' | 'float';
interface PanelState {
  dock: Dock;
  left: number;
  top: number;
  collapsed: boolean;
}

interface Props {
  active: boolean;
  tool: AnnotationTool;
  color: string;
  width: number;
  frame: number;
  total: number;
  duration: number;
  layer: AnnotationLayer;
  opacity: number;
  onion: boolean;
  onionCount: number;
  tx: (value: string) => string;
  onTool: (tool: AnnotationTool) => void;
  onColor: (color: string) => void;
  onWidth: (width: number) => void;
  onLayer: (layer: AnnotationLayer) => void;
  onOpacity: (opacity: number) => void;
  onDuration: (duration: number) => void;
  onOnion: (onion: boolean) => void;
  onOnionCount: (count: number) => void;
  onUndo: () => void;
  onClose: () => void;
  onDetach: () => void;
}

const STORAGE_KEY = 'p12.brushToolbox';
const LEGACY_KEY = 'p12.paintPanel';
const DEFAULT_PANEL: PanelState = { dock: 'left', left: 12, top: 116, collapsed: false };
const COLORS = ['#ff4d4f', '#ffd166', '#4ade80', '#38bdf8', '#ffffff', '#111827'];
const TOOLS: [AnnotationTool, string][] = [
  ['pen', '画笔'], ['line', '直线'], ['arrow', '箭头'], ['rect', '矩形'], ['ellipse', '椭圆'],
];

function normalize(raw: unknown): PanelState | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<PanelState>;
  if (value.dock !== 'left' && value.dock !== 'right' && value.dock !== 'float') return null;
  if (typeof value.left !== 'number' || typeof value.top !== 'number') return null;
  return { dock: value.dock, left: value.left, top: value.top, collapsed: !!value.collapsed };
}

function loadPanel(): PanelState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = normalize(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch {}
  try {
    const legacy = window.localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as { left?: number; top?: number; collapsed?: boolean };
      if (typeof parsed.left === 'number' && typeof parsed.top === 'number') {
        return { dock: 'float', left: parsed.left, top: parsed.top, collapsed: !!parsed.collapsed };
      }
    }
  } catch {}
  return DEFAULT_PANEL;
}

function clampPosition(left: number, top: number, width: number, height: number) {
  const minLeft = 6 - width + 52;
  const minTop = 6 - height + 36;
  return {
    left: Math.max(minLeft, Math.min(Math.round(left), window.innerWidth - 52)),
    top: Math.max(minTop, Math.min(Math.round(top), window.innerHeight - 36)),
  };
}

export default function BrushToolbox({ active, tool, color, width, frame, total, duration, layer, opacity, onion, onionCount, tx, onTool, onColor, onWidth, onLayer, onOpacity, onDuration, onOnion, onOnionCount, onUndo, onClose, onDetach }: Props) {
  const [panel, setPanel] = useState<PanelState>(loadPanel);
  const rootRef = useRef<HTMLDivElement>(null);
  // DEF-003：origin* 是按住时的起点（拖动全程只读）；last* 是本帧算出的最新位置，供松手停靠判断。
  const dragRef = useRef<{ startX: number; startY: number; originLeft: number; originTop: number; lastLeft: number; lastTop: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (!active) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(panel)); } catch {}
  }, [active, panel]);

  if (!active) return null;

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      lastLeft: rect.left,
      lastTop: rect.top,
      moved: false,
    };
    if (panel.dock !== 'float') {
      setPanel((previous) => ({ ...previous, dock: 'float', left: Math.round(rect.left), top: Math.round(rect.top) }));
    }
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
  };

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    if (!drag.moved) return;
    const rect = rootRef.current?.getBoundingClientRect();
    // 指针位移是相对按住瞬间的总位移，只能加在 origin 上；不能写回 origin，否则每帧会重复累加飞走。
    const next = clampPosition(drag.originLeft + dx, drag.originTop + dy, rect?.width || 236, rect?.height || 300);
    drag.lastLeft = next.left;
    drag.lastTop = next.top;
    setPanel((previous) => ({ ...previous, dock: 'float', left: next.left, top: next.top }));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    event.preventDefault();
    event.stopPropagation();
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
    dragRef.current = null;
    if (!drag.moved) return;
    const rect = rootRef.current?.getBoundingClientRect();
    const widthNow = rect?.width || 236;
    const rightGap = window.innerWidth - (drag.lastLeft + widthNow);
    if (drag.lastLeft <= 28) {
      setPanel((previous) => ({ ...previous, dock: 'left', top: drag.lastTop }));
    } else if (rightGap <= 28) {
      setPanel((previous) => ({ ...previous, dock: 'right', top: drag.lastTop }));
    } else {
      setPanel((previous) => ({ ...previous, dock: 'float', left: drag.lastLeft, top: drag.lastTop }));
    }
  };

  const toggleCollapse = () => setPanel((previous) => ({ ...previous, collapsed: !previous.collapsed }));
  const style = { top: panel.top, ...(panel.dock === 'float' ? { left: panel.left } : {}) };

  return (
    <div
      ref={rootRef}
      className={`brush-toolbox paint-palette dock-${panel.dock}${panel.collapsed ? ' collapsed' : ''}`}
      style={style}
      data-brush-toolbox="1"
      data-brush-dock={panel.dock}
      data-brush-frame={frame}
      data-brush-duration={duration}
      data-brush-layer={layer}
      data-brush-opacity={opacity}
      data-brush-onion={onion ? 1 : 0}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div
        className="brush-head paint-palette-head"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={toggleCollapse}
        title={tx('拖动可移动位置，双击收起；要移到主窗口外，请点「独立」')}
      >
        <span className="brush-grip paint-grip">⠿</span>
        <span className="brush-title paint-title">{tx('画笔')}</span>
        <span className="brush-frame">{frame + 1}<i>/{total}</i></span>
        <button
          className="brush-head-btn"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onDetach}
          title={tx("打开可拖出主窗口的独立系统窗口，播放画面上仍可直接绘制")}
          aria-label={tx("独立窗口")}
        >独立</button>
        <button
          className="brush-head-btn"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={toggleCollapse}
          title={tx(panel.collapsed ? '展开' : '收起')}
          aria-label={tx(panel.collapsed ? '展开' : '收起')}
        >{panel.collapsed ? '▸' : '▾'}</button>
        <button
          className="brush-head-btn brush-close"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
          title={tx('关闭')}
          aria-label={tx('关闭')}
        >×</button>
      </div>
      {!panel.collapsed && (
        <div className="brush-body">
          <div className="brush-layer-seg">
            <button className={`mini-btn${layer === 'foreground' ? ' active' : ''}`} onClick={() => onLayer('foreground')} title={tx('前景标注只显示在落笔帧和持续帧内')}>{tx('前景')}</button>
            <button className={`mini-btn${layer === 'background' ? ' active' : ''}`} onClick={() => onLayer('background')} title={tx('背景标注在所有帧显示')}>{tx('背景')}</button>
          </div>
          <div className="brush-tools">
            {TOOLS.map(([value, label]) => (
              <button
                key={value}
                className={`mini-btn${tool === value ? ' active' : ''}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => onTool(value)}
              >{tx(label)}</button>
            ))}
          </div>
          <div className="brush-row">
            <span className="brush-label">{tx('颜色')}</span>
            <input
              type="color"
              value={color}
              onPointerDown={(event) => event.stopPropagation()}
              onChange={(event) => onColor(event.target.value)}
              title={tx('颜色')}
            />
            <div className="brush-swatches">
              {COLORS.map((value) => (
                <button
                  key={value}
                  className={`brush-swatch${color.toLowerCase() === value.toLowerCase() ? ' active' : ''}`}
                  style={{ background: value }}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => onColor(value)}
                  aria-label={value}
                  title={value}
                />
              ))}
            </div>
          </div>
          <div className="brush-row">
            <span className="brush-label">{tx('粗细')}</span>
            <input
              className="brush-width"
              type="range"
              min={1}
              max={24}
              value={width}
              onPointerDown={(event) => event.stopPropagation()}
              onChange={(event) => onWidth(Number(event.target.value))}
              title={tx('粗细')}
            />
            <span className="brush-value">{width}px</span>
          </div>
          <div className="brush-row">
            <span className="brush-label">{tx('不透明')}</span>
            <input className="brush-width" type="range" min={0} max={100} value={opacity} onChange={(event) => onOpacity(Number(event.target.value))} title={tx('标注不透明度')} />
            <span className="brush-value">{opacity}%</span>
          </div>
          <div className="brush-row brush-duration-row">
            <span className="brush-label">{tx('持续')}</span>
            <input className="brush-width" type="range" min={1} max={48} value={Math.max(1, Math.min(48, duration))} onChange={(event) => onDuration(Number(event.target.value))} title={tx('标注在当前帧之后保持的帧数')} />
            <span className="brush-value">{duration}f</span>
          </div>
          <div className="brush-row">
            <span className="brush-label">{tx('洋葱')}</span>
            <button className={`mini-btn${onion ? ' active' : ''}`} onClick={() => onOnion(!onion)} title={tx('暂停时显示前后帧标注，导出不包含')}>{onion ? tx('开') : tx('关')}</button>
            <input className="brush-width" type="range" min={1} max={6} value={onionCount} disabled={!onion} onChange={(event) => onOnionCount(Number(event.target.value))} />
            <span className="brush-value">{onionCount}f</span>
          </div>
          <div className="brush-footer">
            <span className="brush-hint">F8</span>
            <button
              className="mini-btn"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={onUndo}
              title={tx('撤销当前层的最后一笔，Ctrl+Z 为全局撤销')}
            >{tx('撤销')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
