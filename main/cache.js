'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

/** 候选缓存根（B6）：只列路径、不创建目录；root() 在其上探测可写目录。 */
function candidateRoots() {
  const userData = app.getPath('userData');
  return [
    path.join(userData, 'cache'),
    path.join(userData, 'cache-alt'),
    path.join(app.getPath('temp'), '1-2-Player-cache'),
  ];
}

function root() {
  const candidates = candidateRoots();
  for (const candidate of candidates) {
    try {
      fs.mkdirSync(candidate, { recursive: true });
      const probe = path.join(candidate, `.probe-dir-${process.pid}-${Date.now()}`);
      fs.mkdirSync(probe);
      fs.rmdirSync(probe);
      return candidate;
    } catch {}
  }
  return candidates[0];
}

function ensure(sequenceId) {
  const dir = sequenceId ? path.join(root(), sequenceId) : root();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sequenceDir(sequenceId) {
  return ensure(sequenceId);
}

function dirSize(dir) {
  let total = 0;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(full);
    else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {}
    }
  }
  return total;
}

function cleanup(maxBytes) {
  const base = root();
  if (!fs.existsSync(base)) return 0;
  const limit = Math.max(64 * 1024 * 1024, Number(maxBytes) || 4096 * 1024 * 1024);
  const dirs = [];
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(base, entry.name);
    dirs.push({ path: full, size: dirSize(full), mtime: fs.statSync(full).mtimeMs });
  }
  let total = dirs.reduce((sum, d) => sum + d.size, 0);
  dirs.sort((a, b) => a.mtime - b.mtime);
  for (const dir of dirs) {
    if (total <= limit) break;
    try {
      fs.rmSync(dir.path, { recursive: true, force: true });
      total -= dir.size;
    } catch {}
  }
  return total;
}

function removeSequence(sequenceId) {
  try {
    fs.rmSync(path.join(root(), sequenceId), { recursive: true, force: true });
  } catch {}
}

module.exports = { candidateRoots, root, ensure, sequenceDir, cleanup, removeSequence, dirSize };
