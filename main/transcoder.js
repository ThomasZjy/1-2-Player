'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const ffmpeg = require('./ffmpeg');
const logger = require('./logger');
const { outputExtension, normalizeOutput } = require('./outputPath');
const renameRules = require('../shared/renameRules');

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
  mov: new Set([
    'aac',
    'mp3',
    'ac3',
    'eac3',
    'alac',
    'pcm_s16le',
    'pcm_s24le',
    'pcm_f32le',
    'pcm_s16be',
    'pcm_s24be',
    'pcm_mulaw',
    'pcm_alaw',
  ]),
  mkv: new Set([
    'aac',
    'mp3',
    'ac3',
    'eac3',
    'opus',
    'vorbis',
    'flac',
    'alac',
    'pcm_s16le',
    'pcm_s24le',
    'pcm_f32le',
    'dts',
  ]),
  webm: new Set(['opus', 'vorbis']),
  avi: new Set(['mp3', 'ac3', 'pcm_s16le', 'pcm_mulaw', 'pcm_alaw']),
};

function normalizeCodec(value) {
  const text = String(value || '')
    .toLowerCase()
    .trim();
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
    const names = children
      .slice(0, 4)
      .map((item) => path.basename(item.folder))
      .join('、');
    throw new Error(
      `这个文件夹本身没有图片，但下面有 ${children.length} 组序列（${names}）。请直接选择其中一组序列所在的文件夹。`,
    );
  }
  throw new Error('文件夹里没有可用的图片（支持 PNG / JPG / TGA / TIFF / BMP / WebP）');
}

