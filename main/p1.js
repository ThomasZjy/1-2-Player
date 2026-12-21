'use strict';

// P4-3 S2 兼容入口（S2-1 中间态）：导出仍为基线 25 键；imports/session 暂留本文件，frameExport/streamExport/directExport 已拆到 ./p1/。
// 新增/移动导出请同步 tests/p1Split.test.js。

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { app } = require('electron');
const ffmpeg = require('./ffmpeg');
const media = require('./media');
const sequences = require('./sequences');
const proxy = require('./proxy');
const cache = require('./cache');
const settingsStore = require('./settings');
const logger = require('./logger');
const { asAbsolute, parseSessionData, prepareSessionProject, probeCachedDerived } = require('./projectFormat');

const frameExport = require('./p1/frameExport');
const streamExport = require('./p1/streamExport');
const directExport = require('./p1/directExport');

const { normalizeFsPath, safeName, notify } = require('./p1/common');

const SAFE_MODE = process.argv.includes('--safe-mode') || process.env.PT_SAFE_MODE === '1';

const videoJobs = new Map();

let sessionActive = false;

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];

const waveformJobs = new Map();

function sessionPath() {
  return path.join(app.getPath('userData'), 'session-cache', 'session.json');
}

function sourceFromSequence(sequence) {
  return {
    id: sequence.id,
    type: 'images',
    name: sequence.name,
    prefix: sequence.prefix,
    fps: sequence.fps,
    fpsValue: sequence.fpsValue,
    width: sequence.width,
    height: sequence.height,
    defaultHold: sequence.defaultHold,
    alignment: sequence.alignment || 'automatic',
    assets: sequence.assets,
    missingFrames: sequence.missingFrames,
    missingCount: sequence.missingCount,
  };
}

function commitImages(input) {
  return sequences.commit(input).then((sequence) => {
    const settings = settingsStore.get();
    settings.import.defaultHold = sequence.defaultHold;
    settings.import.fps = sequence.fps;
    settingsStore.save(settings);
    const internal = sequences.get(sequence.id);
    if (internal) {
      proxy.start(internal, settings, notify).catch(() => {});
    }
    return sourceFromSequence(sequence);
  });
}

function parseVideoInfo(text) {
  const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  let duration = 0;
  if (durationMatch) {
    duration = Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3]);
  }
  let width = 0;
  let height = 0;
  const sizeMatch = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(text);
  if (sizeMatch) {
    width = Number(sizeMatch[1]);
    height = Number(sizeMatch[2]);
  }
  let fps = 0;
  const fpsMatch = /([\d.]+)\s+fps/.exec(text);
  if (fpsMatch) fps = Number(fpsMatch[1]);
  if (!fps || !isFinite(fps)) fps = 24;
  return { duration, width: width || 1920, height: height || 1080, fps };
}

function probeVideo(filePath) {
  return new Promise((resolve) => {
    const child = spawn(ffmpeg.ffmpegPath(), ['-hide_banner', '-i', filePath], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => (text += chunk));
    child.on('error', () => resolve({ duration: 0, width: 1920, height: 1080, fps: 24 }));
    child.on('close', () => resolve(parseVideoInfo(text)));
  });
}

async function importVideo(filePath) {
  if (!filePath || !fs.existsSync(filePath)) throw new Error('视频文件不存在');
  const ext = path.extname(filePath).slice(1).toLowerCase();
  if (!VIDEO_EXTENSIONS.includes(ext)) throw new Error('不支持的视频格式：' + ext);
  const info = await probeVideo(filePath);
  const id = crypto.randomUUID();
  const original = media.registerFile(filePath);
  const source = {
    id,
    type: 'video',
    name: path.basename(filePath),
    path: filePath,
    url: original.url,
    proxyUrl: null,
    proxyPath: null,
    thumbUrl: null,
    thumbPath: null,
    duration: info.duration,
    durationFrames: Math.max(1, Math.round(info.duration * info.fps)),
    fps: info.fps,
    width: info.width,
    height: info.height,
    alignment: 'automatic',
  };
  makeVideoDerivatives(source).catch(() => {});
  return source;
}

