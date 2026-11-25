// G1 顺序解码探针：测量「FFmpeg 顺序解码 → 管道读帧」的真实吞吐。
// 用法：node demo/g1-seq/probe.cjs <src> [起始秒] [帧数] [宽] [高]
// 结论指标：每帧耗时、FPS、管道带宽（MB/s）。不涉及编码，只验证解码侧与 IPC 传输侧的可行性。
const { spawn } = require('node:child_process');
const path = require('node:path');

const src = process.argv[2];
if (!src) {
  console.error('用法: node demo/g1-seq/probe.cjs <src> [startSec] [frames] [width] [height]');
  process.exit(2);
}
const startSec = Number(process.argv[3] || 0);
const maxFrames = Number(process.argv[4] || 300);
const width = Number(process.argv[5] || 1920);
const height = Number(process.argv[6] || 1080);
const fps = 25;
const frameSize = width * height * 4;
const duration = maxFrames / fps;

const ffmpeg = path.join(__dirname, '..', '..', 'dist', '1-2-Player', 'resources', 'ffmpeg', 'ffmpeg.exe');
const args = [
  '-hide_banner', '-loglevel', 'error',
  '-ss', String(startSec), '-t', String(duration + 1),
  '-i', src,
  '-frames:v', String(maxFrames),
  '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${width}x${height}`,
  '-',
];

const t0 = process.hrtime.bigint();
const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });

let pending = Buffer.alloc(0);
let frames = 0;
let bytes = 0;
let firstFrameMs = 0;
const timings = [];

child.stdout.on('data', (chunk) => {
  bytes += chunk.length;
  pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
  while (pending.length >= frameSize && frames < maxFrames) {
    const frame = pending.subarray(0, frameSize);
    pending = pending.subarray(frameSize);
    frames += 1;
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (frames === 1) firstFrameMs = ms;
    timings.push(ms);
  }
});

let stderr = '';
child.stderr.on('data', (d) => (stderr += d.toString()));

child.on('close', (code) => {
  const totalMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const perFrame = frames ? totalMs / frames : 0;
  console.log(JSON.stringify({
    code,
    frames,
    width,
    height,
    frameMB: +(frameSize / 1048576).toFixed(2),
    bytesMB: +(bytes / 1048576).toFixed(1),
    totalMs: +totalMs.toFixed(0),
    firstFrameMs: +firstFrameMs.toFixed(0),
    msPerFrame: +perFrame.toFixed(2),
    fps: frames ? +(1000 / perFrame).toFixed(1) : 0,
    mbPerSec: totalMs ? +((bytes / 1048576) / (totalMs / 1000)).toFixed(1) : 0,
    stderr: stderr.trim().slice(-300),
  }, null, 2));
  if (code !== 0) process.exitCode = 1;
});
