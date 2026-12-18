'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PROJECT_SCHEMA_VERSION, migrateProject, projectSchemaVersion } = require('../shared/projectMigration.js');

const FORMAT = '1-2-player-project';
const FORMAT_VERSION = 1;
const EXTENSION = '.ptproj';

const INVALID_JSON = '工程文件已损坏，无法打开：不是有效的 JSON。';
const NOT_PROJECT = '这不是 1-2-Player 工程文件。';
const TOO_NEW = '工程文件版本过新，请升级 1-2-Player 后再打开。';

function codedError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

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

/** 相对化可重建的缓存路径；baseDir 外无法随工程携带则删除。 */
function relativizeOrDrop(obj, key, baseDir) {
  if (!obj || typeof obj[key] !== 'string' || !obj[key]) return;
  const rel = asRelative(obj[key], baseDir);
  if (rel) obj[key] = rel;
  else delete obj[key];
}

function stripRuntime(project, baseDir) {
  const clone = JSON.parse(JSON.stringify(project || {}));
  for (const source of clone.sources || []) {
    if (source.path) source.path = asRelative(source.path, baseDir) || source.path;
    relativizeOrDrop(source, 'proxyPath', baseDir);
    relativizeOrDrop(source, 'thumbPath', baseDir);
    relativizeOrDrop(source, 'waveformPath', baseDir);
    delete source.url;
    delete source.proxyUrl;
    delete source.thumbUrl;
    delete source.waveformUrl;
    for (const asset of source.assets || []) {
      if (asset.path) asset.path = asRelative(asset.path, baseDir) || asset.path;
      relativizeOrDrop(asset, 'proxyPath', baseDir);
      relativizeOrDrop(asset, 'thumbPath', baseDir);
      delete asset.originalUrl;
      delete asset.proxyUrl;
      delete asset.thumbUrl;
    }
  }
  return clone;
}

function buildProjectFilePayload(project, baseDir, now) {
  const migrated = migrateProject(project);
  const savedAt = now instanceof Date ? now.toISOString() : typeof now === 'string' ? now : new Date().toISOString();
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    savedAt,
    project: stripRuntime(migrated, baseDir),
  };
}

/**
 * 解析 .ptproj 文本。校验矩阵见 ADR-0007 §2.2：根是前置预检，project 是迁移权威。
 * 抛出带 code（PROJECT_INVALID / PROJECT_TOO_NEW）与中文可行动说明的 Error。
 */
function parseProjectFileText(text) {
  if (text == null || typeof text !== 'string' || !text.trim()) {
    throw codedError('PROJECT_INVALID', INVALID_JSON);
  }
  let payload;
  try {
    payload = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw codedError('PROJECT_INVALID', INVALID_JSON);
  }
  if (!isPlainObject(payload)) throw codedError('PROJECT_INVALID', '工程文件已损坏，无法打开：根内容不是对象。');
  if (payload.format !== FORMAT) throw codedError('PROJECT_INVALID', NOT_PROJECT);
  const rawProject = payload.project;
  const rootSchemaValue = payload.schemaVersion;
  if (
    typeof rootSchemaValue === 'number' &&
    Number.isInteger(rootSchemaValue) &&
    rootSchemaValue > PROJECT_SCHEMA_VERSION
  ) {
    throw codedError('PROJECT_TOO_NEW', TOO_NEW);
  }
  if (
    isPlainObject(rawProject) &&
    typeof rawProject.schemaVersion === 'number' &&
    Number.isInteger(rawProject.schemaVersion) &&
    rawProject.schemaVersion > PROJECT_SCHEMA_VERSION
  ) {
    throw codedError('PROJECT_TOO_NEW', TOO_NEW);
  }
  const formatVersion = payload.formatVersion;
  if (typeof formatVersion !== 'number' || !Number.isInteger(formatVersion) || formatVersion < 1) {
    throw codedError('PROJECT_INVALID', '工程文件已损坏，无法打开：formatVersion 无效。');
  }
  if (formatVersion > FORMAT_VERSION) throw codedError('PROJECT_TOO_NEW', TOO_NEW);
  if (!isPlainObject(rawProject)) throw codedError('PROJECT_INVALID', '工程文件已损坏，无法打开：缺少工程数据。');
  if (rootSchemaValue !== undefined) {
    if (typeof rootSchemaValue !== 'number' || !Number.isInteger(rootSchemaValue) || rootSchemaValue < 1) {
      throw codedError('PROJECT_INVALID', '工程文件已损坏，无法打开：版本标记无效。');
    }
  }
  let fromVersion;
  try {
    fromVersion = projectSchemaVersion(rawProject);
  } catch {
    throw codedError('PROJECT_INVALID', '工程文件已损坏，无法打开：版本标记无效。');
  }
  if (fromVersion > PROJECT_SCHEMA_VERSION) throw codedError('PROJECT_TOO_NEW', TOO_NEW);
  if (rootSchemaValue !== undefined && rootSchemaValue !== fromVersion) {
    throw codedError('PROJECT_INVALID', '工程文件已损坏，无法打开：版本标记不一致。');
  }
  let project;
  try {
    project = migrateProject(rawProject);
  } catch (error) {
    const code = error && error.code === 'PROJECT_TOO_NEW' ? 'PROJECT_TOO_NEW' : 'PROJECT_INVALID';
    throw codedError(code, code === 'PROJECT_TOO_NEW' ? TOO_NEW : '工程文件已损坏，无法打开：工程数据无效。');
  }
  return {
    project,
    fromVersion,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    migrated: fromVersion < PROJECT_SCHEMA_VERSION,
  };
}

