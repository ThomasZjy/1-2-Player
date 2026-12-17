// 导出用的顺序帧源提供者：每个视频片段一条 FFmpeg mjpeg 流，按时间线帧顺序取帧。
// 只前向推进；遇到回退或大幅跳帧时返回 null，由调用方回退到原有逐帧 seek 路径。
import type { Clip, Project, VideoSource } from '../types';

type Stream = {
  apiId: string;
  base: number; // 片段首帧序号
  consumed: number; // 已消费到第几帧（0 起的流内序号）
  closed: boolean;
};

const MAX_SKIP = 30;
/** 顺序帧源只在「长连续区间」或「高分辨率」时才划算：短区间下 JPEG 解码的固定成本 > seek 成本。 */
const MIN_RUN_FRAMES = 240;
const HIGH_RES_PIXELS = 2048 * 1080;

export class SequentialFrameProvider {
  private streams = new Map<string, Stream>();
  private opening = new Set<string>();
  private failed = false;

  constructor(
    private readonly project: Project,
    private readonly startFrame = 0,
    private readonly endFrame = Number.POSITIVE_INFINITY,
  ) {}

  /** 该片段在本次导出里的连续区间长度（帧）。 */
  private runLength(clip: Clip): number {
    const from = Math.max(clip.start, this.startFrame);
    const to = Math.min(clip.start + clip.duration, this.endFrame);
    return Math.max(0, to - from);
  }

  /** 自动判定：长区间或高分辨率才走顺序帧，其余交给逐帧 seek（成本更低）。 */
  private shouldUseSequential(clip: Clip, source: VideoSource): boolean {
    if ((window as unknown as { __PT_SEQ_OFF?: boolean }).__PT_SEQ_OFF) return false;
    if (this.runLength(clip) >= MIN_RUN_FRAMES) return true;
    return source.width * source.height >= HIGH_RES_PIXELS;
  }

  private sourceOf(clip: Clip): VideoSource | null {
    const source = this.project.sources.find((item) => item.id === clip.sourceId);
    return source && source.type === 'video' ? source : null;
  }

  private async open(clip: Clip, source: VideoSource): Promise<Stream | null> {
    const api = window.api as unknown as {
      seqOpen?: (payload: Record<string, unknown>) => Promise<{ id: string } | null>;
      seqNext?: (id: string) => Promise<ArrayBuffer | null>;
      seqClose?: (id: string) => Promise<boolean>;
    };
    if (this.failed || !api?.seqOpen || !api.seqNext || !api.seqClose) return null;
    const fps = this.project.fpsValue || 24;
    const opened = await api.seqOpen({
      source: source.path,
      startSec: Math.max(0, clip.inFrame) / fps,
      count: Math.max(1, clip.duration),
      fps,
      quality: 3,
    });
    if (!opened) {
      this.failed = true;
      return null;
    }
    const stream: Stream = { apiId: opened.id, base: clip.start, consumed: 0, closed: false };
    this.streams.set(clip.id, stream);
    return stream;
  }

  /** 取某片段在时间线 frame 处的帧；不可用返回 null（调用方回退）。 */
  async frameAt(clip: Clip, frame: number): Promise<ImageBitmap | null> {
    const source = this.sourceOf(clip);
    if (!source) return null;
    if (!this.shouldUseSequential(clip, source)) return null;
    let stream = this.streams.get(clip.id);
    if (!stream) {
      if (this.opening.has(clip.id)) return null;
      this.opening.add(clip.id);
      try {
        stream = (await this.open(clip, source)) || undefined;
      } finally {
        this.opening.delete(clip.id);
      }
      if (!stream) return null;
    }
    const want = frame - clip.start;
    if (want < 0 || want >= clip.duration) return null;
    if (want < stream.consumed) return null; // 需要回退：交给兜底路径
    let skipped = 0;
    while (stream.consumed < want && skipped < MAX_SKIP) {
      const dropped = await (window.api as unknown as { seqNext: (id: string) => Promise<ArrayBuffer | null> }).seqNext(
        stream.apiId,
      );
      if (!dropped) return null;
      stream.consumed += 1;
      skipped += 1;
    }
    if (stream.consumed !== want) return null;
    const jpeg = await (window.api as unknown as { seqNext: (id: string) => Promise<ArrayBuffer | null> }).seqNext(
      stream.apiId,
    );
    if (!jpeg) return null;
    stream.consumed += 1;
    try {
      return await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    for (const stream of this.streams.values()) {
      if (!stream.closed) {
        stream.closed = true;
        try {
          await (window.api as unknown as { seqClose?: (id: string) => Promise<boolean> }).seqClose?.(stream.apiId);
        } catch {
          /* ignore */
        }
      }
    }
    this.streams.clear();
  }
}
