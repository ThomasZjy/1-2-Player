'use strict';

// T17：独立画笔窗位置/大小（Electron DIP）。纯函数便于单测，不依赖 electron。
const MIN_WIDTH = 280;
const MIN_HEIGHT = 420;
const DEFAULT_WIDTH = 320;
const DEFAULT_HEIGHT = 600;
const GAP = 12;

function areasOf(displays) {
  return (Array.isArray(displays) ? displays : [])
    .map((display) => (display && display.workArea ? display.workArea : display))
    .filter(
      (area) =>
        area &&
        [area.x, area.y, area.width, area.height].every((value) => Number.isFinite(Number(value))) &&
        Number(area.width) > 0 &&
        Number(area.height) > 0,
    )
    .map((area) => ({
      x: Math.round(Number(area.x)),
      y: Math.round(Number(area.y)),
      width: Math.round(Number(area.width)),
      height: Math.round(Number(area.height)),
    }));
}

function pickArea(rect, areas) {
  let best = null;
  let bestOverlap = 0;
  for (const area of areas) {
    const overlapWidth = Math.max(0, Math.min(rect.x + rect.width, area.x + area.width) - Math.max(rect.x, area.x));
    const overlapHeight = Math.max(0, Math.min(rect.y + rect.height, area.y + area.height) - Math.max(rect.y, area.y));
    const overlap = overlapWidth * overlapHeight;
    if (overlap > bestOverlap) {
      best = area;
      bestOverlap = overlap;
    }
  }
  if (best) return best;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  let nearest = null;
  let nearestDistance = Infinity;
  for (const area of areas) {
    const px = Math.max(area.x, Math.min(cx, area.x + area.width));
    const py = Math.max(area.y, Math.min(cy, area.y + area.height));
    const distance = (px - cx) * (px - cx) + (py - cy) * (py - cy);
    if (distance < nearestDistance) {
      nearest = area;
      nearestDistance = distance;
    }
  }
  return nearest;
}

function clampToArea(candidate, area) {
  const width = Math.max(Math.min(MIN_WIDTH, area.width), Math.min(Math.round(candidate.width), area.width));
  const height = Math.max(Math.min(MIN_HEIGHT, area.height), Math.min(Math.round(candidate.height), area.height));
  const x = Math.max(area.x, Math.min(Math.round(candidate.x), area.x + area.width - width));
  const y = Math.max(area.y, Math.min(Math.round(candidate.y), area.y + area.height - height));
  return { x, y, width, height };
}

// 有有效记录：最小尺寸生效；选交叠最多的屏或最近的屏，并完整夹回它的 workArea。
function fitBrushBounds(candidate, displays) {
  const areas = areasOf(displays);
  if (!areas.length || !candidate || typeof candidate !== 'object') return null;
  const numeric = ['x', 'y', 'width', 'height'].map((key) => Number(candidate[key]));
  if (!numeric.every(Number.isFinite)) return null;
  const [x, y, width, height] = numeric;
  if (width <= 0 || height <= 0) return null;
  const area = pickArea({ x, y, width, height }, areas);
  return clampToArea({ x, y, width, height }, area);
}

// 无记录：优先贴主窗右侧 12px；空间不足/主窗最大化时贴主屏 workArea 右侧，仍不越界。
function defaultBrushBounds(mainBounds, displays) {
  const areas = areasOf(displays);
  if (!areas.length) return null;
  const validMain =
    mainBounds &&
    ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(Number(mainBounds[key]))) &&
    Number(mainBounds.width) > 0 &&
    Number(mainBounds.height) > 0;
  const main = validMain
    ? {
        x: Number(mainBounds.x),
        y: Number(mainBounds.y),
        width: Number(mainBounds.width),
        height: Number(mainBounds.height),
      }
    : areas[0];
  const area = pickArea(main, areas);
  const width = Math.min(DEFAULT_WIDTH, area.width);
  const height = Math.min(DEFAULT_HEIGHT, area.height);
  let x = Math.round(main.x + main.width + GAP);
  if (x + width > area.x + area.width) x = area.x + area.width - width - GAP;
  x = Math.max(area.x, Math.min(x, area.x + area.width - width));
  const y = Math.max(area.y, Math.min(Math.round(main.y), area.y + area.height - height));
  return { x, y, width, height };
}

module.exports = { MIN_WIDTH, MIN_HEIGHT, DEFAULT_WIDTH, DEFAULT_HEIGHT, GAP, fitBrushBounds, defaultBrushBounds };
