// P4-2 失败演练专用：临时分支上的故意失败测试。不要合并到 main。
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('p4-2 deliberate failure drill: this must fail to prove CI gate turns red', () => {
  assert.equal(1, 2, 'P4-2 失败演练：故意断言失败，预期 CI verify 变红');
});
