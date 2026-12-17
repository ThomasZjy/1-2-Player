'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { dialog, BrowserWindow } = require('electron');
const media = require('./media');
const logger = require('./logger');

const FORMAT = '1-2-player-project';
const FORMAT_VERSION = 1;
const EXTENSION = '.ptproj';

function asRelative(file, baseDir) {
  try {
    const rel = path.relative(baseDir, file);
    if (!rel || path.isAbsolute(rel) || rel.startsWith('..')) return null;
    return './' + rel.replace(/\\/g, '/');
  } catch {
    return null;
  }
}

function asAbsolute(value, baseDir) {
  if (!value) return null;
  if (path.isAbsolute(value)) return value;
  return path.resolve(baseDir, value.replace(/^\.\//, ''));
}

function stripRuntime(project, baseDir) {
  const clone = JSON.parse(JSON.stringify(project || {}));
  for (const source of clone.sources || []) {
    if (source.path) source.path = asRelative(source.path, baseDir) || source.path;
    delete source.url;
    delete source.proxyUrl;
    delete source.thumbUrl;
    delete source.waveformUrl;
    for (const asset of source.assets || []) {
      if (asset.path) asset.path = asRelative(asset.path, baseDir) || asset.path;
      delete asset.originalUrl;
      delete asset.proxyUrl;
      delete asset.thumbUrl;
    }
  }
  return clone;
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
  const payload = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    savedAt: new Date().toISOString(),
    project: stripRuntime(project, baseDir),
  };
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  logger.info('project.save', {
    filePath,
    bytes: Buffer.byteLength(JSON.stringify(payload)),
    sources: (project?.sources || []).length,
  });
  return { canceled: false, filePath };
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
      asset.thumbUrl = null;
    }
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
  if ('waveformPath' in src) {
    const wave = src.waveformPath ? asAbsolute(src.waveformPath, baseDir) : null;
    src.waveformPath = wave || src.waveformPath;
    src.waveformUrl = wave && fs.existsSync(wave) ? media.registerFile(wave).url : null;
  }
  return src;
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
  const payload = JSON.parse(raw);
  if (payload.format !== FORMAT) throw new Error('这不是 1-2-Player 工程文件');
  if (Number(payload.formatVersion) > FORMAT_VERSION) throw new Error('工程文件版本过新，请升级播放器');
  const baseDir = path.dirname(filePath);
  const missing = [];
  const project = JSON.parse(JSON.stringify(payload.project || {}));
  project.sources = (project.sources || []).map((source) => hydrateSource(source, baseDir, missing));
  logger.info('project.open', { filePath, missing: missing.length, sources: project.sources.length });
  return { canceled: false, filePath, project, missing };
}

module.exports = { save, open, EXTENSION };
