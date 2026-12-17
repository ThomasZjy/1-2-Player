'use strict';

const assert = require('node:assert');
const R = require('../shared/renameRules');

function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    throw err;
  }
}

function apply(fileName, rules, index) {
  return R.applyRenameRules(fileName, Object.assign({}, R.DEFAULT_RENAME_RULES, rules), index || 0).newName;
}

// ---------- 默认值 / 归一 ----------
test('默认规则：不启用任何变换，文件名原样返回', () => {
  assert.equal(R.applyRenameRules('shot.0100.exr', R.DEFAULT_RENAME_RULES, 0).newName, 'shot.0100.exr');
  assert.equal(Object.isFrozen(R.DEFAULT_RENAME_RULES), true);
  assert.equal(R.DEFAULT_RENAME_RULES.numberPosition, 'suffix');
  assert.equal(R.DEFAULT_RENAME_RULES.numberPadding, 4);
  assert.equal(R.DEFAULT_RENAME_RULES.maya, false);
  assert.equal(R.DEFAULT_RENAME_RULES.caseMode, 'keep');
});

test('normalizeRenameRules：夹紧数值、回落非法枚举、不修改入参', () => {
  const raw = {
    numberStart: 'x',
    numberStep: 0,
    numberPadding: 99,
    numberPosition: 'middle',
    caseMode: 'camel',
    extMode: 'bogus',
    find: null,
  };
  const n = R.normalizeRenameRules(raw);
  assert.equal(n.numberStart, 1);
  assert.equal(n.numberStep, 1);
  assert.equal(n.numberPadding, 8);
  assert.equal(n.numberPosition, 'suffix');
  assert.equal(n.caseMode, 'keep');
  assert.equal(n.extMode, 'keep');
  assert.equal(n.find, '');
  assert.equal(raw.numberPadding, 99);
  assert.equal(R.normalizeRenameRules(undefined).numberStep, 1);
  assert.equal(R.normalizeRenameRules({ numberStart: -5, numberStep: 100000 }).numberStart, -5);
  assert.equal(R.normalizeRenameRules({ numberStep: 100000 }).numberStep, 9999);
  assert.equal(R.normalizeRenameRules({ numberStart: 999999999 }).numberStart, 999999);
  assert.equal(R.normalizeRenameRules({ numberPadding: 0 }).numberPadding, 1);
});

// ---------- 拆分 / 扩展名 ----------
test('splitFileName / joinFileName：扩展名不含点，点文件与末尾点视为无扩展名', () => {
  assert.deepEqual(R.splitFileName('shot.0100.exr'), { base: 'shot.0100', ext: 'exr' });
  assert.deepEqual(R.splitFileName('.gitignore'), { base: '.gitignore', ext: '' });
  assert.deepEqual(R.splitFileName('name.'), { base: 'name.', ext: '' });
  assert.deepEqual(R.splitFileName('noext'), { base: 'noext', ext: '' });
  assert.equal(R.joinFileName('shot', 'exr'), 'shot.exr');
  assert.equal(R.joinFileName('README', ''), 'README');
});

test('扩展名规范化：保持 / 小写 / 大写，不影响 base', () => {
  assert.equal(apply('Shot.ExR', { extMode: 'keep' }), 'Shot.ExR');
  assert.equal(apply('Shot.ExR', { extMode: 'lower' }), 'Shot.exr');
  assert.equal(apply('Shot.exr', { extMode: 'upper' }), 'Shot.EXR');
  assert.equal(apply('SHOT_0001.EXR', { extMode: 'lower', caseMode: 'keep' }), 'SHOT_0001.exr');
  assert.equal(apply('README', { extMode: 'upper' }), 'README');
  assert.equal(apply('.gitignore', { extMode: 'upper' }), '.gitignore');
  assert.equal(
    apply('shot.0100.EXR', { find: '0100', replace: '0001', extMode: 'lower' }),
    'shot.0001.exr',
    '查找替换不触及扩展名',
  );
});

