// G1 顺序帧源基准：测量「顺序出帧 → 消费者取帧」的帧成本（不含合成/编码）。
// 用法：node demo/g1-seq/bench.cjs <src> [startSec] [frames]
const path = require('node:path');
const { SequentialFrameSource } = require('../../main/seqFrames.js');

const src = process.argv[2];
const startSec = Number(process.argv[3] || 10);
const count = Number(process.argv[4] || 300);
if (!src) {
  console.error('用法: node demo/g1-seq/bench.cjs <src> [startSec] [frames]');
  process.exit(2);
}
const ffmpeg = path.join(__dirname, '..', '..', 'dist', '1-2-Player', 'resources', 'ffmpeg', 'ffmpeg.exe');

(async () => {
  const source = new SequentialFrameSource({ ffmpeg, source: src, startSec, count, fps: 25, quality: 3 }).start();
  const t0 = process.hrtime.bigint();
  let frames = 0;
  let bytes = 0;
  let firstMs = 0;
  for (;;) {
    const jpeg = await source.next();
    if (!jpeg) break;
    frames += 1;
    bytes += jpeg.length;
    if (frames === 1) firstMs = Number(process.hrtime.bigint() - t0) / 1e6;
    // 模拟消费者：让出事件循环，验证不会因为缓冲耗尽而阻塞
    if (frames % 25 === 0) await new Promise((r) => setImmediate(r));
  }
  const totalMs = Number(process.hrtime.bigint() - t0) / 1e6;
  source.close();
  const per = frames ? totalMs / frames : 0;
  console.log(JSON.stringify({
    frames,
    totalMs: +totalMs.toFixed(0),
    firstFrameMs: +firstMs.toFixed(0),
    msPerFrame: +per.toFixed(2),
    fps: frames ? +(1000 / per).toFixed(1) : 0,
    avgKB: frames ? +(bytes / frames / 1024).toFixed(0) : 0,
    totalMB: +(bytes / 1048576).toFixed(1),
    error: source.error || null,
  }, null, 2));
})();
