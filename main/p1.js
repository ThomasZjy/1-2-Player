'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { app, BrowserWindow } = require('electron');
const ffmpeg = require('./ffmpeg');
const media = require('./media');
const sequences = require('./sequences');
const proxy = require('./proxy');
const cache = require('./cache');
const settingsStore = require('./settings');
const logger = require('./logger');
const sequenceNaming = require('../shared/sequenceNaming');
const { asAbsolute, parseSessionData, prepareSessionProject, probeCachedDerived } = require('./projectFormat');

const SAFE_MODE = process.argv.includes('--safe-mode') || process.env.PT_SAFE_MODE === '1';
const activeExports = new Map();
const videoJobs = new Map();
let sessionActive = false;

const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];

function sessionPath() {
  return path.join(app.getPath('userData'), 'session-cache', 'session.json');
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    '_' +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
}

function safeName(name) {
  return (
    String(name || 'sequence')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 80) || 'sequence'
  );
}

function normalizeFsPath(input) {
  let value = String(input || '').trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  // NFC 统一中文/组合字符；不使用 encodeURI，文件系统需要原始 Unicode 路径。
  value = value.normalize('NFC');
  return path.resolve(value);
}

function assertWritableTarget(target, isDirectory) {
  const normalized = normalizeFsPath(target);
  const directory = isDirectory ? normalized : path.dirname(normalized);
  fs.mkdirSync(directory, { recursive: true });
  const probe = path.join(directory, `.12player-write-test-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(probe, 'write-test', 'utf8');
    fs.unlinkSync(probe);
  } catch (err) {
    const reason = err && err.code ? `${err.code}: ${err.message}` : String(err);
    const error = new Error(
      `目标文件夹不可写：${directory}\n${reason}\n请检查 Windows 受控文件夹访问、文件夹权限或改用“文档/视频”目录。`,
    );
    error.code = err && err.code ? err.code : 'WRITE_DENIED';
    throw error;
  }
  if (!isDirectory && fs.existsSync(normalized)) {
    try {
      const fd = fs.openSync(normalized, 'r+');
      fs.closeSync(fd);
    } catch (err) {
      const reason = err && err.code ? `${err.code}: ${err.message}` : String(err);
      const error = new Error(`目标文件不可覆盖：${normalized}\n${reason}`);
      error.code = err && err.code ? err.code : 'WRITE_DENIED';
      throw error;
    }
  }
  return normalized;
}

function notify(channel, payload) {
  const win = BrowserWindow.getAllWindows()[0];
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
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

const waveformJobs = new Map();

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

/** 会话缓存中的相对路径以 userData 为基准；重新注册文件 URL，并探测可重建的派生缓存（B6）。 */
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

/** 读取上次会话。过新/损坏返回 rejected（不修改原文件、不置 sessionActive），由界面决定是否覆盖。 */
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

/** B8：旧工程打开/会话恢复后，仅对仍缺代理的 TGA/TIF 图片源补建代理（不 await，事件回流到 App）。 */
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

/**
 * 序列帧导出的落盘计划（不写文件）：目标目录、命名、待写文件名、同名冲突。
 *  - 默认 direct：直接写进用户选择的目录，不再自动套一层文件夹。
 *  - subfolder：旧行为，PNG_/EXR_/TIFF_ + 工程名 + 时间戳。
 *  - 命名：maya（素材名.0001.png）/ legacy（frame_000001.png）/ original（旧素材名，兼容旧版）；
 *    未传 sequenceNaming 的旧调用保持旧命名（有 names → original，否则 legacy）。
 */
function resolveSequenceExportPlan(payload) {
  const format = payload.format === 'exr' ? 'exr' : payload.format === 'tiff' ? 'tiff' : 'png';
  const originalNames = Array.isArray(payload.names) ? payload.names.map((name) => String(name)) : [];
  const count = Math.max(1, Math.floor(Number(payload.totalFrames) || 0) || originalNames.length || 1);
  const naming = payload.sequenceNaming
    ? sequenceNaming.normalizeSequenceNaming(payload.sequenceNaming)
    : originalNames.length
      ? 'original'
      : 'legacy';
  const base = sequenceNaming.safeSequenceBase(payload.base || payload.name || '');
  const names = sequenceNaming.buildSequenceFilenames({ mode: naming, base, originalNames, count, format });
  const layout = payload.sequenceLayout === 'subfolder' ? 'subfolder' : 'direct';
  const baseDir = path.resolve(String(payload.outputPath || ''));
  const outDir =
    layout === 'subfolder'
      ? path.join(
          baseDir,
          sequenceNaming.sequenceFolderName({
            format,
            projectName: payload.name || 'sequence',
            stamp: payload.folderStamp ? String(payload.folderStamp) : timestamp(),
          }),
        )
      : baseDir;
  const conflicts = names.filter((name) => fs.existsSync(path.join(outDir, name)));
  return { format, naming, layout, base, names, count, outDir, conflicts, writeCsv: payload.sequenceCsv === true };
}

/** 导出前预检：返回将写入的目录、文件名、同名冲突；不创建目录、不写文件。 */
function previewSequenceExport(payload) {
  const plan = resolveSequenceExportPlan(payload || {});
  return {
    outDir: plan.outDir,
    layout: plan.layout,
    naming: plan.naming,
    count: plan.count,
    first: plan.names[0] || '',
    last: plan.names[plan.names.length - 1] || '',
    conflictCount: plan.conflicts.length,
    conflicts: plan.conflicts.slice(0, 20),
    csv: plan.writeCsv,
    csvName: plan.writeCsv ? 'frame_map.csv' : '',
  };
}

function beginFrameExport(payload) {
  const id = crypto.randomUUID();
  const sequence = payload.format === 'png' || payload.format === 'exr' || payload.format === 'tiff';
  const format = sequence
    ? payload.format
    : payload.format === 'mp4'
      ? 'mp4'
      : payload.format === 'dnxhr'
        ? 'dnxhr'
        : 'mov';
  const outputPath = assertWritableTarget(payload.outputPath, sequence);
  let plan = null;
  if (sequence) {
    plan = resolveSequenceExportPlan({ ...payload, outputPath });
    if (plan.conflicts.length) {
      const error = new Error(
        '目标目录已存在 ' +
          plan.conflicts.length +
          ' 个同名序列帧（例如 ' +
          plan.conflicts[0] +
          '）。为避免覆盖已取消，请更换目录、命名方式或改用“新建子文件夹”。',
      );
      error.code = 'SEQUENCE_CONFLICT';
      throw error;
    }
  }
  const dir = cache.ensure(path.join('p1-export', id));
  const framesDir = path.join(dir, 'frames');
  fs.rmSync(framesDir, { recursive: true, force: true });
  fs.mkdirSync(framesDir, { recursive: true });
  logger.info('export.begin', {
    jobId: id,
    format,
    outputPath,
    sequenceNaming: plan ? plan.naming : undefined,
    sequenceLayout: plan ? plan.layout : undefined,
    sequenceOutDir: plan ? plan.outDir : undefined,
    sequenceCsv: plan ? plan.writeCsv : undefined,
    width: Number(payload.width) || 1920,
    height: Number(payload.height) || 1080,
    fps: payload.fps || '24',
    audioItems: Array.isArray(payload.audioPlan)
      ? payload.audioPlan.map((item) => ({
          path: item.path,
          kind: item.kind,
          delay: item.delaySeconds,
          duration: item.durationSeconds,
          start: item.sourceStartSeconds,
          gain: item.gain,
        }))
      : [],
  });
  activeExports.set(id, {
    id,
    dir,
    framesDir,
    width: Number(payload.width) || 1920,
    height: Number(payload.height) || 1080,
    fps: payload.fps || '24',
    fpsValue: Math.max(1, Number(payload.fpsValue) || 24),
    audioPlan: Array.isArray(payload.audioPlan) ? payload.audioPlan : [],
    crf: Math.max(0, Math.min(51, Number(payload.crf) || 18)),
    preset: String(payload.preset || 'medium'),
    codec: payload.codec === 'prores' ? 'prores' : payload.codec === 'dnxhr' ? 'dnxhr' : 'h264',
    proresProfile: String(payload.proresProfile || 'hq'),
    includeAudio: payload.includeAudio !== false,
    names: Array.isArray(payload.names) ? payload.names.map((name) => String(name)) : null,
    format,
    outputPath,
    name: safeName(payload.name),
    sequenceNaming: plan ? plan.naming : null,
    sequenceLayout: plan ? plan.layout : null,
    sequenceOutDir: plan ? plan.outDir : null,
    sequenceNames: plan ? plan.names : null,
    sequenceCsv: plan ? plan.writeCsv : false,
    sequenceBase: plan ? plan.base : null,
    startedAt: Date.now(),
  });
  return { jobId: id };
}

function writeFrame(jobId, index, data) {
  const job = activeExports.get(jobId);
  if (!job) throw new Error('导出任务不存在');
  const file = path.join(job.framesDir, 'frame_' + String(index).padStart(6, '0') + '.png');
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (!buffer.length) throw new Error('空帧数据');
  fs.writeFileSync(file, buffer);
  return true;
}

async function finishFrameExport(jobId, count) {
  const job = activeExports.get(jobId);
  if (!job) throw new Error('导出任务不存在');
  const frames = fs
    .readdirSync(job.framesDir)
    .filter((n) => /^frame_\d+\.png$/.test(n))
    .sort();
  if (!frames.length) throw new Error('没有收到任何帧');
  const total = Number(count) || frames.length;
  if (frames.length !== total) throw new Error('导出帧数不完整：期望 ' + total + '，实际 ' + frames.length);
  logger.info('export.finish.start', {
    jobId,
    total,
    format: job.format,
    outputPath: job.outputPath,
    audioItems: job.audioPlan.length,
  });
  try {
    if (job.format === 'mov' || job.format === 'mp4' || job.format === 'dnxhr') {
      let output = job.outputPath;
      if (!/\.(mov|mp4|mxf)$/i.test(output))
        output += job.format === 'mp4' ? '.mp4' : job.format === 'dnxhr' ? '.mxf' : '.mov';
      fs.mkdirSync(path.dirname(output), { recursive: true });
      // FFmpeg 写缓存目录会被 Windows 拦截；临时文件放到目标目录，成功后由 Node 改名。
      const partName = `.p12-tmp-${job.id}.${job.format === 'mp4' ? 'mp4' : job.format === 'dnxhr' ? 'mxf' : 'mov'}`;
      const part = path.join(path.dirname(output), partName);
      if (fs.existsSync(part)) fs.unlinkSync(part);
      const totalSeconds = Math.max(0.001, total / Math.max(1, job.fpsValue || 24));
      let audioPlan = Array.isArray(job.audioPlan) ? job.audioPlan.slice() : [];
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

      const args = ['-framerate', String(job.fps), '-i', path.join(job.framesDir, 'frame_%06d.png')];
      if (!job.includeAudio) audioPlan = [];
      for (const item of audioPlan) args.push('-i', item.path);
      const silentInputIndex = audioPlan.length + 1;
      if (job.includeAudio && !audioPlan.length) {
        args.push(
          '-f',
          'lavfi',
          '-t',
          totalSeconds.toFixed(6),
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=48000',
        );
      }

      const prores = job.codec === 'prores';
      const dnxhr = job.codec === 'dnxhr';
      const pixelFormat = prores
        ? job.proresProfile === '4444'
          ? 'yuv444p10le'
          : 'yuv422p10le'
        : dnxhr
          ? 'yuv422p10le'
          : 'yuv420p';
      const filters = [`[0:v]pad=ceil(iw/2)*2:ceil(ih/2)*2,format=${pixelFormat}[v]`];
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
      if (!job.includeAudio) {
        audioOut = null;
      } else if (!labels.length) {
        filters.push(`[${silentInputIndex}:a]atrim=0:${totalSeconds.toFixed(6)},asetpts=PTS-STARTPTS[aout]`);
        audioOut = '[aout]';
      } else if (labels.length === 1) {
        const head = maxGain > 1 ? `${labels[0]}alimiter=limit=0.95,` : labels[0];
        filters.push(`${head}apad=whole_dur=${totalSeconds.toFixed(6)},atrim=0:${totalSeconds.toFixed(6)}[aout]`);
        audioOut = '[aout]';
      } else {
        filters.push(
          `${labels.join('')}amix=inputs=${labels.length}:duration=longest:dropout_transition=0:normalize=0,` +
            `alimiter=limit=0.95,apad=whole_dur=${totalSeconds.toFixed(6)},atrim=0:${totalSeconds.toFixed(6)}[aout]`,
        );
        audioOut = '[aout]';
      }

      const audioArgs = job.includeAudio
        ? dnxhr
          ? ['-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2']
          : ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2']
        : ['-an'];
      const tagArgs = prores ? ['-vendor', 'apl0'] : dnxhr ? [] : ['-tag:v', 'avc1'];
      const caps = prores ? {} : await ffmpeg.capabilities().catch(() => ({}));
      const buildCodec = (useNvenc) => {
        if (dnxhr) {
          return ['-c:v', 'dnxhd', '-profile:v', 'dnxhr_hqx'];
        }
        if (prores) {
          return [
            '-c:v',
            'prores_ks',
            '-profile:v',
            job.proresProfile === 'proxy'
              ? '0'
              : job.proresProfile === 'lt'
                ? '1'
                : job.proresProfile === 'standard'
                  ? '2'
                  : job.proresProfile === '4444'
                    ? '4'
                    : '3',
          ];
        }
        if (useNvenc) {
          return [
            '-c:v',
            'h264_nvenc',
            '-preset',
            'p5',
            '-tune',
            'hq',
            '-rc',
            'vbr',
            '-cq',
            String(job.crf == null ? 18 : job.crf),
            '-b:v',
            '0',
            '-spatial-aq',
            '1',
            '-threads',
            '0',
          ];
        }
        return [
          '-c:v',
          'libx264',
          '-preset',
          job.preset || 'medium',
          '-crf',
          String(job.crf == null ? 18 : job.crf),
          '-threads',
          '0',
        ];
      };
      const runEncode = async (useNvenc) => {
        const encodedArgs = [
          ...args,
          '-filter_complex',
          filters.join(';'),
          '-map',
          '[v]',
          ...(audioOut ? ['-map', audioOut] : []),
          '-frames:v',
          String(total),
          '-t',
          totalSeconds.toFixed(6),
          ...buildCodec(useNvenc),
          '-pix_fmt',
          pixelFormat,
          ...(job.format === 'mov' || job.format === 'mp4' ? ['-movflags', '+faststart'] : []),
          ...audioArgs,
          ...tagArgs,
          '-colorspace',
          'bt709',
          '-color_primaries',
          'bt709',
          '-color_trc',
          'bt709',
          '-f',
          job.format === 'mp4' ? 'mp4' : job.format === 'dnxhr' ? 'mxf' : 'mov',
          part,
        ];
        await ffmpeg.run(encodedArgs, { id: 'p1-export-' + job.id });
      };
      let usedNvenc = !prores && !dnxhr && !!caps.h264_nvenc && process.env.PT_FORCE_LIBX264 !== '1';
      try {
        await runEncode(usedNvenc);
      } catch (err) {
        if (!usedNvenc) throw err;
        logger.info('export.nvenc.fallback', {
          jobId,
          reason: err && err.message ? String(err.message).slice(0, 400) : String(err),
        });
        try {
          fs.rmSync(part, { force: true });
        } catch {}
        usedNvenc = false;
        await runEncode(false);
      }
      logger.info('export.encoder', {
        jobId,
        codec: prores ? 'prores' : dnxhr ? 'dnxhr' : usedNvenc ? 'h264_nvenc' : 'libx264',
      });
      try {
        fs.copyFileSync(part, output);
        logger.info('export.copy.ok', { from: part, to: output });
      } catch (err) {
        const reason = err && err.code ? `${err.code}: ${err.message}` : String(err);
        logger.error('export.copy', err, { from: part, to: output });
        const error = new Error(
          `无法写入导出路径：${output}\n${reason}\n请确认目标文件夹可写；Windows“受控文件夹访问”可能拦截未签名程序，请允许 1-2-Player 或改存到文档/视频文件夹。`,
        );
        error.code = err && err.code ? err.code : 'COPY_FAILED';
        throw error;
      } finally {
        try {
          fs.unlinkSync(part);
        } catch {}
      }

      const actual = await ffmpeg.countFrames(output);
      const info = await ffmpeg.probe(output);
      const decodedAudio = await ffmpeg.audioDuration(output);
      const videoSeconds = total / Math.max(1, job.fpsValue || 24);
      const audioSeconds = decodedAudio == null ? info.duration || 0 : decodedAudio;
      const deltaSeconds = Math.abs(audioSeconds - videoSeconds);
      const tolerance = Math.max(0.12, 2 / Math.max(1, job.fpsValue || 24));
      // 工程本身没有可用音频（无音频源、全部静音或未勾选音频）时，导出无声视频是正常结果，不应判失败。
      const expectAudio = !!job.includeAudio && Array.isArray(job.audioPlan) && job.audioPlan.length > 0;
      const validation = {
        ok: !!info.hasVideo && actual === total && deltaSeconds <= tolerance && (!expectAudio || !!info.hasAudio),
        hasVideo: !!info.hasVideo,
        hasAudio: !!info.hasAudio,
        expectedAudio: expectAudio,
        videoFrames: actual == null ? 0 : actual,
        expectedFrames: total,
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
          : actual !== total
            ? `视频帧数 ${actual} ≠ ${total}`
            : deltaSeconds > tolerance
              ? `音视频时长差 ${deltaSeconds.toFixed(3)}s 超出容差 ${tolerance.toFixed(3)}s`
              : '音视频流、帧数与实际解码时长检查通过',
      };
      return { outputPath: output, frames: actual == null ? total : actual, expected: total, validation };
    }
    if (job.format === 'exr' || job.format === 'tiff') {
      const label = job.format === 'exr' ? 'EXR' : 'TIFF';
      const ext = job.format === 'exr' ? 'exr' : 'tif';
      const outDir = job.sequenceOutDir || job.outputPath;
      const converted = path.join(job.outputPath, '.p12-tmp-' + job.id);
      fs.mkdirSync(converted, { recursive: true });
      fs.mkdirSync(outDir, { recursive: true });
      const inputPattern = path.join(job.framesDir, 'frame_%06d.png').replace(/\\/g, '/');
      const outputPattern = path.join(converted, 'out_%06d.' + ext).replace(/\\/g, '/');
      const codec = job.format === 'exr' ? 'exr' : 'tiff';
      const pixFmt = job.format === 'exr' ? 'gbrpf32le' : 'rgb48le';
      await ffmpeg.run([
        '-framerate',
        String(job.fpsValue || 24),
        '-i',
        inputPattern,
        '-frames:v',
        String(frames.length),
        '-c:v',
        codec,
        '-pix_fmt',
        pixFmt,
        outputPattern,
      ]);
      try {
        const names = Array.isArray(job.sequenceNames) ? job.sequenceNames : [];
        if (names.length !== frames.length)
          throw new Error(
            '导出命名计划与帧数不一致：期望 ' + frames.length + ' 个文件名，实际 ' + names.length + ' 个',
          );
        for (let i = 0; i < frames.length; i++) {
          const from = path.join(converted, 'out_' + String(i + 1).padStart(6, '0') + '.' + ext);
          fs.copyFileSync(from, path.join(outDir, names[i]));
        }
        if (job.sequenceCsv)
          fs.writeFileSync(path.join(outDir, 'frame_map.csv'), sequenceNaming.buildSequenceManifest(names), 'utf8');
      } finally {
        try {
          fs.rmSync(converted, { recursive: true, force: true });
        } catch {}
      }
      return {
        outputPath: outDir,
        frames: frames.length,
        expected: total,
        naming: job.sequenceNaming,
        layout: job.sequenceLayout,
        csvWritten: !!job.sequenceCsv,
      };
    }
    const outDir = job.sequenceOutDir || job.outputPath;
    fs.mkdirSync(outDir, { recursive: true });
    const names = Array.isArray(job.sequenceNames) ? job.sequenceNames : [];
    if (names.length !== frames.length)
      throw new Error('导出命名计划与帧数不一致：期望 ' + frames.length + ' 个文件名，实际 ' + names.length + ' 个');
    for (let i = 0; i < frames.length; i++) {
      fs.copyFileSync(path.join(job.framesDir, frames[i]), path.join(outDir, names[i]));
    }
    if (job.sequenceCsv)
      fs.writeFileSync(path.join(outDir, 'frame_map.csv'), sequenceNaming.buildSequenceManifest(names), 'utf8');
    return {
      outputPath: outDir,
      frames: frames.length,
      expected: total,
      naming: job.sequenceNaming,
      layout: job.sequenceLayout,
      csvWritten: !!job.sequenceCsv,
    };
  } finally {
    activeExports.delete(jobId);
    try {
      fs.rmSync(job.dir, { recursive: true, force: true });
    } catch {}
  }
}

function cancelFrameExport(jobId) {
  const job = activeExports.get(jobId);
  if (!job) return false;
  activeExports.delete(jobId);
  try {
    fs.rmSync(job.dir, { recursive: true, force: true });
  } catch {}
  return true;
}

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

/** WebCodecs 管线：把 H.264 码流块原样写入 FFmpeg 的 stdin。 */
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
  VIDEO_EXTENSIONS,
  commitImages,
  sourceFromSequence,
  importVideo,
  importSingleImage,
  separateAudio,
  importAudio,
  waveform,
  saveSession,
  loadSession,
  clearSession,
  wasSessionActive,
  beginFrameExport,
  previewSequenceExport,
  beginStreamExport,
  directVideoExport,
  writeStreamFrame,
  writeStreamChunk,
  finishStreamExport,
  cancelStreamExport,
  writeFrame,
  finishFrameExport,
  cancelFrameExport,
  rehydrateProject,
  restoreImageProxies,
};