// ---------- 查找替换 ----------
test('查找替换（普通文本）：默认不区分大小写，可开关区分大小写', () => {
  assert.equal(apply('Shot_Shot_shot.mov', { find: 'shot', replace: 'take' }), 'take_take_take.mov');
  assert.equal(apply('Shot_shot.mov', { find: 'shot', replace: 'take', caseSensitive: true }), 'Shot_take.mov');
  assert.equal(apply('Shot.mov', { find: 'Shot', replace: 'take', caseSensitive: true }), 'take.mov');
  assert.equal(
    apply('a.b.a.mov', { find: 'a', replace: '$&' }),
    '$&.b.$&.mov',
    '普通文本模式替换串按字面处理（$ 无特殊含义）',
  );
  assert.equal(apply('a_b.mov', { find: '_', replace: '-' }), 'a-b.mov');
});

test('查找替换（正则）：支持捕获组 $1，区分大小写开关控制 gi/g', () => {
  assert.equal(
    apply('shot_0010_v002.exr', { regex: true, find: '_v(\\d+)$', replace: '_ver$1' }),
    'shot_0010_ver002.exr',
  );
  assert.equal(apply('AB ab', { regex: true, find: '[a-z]+', replace: 'x' }), 'x x');
  assert.equal(apply('AB ab', { regex: true, find: '[a-z]+', replace: 'x', caseSensitive: true }), 'AB x');
  assert.equal(
    apply('shot_a_shot_b.mov', { regex: true, find: '^shot_', replace: 'S_' }),
    'S_a_shot_b.mov',
    '正则默认无 ^ 多行，只匹配开头',
  );
  assert.equal(apply('a1b2.mov', { regex: true, find: '(\\d)', replace: '[$1]' }), 'a[1]b[2].mov');
});

test('非法正则：不抛异常、跳过替换、返回错误信息与其余规则结果', () => {
  const r = R.applyRenameRules('shot.mov', { find: '(', regex: true, replace: 'x', prefix: 'P_' }, 0);
  assert.equal(r.ok, false);
  assert.match(r.error, /正则表达式无效/);
  assert.equal(r.newName, 'P_shot.mov');
  assert.equal(R.applyRenameRules('shot.mov', { find: '(', regex: true }, 0).ok, false);
});

test('查找替换只作用于 base：文件名中的扩展名匹配不被替换', () => {
  assert.equal(apply('aexr.exr', { find: 'exr', replace: 'X' }), 'aX.exr');
  assert.equal(apply('exr.exr', { regex: true, find: 'exr', replace: 'X' }), 'X.exr');
});

// ---------- 前缀 / 后缀 / 大小写 ----------
test('添加前缀、添加后缀：后缀加在扩展名前，只加一次', () => {
  assert.equal(apply('a.mov', { prefix: 'PRE_' }), 'PRE_a.mov');
  assert.equal(apply('a.mov', { suffix: '_proxy' }), 'a_proxy.mov');
  assert.equal(apply('a.0001.exr', { prefix: 'p_', suffix: '_s' }), 'p_a.0001_s.exr');
  assert.equal(apply('README', { prefix: 'x_', suffix: '_y' }), 'x_README_y');
  assert.equal(apply('a.mov', { prefix: 'PRE_', suffix: '_proxy', extMode: 'upper' }), 'PRE_a_proxy.MOV');
});

test('大小写模式：保持 / 全小写 / 全大写（不改扩展名）', () => {
  assert.equal(apply('Shot_File.MoV', { caseMode: 'keep' }), 'Shot_File.MoV');
  assert.equal(apply('Shot_File.MoV', { caseMode: 'lower' }), 'shot_file.MoV');
  assert.equal(apply('Shot_File.MoV', { caseMode: 'upper' }), 'SHOT_FILE.MoV');
  assert.equal(apply('Shot_File.MoV', { caseMode: 'lower', extMode: 'lower' }), 'shot_file.mov');
});

