'use strict';

// P4-3 S2：流导出域（从 main/p1.js 拆出；公开出口经 ../p1.js 桶）。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ffmpeg = require('../ffmpeg');
const cache = require('../cache');
const logger = require('../logger');

const { safeName, assertWritableTarget } = require('./common');

const activeStreams = new Map();

async function beginStreamExport(payload) {
  const id = crypto.randomUUID();
  const outputPath = assertWritableTarget(payload.outputPath, false);
  const dir = cache.ensure(path.join('p1-export', id));
  const width = Math.max(2, Number(payload.width) || 1920);
  const height = Math.max(2, Number(payload.height) || 1080);
  const fpsValue = Math.max(1, Number(payload.fpsValue) || 24);
  const fps = String(payload.fps || fpsValue);
  const totalFrames = Math.max(1, Number(payload.totalFrames) || 1);
  const totalSeconds = Math.max(0.001, totalFrames / fpsValue);
  const crf = Math.max(0, Math.min(51, Number(payload.crf) || 18));
  const preset = String(payload.preset || 'medium');
  const includeAudio = payload.includeAudio !== false;
  let audioPlan = Array.isArray(payload.audioPlan) ? payload.audioPlan.slice() : [];
  const checks = await Promise.all(
    audioPlan.map(async (item) => {
      if (!item.path || !fs.existsSync(item.path)) return false;
      if (item.kind === 'video') {
        const info = await ffmpeg.probe(item.path);
        return !!info.hasAudio;
      }
      return true;
    }),
  );
  audioPlan = audioPlan.filter((_, index) => checks[index]);
  if (!includeAudio) audioPlan = [];

  const part = path.join(dir, 'output.part.mov');
  try {
    fs.rmSync(part, { force: true });
  } catch {}
  // pipeline=h264：渲染进程用 WebCodecs 出 Annex B 码流，主进程只做 -c copy 封装。
  const h264Stream = payload.pipeline === 'h264';
  const args = h264Stream
    ? ['-f', 'h264', '-framerate', String(fpsValue), '-i', '-']
    : ['-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', fps, '-i', '-'];
  for (const item of audioPlan) args.push('-i', item.path);
  const silentInputIndex = audioPlan.length + 1;
  if (includeAudio && !audioPlan.length) {
    args.push('-f', 'lavfi', '-t', totalSeconds.toFixed(6), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
  }
  const filters = h264Stream ? [] : [`[0:v]pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p[v]`];
  const labels = [];
  let maxGain = 0;
  audioPlan.forEach((item, index) => {
    const input = index + 1;
    const sourceStart = Math.max(0, Number(item.sourceStartSeconds) || 0);
    const duration = Math.max(0.001, Number(item.durationSeconds) || 0);
    const delayMs = Math.max(0, Math.round((Number(item.delaySeconds) || 0) * 1000));
    const gain = Math.max(0, Number(item.gain) || 1);
    maxGain = Math.max(maxGain, gain);
    const sourceEnd = sourceStart + duration;
    const fadeIn = Math.max(0, Number(item.fadeInDuration) || 0);
    const fadeOut = Math.max(0, Number(item.fadeOutDuration) || 0);
    const fadeOutStart = Math.max(0, Number(item.fadeOutStart) || 0);
    let chain =
      `[${input}:a:0]atrim=start=${sourceStart.toFixed(6)}:end=${sourceEnd.toFixed(6)},` +
      'asetpts=PTS-STARTPTS,' +
      'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,' +
      `volume=${gain.toFixed(4)},`;
    if (fadeIn > 0.001)
      chain += `afade=t=in:st=0:d=${fadeIn.toFixed(6)}${item.fadeInCurve === 'qsin' ? ':curve=qsin' : ''},`;
    if (fadeOut > 0.001)
      chain += `afade=t=out:st=${fadeOutStart.toFixed(6)}:d=${fadeOut.toFixed(6)}${item.fadeOutCurve === 'qsin' ? ':curve=qsin' : ''},`;
    chain += `adelay=delays=${delayMs}:all=1[a${index}]`;
    filters.push(chain);
    labels.push(`[a${index}]`);
  });
  let audioOut = null;
  if (!includeAudio) audioOut = null;
  else if (!labels.length) {
    filters.push(`[${silentInputIndex}:a]atrim=0:${totalSeconds.toFixed(6)},asetpts=PTS-STARTPTS[aout]`);
    audioOut = '[aout]';
  } else if (labels.length === 1) {
    const head = maxGain > 1 ? `${labels[0]}alimiter=limit=0.95,` : labels[0];
    filters.push(`${head}apad=whole_dur=${totalSeconds.toFixed(6)},atrim=0:${totalSeconds.toFixed(6)}[aout]`);
    audioOut = '[aout]';
  } else {
    filters.push(
      `${labels.join('')}amix=inputs=${labels.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95,apad=whole_dur=${totalSeconds.toFixed(6)},atrim=0:${totalSeconds.toFixed(6)}[aout]`,
    );
    audioOut = '[aout]';
  }
  const useNvenc = !h264Stream && process.env.PT_FORCE_LIBX264 !== '1' && (await ffmpeg.nvencAvailable());
  const codecArgs = h264Stream
    ? ['-c:v', 'copy']
    : useNvenc
      ? [
          '-c:v',
          'h264_nvenc',
          '-preset',
          'p5',
          '-tune',
          'hq',
          '-rc',
          'vbr',
          '-cq',
          String(crf),
          '-b:v',
          '0',
          '-spatial-aq',
          '1',
          '-threads',
          '0',
        ]
      : ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-threads', '0'];
  const encodedArgs = [
    ...args,
    ...(filters.length ? ['-filter_complex', filters.join(';')] : []),
    '-map',
    h264Stream ? '0:v' : '[v]',
    ...(audioOut ? ['-map', audioOut] : []),
    ...(h264Stream ? [] : ['-frames:v', String(totalFrames)]),
    '-t',
    totalSeconds.toFixed(6),
    ...codecArgs,
    ...(h264Stream ? [] : ['-pix_fmt', 'yuv420p']),
    '-movflags',
    '+faststart',
    ...(includeAudio ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : ['-an']),
    '-tag:v',
    'avc1',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-f',
    'mov',
    part,
  ];
  const encoderLabel = h264Stream ? 'webcodecs-h264' : useNvenc ? 'h264_nvenc' : 'libx264';
  logger.info('export.stream.begin', {
    jobId: id,
    outputPath,
    width,
    height,
    fps,
    totalFrames,
    encoder: encoderLabel,
    pipeline: h264Stream ? 'h264' : 'mjpeg',
    audioItems: audioPlan.length,
    project: typeof payload.projectSummary === 'string' ? payload.projectSummary.slice(0, 4000) : undefined,
    args: encodedArgs.join(' ').slice(0, 2000),
  });
  const child = ffmpeg.spawnPipe(encodedArgs);
  const stderr = [];
  child.stderr.on('data', (chunk) => {
    if (stderr.length < 80) stderr.push(chunk.toString('utf8'));
  });
  const done = new Promise((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal }));
  });
  const job = {
    id,
    dir,
    part,
    outputPath,
    name: safeName(payload.name),
    width,
    height,
    fpsValue,
    totalFrames,
    includeAudio,
    audioPlan,
    startedAt: Date.now(),
    child,
    stderr,
    done,
    encoder: encoderLabel,
    pipeline: h264Stream ? 'h264' : 'mjpeg',
  };
  activeStreams.set(id, job);
  return { jobId: id, encoder: job.encoder };
}