function sessionRejected(reason, message) {
  return { rejected: true, reason, message };
}

/**
 * 解析会话缓存数据（旧信封 version:1 / 无版本 / 新信封 version:2）。损坏或过新时不覆盖原文件。
 */
function parseSessionData(data, baseDir) {
  if (!isPlainObject(data)) {
    return sessionRejected('invalid', '上次会话已损坏，未恢复（原文件已保留）。');
  }
  const rootVersion = data.version === undefined ? 1 : data.version;
  if (typeof rootVersion !== 'number' || !Number.isInteger(rootVersion) || rootVersion < 1) {
    return sessionRejected('invalid', '上次会话已损坏，未恢复（原文件已保留）。');
  }
  if (rootVersion > 2) return sessionRejected('too-new', '上次会话来自更新版本，未恢复（原文件已保留）。');
  const rawProject = data.project;
  if (!isPlainObject(rawProject)) {
    return sessionRejected('invalid', '上次会话已损坏，未恢复（原文件已保留）。');
  }
  const projectSchema = rawProject.schemaVersion;
  if (typeof projectSchema === 'number' && Number.isInteger(projectSchema) && projectSchema > PROJECT_SCHEMA_VERSION) {
    return sessionRejected('too-new', '上次会话来自更新版本，未恢复（原文件已保留）。');
  }
  if (rootVersion === 2 && projectSchema !== PROJECT_SCHEMA_VERSION) {
    return sessionRejected('invalid', '上次会话已损坏，未恢复（原文件已保留）。');
  }
  let fromVersion;
  try {
    fromVersion = projectSchemaVersion(rawProject);
  } catch {
    return sessionRejected('invalid', '上次会话已损坏，未恢复（原文件已保留）。');
  }
  if (fromVersion > PROJECT_SCHEMA_VERSION) {
    return sessionRejected('too-new', '上次会话来自更新版本，未恢复（原文件已保留）。');
  }
  if (rootVersion === 2 && fromVersion !== PROJECT_SCHEMA_VERSION) {
    return sessionRejected('invalid', '上次会话已损坏，未恢复（原文件已保留）。');
  }
  let project;
  try {
    project = stripRuntime(migrateProject(rawProject), baseDir);
  } catch {
    return sessionRejected('invalid', '上次会话已损坏，未恢复（原文件已保留）。');
  }
  const savedAt = Number.isFinite(Number(data.savedAt)) ? Number(data.savedAt) : 0;
  return { savedAt, project, schemaVersion: PROJECT_SCHEMA_VERSION, migrated: fromVersion < PROJECT_SCHEMA_VERSION };
}

function prepareSessionProject(project, baseDir) {
  return stripRuntime(migrateProject(project), baseDir);
}

/**
 * 探测可重建的派生缓存（B6）：只读 exists，不创建目录。候选根顺序与 cache.candidateRoots 一致。
 * 图片返回 { assets: [{ assetId, proxyPath?, thumbPath? }] }（只含命中）；视频返回 { proxyPath?, thumbPath? }。
 */
function probeCachedDerived(source, roots, exists) {
  const canExists = typeof exists === 'function' ? exists : fs.existsSync;
  const list = Array.isArray(roots) ? roots : [];
  if (source.type === 'images') {
    const assets = Array.isArray(source.assets) ? source.assets : [];
    const found = new Map();
    for (const root of list) {
      const base = path.join(root, source.id);
      for (const asset of assets) {
        if (!asset || !asset.id) continue;
        let entry = found.get(asset.id);
        if (!entry) {
          entry = { assetId: asset.id };
          found.set(asset.id, entry);
        }
        if (!entry.proxyPath) {
          const webp = path.join(base, 'proxy', asset.id + '.webp');
          const png = path.join(base, 'proxy', asset.id + '.png');
          if (canExists(webp)) entry.proxyPath = webp;
          else if (canExists(png)) entry.proxyPath = png;
        }
        if (!entry.thumbPath) {
          const webp = path.join(base, 'thumb', asset.id + '.webp');
          const png = path.join(base, 'thumb', asset.id + '.png');
          if (canExists(webp)) entry.thumbPath = webp;
          else if (canExists(png)) entry.thumbPath = png;
        }
      }
    }
    return { assets: [...found.values()].filter((entry) => entry.proxyPath || entry.thumbPath) };
  }
  if (source.type === 'video') {
    const result = {};
    for (const root of list) {
      const base = path.join(root, 'videos-' + source.id);
      if (!result.proxyPath && canExists(path.join(base, 'proxy.mp4'))) result.proxyPath = path.join(base, 'proxy.mp4');
      if (!result.thumbPath && canExists(path.join(base, 'thumb.webp')))
        result.thumbPath = path.join(base, 'thumb.webp');
    }
    return result;
  }
  return {};
}

module.exports = {
  FORMAT,
  FORMAT_VERSION,
  EXTENSION,
  asRelative,
  asAbsolute,
  stripRuntime,
  buildProjectFilePayload,
  parseProjectFileText,
  parseSessionData,
  prepareSessionProject,
  probeCachedDerived,
};
