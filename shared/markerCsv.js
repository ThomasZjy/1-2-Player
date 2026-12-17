/* 标注表 CSV 生成：主进程与单元测试共用。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MarkerCsv = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function escapeCell(value) {
    var text = value == null ? '' : String(value);
    if (/[",\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function timecode(frame, fps) {
    var rate = Math.max(1, Math.round(Number(fps) || 24));
    var total = Math.max(0, Math.round(Number(frame) || 0));
    var frames = total % rate;
    var seconds = Math.floor(total / rate);
    var s = seconds % 60;
    var m = Math.floor(seconds / 60) % 60;
    var h = Math.floor(seconds / 3600);
    var pad = function (n) {
      return (n < 10 ? '0' : '') + n;
    };
    return pad(h) + ':' + pad(m) + ':' + pad(s) + ':' + pad(frames);
  }

  function build(rows, fps) {
    var list = Array.isArray(rows) ? rows.slice() : [];
    list.sort(function (a, b) {
      return Number(a.frame) - Number(b.frame);
    });
    var lines = ['序号,帧,时间码,备注'];
    list.forEach(function (marker, index) {
      lines.push(
        [
          index + 1,
          Math.max(0, Math.round(Number(marker.frame) || 0)),
          timecode(marker.frame, fps),
          escapeCell(marker.note || ''),
        ].join(','),
      );
    });
    return '\ufeff' + lines.join('\r\n') + '\r\n';
  }

  return { build: build, timecode: timecode, escapeCell: escapeCell };
});
