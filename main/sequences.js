'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const model = require('../shared/model');
const namingDetect = require('../shared/namingDetect');
const media = require('./media');
const { readImageMeta } = require('./imageMeta');

const sessions = new Map();
const sequences = new Map();

function publicFile(file) {
  return { id: file.id, name: file.name, ext: file.ext, size: file.size };
}

function isSupported(filePath) {
  return model.SUPPORTED_EXTENSIONS.includes(model.extOf(filePath));
}

function naturalSort(a, b) {
  return a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' });
}

async function collectFiles(inputPaths) {
  const results = [];
  const seen = new Set();
  const walk = async (p) => {
    let stat;
    try {
      stat = await fs.promises.stat(p);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      let entries;
      try {
        entries = await fs.promises.readdir(p, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (entry.name.startsWith('.')) continue;
        if (entry.name === 'Thumbs.db' || entry.name === 'desktop.ini') continue;
        if (!isSupported(entry.name)) continue;
        const full = path.join(p, entry.name);
        const key = full.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const fstat = await fs.promises.stat(full);
        results.push({
          id: crypto.randomUUID(),
          name: entry.name,
          ext: model.extOf(entry.name),
          size: fstat.size,
          path: path.resolve(full),
        });
      }
    } else if (stat.isFile() && isSupported(p)) {
      const key = path.resolve(p).toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      results.push({
        id: crypto.randomUUID(),
        name: path.basename(p),
        ext: model.extOf(p),
        size: stat.size,
        path: path.resolve(p),
      });
    }
  };
  for (const p of inputPaths) {
    if (p) await walk(p);
  }
  results.sort((a, b) => naturalSort(a.name, b.name));
  return results;
}

async function scan(inputPaths) {
  const files = await collectFiles(inputPaths);
  const sessionId = crypto.randomUUID();
  const first = inputPaths && inputPaths.length ? path.resolve(inputPaths[0]) : '';
  const folderName = first ? path.basename(path.dirname(first) === first ? first : first) : '';
  let folderLabel = folderName;
  try {
    const stat = await fs.promises.stat(first);
    if (stat.isDirectory()) folderLabel = path.basename(first);
    else folderLabel = path.basename(path.dirname(first));
  } catch {}
  const session = {
    id: sessionId,
    files,
    folderLabel: folderLabel || '素材',
    createdAt: Date.now(),
  };
  sessions.set(sessionId, session);
  const detection = namingDetect.detect(files, 'last');
  const rule = detection.available ? autoRule(detection) : model.NAMING_RULES[0];
  const analysis = model.analyzeFiles(files, rule);
  return {
    sessionId,
    folderLabel: session.folderLabel,
    files: files.map(publicFile),
    groups: publicGroups(analysis.groups),
    warnings: analysis.warnings,
    defaultRuleId: detection.available ? 'auto-detect' : model.NAMING_RULES[0].id,
    detection,
    autoRule: detection.available ? autoRule(detection) : null,
    rules: model.NAMING_RULES,
  };
}

function autoRule(detection) {
  return {
    id: 'auto-detect',
    label: '自动检测',
    regex: detection.regex,
    prefixGroup: detection.prefixGroup,
    frameGroup: detection.frameGroup,
  };
}

function detect(sessionId, mode) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('扫描会话已过期，请重新拖入素材');
  const detection = namingDetect.detect(session.files, mode);
  const rule = detection.available ? autoRule(detection) : model.NAMING_RULES[0];
  const analysis = model.analyzeFiles(session.files, rule);
  return {
    sessionId,
    folderLabel: session.folderLabel,
    files: session.files.map(publicFile),
    groups: publicGroups(analysis.groups),
    unmatched: analysis.unmatched.map(publicFile),
    warnings: analysis.warnings,
    defaultRuleId: detection.available ? 'auto-detect' : model.NAMING_RULES[0].id,
    detection,
    autoRule: detection.available ? autoRule(detection) : null,
    rules: model.NAMING_RULES,
  };
}

