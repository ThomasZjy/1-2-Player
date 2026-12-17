'use strict';

const assert = require('node:assert');
const path = require('node:path');
const detect = require('../shared/namingDetect');
const model = require('../shared/model');

function files(names) {
  return names.map((name) => ({ name }));
}

function pad(n, width) {
  return String(n).padStart(width, '0');
}

// 生成的规则必须能反过来复现“检测到的前缀与帧号”，否则自定义正则会与自动检测不一致。
function assertRuleRoundTrip(result, sampleName) {
  const base = sampleName.slice(0, sampleName.lastIndexOf('.'));
  const match = new RegExp(result.regex).exec(base);
  assert.ok(match, '规则 ' + result.regex + ' 应匹配 ' + base);
  assert.strictEqual(match[result.prefixGroup], result.prefix);
  assert.strictEqual(match[result.frameGroup], result.sampleFrameText);
}

function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('not ok - ' + name);
    throw err;
  }
}

test('GC_10_C106.0001–0100：前缀保留内部数字，帧号 1–100', () => {
  const names = [];
  for (let i = 1; i <= 100; i++) names.push('GC_10_C106.' + pad(i, 4) + '.jpg');
  const result = detect.detect(files(names), 'last');
  assert.strictEqual(result.available, true);
  assert.strictEqual(result.prefix, 'GC_10_C106');
  assert.strictEqual(result.sampleFrameText, '0001');
  assert.strictEqual(result.firstFrame, 1);
  assert.strictEqual(result.lastFrame, 100);
  assert.strictEqual(result.count, 100);
  assert.strictEqual(result.matched, 100);
  assert.strictEqual(result.total, 100);
  assert.strictEqual(result.secondLastAvailable, true);
  assertRuleRoundTrip(result, 'GC_10_C106.0001.jpg');

  const rule = {
    regex: result.regex,
    prefixGroup: result.prefixGroup,
    frameGroup: result.frameGroup,
  };
  const analysis = model.analyzeFiles(files(names), rule);
  assert.strictEqual(analysis.unmatched.length, 0);
  assert.strictEqual(analysis.groups.length, 1);
  assert.strictEqual(analysis.groups[0].prefix, 'GC_10_C106');
  assert.strictEqual(analysis.groups[0].firstFrame, 1);
  assert.strictEqual(analysis.groups[0].lastFrame, 100);
  assert.strictEqual(analysis.groups[0].missingCount, 0);
});

test('shot_01_anim_v001.0001：取最后一段数字 0001', () => {
  const result = detect.detect(files(['shot_01_anim_v001.0001.png']), 'last');
  assert.strictEqual(result.prefix, 'shot_01_anim_v001');
  assert.strictEqual(result.sampleFrameText, '0001');
  assert.strictEqual(result.firstFrame, 1);
  assert.strictEqual(result.lastFrame, 1);
  assert.strictEqual(result.secondLastAvailable, true);
  assertRuleRoundTrip(result, 'shot_01_anim_v001.0001.png');

  const rule = { regex: result.regex, prefixGroup: result.prefixGroup, frameGroup: result.frameGroup };
  const analysis = model.analyzeFiles(files(['shot_01_anim_v001.0001.png']), rule);
  assert.strictEqual(analysis.unmatched.length, 0);
  assert.strictEqual(analysis.groups[0].prefix, 'shot_01_anim_v001');
});

test('shot_01_anim_v001.0001：切到倒数第二个数字得到 v001 的 1', () => {
  const result = detect.detect(files(['shot_01_anim_v001.0001.png']), 'secondLast');
  assert.strictEqual(result.available, true);
  assert.strictEqual(result.prefix, 'shot_01_anim_v');
  assert.strictEqual(result.sampleFrameText, '001');
  assert.strictEqual(result.firstFrame, 1);
  assertRuleRoundTrip(result, 'shot_01_anim_v001.0001.png');
});

test('GC_10_C106.0001 切到倒数第二个数字：规则可复现前缀 GC_10_C 与帧号 106', () => {
  const result = detect.detect(files(['GC_10_C106.0001.jpg']), 'secondLast');
  assert.strictEqual(result.available, true);
  assert.strictEqual(result.prefix, 'GC_10_C');
  assert.strictEqual(result.sampleFrameText, '106');
  assertRuleRoundTrip(result, 'GC_10_C106.0001.jpg');
});

