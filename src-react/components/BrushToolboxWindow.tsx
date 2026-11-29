import { useEffect, useState } from 'react';
import type { AnnotationLayer, AnnotationTool } from '../types';

const COLORS = ['#ff4d4f', '#ffd166', '#4ade80', '#38bdf8', '#ffffff', '#111827'];
const TOOLS: [AnnotationTool, string][] = [
  ['pen', '画笔'], ['line', '直线'], ['arrow', '箭头'], ['rect', '矩形'], ['ellipse', '椭圆'],
];

interface BrushState {
  tool: AnnotationTool; color: string; width: number;
  layer: AnnotationLayer; opacity: number; duration: number; onion: boolean; onionCount: number;
}

function loadState(): BrushState {
  try {
    const raw = window.localStorage.getItem('p12.brushState');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BrushState>;
      const tool = TOOLS.some(([id]) => id === parsed.tool) ? parsed.tool as AnnotationTool : 'pen';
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
  return { tool: 'pen' as AnnotationTool, color: '#ff4d4f', width: 6, layer: 'foreground', opacity: 100, duration: 1, onion: false, onionCount: 2 };
}

export default function BrushToolboxWindow() {
  const [state, setState] = useState(loadState);
  const send = (command: { type: string; value?: unknown }) => window.api?.p1.sendBrushCommand(command);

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

  useEffect(() => {
    const off = window.api?.on('p1:brush-command', (data) => {
      const command = data as { type?: string };
      if (command?.type === 'target') window.close();
    });
    return off;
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

  return (
    <div className="brush-os-window">
      <header className="brush-os-head">
        <div><b>画笔工具箱</b><span>在主播放画面按住拖动绘制</span></div>
        <button className="mini-btn" onClick={() => window.close()} title="关闭独立画笔窗口">关闭</button>
      </header>
      <div className="brush-os-body">
        <div className="brush-os-row">
          <span className="brush-os-label">图层</span>
          <button className={`mini-btn${state.layer === 'foreground' ? ' active' : ''}`} onClick={() => update({ layer: 'foreground' })}>前景</button>
          <button className={`mini-btn${state.layer === 'background' ? ' active' : ''}`} onClick={() => update({ layer: 'background' })}>背景</button>
        </div>
        <div className="brush-os-tools">
          {TOOLS.map(([id, label]) => (
            <button key={id} className={`mini-btn${state.tool === id ? ' active' : ''}`} onClick={() => update({ tool: id })}>{label}</button>
          ))}
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">颜色</span>
          <div className="brush-os-colors">
            {COLORS.map((color) => (
              <button key={color} className={`brush-os-color${state.color === color ? ' active' : ''}`} style={{ background: color }} title={color} onClick={() => update({ color })} />
            ))}
            <input type="color" value={state.color} onChange={(event) => update({ color: event.target.value })} title="自定义颜色" />
          </div>
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">粗细</span>
          <input className="brush-os-width" type="range" min={1} max={24} value={state.width} onChange={(event) => update({ width: Number(event.target.value) })} />
          <span className="brush-os-value">{state.width}px</span>
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">不透明</span>
          <input className="brush-os-width" type="range" min={0} max={100} value={state.opacity} onChange={(event) => update({ opacity: Number(event.target.value) })} />
          <span className="brush-os-value">{state.opacity}%</span>
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">持续</span>
          <input className="brush-os-width" type="range" min={1} max={48} value={state.duration} onChange={(event) => update({ duration: Number(event.target.value) })} />
          <span className="brush-os-value">{state.duration}f</span>
        </div>
        <div className="brush-os-row">
          <span className="brush-os-label">洋葱</span>
          <button className={`mini-btn${state.onion ? ' active' : ''}`} onClick={() => update({ onion: !state.onion })}>{state.onion ? '开' : '关'}</button>
          <input className="brush-os-width" type="range" min={1} max={6} value={state.onionCount} disabled={!state.onion} onChange={(event) => update({ onionCount: Number(event.target.value) })} />
          <span className="brush-os-value">{state.onionCount}f</span>
        </div>
        <div className="brush-os-note">绘制会直接写入当前播放帧；关闭此窗口可回到应用内工具条。</div>
        <div className="brush-os-actions">
          <button className="mini-btn" onClick={() => send({ type: 'undo' })}>撤销上一笔</button>
          <button className="mini-btn" onClick={() => send({ type: 'active', value: false })}>停止绘制</button>
        </div>
      </div>
    </div>
  );
}