function writeStreamFrame(jobId, index, data) {
  const job = activeStreams.get(jobId);
  if (!job) throw new Error('流式导出任务不存在');
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (!buffer.length) throw new Error('空帧数据');
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(true);
    };
    job.child.stdin.once('error', finish);
    const ok = job.child.stdin.write(buffer, (err) => {
      if (err) finish(err);
      else if (ok) finish();
    });
    if (!ok) job.child.stdin.once('drain', () => finish());
  });
}

async function finishStreamExport(jobId, count, diagnostics) {
  const job = activeStreams.get(jobId);
  if (!job) throw new Error('流式导出任务不存在');
  try {
    await new Promise((resolve) => {
      try {
        job.child.stdin.end(resolve);
      } catch {
        resolve();
      }
    });
    const result = await job.done;
    if (result.code !== 0) {
      const tail = job.stderr.join('').slice(-1200);
      logger.error('export.stream.fail', new Error('FFmpeg 流式编码失败'), { jobId, code: result.code, tail });
      throw new Error('流式编码失败（FFmpeg 退出码 ' + result.code + '）\n' + tail);
    }
    let output = job.outputPath;
    if (!/\.(mov|mp4)$/i.test(output)) output += '.mov';
    fs.mkdirSync(path.dirname(output), { recursive: true });
    try {
      fs.copyFileSync(job.part, output);
    } catch (err) {
      const reason = err && err.code ? `${err.code}: ${err.message}` : String(err);
      throw new Error(
        `无法写入导出路径：${output}\n${reason}\n请确认目标文件夹可写；Windows“受控文件夹访问”可能拦截未签名程序，请允许 1-2-Player 或改存到文档/视频文件夹。`,
      );
    }
    const actual = await ffmpeg.countFrames(output);
    const info = await ffmpeg.probe(output);
    const decodedAudio = await ffmpeg.audioDuration(output);
    const videoSeconds = job.totalFrames / Math.max(1, job.fpsValue || 24);
    const audioSeconds = decodedAudio == null ? info.duration || 0 : decodedAudio;
    const deltaSeconds = Math.abs(audioSeconds - videoSeconds);
    const tolerance = Math.max(0.12, 2 / Math.max(1, job.fpsValue || 24));
    const expectAudio = !!job.includeAudio && Array.isArray(job.audioPlan) && job.audioPlan.length > 0;
    const validation = {
      ok:
        !!info.hasVideo && actual === job.totalFrames && deltaSeconds <= tolerance && (!expectAudio || !!info.hasAudio),
      hasVideo: !!info.hasVideo,
      hasAudio: !!info.hasAudio,
      expectedAudio: expectAudio,
      videoFrames: actual == null ? 0 : actual,
      expectedFrames: job.totalFrames,
      videoSeconds,
      audioSeconds,
      deltaSeconds,
      audioCodec: info.audioCodec,
      sampleRate: info.sampleRate,
      channels: info.channels,
      message: !info.hasAudio
        ? expectAudio
          ? '缺少音频流'
          : '已导出无声视频（工程中没有可用音频）'
        : actual !== job.totalFrames
          ? `视频帧数 ${actual} ≠ ${job.totalFrames}`
          : deltaSeconds > tolerance
            ? `音视频时长差 ${deltaSeconds.toFixed(3)}s 超出容差`
            : '流式导出音视频检查通过',
    };
    logger.info('export.stream.finish', {
      jobId,
      output,
      frames: actual,
      seconds: +(Date.now() - job.startedAt) / 1000,
      encoder: job.encoder,
      seekMisses: diagnostics && diagnostics.seekMisses,
      validation,
    });
    return {
      outputPath: output,
      frames: actual == null ? job.totalFrames : actual,
      expected: job.totalFrames,
      validation,
      encoder: job.encoder,
      elapsedSeconds: (Date.now() - job.startedAt) / 1000,
    };
  } finally {
    activeStreams.delete(jobId);
    try {
      fs.rmSync(job.dir, { recursive: true, force: true });
    } catch {}
  }
}

function writeStreamChunk(jobId, data) {
  const job = activeStreams.get(jobId);
  if (!job) throw new Error('流式导出任务不存在');
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (!buffer.length) return Promise.resolve(true);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(true);
    };
    job.child.stdin.once('error', finish);
    const ok = job.child.stdin.write(buffer, (err) => {
      if (err) finish(err);
      else if (ok) finish();
    });
    if (!ok) job.child.stdin.once('drain', () => finish());
  });
}

function cancelStreamExport(jobId) {
  const job = activeStreams.get(jobId);
  if (!job) return false;
  activeStreams.delete(jobId);
  try {
    job.child.stdin.end();
  } catch {}
  try {
    job.child.kill();
  } catch {}
  try {
    fs.rmSync(job.dir, { recursive: true, force: true });
  } catch {}
  return true;
}

module.exports = {
  beginStreamExport,
  writeStreamFrame,
  writeStreamChunk,
  finishStreamExport,
  cancelStreamExport,
};