async function importSingleImage(filePath) {
  if (!filePath || !fs.existsSync(filePath)) throw new Error('图片文件不存在');
  const settings = settingsStore.get();
  const sequence = await sequences.commitSingle(
    filePath,
    settings.import.singleImageHold ?? settings.import.defaultHold,
    settings.import.fps,
  );
  const internal = sequences.get(sequence.id);
  if (internal) proxy.start(internal, settings, notify).catch(() => {});
  return sourceFromSequence(sequence);
}

async function separateAudio(payload) {
  const videoSourceId = String(payload?.sourceId || '');
  const videoPath = String(payload?.path || '');
  const duration = Math.max(0, Number(payload?.duration) || 0);
  const fps = Math.max(1, Number(payload?.fps) || 24);
  if (!videoPath || !fs.existsSync(videoPath)) {
    const error = new Error('视频文件不存在');
    error.code = 'FILE_NOT_FOUND';
    throw error;
  }
  logger.info('audio.separate.start', { videoSourceId, videoPath, duration, fps });
  const probe = await ffmpeg.probe(videoPath).catch(() => null);
  if (probe && !probe.hasAudio) {
    const error = new Error('该视频没有可分离的音频轨');
    error.code = 'NO_AUDIO';
    throw error;
  }
  const dir = cache.ensure('audio-' + safeName(videoSourceId || 'video'));
  const wavPath = path.join(dir, 'audio.wav');
  const waveformPath = path.join(dir, 'waveform.png');
  if (!fs.existsSync(wavPath) || fs.statSync(wavPath).size === 0) {
    try {
      await ffmpeg.run(['-i', videoPath, '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', wavPath], {
        id: 'separate-audio-' + videoSourceId,
      });
    } catch (err) {
      if (
        /does not contain any stream|matches no streams|Output file .* does not contain/i.test(
          err.stderr || err.message || '',
        )
      ) {
        throw new Error('该视频没有可分离的音频轨');
      }
      throw err;
    }
  }
  let waveformUrl = null;
  try {
    if (!fs.existsSync(waveformPath) || fs.statSync(waveformPath).size === 0) {
      await ffmpeg.run(
        [
          '-i',
          wavPath,
          '-filter_complex',
          'aformat=channel_layouts=mono,showwavespic=s=1600x180:colors=#6fbf8f,format=rgba,colorkey=0x000000:0.2:0.1',
          '-frames:v',
          '1',
          waveformPath,
        ],
        { id: 'waveform-' + videoSourceId },
      );
    }
    waveformUrl = media.registerFile(waveformPath).url;
  } catch {
    waveformUrl = null;
  }
  const wav = media.registerFile(wavPath);
  logger.info('audio.separate.ok', { videoPath, wavPath, waveformPath: waveformUrl ? waveformPath : null });
  return {
    id: crypto.randomUUID(),
    type: 'audio',
    name: path.basename(videoPath).replace(/\.[^.]+$/, '') + ' · 音频',
    path: wavPath,
    url: wav.url,
    duration,
    durationFrames: Math.max(1, Math.round(duration * fps)),
    fps,
    width: 0,
    height: 0,
    waveformUrl,
    waveformPath: waveformUrl ? waveformPath : null,
    fromVideoSourceId: videoSourceId,
  };
}

