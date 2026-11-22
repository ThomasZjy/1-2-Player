import type { MontageLine, MontageRegion } from '../types';

export interface Point { x: number; y: number }
export type Polygon = Point[];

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
    [0.36, 1, 0.60, 0],
    [0.68, 1, 0.92, 0],
  ],
  crossX: [
    [0, 0, 1, 1],
    [1, 0, 0, 1],
  ],
  crossDiag: [
    [0, 0.58, 1, 0.40],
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

function sideOf(line: MontageLine, point: Point): number {
  return (point.x - line.x1) * (line.y2 - line.y1) - (point.y - line.y1) * (line.x2 - line.x1);
}

function intersect(a: Point, b: Point, line: MontageLine): Point {
  const da = sideOf(line, a);
  const db = sideOf(line, b);
  const t = Math.abs(da - db) < 1e-9 ? 0 : da / (da - db);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function clipPolygon(poly: Polygon, line: MontageLine, keepPositive: boolean): Polygon {
  const result: Polygon = [];
  for (let i = 0; i < poly.length; i += 1) {
    const current = poly[i];
    const next = poly[(i + 1) % poly.length];
    const dc = sideOf(line, current);
    const dn = sideOf(line, next);
    const insideCurrent = keepPositive ? dc >= -1e-9 : dc <= 1e-9;
    const insideNext = keepPositive ? dn >= -1e-9 : dn <= 1e-9;
    if (insideCurrent) result.push(current);
    if (insideCurrent !== insideNext) result.push(intersect(current, next, line));
  }
  return result;
}

function area(poly: Polygon): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** 用若干条直线把画面矩形切成凸多边形，返回归一化顶点。 */
export function splitRect(lines: MontageLine[]): Polygon[] {
  let polys: Polygon[] = [[
    { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
  ]];
  for (const line of lines.slice(0, 4)) {
    const next: Polygon[] = [];
    for (const poly of polys) {
      const positive = clipPolygon(poly, line, true);
      const negative = clipPolygon(poly, line, false);
      if (positive.length >= 3 && area(positive) > 0.0004) next.push(positive);
      if (negative.length >= 3 && area(negative) > 0.0004) next.push(negative);
    }
    if (next.length > 0) polys = next;
  }
  return polys;
}

export function centroid(poly: Polygon): Point {
  let x = 0;
  let y = 0;
  let total = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cross = a.x * b.y - b.x * a.y;
    total += cross;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  }
  if (Math.abs(total) < 1e-9) return { x: 0.5, y: 0.5 };
  return { x: x / (3 * total), y: y / (3 * total) };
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
      clipId: old ? old.clipId : (clipIds[index] || null),
    };
  });
  return { regions, polygons: parts.map((part) => part.polygon) };
}

export function pointInPolygon(point: Point, polygon: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    const intersect = (a.y > point.y) !== (b.y > point.y)
      && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y || 1e-9) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function polygonPoints(poly: Polygon, width: number, height: number): string {
  return poly.map((point) => `${(point.x * width).toFixed(2)},${(point.y * height).toFixed(2)}`).join(' ');
}
