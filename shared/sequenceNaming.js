/* 序列帧导出命名/落盘规划：主进程、渲染层和单测共用，不依赖 Node/Electron。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SequenceNaming = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MEDIA_EXT =
    /\.(png|jpe?g|tiff?|exr|dpx|tga|bmp|webp|gif|psd|mp4|mov|m4v|webm|mkv|avi|wav|mp3|aac|flac|fbx|obj|abc)$/i;
  var FORMATS = {
    png: { ext: 'png', label: 'PNG' },
    exr: { ext: 'exr', label: 'EXR' },
    tiff: { ext: 'tif', label: 'TIFF' },
  };

  function pad(value, width) {
    var text = String(value);
    while (text.length < width) text = '0' + text;
    return text;
  }

  function normalizeSequenceNaming(value) {
    if (value === 'maya' || value === 'legacy' || value === 'original') return value;
    // 旧版默认值 numbered：用户没有主动选过命名方式，升级后按新的 Maya 兼容默认值处理。
    if (value === 'numbered') return 'maya';
    return 'maya';
  }

  /** 素材名 → 安全的序列 base：去媒体扩展名（可选去尾随帧号）、非法字符换下划线、去首尾点/下划线、限长 80。 */
  function safeSequenceBase(name, options) {
    var opts = options || {};
    var value = String(name == null ? '' : name);
    try {
      value = value.normalize('NFC');
    } catch (err) {
      /* 老运行时没有 normalize 时保持原样 */
    }
    value = value.trim().replace(MEDIA_EXT, '');
    if (opts.stripFrameSuffix) value = value.replace(/[._\-\s]\d{3,}$/, '');
    value = value.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^[_.]+|[_.]+$/g, '');
    value = value.slice(0, 80).replace(/[_.]+$/g, '');
    if (!value || value === '.' || value === '..') value = '';
    return value || opts.fallback || 'frame';
  }

  function formatInfo(format) {
    return FORMATS[format] || FORMATS.png;
  }

  /** 目标字母数；格式不合法时回退 png。 */
  function sequenceExtension(format) {
    return formatInfo(format).ext;
  }

  /**
   * 生成序列帧文件名列表（不含目录）。
   * maya:     <base>.0001.<ext>（点号 + 至少4位，Maya 可识别）
   * legacy:   frame_000001.<ext>（1.2.5 及更早的默认值）
   * original: 沿用最上层素材名（旧行为：同名/滞帧追加 _002；不保证连续，只为兼容旧工程）
   */
  function buildSequenceFilenames(options) {
    var opts = options || {};
    var count = Math.max(0, Math.floor(Number(opts.count) || 0));
    var ext = sequenceExtension(opts.format);
    var mode = normalizeSequenceNaming(opts.mode);
    var names = [];
    var i;
    if (mode === 'legacy') {
      for (i = 0; i < count; i += 1) names.push('frame_' + pad(i + 1, 6) + '.' + ext);
      return names;
    }
    if (mode === 'original') {
      var used = Object.create(null);
      var originals = Array.isArray(opts.originalNames) ? opts.originalNames : [];
      for (i = 0; i < count; i += 1) {
        var raw = originals[i] == null ? '' : String(originals[i]);
        if (!raw.trim()) {
          names.push('frame_' + pad(i + 1, 6) + '.' + ext);
          continue;
        }
        var base = safeSequenceBase(raw, { fallback: 'frame_' + pad(i + 1, 6) });
        var seen = used[base] || 0;
        used[base] = seen + 1;
        names.push(seen ? base + '_' + pad(seen + 1, 3) + '.' + ext : base + '.' + ext);
      }
      return names;
    }
    var seqBase = safeSequenceBase(opts.base, { fallback: 'frame' });
    for (i = 0; i < count; i += 1) names.push(seqBase + '.' + pad(i + 1, 4) + '.' + ext);
    return names;
  }

  /** 需要“新建子文件夹”时的文件夹名：PNG_工程名_时间戳。 */
  function sequenceFolderName(options) {
    var opts = options || {};
    var label = formatInfo(opts.format).label;
    var project =
      String(opts.projectName == null ? '' : opts.projectName)
        .trim()
        .replace(/[\\/:*?"<>|\s]+/g, '_')
        .replace(/^[_.]+|[_.]+$/g, '')
        .slice(0, 80) || 'sequence';
    var stamp = String(opts.stamp == null ? '' : opts.stamp).replace(/[^0-9A-Za-z_-]/g, '') || '0';
    return label + '_' + project + '_' + stamp;
  }

  /** frame_map.csv 全文（﻿ BOM + CRLF）：输出文件,时间线帧；时间线帧从 1 开始。 */
  function buildSequenceManifest(names) {
    var list = Array.isArray(names) ? names : [];
    var rows = ['输出文件,时间线帧'];
    for (var i = 0; i < list.length; i += 1) rows.push(String(list[i] || '') + ',' + (i + 1));
    return '\ufeff' + rows.join('\r\n') + '\r\n';
  }

  return {
    normalizeSequenceNaming: normalizeSequenceNaming,
    safeSequenceBase: safeSequenceBase,
    sequenceExtension: sequenceExtension,
    buildSequenceFilenames: buildSequenceFilenames,
    sequenceFolderName: sequenceFolderName,
    buildSequenceManifest: buildSequenceManifest,
  };
});