// concat 要求所有图片同尺寸；yuv420p 编码要求宽高都是偶数。
async function inspectSequence(folder, files) {
  const samples = files.length > 3 ? [files[0], files[Math.floor(files.length / 2)], files[files.length - 1]] : files;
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
    throw new Error(
      `图片尺寸不一致：${first.name} 是 ${first.width}×${first.height}，${mismatch.name} 是 ${mismatch.width}×${mismatch.height}。请先把序列统一成同一尺寸。`,
    );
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
    return {
      kind,
      format,
      mode,
      video: 'none',
      audio: 'encode',
      compatible: false,
      summary: '音频转码：按所选格式重新编码。',
    };
  }
  if (kind === 'images') {
    return {
      kind,
      format,
      mode,
      video: 'encode',
      audio: 'none',
      compatible: false,
      summary: '图片序列编码：按文件名顺序合成视频。',
    };
  }
  const source = String(payload?.source || '');
  if (!source || !fs.existsSync(source)) {
    return {
      kind,
      format,
      mode,
      video: 'encode',
      audio: 'encode',
      compatible: false,
      summary: '选择源文件后显示处理方式。',
    };
  }
  const info = payload?.info || (await ffmpeg.probe(source).catch(() => ({})));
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
    summary =
      audio === 'copy'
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
  const format = String(
    payload?.format || (kind === 'audio' ? 'mp3' : kind === 'images' ? 'mp4' : 'mp4'),
  ).toLowerCase();
  if (kind === 'audio' && !AUDIO_FORMATS.has(format)) throw new Error('不支持的音频格式：' + format);
  if (kind !== 'audio' && !VIDEO_FORMATS.has(format)) throw new Error('不支持的视频格式：' + format);
  const mode =
    payload?.mode === 'copy' || payload?.mode === 'encode'
      ? payload.mode
      : payload?.remux && kind !== 'images'
        ? 'copy'
        : 'auto';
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
      logger.info('transcode.image.even', {
        jobId,
        from: [sequence.width, sequence.height],
        to: [sequence.evenWidth, sequence.evenHeight],
      });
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
    if (plan?.audio === 'copy') {
      args.push('-c:a', 'copy');
      return;
    }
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
    const useNvenc = format !== 'webm' && (await ffmpeg.nvencAvailable());
    if (format === 'webm') args.push('-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-row-mt', '1');
    else if (useNvenc)
      args.push(
        '-c:v',
        'h264_nvenc',
        '-preset',
        'p5',
        '-tune',
        'hq',
        '-rc',
        'vbr',
        '-cq',
        '20',
        '-b:v',
        '0',
        '-spatial-aq',
        '1',
      );
    else args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '20');
  } else if (videoCopied) {
    args.push('-c:v', 'copy');
    pushAudio();
  } else if (format === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-row-mt', '1');
    pushAudio();
  } else {
    const useNvenc = await ffmpeg.nvencAvailable();
    if (useNvenc)
      args.push(
        '-c:v',
        'h264_nvenc',
        '-preset',
        'p5',
        '-tune',
        'hq',
        '-rc',
        'vbr',
        '-cq',
        '20',
        '-b:v',
        '0',
        '-spatial-aq',
        '1',
      );
    else args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-threads', '0');
    pushAudio();
  }
  if (kind === 'video' && (format === 'mp4' || format === 'mov')) args.push('-movflags', '+faststart');
  if (kind !== 'audio' && !videoCopied) args.push('-pix_fmt', 'yuv420p');
  args.push('-progress', 'pipe:1', '-nostats', output);

  const exe = ffmpeg.ffmpegPath();
  if (!exe) throw new Error('未找到内置 FFmpeg');
  const child = spawn(exe, args, { windowsHide: true, cwd: path.dirname(exe), stdio: ['ignore', 'pipe', 'pipe'] });
  const job = {
    id: jobId,
    child,
    output,
    format,
    kind,
    remux: videoCopied,
    plan,
    startedAt: Date.now(),
    cancelled: false,
    stderr: '',
    totalSeconds,
  };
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
  child.stderr.on('data', (chunk) => {
    job.stderr += String(chunk);
    if (job.stderr.length > 16000) job.stderr = job.stderr.slice(-12000);
  });

  const done = new Promise((resolve) => {
    child.on('error', (err) => {
      job.stderr += '\n' + err.message;
    });
    child.on('close', (code) => resolve(code));
  });
  done.then((code) => {
    jobs.delete(jobId);
    if (concatFile) {
      try {
        fs.unlinkSync(concatFile);
      } catch {}
    }
    const exists = fs.existsSync(output);
    const size = exists ? fs.statSync(output).size : 0;
    const ok = code === 0 && exists && size > 0 && !job.cancelled;
    const message = ok ? '转换完成' : job.cancelled ? '已取消' : humanError(job.stderr);
    logger.info('transcode.finish', {
      jobId,
      ok,
      code,
      output,
      size,
      seconds: (Date.now() - job.startedAt) / 1000,
      format,
      remux: videoCopied,
      plan,
    });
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
  const raw = Array.isArray(payload?.files) ? payload.files : payload?.file ? [payload.file] : [];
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
    firstOutput:
      single && requested
        ? normalizeImagePath(requested, target.ext)
        : path.join(outputDir, path.basename(files[0]).replace(/\.[^/.\\]+$/, '') + target.ext),
  };
  emit('p1:transcode-progress', { jobId, percent: 0, time: 0, total: files.length, format, output: plan.firstOutput });

  const converted = [];
  const failed = [];
  let lastOutput = plan.firstOutput;
  let totalSize = 0;
  for (let index = 0; index < files.length; index += 1) {
    if (job.cancelled) break;
    const input = files[index];
    const outPath =
      single && requested
        ? normalizeImagePath(requested, target.ext)
        : uniqueOutput(
            path.join(outputDir, path.basename(input).replace(/\.[^/.\\]+$/, '') + target.ext),
            input,
            target.ext,
          );
    const args = ['-hide_banner', '-y', '-i', input, '-frames:v', '1'];
    if (format === 'jpg')
      args.push('-c:v', 'mjpeg', '-q:v', String(Math.max(2, Math.min(31, Math.round(31 - (quality / 100) * 29)))));
    else if (format === 'webp') args.push('-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '4');
    else if (format === 'tiff') args.push('-c:v', 'tiff', '-compression_algo', 'deflate');
    else args.push('-c:v', target.encoder);
    args.push(outPath);

    const result = await new Promise((resolve) => {
      const child = spawn(exe, args, { windowsHide: true, cwd: path.dirname(exe), stdio: ['ignore', 'pipe', 'pipe'] });
      job.child = child;
      let stderr = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk);
        if (stderr.length > 8000) stderr = stderr.slice(-6000);
      });
      child.on('error', (err) => resolve({ code: -1, stderr: String((err && err.message) || err) }));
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
  else if (converted.length)
    message = `完成 ${converted.length} 张，失败 ${failed.length} 张：${failed[0].message.split('\n')[0]}`;
  else message = failed[0]?.message || '转换失败';
  logger.info('image.convert.finish', {
    jobId,
    ok: okAll,
    converted: converted.length,
    failed: failed.length,
    format,
    seconds: (Date.now() - job.startedAt) / 1000,
  });
  emit('p1:transcode-done', {
    jobId,
    ok: okAll,
    output: single ? lastOutput : outputDir,
    size: totalSize,
    message,
    code: okAll ? 0 : 1,
    cancelled: job.cancelled,
    converted: converted.length,
    failed: failed.length,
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
  try {
    job.child.kill();
  } catch {}
  return true;
}

// ===================== 批量改名（T15） =====================
// 设计：纯规则在 shared/renameRules.js；本段只做文件系统探测、计划与执行。
// 安全约定：复制默认不覆盖（COPYFILE_EXCL），直接重命名不覆盖已有目标；任何模式都不删除源文件。

const MAX_RENAME_FILES = 5000;

function renameDialog() {
  // 延迟 require('electron')，便于本文件在纯 Node 环境下被 require 做静态检查。
  return require('electron').dialog;
}

function renameParentWindow(win) {
  return win && typeof win.isDestroyed === 'function' && !win.isDestroyed() ? win : null;
}

function showRenameOpenDialog(win, options) {
  const dlg = renameDialog();
  const parent = renameParentWindow(win);
  return parent ? dlg.showOpenDialog(parent, options) : dlg.showOpenDialog(options);
}

function dedupeRenameEntries(entries) {
  const seen = new Set();
  const out = [];
  for (const item of entries) {
    if (!item || typeof item.path !== 'string' || !item.path.trim()) continue;
    let p = '';
    try {
      p = path.resolve(item.path.trim());
    } catch {
      continue;
    }
    const key = p.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let root = path.dirname(p);
    if (typeof item.root === 'string' && item.root.trim()) {
      try {
        root = path.resolve(item.root.trim());
      } catch {
        root = path.dirname(p);
      }
    }
    const rel = path.relative(root, p);
    if (!rel || rel === '..' || rel.indexOf('..' + path.sep) === 0 || path.isAbsolute(rel)) root = path.dirname(p);
    out.push({ path: p, root: root });
  }
  return out;
}

/** 选择一个或多个文件；取消返回 []。 */
async function renamePickFiles(win) {
  const res = await showRenameOpenDialog(win, {
    title: '选择要批量改名的文件（可多选）',
    properties: ['openFile', 'multiSelections'],
  });
  if (!res || res.canceled || !Array.isArray(res.filePaths)) return [];
  const sorted = renameRules.naturalSort(res.filePaths.map((p) => String(p)));
  const files = dedupeRenameEntries(sorted.map((p) => ({ path: p, root: path.dirname(p) })));
  if (files.length > MAX_RENAME_FILES) throw new Error('一次最多处理 ' + MAX_RENAME_FILES + ' 个文件，请分批添加');
  return files;
}

/** 递归收集文件夹内的普通文件（跳过符号链接/联接，避免环路）；返回自然序列表。 */
function collectRenameFolderFiles(rootAbs) {
  const root = path.resolve(String(rootAbs));
  const out = [];
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      throw new Error(
        '无法读取文件夹：' + dir + '（' + (err && err.code ? err.code : String((err && err.message) || err)) + '）',
      );
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!ent.isFile()) continue;
      out.push({ path: full, root: root });
      if (out.length > MAX_RENAME_FILES) throw new Error('文件夹内文件超过 ' + MAX_RENAME_FILES + ' 个，请分批处理');
    }
  }
  out.sort((a, b) => renameRules.naturalCompare(path.relative(root, a.path), path.relative(root, b.path)));
  return { root: root, files: out };
}

