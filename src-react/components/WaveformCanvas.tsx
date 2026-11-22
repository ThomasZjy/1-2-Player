import { useEffect, useRef } from 'react';
import { loadWaveform } from '../lib/waveform';

interface Props {
  path: string;
  width: number;
  height: number;
  /** 片段在源文件里的起始比例（0–1）。 */
  start: number;
  /** 片段在源文件里的结束比例（0–1）。 */
  end: number;
  color?: string;
  className?: string;
}

export default function WaveformCanvas({ path, width, height, start, end, color = 'rgba(240, 194, 125, 0.62)', className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let alive = true;
    void loadWaveform(path).then((data) => {
      const canvas = ref.current;
      if (!alive || !canvas || !data || !data.peaks.length) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const pixelWidth = Math.max(2, Math.min(2600, Math.round(width)));
      const pixelHeight = Math.max(2, Math.round(height));
      canvas.width = Math.round(pixelWidth * dpr);
      canvas.height = Math.round(pixelHeight * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, pixelWidth, pixelHeight);
      ctx.fillStyle = color;
      const mid = pixelHeight / 2;
      const span = Math.max(0.000001, end - start);
      const total = data.peaks.length;
      // 安静素材的波形几乎是一条线：按峰值归一化，最多放大 6 倍。
      let peak = 0;
      for (const [min, max] of data.peaks) peak = Math.max(peak, Math.abs(min), Math.abs(max));
      const boost = peak > 0.01 ? Math.min(6, 0.92 / peak) : 1;
      for (let x = 0; x < pixelWidth; x++) {
        const ratio = start + (x / pixelWidth) * span;
        const index = Math.max(0, Math.min(total - 1, Math.floor(ratio * total)));
        const [min, max] = data.peaks[index];
        const top = mid - Math.max(-1, Math.min(1, max * boost)) * mid * 0.94;
        const bottom = mid - Math.max(-1, Math.min(1, min * boost)) * mid * 0.94;
        ctx.fillRect(x, top, 1, Math.max(1, bottom - top));
      }
    });
    return () => {
      alive = false;
    };
  }, [path, width, height, start, end, color]);

  return <canvas ref={ref} className={className ?? 'clip-waveform'} aria-hidden="true" />;
}
