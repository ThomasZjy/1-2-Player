'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const ffmpeg = require('./ffmpeg');
const logger = require('./logger');
const { outputExtension, normalizeOutput } = require('./outputPath');

const jobs = new Map();

const VIDEO_FORMATS = new Set(['mp4', 'mov', 'mkv', 'webm', 'avi']);
const AUDIO_FORMATS = new Set(['wav', 'mp3', 'm4a', 'flac']);

// 各容器可直接容纳的视频 / 音频编码（用于判断能否 -c copy 换封装）。
const VIDEO_COPY = {
  mp4: new Set(['h264', 'hevc', 'av1', 'mpeg4', 'mjpeg', 'vp9']),
  mov: new Set(['h264', 'hevc', 'av1', 'prores', 'mjpeg', 'png', 'qtrle', 'mpeg4', 'dvvideo', 'rawvideo']),
  mkv: new Set(['h264', 'hevc', 'av1', 'vp8', 'vp9', 'mpeg4', 'prores', 'mjpeg', 'theora', 'dvvideo', 'ffv1']),
  webm: new Set(['vp8', 'vp9', 'av1']),
  avi: new Set(['h264', 'mpeg4', 'mjpeg', 'mpeg1video', 'mpeg2video', 'dvvideo', 'rawvideo']),
};
const AUDIO_COPY = {
  mp4: new Set(['aac', 'mp3', 'ac3', 'eac3', 'alac', 'opus']),
  mov: new Set(['aac', 'mp3', 'ac3', 'eac3', 'alac', 'pcm_s16le', 'pcm_s24le', 'pcm_f32le', 'pcm_s16be', 'pcm_s24be', 'pcm_mulaw', 'pcm_alaw']),
  mkv: new Set(['aac', 'mp3', 'ac3', 'eac3', 'opus', 'vorbis', 'flac', 'alac', 'pcm_s16le', 'pcm_s24le', 'pcm_f32le', 'dts']),
  webm: new Set(['opus', 'vorbis']),
  avi: new Set(['mp3', 'ac3', 'pcm_s16le', 'pcm_mulaw', 'pcm_alaw']),
};

function normalizeCodec(value) {
  const text = String(value || '').toLowerCase().trim();
  if (!text) return '';
  return text.split(/[\s,()]+/)[0];
}

