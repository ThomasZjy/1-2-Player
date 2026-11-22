/** 播放性能采样：Viewer 每帧写入，性能面板每 400ms 读取一次。 */
const deltas: number[] = [];
const draws: number[] = [];
let dropped = 0;
let lastAt = 0;
let totalFrames = 0;

export function recordPerfFrame(deltaMs: number, drawMs: number, fps: number): void {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0 || deltaMs > 5000) return;
  totalFrames += 1;
  deltas.push(deltaMs);
  draws.push(drawMs);
  if (deltas.length > 240) deltas.shift();
  if (draws.length > 240) draws.shift();
  const budget = 1000 / Math.max(1, fps);
  if (deltaMs > budget * 1.8) dropped += 1;
  lastAt = performance.now();
}

export function resetPerfStats(): void {
  deltas.length = 0;
  draws.length = 0;
  dropped = 0;
  totalFrames = 0;
  lastAt = 0;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[index];
}

export interface PerfSnapshot {
  fps: number;
  p50: number;
  p95: number;
  max: number;
  drawMs: number;
  dropped: number;
  frames: number;
  idle: boolean;
}

export function readPerfStats(fps: number): PerfSnapshot {
  const recent = deltas.slice(-120);
  const avg = recent.length ? recent.reduce((sum, value) => sum + value, 0) / recent.length : 0;
  return {
    fps: avg > 0 ? Math.min(999, 1000 / avg) : 0,
    p50: percentile(recent, 0.5),
    p95: percentile(recent, 0.95),
    max: recent.length ? Math.max(...recent) : 0,
    drawMs: percentile(draws.slice(-120), 0.5),
    dropped,
    frames: totalFrames,
    idle: !lastAt || performance.now() - lastAt > 1200,
  };
}
