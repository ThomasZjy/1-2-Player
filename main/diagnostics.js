'use strict';

/**
 * 诊断包：把定位问题所需的最小信息打成一个 zip，用户发给开发者即可复现。
 * 不包含任何素材、画面、缩略图；日志/设置/摘要/清单中的本机路径递归脱敏（ADR-0007 §5）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const {
  sanitize,
  sanitizeDeep,
  sanitizeLogText,
  buildProjectSummary,
  buildDiagnosticsReadme,
  DIAGNOSTICS_UI_NOTE,
} = require('../shared/diagnostics.js');

const zip = require('./zip');

let ffmpeg = null;
try {
  ffmpeg = require('./ffmpeg');
} catch {
  ffmpeg = null;
}

const MAX_LOG_BYTES = 512 * 1024;

function readText(file, limit) {
  try {
    const stat = fs.statSync(file);
    let text;
    if (limit && stat.size > limit) {
      const fd = fs.openSync(file, 'r');
      const buffer = Buffer.alloc(limit);
      fs.readSync(fd, buffer, 0, limit, Math.max(0, stat.size - limit));
      fs.closeSync(fd);
      text = buffer.toString('utf8');
      const firstBreak = text.indexOf('\n');
      if (firstBreak >= 0) text = text.slice(firstBreak + 1);
    } else {
      text = fs.readFileSync(file, 'utf8');
    }
    return text;
  } catch {
    return null;
  }
}

function buildInfo() {
  const candidates = [
    path.join(path.dirname(process.execPath), 'BUILD_INFO.txt'),
    path.join(__dirname, '..', 'BUILD_INFO.txt'),
  ];
  for (const file of candidates) {
    const text = readText(file, 64 * 1024);
    if (text) return { path: file, text: text.trim() };
  }
  return null;
}

async function gpuInfo() {
  try {
    const basic = await Promise.race([
      app.getGPUInfo('basic'),
      new Promise((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (!basic) return null;
    const devices = (basic.gpuDevice || []).map((device) => ({
      vendor: device.vendorId,
      device: device.deviceId,
      active: device.active,
    }));
    return { devices, auxAttributes: basic.auxAttributes || null };
  } catch (error) {
    return { error: error.message };
  }
}

async function buildManifest(payload) {
  const info = buildInfo();
  const manifest = {
    generatedAt: new Date().toISOString(),
    app: {
      version: app.getVersion(),
      projectSchemaVersion: 2,
      packaged: app.isPackaged,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      build: info ? info.text : null,
    },
    privacy: { localOnly: true, uploaded: false, includesMedia: false },
    system: {
      platform: process.platform,
      osVersion: typeof process.getSystemVersion === 'function' ? process.getSystemVersion() : os.release(),
      arch: process.arch,
      cpu: (os.cpus()[0] || {}).model || '',
      cores: os.cpus().length,
      memoryGB: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      freeMemoryGB: Math.round((os.freemem() / 1024 ** 3) * 10) / 10,
      locale: app.getLocale(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    userData: '<路径>',
    display: payload?.display || null,
    gpu: await gpuInfo(),
    ffmpeg: null,
  };
  if (ffmpeg) {
    try {
      manifest.ffmpeg = {
        version: await ffmpeg.version().catch(() => null),
        capabilities: await ffmpeg.capabilities().catch(() => null),
        nvenc: await ffmpeg.nvencAvailable().catch(() => null),
      };
    } catch (error) {
      manifest.ffmpeg = { error: error.message };
    }
  }
  // 清单里也可能含绝对路径（build 文本、GPU 辅助属性、ffmpeg 错误等）：整个清单递归脱敏。
  return sanitizeDeep(manifest);
}

function recentLogs(userData) {
  const logDir = path.join(userData, 'logs');
  const out = {};
  let names = [];
  try {
    names = fs.readdirSync(logDir).filter((name) => /\.log$/i.test(name));
  } catch {
    names = [];
  }
  for (const name of names.slice(0, 8)) {
    const text = readText(path.join(logDir, name), MAX_LOG_BYTES);
    if (text) out[name] = sanitizeLogText(text);
  }
  if (!out['error.log']) {
    const fallback = readText(path.join(userData, 'error.log'), MAX_LOG_BYTES);
    if (fallback) out['error.log'] = sanitizeLogText(fallback);
  }
  return out;
}

function readSettings(userData) {
  const candidates = [path.join(userData, 'settings.json')];
  for (const file of candidates) {
    const text = readText(file, 512 * 1024);
    if (text) {
      try {
        return JSON.parse(text);
      } catch {
        return { parseError: true, raw: sanitize(text).slice(0, 20000) };
      }
    }
  }
  return null;
}

function stamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

/**
 * @param {{ project?: unknown, projectSummary?: unknown, display?: unknown }} payload
 * @returns {Promise<{ path: string, bytes: number }>}
 */
async function create(payload = {}) {
  const userData = app.getPath('userData');
  const manifest = await buildManifest(payload);
  const logs = recentLogs(userData);
  const settings = readSettings(userData);
  const summary =
    payload.projectSummary !== undefined
      ? payload.projectSummary
      : payload.project !== undefined
        ? buildProjectSummary(payload.project)
        : null;

  const entries = [];
  entries.push({
    name: 'README.txt',
    data: buildDiagnosticsReadme({ generatedAt: manifest.generatedAt, version: manifest.app.version }),
  });
  entries.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
  for (const [name, text] of Object.entries(logs)) {
    entries.push({ name: `logs/${name}`, data: text });
  }
  if (settings) {
    entries.push({ name: 'settings.json', data: JSON.stringify(sanitizeDeep(settings), null, 2) });
  }
  if (summary) {
    entries.push({ name: 'project.json', data: JSON.stringify(sanitizeDeep(summary), null, 2) });
  }

  const buffer = zip.createZip(entries);
  const dir = path.join(userData, 'diagnostics');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `反馈-${stamp()}.zip`);
  fs.writeFileSync(file, buffer);
  return { path: file, bytes: buffer.length };
}

module.exports = {
  create,
  sanitize,
  sanitizeDeep,
  sanitizeLogText,
  buildProjectSummary,
  buildDiagnosticsReadme,
  DIAGNOSTICS_UI_NOTE,
};
