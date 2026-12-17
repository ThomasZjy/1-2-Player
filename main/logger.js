'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const MAX_LOG_BYTES = 8 * 1024 * 1024;
const MAX_FIELD = 200000;

function logPath() {
  return path.join(app.getPath('userData'), 'logs', 'error.log');
}

function ensureDir() {
  fs.mkdirSync(path.dirname(logPath()), { recursive: true });
}

function rotateIfNeeded() {
  try {
    const stat = fs.statSync(logPath());
    if (stat.size > MAX_LOG_BYTES) {
      fs.renameSync(logPath(), logPath() + '.1');
    }
  } catch {}
}

function truncate(value) {
  const text = String(value == null ? '' : value);
  return text.length > MAX_FIELD ? text.slice(0, MAX_FIELD) + '\n…（已截断）' : text;
}

function append(level, operation, message, extra) {
  try {
    ensureDir();
    rotateIfNeeded();
    const record = {
      time: new Date().toISOString(),
      level,
      operation,
      message: truncate(message),
      ...extra,
    };
    fs.appendFileSync(logPath(), JSON.stringify(record) + '\n', 'utf8');
    return record;
  } catch {
    return null;
  }
}

function warn(operation, extra) {
  return append('warn', operation, extra && extra.message ? extra.message : '', extra || {});
}

function info(operation, extra) {
  return append('info', operation, extra && extra.message ? extra.message : '', extra || {});
}

function logError(operation, err, context) {
  const error = err || {};
  const details = {
    operation,
    message: truncate(error.message || String(error)),
    code: error.code || null,
    stack: truncate(error.stack || ''),
    stderr: truncate(error.stderr || ''),
    args: error.args || null,
    context: context
      ? JSON.parse(
          JSON.stringify(context, (_key, value) => {
            if (typeof value === 'string' && value.length > 4000) return value.slice(0, 4000) + '…';
            return value;
          }),
        )
      : null,
    system: {
      userData: app.getPath('userData'),
      desktop: app.getPath('desktop'),
      videos: app.getPath('videos'),
      os: typeof process.getSystemVersion === 'function' ? process.getSystemVersion() : process.version,
    },
    logPath: logPath(),
  };
  append('error', operation, details.message, details);
  return details;
}

function tail(maxBytes = 120000) {
  try {
    const stat = fs.statSync(logPath());
    const start = Math.max(0, stat.size - maxBytes);
    const fd = fs.openSync(logPath(), 'r');
    const length = stat.size - start;
    const buffer = Buffer.alloc(length);
    fs.readSync(fd, buffer, 0, length, start);
    fs.closeSync(fd);
    return { path: logPath(), text: buffer.toString('utf8'), truncated: start > 0 };
  } catch {
    return { path: logPath(), text: '', truncated: false };
  }
}

function open() {
  try {
    ensureDir();
    const { shell } = require('electron');
    shell.showItemInFolder(logPath());
  } catch {}
}

module.exports = { logPath, info, warn, error: logError, tail, open };
