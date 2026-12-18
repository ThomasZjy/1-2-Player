import type { MontageLine, MontageRegion } from '../types';
import { centroid, pointInPolygon, splitRect } from '../../shared/renderPlan.js';
import type { Point, Polygon } from '../../shared/renderPlan.js';

export { centroid, pointInPolygon, splitRect };
export type { Point, Polygon };

export type MontagePresetId = 'threeSlash' | 'crossX' | 'crossDiag' | 'vertical' | 'horizontal' | 'radial';

export const MONTAGE_PRESETS: { id: MontagePresetId; label: string }[] = [
  { id: 'threeSlash', label: '三斜线' },
  { id: 'crossX', label: '对角 X' },
  { id: 'crossDiag', label: '一横一斜' },
  { id: 'vertical', label: '竖分割' },
  { id: 'horizontal', label: '横分割' },
  { id: 'radial', label: '中心放射' },
];

const PRESET_LINES: Record<MontagePresetId, [number, number, number, number][]> = {
  threeSlash: [
    [0.04, 1, 0.28, 0],
    [0.36, 1, 0.6, 0],
    [0.68, 1, 0.92, 0],
  ],
  crossX: [
    [0, 0, 1, 1],
    [1, 0, 0, 1],
  ],
  crossDiag: [
    [0, 0.58, 1, 0.4],
    [0.38, 1, 0.64, 0],
  ],
  vertical: [[0.5, 0, 0.5, 1]],
  horizontal: [[0, 0.5, 1, 0.5]],
  radial: [
    [0, 0, 1, 1],
    [1, 0, 0, 1],
    [0.5, 0, 0.5, 1],
    [0, 0.5, 1, 0.5],
  ],
};

let seq = 0;
export function montageId(prefix = 'm'): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

export function makeLine(x1: number, y1: number, x2: number, y2: number): MontageLine {
  const a = snapToBorder({ x: clamp01(x1), y: clamp01(y1) });
  const b = snapToBorder({ x: clamp01(x2), y: clamp01(y2) });
  return { id: montageId('line'), x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

export function presetLines(preset: MontagePresetId): MontageLine[] {
  return PRESET_LINES[preset].map(([x1, y1, x2, y2]) => makeLine(x1, y1, x2, y2));
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

/** 把端点吸附到最近的画面边框。 */
export function snapToBorder(point: Point, threshold = 0.035): Point {
  const { x, y } = point;
  const distances = [
    { side: 'left', value: x },
    { side: 'right', value: 1 - x },
    { side: 'top', value: y },
    { side: 'bottom', value: 1 - y },
  ].sort((a, b) => a.value - b.value);
  const nearest = distances[0];
  if (nearest.value > threshold) return { x: clamp01(x), y: clamp01(y) };
  if (nearest.side === 'left') return { x: 0, y: clamp01(y) };
  if (nearest.side === 'right') return { x: 1, y: clamp01(y) };
  if (nearest.side === 'top') return { x: clamp01(x), y: 0 };
  return { x: clamp01(x), y: 1 };
}

/** 按从上到下、从左到右排序区域，并生成锚点。 */
export function regionAnchors(polys: Polygon[]): { polygon: Polygon; anchor: Point }[] {
  return polys
    .map((polygon) => ({ polygon, anchor: centroid(polygon) }))
    .sort((a, b) => (Math.abs(a.anchor.y - b.anchor.y) < 0.08 ? a.anchor.x - b.anchor.x : a.anchor.y - b.anchor.y));
}

/** 新线条集合生成区域：保留仍在原区域内的绑定，其余按顺序补位。 */
export function rebuildRegions(
  lines: MontageLine[],
  previous: MontageRegion[],
  clipIds: string[],
): { regions: MontageRegion[]; polygons: Polygon[] } {
  const parts = regionAnchors(splitRect(lines));
  const regions = parts.map(({ polygon, anchor }, index) => {
    const old = previous.find((item) => pointInPolygon(item.anchor, polygon));
    return {
      id: old?.id || montageId('region'),
      anchor,
      clipId: old ? old.clipId : clipIds[index] || null,
    };
  });
  return { regions, polygons: parts.map((part) => part.polygon) };
}

export function polygonPoints(poly: Polygon, width: number, height: number): string {
  return poly.map((point) => `${(point.x * width).toFixed(2)},${(point.y * height).toFixed(2)}`).join(' ');
}