// ---------- 序号编号 ----------
test('序号编号：起始值、步长、位数补零，按列表位置连续编号', () => {
  const rules = { numberEnabled: true, numberStart: 1, numberStep: 1, numberPadding: 4, numberPosition: 'suffix' };
  assert.equal(apply('a.png', rules, 0), 'a0001.png');
  assert.equal(apply('a.png', rules, 1), 'a0002.png');
  assert.equal(apply('a.png', rules, 9), 'a0010.png');
  const r2 = { numberEnabled: true, numberStart: 10, numberStep: 5, numberPadding: 3, numberPosition: 'suffix' };
  assert.equal(apply('shot.exr', r2, 0), 'shot010.exr');
  assert.equal(apply('shot.exr', r2, 1), 'shot015.exr');
  assert.equal(apply('shot.exr', r2, 4), 'shot030.exr');
  assert.equal(
    apply('shot.exr', { numberEnabled: true, numberStart: 1, numberStep: 1, numberPadding: 1 }, 10000),
    'shot10001.exr',
    '超出位数不截断',
  );
});

test('序号编号：插入位置 prefix / suffix', () => {
  const base = { numberEnabled: true, numberStart: 1, numberStep: 1, numberPadding: 4 };
  assert.equal(apply('shot.exr', Object.assign({}, base, { numberPosition: 'prefix' }), 0), '0001shot.exr');
  assert.equal(apply('shot.exr', Object.assign({}, base, { numberPosition: 'prefix' }), 2), '0003shot.exr');
  assert.equal(apply('shot.exr', Object.assign({}, base, { numberPosition: 'suffix' }), 2), 'shot0003.exr');
  assert.equal(apply('shot.exr', { numberEnabled: true, numberPosition: 'suffix', prefix: '_' }, 0), '_shot0001.exr');
  assert.equal(apply('shot.exr', { numberEnabled: true, numberPosition: 'prefix', suffix: '_' }, 0), '0001shot_.exr');
  assert.equal(
    apply('shot.exr', Object.assign({}, base, { numberPosition: 'prefix', prefix: 'EP_' }), 0),
    '0001EP_shot.exr',
    '前缀在原 base 前，编号插在最前',
  );
  assert.equal(apply('shot.exr', base, 0), 'shot0001.exr', 'numberEnabled=false 时不编号');
  assert.equal(apply('shot.exr', Object.assign({}, base, { numberEnabled: false }), 0), 'shot.exr');
});

test('序号编号：负数起始保留负号，index 非法按 0 处理', () => {
  assert.equal(
    apply('a.txt', { numberEnabled: true, numberStart: -2, numberStep: 1, numberPadding: 3 }, 0),
    'a-002.txt',
  );
  assert.equal(
    apply('a.txt', { numberEnabled: true, numberStart: 1, numberStep: 1, numberPadding: 3 }, -5),
    'a001.txt',
  );
  assert.equal(R.formatSequenceNumber(-1, 3), '-001');
  assert.equal(R.formatSequenceNumber(12345, 4), '12345');
  assert.equal(R.formatSequenceNumber(7, 4), '0007');
});

