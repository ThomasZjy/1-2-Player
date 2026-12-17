'use strict';
const assert = require('node:assert');
const CK = require('../shared/chromaKey');
function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    throw err;
  }
}
function px(r, g, b, a) {
  return new Uint8ClampedArray([r, g, b, a === undefined ? 255 : a]);
}

test('normalizeChromaKey：默认值/大小写/短色值/边界钳制/非法回退', () => {
  assert.equal(CK.normalizeChromaKey(null), null);
  assert.equal(CK.normalizeChromaKey('x'), null);
  const d = CK.normalizeChromaKey({});
  assert.deepEqual(d, { enabled: true, color: '#00B140', tolerance: 44, softness: 14, spill: 60 });
  assert.equal(CK.normalizeChromaKey({ color: '#0b0' }).color, '#00BB00');
  assert.equal(CK.normalizeChromaKey({ color: 'nope' }).color, '#00B140');
  assert.equal(CK.normalizeChromaKey({ enabled: false }).enabled, false);
  assert.equal(CK.normalizeChromaKey({ tolerance: 999, softness: -3, spill: NaN }).tolerance, 100);
  assert.equal(CK.normalizeChromaKey({ softness: -3 }).softness, 0);
  assert.equal(CK.normalizeChromaKey({ spill: 'bad' }).spill, 60);
  assert.deepEqual(CK.defaultChromaKey({ color: CK.BLUE_COLOR }), {
    enabled: true,
    color: '#0047BB',
    tolerance: 44,
    softness: 14,
    spill: 60,
  });
});

test('绿幕默认参数：键色与纯绿 alpha=0，白/肤色/红/黄主体保留且不变色', () => {
  const samples = [
    ['key', [0, 177, 64]],
    ['pureGreen', [0, 255, 0]],
    ['white', [255, 255, 255]],
    ['skin', [224, 172, 140]],
    ['red', [224, 40, 40]],
    ['yellow', [244, 208, 44]],
    ['blue', [44, 72, 224]],
  ];
  const data = new Uint8ClampedArray(samples.length * 4);
  samples.forEach((s, i) => data.set([s[1][0], s[1][1], s[1][2], 255], i * 4));
  const st = CK.applyChromaKey(data, { enabled: true, color: CK.GREEN_COLOR });
  assert.deepEqual(
    samples.map((s, i) => [s[0], data[i * 4 + 3]]),
    [
      ['key', 0],
      ['pureGreen', 0],
      ['white', 255],
      ['skin', 255],
      ['red', 255],
      ['yellow', 255],
      ['blue', 255],
    ],
  );
  assert.equal(st.keyed, 2);
  assert.equal(st.skipped, false);
  // 保留像素颜色不变
  for (let i = 2; i < samples.length; i++) assert.deepEqual(Array.from(data.slice(i * 4, i * 4 + 3)), samples[i][1]);
});

test('蓝幕默认参数：键色与纯蓝 alpha=0，白/红/肤色保留', () => {
  const data = new Uint8ClampedArray([
    0, 0, 255, 255, 0, 71, 187, 255, 255, 255, 255, 255, 224, 40, 40, 255, 224, 172, 140, 255,
  ]);
  const st = CK.applyChromaKey(data, { enabled: true, color: CK.BLUE_COLOR });
  assert.deepEqual([data[3], data[7], data[11], data[15], data[19]], [0, 0, 255, 255, 255]);
  assert.equal(st.keyed, 2);
});

test('软边：过渡带内的像素按 smoothstep 部分透明，不是硬切', () => {
  const data = px(130, 170, 80);
  const st = CK.applyChromaKey(data, { enabled: true, color: CK.GREEN_COLOR });
  assert.ok(data[3] > 100 && data[3] < 250, 'alpha should be partial: ' + data[3]);
  assert.ok(st.partial >= 1);
  assert.equal(st.keyed, 0);
});

