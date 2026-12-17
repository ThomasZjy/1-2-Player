/* 律表 / 曝光表 CSV 解析：渲染层、主进程与单元测试共用。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ExposureCsv = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function parseLine(line) {
    var cells = [];
    var value = '';
    var quoted = false;
    for (var i = 0; i < line.length; i += 1) {
      var ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          value += '"';
          i += 1;
        } else if (ch === '"') quoted = false;
        else value += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') {
        cells.push(value.trim());
        value = '';
      } else value += ch;
    }
    cells.push(value.trim());
    return cells;
  }

  function findColumn(cells, patterns) {
    for (var i = 0; i < cells.length; i += 1) {
      var text = String(cells[i] || '').toLowerCase();
      for (var j = 0; j < patterns.length; j += 1) if (patterns[j].test(text)) return i;
    }
    return -1;
  }

  function parse(text) {
    var source = String(text == null ? '' : text).replace(/^\ufeff/, '');
    var lines = source.split(/\r?\n/).filter(function (line) {
      return line.trim() !== '' && line.trim().charAt(0) !== '#';
    });
    if (!lines.length) return { rows: [], skipped: 0, header: false };
    var first = parseLine(lines[0]);
    var hasHeader = first.some(function (cell) {
      return /帧|frame|hold|持续|exposure|一拍/i.test(String(cell));
    });
    var frameCol = 0;
    var holdCol = first.length > 1 ? 1 : -1;
    var noteCol = -1;
    if (hasHeader) {
      frameCol = findColumn(first, [/帧/, /frame/i, /^no\.?$/i, /编号/]);
      holdCol = findColumn(first, [/持续/, /hold/i, /exposure/i, /一拍/, /帧数/]);
      noteCol = findColumn(first, [/备注/, /note/i, /说明/]);
      if (frameCol < 0) frameCol = 0;
      if (holdCol < 0) holdCol = first.length > 1 ? 1 : -1;
    }
    var body = hasHeader ? lines.slice(1) : lines;
    var map = Object.create(null);
    var skipped = 0;
    body.forEach(function (line) {
      var cells = parseLine(line);
      var frame = Number(cells[frameCol]);
      if (!Number.isFinite(frame) || frame < 0) {
        skipped += 1;
        return;
      }
      var hold = holdCol >= 0 ? Number(cells[holdCol]) : 1;
      if (!Number.isFinite(hold)) {
        skipped += 1;
        return;
      }
      var key = Math.round(frame);
      map[key] = {
        frame: key,
        hold: Math.max(1, Math.min(999, Math.round(hold))),
        note: noteCol >= 0 ? String(cells[noteCol] || '') : '',
      };
    });
    var rows = Object.keys(map)
      .map(function (key) {
        return map[key];
      })
      .sort(function (a, b) {
        return a.frame - b.frame;
      });
    return { rows: rows, skipped: skipped, header: hasHeader };
  }

  return { parse: parse, parseLine: parseLine };
});
