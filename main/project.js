'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dialog, BrowserWindow } = require('electron');
const media = require('./media');
const logger = require('./logger');
const cache = require('./cache');
const {
  FORMAT_VERSION,
  EXTENSION,
  asAbsolute,
  asRelative,
  buildProjectFilePayload,
  parseProjectFileText,
  probeCachedDerived,
} = require('./projectFormat');

const FORMAT = '1-2-player-project';

function hydrateCachedDerived(source) {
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

function hydrateSource(source, baseDir, missing) {
  const src = { ...source };
  if (src.type === 'images') {
    for (const asset of src.assets || []) {
      const abs = asAbsolute(asset.path, baseDir);
      asset.path = abs || asset.path;
      if (!abs || !fs.existsSync(abs)) {
        missing.push({ name: asset.name || path.basename(String(asset.path || '')), path: asset.path });
        asset.originalUrl = '';
        asset.proxyUrl = null;
        asset.thumbUrl = null;
        continue;
      }
      asset.originalUrl = media.registerFile(abs).url;
      if (asset.proxyPath) {
        const proxy = asAbsolute(asset.proxyPath, baseDir);
        asset.proxyPath = proxy || asset.proxyPath;
        asset.proxyUrl = proxy && fs.existsSync(proxy) ? media.registerFile(proxy).url : null;
      } else {
        asset.proxyUrl = null;
      }
      if (asset.thumbPath) {
        const thumb = asAbsolute(asset.thumbPath, baseDir);
        asset.thumbPath = thumb || asset.thumbPath;
        asset.thumbUrl = thumb && fs.existsSync(thumb) ? media.registerFile(thumb).url : null;
      } else {
        asset.thumbUrl = null;
      }
    }
    hydrateCachedDerived(src);
    return src;
  }
  if (!src.path) return src;
  const abs = asAbsolute(src.path, baseDir);
  src.path = abs || src.path;
  const exists = abs && fs.existsSync(abs);
  if (!exists) {
    missing.push({ name: src.name || path.basename(String(src.path)), path: src.path });
    if ('url' in src) src.url = '';
    return src;
  }
  if (src.type === 'video' || src.type === 'audio' || 'url' in src) src.url = media.registerFile(abs).url;
  if (src.type === 'video') {
    if (src.proxyPath) {
      const proxy = asAbsolute(src.proxyPath, baseDir);
      src.proxyPath = proxy || src.proxyPath;
      src.proxyUrl = proxy && fs.existsSync(proxy) ? media.registerFile(proxy).url : null;
    } else src.proxyUrl = null;
    if (src.thumbPath) {
      const thumb = asAbsolute(src.thumbPath, baseDir);
      src.thumbPath = thumb || src.thumbPath;
      src.thumbUrl = thumb && fs.existsSync(thumb) ? media.registerFile(thumb).url : null;
    } else src.thumbUrl = null;
  }
  if ('waveformPath' in src) {
    const wave = src.waveformPath ? asAbsolute(src.waveformPath, baseDir) : null;
    src.waveformPath = wave || src.waveformPath;
    src.waveformUrl = wave && fs.existsSync(wave) ? media.registerFile(wave).url : null;
  }
  hydrateCachedDerived(src);
  return src;
}

async function save(project) {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
  const safeName = String(project?.name || '未命名序列').replace(/[\\/:*?"<>|]/g, '_');
  const result = await dialog.showSaveDialog(win, {
    title: '保存工程',
    defaultPath: safeName + EXTENSION,
    filters: [{ name: '1-2-Player 工程', extensions: ['ptproj'] }],
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  const filePath = result.filePath.toLowerCase().endsWith(EXTENSION) ? result.filePath : result.filePath + EXTENSION;
  const baseDir = path.dirname(filePath);
  let payload;
  try {
    payload = buildProjectFilePayload(project, baseDir);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error('保存工程失败：' + message);
  }
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  logger.info('project.save', {
    filePath,
    bytes: Buffer.byteLength(JSON.stringify(payload)),
    sources: (project?.sources || []).length,
    schemaVersion: payload.schemaVersion,
  });
  return { canceled: false, filePath };
}

async function open() {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
  const result = await dialog.showOpenDialog(win, {
    title: '打开工程',
    properties: ['openFile'],
    filters: [{ name: '1-2-Player 工程', extensions: ['ptproj'] }],
  });
  if (result.canceled || !result.filePaths?.length) return { canceled: true };
  const filePath = result.filePaths[0];
  const raw = fs.readFileSync(filePath, 'utf8');
  let parsed;
  try {
    parsed = parseProjectFileText(raw);
  } catch (error) {
    if (error && error.code === 'PROJECT_TOO_NEW') {
      throw new Error(error.message || '工程文件版本过新，请升级 1-2-Player 后再打开。');
    }
    throw new Error((error && error.message) || '工程文件已损坏，无法打开。');
  }
  if (parsed.migrated) {
    logger.info('project.migrate', { fromVersion: parsed.fromVersion, toVersion: parsed.schemaVersion });
  }
  const baseDir = path.dirname(filePath);
  const missing = [];
  const project = parsed.project;
  project.sources = (project.sources || []).map((source) => hydrateSource(source, baseDir, missing));
  logger.info('project.open', { filePath, missing: missing.length, sources: project.sources.length });
  return {
    canceled: false,
    filePath,
    project,
    missing,
    schemaVersion: parsed.schemaVersion,
    migrated: parsed.migrated,
  };
}

module.exports = { save, open, EXTENSION, FORMAT, FORMAT_VERSION, asRelative };
