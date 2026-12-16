'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const DEFAULTS = {
  version: 1,
  import: {
    defaultHold: 2,
    singleImageHold: 48,
    fps: '24',
    recursive: false,
    customRegex: '^([A-Za-z]+)[-_]?(\\d+)$',
    customFrameGroup: 2,
    customPrefixGroup: 1,
  },
  playback: {
    prefetchFrames: 12,
    checkerboard: true,
    missingMode: 'previous',
    seekStepSeconds: 1,
    doubleClickSeekSeconds: 5,
  },
  keyframes: {
    opacity: true,
    scale: true,
    x: true,
    y: true,
    rotation: true,
  },
  language: 'zh-CN',
  shortcuts: {
    playPause: 'Space',
    framePrev: 'ArrowLeft',
    frameNext: 'ArrowRight',
    secondPrev: 'Shift+ArrowLeft',
    secondNext: 'Shift+ArrowRight',
    jumpStart: 'Home',
    jumpEnd: 'End',
    reverse: 'J',
    forward: 'L',
    pause: 'K',
    mute: 'M',
    keyframe: 'S',
    split: 'B',
    deleteClip: 'Delete',
    viewport1: '1',
    viewport2: '2',
    viewport4: '4',
  },
  performance: {
    memoryCacheMB: 512,
    showStats: false,
    diskCacheMB: 4096,
    proxyMode: 'auto',
    proxyMaxEdge: 1920,
    proxyQuality: 82,
  },
  export: {
    lastDir: '',
    movCrf: 18,
    movPreset: 'medium',
    pipeline: 'auto',
    background: '#000000',
    // 序列帧默认命名（PNG/EXR/TIFF）：maya=素材名.0001.ext（Maya 可识别）；legacy=frame_000001.ext；original=保留原图名。
    pngNaming: 'maya',
    sequenceLayout: 'direct',
    sequenceCsv: false,
    codec: 'h264',
    proresProfile: 'hq',
    burnIn: 'none',
    includeAnnotations: true,
  },
  annotation: {
    duration: 1,
  },
  maya: {
    enabled: false,
    host: '127.0.0.1',
    port: 17890,
    offset: 0,
    autoReconnect: true,
    bidirectional: true,
    bridgePort: 17891,
  },
  ui: {
    alwaysOnTop: false,
    lastImportDir: '',
    scale: 1,
    theme: 'orbit',
    timeDisplay: 'frames',
    preset: 'standard',
    // 阶段 4 配置收敛：布局量值也进设置，预设与设置共用同一来源。
    timelineHeight: 0,
    timelineManual: false,
    trackHeight: 0,
  },
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function mergeDefaults(target, defaults) {
  const out = clone(defaults);
  if (!target || typeof target !== 'object') return out;
  for (const key of Object.keys(target)) {
    if (target[key] && typeof target[key] === 'object' && !Array.isArray(target[key]) && out[key] && typeof out[key] === 'object') {
      out[key] = mergeDefaults(target[key], out[key]);
    } else if (key in out) {
      out[key] = target[key];
    }
  }
  return out;
}

/** 旧版 pngNaming='numbered' 存的是 frame_000001（现 legacy）；新默认 maya 用点号给 Maya。保存/读取时统一归一，避免旧值落回未知分支。 */
function normalizeExport(settings) {
  if (!settings || !settings.export) return settings;
  if (settings.export.pngNaming !== 'maya' && settings.export.pngNaming !== 'legacy' && settings.export.pngNaming !== 'original') {
    settings.export.pngNaming = 'maya';
  }
  if (settings.export.sequenceLayout !== 'subfolder') settings.export.sequenceLayout = 'direct';
  settings.export.sequenceCsv = settings.export.sequenceCsv === true;
  return settings;
}

let cached = null;

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function load() {
  if (cached) return cached;
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    cached = normalizeExport(mergeDefaults(JSON.parse(raw), DEFAULTS));
  } catch {
    cached = normalizeExport(clone(DEFAULTS));
  }
  return cached;
}

function save(next) {
  cached = normalizeExport(mergeDefaults(next, DEFAULTS));
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  const tmp = settingsPath() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cached, null, 2), 'utf8');
  fs.renameSync(tmp, settingsPath());
  return cached;
}

function get() {
  return clone(load());
}

function update(patch) {
  const current = load();
  const next = mergeDefaults(patch, current);
  return save(next);
}

module.exports = { DEFAULTS, get, update, save, settingsPath };