// ---------- Maya 点号序列 ----------
test('Maya 序列：已有数字的文件名重新编号为 base.0001.ext', () => {
  const rules = { maya: true, numberStart: 1, numberStep: 1, numberPadding: 4 };
  assert.equal(apply('shot.0100.exr', rules, 0), 'shot.0001.exr');
  assert.equal(apply('shot.0100.exr', rules, 1), 'shot.0002.exr');
  assert.equal(apply('shot_0100.exr', rules, 0), 'shot.0001.exr');
  assert.equal(apply('shot0100.exr', rules, 0), 'shot.0001.exr');
  assert.equal(apply('shot_v2_0010.exr', rules, 3), 'shot_v2.0004.exr');
  assert.equal(
    apply('shot.0100.exr', { maya: true, numberStart: 100, numberStep: 10, numberPadding: 4 }, 2),
    'shot.0120.exr',
  );
  assert.equal(apply('shot.exr', { maya: true }, 0), 'shot.0001.exr', '无数字时 base 原样');
  assert.equal(apply('0100.exr', { maya: true }, 0), 'file.0001.exr', '纯数字文件名回退 base=file');
  assert.equal(apply('A.B.0100.exr', { maya: true }, 0), 'A.B.0001.exr', '只去尾部数字');
  assert.equal(apply('shot_0100.exr', { maya: true, numberPadding: 6 }, 0), 'shot.000001.exr');
});

test('Maya 序列：开关关闭时不启用点号重编号；开启时忽略插入位置始终为 base.NNNN', () => {
  assert.equal(
    apply('shot.0100.exr', { maya: false, numberPosition: 'prefix', numberStart: 1, numberPadding: 4 }, 0),
    'shot.0100.exr',
  );
  assert.equal(
    apply(
      'shot.0100.exr',
      { maya: true, numberEnabled: false, numberPosition: 'prefix', numberStart: 5, numberPadding: 3 },
      0,
    ),
    'shot.005.exr',
  );
  assert.equal(apply('shot_0100.exr', { maya: true, numberPosition: 'prefix', numberPadding: 4 }, 1), 'shot.0002.exr');
});

test('Maya 序列：自定义 base 覆盖推导，可同时叠加查找替换/大小写/前后缀/扩展名', () => {
  assert.equal(
    apply('whatever.0100.exr', { maya: true, mayaBase: 'BG_Rock', numberPadding: 4 }, 0),
    'BG_Rock.0001.exr',
  );
  assert.equal(
    apply('shot_0100.exr', { maya: true, mayaBase: '   ', numberPadding: 4 }, 0),
    'shot.0001.exr',
    '空白自定义 base 视为未填',
  );
  assert.equal(
    apply(
      'shot_0100.EXR',
      {
        maya: true,
        mayaBase: 'Hero',
        find: 'hero',
        replace: 'Lead',
        prefix: 'P_',
        suffix: '_v2',
        caseMode: 'upper',
        extMode: 'lower',
        numberStart: 3,
        numberStep: 2,
        numberPadding: 4,
      },
      1,
    ),
    'P_LEAD_v2.0005.exr',
  );
  assert.equal(
    apply('shot_0100.exr', { maya: true, mayaBase: 'base.name', numberPadding: 4 }, 0),
    'base.name.0001.exr',
  );
});

test('deriveMayaBase：去掉尾部数字与分隔符', () => {
  assert.equal(R.deriveMayaBase('shot.0100'), 'shot');
  assert.equal(R.deriveMayaBase('shot_0100'), 'shot');
  assert.equal(R.deriveMayaBase('shot-0100'), 'shot');
  assert.equal(R.deriveMayaBase('shot 0100'), 'shot');
  assert.equal(R.deriveMayaBase('shot0100'), 'shot');
  assert.equal(R.deriveMayaBase('shot_v2_0010'), 'shot_v2');
  assert.equal(R.deriveMayaBase('shot'), 'shot');
  assert.equal(R.deriveMayaBase('0100'), '');
  assert.equal(R.deriveMayaBase('shot_0100_'), 'shot_0100', '末尾不是数字时只去掉尾部分隔符，不再剥数字');
});

