'use strict';

const assert = require('node:assert');
const M = require('../shared/model');

function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    throw err;
  }
}

function file(id, name) {
  return { id, name, ext: M.extOf(name), size: 1 };
}

test('字母+数字命名', () => {
  const rule = M.NAMING_RULES[0];
  const a = M.parseWithRule(file('1', 'A0001.png'), rule);
  assert.equal(a.prefix, 'A');
  assert.equal(a.frameNumber, 1);
  const lo = M.parseWithRule(file('2', 'LO00141.tga'), rule);
  assert.equal(lo.prefix, 'LO');
  assert.equal(lo.frameNumber, 141);
});

test('纯数字命名', () => {
  const rule = M.NAMING_RULES[1];
  const a = M.parseWithRule(file('1', '0042.png'), rule);
  assert.equal(a.prefix, '');
  assert.equal(a.frameNumber, 42);
});

test('缺帧与重复帧号', () => {
  const files = [
    file('1', 'A0001.png'),
    file('2', 'A0002.png'),
    file('3', 'A0004.png'),
    file('4', 'A0002.jpg'),
  ];
  const result = M.analyzeFiles(files, M.NAMING_RULES[0]);
  assert.equal(result.groups.length, 1);
  const g = result.groups[0];
  assert.equal(g.prefix, 'A');
  assert.equal(g.count, 4);
  assert.deepEqual(g.missingFrames, [3]);
  assert.deepEqual(g.duplicates, [2]);
});

test('多图层分组', () => {
  const files = [
    file('1', 'A0001.png'),
    file('2', 'B0001.tga'),
    file('3', 'A0002.png'),
  ];
  const result = M.analyzeFiles(files, M.NAMING_RULES[0]);
  assert.equal(result.groups.length, 2);
  assert.equal(result.groups[0].prefix, 'A');
  assert.equal(result.groups[0].count, 2);
  assert.equal(result.groups[1].prefix, 'B');
});

test('时间线 hold 与缺帧', () => {
  const seq = {
    firstFrame: 1,
    lastFrame: 3,
    defaultHold: 2,
    assets: [
      { id: 'a1', frameNumber: 1, name: 'A0001.png' },
      { id: 'a3', frameNumber: 3, name: 'A0003.png' },
    ],
  };
  const tl = M.buildTimeline(seq, { a1: 3 });
  assert.equal(tl.totalFrames, 7); // 3 + 2 + 2
  assert.equal(tl.slotAt(0).assetId, 'a1');
  assert.equal(tl.slotAt(2).assetId, 'a1');
  assert.equal(tl.slotAt(3).missing, true);
  assert.equal(tl.slotAt(5).assetId, 'a3');
  assert.equal(tl.nextImageStart(0), 5);
  assert.equal(tl.prevImageStart(5), 0);
});

test('导出范围', () => {
  const seq = {
    firstFrame: 1,
    lastFrame: 3,
    defaultHold: 2,
    assets: [
      { id: 'a1', frameNumber: 1, name: 'A0001.png' },
      { id: 'a2', frameNumber: 2, name: 'A0002.png' },
      { id: 'a3', frameNumber: 3, name: 'A0003.png' },
    ],
  };
  const tl = M.buildTimeline(seq, {});
  assert.equal(tl.totalFrames, 6);
  assert.deepEqual(M.resolveRange('all', tl), { start: 0, end: 6, total: 6 });
  assert.deepEqual(M.resolveRange('loop', tl, { loop: { in: 2, out: 5 } }), { start: 1, end: 5, total: 4 });
  assert.deepEqual(M.resolveRange('selection', tl, { selection: new Set(['a2']) }), { start: 2, end: 4, total: 2 });
  assert.ok(M.resolveRange('loop', tl, {}).error);
});

test('分数帧率', () => {
  assert.equal(M.parseFps('23.976').arg, '24000/1001');
  assert.equal(M.parseFps('29.97').arg, '30000/1001');
  assert.equal(M.parseFps('24').value, 24);
});

test('导出计划包含缺帧', () => {
  const seq = {
    firstFrame: 1,
    lastFrame: 2,
    defaultHold: 1,
    assets: [{ id: 'a1', frameNumber: 1, name: 'A0001.png' }],
  };
  const tl = M.buildTimeline(seq, {});
  const plan = M.buildExportPlan(tl, { start: 0, end: 2 });
  assert.equal(plan.length, 2);
  assert.equal(plan[0].missing, false);
  assert.equal(plan[1].missing, true);
});