function quoted(file) {
  return "'" + String(file).replace(/\\/g, '/').replace(/'/g, "'\\''") + "'";
}

const IMAGE_EXT = /\.(png|jpe?g|tga|tiff?|bmp|webp)$/i;

function listImages(folder) {
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    throw new Error('无法读取文件夹：' + folder);
  }
  return entries
    .filter((entry) => entry.isFile() && IMAGE_EXT.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

// 图片序列的源可能是真正的序列文件夹，也可能是它的上一级目录；两种情况都尽量解析出图片列表。
function resolveImageFolder(source) {
  const folder = path.resolve(source);
  let stat;
  try {
    stat = fs.statSync(folder);
  } catch {
    throw new Error('找不到这个路径：' + source);
  }
  if (!stat.isDirectory()) throw new Error('图片序列需要选择文件夹，而不是单个文件');
  const direct = listImages(folder);
  if (direct.length) return { folder, files: direct };
  const children = [];
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = path.join(folder, entry.name);
    const files = listImages(child);
    if (files.length) children.push({ folder: child, files });
  }
  if (children.length === 1) return children[0];
  if (children.length > 1) {
    const names = children.slice(0, 4).map((item) => path.basename(item.folder)).join('、');
    throw new Error(`这个文件夹本身没有图片，但下面有 ${children.length} 组序列（${names}）。请直接选择其中一组序列所在的文件夹。`);
  }
  throw new Error('文件夹里没有可用的图片（支持 PNG / JPG / TGA / TIFF / BMP / WebP）');
}

// concat 要求所有图片同尺寸；yuv420p 编码要求宽高都是偶数。
async function inspectSequence(folder, files) {
  const samples = files.length > 3
    ? [files[0], files[Math.floor(files.length / 2)], files[files.length - 1]]
    : files;
  const dims = [];
  for (const name of samples) {
    const info = await ffmpeg.probe(path.join(folder, name)).catch(() => ({}));
    const width = Number(info.width) || 0;
    const height = Number(info.height) || 0;
    if (width > 0 && height > 0) dims.push({ name, width, height });
  }
  if (!dims.length) return null;
  const first = dims[0];
  const mismatch = dims.find((item) => item.width !== first.width || item.height !== first.height);
  if (mismatch) {
    throw new Error(`图片尺寸不一致：${first.name} 是 ${first.width}×${first.height}，${mismatch.name} 是 ${mismatch.width}×${mismatch.height}。请先把序列统一成同一尺寸。`);
  }
  const evenWidth = Math.max(2, first.width - (first.width % 2));
  const evenHeight = Math.max(2, first.height - (first.height % 2));
  return { width: first.width, height: first.height, evenWidth, evenHeight };
}

function humanError(stderr) {
  const text = String(stderr || '').trim();
  if (!text) return 'FFmpeg 未返回错误信息';
  return text.split('\n').filter(Boolean).slice(-6).join('\n');
}

// 判断「换封装」可行性：返回视频/音频各自的处理方式（copy 或 encode）与中文说明。
// mode: auto（推荐，能复制就复制）/ copy（强制直通）/ encode（强制重编码）
async function planTranscode(payload) {
  const kind = payload?.kind === 'audio' || payload?.kind === 'images' ? payload.kind : 'video';
  const format = String(payload?.format || (kind === 'audio' ? 'mp3' : 'mp4')).toLowerCase();
  const mode = payload?.mode === 'copy' || payload?.mode === 'encode' ? payload.mode : 'auto';
  if (kind === 'audio') {
    return { kind, format, mode, video: 'none', audio: 'encode', compatible: false, summary: '音频转码：按所选格式重新编码。' };
  }
  if (kind === 'images') {
    return { kind, format, mode, video: 'encode', audio: 'none', compatible: false, summary: '图片序列编码：按文件名顺序合成视频。' };
  }
  const source = String(payload?.source || '');
  if (!source || !fs.existsSync(source)) {
    return { kind, format, mode, video: 'encode', audio: 'encode', compatible: false, summary: '选择源文件后显示处理方式。' };
  }
  const info = payload?.info || await ffmpeg.probe(source).catch(() => ({}));
  const videoCodec = normalizeCodec(info.videoCodec);
  const audioCodec = normalizeCodec(info.audioCodec);
  const hasVideo = !!info.hasVideo;
  const hasAudio = !!info.hasAudio;
  const videoSupported = hasVideo && (VIDEO_COPY[format]?.has(videoCodec) ?? false);
  const audioSupported = !hasAudio || (AUDIO_COPY[format]?.has(audioCodec) ?? false);

  let video;
  if (mode === 'copy') video = 'copy';
  else if (mode === 'encode') video = 'encode';
  else video = videoSupported ? 'copy' : 'encode';

  let audio;
  if (!hasAudio) audio = 'none';
  else if (video === 'copy') audio = audioSupported ? 'copy' : 'encode';
  else if (mode !== 'encode' && audioSupported) audio = 'copy';
  else audio = 'encode';

  const compatible = video === 'copy' && (audio === 'copy' || audio === 'none');
  const audioLabel = format === 'webm' ? 'Opus 128k' : format === 'avi' ? 'MP3 VBR' : 'AAC 192k';
  let summary;
  if (video === 'copy' && (audio === 'copy' || audio === 'none')) {
    summary = audio === 'copy'
      ? `直通复制：视频 ${videoCodec} + 音频 ${audioCodec} 都不重编码，只换容器，通常几秒完成。`
      : `直通复制：视频 ${videoCodec} 不重编码，只换容器（源无音频）。`;
  } else if (video === 'copy') {
    summary = `视频直通（${videoCodec}），音频从 ${audioCodec} 重编码为 ${audioLabel}。`;
  } else if (audio === 'copy') {
    const useNvenc = await ffmpeg.nvencAvailable();
    summary = `视频重编码（${useNvenc ? 'NVENC' : 'libx264'}，源 ${videoCodec || '未知'} 与 ${format.toUpperCase()} 不兼容），音频直通（${audioCodec}）。`;
  } else {
    const useNvenc = await ffmpeg.nvencAvailable();
    summary = `重新编码：视频 ${useNvenc ? 'H.264 NVENC' : 'H.264 libx264'}，音频 ${hasAudio ? audioLabel : '无'}。`;
  }
  if (mode === 'copy' && !compatible) {
    summary += '（强制直通：源编码与目标容器可能不兼容，FFmpeg 可能报错）';
  }
  return { kind, format, mode, video, audio, compatible, videoCodec, audioCodec, summary };
}

async function startTranscode(payload, emit) {
  const source = String(payload?.source || '');
  if (!source) throw new Error('请选择源文件或图片文件夹');
  if (!fs.existsSync(source)) throw new Error('源路径不存在：' + source);
  const kind = payload?.kind === 'audio' || payload?.kind === 'images' ? payload.kind : 'video';
  const format = String(payload?.format || (kind === 'audio' ? 'mp3' : kind === 'images' ? 'mp4' : 'mp4')).toLowerCase();
  if (kind === 'audio' && !AUDIO_FORMATS.has(format)) throw new Error('不支持的音频格式：' + format);
  if (kind !== 'audio' && !VIDEO_FORMATS.has(format)) throw new Error('不支持的视频格式：' + format);
  const mode = payload?.mode === 'copy' || payload?.mode === 'encode'
    ? payload.mode
    : (payload?.remux && kind !== 'images' ? 'copy' : 'auto');
  const requested = String(payload?.output || '').trim() || source.replace(/\.[^/.\\]+$/, '') + outputExtension(format);
  const output = normalizeOutput(requested, format);
  if (output !== requested) logger.info('transcode.output.adjusted', { requested, output, format });
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const jobId = 'tr-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const args = ['-hide_banner', '-y'];
  let totalSeconds = 0;
  let concatFile = null;
  let probeInfo = null;

  if (kind === 'images') {
    const { folder, files } = resolveImageFolder(source);
    const fps = Math.max(1, Math.min(120, Number(payload?.fps) || 24));
    totalSeconds = files.length / fps;
    const sequence = await inspectSequence(folder, files);
    concatFile = path.join(require('node:os').tmpdir(), jobId + '.txt');
    const lines = [];
    for (const name of files) {
      lines.push('file ' + quoted(path.join(folder, name)));
      lines.push('duration ' + (1 / fps).toFixed(6));
    }
    lines.push('file ' + quoted(path.join(folder, files[files.length - 1])));
    fs.writeFileSync(concatFile, lines.join('\n') + '\n', 'utf8');
    args.push('-f', 'concat', '-safe', '0', '-i', concatFile, '-r', String(fps));
    if (sequence && (sequence.evenWidth !== sequence.width || sequence.evenHeight !== sequence.height)) {
      // 奇数宽高在 yuv420p 下会编码失败，统一裁到偶数尺寸（只差 1 像素）。
      args.push('-vf', `crop=${sequence.evenWidth}:${sequence.evenHeight}:0:0`);
      logger.info('transcode.image.even', { jobId, from: [sequence.width, sequence.height], to: [sequence.evenWidth, sequence.evenHeight] });
    }
    args.push('-pix_fmt', 'yuv420p');
  } else {
    const info = await ffmpeg.probe(source).catch(() => ({}));
    probeInfo = info;
    totalSeconds = Number(info.duration) || 0;
    args.push('-i', source);
  }

  const plan = kind === 'video' ? await planTranscode({ ...payload, kind, format, mode, info: probeInfo }) : null;
  const videoCopied = plan?.video === 'copy';
  const pushAudio = () => {
    if (plan?.audio === 'copy') { args.push('-c:a', 'copy'); return; }
    if (format === 'webm') args.push('-c:a', 'libopus', '-b:a', '128k');
    else if (format === 'avi') args.push('-c:a', 'libmp3lame', '-q:a', '2');
    else args.push('-c:a', 'aac', '-b:a', '192k');
  };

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
  } else if (videoCopied) {
    args.push('-c:v', 'copy');
    pushAudio();
  } else if (format === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-row-mt', '1');
    pushAudio();
  } else {
    const useNvenc = await ffmpeg.nvencAvailable();
    if (useNvenc) args.push('-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '20', '-b:v', '0', '-spatial-aq', '1');
    else args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-threads', '0');
    pushAudio();
  }
  if (kind === 'video' && (format === 'mp4' || format === 'mov')) args.push('-movflags', '+faststart');
  if (kind !== 'audio' && !videoCopied) args.push('-pix_fmt', 'yuv420p');
  args.push('-progress', 'pipe:1', '-nostats', output);

  const exe = ffmpeg.ffmpegPath();
  if (!exe) throw new Error('未找到内置 FFmpeg');
  const child = spawn(exe, args, { windowsHide: true, cwd: path.dirname(exe), stdio: ['ignore', 'pipe', 'pipe'] });
  const job = { id: jobId, child, output, format, kind, remux: videoCopied, plan, startedAt: Date.now(), cancelled: false, stderr: '', totalSeconds };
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
    logger.info('transcode.finish', { jobId, ok, code, output, size, seconds: (Date.now() - job.startedAt) / 1000, format, remux: videoCopied, plan });
    emit('p1:transcode-done', { jobId, ok, output, size, message, code, cancelled: job.cancelled });
  });
  return { jobId, output, total: totalSeconds, plan };
}