// ---------- 组合顺序 ----------
test('规则组合顺序：Maya 取 base → 查找替换 → 大小写 → 前缀 → 后缀 → 编号 → 扩展名', () => {
  // 大小写在前缀之前：前缀不被转小写；查找替换在大小写之前；编号在最后、扩展名之前。
  const rules = {
    find: 'shot',
    replace: 'take',
    regex: false,
    caseSensitive: false,
    caseMode: 'lower',
    prefix: 'PRE_',
    suffix: '_S',
    numberEnabled: true,
    numberStart: 7,
    numberStep: 3,
    numberPadding: 4,
    numberPosition: 'suffix',
    extMode: 'upper',
  };
  assert.equal(apply('Shot.Mov', rules, 1), 'PRE_take_S0010.MOV');
  // 若顺序相反（先前缀再大小写）会得到 pre_take_s0010.mov；这里验证前缀/后缀不受 caseMode 影响。
  assert.equal(
    apply('Shot.Mov', Object.assign({}, rules, { caseMode: 'upper', prefix: 'pre_', suffix: '_s' }), 0),
    'pre_TAKE_s0007.MOV',
  );
  // 前缀里的数字不参与 Maya 推导（Maya 取 base 在最前）。
  assert.equal(apply('shot.0100.exr', { maya: true, prefix: 'v2_', numberPadding: 4 }, 0), 'v2_shot.0001.exr');
  // 查找替换作用在 Maya 取 base 之后、大小写之前。
  assert.equal(
    apply('SHOT_0100.exr', { maya: true, find: 'shot', replace: 'hero', caseMode: 'upper', extMode: 'lower' }, 0),
    'HERO.0001.exr',
  );
  // 前后缀在编号之前：编号永远紧贴 base 或位于最前，不会插到前后缀中间。
  assert.equal(
    apply('x.exr', { numberEnabled: true, prefix: 'P_', suffix: '_S', numberPosition: 'suffix', numberPadding: 2 }, 0),
    'P_x_S01.exr',
  );
  assert.equal(
    apply('x.exr', { numberEnabled: true, prefix: 'P_', suffix: '_S', numberPosition: 'prefix', numberPadding: 2 }, 0),
    '01P_x_S.exr',
  );
});

test('规则组合：未启用序号时编号字段不生效；关闭的查找替换不生效', () => {
  assert.equal(
    apply('shot.0100.exr', { numberStart: 5, numberStep: 10, numberPadding: 2, prefix: 'A_' }, 3),
    'A_shot.0100.exr',
  );
  assert.equal(apply('shot.0100.exr', { find: '', replace: 'x', numberEnabled: false }, 3), 'shot.0100.exr');
});

// ---------- 文件名校验 ----------
test('validateFileName：Windows 保留字符、结尾点/空格、空名、.. 均判无效', () => {
  const bad = ['a\\b.txt', 'a/b.txt', 'a:b.txt', 'a*b.txt', 'a?b.txt', 'a"b.txt', 'a<b.txt', 'a>b.txt', 'a|b.txt'];
  bad.forEach((name) => {
    const v = R.validateFileName(name);
    assert.equal(v.ok, false, name + ' 应无效');
    assert.match(v.reason, /保留字符/);
  });
  assert.equal(R.validateFileName('').ok, false);
  assert.equal(R.validateFileName('   ').ok, false);
  assert.equal(R.validateFileName('.').ok, false);
  assert.equal(R.validateFileName('..').ok, false);
  assert.equal(R.validateFileName('ok.').ok, false);
  assert.match(R.validateFileName('ok.').reason, /不能以点或空格结尾/);
  assert.equal(R.validateFileName('ok ').ok, false);
  assert.equal(R.validateFileName('ok. ').ok, false);
  assert.equal(R.validateFileName('ok\t').ok, false);
  assert.equal(R.validateFileName(null).ok, false);
});

test('validateFileName：Windows 保留设备名无效，普通文件名有效', () => {
  ['CON', 'con', 'PRN.txt', 'aux', 'NUL.log', 'COM1', 'com9.exr', 'LPT1.txt', 'lpt9'].forEach((name) => {
    const v = R.validateFileName(name);
    assert.equal(v.ok, false, name + ' 应无效');
    assert.match(v.reason, /保留设备名/);
  });
  [
    'shot.0001.exr',
    'a b.txt',
    'v1.2.mov',
    '.gitignore',
    'CONSOLE.txt',
    'COM10.txt',
    'lpt0.txt',
    '中文 名称.png',
    'a..b.txt',
    'a.b.c.exr',
  ].forEach((name) => {
    const v = R.validateFileName(name);
    assert.equal(v.ok, true, name + ' 应有效：' + v.reason);
  });
});

