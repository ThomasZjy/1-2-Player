'use strict';

// P4-3 S2 兼容入口：25 个公开出口由 5 个域模块重组，顺序与 main.js 调用面保持不变。
// 新增/移动导出请同步 tests/p1Split.test.js。

const imports = require('./p1/imports');
const session = require('./p1/session');
const frameExport = require('./p1/frameExport');
const streamExport = require('./p1/streamExport');
const directExport = require('./p1/directExport');

module.exports = {
  VIDEO_EXTENSIONS: imports.VIDEO_EXTENSIONS,
  commitImages: imports.commitImages,
  sourceFromSequence: imports.sourceFromSequence,
  importVideo: imports.importVideo,
  importSingleImage: imports.importSingleImage,
  separateAudio: imports.separateAudio,
  importAudio: imports.importAudio,
  waveform: imports.waveform,
  saveSession: session.saveSession,
  loadSession: session.loadSession,
  clearSession: session.clearSession,
  wasSessionActive: session.wasSessionActive,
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
  rehydrateProject: session.rehydrateProject,
  restoreImageProxies: session.restoreImageProxies,
};
