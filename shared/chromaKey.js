/* 超级键（色键抠像）：纯函数，主进程/渲染层/单测共用，不依赖 Node/Electron/DOM。
 * 色度键：按归一化 RGB 色度坐标与键色的欧氏距离决定透明；软边用 smoothstep；溢色抑制按键色主通道回压。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChromaKey = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var GREEN = '#00B140';
  var BLUE = '#0047BB';
  var DEFAULTS = { enabled: true, color: GREEN, tolerance: 44, softness: 14, spill: 60 };

  function clamp(value, min, max, fallback) {
    var n = Number(value);
    if (!isFinite(n)) return fallback;
    return n < min ? min : n > max ? max : n;
  }

  function parseHexColor(input) {
    if (typeof input !== 'string') return null;
    var m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(input.trim());
    if (!m) return null;
    var hex = m[1];
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) };
  }

  function normalizeHexColor(input, fallback) {
    var parsed = parseHexColor(input);
    if (!parsed) return fallback || GREEN;
    var to = function (n) {
      var s = n.toString(16).toUpperCase();
      return s.length < 2 ? '0' + s : s;
    };
    return '#' + to(parsed.r) + to(parsed.g) + to(parsed.b);
  }

  /** 旧工程缺字段/非法值回退默认；非对象返回 null。 */
  function normalizeChromaKey(value) {
    if (!value || typeof value !== 'object') return null;
    return {
      enabled: value.enabled !== false,
      color: normalizeHexColor(value.color, GREEN),
      tolerance: clamp(value.tolerance, 0, 100, DEFAULTS.tolerance),
      softness: clamp(value.softness, 0, 100, DEFAULTS.softness),
      spill: clamp(value.spill, 0, 100, DEFAULTS.spill),
    };
  }

  /** 生成一份完整的新设置（不改入参）；默认启用。 */
  function defaultChromaKey(overrides) {
    var merged = {
      enabled: true,
      color: GREEN,
      tolerance: DEFAULTS.tolerance,
      softness: DEFAULTS.softness,
      spill: DEFAULTS.spill,
    };
    if (overrides && typeof overrides === 'object') {
      for (var k in merged)
        if (Object.prototype.hasOwnProperty.call(overrides, k) && overrides[k] !== undefined) merged[k] = overrides[k];
    }
    var out = normalizeChromaKey(merged);
    return out || { enabled: true, color: GREEN, tolerance: 44, softness: 14, spill: 60 };
  }

  /** 键色灰/近灰（色度向量模过小）无法稳定抠像，返回 null。 */
  function keyColorInfo(settings) {
    var s = normalizeChromaKey(settings);
    if (!s) return null;
    var c = parseHexColor(s.color);
    if (!c) return null;
    var sum = c.r + c.g + c.b;
    if (sum < 24) return null;
    var kr = c.r / sum,
      kg = c.g / sum,
      kb = c.b / sum;
    var kLen = Math.sqrt(kr * kr + kg * kg + kb * kb);
    // 灰键的色度坐标接近 (1/3,1/3,1/3)，向量模约 0.577；留出余量拒绝近灰。
    if (kLen < 0.6) return null;
    var t0 = 0.05 + (s.tolerance / 100) * 0.8;
    var t1 = Math.min(1.5, t0 + (s.softness / 100) * 0.55);
    var channel = c.g >= c.r && c.g >= c.b ? 1 : c.r >= c.g && c.r >= c.b ? 0 : 2;
    return {
      settings: s,
      r: c.r,
      g: c.g,
      b: c.b,
      kr: kr,
      kg: kg,
      kb: kb,
      t0: t0,
      t1: t1,
      channel: channel,
      spill: s.spill / 100,
    };
  }

  /**
   * 就地处理 RGBA 像素（Uint8ClampedArray）：键色附近 alpha 归零，软边按 smoothstep 过渡，保留像素做溢色抑制。
   * 返回统计 { total, keyed, partial, spillPixels, skipped, t0, t1 }。
   */
  function applyChromaKey(data, settings) {
    var info = keyColorInfo(settings);
    var stats = { total: 0, keyed: 0, partial: 0, spillPixels: 0, skipped: false, t0: 0, t1: 0 };
    if (!data || typeof data.length !== 'number') {
      stats.skipped = true;
      return stats;
    }
    if (!info) {
      stats.skipped = true;
      stats.total = Math.floor(data.length / 4);
      return stats;
    }
    var s = info.settings;
    if (!s.enabled) {
      stats.skipped = true;
      stats.total = Math.floor(data.length / 4);
      return stats;
    }
    var kr = info.kr,
      kg = info.kg,
      kb = info.kb;
    var t0 = info.t0,
      t1 = info.t1,
      band = Math.max(1e-6, t1 - t0);
    var t0sq = t0 * t0,
      t1sq = t1 * t1;
    var spill = info.spill,
      channel = info.channel;
    stats.t0 = t0;
    stats.t1 = t1;
    var n = data.length - 3;
    for (var i = 0; i < n; i += 4) {
      stats.total++;
      var a = data[i + 3];
      if (a === 0) continue;
      var r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      var sum = r + g + b;
      if (sum >= 8) {
        var inv = 1 / sum;
        var dr = r * inv - kr,
          dg = g * inv - kg,
          db = b * inv - kb;
        var d2 = dr * dr + dg * dg + db * db;
        if (d2 <= t0sq) {
          if (a > 2) {
            stats.keyed++;
            data[i + 3] = 0;
          }
        } else if (d2 < t1sq) {
          var t = (Math.sqrt(d2) - t0) / band;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          var fac = t * t * (3 - 2 * t);
          var na = Math.round(a * fac);
          if (na < a) {
            data[i + 3] = na;
            if (na < a * 0.5) stats.keyed++;
            else stats.partial++;
          }
        }
      }
      if (spill > 0) {
        var c = channel === 0 ? r : channel === 1 ? g : b;
        var m = channel === 0 ? (g > b ? g : b) : channel === 1 ? (r > b ? r : b) : r > g ? r : g;
        var excess = c - m;
        if (excess > 0) {
          var nc = c - excess * spill;
          data[i + channel] = nc;
          stats.spillPixels++;
        }
      }
    }
    return stats;
  }

  return {
    GREEN_COLOR: GREEN,
    BLUE_COLOR: BLUE,
    DEFAULT_CHROMA_KEY: DEFAULTS,
    normalizeHexColor: normalizeHexColor,
    normalizeChromaKey: normalizeChromaKey,
    defaultChromaKey: defaultChromaKey,
    parseHexColor: parseHexColor,
    keyColorInfo: keyColorInfo,
    applyChromaKey: applyChromaKey,
  };
});
