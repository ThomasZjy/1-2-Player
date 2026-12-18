import { useEffect, useRef, useState } from 'react';
import type { AnnotationPoint, BrushTool, Project } from '../types';

const ERASER_SCREEN_WIDTH = 24;

interface Props {
  project: Project;
  active: boolean;
  tool: BrushTool;
  color: string;
  width: number;
  duration: number;
  view: { zoom: number; panX: number; panY: number };
  onCommit: (points: AnnotationPoint[]) => void;
  onErase: (points: AnnotationPoint[], width: number) => void;
}

export default function PaintOverlay({
  project,
  active,
  tool,
  color,
  width,
  duration,
  view,
  onCommit,
  onErase,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [draft, setDraft] = useState<AnnotationPoint[]>([]);
  const drawing = useRef(false);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const update = () => setSize({ width: host.clientWidth, height: host.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const geometry = () => {
    const w = size.width;
    const h = size.height;
    const baseScale = Math.min(w / project.width, h / project.height);
    const scale = baseScale * Math.max(0.1, view.zoom);
    const dw = project.width * scale;
    const dh = project.height * scale;
    return { scale, dx: (w - dw) / 2 + view.panX, dy: (h - dh) / 2 + view.panY };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width === 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);
    if (!active || draft.length === 0) return;
    const { scale, dx, dy } = geometry();
    const points = draft.map((point) => ({
      x: dx + point.x * project.width * scale,
      y: dy + point.y * project.height * scale,
    }));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (tool === 'eraser') {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let index = 1; index < points.length; index += 1) ctx.lineTo(points[index].x, points[index].y);
      ctx.lineWidth = ERASER_SCREEN_WIDTH + 2;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.stroke();
      ctx.lineWidth = ERASER_SCREEN_WIDTH;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1, width * scale);
    if (tool === 'pen') {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let index = 1; index < points.length; index += 1) ctx.lineTo(points[index].x, points[index].y);
      ctx.stroke();
    } else if (tool === 'line' || tool === 'arrow') {
      const start = points[0];
      const end = points[points.length - 1];
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      if (tool === 'arrow') {
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const head = Math.max(10, width * 4 * scale);
        ctx.beginPath();
        ctx.moveTo(end.x, end.y);
        ctx.lineTo(end.x - head * Math.cos(angle - Math.PI / 7), end.y - head * Math.sin(angle - Math.PI / 7));
        ctx.lineTo(end.x - head * Math.cos(angle + Math.PI / 7), end.y - head * Math.sin(angle + Math.PI / 7));
        ctx.closePath();
        ctx.fill();
      }
    } else {
      const start = points[0];
      const end = points[points.length - 1];
      const x = Math.min(start.x, end.x);
      const y = Math.min(start.y, end.y);
      const w = Math.abs(end.x - start.x);
      const h = Math.abs(end.y - start.y);
      if (tool === 'rect') ctx.strokeRect(x, y, w, h);
      else {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }, [active, draft, size, project.width, project.height, view.zoom, view.panX, view.panY, color, width, tool]);

  const locate = (event: React.PointerEvent<HTMLDivElement>): AnnotationPoint | null => {
    const rect = event.currentTarget.getBoundingClientRect();
    const { scale, dx, dy } = geometry();
    if (scale <= 0) return null;
    const x = (event.clientX - rect.left - dx) / (project.width * scale);
    const y = (event.clientY - rect.top - dy) / (project.height * scale);
    if (x < -0.02 || y < -0.02 || x > 1.02 || y > 1.02) return null;
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (!active || event.button !== 0) return;
    const point = locate(event);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId);
    drawing.current = true;
    setDraft([point]);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drawing.current) return;
    const point = locate(event);
    if (!point) return;
    setDraft((current) => {
      if (tool === 'pen' || tool === 'eraser') return [...current, point];
      return [current[0] || point, point];
    });
  };

  const finish = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const points = draft.length === 1 ? [draft[0], draft[0]] : draft;
    if (tool === 'eraser') {
      if (points.length >= 2) {
        const { scale } = geometry();
        onErase(points, ERASER_SCREEN_WIDTH / Math.max(0.01, scale));
      }
    } else if (points.length >= 2) {
      onCommit(points);
    }
    setDraft([]);
  };

  const cancel = () => {
    drawing.current = false;
    setDraft([]);
  };

  return (
    <div
      ref={hostRef}
      className={`paint-overlay${active ? ' active' : ''}${tool === 'eraser' ? ' eraser' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={cancel}
      onDoubleClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%' }} />
      {active && (
        <span className="paint-tip">
          {tool === 'eraser'
            ? '橡皮擦 · 按住拖动局部擦除当前图层'
            : `画笔 · 拖动画出 · Ctrl+Z 撤销 · 持续 ${duration} 帧`}
        </span>
      )}
    </div>
  );
}
