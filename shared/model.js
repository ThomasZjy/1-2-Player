(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PTModel = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SUPPORTED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'tga', 'tif', 'tiff', 'bmp', 'webp', 'exr', 'dpx'];

  var NAMING_RULES = [
    {
      id: 'letter-number',
      label: '字母 + 数字（A0001 / LO00141）',
      regex: '^([A-Za-z]+)[-_]?(\\d+)$',
      prefixGroup: 1,
      frameGroup: 2,
    },
    {
      id: 'number',
      label: '纯数字（0001）',
      regex: '^(\\d+)$',
      prefixGroup: 0,
      frameGroup: 1,
    },
    {
      id: 'any-prefix-number',
      label: '任意前缀 + 数字（shot_A0001）',
      regex: '^(.*?)[-_]?(\\d+)$',
      prefixGroup: 1,
      frameGroup: 2,
    },
  ];

  function extOf(name) {
    var i = name.lastIndexOf('.');
    return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
  }

  function baseOf(name) {
    var i = name.lastIndexOf('.');
    return i >= 0 ? name.slice(0, i) : name;
  }

  function parseWithRule(file, rule) {
    var pattern;
    try {
      pattern = new RegExp(rule.regex, 'i');
    } catch (e) {
      return { matched: false, error: '正则表达式无效：' + e.message };
    }
    var base = baseOf(file.name);
    var match = pattern.exec(base);
    if (!match) return { matched: false };
    var frameGroup = Number(rule.frameGroup);
    var prefixGroup = Number(rule.prefixGroup) || 0;
    var frameText = match[frameGroup];
    if (frameText === undefined || !/^\d+$/.test(String(frameText))) {
      return { matched: false, error: '帧号捕获组不是数字' };
    }
    var frameNumber = parseInt(frameText, 10);
    var prefix = prefixGroup > 0 && match[prefixGroup] != null ? String(match[prefixGroup]) : '';
    return {
      matched: true,
      file: file,
      prefix: prefix,
      frameNumber: frameNumber,
      frameText: String(frameText),
    };
  }

  function analyzeFiles(files, rule) {
    var parsed = [];
    var unmatched = [];
    var errors = [];
    for (var i = 0; i < files.length; i++) {
      var item = parseWithRule(files[i], rule);
      if (item.matched) parsed.push(item);
      else {
        unmatched.push(files[i]);
        if (item.error) errors.push(item.error);
      }
    }

    var byPrefix = new Map();
    for (var j = 0; j < parsed.length; j++) {
      var p = parsed[j];
      if (!byPrefix.has(p.prefix)) {
        byPrefix.set(p.prefix, { prefix: p.prefix, entries: [] });
      }
      byPrefix.get(p.prefix).entries.push(p);
    }

    var groups = [];
    byPrefix.forEach(function (g) {
      g.entries.sort(function (a, b) {
        return a.frameNumber - b.frameNumber || a.file.name.localeCompare(b.file.name, 'zh-CN');
      });
      var frames = new Map();
      var duplicates = [];
      for (var k = 0; k < g.entries.length; k++) {
        var e = g.entries[k];
        if (frames.has(e.frameNumber)) duplicates.push(e.frameNumber);
        else frames.set(e.frameNumber, e);
      }
      var numbers = g.entries.map(function (x) {
        return x.frameNumber;
      });
      var firstFrame = numbers.length ? Math.min.apply(null, numbers) : 0;
      var lastFrame = numbers.length ? Math.max.apply(null, numbers) : 0;
      var span = lastFrame - firstFrame + 1;
      var missingFrames = [];
      var missingCount = 0;
      if (span > 0 && span <= 200000) {
        for (var f = firstFrame; f <= lastFrame; f++) {
          if (!frames.has(f)) {
            missingCount++;
            if (missingFrames.length < 2000) missingFrames.push(f);
          }
        }
      }
      groups.push({
        prefix: g.prefix,
        entries: g.entries,
        files: g.entries.map(function (x) {
          return x.file;
        }),
        count: g.entries.length,
        firstFrame: firstFrame,
        lastFrame: lastFrame,
        span: span,
        missingFrames: missingFrames,
        missingCount: missingCount,
        duplicates: duplicates,
        tooLarge: span > 200000,
      });
    });

    groups.sort(function (a, b) {
      return b.count - a.count || String(a.prefix).localeCompare(String(b.prefix), 'zh-CN');
    });

    var warnings = [];
    if (unmatched.length) warnings.push('有 ' + unmatched.length + ' 个文件不符合当前命名规则');
    if (errors.length) warnings.push(errors[0]);
    for (var n = 0; n < groups.length; n++) {
      if (groups[n].duplicates.length) {
        warnings.push(
          '层 ' + (groups[n].prefix || '（无前缀）') + ' 有重复帧号：' + groups[n].duplicates.slice(0, 10).join(', '),
        );
      }
      if (groups[n].missingCount) {
        warnings.push('层 ' + (groups[n].prefix || '（无前缀）') + ' 有 ' + groups[n].missingCount + ' 个缺帧');
      }
      if (groups[n].tooLarge) {
        warnings.push('层 ' + (groups[n].prefix || '（无前缀）') + ' 的帧号跨度过大，无法作为序列导入');
      }
    }

    return { groups: groups, unmatched: unmatched, warnings: warnings, rule: rule };
  }

  function findGroup(groups, prefix) {
    for (var i = 0; i < groups.length; i++) {
      if (String(groups[i].prefix) === String(prefix)) return groups[i];
    }
    return null;
  }

  function parseFps(value) {
    if (typeof value === 'number' && isFinite(value) && value > 0) {
      return { num: value, den: 1, value: value, arg: String(value) };
    }
    var text = String(value == null ? '24' : value).trim();
    var known = {
      23.976: [24000, 1001],
      23.98: [24000, 1001],
      29.97: [30000, 1001],
      59.94: [60000, 1001],
    };
    if (known[text]) {
      var k = known[text];
      return { num: k[0], den: k[1], value: k[0] / k[1], arg: k[0] + '/' + k[1] };
    }
    var m = /^(\d+)(?:\/(\d+))?$/.exec(text);
    if (m) {
      var num = parseInt(m[1], 10);
      var den = m[2] ? parseInt(m[2], 10) : 1;
      if (num > 0 && den > 0) {
        return { num: num, den: den, value: num / den, arg: den === 1 ? String(num) : num + '/' + den };
      }
    }
    var f = parseFloat(text);
    if (isFinite(f) && f > 0) return { num: f, den: 1, value: f, arg: String(f) };
    return { num: 24, den: 1, value: 24, arg: '24' };
  }

  function buildTimeline(sequence, holds) {
    holds = holds || {};
    var defaultHold = Math.max(1, parseInt(sequence.defaultHold || 1, 10) || 1);
    var assetByFrame = new Map();
    (sequence.assets || []).forEach(function (asset) {
      assetByFrame.set(Number(asset.frameNumber), asset);
    });
    var slots = [];
    var frameToSlot = [];
    var total = 0;
    for (var f = Number(sequence.firstFrame); f <= Number(sequence.lastFrame); f++) {
      var asset = assetByFrame.get(f) || null;
      var hold = asset ? Math.max(1, parseInt(holds[asset.id] || defaultHold, 10) || defaultHold) : defaultHold;
      var slot = {
        index: slots.length,
        frameNumber: f,
        assetId: asset ? asset.id : null,
        asset: asset,
        missing: !asset,
        hold: hold,
        start: total,
        end: total + hold,
      };
      for (var i = 0; i < hold; i++) frameToSlot.push(slot.index);
      total += hold;
      slots.push(slot);
    }
    var imageSlots = slots.filter(function (s) {
      return !s.missing;
    });

    function slotAt(frame) {
      if (!total) return null;
      var f = Math.max(0, Math.min(total - 1, Math.floor(frame)));
      return slots[frameToSlot[f]];
    }
    function nextImageStart(frame) {
      for (var i = 0; i < imageSlots.length; i++) {
        if (imageSlots[i].start > frame) return imageSlots[i].start;
      }
      return null;
    }
    function prevImageStart(frame) {
      var best = null;
      for (var i = 0; i < imageSlots.length; i++) {
        if (imageSlots[i].start < frame) best = imageSlots[i].start;
        else break;
      }
      return best;
    }
    function nearestPreviousAsset(frame) {
      if (!total) return null;
      var idx = frameToSlot[Math.max(0, Math.min(total - 1, Math.floor(frame)))];
      for (var i = idx - 1; i >= 0; i--) {
        if (!slots[i].missing) return slots[i];
      }
      return null;
    }
    function assetStartFrame(assetId) {
      for (var i = 0; i < slots.length; i++) {
        if (slots[i].assetId === assetId) return slots[i].start;
      }
      return null;
    }
    return {
      sequence: sequence,
      slots: slots,
      imageSlots: imageSlots,
      totalFrames: total,
      frameToSlot: frameToSlot,
      slotAt: slotAt,
      nextImageStart: nextImageStart,
      prevImageStart: prevImageStart,
      nearestPreviousAsset: nearestPreviousAsset,
      assetStartFrame: assetStartFrame,
    };
  }

  function resolveRange(mode, timeline, options) {
    options = options || {};
    var total = timeline.totalFrames;
    if (!total) return { error: '时间线为空' };
    if (mode === 'all') return { start: 0, end: total, total: total };
    if (mode === 'loop') {
      if (!options.loop || options.loop.in == null || options.loop.out == null) {
        return { error: '还没有设置循环入点/出点' };
      }
      var a = Math.max(0, Math.min(total, Number(options.loop.in) - 1));
      var b = Math.max(0, Math.min(total, Number(options.loop.out)));
      if (b <= a) return { error: '循环区间无效' };
      return { start: a, end: b, total: b - a };
    }
    if (mode === 'selection') {
      var selected = options.selection;
      if (!selected || !selected.size) return { error: '还没有选中图片' };
      var starts = [];
      var ends = [];
      for (var i = 0; i < timeline.slots.length; i++) {
        var s = timeline.slots[i];
        if (s.assetId && selected.has(s.assetId)) {
          starts.push(s.start);
          ends.push(s.end);
        }
      }
      if (!starts.length) return { error: '选中的图片不在当前时间线中' };
      var start = Math.min.apply(null, starts);
      var end = Math.max.apply(null, ends);
      return { start: start, end: end, total: end - start };
    }
    return { error: '未知的导出范围' };
  }

  function buildExportPlan(timeline, range) {
    var frames = [];
    for (var f = range.start; f < range.end; f++) {
      var slot = timeline.slotAt(f);
      frames.push({
        timelineFrame: f + 1,
        slot: slot,
        asset: slot.asset,
        missing: slot.missing,
      });
    }
    return frames;
  }

  function summarize(sequence, timeline) {
    var missing = 0;
    for (var i = 0; i < timeline.slots.length; i++) if (timeline.slots[i].missing) missing++;
    return {
      sourceFrames: timeline.slots.length,
      missingFrames: missing,
      images: timeline.imageSlots.length,
      totalFrames: timeline.totalFrames,
    };
  }

  function escapeConcatPath(filePath) {
    return String(filePath).replace(/\\/g, '/').replace(/'/g, "'\\''");
  }

  function formatFrame(n) {
    return String(n).padStart(4, '0');
  }

  return {
    SUPPORTED_EXTENSIONS: SUPPORTED_EXTENSIONS,
    NAMING_RULES: NAMING_RULES,
    extOf: extOf,
    baseOf: baseOf,
    parseWithRule: parseWithRule,
    analyzeFiles: analyzeFiles,
    findGroup: findGroup,
    parseFps: parseFps,
    buildTimeline: buildTimeline,
    resolveRange: resolveRange,
    buildExportPlan: buildExportPlan,
    summarize: summarize,
    escapeConcatPath: escapeConcatPath,
    formatFrame: formatFrame,
  };
});
