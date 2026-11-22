'use strict';
const assert = require('node:assert');
const { build, timecode, escapeCell } = require('../shared/markerCsv');

let passed = 0;
function test(name, fn) { fn(); passed += 1; console.log('ok -', name); }

test('timecode 24fps', () => {
  assert.strictEqual(timecode(0, 24), '00:00:00:00');
  assert.strictEqual(timecode(23, 24), '00:00:00:23');
  assert.strictEqual(timecode(24, 24), '00:00:01:00');
  assert.strictEqual(timecode(24 * 3600 + 24 * 61 + 5, 24), '01:01:01:05');
});

test('escape comma quote newline', () => {
  assert.strictEqual(escapeCell('a,b'), '"a,b"');
  assert.strictEqual(escapeCell('a"b'), '"a""b"');
  assert.strictEqual(escapeCell('a\nb'), '"a\nb"');
  assert.strictEqual(escapeCell('plain'), 'plain');
});

test('build sorted rows with BOM and header', () => {
  const csv = build([
    { frame: 48, note: '第二条' },
    { frame: 0, note: 'comma, quote "q"' },
  ], 24);
  assert.ok(csv.startsWith('\ufeff序号,帧,时间码,备注\r\n'));
  const lines = csv.trim().split('\r\n');
  assert.strictEqual(lines.length, 3);
  assert.strictEqual(lines[1], '1,0,00:00:00:00,"comma, quote ""q"""');
  assert.strictEqual(lines[2], '2,48,00:00:02:00,第二条');
});

test('build empty has header only', () => {
  const csv = build([], 24).replace(/\r\n$/, '');
  assert.strictEqual(csv, '\ufeff序号,帧,时间码,备注');
});

test('negative frame clamps to zero', () => {
  const csv = build([{ frame: -5, note: '' }], 24);
  assert.ok(csv.includes(',0,00:00:00:00,'));
});

console.log(`markerCsv: ${passed} tests passed`);
