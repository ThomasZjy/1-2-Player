// 顺序帧源：把一个视频区间按时间顺序解成 JPEG 帧流，供导出时逐帧取用。
// 设计要点：
// - 不预载：只保留 readAhead 帧（默认 2），消费端拿一帧补一帧；
// - 顺序：一次 ffmpeg 进程覆盖整段，避免逐帧 seek 的 183ms/帧；
// - 可取消：close() 杀掉子进程并释放队列；
// - 兜底：调用方在 seek/乱序场景下可改回逐帧取帧（本模块不负责）。
const { spawn } = require('node:child_process');

const SOI = 0xffd8;
const EOI = 0xffd9;

function splitJpeg(buf) {
  // 从缓冲区里切出完整的 JPEG 帧（以 SOI 开头、EOI 结尾），返回 [帧数组, 剩余缓冲]
  const frames = [];
  let rest = buf;
  while (true) {
    const start = rest.indexOf(Buffer.from([0xff, 0xd8]));
    if (start < 0) return [frames, Buffer.alloc(0)];
    const end = rest.indexOf(Buffer.from([0xff, 0xd9]), start + 2);
    if (end < 0) return [frames, rest.subarray(start)];
    frames.push(rest.subarray(start, end + 2));
    rest = rest.subarray(end + 2);
  }
}

class SequentialFrameSource {
  constructor({ ffmpeg, source, startSec, count, fps, quality = 3, width, height }) {
    this.source = source;
    this.ffmpeg = ffmpeg;
    this.startSec = Math.max(0, Number(startSec) || 0);
    this.count = Math.max(1, Number(count) || 1);
    this.fps = Number(fps) || 25;
    this.quality = quality;
    this.width = width;
    this.height = height;
    this.frames = [];
    this.pending = Buffer.alloc(0);
    this.delivered = 0;
    this.waiters = [];
    this.closed = false;
    this.readAhead = 2;
    this.resumed = true;
    this.error = null;
    this.child = null;
  }

  _args() {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      String(this.startSec),
      '-t',
      String(this.count / this.fps + 1),
      '-i',
      this.source,
      '-frames:v',
      String(this.count),
      '-f',
      'mjpeg',
      '-q:v',
      String(this.quality),
    ];
    if (this.width && this.height) args.push('-s', `${this.width}x${this.height}`);
    args.push('-');
    return args;
  }

  start() {
    this.child = spawn(this.ffmpeg, this._args(), { stdio: ['ignore', 'pipe', 'pipe'] });
    this.child.stdout.on('data', (chunk) => {
      this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
      const [frames, rest] = splitJpeg(this.pending);
      this.pending = rest;
      if (frames.length) {
        this.frames.push(...frames);
        this._wake();
        this._applyBackpressure();
      }
    });
    this.child.stderr.on('data', (chunk) => {
      this.error = chunk.toString().trim().slice(-300);
    });
    this.child.on('close', () => {
      this.finished = true;
      this._wake();
    });
    return this;
  }

  _applyBackpressure() {
    if (!this.child) return;
    const full = this.frames.length >= this.readAhead;
    if (full && this.resumed) {
      this.child.stdout.pause();
      this.resumed = false;
    }
    if (!full && !this.resumed) {
      this.child.stdout.resume();
      this.resumed = true;
    }
  }

  _wake() {
    const waiters = this.waiters;
    this.waiters = [];
    for (const resolve of waiters) resolve();
  }

  /** 取下一帧（JPEG Buffer）；没有则等待，源结束返回 null。 */
  async next() {
    while (true) {
      if (this.closed) return null;
      if (this.frames.length) {
        const frame = this.frames.shift();
        this.delivered += 1;
        this._applyBackpressure();
        return frame;
      }
      if (this.finished) return null;
      await new Promise((resolve) => this.waiters.push(resolve));
    }
  }

  close() {
    this.closed = true;
    this.frames.length = 0;
    if (this.child && !this.child.killed) {
      try {
        this.child.kill();
      } catch {
        /* ignore */
      }
    }
    this._wake();
  }
}

module.exports = { SequentialFrameSource, splitJpeg, SOI, EOI };
