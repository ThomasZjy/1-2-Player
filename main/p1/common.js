'use strict';

// P4-3 S2：导入/会话/导出共用的路径、命名、可写探测与广播工具（从 main/p1.js 拆出；不对外导出）。

const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');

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

module.exports = {
  normalizeFsPath,
  safeName,
  assertWritableTarget,
  notify,
};
