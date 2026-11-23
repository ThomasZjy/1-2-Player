'use strict';

const assert = require('node:assert');
const { outputExtension, normalizeOutput } = require('../main/outputPath');

function test(name, fn) {
  try {
    fn();
    console.log('ok - ' + name);
  } catch (err) {
    console.error('FAIL - ' + name);
    throw err;
  }
}

test('outputExtension 带点号', () => {
  assert.equal(outputExtension('mkv'), '.mkv');
  assert.equal(outputExtension('webm'), '.webm');
});

test('缺失扩展名时补目标容器扩展名', () => {
  assert.equal(normalizeOutput('D:\\out\\2222', 'mkv'), 'D:\\out\\2222.mkv');
  assert.equal(normalizeOutput('/tmp/clip', 'webm'), '/tmp/clip.webm');
});

test('扩展名与容器不符时替换', () => {
  assert.equal(normalizeOutput('/tmp/clip.avi', 'mp4'), '/tmp/clip.mp4');
  assert.equal(normalizeOutput('C:\\a.b\\c.d.mov', 'mkv'), 'C:\\a.b\\c.d.mkv');
});

test('扩展名已正确时原样返回（大小写不敏感）', () => {
  assert.equal(normalizeOutput('/tmp/clip.MKV', 'mkv'), '/tmp/clip.MKV');
  assert.equal(normalizeOutput('/tmp/clip.mkv', 'mkv'), '/tmp/clip.mkv');
});

test('目录名里带点号不会被误判为扩展名', () => {
  assert.equal(normalizeOutput('/tmp/v1.2/clip', 'mov'), '/tmp/v1.2/clip.mov');
});

console.log('outputPath: 5 passed');
