import { useEffect, useRef, useState } from 'react';
import { montageBoxes } from '../lib/compositor';
import type { Project } from '../types';

interface Props {
  project: Project;
  view: { zoom: number; panX: number; panY: number };
  active: boolean;
  onChange: (index: number, box: { x: number; y: number; w: number; h: number } | null) => void;
}

type Box = { x: number; y: number; w: number; h: number };

export default function MontageEditor({ project, view, active, onChange }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const montage = project.montage;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [boxes, setBoxes] = useState<(Box | null)[]>([]);
  const drag = useRef<{ index: number; mode: 'move' | 'resize'; startX: number; startY: number; box: Box } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const update = () => setSize({ width: host.clientWidth, height: host.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [active]);

  useEffect(() => {
    if (!montage) { setBoxes([]); return; }
    const pixels = montageBoxes(montage.preset, project.width, project.height, montage.boxes);
    setBoxes(pixels.map((box) => ({ x: box.x / project.width, y: box.y / project.height, w: box.w / project.width, h: box.h / project.height })));
  }, [montage?.preset, JSON.stringify(montage?.boxes), project.width, project.height]);

  const baseScale = Math.min(size.width / project.width, size.height / project.height);
  const scale = baseScale * Math.max(0.1, view.zoom);
  const dw = project.width * scale;
  const dh = project.height * scale;
  const dx = (size.width - dw) / 2 + view.panX;
  const dy = (size.height - dh) / 2 + view.panY;

  const begin = (event: React.PointerEvent, index: number, mode: 'move' | 'resize') => {
    event.preventDefault();
    event.stopPropagation();
    const box = boxes[index];
    if (!box) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { index, mode, startX: event.clientX, startY: event.clientY, box };
  };

  const move = (event: React.PointerEvent) => {
    const state = drag.current;
    if (!state) return;
    const ddx = (event.clientX - state.startX) / Math.max(1, project.width * scale);
    const ddy = (event.clientY - state.startY) / Math.max(1, project.height * scale);
    setBoxes((current) => current.map((box, index) => {
      if (index !== state.index || !box) return box;
      if (state.mode === 'move') {
        return { ...box, x: Math.max(0, Math.min(1 - box.w, state.box.x + ddx)), y: Math.max(0, Math.min(1 - box.h, state.box.y + ddy)) };
      }
      return { ...box, w: Math.max(0.08, Math.min(1 - box.x, state.box.w + ddx)), h: Math.max(0.08, Math.min(1 - box.y, state.box.h + ddy)) };
    }));
  };

  const end = () => {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    const box = boxes[state.index];
    if (box && (Math.abs(box.x - state.box.x) > 0.001 || Math.abs(box.y - state.box.y) > 0.001 || Math.abs(box.w - state.box.w) > 0.001 || Math.abs(box.h - state.box.h) > 0.001)) {
      onChange(state.index, box);
    }
  };

  if (!active || !montage || montage.preset === 'radial' || boxes.length === 0) return null;

  return (
    <div ref={hostRef} className="montage-editor" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      {boxes.map((box, index) => box && (
        <div
          key={index}
          className="montage-cell"
          style={{ left: dx + box.x * dw, top: dy + box.y * dh, width: box.w * dw, height: box.h * dh }}
          onPointerDown={(event) => begin(event, index, 'move')}
          title="拖动移动宫格；拖右下角改变大小"
        >
          <span className="montage-cell-label">{index + 1}</span>
          <span className="montage-resize" onPointerDown={(event) => begin(event, index, 'resize')} />
        </div>
      ))}
    </div>
  );
}
