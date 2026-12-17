'use strict';
const assert = require('node:assert');
const T = require('../shared/timecode');
function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    throw err;
  }
}
test('模式归一：旧值与非法值回退 frames，新增 secondsFrames 保留', () => {
  assert.equal(T.normalizeTimeDisplay('frames'), 'frames');
  assert.equal(T.normalizeTimeDisplay('timecode'), 'timecode');
  assert.equal(T.normalizeTimeDisplay('secondsFrames'), 'secondsFrames');
  assert.equal(T.normalizeTimeDisplay(undefined), 'frames');
  assert.equal(T.normalizeTimeDisplay('bogus'), 'frames');
});
test('秒+帧：24fps 下 36f=1s+12f，整秒无余帧，单位数补零', () => {
  assert.equal(T.formatSecondsFrames(0, 24), '0s+00f');
  assert.equal(T.formatSecondsFrames(1, 24), '0s+01f');
  assert.equal(T.formatSecondsFrames(23, 24), '0s+23f');
  assert.equal(T.formatSecondsFrames(24, 24), '1s+00f');
  assert.equal(T.formatSecondsFrames(36, 24), '1s+12f');
  assert.equal(T.formatSecondsFrames(47, 24), '1s+23f');
  assert.equal(T.formatSecondsFrames(48, 24), '2s+00f');
  assert.equal(T.formatSecondsFrames(24 * 3600 + 13, 24), '3600s+13f');
});
test('秒+帧：25/30fps 与小数帧率按四舍五入整数帧率切分；非法输入归零/24fps', () => {
  assert.equal(T.formatSecondsFrames(30, 25), '1s+05f');
  assert.equal(T.formatSecondsFrames(60, 30), '2s+00f');
  assert.equal(T.formatSecondsFrames(24, 23.976), '1s+00f');
  assert.equal(T.formatSecondsFrames(36, 29.97), '1s+06f');
  assert.equal(T.formatSecondsFrames(-5, 24), '0s+00f');
  assert.equal(T.formatSecondsFrames(NaN, 24), '0s+00f');
  assert.equal(T.formatSecondsFrames(36, 0), '1s+12f');
});
test('SMPTE 时间码保持原行为（含小数帧率与 25fps）', () => {
  assert.equal(T.formatSmpte(0, 24), '00:00:00:00');
  assert.equal(T.formatSmpte(24, 24), '00:00:01:00');
  assert.equal(T.formatSmpte(36, 24), '00:00:01:12');
  assert.equal(T.formatSmpte(30, 25), '00:00:01:05');
  assert.equal(T.formatSmpte(25 * 3600 + 25 * 61 + 3, 25), '01:01:01:03');
  assert.equal(T.formatSmpte(23, 23.976), '00:00:00:23');
  assert.equal(T.formatSmpte(24, 23.976), '00:00:01:00');
});
test('formatRulerLabel 按模式分派；纯帧数与未知值回退 f 后缀', () => {
  assert.equal(T.formatRulerLabel(36, 24, 'frames'), '36f');
  assert.equal(T.formatRulerLabel(36, 24, 'secondsFrames'), '1s+12f');
  assert.equal(T.formatRulerLabel(36, 24, 'timecode'), '00:00:01:12');
  assert.equal(T.formatRulerLabel(36, 24, undefined), '36f');
  assert.equal(T.formatRulerLabel(36, 24, 'unknown'), '36f');
  assert.equal(T.formatFrames(12.9), '12f');
});

test('刻度步长：半屏适配 120 帧（zoom≈4.87）每 12 帧有标签、每 6 帧有次刻度（旧表会退化成仅 0）', () => {
  const s = T.pickRulerSteps(4.87, 10, 56);
  assert.equal(s.tickStep, 12);
  assert.equal(s.minorStep, 6);
  const labels = [];
  for (let f = 0; f <= 120; f += s.tickStep) labels.push(T.formatRulerLabel(f, 24, 'secondsFrames'));
  assert.deepEqual(labels, [
    '0s+00f',
    '0s+12f',
    '1s+00f',
    '1s+12f',
    '2s+00f',
    '2s+12f',
    '3s+00f',
    '3s+12f',
    '4s+00f',
    '4s+12f',
    '5s+00f',
  ]);
  const tc = [];
  for (let f = 0; f <= 120; f += s.tickStep) tc.push(T.formatRulerLabel(f, 24, 'frames'));
  assert.ok(tc.includes('36f') && tc.includes('24f'));
});
test('刻度步长：18 帧适配（zoom≈31.6）沿用每 2 帧标签/每帧次刻度；极长与非法缩放安全', () => {
  let s = T.pickRulerSteps(31.6, 10, 56);
  assert.equal(s.tickStep, 2);
  assert.equal(s.minorStep, 1);
  s = T.pickRulerSteps(8, 10, 56);
  assert.equal(s.tickStep, 8);
  assert.equal(s.minorStep, 4);
  s = T.pickRulerSteps(0.002, 10, 56);
  assert.ok(s.tickStep > 0 && s.minorStep > 0 && s.tickStep % s.minorStep === 0);
  s = T.pickRulerSteps(0, 10, 56);
  assert.ok(s.tickStep > 0 && s.minorStep > 0 && s.tickStep % s.minorStep === 0);
});
