import { useEffect, useRef, useState } from 'react';
import * as eventsApi from '../platform/events';
import * as filesApi from '../platform/files';
import * as toolsApi from '../platform/tools';
import type { AnnotationPoint, AnnotationTool } from '../types';

interface PaintPayload {
  background: string;
  frame: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  clipName?: string;
}

const TOOLS: [AnnotationTool, string][] = [
  ['pen', '画笔'],
  ['line', '直线'],
  ['arrow', '箭头'],
  ['rect', '矩形'],
  ['ellipse', '椭圆'],
];

export default function PaintWindow() {
  const [payload, setPayload] = useState<PaintPayload | null>(null);
  const [tool, setTool] = useState<AnnotationTool>('pen');
  const [color, setColor] = useState('#ffcf33');
  const [width, setWidth] = useState(6);
  const [duration, setDuration] = useState(1);
  const [points, setPoints] = useState<AnnotationPoint[]>([]);
  const [drawing, setDrawing] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const draftRef = useRef<AnnotationPoint[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!filesApi.hasApi()) return;
    const off = eventsApi.on('p1:paint-payload', (raw) => {
      const data = raw as PaintPayload | null;
      if (!data || !data.background) return;
      setPayload(data);
      setDuration(Math.max(1, Math.round(data.duration || 1)));
      setPoints([]);
      setReady(false);
      const image = new Image();
      image.onload = () => {
        imageRef.current = image;
        setReady(true);
      };
      image.onerror = () => setReady(true);
      image.src = data.background;
    });
    return () => off();
  }, []);

  useEffect(() => {
    if (!payload) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = payload.width;
    canvas.height = payload.height;
    render();
  }, [payload, ready, points, drawing, tool, color, width]);

  const normalized = (event: React.PointerEvent<HTMLCanvasElement>): AnnotationPoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    };
  };

  const render = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !payload) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (imageRef.current) ctx.drawImage(imageRef.current, 0, 0, canvas.width, canvas.height);
    else {
      ctx.fillStyle = '#0d1015';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    const list: AnnotationPoint[][] = (drawing ? [points, draftRef.current] : [points]).filter(
      (stroke) => stroke.length > 0,
    );
    for (const stroke of list) drawStroke(ctx, stroke);
  };

  const drawStroke = (ctx: CanvasRenderingContext2D, stroke: AnnotationPoint[]) => {
    if (!payload || stroke.length < 1) return;
    const sx = payload.width;
    const sy = payload.height;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width * (sx / 960);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pts = stroke.map((p) => ({ x: p.x * sx, y: p.y * sy }));
    if (tool === 'pen') {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    } else if (pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      if (tool === 'line' || tool === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        if (tool === 'arrow') {
          const angle = Math.atan2(b.y - a.y, b.x - a.x);
          const head = Math.max(12, width * 4 * (sx / 960));
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(b.x - head * Math.cos(angle - Math.PI / 7), b.y - head * Math.sin(angle - Math.PI / 7));
          ctx.lineTo(b.x - head * Math.cos(angle + Math.PI / 7), b.y - head * Math.sin(angle + Math.PI / 7));
          ctx.closePath();
          ctx.fill();
        }
      } else {
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x);
        const h = Math.abs(b.y - a.y);
        ctx.beginPath();
        if (tool === 'rect') ctx.rect(x, y, w, h);
        else ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  };

  const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!payload) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
    draftRef.current = [normalized(event)];
    setDrawing(true);
    render();
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const next = normalized(event);
    if (tool === 'pen') draftRef.current = [...draftRef.current, next];
    else draftRef.current = [draftRef.current[0], next];
    render();
  };
  const up = () => {
    if (!drawing) return;
    const stroke = draftRef.current;
    if (stroke.length >= 1) setPoints(stroke);
    draftRef.current = [];
    setDrawing(false);
    render();
  };

  const undo = () => setPoints((current) => current.slice(0, -1));
  const apply = () => {
    if (!payload || !points.length) {
      window.close();
      return;
    }
    toolsApi.applyPaintWindow({
      tool,
      color,
      width,
      frame: payload.frame,
      duration,
      points,
    });
  };

  if (!payload) {
    return (
      <div className="paint-window">
        <div className="paint-window-wait">等待当前画面…</div>
      </div>
    );
  }

  return (
    <div className="paint-window">
      <header className="paint-window-head">
        <div>
          <b>画笔标注</b>
          <span>
            第 {payload.frame + 1} 帧 · {payload.width}×{payload.height} · {payload.fps} fps
          </span>
        </div>
        <div className="paint-window-actions">
          <button className="mini-btn" onClick={undo} disabled={!points.length}>
            撤销
          </button>
          <button className="mini-btn" onClick={() => setPoints([])} disabled={!points.length}>
            清空
          </button>
          <button className="mini-btn" onClick={() => toolsApi.cancelPaintWindow()}>
            取消
          </button>
          <button className="mini-btn primary" onClick={apply}>
            应用标注
          </button>
        </div>
      </header>
      <div className="paint-window-tools">
        {TOOLS.map(([value, label]) => (
          <button key={value} className={`mini-btn${tool === value ? ' active' : ''}`} onClick={() => setTool(value)}>
            {label}
          </button>
        ))}
        <input type="color" value={color} onChange={(event) => setColor(event.target.value)} title="颜色" />
        <input
          type="range"
          min={1}
          max={24}
          value={width}
          onChange={(event) => setWidth(Number(event.target.value))}
          title="粗细"
        />
        <span className="muted small">{width}px</span>
        <label className="paint-window-duration">
          持续
          <input
            type="number"
            min={1}
            max={9999}
            value={duration}
            onChange={(event) => setDuration(Math.max(1, Number(event.target.value) || 1))}
          />
          帧
        </label>
      </div>
      <div className="paint-window-stage">
        <canvas
          ref={canvasRef}
          className="paint-window-canvas"
          style={{ aspectRatio: `${payload.width} / ${payload.height}` }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
      </div>
      <footer className="paint-window-foot">
        <span>
          在画面上拖动绘制；标注会从第 {payload.frame + 1} 帧开始，持续 {duration} 帧。
        </span>
      </footer>
    </div>
  );
}