async function importAudio(filePath, fpsValue) {
  const audioPath = normalizeFsPath(filePath);
  const fps = Math.max(1, Number(fpsValue) || 24);
  if (!fs.existsSync(audioPath)) {
    const error = new Error('音频文件不存在');
    error.code = 'FILE_NOT_FOUND';
    throw error;
  }
  const info = await ffmpeg.probe(audioPath).catch(() => null);
  if (!info || !info.hasAudio) {
    const error = new Error('文件里没有可识别的音频流');
    error.code = 'NO_AUDIO';
    throw error;
  }
  const duration = info.duration || 0;
  const id = crypto.randomUUID();
  const dir = cache.ensure('audio-import-' + id);
  const waveformPath = path.join(dir, 'waveform.png');
  let waveformUrl = null;
  try {
    await ffmpeg.run(
      [
        '-i',
        audioPath,
        '-filter_complex',
        'aformat=channel_layouts=mono,showwavespic=s=1600x180:colors=#6fbf8f,format=rgba,colorkey=0x000000:0.2:0.1',
        '-frames:v',
        '1',
        waveformPath,
      ],
      { id: 'waveform-import-' + id },
    );
    waveformUrl = media.registerFile(waveformPath).url;
  } catch {}
  const file = media.registerFile(audioPath);
  logger.info('audio.import.ok', { audioPath, duration, fps });
  return {
    id,
    type: 'audio',
    name: path.basename(audioPath),
    path: audioPath,
    url: file.url,
    duration,
    durationFrames: Math.max(1, Math.round(duration * fps)),
    fps,
    width: 0,
    height: 0,
    waveformUrl,
    waveformPath: waveformUrl ? waveformPath : null,
  };
}

async function waveform(filePath) {
  const target = normalizeFsPath(filePath);
  if (!target || !fs.existsSync(target)) throw new Error('音频文件不存在');
  const stat = fs.statSync(target);
  const key = crypto
    .createHash('sha1')
    .update(target + '|' + stat.size + '|' + stat.mtimeMs)
    .digest('hex');
  const dir = path.join(app.getPath('userData'), 'waveforms');
  fs.mkdirSync(dir, { recursive: true });
  const cachePath = path.join(dir, key + '.json');
  try {
    if (fs.existsSync(cachePath)) {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (cached && Array.isArray(cached.peaks) && cached.peaks.length) return cached;
    }
  } catch {}
  if (waveformJobs.has(key)) return waveformJobs.get(key);
  const job = (async () => {
    const data = await ffmpeg.audioPeaks(target, 1200);
    try {
      fs.writeFileSync(cachePath, JSON.stringify(data));
    } catch {}
    return data;
  })().finally(() => waveformJobs.delete(key));
  waveformJobs.set(key, job);
  return job;
}

async function makeVideoDerivatives(source) {
  if (videoJobs.has(source.id)) return;
  videoJobs.set(source.id, true);
  const dir = cache.ensure('videos-' + source.id);
  try {
    const thumbPath = path.join(dir, 'thumb.webp');
    await ffmpeg.run([
      '-ss',
      '0',
      '-i',
      source.path,
      '-frames:v',
      '1',
      '-vf',
      "scale=w='min(320,iw)':h=-2",
      '-c:v',
      'libwebp',
      '-quality',
      '75',
      thumbPath,
    ]);
    const thumb = media.registerFile(thumbPath);
    source.thumbPath = thumbPath;
    source.thumbUrl = thumb.url;
    notify('video:derivative', {
      sourceId: source.id,
      thumbUrl: source.thumbUrl,
      thumbPath,
      proxyUrl: null,
      proxyPath: null,
    });

    if (source.width > 1920 || source.height > 1920) {
      const proxyPath = path.join(dir, 'proxy.mp4');
      await ffmpeg.run([
        '-i',
        source.path,
        '-vf',
        "scale=w='min(1920,iw)':h=-2",
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '23',
        '-pix_fmt',
        'yuv420p',
        '-an',
        '-movflags',
        '+faststart',
        proxyPath,
      ]);
      const proxyMedia = media.registerFile(proxyPath);
      source.proxyPath = proxyPath;
      source.proxyUrl = proxyMedia.url;
      notify('video:derivative', {
        sourceId: source.id,
        thumbUrl: source.thumbUrl,
        thumbPath,
        proxyUrl: source.proxyUrl,
        proxyPath,
      });
    }
  } finally {
    videoJobs.delete(source.id);
  }
}

