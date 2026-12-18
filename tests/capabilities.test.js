'use strict';
const assert = require('node:assert');
const C = require('../shared/capabilities');
function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    throw err;
  }
}
test('能力矩阵：审片只可 media.stage/review.edit/annotation.edit/export，不可改时间线/效果/保存', () => {
  for (const cap of ['media.stage', 'review.edit', 'annotation.edit', 'export'])
    assert.equal(C.can('review', cap), true, cap);
  for (const cap of ['timeline.edit', 'effect.edit', 'project.save']) assert.equal(C.can('review', cap), false, cap);
});
test('能力矩阵：剪辑具备全部目标能力（含 media.stage/timeline.edit/effect.edit/project.save）', () => {
  for (const cap of C.CAPABILITY_IDS) assert.equal(C.can('edit', cap), true, cap);
});
test('能力矩阵：两模式（review/edit）；旧 effects 与未知模式按 edit 处理（T23 起效果能力并入剪辑）', () => {
  assert.deepEqual(Object.keys(C.CAPABILITIES).sort(), ['edit', 'review']);
  assert.equal(C.roleOf('effects'), 'edit');
  assert.equal(C.can('effects', 'timeline.edit'), true);
  assert.equal(C.can('effects', 'project.save'), true);
  assert.equal(C.roleOf('bogus'), 'edit');
  assert.equal(C.can('bogus', 'timeline.edit'), true);
});
test('能力矩阵：CAPABILITIES 与 can 一致（矩阵无漏项/多出非法能力名）', () => {
  for (const role of Object.keys(C.CAPABILITIES)) {
    for (const cap of C.CAPABILITIES[role]) assert.equal(C.CAPABILITY_IDS.includes(cap), true, role + ':' + cap);
  }
  assert.deepEqual(
    [...C.CAPABILITIES.review].sort(),
    ['annotation.edit', 'export', 'media.stage', 'review.edit'].sort(),
  );
});