// ---------- 冲突检测 ----------
test('冲突检测：同一批内目标重名（Windows 不区分大小写），后者标 duplicate', () => {
  const entries = [
    { source: 'C:\\src\\a.txt', target: 'C:\\src\\new.txt', newName: 'new.txt' },
    { source: 'C:\\src\\b.txt', target: 'C:\\src\\NEW.txt', newName: 'NEW.txt' },
    { source: 'C:\\src\\c.txt', target: 'C:\\src\\new.txt', newName: 'new.txt' },
    { source: 'C:\\src\\d.txt', target: 'C:\\src\\other.txt', newName: 'other.txt' },
  ];
  const res = R.detectTargetConflicts(entries, { mode: 'copy', exists: () => false });
  assert.equal(res.length, 4);
  assert.equal(res[0].length, 0);
  assert.deepEqual(
    res[1].map((c) => c.code),
    ['duplicate'],
  );
  assert.match(res[1][0].message, /第 1 项/);
  assert.deepEqual(
    res[2].map((c) => c.code),
    ['duplicate'],
  );
  assert.match(res[2][0].message, /第 1 项/);
  assert.equal(res[3].length, 0);
});

test('冲突检测：无效文件名（保留字符/空名/结尾点）标 invalid，不给无效目标查 exists', () => {
  let existsCalls = 0;
  const entries = [
    { source: 'C:\\src\\a.txt', target: 'C:\\src\\bad?.txt', newName: 'bad?.txt' },
    { source: 'C:\\src\\b.txt', target: 'C:\\src\\', newName: '' },
    { source: 'C:\\src\\c.txt', target: 'C:\\src\\dot.', newName: 'dot.' },
    { source: 'C:\\src\\d.txt', target: 'C:\\src\\ok.txt', newName: 'ok.txt' },
  ];
  const res = R.detectTargetConflicts(entries, {
    mode: 'copy',
    exists: () => {
      existsCalls++;
      return false;
    },
  });
  assert.deepEqual(
    res[0].map((c) => c.code),
    ['invalid'],
  );
  assert.deepEqual(
    res[1].map((c) => c.code),
    ['invalid'],
  );
  assert.equal(res[2][0].code, 'invalid');
  assert.equal(res[3].length, 0);
  assert.equal(existsCalls, 1, '只对通过校验的目标查询 exists');
});

test('冲突检测：复制模式目标已存在 → exists；目标与源相同 → same-source（不静默覆盖源）', () => {
  const entries = [
    { source: 'C:\\src\\a.txt', target: 'C:\\src\\taken.txt', newName: 'taken.txt' },
    { source: 'C:\\src\\a.txt', target: 'C:\\src\\a.txt', newName: 'a.txt' },
    { source: 'C:\\src\\c.txt', target: 'C:\\out\\free.txt', newName: 'free.txt' },
  ];
  const exists = (target) => /taken\.txt$/i.test(target) || /a\.txt$/i.test(target);
  const res = R.detectTargetConflicts(entries, { mode: 'copy', exists });
  assert.deepEqual(
    res[0].map((c) => c.code),
    ['exists'],
  );
  assert.match(res[0][0].message, /不会覆盖/);
  assert.deepEqual(
    res[1].map((c) => c.code),
    ['same-source'],
  );
  assert.equal(res[2].length, 0);
});