/** 选择文件夹：递归包含子目录文件（自然序）；取消返回 null。 */
async function renamePickFolder(win) {
  const res = await showRenameOpenDialog(win, {
    title: '选择要批量改名的文件夹（含子文件夹）',
    properties: ['openDirectory'],
  });
  if (!res || res.canceled || !Array.isArray(res.filePaths) || !res.filePaths[0]) return null;
  return collectRenameFolderFiles(res.filePaths[0]);
}

/** 选择复制输出目录；取消返回 null。 */
async function renamePickOutputDir(payload, win) {
  const defaultPath =
    payload && typeof payload.defaultPath === 'string' && payload.defaultPath.trim()
      ? payload.defaultPath.trim()
      : undefined;
  const res = await showRenameOpenDialog(win, {
    title: '选择复制到的输出目录',
    properties: ['openDirectory'],
    defaultPath: defaultPath,
  });
  if (!res || res.canceled || !Array.isArray(res.filePaths) || !res.filePaths[0]) return null;
  return path.resolve(res.filePaths[0]);
}

function renameTargetLabel(mode, outputDir, keepStructure) {
  if (mode === 'rename') return '各源文件所在目录（就地重命名）';
  if (!outputDir) return '源文件所在目录（同目录副本）';
  return keepStructure
    ? '复制到：' + outputDir + '（保留相对目录结构）'
    : '复制到：' + outputDir + '（平铺，不保留目录）';
}