function publicGroups(groups) {
  return groups.map((g) => ({
    prefix: g.prefix,
    count: g.count,
    firstFrame: g.firstFrame,
    lastFrame: g.lastFrame,
    span: g.span,
    missingCount: g.missingCount,
    missingFrames: g.missingFrames.slice(0, 200),
    duplicates: g.duplicates.slice(0, 50),
    tooLarge: g.tooLarge,
    sample: g.entries.slice(0, 8).map((e) => ({
      id: e.file.id,
      name: e.file.name,
      frameNumber: e.frameNumber,
      prefix: e.prefix,
    })),
  }));
}

function analyze(sessionId, rule) {
  const session = sessions.get(sessionId);
  if (!session) throw new Error('扫描会话已过期，请重新拖入素材');
  const analysis = model.analyzeFiles(session.files, rule || model.NAMING_RULES[0]);
  return {
    sessionId,
    folderLabel: session.folderLabel,
    files: session.files.map(publicFile),
    groups: publicGroups(analysis.groups),
    unmatched: analysis.unmatched.map(publicFile),
    warnings: analysis.warnings,
    rules: model.NAMING_RULES,
  };
}

function cleanRule(rule) {
  if (!rule || !rule.regex) return null;
  const prefixGroup = Number(rule.prefixGroup) || 0;
  const frameGroup = Number(rule.frameGroup) || 1;
  return {
    id: rule.id || 'custom',
    label: rule.label || '自定义规则',
    regex: String(rule.regex),
    prefixGroup,
    frameGroup,
  };
}

async function commit(input) {
  const session = sessions.get(input.sessionId);
  if (!session) throw new Error('扫描会话已过期，请重新拖入素材');
  const rule = cleanRule(input.rule) || model.NAMING_RULES[0];
  const analysis = model.analyzeFiles(session.files, rule);
  const group = model.findGroup(analysis.groups, input.prefix);
  if (!group) throw new Error('找不到所选图层');
  if (group.duplicates.length) throw new Error('同一帧号存在多个文件，请先整理素材');
  if (group.tooLarge) throw new Error('帧号跨度过大，无法导入');
  if (!group.entries.length) throw new Error('该图层没有可用文件');

  const hold = Math.max(1, Math.min(999, parseInt(input.hold, 10) || 2));
  const fps = model.parseFps(input.fps);
  const seqId = crypto.randomUUID();
  const metas = await Promise.all(group.entries.map((e) => readImageMeta(e.file.path)));
  const firstMeta = metas.find((m) => m && m.width && m.height) || { width: 1920, height: 1080, hasAlpha: true };
  const assets = group.entries.map((entry, index) => {
    const original = media.registerFile(entry.file.path);
    const meta = metas[index];
    return {
      id: crypto.randomUUID(),
      name: entry.file.name,
      ext: entry.file.ext,
      size: entry.file.size,
      frameNumber: entry.frameNumber,
      originalUrl: original.url,
      proxyUrl: null,
      thumbUrl: null,
      width: meta ? meta.width : null,
      height: meta ? meta.height : null,
      hasAlpha: meta ? !!meta.hasAlpha : false,
      path: entry.file.path,
    };
  });
  const sequence = {
    id: seqId,
    name: (session.folderLabel || '序列') + (group.prefix ? ' / ' + group.prefix : ''),
    prefix: group.prefix,
    folderLabel: session.folderLabel,
    firstFrame: group.firstFrame,
    lastFrame: group.lastFrame,
    defaultHold: hold,
    fps: fps.arg,
    fpsValue: fps.value,
    assets,
    missingFrames: group.missingFrames,
    missingCount: group.missingCount,
    width: firstMeta.width,
    height: firstMeta.height,
    createdAt: Date.now(),
  };
  sequences.set(seqId, sequence);
  return publicSequence(sequence);
}

