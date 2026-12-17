'use strict';
const assert = require('node:assert');
const { MIN_WIDTH, MIN_HEIGHT, fitBrushBounds, defaultBrushBounds } = require('../main/brushBounds');
const displays = [
  { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
  { workArea: { x: 1920, y: 0, width: 1280, height: 1024 } },
];
function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    throw err;
  }
}
test('T17 bounds：合法记录保留，过小尺寸按最小 280×420', () => {
  assert.deepEqual(fitBrushBounds({ x: 1400, y: 100, width: 340, height: 610 }, displays), {
    x: 1400,
    y: 100,
    width: 340,
    height: 610,
  });
  assert.deepEqual(fitBrushBounds({ x: 100, y: 100, width: 50, height: 50 }, displays), {
    x: 100,
    y: 100,
    width: MIN_WIDTH,
    height: MIN_HEIGHT,
  });
});
test('T17 bounds：负坐标/损坏/完全离屏夹回最近可用屏 workArea', () => {
  assert.deepEqual(fitBrushBounds({ x: -99999, y: -99999, width: 320, height: 600 }, displays), {
    x: 0,
    y: 0,
    width: 320,
    height: 600,
  });
  assert.deepEqual(fitBrushBounds({ x: 5000, y: 5000, width: 320, height: 600 }, displays), {
    x: 1920 + 1280 - 320,
    y: 1024 - 600,
    width: 320,
    height: 600,
  });
  assert.deepEqual(fitBrushBounds({ x: 2000, y: 300, width: 320, height: 600 }, displays), {
    x: 2000,
    y: 300,
    width: 320,
    height: 600,
  });
  const dual = [
    { workArea: { x: -1920, y: 0, width: 1920, height: 1040 } },
    { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
  ];
  assert.deepEqual(fitBrushBounds({ x: -1800, y: 50, width: 320, height: 600 }, dual), {
    x: -1800,
    y: 50,
    width: 320,
    height: 600,
  });
  assert.deepEqual(defaultBrushBounds({ x: -1900, y: 50, width: 1280, height: 800 }, dual), {
    x: -608,
    y: 50,
    width: 320,
    height: 600,
  });
  assert.equal(fitBrushBounds({ x: NaN, y: 0, width: 320, height: 600 }, displays), null);
  assert.equal(fitBrushBounds({ x: Infinity, y: 0, width: 320, height: 600 }, displays), null);
  assert.equal(fitBrushBounds({ x: 'bad', y: 1, width: 320, height: 600 }, displays), null);
  assert.equal(fitBrushBounds(null, displays), null);
  assert.equal(fitBrushBounds({ x: 0, y: 0, width: 320, height: 600 }, []), null);
});
test('T17 bounds：超大尺寸不越出所在屏，偏移夹回 workArea', () => {
  assert.deepEqual(fitBrushBounds({ x: 1900, y: 900, width: 5000, height: 5000 }, displays), {
    x: 1920,
    y: 0,
    width: 1280,
    height: 1024,
  });
  assert.deepEqual(fitBrushBounds({ x: 0, y: 0, width: 5000, height: 5000 }, displays), {
    x: 0,
    y: 0,
    width: 1920,
    height: 1040,
  });
});
test('T17 bounds：默认首次宽屏贴主窗右侧 12px，不遮主画面', () => {
  const b = defaultBrushBounds({ x: 100, y: 80, width: 1280, height: 800 }, displays);
  assert.deepEqual(b, { x: 1392, y: 80, width: 320, height: 600 });
  assert.equal(b.x >= 100 + 1280 + 12, true);
  assert.equal(b.x + b.width <= 1920, true);
});
test('T17 bounds：主窗占满/fullscreen 时贴 workArea 右侧但仍完整可见', () => {
  const b = defaultBrushBounds({ x: 0, y: 0, width: 1920, height: 1040 }, displays);
  assert.equal(b.x + b.width <= 1920, true);
  assert.equal(b.x >= 0, true);
  assert.equal(b.y + b.height <= 1040, true);
  assert.deepEqual(defaultBrushBounds(null, displays), { x: 1588, y: 0, width: 320, height: 600 });
  // 评审修正：最大化/占满时右侧放不下，允许覆盖主窗右缘（贴 workArea 右侧），但仍须完整在屏内。
  assert.equal(b.x, 1588);
  const overlapW = Math.max(0, Math.min(b.x + b.width, 1920) - Math.max(b.x, 0));
  assert.equal(overlapW, 320);
  // 极小工作区：不越界，尺寸随 workArea 收缩（即使小于常规最小窗）。
  assert.deepEqual(defaultBrushBounds(null, [{ workArea: { x: 0, y: 0, width: 240, height: 300 } }]), {
    x: 0,
    y: 0,
    width: 240,
    height: 300,
  });
});
test('T17 bounds：多屏间拖动位置保持；主窗在副屏默认放副屏右侧或副屏内', () => {
  assert.deepEqual(fitBrushBounds({ x: 1400, y: 100, width: 320, height: 600 }, displays), {
    x: 1400,
    y: 100,
    width: 320,
    height: 600,
  });
  const b = defaultBrushBounds({ x: 2050, y: 50, width: 1000, height: 700 }, displays);
  assert.equal(b.x >= 1920 && b.x + b.width <= 3200, true);
  assert.equal(b.y >= 0 && b.y + b.height <= 1024, true);
});