/** 纯预览：计算新名、目标路径并做冲突检测（exists 检查在此刻进行）；不写任何文件。 */
function planRename(payload) {
  const input = payload && typeof payload === 'object' ? payload : {};
  const rules = renameRules.normalizeRenameRules(input.rules);
  const mode = input.mode === 'rename' ? 'rename' : 'copy';
  const keepStructure = input.keepStructure !== false;
  const skipConflicts = input.skipConflicts === true;

  let outputDir = '';
  if (mode === 'copy' && typeof input.outputDir === 'string' && input.outputDir.trim()) {
    try {
      outputDir = path.resolve(input.outputDir.trim());
    } catch {
      outputDir = '';
    }
    if (outputDir && fs.existsSync(outputDir) && !fs.statSync(outputDir).isDirectory()) {
      throw new Error('“复制到目录”不是文件夹：' + outputDir + '，请重新选择输出目录');
    }
  }

  const rawFiles = Array.isArray(input.files) ? input.files : [];
  const normalized = [];
  for (const item of rawFiles) {
    if (typeof item === 'string') normalized.push({ path: item });
    else if (item && typeof item === 'object') normalized.push(item);
  }
  const entries = dedupeRenameEntries(normalized);
  if (entries.length > MAX_RENAME_FILES) throw new Error('一次最多处理 ' + MAX_RENAME_FILES + ' 个文件，请分批添加');

  // 1) 逐个套规则得到新文件名与目标路径
  const rows = entries.map((entry, index) => {
    const source = entry.path;
    const sourceName = path.basename(source);
    let sourceRel = path.relative(entry.root, source);
    if (!sourceRel || sourceRel === '..' || sourceRel.indexOf('..' + path.sep) === 0 || path.isAbsolute(sourceRel))
      sourceRel = sourceName;
    const applied = renameRules.applyRenameRules(sourceName, rules, index);
    const newName = applied.newName;
    let target;
    let rel;
    if (mode === 'copy' && outputDir) {
      if (keepStructure) {
        const dirPart = path.dirname(sourceRel);
        target = path.join(outputDir, dirPart === '.' ? '' : dirPart, newName);
      } else {
        target = path.join(outputDir, newName);
      }
      rel = path.relative(outputDir, target);
    } else {
      target = path.join(path.dirname(source), newName);
      rel = newName;
    }
    return {
      entry: entry,
      index: index,
      source: source,
      sourceName: sourceName,
      sourceRoot: entry.root,
      sourceRel: sourceRel,
      newName: newName,
      target: target,
      rel: rel,
      ruleError: applied.error || '',
    };
  });

  // 2) 纯函数冲突检测（无效名 / 批内重名 / 同源 / 未变化 / 目标已存在）
  const pure = renameRules.detectTargetConflicts(
    rows.map((r) => ({ source: r.source, target: r.target, newName: r.newName })),
    {
      mode: mode,
      exists: (target) => {
        try {
          return fs.existsSync(target);
        } catch {
          return false;
        }
      },
    },
  );

  // 3) 合并规则错误、源缺失和纯函数冲突
  const items = rows.map((row, i) => {
    const conflicts = [];
    try {
      const st = fs.statSync(row.source);
      if (!st.isFile()) conflicts.push({ code: 'source', message: '源路径不是文件' });
    } catch (err) {
      const code = err && err.code ? err.code : '';
      conflicts.push({
        code: 'source',
        message:
          code === 'ENOENT'
            ? '源文件不存在（可能已被移动或删除）'
            : '无法读取源文件' + (code ? '（' + code + '）' : ''),
      });
    }
    if (row.ruleError) conflicts.push({ code: 'rule', message: row.ruleError });
    for (const c of pure[i] || []) conflicts.push(c);
    return {
      id: 'r' + row.index,
      source: row.source,
      sourceName: row.sourceName,
      sourceRoot: row.sourceRoot,
      sourceRel: row.sourceRel,
      newName: row.newName,
      target: row.target,
      rel: row.rel,
      conflicts: conflicts,
      willSkip: skipConflicts && conflicts.length > 0,
      ruleError: row.ruleError,
    };
  });

  const count = (code) => items.filter((it) => it.conflicts.some((c) => c.code === code)).length;
  const total = items.length;
  const conflictItems = items.filter((it) => it.conflicts.length > 0).length;
  const skipped = skipConflicts ? conflictItems : 0;
  const willRun = skipConflicts ? total - conflictItems : conflictItems === 0 ? total : 0;
  const summary = {
    total: total,
    ok: total - conflictItems,
    conflicts: conflictItems,
    duplicates: count('duplicate'),
    exists: count('exists'),
    invalid: count('invalid'),
    sameSource: count('same-source'),
    unchanged: count('unchanged'),
    ruleErrors: count('rule'),
    missingSources: count('source'),
    skipped: skipped,
    willRun: willRun,
    canExecute: willRun > 0,
    mode: mode,
    outputDir: outputDir,
    keepStructure: keepStructure,
    skipConflicts: skipConflicts,
    targetLabel: renameTargetLabel(mode, outputDir, keepStructure),
  };
  return {
    items: items,
    summary: summary,
    mode: mode,
    outputDir: outputDir,
    keepStructure: keepStructure,
    skipConflicts: skipConflicts,
  };
}