async function commitSingle(filePath, holdInput, fpsInput) {
  if (!filePath || !fs.existsSync(filePath)) throw new Error('图片文件不存在');
  if (!isSupported(filePath)) throw new Error('不支持的图片格式：' + path.extname(filePath));
  const stat = await fs.promises.stat(filePath);
  const meta = await readImageMeta(filePath);
  const original = media.registerFile(filePath);
  const hold = Math.max(1, Math.min(999, parseInt(holdInput, 10) || 2));
  const fps = model.parseFps(fpsInput);
  const sequence = {
    id: crypto.randomUUID(),
    name: path.basename(filePath),
    prefix: '',
    folderLabel: path.basename(path.dirname(filePath)),
    firstFrame: 1,
    lastFrame: 1,
    defaultHold: hold,
    fps: fps.arg,
    fpsValue: fps.value,
    assets: [
      {
        id: crypto.randomUUID(),
        name: path.basename(filePath),
        ext: model.extOf(filePath),
        size: stat.size,
        frameNumber: 1,
        originalUrl: original.url,
        proxyUrl: null,
        thumbUrl: null,
        width: meta ? meta.width : null,
        height: meta ? meta.height : null,
        hasAlpha: meta ? !!meta.hasAlpha : false,
        path: path.resolve(filePath),
      },
    ],
    missingFrames: [],
    missingCount: 0,
    width: meta ? meta.width : 1920,
    height: meta ? meta.height : 1080,
    createdAt: Date.now(),
  };
  sequences.set(sequence.id, sequence);
  return publicSequence(sequence);
}

function publicSequence(sequence) {
  return {
    id: sequence.id,
    name: sequence.name,
    prefix: sequence.prefix,
    folderLabel: sequence.folderLabel,
    firstFrame: sequence.firstFrame,
    lastFrame: sequence.lastFrame,
    defaultHold: sequence.defaultHold,
    fps: sequence.fps,
    fpsValue: sequence.fpsValue,
    width: sequence.width,
    height: sequence.height,
    assets: sequence.assets.map((a) => ({
      id: a.id,
      name: a.name,
      ext: a.ext,
      size: a.size,
      frameNumber: a.frameNumber,
      originalUrl: a.originalUrl,
      proxyUrl: a.proxyUrl,
      thumbUrl: a.thumbUrl,
      path: a.path,
      proxyPath: a.proxyPath || null,
      thumbPath: a.thumbPath || null,
      width: a.width,
      height: a.height,
      hasAlpha: a.hasAlpha,
    })),
    missingFrames: sequence.missingFrames.slice(0, 2000),
    missingCount: sequence.missingCount,
  };
}

function get(sequenceId) {
  return sequences.get(sequenceId) || null;
}

function setAssetUrls(sequenceId, assetId, urls) {
  const seq = sequences.get(sequenceId);
  if (!seq) return null;
  const asset = seq.assets.find((a) => a.id === assetId);
  if (!asset) return null;
  if (urls.proxyUrl) asset.proxyUrl = urls.proxyUrl;
  if (urls.proxyPath) asset.proxyPath = urls.proxyPath;
  if (urls.thumbUrl) asset.thumbUrl = urls.thumbUrl;
  if (urls.thumbPath) asset.thumbPath = urls.thumbPath;
  return {
    assetId,
    proxyUrl: asset.proxyUrl,
    thumbUrl: asset.thumbUrl,
    proxyPath: asset.proxyPath || null,
    thumbPath: asset.thumbPath || null,
  };
}

function assetPath(sequenceId, assetId) {
  const seq = sequences.get(sequenceId);
  if (!seq) return null;
  const asset = seq.assets.find((a) => a.id === assetId);
  return asset ? asset.path : null;
}

function remove(sequenceId) {
  sequences.delete(sequenceId);
}

module.exports = {
  scan,
  detect,
  analyze,
  commit,
  commitSingle,
  get,
  publicSequence,
  setAssetUrls,
  assetPath,
  remove,
  sessions,
  sequences,
};
