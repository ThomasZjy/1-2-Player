'use strict';

// P4-3 S2：直通视频导出域（从 main/p1.js 拆出；公开出口经 ../p1.js 桶）。

const fs = require('node:fs');
const ffmpeg = require('../ffmpeg');
const logger = require('../logger');

const { assertWritableTarget } = require('./common');

async function directVideoExport(payload) {
  const outputPath = assertWritableTarget(payload.outputPath, false);
  const source = String(payload.source || '');
  if (!source || !fs.existsSync(source)) throw new Error('源视频不存在：' + source);
  const width = Math.max(2, Math.round(Number(payload.width) || 1920));
  const height = Math.max(2, Math.round(Number(payload.height) || 1080));
  const fpsValue = Math.max(1, Number(payload.fpsValue) || 24);
  const startSeconds = Math.max(0, Number(payload.startSeconds) || 0);
  const durationSeconds = Math.max(0.001, Number(payload.durationSeconds) || 0.001);
  const crf = Math.max(0, Math.min(51, Number(payload.crf) || 18));
  const preset = String(payload.preset || 'medium');
  const includeAudio = payload.includeAudio !== false;
  const volume = Math.max(0, Math.min(2, Number(payload.volume) || 1));
  const part = outputPath + '.part.mov';
  try {
    fs.rmSync(part, { force: true });
  } catch {}
  const vf = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fpsValue},format=yuv420p`;
  const audioArgs = includeAudio
    ? ['-map', '0:v:0', '-map', '0:a:0?', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2']
    : ['-map', '0:v:0', '-an'];
  if (includeAudio && volume !== 1) {
    audioArgs.splice(2, 0, '-af', `volume=${volume.toFixed(4)}`);
  }
  const build = (useNvenc) => [
    '-hide_banner',
    '-y',
    '-ss',
    startSeconds.toFixed(6),
    '-i',
    source,
    '-t',
    durationSeconds.toFixed(6),
    '-vf',
    vf,
    ...(useNvenc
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
      : ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-threads', '0']),
    ...audioArgs,
    '-movflags',
    '+faststart',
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
  const useNvenc = process.env.PT_FORCE_LIBX264 !== '1' && (await ffmpeg.nvencAvailable());
  logger.info('export.direct.begin', {
    source,
    outputPath,
    width,
    height,
    fpsValue,
    startSeconds,
    durationSeconds,
    encoder: useNvenc ? 'h264_nvenc' : 'libx264',
  });
  const runOnce = (nvenc) =>
    new Promise((resolve, reject) => {
      const child = ffmpeg.spawnPipe(build(nvenc).slice(1));
      const err = [];
      child.stderr.on('data', (chunk) => err.push(String(chunk)));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else
          reject(
            new Error(String(err.join('')).split('\n').filter(Boolean).slice(-6).join('\n') || 'ffmpeg 退出码 ' + code),
          );
      });
      child.stdin.end();
    });
  try {
    await runOnce(useNvenc);
  } catch (error) {
    if (!useNvenc) throw error;
    logger.info('export.direct.fallback', { reason: String((error && error.message) || error).slice(0, 400) });
    try {
      fs.rmSync(part, { force: true });
    } catch {}
    await runOnce(false);
  }
  const info = await ffmpeg.probe(part).catch(() => ({}));
  if (!info.duration) throw new Error('直接编码输出校验失败');
  fs.copyFileSync(part, outputPath);
  try {
    fs.rmSync(part, { force: true });
  } catch {}
  logger.info('export.direct.finish', { outputPath, seconds: Number(info.duration) || 0 });
  return {
    outputPath,
    frames: Math.round((Number(info.duration) || 0) * fpsValue),
    seconds: Number(info.duration) || 0,
  };
}

module.exports = {
  directVideoExport,
};