function renameErrorMessage(err, mode) {
  if (err && typeof err === 'object' && err.code) {
    switch (err.code) {
      case 'EXDEV':
        return '跨磁盘/分区无法直接重命名（EXDEV）：请改用「复制为新文件」到目标磁盘，或先在资源管理器中移动；不会自动复制或删除源文件';
      case 'EEXIST':
        return '目标文件已存在，未覆盖';
      case 'ENOENT':
        return '源文件或目标目录不存在';
      case 'EACCES':
      case 'EPERM':
        return '没有权限或文件被占用（' + err.code + '）';
      case 'ENOSPC':
        return '磁盘空间不足（ENOSPC）';
      case 'EBUSY':
        return '文件正被其他程序占用（EBUSY）';
      case 'EROFS':
        return '目标磁盘为只读（EROFS）';
      default:
        return (err.code ? err.code + '：' : '') + String(err && err.message ? err.message : err);
    }
  }
  return String(err && err.message ? err.message : err);
}

function copyRenameItem(item) {
  const source = item.source;
  const target = item.target;
  // 入口校验：目标叶子必须严格等于已校验的新文件名；目标与源是同一文件时绝不写入。
  if (!target || path.basename(target) !== item.newName) throw new Error('目标文件名校验失败，已阻止写入');
  if (renameRules.samePath(source, target)) throw new Error('目标与源文件相同，已阻止覆盖源文件');
  const st = fs.statSync(source);
  if (!st.isFile()) throw new Error('源路径不是文件');
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  } catch (err) {
    if (err && (err.code === 'EEXIST' || err.code === 'ENOTDIR'))
      throw new Error('无法创建目标文件夹：路径上存在同名文件（' + err.code + '）');
    throw err;
  }
  try {
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
  } catch (err) {
    if (err && err.code === 'EEXIST') throw new Error('目标文件已存在，未覆盖（可能在预览后被创建）');
    throw err;
  }
}

