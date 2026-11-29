import { useEffect, useState } from 'react';
import type { AnnotationTool } from '../types';

const COLORS = ['#ff4d4f', '#ffd166', '#4ade80', '#38bdf8', '#ffffff', '#111827'];
const TOOLS: [AnnotationTool, string][] = [
  ['pen', '画笔'], ['line', '直线'], ['arrow', '箭头'], ['rect', '矩形'], ['ellipse', '椭圆'],
];

function loadState() {
  try {
    const raw = window.localStorage.getItem('p12.brushState');
    if (raw) {
      const parsed = JSON.parse(raw) as { tool?: AnnotationTool; color?: string; width?: number };
      const tool = TOOLS.some(([id]) => id === parsed.tool) ? parsed.tool as AnnotationTool : 'pen';
      return { tool, color: typeof parsed.color === 'string' ? parsed.color : '#ff4d4f', width: Math.max(1, Math.min(24, Number(parsed.width) || 6)) };
    }
  } catch {}
  return { tool: 'pen' as AnnotationTool, color: '#ff4d4f', width: 6 };
}

export default function BrushToolboxWindow() {
  const [state, setState] = useState(loadState);
  const send = (command: { type: string; value?: unknown }) => window.api?.p1.sendBrushCommand(command);

  useEffect(() => {
    window.localStorage.setItem('p12.brushState', JSON.stringify(state));
  }, [state]);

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
  };

  return (
    <div className="brush-os-window">
      <header className="brush-os-head">
        <div><b>画笔工具箱</b><span>在主播放画面按住拖动绘制</span></div>
        <button className="mini-btn" onClick={() => window.close()} title="关闭独立画笔窗口">关闭</button>
      </header>
      <div className="brush-os-body">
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
        <div className="brush-os-note">绘制会直接写入当前播放帧；关闭此窗口可回到应用内工具条。</div>
        <div className="brush-os-actions">
          <button className="mini-btn" onClick={() => send({ type: 'undo' })}>撤销上一笔</button>
          <button className="mini-btn" onClick={() => send({ type: 'active', value: false })}>停止绘制</button>
        </div>
      </div>
    </div>
  );
}
