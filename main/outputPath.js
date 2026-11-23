'use strict';

// 输出路径必须带目标容器扩展名：FFmpeg 靠扩展名选择 muxer，
// 缺扩展名（或扩展名与容器不符）会报 "Unable to choose an output format"
// 并以 -22 (EINVAL) 退出。这里把用户填的路径规范成「容器扩展名正确」的形式。

const path = require('node:path');

function outputExtension(format) {
  return '.' + format;
}

function normalizeOutput(file, format) {
  const ext = outputExtension(format);
  const target = String(file || '').trim();
  if (!target) return target;
  const current = path.extname(target);
  if (!current) return target + ext;
  if (current.toLowerCase() === ext) return target;
  return target.slice(0, target.length - current.length) + ext;
}

module.exports = { outputExtension, normalizeOutput };