function hydrateCachedSource(source) {
  const roots = cache.candidateRoots();
  if (source.type === 'images') {
    const found = probeCachedDerived(source, roots);
    const byId = new Map((found.assets || []).map((entry) => [entry.assetId, entry]));
    for (const asset of source.assets || []) {
      const hit = byId.get(asset.id);
      if (!hit) continue;
      if (!asset.proxyUrl && hit.proxyPath && fs.existsSync(hit.proxyPath)) {
        asset.proxyPath = hit.proxyPath;
        asset.proxyUrl = media.registerFile(hit.proxyPath).url;
      }
      if (!asset.thumbUrl && hit.thumbPath && fs.existsSync(hit.thumbPath)) {
        asset.thumbPath = hit.thumbPath;
        asset.thumbUrl = media.registerFile(hit.thumbPath).url;
      }
    }
    return;
  }
  if (source.type === 'video') {
    const hit = probeCachedDerived(source, roots);
    if (!source.proxyUrl && hit.proxyPath && fs.existsSync(hit.proxyPath)) {
      source.proxyPath = hit.proxyPath;
      source.proxyUrl = media.registerFile(hit.proxyPath).url;
    }
    if (!source.thumbUrl && hit.thumbPath && fs.existsSync(hit.thumbPath)) {
      source.thumbPath = hit.thumbPath;
      source.thumbUrl = media.registerFile(hit.thumbPath).url;
    }
  }
}

function rehydrateProject(project) {
  if (!project || !Array.isArray(project.sources)) return project;
  const baseDir = app.getPath('userData');
  for (const source of project.sources) {
    if (source.type === 'images') {
      for (const asset of source.assets || []) {
        const abs = asset.path ? asAbsolute(asset.path, baseDir) : null;
        if (abs) asset.path = abs;
        if (asset.path && fs.existsSync(asset.path)) asset.originalUrl = media.registerFile(asset.path).url;
        else asset.originalUrl = '';
        const proxy = asset.proxyPath ? asAbsolute(asset.proxyPath, baseDir) : null;
        if (proxy) asset.proxyPath = proxy;
        if (asset.proxyPath && fs.existsSync(asset.proxyPath)) asset.proxyUrl = media.registerFile(asset.proxyPath).url;
        else asset.proxyUrl = null;
        const thumb = asset.thumbPath ? asAbsolute(asset.thumbPath, baseDir) : null;
        if (thumb) asset.thumbPath = thumb;
        if (asset.thumbPath && fs.existsSync(asset.thumbPath)) asset.thumbUrl = media.registerFile(asset.thumbPath).url;
        else asset.thumbUrl = null;
      }
      hydrateCachedSource(source);
    } else if (source.type === 'video') {
      if (source.path) {
        const abs = asAbsolute(source.path, baseDir);
        if (abs) source.path = abs;
      }
      if (source.path && fs.existsSync(source.path)) source.url = media.registerFile(source.path).url;
      if (source.proxyPath) {
        const abs = asAbsolute(source.proxyPath, baseDir);
        if (abs) source.proxyPath = abs;
      }
      if (source.proxyPath && fs.existsSync(source.proxyPath))
        source.proxyUrl = media.registerFile(source.proxyPath).url;
      if (source.thumbPath) {
        const abs = asAbsolute(source.thumbPath, baseDir);
        if (abs) source.thumbPath = abs;
      }
      if (source.thumbPath && fs.existsSync(source.thumbPath))
        source.thumbUrl = media.registerFile(source.thumbPath).url;
      hydrateCachedSource(source);
    } else if (source.type === 'audio') {
      if (source.path) {
        const abs = asAbsolute(source.path, baseDir);
        if (abs) source.path = abs;
      }
      if (source.path && fs.existsSync(source.path)) source.url = media.registerFile(source.path).url;
      if (source.waveformPath) {
        const abs = asAbsolute(source.waveformPath, baseDir);
        if (abs) source.waveformPath = abs;
      }
      if (source.waveformPath && fs.existsSync(source.waveformPath))
        source.waveformUrl = media.registerFile(source.waveformPath).url;
      else source.waveformUrl = null;
    }
  }
  return project;
}

