'use strict';

const assert = require('node:assert');
const N = require('../shared/sequenceNaming');

function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    throw err;
  }
}

test('默认与旧值归一：numbered 升级为 maya，非法值回 maya', () => {
  assert.equal(N.normalizeSequenceNaming('numbered'), 'maya');
  assert.equal(N.normalizeSequenceNaming('original'), 'original');
  assert.equal(N.normalizeSequenceNaming('legacy'), 'legacy');
  assert.equal(N.normalizeSequenceNaming('maya'), 'maya');
  assert.equal(N.normalizeSequenceNaming(undefined), 'maya');
  assert.equal(N.normalizeSequenceNaming('bogus'), 'maya');
});

test('Maya 兼容：素材名.0001.png，四位起并超过 9999 继续增长', () => {
  assert.deepEqual(N.buildSequenceFilenames({ mode: 'maya', base: '开场', count: 3, format: 'png' }), [
    '开场.0001.png',
    '开场.0002.png',
    '开场.0003.png',
  ]);
  assert.equal(N.sequenceExtension('exr'), 'exr');
  assert.equal(N.sequenceExtension('tiff'), 'tif');
  assert.deepEqual(N.buildSequenceFilenames({ mode: 'maya', base: 'shot', count: 2, format: 'exr' }), [
    'shot.0001.exr',
    'shot.0002.exr',
  ]);
  assert.equal(
    N.buildSequenceFilenames({ mode: 'maya', base: 'shot', count: 10000, format: 'png' })[9999],
    'shot.10000.png',
  );
  assert.equal(N.buildSequenceFilenames({ mode: 'maya', base: 'shot', count: 10000 })[0], 'shot.0001.png');
});

test('legacy：旧默认 frame_ 六位命名', () => {
  assert.deepEqual(N.buildSequenceFilenames({ mode: 'legacy', base: 'anything', count: 2, format: 'tiff' }), [
    'frame_000001.tif',
    'frame_000002.tif',
  ]);
  assert.deepEqual(N.buildSequenceFilenames({ mode: 'numbered', base: 'x', count: 1 }), ['x.0001.png']);
});

test('original：保留旧素材名语义，同名追加 _002（不连续，旧兼容）', () => {
  assert.deepEqual(
    N.buildSequenceFilenames({
      mode: 'original',
      originalNames: ['A.0001.png', 'A.0001.png', 'B.png'],
      count: 4,
      format: 'png',
    }),
    ['A.0001.png', 'A.0001_002.png', 'B.png', 'frame_000004.png'],
  );
  assert.deepEqual(N.buildSequenceFilenames({ mode: 'original', originalNames: [], count: 1, format: 'exr' }), [
    'frame_000001.exr',
  ]);
  assert.deepEqual(
    N.buildSequenceFilenames({ mode: 'original', originalNames: ['frame.png', 'frame.png'], count: 2 }),
    ['frame.png', 'frame_002.png'],
  );
});

test('素材名清洗：去媒体扩展名、单图去尾随帧号、非法字符与首尾点', () => {
  assert.equal(N.safeSequenceBase('clip_001.mp4'), 'clip_001');
  assert.equal(N.safeSequenceBase('shot.0001.png', { stripFrameSuffix: true }), 'shot');
  assert.equal(N.safeSequenceBase('shot_001.png', { stripFrameSuffix: true }), 'shot');
  assert.equal(N.safeSequenceBase('folder / A'), 'folder_A');
  assert.equal(N.safeSequenceBase('a:b*c?d"e<f>g|h'), 'a_b_c_d_e_f_g_h');
  assert.equal(N.safeSequenceBase(' .. ', { fallback: '工程' }), '工程');
  assert.equal(N.safeSequenceBase('', { fallback: '工程' }), '工程');
  assert.equal(N.safeSequenceBase('', {}), 'frame');
  assert.equal(N.safeSequenceBase('x'.repeat(100)).length, 80);
  assert.equal(N.safeSequenceBase('shot.v2'), 'shot.v2');
});

test('子文件夹名与 CSV 全文（BOM + CRLF，两列）', () => {
  assert.equal(
    N.sequenceFolderName({ format: 'png', projectName: '未命名 序列', stamp: '20261217-010203' }),
    'PNG_未命名_序列_20261217-010203',
  );
  assert.equal(N.sequenceFolderName({ format: 'exr', projectName: 'a/b', stamp: 7 }), 'EXR_a_b_7');
  assert.equal(N.sequenceFolderName({ format: 'tiff', projectName: '', stamp: '' }), 'TIFF_sequence_0');
  assert.equal(
    N.buildSequenceManifest(['A.0001.png', 'A.0002.png']),
    '\ufeff输出文件,时间线帧\r\nA.0001.png,1\r\nA.0002.png,2\r\n',
  );
});

console.log('sequenceNaming: 6 passed');
