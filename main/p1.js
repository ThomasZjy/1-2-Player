'use strict';

// P4-3 S2 兼容入口（S2-2 中间态）：导出仍为基线 25 键；session 暂留本文件，其余域已拆出。
// 新增/移动导出请同步 tests/p1Split.test.js。

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');
const media = require('./media');
const proxy = require('./proxy');
const cache = require('./cache');
const settingsStore = require('./settings');
const { asAbsolute, parseSessionData, prepareSessionProject, probeCachedDerived } = require('./projectFormat');

const imports = require('./p1/imports');
const frameExport = require('./p1/frameExport');
const streamExport = require('./p1/streamExport');
const directExport = require('./p1/directExport');

const { notify } = require('./p1/common');

const SAFE_MODE = process.argv.includes('--safe-mode') || process.env.PT_SAFE_MODE === '1';

let sessionActive = false;

function sessionPath() {
  return path.join(app.getPath('userData'), 'session-cache', 'session.json');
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
  VIDEO_EXTENSIONS: imports.VIDEO_EXTENSIONS,
  commitImages: imports.commitImages,
  sourceFromSequence: imports.sourceFromSequence,
  importVideo: imports.importVideo,
  importSingleImage: imports.importSingleImage,
  separateAudio: imports.separateAudio,
  importAudio: imports.importAudio,
  waveform: imports.waveform,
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