function saveSession(project) {
  if (SAFE_MODE) return false;
  try {
    const baseDir = app.getPath('userData');
    const cleanProject = prepareSessionProject(project, baseDir);
    const dir = path.dirname(sessionPath());
    fs.mkdirSync(dir, { recursive: true });
    const tmp = sessionPath() + '.tmp';
    fs.writeFileSync(
      tmp,
      JSON.stringify({ version: 2, schemaVersion: 2, savedAt: Date.now(), project: cleanProject }, null, 2),
      'utf8',
    );
    fs.renameSync(tmp, sessionPath());
    sessionActive = true;
    return true;
  } catch {
    return false;
  }
}

function loadSession() {
  if (SAFE_MODE) return null;
  try {
    if (!fs.existsSync(sessionPath())) return null;
    const data = JSON.parse(fs.readFileSync(sessionPath(), 'utf8'));
    const parsed = parseSessionData(data, app.getPath('userData'));
    if (parsed.rejected) return parsed;
    sessionActive = true;
    const project = rehydrateProject(parsed.project);
    return parsed.migrated
      ? { savedAt: parsed.savedAt, project, schemaVersion: parsed.schemaVersion, migrated: true }
      : { savedAt: parsed.savedAt, project, schemaVersion: parsed.schemaVersion };
  } catch {
    return { rejected: true, reason: 'invalid', message: '上次会话已损坏，未恢复（原文件已保留）。' };
  }
}

function restoreImageProxies(project) {
  const started = [];
  if (!project || !Array.isArray(project.sources)) return { started };
  const settings = settingsStore.get();
  for (const source of project.sources) {
    if (!source || source.type !== 'images' || !Array.isArray(source.assets)) continue;
    const needs = source.assets.some((asset) => {
      const ext = String(asset.ext || '').toLowerCase();
      return (
        (ext === 'tga' || ext === 'tif' || ext === 'tiff') &&
        !asset.proxyUrl &&
        !!asset.path &&
        fs.existsSync(asset.path)
      );
    });
    if (!needs) continue;
    started.push(source.id);
    proxy.start(source, settings, notify).catch((err) => {
      notify('proxy:error', { sequenceId: source.id, message: (err && err.message) || '代理生成失败' });
    });
  }
  return { started };
}

function clearSession() {
  sessionActive = false;
  try {
    fs.rmSync(path.dirname(sessionPath()), { recursive: true, force: true });
  } catch {}
  return true;
}

function wasSessionActive() {
  return sessionActive;
}

module.exports = {
  VIDEO_EXTENSIONS: VIDEO_EXTENSIONS,
  commitImages: commitImages,
  sourceFromSequence: sourceFromSequence,
  importVideo: importVideo,
  importSingleImage: importSingleImage,
  separateAudio: separateAudio,
  importAudio: importAudio,
  waveform: waveform,
  saveSession: saveSession,
  loadSession: loadSession,
  clearSession: clearSession,
  wasSessionActive: wasSessionActive,
  beginFrameExport: frameExport.beginFrameExport,
  previewSequenceExport: frameExport.previewSequenceExport,
  beginStreamExport: streamExport.beginStreamExport,
  directVideoExport: directExport.directVideoExport,
  writeStreamFrame: streamExport.writeStreamFrame,
  writeStreamChunk: streamExport.writeStreamChunk,
  finishStreamExport: streamExport.finishStreamExport,
  cancelStreamExport: streamExport.cancelStreamExport,
  writeFrame: frameExport.writeFrame,
  finishFrameExport: frameExport.finishFrameExport,
  cancelFrameExport: frameExport.cancelFrameExport,
  rehydrateProject: rehydrateProject,
  restoreImageProxies: restoreImageProxies,
};