test('溢色抑制：保留像素的键色主通道被压回另两通道较大值方向；spill=0 不处理', () => {
  const a = px(180, 190, 120);
  CK.applyChromaKey(a, { enabled: true, color: CK.GREEN_COLOR, spill: 60 });
  assert.equal(a[0], 180);
  assert.equal(a[2], 120);
  assert.equal(a[1], 184);
  const b = px(180, 190, 120);
  CK.applyChromaKey(b, { enabled: true, color: CK.GREEN_COLOR, spill: 100 });
  assert.equal(b[1], 180);
  const c = px(180, 190, 120);
  CK.applyChromaKey(c, { enabled: true, color: CK.GREEN_COLOR, spill: 0 });
  assert.equal(c[1], 190);
  const blueSpill = px(120, 150, 220);
  CK.applyChromaKey(blueSpill, { enabled: true, color: CK.BLUE_COLOR, spill: 60 });
  assert.equal(blueSpill[2], 178);
});

test('关闭 / 非对象 / 近灰键 / alpha=0：不改动像素且标记 skipped', () => {
  const off = new Uint8ClampedArray([0, 177, 64, 255, 255, 255, 255, 128]);
  const s1 = CK.applyChromaKey(off, { enabled: false, color: CK.GREEN_COLOR });
  assert.deepEqual(Array.from(off), [0, 177, 64, 255, 255, 255, 255, 128]);
  assert.equal(s1.skipped, true);
  const gray = new Uint8ClampedArray([200, 0, 100, 255]);
  const s2 = CK.applyChromaKey(gray, { enabled: true, color: '#808080' });
  assert.deepEqual(Array.from(gray), [200, 0, 100, 255]);
  assert.equal(s2.skipped, true);
  assert.equal(CK.keyColorInfo({ color: '#7F7F7F' }), null);
  const zero = new Uint8ClampedArray([0, 177, 64, 0, 0, 0, 0, 0]);
  CK.applyChromaKey(zero, { enabled: true, color: CK.GREEN_COLOR });
  assert.deepEqual(Array.from(zero), [0, 177, 64, 0, 0, 0, 0, 0]);
  const empty = CK.applyChromaKey(new Uint8ClampedArray(0), { enabled: true, color: CK.GREEN_COLOR });
  assert.equal(empty.total, 0);
});

test('容差越大键掉的相近色越多；柔边影响过渡带', () => {
  // 偏黄绿 (120,180,60)：色度 (.333,.5,.167)，与绿键距离约 .286 → 低容差保留，高容差键掉
  const lo = px(120, 180, 60);
  CK.applyChromaKey(lo, { enabled: true, color: CK.GREEN_COLOR, tolerance: 10, spill: 0 });
  assert.equal(lo[3], 255);
  const hi = px(120, 180, 60);
  CK.applyChromaKey(hi, { enabled: true, color: CK.GREEN_COLOR, tolerance: 80, spill: 0 });
  assert.equal(hi[3], 0);
});

test('性能：3840x2160 RGBA（绿幕 + 20% 主体）逐像素抠像耗时', () => {
  const w = 3840,
    h = 2160;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const subject = p % 5 === 0;
    data[i] = subject ? 224 : 0;
    data[i + 1] = subject ? 172 : 177;
    data[i + 2] = subject ? 140 : 64;
    data[i + 3] = 255;
  }
  const t0 = process.hrtime.bigint();
  const st = CK.applyChromaKey(data, { enabled: true, color: CK.GREEN_COLOR });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(
    '  4K key ms = ' + ms.toFixed(1) + ' (total ' + st.total + ', keyed ' + st.keyed + ', partial ' + st.partial + ')',
  );
  assert.equal(st.total, w * h);
  assert.ok(ms < 3000, '4K key too slow: ' + ms);
});

test('逐帧一致性：同一输入重复处理结果一致（纯函数、不共享可变状态）', () => {
  const base = [0, 177, 64, 255, 130, 170, 80, 255, 255, 255, 255, 255, 180, 190, 120, 255];
  const a = new Uint8ClampedArray(base);
  const b = new Uint8ClampedArray(base);
  CK.applyChromaKey(a, { color: CK.GREEN_COLOR });
  CK.applyChromaKey(b, { color: CK.GREEN_COLOR });
  assert.deepEqual(Array.from(a), Array.from(b));
});
