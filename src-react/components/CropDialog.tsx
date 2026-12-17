import { useEffect, useRef, useState } from 'react';
import type { Clip, CropRect, Source } from '../types';
import { translatePhrase } from '../lib/i18n';
const tx = translatePhrase;

type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w' | 'move';

const RATIOS = [
  { id: 'free', label: '自由比例', ratio: 0 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '2.39:1', label: '2.39:1', ratio: 2.39 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
];

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/** 自由比例下按边/角调整，move 则整体平移。 */
function resizeFree(start: CropRect, handle: Handle, dx: number, dy: number, min = 0.02): CropRect {
  if (handle === 'move') {
    const width = 1 - start.left - start.right;
    const height = 1 - start.top - start.bottom;
    const left = clamp(start.left + dx, 0, 1 - width);
    const top = clamp(start.top + dy, 0, 1 - height);
    return { left, top, right: 1 - left - width, bottom: 1 - top - height };
  }
  const next = { ...start };
  if (handle.includes('w')) next.left = clamp(start.left + dx, 0, 1 - start.right - min);
  if (handle.includes('e')) next.right = clamp(start.right - dx, 0, 1 - start.left - min);
  if (handle.includes('n')) next.top = clamp(start.top + dy, 0, 1 - start.bottom - min);
  if (handle.includes('s')) next.bottom = clamp(start.bottom - dy, 0, 1 - start.top - min);
  return next;
}

/** 固定比例：角按对角线、边按对边锚点推导，k = 底片比例 / 目标比例。 */
function resizeRatio(start: CropRect, handle: Handle, dx: number, dy: number, k: number, min = 0.02): CropRect {
  if (handle === 'move') return resizeFree(start, handle, dx, dy, min);
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  const width0 = 1 - start.left - start.right;
  const height0 = 1 - start.top - start.bottom;

  if (west || east) {
    const anchorX = west ? 1 - start.right : start.left;
    const rawW = west
      ? clamp(anchorX - (start.left + dx), min, anchorX)
      : clamp(start.right + width0 - dx - anchorX, min, 1 - anchorX);
    let w = rawW;
    let h = w * k;
    if (h > 1) {
      h = 1;
      w = h / k;
    }
    const left = west ? anchorX - w : anchorX;
    const top = clamp(start.top + (height0 - h) / 2, 0, 1 - h);
    return { left, top, right: 1 - left - w, bottom: 1 - top - h };
  }

  const anchorY = north ? 1 - start.bottom : start.top;
  const rawH = north
    ? clamp(anchorY - (start.top + dy), min, anchorY)
    : clamp(start.bottom + height0 - dy - anchorY, min, 1 - anchorY);
  let h = rawH;
  let w = h / k;
  if (w > 1) {
    w = 1;
    h = w * k;
  }
  const top = north ? anchorY - h : anchorY;
  const left = clamp(start.left + (width0 - w) / 2, 0, 1 - w);
  return { left, top, right: 1 - left - w, bottom: 1 - top - h };
}

function applyRatio(crop: CropRect, target: number, baseRatio: number): CropRect {
  const width = 1 - crop.left - crop.right;
  const height = 1 - crop.top - crop.bottom;
  const k = baseRatio / target;
  let w = width;
  let h = w * k;
  if (h > height) {
    h = height;
    w = h / k;
  }
  const left = clamp(crop.left + (width - w) / 2, 0, 1 - w);
  const top = clamp(crop.top + (height - h) / 2, 0, 1 - h);
  return { left, top, right: 1 - left - w, bottom: 1 - top - h };
}

interface Props {
  clip: Clip;
  source: Source;
  onClose: () => void;
  onApply: (crop: CropRect) => void;
  onPreview?: (crop: CropRect) => void;
  standalone?: boolean;
  frame?: number;
  fps?: number;
}

export default function CropDialog({
  clip,
  source,
  onClose,
  onApply,
  onPreview,
  standalone = false,
  frame: frameOverride,
  fps = 24,
}: Props) {
  const [crop, setCrop] = useState<CropRect>({ ...clip.crop });
  const [ratioId, setRatioId] = useState('free');
  const [pos, setPos] = useState(() => ({
    x: Math.max(24, Math.round((window.innerWidth - 760) / 2)),
    y: Math.max(24, Math.round((window.innerHeight - 540) / 2)),
  }));
  const previewRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ handle: Handle; x: number; y: number; crop: CropRect; rect: DOMRect } | null>(null);
  const winDrag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const baseWidth = 'width' in source ? source.width : 1920;
  const baseHeight = 'height' in source ? source.height : 1080;
  const baseRatio = baseWidth / Math.max(1, baseHeight);
  const target = RATIOS.find((item) => item.id === ratioId)?.ratio || 0;
  const videoRef = useRef<HTMLVideoElement>(null);
  const clipFrame =
    frameOverride ??
    (clip.type === 'images' || clip.type === 'video' || clip.type === 'fbx'
      ? 'inFrame' in clip
        ? clip.inFrame
        : 0
      : 0);

  useEffect(() => {
    if (!onPreview) return;
    const timer = window.setTimeout(() => onPreview(crop), 60);
    return () => window.clearTimeout(timer);
  }, [crop, onPreview]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const seek = () => {
      const time = Math.max(0, clipFrame / Math.max(1, fps));
      if (Number.isFinite(time)) video.currentTime = Math.min(time, Math.max(0, (video.duration || time) - 0.04));
    };
    if (video.readyState >= 1) seek();
    video.addEventListener('loadedmetadata', seek);
    return () => video.removeEventListener('loadedmetadata', seek);
  }, [clipFrame, fps, source]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (winDrag.current) {
        const d = winDrag.current;
        setPos({ x: Math.max(-200, d.px + event.clientX - d.x), y: Math.max(0, d.py + event.clientY - d.y) });
        return;
      }
      const drag = dragRef.current;
      if (!drag) return;
      const dx = (event.clientX - drag.x) / Math.max(1, drag.rect.width);
      const dy = (event.clientY - drag.y) / Math.max(1, drag.rect.height);
      setCrop(
        target > 0
          ? resizeRatio(drag.crop, drag.handle, dx, dy, baseRatio / target)
          : resizeFree(drag.crop, drag.handle, dx, dy),
      );
    };
    const onUp = () => {
      dragRef.current = null;
      winDrag.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [target, baseRatio]);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>, handle: Handle) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = { handle, x: event.clientX, y: event.clientY, crop, rect };
  };

  const startWindowDrag = (event: React.PointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    winDrag.current = { x: event.clientX, y: event.clientY, px: pos.x, py: pos.y };
  };

  const frame = clipFrame;
  const imageUrl =
    source.type === 'images' ? source.assets[0]?.thumbUrl || source.assets[0]?.originalUrl || null : null;

  const body = (
    <div
      className={standalone ? 'crop-dialog standalone' : 'crop-dialog'}
      role="dialog"
      style={standalone ? undefined : { left: pos.x, top: pos.y }}
    >
      <header
        onPointerDown={standalone ? undefined : startWindowDrag}
        title={standalone ? undefined : '拖动标题栏移动窗口'}
      >
        <h2>精调裁剪 · {clip.name}</h2>
        <span className="crop-window-hint">
          {tx(standalone ? '独立窗口 · 可拖到第二块屏幕' : '拖动窗口标题可移动')}
        </span>
        <button className="icon-btn" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="crop-dialog-body">
        <div className="crop-fields">
          {(['left', 'top', 'right', 'bottom'] as const).map((edge) => (
            <label key={edge}>
              <span>{tx(edge === 'left' ? '左' : edge === 'top' ? '上' : edge === 'right' ? '右' : '下')}</span>
              <input
                type="number"
                min={0}
                max={96}
                step={1}
                value={Math.round(crop[edge] * 100)}
                onChange={(event) => {
                  const value = clamp(Number(event.target.value) || 0, 0, 96) / 100;
                  const next = { ...crop, [edge]: value };
                  setCrop(target > 0 ? applyRatio(next, target, baseRatio) : next);
                }}
              />
              <span>%</span>
            </label>
          ))}
          <label>
            <span>{tx('比例')}</span>
            <select
              value={ratioId}
              onChange={(event) => {
                const id = event.target.value;
                setRatioId(id);
                const ratio = RATIOS.find((item) => item.id === id)?.ratio || 0;
                if (ratio > 0) setCrop((current) => applyRatio(current, ratio, baseRatio));
              }}
            >
              {RATIOS.map((item) => (
                <option key={item.id} value={item.id}>
                  {tx(item.label)}
                </option>
              ))}
            </select>
          </label>
          <button className="mini-btn" onClick={() => setCrop({ left: 0, top: 0, right: 0, bottom: 0 })}>
            {tx('重置')}
          </button>
          <p className="muted small">{tx('裁剪框内拖动可平移；拖四边或四角调整大小；选比例后保持比例。')}</p>
        </div>
        <div className="crop-preview" ref={previewRef}>
          {imageUrl ? (
            <img src={imageUrl} alt="" draggable={false} />
          ) : source.type === 'video' && source.url ? (
            <video
              ref={videoRef}
              src={source.url}
              muted
              preload="auto"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          ) : (
            <div className="crop-preview-empty">{source.name}</div>
          )}
          <div
            className="crop-box"
            style={{
              left: `${crop.left * 100}%`,
              top: `${crop.top * 100}%`,
              width: `${Math.max(0, 1 - crop.left - crop.right) * 100}%`,
              height: `${Math.max(0, 1 - crop.top - crop.bottom) * 100}%`,
            }}
          >
            <div className="crop-thirds" onPointerDown={(event) => startDrag(event, 'move')} />
            {(['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] as const).map((handle) => (
              <div
                key={handle}
                className={`crop-handle ${handle}`}
                onPointerDown={(event) => startDrag(event, handle)}
              />
            ))}
          </div>
          <span className="crop-frame-tag">{tx(`第 ${frame + 1} 帧`)}</span>
        </div>
      </div>
      <footer>
        <button onClick={onClose}>{tx('取消')}</button>
        <button className="primary" onClick={() => onApply(crop)}>
          {tx('应用裁剪')}
        </button>
      </footer>
    </div>
  );

  if (standalone) return <div className="crop-window-root">{body}</div>;
  return <div className="crop-window-layer">{body}</div>;
}