const IMAGE_TARGETS = {
  png: { ext: '.png', encoder: 'png', alpha: true },
  jpg: { ext: '.jpg', encoder: 'mjpeg', alpha: false },
  webp: { ext: '.webp', encoder: 'libwebp', alpha: true },
  tiff: { ext: '.tiff', encoder: 'tiff', alpha: true },
  bmp: { ext: '.bmp', encoder: 'bmp', alpha: false },
  tga: { ext: '.tga', encoder: 'targa', alpha: true },
};

// 图片 → 图片：单张或多张批量转换，逐张调用 FFmpeg（一次一张，避免内存峰值）。
async function startImageConvert(payload, emit) {
  const raw = Array.isArray(payload?.files) ? payload.files : (payload?.file ? [payload.file] : []);
  const files = raw.map((item) => String(item || '')).filter(Boolean);
  if (!files.length) throw new Error('请选择要转换的图片（可以多选）');
  for (const file of files) {
    if (!fs.existsSync(file)) throw new Error('找不到这个文件：' + file);
    if (!IMAGE_EXT.test(file)) throw new Error('不是支持的图片格式：' + path.basename(file));
  }
  const format = String(payload?.format || 'png').toLowerCase();
  const target = IMAGE_TARGETS[format];
  if (!target) throw new Error('不支持的图片格式：' + format);
  const quality = Math.max(1, Math.min(100, Number(payload?.quality) || 92));
  const firstDir = path.dirname(files[0]);
  const outputDir = path.resolve(String(payload?.outputDir || payload?.output || firstDir));
  fs.mkdirSync(outputDir, { recursive: true });
  const single = files.length === 1;
  const requested = String(payload?.output || '').trim();
  const jobId = 'iv-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const exe = ffmpeg.ffmpegPath();
  if (!exe) throw new Error('未找到内置 FFmpeg');

  const job = { id: jobId, child: null, cancelled: false, startedAt: Date.now() };
  jobs.set(jobId, job);
  logger.info('image.convert.begin', { jobId, count: files.length, format, quality, outputDir });

  const plan = {
    jobId,
    count: files.length,
    format,
    quality,
    outputDir,
    firstOutput: single && requested ? normalizeImagePath(requested, target.ext) : path.join(outputDir, path.basename(files[0]).replace(/\.[^/.\\]+$/, '') + target.ext),
  };
  emit('p1:transcode-progress', { jobId, percent: 0, time: 0, total: files.length, format, output: plan.firstOutput });

  const converted = [];
  const failed = [];
  let lastOutput = plan.firstOutput;
  let totalSize = 0;
  for (let index = 0; index < files.length; index += 1) {
    if (job.cancelled) break;
    const input = files[index];
    const outPath = single && requested
      ? normalizeImagePath(requested, target.ext)
      : uniqueOutput(path.join(outputDir, path.basename(input).replace(/\.[^/.\\]+$/, '') + target.ext), input, target.ext);
    const args = ['-hide_banner', '-y', '-i', input, '-frames:v', '1'];
    if (format === 'jpg') args.push('-c:v', 'mjpeg', '-q:v', String(Math.max(2, Math.min(31, Math.round(31 - (quality / 100) * 29)))));
    else if (format === 'webp') args.push('-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '4');
    else if (format === 'tiff') args.push('-c:v', 'tiff', '-compression_algo', 'deflate');
    else args.push('-c:v', target.encoder);
    args.push(outPath);

    const result = await new Promise((resolve) => {
      const child = spawn(exe, args, { windowsHide: true, cwd: path.dirname(exe), stdio: ['ignore', 'pipe', 'pipe'] });
      job.child = child;
      let stderr = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => { stderr += String(chunk); if (stderr.length > 8000) stderr = stderr.slice(-6000); });
      child.on('error', (err) => resolve({ code: -1, stderr: String(err && err.message || err) }));
      child.on('close', (code) => resolve({ code, stderr }));
    });
    job.child = null;
    const exists = fs.existsSync(outPath);
    const size = exists ? fs.statSync(outPath).size : 0;
    const ok = result.code === 0 && exists && size > 0;
    if (ok) {
      converted.push({ from: input, to: outPath, size });
      totalSize += size;
      lastOutput = outPath;
    } else {
      failed.push({ from: input, message: humanError(result.stderr) });
    }
    emit('p1:transcode-progress', {
      jobId,
      percent: Math.round(((index + 1) / files.length) * 100),
      time: index + 1,
      total: files.length,
      format,
      output: outPath,
      name: path.basename(input),
      ok,
    });
  }

  jobs.delete(jobId);
  const okAll = !job.cancelled && failed.length === 0 && converted.length > 0;
  let message;
  if (job.cancelled) message = '已取消';
  else if (okAll) message = single ? '转换完成：' + lastOutput : `转换完成：${converted.length} 张图片 → ${outputDir}`;
  else if (converted.length) message = `完成 ${converted.length} 张，失败 ${failed.length} 张：${failed[0].message.split('\n')[0]}`;
  else message = failed[0]?.message || '转换失败';
  logger.info('image.convert.finish', {
    jobId, ok: okAll, converted: converted.length, failed: failed.length, format, seconds: (Date.now() - job.startedAt) / 1000,
  });
  emit('p1:transcode-done', {
    jobId, ok: okAll, output: single ? lastOutput : outputDir, size: totalSize, message,
    code: okAll ? 0 : 1, cancelled: job.cancelled, converted: converted.length, failed: failed.length,
  });
  return { jobId, output: single ? lastOutput : outputDir, total: files.length, plan };
}

function normalizeImagePath(file, ext) {
  const current = path.extname(file);
  if (!current) return file + ext;
  if (current.toLowerCase() === ext) return file;
  return file.slice(0, file.length - current.length) + ext;
}

// 批量转换时避免覆盖源文件（同名同格式时加 -converted 后缀）。
function uniqueOutput(file, input, ext) {
  if (path.resolve(file).toLowerCase() !== path.resolve(input).toLowerCase()) return file;
  return normalizeImagePath(file.replace(/\.[^/.\\]+$/, '') + '-converted', ext);
}

function cancelTranscode(jobId) {
  const job = jobs.get(jobId);
  if (!job) return false;
  job.cancelled = true;
  try { job.child.kill(); } catch {}
  return true;
}

module.exports = { startTranscode, startImageConvert, cancelTranscode, planTranscode };
