const assert = require('node:assert');
const { parse } = require('../shared/exposureCsv.js');
let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('ok - ' + name);
}

test('中文表头', () => {
  const r = parse('\ufeff帧,持续,备注\r\n1,2,开场\r\n5,3,pose\r\n');
  assert.deepStrictEqual(
    r.rows.map((x) => [x.frame, x.hold, x.note]),
    [
      [1, 2, '开场'],
      [5, 3, 'pose'],
    ],
  );
  assert.strictEqual(r.header, true);
});
test('英文表头与引号', () => {
  const r = parse('Frame,Hold,Note\n10,4,"hold, long"\n12,1,"a""b"\n');
  assert.deepStrictEqual(
    r.rows.map((x) => [x.frame, x.hold, x.note]),
    [
      [10, 4, 'hold, long'],
      [12, 1, 'a"b'],
    ],
  );
});
test('无表头默认前两列', () => {
  const r = parse('3,2\n4,6\n');
  assert.deepStrictEqual(
    r.rows.map((x) => [x.frame, x.hold]),
    [
      [3, 2],
      [4, 6],
    ],
  );
});
test('单列表示每帧一拍一', () => {
  const r = parse('1\n2\n3\n');
  assert.deepStrictEqual(
    r.rows.map((x) => x.hold),
    [1, 1, 1],
  );
});
test('重复帧后者覆盖、非法行计数', () => {
  const r = parse('1,2\n1,5\nabc,3\n2,x\n');
  assert.deepStrictEqual(
    r.rows.map((x) => [x.frame, x.hold]),
    [[1, 5]],
  );
  assert.strictEqual(r.skipped, 2);
});
test('越界持续夹紧与注释行', () => {
  const r = parse('# comment\n1,0\n2,5000\n');
  assert.deepStrictEqual(
    r.rows.map((x) => x.hold),
    [1, 999],
  );
});
test('空文本', () => {
  assert.deepStrictEqual(parse(''), { rows: [], skipped: 0, header: false });
});
console.log('exposureCsv: ' + passed + ' passed');
