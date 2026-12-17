/**
 * WebCodecs H.264 硬编管线。
 *
 * 合成画布 → OffscreenCanvas 快照（必须 transferToImageBitmap，不能把 canvas 直接塞进
 * VideoFrame：画布是懒读取的，队列积压时会编码成后面的帧）→ VideoEncoder（Annex B 码流）
 * → 通过 IPC 把码流块直接喂给主进程 FFmpeg 的 `-f h264` 输入，最终 `-c copy` 封装。
 *
 * 不支持 WebCodecs / H.264 硬编时抛 WebCodecsUnavailableError，调用方回退经典 JPEG 管线。
 */

type AnyRecord = Record<string, unknown>;

export class WebCodecsUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebCodecsUnavailableError';
  }
}

export type H264EncoderOptions = {
  width: number;
  height: number;
  fps: number;
  quantizer: number;
  onChunk: (chunk: Uint8Array) => Promise<void>;
  onError?: (error: Error) => void;
};

export type H264EncoderStats = {
  frames: number;
  bytes: number;
  encoder: 'hardware' | 'software';
  codec: string;
};

const MAX_QUEUE = 8;
const MAX_PENDING_WRITES = 24;

function encoderCtor(): unknown {
  return (globalThis as AnyRecord).VideoEncoder;
}

export function webCodecsAvailable(): boolean {
  return typeof encoderCtor() === 'function';
}

type Candidate = { config: AnyRecord; kind: 'hardware' | 'software'; codec: string };

function candidates(options: H264EncoderOptions): Candidate[] {
  const base: AnyRecord = {
    codec: 'avc1.640033',
    width: options.width,
    height: options.height,
    framerate: options.fps,
    latencyMode: 'quality',
    avc: { format: 'annexb' },
  };
  return [
    {
      ...base,
      config: { ...base, bitrateMode: 'quantizer', hardwareAcceleration: 'prefer-hardware' },
      kind: 'hardware' as const,
      codec: 'avc1.640033',
    },
    {
      ...base,
      config: { ...base, bitrate: 24_000_000, hardwareAcceleration: 'prefer-hardware' },
      kind: 'hardware' as const,
      codec: 'avc1.640033',
    },
    {
      ...base,
      config: { ...base, bitrate: 18_000_000, hardwareAcceleration: 'prefer-software' },
      kind: 'software' as const,
      codec: 'avc1.640033',
    },
    { ...base, config: { ...base, bitrate: 18_000_000 }, kind: 'software' as const, codec: 'avc1.640033' },
  ].map((item) => ({ config: item.config, kind: item.kind, codec: item.codec }));
}

async function pickConfig(options: H264EncoderOptions): Promise<Candidate> {
  const VE = encoderCtor() as
    | { isConfigSupported?: (config: AnyRecord) => Promise<{ supported?: boolean }> }
    | undefined;
  if (!VE) throw new WebCodecsUnavailableError('当前环境没有 WebCodecs');
  for (const candidate of candidates(options)) {
    try {
      if (typeof VE.isConfigSupported !== 'function') return candidate;
      const support = await VE.isConfigSupported(candidate.config);
      if (support && support.supported) return candidate;
    } catch {
      // 继续尝试下一个候选配置
    }
  }
  throw new WebCodecsUnavailableError('当前显卡/浏览器不支持 H.264 硬件编码');
}

export class H264StreamEncoder {
  private readonly options: H264EncoderOptions;
  private encoder: {
    configure: (config: AnyRecord) => void;
    encode: (frame: unknown, opts?: AnyRecord) => void;
    flush: () => Promise<void>;
    close: () => void;
    encodeQueueSize: number;
    ondequeue: (() => void) | null;
  } | null = null;
  private offscreen: OffscreenCanvas | null = null;
  private ctx: OffscreenCanvasRenderingContext2D | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private pendingWrites = 0;
  private kind: 'hardware' | 'software' = 'hardware';
  private codec = 'avc1.640033';
  private frameIndex = 0;
  private bytes = 0;
  private keyframeInterval = 1;
  private closed = false;
  private failure: Error | null = null;

  constructor(options: H264EncoderOptions) {
    this.options = options;
    this.keyframeInterval = Math.max(1, Math.round(options.fps * 2));
  }

  async start(): Promise<void> {
    const candidate = await pickConfig(this.options);
    const VE = encoderCtor() as new (init: AnyRecord) => NonNullable<typeof this.encoder>;
    const encoder = new VE({
      output: (
        chunk: { byteLength: number; copyTo: (target: Uint8Array) => void },
        meta?: { decoderConfig?: unknown },
      ) => {
        if (this.closed) return;
        void meta;
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        this.bytes += bytes.byteLength;
        this.pendingWrites += 1;
        this.writeChain = this.writeChain
          .then(async () => {
            try {
              await this.options.onChunk(bytes);
            } finally {
              this.pendingWrites -= 1;
            }
          })
          .catch((error: unknown) => {
            this.failure = error instanceof Error ? error : new Error(String(error));
            this.options.onError?.(this.failure);
          });
      },
      error: (error: Error) => {
        this.failure = error;
        this.options.onError?.(error);
      },
    });
    encoder.configure(candidate.config);
    this.encoder = encoder;
    this.kind = candidate.kind;
    this.codec = candidate.codec;
    const canvas = new OffscreenCanvas(this.options.width, this.options.height);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new WebCodecsUnavailableError('无法创建离屏画布');
    this.offscreen = canvas;
    this.ctx = ctx;
  }

  get stats(): H264EncoderStats {
    return { frames: this.frameIndex, bytes: this.bytes, encoder: this.kind, codec: this.codec };
  }

  /** 编码一帧；内部做真快照 + 队列背压，调用方可以按顺序 await。 */
  async pushFrame(source: HTMLCanvasElement): Promise<void> {
    if (!this.encoder || !this.offscreen || !this.ctx) throw new Error('编码器尚未启动');
    if (this.failure) throw this.failure;
    const VE = (globalThis as AnyRecord).VideoFrame as new (
      image: ImageBitmap,
      init: AnyRecord,
    ) => { close: () => void };
    while (this.encoder.encodeQueueSize > MAX_QUEUE || this.pendingWrites > MAX_PENDING_WRITES) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (this.failure) throw this.failure;
    }
    const ctx = this.ctx;
    ctx.drawImage(source, 0, 0, this.options.width, this.options.height);
    const bitmap = this.offscreen.transferToImageBitmap();
    const index = this.frameIndex;
    const frame = new VE(bitmap, {
      timestamp: Math.round((index * 1_000_000) / Math.max(1, this.options.fps)),
      duration: Math.round(1_000_000 / Math.max(1, this.options.fps)),
    });
    try {
      this.encoder.encode(frame, {
        keyFrame: index % this.keyframeInterval === 0,
        ...(this.kind === 'hardware' ? { quantizer: this.options.quantizer } : {}),
      });
    } finally {
      frame.close();
      bitmap.close();
    }
    this.frameIndex += 1;
  }

  async finish(): Promise<H264EncoderStats> {
    if (!this.encoder) throw new Error('编码器尚未启动');
    await this.encoder.flush();
    await this.writeChain;
    this.closed = true;
    try {
      this.encoder.close();
    } catch {
      /* 已关闭 */
    }
    return this.stats;
  }

  abort(): void {
    this.closed = true;
    try {
      this.encoder?.close();
    } catch {
      /* 忽略 */
    }
  }
}
