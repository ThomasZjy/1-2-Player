'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/projectMigration.js');

function v1(over = {}) {
  return {
    version: 1,
    name: '旧工程',
    playQueue: ['clip-a'],
    queueEnabled: true,
    tracks: [{ id: 't1', clips: [{ id: 'clip-a' }] }],
    ...over,
  };
}

function expectCode(fn, code, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.code, code);
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

test('projectSchemaVersion：缺省按 v1；显式 >=1 整数原样返回', () => {
  assert.equal(M.PROJECT_SCHEMA_VERSION, 2);
  assert.equal(M.projectSchemaVersion({}), 1);
  assert.equal(M.projectSchemaVersion({ schemaVersion: 1 }), 1);
  assert.equal(M.projectSchemaVersion({ schemaVersion: 2 }), 2);
  assert.equal(M.projectSchemaVersion({ schemaVersion: 3 }), 3);
});

test('projectSchemaVersion：非对象或非法版本号抛出 PROJECT_INVALID', () => {
  for (const value of [null, undefined, 1, 'x', [], true]) {
    expectCode(() => M.projectSchemaVersion(value), 'PROJECT_INVALID', /工程数据格式不正确/);
  }
  for (const bad of [0, -1, 1.5, '2', null, true, Number.NaN, Number.POSITIVE_INFINITY]) {
    expectCode(() => M.projectSchemaVersion({ schemaVersion: bad }), 'PROJECT_INVALID', /schemaVersion 无效/);
  }
});

test('migrateProject：v1 升到 v2，去掉 version/playQueue/queueEnabled，其余字段保留', () => {
  const input = v1({
    custom: { nested: [1, 2, 3] },
    reviewSequence: [{ id: 'seg-1', clipId: 'clip-a', trackId: 't1', in: 0, out: 10 }],
  });
  const snapshot = JSON.stringify(input);
  const out = M.migrateProject(input);
  assert.equal(out.schemaVersion, 2);
  assert.equal(out.version, undefined);
  assert.equal(out.playQueue, undefined);
  assert.equal(out.queueEnabled, undefined);
  for (const key of ['version', 'playQueue', 'queueEnabled']) assert.equal(Object.hasOwn(out, key), false);
  assert.equal(out.name, '旧工程');
  assert.deepEqual(out.custom, { nested: [1, 2, 3] });
  assert.equal(out.tracks[0].clips[0].id, 'clip-a');
  assert.equal(out.reviewSequence.length, 1);
  assert.equal(JSON.stringify(input), snapshot, '不修改入参');
  assert.notEqual(out, input);
  assert.notEqual(out.tracks, input.tracks);
  assert.notEqual(out.tracks[0], input.tracks[0]);
});

test('migrateProject：深拷贝，改输出不影响输入', () => {
  const input = v1({ custom: { deep: { n: 1 } } });
  const out = M.migrateProject(input);
  out.custom.deep.n = 99;
  out.tracks[0].clips.push({ id: 'new' });
  assert.equal(input.custom.deep.n, 1);
  assert.equal(input.tracks[0].clips.length, 1);
});

test('migrateProject：幂等；v2 混合旧字段同样被剥掉；未知字段保留', () => {
  const once = M.migrateProject(v1());
  const twice = M.migrateProject(once);
  assert.deepEqual(twice, once);
  const mixed = M.migrateProject({
    schemaVersion: 2,
    version: 1,
    playQueue: ['x'],
    queueEnabled: true,
    futureField: 'keep',
  });
  assert.equal(mixed.schemaVersion, 2);
  assert.equal(Object.hasOwn(mixed, 'version'), false);
  assert.equal(Object.hasOwn(mixed, 'playQueue'), false);
  assert.equal(Object.hasOwn(mixed, 'queueEnabled'), false);
  assert.equal(mixed.futureField, 'keep');
});

test('migrateProject：结构不变的 v2 保留全部字段且 JSON 往返稳定', () => {
  const input = {
    schemaVersion: 2,
    name: 'v2',
    width: 640,
    height: 360,
    tracks: [],
    sources: [],
    annotations: [{ id: 'a1' }],
  };
  const out = M.migrateProject(input);
  assert.deepEqual(out, input);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), input);
});

test('migrateProject：过新版本抛 PROJECT_TOO_NEW，不降级', () => {
  for (const schemaVersion of [3, 4, 99]) {
    expectCode(
      () => M.migrateProject({ schemaVersion, name: 'future' }),
      'PROJECT_TOO_NEW',
      /更新版本.*升级 1-2-Player/,
    );
  }
});

test('migrateProject：非法输入抛 PROJECT_INVALID，不返回半成品', () => {
  for (const bad of [null, undefined, [], 'x', 5, { schemaVersion: 0 }, { schemaVersion: '2' }]) {
    expectCode(() => M.migrateProject(bad), 'PROJECT_INVALID');
  }
});
