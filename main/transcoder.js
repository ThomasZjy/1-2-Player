'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const ffmpeg = require('./ffmpeg');
const logger = require('./logger');

const jobs = new Map();

const VIDEO_FORMATS = new Set(['mp4', 'mov', 'mkv', 'webm', 'avi']);
const AUDIO_FORMATS = new Set(['wav', 'mp3', 'm4a', 'flac']);

function quoted(file) {
  return "'" + String(file).replace(/\\/g, '/').replace(/'/g, "'\\''") + "'";
}

function humanError(stderr) {
  const text = String(stderr || '').trim();
  if (!text) return 'FFmpeg 未返回错误信息';
  return text.split('\n').filter(Boolean).slice(-6).join('\n');
}

function outputExtension(format) {
  return '.' + format;
}

async function startTranscode(payload, emit) {
  const source = String(payload?.source || '');
  if (!source) throw new Error('请选择源文件或图片文件夹');
  if (!fs.existsSync(source)) throw new Error('源路径不存在：' + source);
  const kind = payload?.kind === 'audio' || payload?.kind === 'images' ? payload.kind : 'video';
  const format = String(payload?.format || (kind === 'audio' ? 'mp3' : kind === 'images' ? 'mp4' : 'mp4')).toLowerCase();
  if (kind === 'audio' && !AUDIO_FORMATS.has(format)) throw new Error('不支持的音频格式：' + format);
  if (kind !== 'audio' && !VIDEO_FORMATS.has(format)) throw new Error('不支持的视频格式：' + format);
  const remux = !!payload?.remux && kind !== 'images' && format !== 'webm';
  const output = String(payload?.output || '').trim() || source.replace(/\.[^/.\\]+$/, '') + outputExtension(format);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const jobId = 'tr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const args = ['-hide_banner', '-y'];
  let totalSeconds = 0;
  let concatFile = null;

  if (kind === 'images') {
    const files = fs.readdirSync(source)
      .filter((name) => /\.(png|jpe?g|tga|tiff?|bmp|webp)$/i.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!files.length) throw new Error('文件夹里没有可用的图片');
    const fps = Math.max(1, Math.min(120, Number(payload?.fps) || 24));
    totalSeconds = files.length / fps;
    concatFile = path.join(require('node:os').tmpdir(), jobId + '.txt');
    const lines = [];
    for (const name of files) {
      lines.push('file ' + quoted(path.join(source, name)));
      lines.push('duration ' + (1 / fps).toFixed(6));
    }
    lines.push('file ' + quoted(path.join(source, files[files.length - 1])));
    fs.writeFileSync(concatFile, lines.join('\n') + '\n', 'utf8');
    args.push('-f', 'concat', '-safe', '0', '-i', concatFile, '-r', String(fps), '-pix_fmt', 'yuv420p');
  } else {
    const info = await ffmpeg.probe(source).catch(() => ({}));
    totalSeconds = Number(info.duration) || 0;
    args.push('-i', source);
  }

  if (kind === 'audio') {
    args.push('-vn');
    if (format === 'wav') args.push('-c:a', 'pcm_s16le');
    else if (format === 'mp3') args.push('-c:a', 'libmp3lame', '-q:a', '2');
    else if (format === 'm4a') args.push('-c:a', 'aac', '-b:a', '192k');
    else if (format === 'flac') args.push('-c:a', 'flac');
  } else if (kind === 'images') {
    const useNvenc = format !== 'webm' && await ffmpeg.nvencAvailable();
    if (format === 'webm') args.push('-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-row-mt', '1');
    else if (useNvenc) args.push('-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '20', '-b:v', '0', '-spatial-aq', '1');
    else args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '20');
  } else if (remux) {
    args.push('-c', 'copy');
  } else if (format === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-row-mt', '1', '-c:a', 'libopus', '-b:a', '128k');
  } else {
    const useNvenc = await ffmpeg.nvencAvailable();
    if (useNvenc) args.push('-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '20', '-b:v', '0', '-spatial-aq', '1');
    else args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-threads', '0');
    args.push('-c:a', 'aac', '-b:a', '192k');
  }
  if (kind !== 'audio' && format !== 'webm' && kind !== 'images') args.push('-movflags', '+faststart');
  if (kind !== 'audio') args.push('-pix_fmt', 'yuv420p');
  args.push('-progress', 'pipe:1', '-nostats', output);

  const exe = ffmpeg.ffmpegPath();
  if (!exe) throw new Error('未找到内置 FFmpeg');
  const child = spawn(exe, args, { windowsHide: true, cwd: path.dirname(exe), stdio: ['ignore', 'pipe', 'pipe'] });
  const job = { id: jobId, child, output, format, kind, remux, startedAt: Date.now(), cancelled: false, stderr: '', totalSeconds };
  jobs.set(jobId, job);
  const progress = { jobId, percent: 0, time: 0, total: totalSeconds, format, output };
  emit('p1:transcode-progress', progress);

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      const m = /^out_time_ms=(\d+)/.exec(line);
      if (!m) continue;
      const seconds = Number(m[1]) / 1000000;
      progress.time = seconds;
      progress.percent = totalSeconds > 0 ? Math.min(99.9, (seconds / totalSeconds) * 100) : 0;
      emit('p1:transcode-progress', { ...progress });
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { job.stderr += String(chunk); if (job.stderr.length > 16000) job.stderr = job.stderr.slice(-12000); });

  const done = new Promise((resolve) => {
    child.on('error', (err) => { job.stderr += '\n' + err.message; });
    child.on('close', (code) => resolve(code));
  });
  done.then((code) => {
    jobs.delete(jobId);
    if (concatFile) { try { fs.unlinkSync(concatFile); } catch {} }
    const exists = fs.existsSync(output);
    const size = exists ? fs.statSync(output).size : 0;
    const ok = code === 0 && exists && size > 0 && !job.cancelled;
    const message = ok ? '转换完成' : job.cancelled ? '已取消' : humanError(job.stderr);
    logger.info('transcode.finish', { jobId, ok, code, output, size, seconds: (Date.now() - job.startedAt) / 1000, format, remux });
    emit('p1:transcode-done', { jobId, ok, output, size, message, code, cancelled: job.cancelled });
  });
  return { jobId, output, total: totalSeconds };
}

function cancelTranscode(jobId) {
  const job = jobs.get(jobId);
  if (!job) return false;
  job.cancelled = true;
  try { job.child.kill(); } catch {}
  return true;
}

module.exports = { startTranscode, cancelTranscode };