test('GC_10_C106.0001：多段数字可任选一段作为帧号', () => {
  const names = ['GC_10_C106.0001.jpg', 'GC_10_C106.0002.jpg'];
  const last = detect.detect(files(names), 0);
  assert.deepStrictEqual(
    last.segments.map((item) => item.text),
    ['0001', '106', '10'],
  );
  assert.strictEqual(last.segmentIndex, 0);
  assert.strictEqual(last.mode, 'last');
  const middle = detect.detect(files(names), 1);
  assert.strictEqual(middle.prefix, 'GC_10_C');
  assert.strictEqual(middle.sampleFrameText, '106');
  assertRuleRoundTrip(middle, 'GC_10_C106.0001.jpg');
  const firstRun = detect.detect(files(names), 2);
  assert.strictEqual(firstRun.prefix, 'GC');
  assert.strictEqual(firstRun.sampleFrameText, '10');
  assert.strictEqual(firstRun.mode, 'run');
  assert.strictEqual(firstRun.uniqueFrames, 1);
  assert.strictEqual(firstRun.count, 2);
  assertRuleRoundTrip(firstRun, 'GC_10_C106.0001.jpg');
});

test('A0001.tga：无分隔符，前缀 A，帧号 0001', () => {
  const result = detect.detect(files(['A0001.tga']), 'last');
  assert.strictEqual(result.prefix, 'A');
  assert.strictEqual(result.sampleFrameText, '0001');
  assert.strictEqual(result.firstFrame, 1);
  assertRuleRoundTrip(result, 'A0001.tga');
  const rule = { regex: result.regex, prefixGroup: result.prefixGroup, frameGroup: result.frameGroup };
  const analysis = model.analyzeFiles(files(['A0001.tga']), rule);
  assert.strictEqual(analysis.unmatched.length, 0);
  assert.strictEqual(analysis.groups[0].prefix, 'A');
});

test('1.png…5.png：纯数字，前缀为空', () => {
  const names = [];
  for (let i = 1; i <= 5; i++) names.push(i + '.png');
  const result = detect.detect(files(names), 'last');
  assert.strictEqual(result.prefix, '');
  assert.strictEqual(result.sampleFrameText, '1');
  assert.strictEqual(result.firstFrame, 1);
  assert.strictEqual(result.lastFrame, 5);
  assert.strictEqual(result.count, 5);
  assertRuleRoundTrip(result, '1.png');
  const rule = { regex: result.regex, prefixGroup: result.prefixGroup, frameGroup: result.frameGroup };
  const analysis = model.analyzeFiles(files(names), rule);
  assert.strictEqual(analysis.unmatched.length, 0);
  assert.strictEqual(analysis.groups[0].prefix, '');
});

test('混合目录：主图层仍是数量最多的 GC 序列', () => {
  const names = [];
  for (let i = 1; i <= 12; i++) names.push('GC_10_C106.' + pad(i, 4) + '.jpg');
  names.push('其它_参考.png');
  const result = detect.detect(files(names), 'last');
  assert.strictEqual(result.prefix, 'GC_10_C106');
  assert.strictEqual(result.count, 12);
  assert.strictEqual(result.total, 13);
  assert.strictEqual(result.matched, 12);
  assert.strictEqual(result.groups.length, 1);
});

test('空列表与无数字文件名不会崩', () => {
  const empty = detect.detect([], 'last');
  assert.strictEqual(empty.available, false);
  assert.strictEqual(empty.count, 0);
  const none = detect.detect(files(['cover.png']), 'last');
  assert.strictEqual(none.available, false);
  assert.strictEqual(none.prefix, '');
});

test('倒数第二个数字在只有一段数字时标记为不可用', () => {
  const result = detect.detect(files(['A0001.tga']), 'secondLast');
  assert.strictEqual(result.available, false);
  assert.strictEqual(result.secondLastAvailable, false);
});

console.log('命名自动检测：9 项全部通过');
