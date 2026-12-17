/* 时间线刻度显示：纯帧数 / 秒+帧（律表式，如 1s+12f）/ SMPTE 时间码。渲染层与单测共用，不依赖 Node/Electron。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Timecode = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MODES = { frames: true, timecode: true, secondsFrames: true };

  /** 非法/旧值回退纯帧数；'secondsFrames' 为 T9 新增的秒+帧律表标注。 */
  function normalizeTimeDisplay(value) {
    return typeof value === 'string' && MODES[value] ? value : 'frames';
  }

  function frameOf(value) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) return 0;
    return Math.floor(n);
  }

  function fpsOf(fps, integer) {
    var n = Number(fps);
    if (!isFinite(n) || n <= 0) n = 24;
    return integer ? Math.max(1, Math.round(n)) : n;
  }

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  /** 纯帧数：0f、24f。 */
  function formatFrames(frame) {
    return frameOf(frame) + 'f';
  }

  /** 秒+帧（律表）：每秒按四舍五入后的整数帧率切分；如 24fps 下 36 → 1s+12f。 */
  function formatSecondsFrames(frame, fps) {
    var f = frameOf(frame);
    var rate = fpsOf(fps, true);
    var seconds = Math.floor(f / rate);
    var rest = f - seconds * rate;
    return seconds + 's+' + pad2(rest) + 'f';
  }

  /** SMPTE 时:分:秒:帧，保持既有行为（小数帧率沿用原除数与四舍五入余帧）。 */
  function formatSmpte(frame, fps) {
    var f = frameOf(frame);
    var rate = fpsOf(fps, false);
    var seconds = Math.floor(f / rate);
    var hh = Math.floor(seconds / 3600);
    var mm = Math.floor(seconds / 60) % 60;
    var ss = seconds % 60;
    var ff = Math.round(f % rate);
    if (ff >= Math.round(rate)) ff = 0;
    return pad2(hh) + ':' + pad2(mm) + ':' + pad2(ss) + ':' + pad2(ff);
  }

  /** 刻度/标注提示统一入口；未知模式按纯帧数。 */
  function formatRulerLabel(frame, fps, mode) {
    var m = normalizeTimeDisplay(mode);
    if (m === 'timecode') return formatSmpte(frame, fps);
    if (m === 'secondsFrames') return formatSecondsFrames(frame, fps);
    return formatFrames(frame);
  }

  // T9 走查：旧步长表缺 3/4/6/8/15/20/30/40/60…，半屏适配 120 帧（zoom≈4.87）时 tickStep 会跳到 240，整条刻度只剩 0。
  // 改为“标签步长取达到最小标签间距的最小候选；次刻度取能整除它的最大候选且达到最小次刻度间距”。
  var RULER_STEPS = [
    1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 16, 20, 24, 30, 32, 40, 48, 60, 80, 96, 120, 160, 240, 320, 480, 640, 960, 1280,
    1920, 3840, 7680, 15360, 30000,
  ];
  function pickRulerSteps(zoom, minorPx, labelPx) {
    var z = Number(zoom);
    if (!isFinite(z) || z <= 0) z = 1;
    var mp = Number(minorPx) > 0 ? Number(minorPx) : 10;
    var lp = Number(labelPx) > 0 ? Number(labelPx) : 56;
    var tickStep = RULER_STEPS[RULER_STEPS.length - 1];
    for (var i = 0; i < RULER_STEPS.length; i += 1) {
      if (RULER_STEPS[i] * z >= lp) {
        tickStep = RULER_STEPS[i];
        break;
      }
    }
    var minorStep = tickStep;
    for (var j = 0; j < RULER_STEPS.length; j += 1) {
      var step = RULER_STEPS[j];
      if (step >= tickStep) break;
      if (tickStep % step === 0 && step * z >= mp) minorStep = step;
    }
    return { minorStep: minorStep, tickStep: tickStep };
  }

  return {
    normalizeTimeDisplay: normalizeTimeDisplay,
    formatFrames: formatFrames,
    formatSecondsFrames: formatSecondsFrames,
    formatSmpte: formatSmpte,
    formatRulerLabel: formatRulerLabel,
    pickRulerSteps: pickRulerSteps,
  };
});