function renameSourceItem(item) {
  const source = item.source;
  const target = item.target;
  if (!target || path.basename(target) !== item.newName) throw new Error('目标文件名校验失败，已阻止重命名');
  if (source === target) throw new Error('新文件名与原文件名相同，无需重命名');
  const st = fs.statSync(source);
  if (!st.isFile()) throw new Error('源路径不是文件');
  const caseOnly = renameRules.samePath(source, target);
  // 仅大小写变化在 Windows 上是同一个文件，允许；其它情况目标已存在一律不覆盖。
  if (!caseOnly && fs.existsSync(target)) throw new Error('目标文件已存在，未覆盖（可能在预览后被创建）');
  fs.renameSync(source, target);
}

/**
 * 执行批量改名：执行前重新预检（防预览后变化）；有冲突且未允许跳过则整批不动。
 * 逐项独立 try/catch，单文件失败不影响其它项；返回逐项状态与汇总。
 */
function executeRename(payload) {
  const input = payload && typeof payload === 'object' ? payload : {};
  const mode = input.mode === 'rename' ? 'rename' : 'copy';
  if (mode === 'rename' && input.confirmRename !== true) {
    throw new Error('直接重命名会修改源文件名且不可撤销，需要二次确认后才能执行');
  }
  const plan = planRename(input);
  const summary = plan.summary;
  const items = plan.items;
  if (summary.total === 0) throw new Error('没有要处理的文件，未改动任何文件');
  if (summary.conflicts > 0 && !plan.skipConflicts) {
    const first = items.find((it) => it.conflicts.length > 0);
    const why = first ? '例如「' + first.sourceName + '」：' + first.conflicts.map((c) => c.message).join('；') : '';
    throw new Error('预检发现 ' + summary.conflicts + ' 项冲突，已取消整批执行，未改动任何文件。' + why);
  }
  if (summary.willRun <= 0) throw new Error('没有可执行的项，未改动任何文件');

  const out = [];
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  for (const item of items) {
    const base = {
      id: item.id,
      source: item.source,
      sourceName: item.sourceName,
      newName: item.newName,
      target: item.target,
      rel: item.rel,
    };
    if (item.willSkip) {
      skipped += 1;
      out.push(
        Object.assign({}, base, {
          status: 'skipped',
          message: '跳过冲突：' + item.conflicts.map((c) => c.message).join('；'),
        }),
      );
      continue;
    }
    try {
      if (mode === 'copy') copyRenameItem(item);
      else renameSourceItem(item);
      succeeded += 1;
      out.push(Object.assign({}, base, { status: 'ok', message: mode === 'copy' ? '已复制为新文件' : '已重命名' }));
    } catch (err) {
      failed += 1;
      out.push(Object.assign({}, base, { status: 'failed', message: renameErrorMessage(err, mode) }));
    }
  }

  let message;
  if (failed > 0)
    message = '完成，但有 ' + failed + ' 项失败：成功 ' + succeeded + '、失败 ' + failed + '、跳过 ' + skipped;
  else if (succeeded === 0 && skipped > 0) message = '全部 ' + skipped + ' 项存在冲突，已按设置跳过，未改动文件';
  else message = (mode === 'rename' ? '重命名' : '复制') + '完成：成功 ' + succeeded + '、失败 0、跳过 ' + skipped;

  let openDir = '';
  if (succeeded > 0 || skipped > 0) {
    if (mode === 'copy' && summary.outputDir) openDir = summary.outputDir;
    else {
      const firstOk = out.find((it) => it.status === 'ok') || out[0];
      if (firstOk) openDir = path.dirname(firstOk.target);
    }
  }
  logger.info('rename.finish', {
    mode: mode,
    total: summary.total,
    succeeded: succeeded,
    failed: failed,
    skipped: skipped,
  });
  return {
    ok: failed === 0,
    total: summary.total,
    succeeded: succeeded,
    failed: failed,
    skipped: skipped,
    items: out,
    message: message,
    mode: mode,
    outputDir: summary.outputDir,
    openDir: openDir,
  };
}

module.exports = {
  startTranscode,
  startImageConvert,
  cancelTranscode,
  planTranscode,
  renamePickFiles,
  renamePickFolder,
  renamePickOutputDir,
  planRename,
  executeRename,
};
