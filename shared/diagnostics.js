/* 诊断包纯函数（P3b/T23，ADR-0007 §5）：脱敏、日志、工程摘要与 README；不依赖 Electron/React，可 Node 单测。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Diagnostics = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PLACEHOLDER = '<路径>';
  var TRAILING = /[.,;:。，；：]+$/;

  var DIAGNOSTICS_UI_NOTE =
    '生成一个 zip：版本与系统信息、最近日志、脱敏设置与工程摘要（含素材文件名、sourceId 与片段元数据，不含素材画面）；仅保存在本机，不上传；路径已脱敏。出问题时请把它连同「做了什么 / 期望 / 实际」一起发给开发者。';

  function redact(match) {
    var trailing = match.match(TRAILING);
    if (trailing && match.length > trailing[0].length) return PLACEHOLDER + trailing[0];
    return PLACEHOLDER;
  }

  function isAbsolutePathString(value) {
    if (!value) return false;
    if (/^(?:[A-Za-z]:[\\/]|\\\\[^\\/\s]+[\\/]|file:\/\/\/?)/.test(value)) return true;
    return /^\/(?:home|Users|root|Volumes|private|var|tmp|mnt|opt)\//.test(value);
  }

  function sanitizeText(input) {
    var text = String(input);
    // file:/// URL（整段路径替换，不保留用户名/目录）
    text = text.replace(/file:\/\/\/?[^\r\n"'<>|]+/gi, redact);
    // UNC（含 JSON 转义的双反斜杠/四反斜杠）
    text = text.replace(/(?:\\{4}|\\{2})[A-Za-z0-9._$-]+\\[^\r\n"'<>|*?,;，；。、)\]]+/g, redact);
    // Windows 盘符路径（含空格、正/反斜杠、JSON 转义双反斜杠）；前面不能是字母数字，避免误伤 https://
    text = text.replace(/(?<![A-Za-z0-9])[A-Za-z]:(?:\\{1,2}|\/)[^\r\n"'<>|*?,;，；。、)\]]+/g, redact);
    // POSIX 绝对路径：仅在开头或分隔符后匹配，不误伤相对路径（assets/home/x 等）和 URL 主机
    text = text.replace(
      /(^|[\s"'([=:,])((?:\/(?:home|Users|root|Volumes|private\/var|private\/tmp|var\/folders|tmp|mnt|opt))\/[^\r\n"'<>|*?,;，；。、)\]]+)/gm,
      function (_match, prefix, path) {
        return prefix + redact(path);
      },
    );
    if (isAbsolutePathString(text)) return PLACEHOLDER;
    return text;
  }

  function sanitizeDeep(value) {
    if (typeof value === 'string') {
      if (isAbsolutePathString(value)) return PLACEHOLDER;
      return sanitizeText(value);
    }
    if (Array.isArray(value)) return value.map(sanitizeDeep);
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (key) {
        out[key] = sanitizeDeep(value[key]);
      });
      return out;
    }
    return value;
  }

  /** JSON 文本优先结构化脱敏；否则按文本正则脱敏。 */
  function sanitize(value) {
    var text = String(value);
    try {
      var parsed = JSON.parse(text);
      return JSON.stringify(sanitizeDeep(parsed));
    } catch (_error) {
      return sanitizeText(text);
    }
  }

  /** 逐行 JSONL：可解析行结构化脱敏后重新序列化；不可解析行文本脱敏。 */
  function sanitizeLogText(text) {
    return String(text)
      .split(/\r?\n/)
      .map(function (line) {
        if (!line.trim()) return line;
        try {
          return JSON.stringify(sanitizeDeep(JSON.parse(line)));
        } catch (_error) {
          return sanitizeText(line);
        }
      })
      .join('\n');
  }

  function numeric(value) {
    return typeof value === 'number' && isFinite(value) ? value : 0;
  }

  function maxClipEnd(clips) {
    var max = 0;
    for (var i = 0; i < clips.length; i += 1) {
      var clip = clips[i] || {};
      var end = numeric(clip.start) + numeric(clip.duration);
      if (end > max) max = end;
    }
    return max;
  }

  /**
   * 工程摘要（App Ctrl+Shift+D 与设置对话框共用）。口径：
   * - durationSeconds 仅顶层 tracks 的最大 end（在 200 条截断前计算全量；不含嵌套序列/审片序列）。
   * - sequencesMaxDurationSeconds 为各嵌套序列 tracks 的最大 end；无嵌套序列时为 0。
   * - reviewSequenceMaxDurationSeconds 仅在存在 reviewSequence 时按原始段估算（未校验片段有效性/复合格数量；无则 null）。
   * - 不含任何路径、URL 或素材二进制；仅保留素材文件名（name）与 sourceId。
   */
  function buildProjectSummary(project) {
    var p = project || {};
    var tracks = Array.isArray(p.tracks) ? p.tracks : [];
    var allClips = [];
    tracks.forEach(function (track) {
      if (track && Array.isArray(track.clips)) allClips = allClips.concat(track.clips);
    });
    var sources = Array.isArray(p.sources) ? p.sources : [];
    var sequences = Array.isArray(p.sequences) ? p.sequences : [];
    var sequenceSummaries = sequences.map(function (sequence) {
      var seqTracks = sequence && Array.isArray(sequence.tracks) ? sequence.tracks : [];
      var seqClips = 0;
      seqTracks.forEach(function (track) {
        if (track && Array.isArray(track.clips)) seqClips += track.clips.length;
      });
      return { trackCount: seqTracks.length, clipCount: seqClips };
    });
    var sequencesMaxEnd = 0;
    sequences.forEach(function (sequence) {
      var seqTracks = sequence && Array.isArray(sequence.tracks) ? sequence.tracks : [];
      seqTracks.forEach(function (track) {
        if (track && Array.isArray(track.clips)) {
          var end = maxClipEnd(track.clips);
          if (end > sequencesMaxEnd) sequencesMaxEnd = end;
        }
      });
    });
    var review = Array.isArray(p.reviewSequence) ? p.reviewSequence : [];
    var reviewMax = null;
    if (review.length) {
      reviewMax = 0;
      review.forEach(function (segment) {
        if (!segment) return;
        if (segment.composite && Array.isArray(segment.composite.cells) && segment.composite.cells.length) {
          var longest = 0;
          segment.composite.cells.forEach(function (cell) {
            var length = Math.max(1, numeric(cell && cell.out) - numeric(cell && cell.in));
            if (length > longest) longest = length;
          });
          reviewMax += longest;
        } else {
          reviewMax += Math.max(1, numeric(segment.out) - numeric(segment.in));
        }
      });
    }
    return {
      schemaVersion: typeof p.schemaVersion === 'number' ? p.schemaVersion : 1,
      name: typeof p.name === 'string' ? p.name : '',
      fps: p.fps === undefined || p.fps === null ? '' : String(p.fps),
      fpsValue: numeric(p.fpsValue),
      width: numeric(p.width),
      height: numeric(p.height),
      trackCount: tracks.length,
      tracks: tracks.map(function (track) {
        return {
          type: track && track.type === 'audio' ? 'audio' : 'video',
          clipCount: track && Array.isArray(track.clips) ? track.clips.length : 0,
        };
      }),
      clipCount: allClips.length,
      clips: allClips.slice(0, 200).map(function (clip) {
        return {
          type: clip && clip.type,
          sourceId: clip && clip.sourceId,
          start: numeric(clip && clip.start),
          duration: numeric(clip && clip.duration),
          inFrame: numeric(clip && clip.inFrame),
        };
      }),
      sources: sources.slice(0, 200).map(function (source) {
        return {
          type: source && source.type,
          id: source && source.id,
          name: source && source.name,
        };
      }),
      annotationCount: Array.isArray(p.annotations) ? p.annotations.length : 0,
      markerCount: Array.isArray(p.markers) ? p.markers.length : 0,
      sequenceCount: sequences.length,
      sequences: sequenceSummaries,
      reviewSequenceCount: review.length,
      durationSeconds: maxClipEnd(allClips),
      sequencesMaxDurationSeconds: sequencesMaxEnd,
      reviewSequenceMaxDurationSeconds: reviewMax,
    };
  }

  function buildDiagnosticsReadme(options) {
    var opts = options || {};
    return [
      '1-2-Player 诊断包',
      '=================',
      '',
      '这个压缩包只包含：版本与系统信息（manifest.json）、最近日志（logs/）、脱敏设置副本（settings.json）与当前工程摘要（project.json）。',
      '诊断包仅在本机生成，不上传；不包含任何素材文件、画面截图或缩略图。',
      '',
      '隐私说明：',
      '- 日志、设置与工程摘要中的本机路径（含含空格路径、正/反斜杠、POSIX、UNC 与 JSON 转义）已替换为 <路径>。',
      '- 工程摘要仍保留素材文件名（sources[].name 等）、sourceId 与片段/轨道元数据（类型、起止帧、时长、计数等）；这些不是素材内容，但可能透露工程结构，请只发给可信的开发者。',
      '- 时间戳与 http(s) URL 主机等非路径信息保持不变。',
      '',
      '如何反馈：',
      '请把整个 zip 发给开发者，并附上一句「你做了什么、期望什么、实际发生了什么」。',
      '',
      '生成时间：' + (opts.generatedAt || ''),
      '版本：' + (opts.version || ''),
      '',
    ].join('\r\n');
  }

  return {
    PLACEHOLDER: PLACEHOLDER,
    DIAGNOSTICS_UI_NOTE: DIAGNOSTICS_UI_NOTE,
    sanitize: sanitize,
    sanitizeDeep: sanitizeDeep,
    sanitizeLogText: sanitizeLogText,
    buildProjectSummary: buildProjectSummary,
    buildDiagnosticsReadme: buildDiagnosticsReadme,
  };
});
