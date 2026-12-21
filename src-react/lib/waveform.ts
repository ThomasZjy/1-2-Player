import * as filesApi from '../platform/files';

export interface WaveformData {
  duration: number;
  buckets: number;
  peaks: [number, number][];
}

const cache = new Map<string, Promise<WaveformData | null>>();

export function loadWaveform(sourcePath: string): Promise<WaveformData | null> {
  if (!sourcePath) return Promise.resolve(null);
  const existing = cache.get(sourcePath);
  if (existing) return existing;
  const job = (async () => {
    try {
      const result = await filesApi.waveform(sourcePath);
      if (!result?.ok || !result.data || !Array.isArray(result.data.peaks) || !result.data.peaks.length) return null;
      return result.data;
    } catch {
      return null;
    }
  })();
  cache.set(sourcePath, job);
  return job;
}

export function invalidateWaveform(sourcePath?: string): void {
  if (sourcePath) cache.delete(sourcePath);
  else cache.clear();
}
