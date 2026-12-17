'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { readImageMeta } = require('../main/imageMeta');

async function main() {
  const exr = await readImageMeta(path.join(__dirname, '..', 'testdata', 'exr', 'shot_0001.exr'));
  assert.ok(exr, 'EXR meta');
  assert.equal(exr.width, 320);
  assert.equal(exr.height, 180);
  assert.equal(exr.hasAlpha, true);

  const dpx = await readImageMeta(path.join(__dirname, '..', 'testdata', 'dpx', 'shot_0001.dpx'));
  assert.ok(dpx, 'DPX meta');
  assert.equal(dpx.width, 320);
  assert.equal(dpx.height, 180);
  assert.equal(dpx.hasAlpha, false);

  console.log('imageMeta: 6 assertions passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
