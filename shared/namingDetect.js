(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PTNamingDetect = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SEPARATOR = /[._\-\s]/;
  var SEP_CLASS = '[._\\- ]';

  function baseOf(name) {
    var i = name.lastIndexOf('.');
    return i >= 0 ? name.slice(0, i) : name;
  }

  function digitRuns(text) {
    var runs = [];
    var re = /\d+/g;
    var match;
    while ((match = re.exec(text))) {
      runs.push({ start: match.index, end: match.index + match[0].length, text: match[0] });
    }
    return runs;
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function collect(files, segmentIndex) {
    var entries = [];
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var name = file && file.name ? String(file.name) : String(file || '');
      var base = baseOf(name);
      var runs = digitRuns(base);
      var index = runs.length - 1 - (segmentIndex || 0);
      if (index < 0) continue;
      var run = runs[index];
      var before = run.start > 0 ? base.charAt(run.start - 1) : '';
      var sep = before && SEPARATOR.test(before) ? before : '';
      var prefix = sep ? base.slice(0, run.start - 1) : base.slice(0, run.start);
      entries.push({
        name: name,
        base: base,
        prefix: prefix,
        separator: sep,
        frameText: run.text,
        frameNumber: parseInt(run.text, 10),
      });
    }
    return entries;
  }

  function segmentsOf(base) {
    var runs = digitRuns(base);
    var out = [];
    for (var i = runs.length - 1; i >= 0; i--) {
      var run = runs[i];
      var before = run.start > 0 ? base.charAt(run.start - 1) : '';
      var sep = before && SEPARATOR.test(before) ? before : '';
      out.push({
        indexFromEnd: runs.length - 1 - i,
        text: run.text,
        prefix: sep ? base.slice(0, run.start - 1) : base.slice(0, run.start),
      });
    }
    return out;
  }

  function groupByPrefix(entries) {
    var map = new Map();
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!map.has(entry.prefix)) map.set(entry.prefix, { prefix: entry.prefix, entries: [] });
      map.get(entry.prefix).entries.push(entry);
    }
    var groups = [];
    map.forEach(function (group) {
      group.entries.sort(function (a, b) {
        return a.frameNumber - b.frameNumber;
      });
      groups.push(group);
    });
    groups.sort(function (a, b) {
      return (
        b.entries.length - a.entries.length ||
        (a.prefix === '' ? 1 : 0) - (b.prefix === '' ? 1 : 0) ||
        a.prefix.localeCompare(b.prefix, 'zh-CN')
      );
    });
    return groups;
  }

  function matchesRule(entries, candidate) {
    var regex;
    try {
      regex = new RegExp(candidate.regex);
    } catch (err) {
      return false;
    }
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var match = regex.exec(entry.base);
      if (!match) return false;
      if (String(match[candidate.prefixGroup]) !== entry.prefix) return false;
      if (String(match[candidate.frameGroup]) !== entry.frameText) return false;
    }
    return true;
  }

  function withSeparator(regex, prefixGroup, frameGroup) {
    return { regex: regex, prefixGroup: prefixGroup, frameGroup: frameGroup };
  }

  function buildCandidates(entries, segmentIndex) {
    var candidates = [];
    var first = entries[0];
    var uniformSeparator = entries.every(function (entry) {
      return entry.separator === first.separator;
    });
    if (segmentIndex === 0) {
      candidates.push(withSeparator('^(.*?)' + SEP_CLASS + '(\\d+)$', 1, 2));
      candidates.push(withSeparator('^(.*?)(\\d+)$', 1, 2));
      if (uniformSeparator) {
        candidates.push(
          withSeparator('^(' + escapeRegExp(first.prefix) + ')' + escapeRegExp(first.separator) + '(\\d+)$', 1, 2),
        );
      }
    } else if (segmentIndex === 1) {
      candidates.push(withSeparator('^(.*?)[._\\- ]?(\\d+)[._\\- ]\\d+$', 1, 2));
      candidates.push(withSeparator('^(.*?)' + SEP_CLASS + '(\\d+)' + SEP_CLASS + '\\d+$', 1, 2));
      var uniformTrailing = entries.every(function (entry) {
        var runs = digitRuns(entry.base);
        var last = runs[runs.length - 1];
        var before = last.start > 0 ? entry.base.charAt(last.start - 1) : '';
        return entry.separator !== '' && before !== '' && SEPARATOR.test(before);
      });
      if (uniformSeparator && uniformTrailing) {
        var tail = digitRuns(first.base);
        var lastRun = tail[tail.length - 1];
        var trailingSep = first.base.charAt(lastRun.start - 1);
        candidates.push(
          withSeparator(
            '^(' +
              escapeRegExp(first.prefix) +
              ')' +
              escapeRegExp(first.separator) +
              '(\\d+)' +
              escapeRegExp(trailingSep) +
              '\\d+$',
            1,
            2,
          ),
        );
      }
    } else {
      // 任意中间数字段：前缀是字面量，后面允许还有数字段；校验会用捕获组回放确认。
      candidates.push(
        withSeparator(
          '^(' + escapeRegExp(first.prefix) + ')' + escapeRegExp(first.separator) + '(\\d+)(?:' + SEP_CLASS + '.*)?$',
          1,
          2,
        ),
      );
      candidates.push(withSeparator('^(.*?)' + SEP_CLASS + '(\\d+)(?:' + SEP_CLASS + '.*)?$', 1, 2));
    }
    return candidates;
  }

  function build(files, segmentIndex, chosen) {
    var total = files.length;
    var mode = segmentIndex === 0 ? 'last' : segmentIndex === 1 ? 'secondLast' : 'run';
    if (!chosen) {
      return {
        available: false,
        mode: mode,
        segmentIndex: segmentIndex,
        prefix: '',
        sampleFrameText: '',
        firstFrame: 0,
        lastFrame: 0,
        count: 0,
        matched: 0,
        uniqueFrames: 0,
        total: total,
        regex: '^(.*?)(\\d+)$',
        prefixGroup: 1,
        frameGroup: 2,
        secondLastAvailable: false,
        segments: [],
        groups: [],
      };
    }
    var entries = chosen.entries;
    var candidates = buildCandidates(entries, segmentIndex);
    var rule = null;
    for (var i = 0; i < candidates.length; i++) {
      if (matchesRule(entries, candidates[i])) {
        rule = candidates[i];
        break;
      }
    }
    var first = entries[0];
    var last = entries[entries.length - 1];
    var unique = new Set();
    for (var j = 0; j < entries.length; j++) unique.add(entries[j].frameText);
    return {
      available: true,
      mode: mode,
      segmentIndex: segmentIndex,
      prefix: chosen.prefix,
      sampleFrameText: first.frameText,
      firstFrame: first.frameNumber,
      lastFrame: last.frameNumber,
      count: entries.length,
      matched: entries.length,
      uniqueFrames: unique.size,
      total: total,
      regex: rule ? rule.regex : '^(.*?)(\\d+)$',
      prefixGroup: rule ? rule.prefixGroup : 1,
      frameGroup: rule ? rule.frameGroup : 2,
      secondLastAvailable: false,
      segments: segmentsOf(first.base),
      groups: [],
    };
  }

  function detect(files, mode) {
    var input = Array.isArray(files) ? files : [];
    var segmentIndex =
      typeof mode === 'number' && isFinite(mode) ? Math.max(0, Math.floor(mode)) : mode === 'secondLast' ? 1 : 0;
    var entries = collect(input, segmentIndex);
    var groups = groupByPrefix(entries);
    var detection = build(input, segmentIndex, groups[0] || null);
    detection.groups = groups.map(function (group) {
      return {
        prefix: group.prefix,
        count: group.entries.length,
        firstFrame: group.entries[0].frameNumber,
        lastFrame: group.entries[group.entries.length - 1].frameNumber,
      };
    });
    detection.secondLastAvailable = collect(input, 1).length > 0;
    return detection;
  }

  return {
    detect: detect,
    digitRuns: digitRuns,
    baseOf: baseOf,
  };
});