test('冲突检测：复制模式目标与源仅大小写不同也视为同文件（same-source）', () => {
  const entries = [{ source: 'C:\\src\\A.txt', target: 'c:/SRC/a.TXT', newName: 'a.TXT' }];
  const res = R.detectTargetConflicts(entries, { mode: 'copy', exists: () => true });
  assert.deepEqual(
    res[0].map((c) => c.code),
    ['same-source'],
  );
});

test('冲突检测：直接重命名 unchanged（新名与原文件名相同）/ exists（目标被占用）/ 仅大小写不同允许', () => {
  const entries = [
    { source: 'C:\\src\\a.txt', target: 'C:\\src\\a.txt', newName: 'a.txt' },
    { source: 'C:\\src\\b.txt', target: 'C:\\src\\taken.txt', newName: 'taken.txt' },
    { source: 'C:\\src\\C.txt', target: 'C:\\src\\c.txt', newName: 'c.txt' },
    { source: 'C:\\src\\d.txt', target: 'C:\\src\\renamed.txt', newName: 'renamed.txt' },
  ];
  const exists = (target) => /taken\.txt$/i.test(target) || /c\.txt$/i.test(target);
  const res = R.detectTargetConflicts(entries, { mode: 'rename', exists });
  assert.deepEqual(
    res[0].map((c) => c.code),
    ['unchanged'],
  );
  assert.deepEqual(
    res[1].map((c) => c.code),
    ['exists'],
  );
  assert.equal(res[2].length, 0, '仅大小写变化是同一个文件，允许重命名');
  assert.equal(res[3].length, 0);
});

test('冲突检测：目标路径叶子与新文件名不一致 → invalid', () => {
  const entries = [{ source: 'C:\\src\\a.txt', target: 'C:\\src\\other.txt', newName: 'new.txt' }];
  const res = R.detectTargetConflicts(entries, { mode: 'copy', exists: () => false });
  assert.equal(res[0][0].code, 'invalid');
});

// ---------- 自然排序 ----------
test('自然排序：数字段按数值比较，不区分大小写且大写优先', () => {
  assert.deepEqual(R.naturalSort(['shot_10.exr', 'shot_2.exr', 'shot_1.exr', 'shot_02.exr']), [
    'shot_1.exr',
    'shot_2.exr',
    'shot_02.exr',
    'shot_10.exr',
  ]);
  assert.deepEqual(R.naturalSort(['a10b', 'a2b', 'a1b']), ['a1b', 'a2b', 'a10b']);
  assert.deepEqual(R.naturalSort(['frame_100.png', 'frame_20.png', 'frame_3.png']), [
    'frame_3.png',
    'frame_20.png',
    'frame_100.png',
  ]);
  assert.ok(R.naturalCompare('file2', 'file10') < 0);
  assert.ok(R.naturalCompare('file2', 'file2') === 0);
  assert.ok(R.naturalCompare('alpha', 'beta') < 0);
  assert.ok(R.naturalCompare('file', 'file2') < 0);
  const src = ['b2', 'b1'];
  assert.deepEqual(R.naturalSort(src), ['b1', 'b2']);
  assert.deepEqual(src, ['b2', 'b1'], 'naturalSort 不修改原数组');
});

// ---------- 路径工具 ----------
test('targetKey / samePath / leafName：Windows 路径不区分大小写、斜杠归一', () => {
  assert.equal(R.targetKey('C:\\Src\\A.txt'), 'c:/src/a.txt');
  assert.equal(R.targetKey('C:/Src/A.txt/'), 'c:/src/a.txt');
  assert.equal(R.samePath('C:\\Src\\A.txt', 'c:/src/a.txt'), true);
  assert.equal(R.samePath('C:\\Src\\A.txt', 'C:\\Src\\B.txt'), false);
  assert.equal(R.leafName('C:\\src\\shot.0001.exr'), 'shot.0001.exr');
  assert.equal(R.leafName('shot.0001.exr'), 'shot.0001.exr');
});

console.log('renameRules: ' + 29 + ' passed');
