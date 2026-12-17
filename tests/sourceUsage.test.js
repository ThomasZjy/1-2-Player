// 素材引用统计：只被嵌套序列引用的素材不能被当成“未入轨”误删；删掉内层片段后才可回收。
'use strict';

const assert = require('node:assert');
const { collectReachableSequenceIds, collectUsedSourceIds } = require('../shared/sourceUsage');

function videoClip(id, sourceId) {
  return { id, type: 'video', sourceId };
}
function sequenceClip(id, sequenceId) {
  return { id, type: 'sequence', sourceId: '', sequenceId };
}
function track(id, clips) {
  return { id, type: 'video', name: id, muted: false, volume: 100, clips };
}
function sequence(id, clips) {
  return { id, name: id, tracks: [track(id + '-t', clips)] };
}

// 1. 只被嵌套序列引用的素材算已用；孤儿序列里的引用不算。
{
  const project = {
    tracks: [track('root', [videoClip('root-video', 'src-root'), sequenceClip('sc-1', 'seq-1')])],
    sequences: [
      sequence('seq-1', [videoClip('inner', 'src-nested')]),
      sequence('seq-orphan', [videoClip('ghost', 'src-orphan')]),
    ],
  };
  const used = collectUsedSourceIds(project);
  assert.deepStrictEqual([...used].sort(), ['src-nested', 'src-root'], '根轨 + 可达嵌套序列引用都计入，孤儿序列不计入');
  assert.deepStrictEqual([...collectReachableSequenceIds(project)], ['seq-1'], '只遍历根轨可达的序列');
}

// 2. 内层嵌套（序列里再引用序列）也沿引用链统计，并防止循环引用死循环。
{
  const project = {
    tracks: [track('root', [sequenceClip('sc-a', 'seq-a')])],
    sequences: [
      sequence('seq-a', [videoClip('a', 'src-a'), sequenceClip('sc-b', 'seq-b')]),
      sequence('seq-b', [videoClip('b', 'src-b'), sequenceClip('sc-c', 'seq-c')]),
      sequence('seq-c', [videoClip('c', 'src-c'), sequenceClip('sc-a', 'seq-a')]),
      sequence('seq-orphan', [videoClip('g', 'src-orphan')]),
    ],
  };
  assert.deepStrictEqual([...collectUsedSourceIds(project)].sort(), ['src-a', 'src-b', 'src-c']);
  assert.deepStrictEqual([...collectReachableSequenceIds(project)].sort(), ['seq-a', 'seq-b', 'seq-c']);
}

// 3. 删掉内层片段后：嵌套序列仍在，但不再引用该素材，可以回收。
{
  const project = {
    tracks: [track('root', [videoClip('root-video', 'src-root'), sequenceClip('sc-1', 'seq-1')])],
    sequences: [sequence('seq-1', [videoClip('inner', 'src-nested')])],
  };
  assert.ok(collectUsedSourceIds(project).has('src-nested'));
  const after = {
    ...project,
    sequences: [sequence('seq-1', [])],
  };
  assert.strictEqual(collectUsedSourceIds(after).has('src-nested'), false, '内层片段移除后素材不再被引用');
  assert.strictEqual(collectUsedSourceIds(after).has('src-root'), true, '根轨引用仍在');
  assert.strictEqual(collectReachableSequenceIds(after).has('seq-1'), true, '空嵌套序列仍被根轨引用');
}

// 4. 空工程 / 空值安全。
assert.strictEqual(collectUsedSourceIds(null).size, 0);
assert.strictEqual(collectUsedSourceIds({}).size, 0);
assert.strictEqual(collectUsedSourceIds({ tracks: [track('t', [])] }).size, 0);
assert.strictEqual(
  collectUsedSourceIds({ tracks: [], sequences: [{ id: 'x' }] }).size,
  0,
  '孤儿序列与缺 tracks 不抛错',
);

console.log('sourceUsage: 4 groups passed');
