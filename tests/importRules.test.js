'use strict';
const assert = require('node:assert');
const { test } = require('node:test');
const R = require('../shared/importRules.js');

test('扩展名表与原 App 常量逐项一致', () => {
  assert.deepStrictEqual(R.VIDEO_EXTENSIONS, ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi']);
  assert.deepStrictEqual(R.AUDIO_EXTENSIONS, ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg']);
  assert.deepStrictEqual(R.FBX_EXTENSIONS, ['fbx']);
  assert.deepStrictEqual(R.PSD_EXTENSIONS, ['psd']);
  assert.deepStrictEqual(R.IMAGE_EXTENSIONS, ['png', 'jpg', 'jpeg', 'tga', 'tif', 'tiff', 'bmp', 'webp', 'exr', 'dpx']);
});

test('isXPath：大小写、目录含点、隐藏文件、末尾点、无扩展名', () => {
  for (const value of ['a.png', 'b/c.JPG', 'x.TiFf', 'seq.0001.exr', 'p.dpx'])
    assert.equal(R.isImagePath(value), true, value);
  for (const value of ['a.mp4', 'b.wav', 'c.fbx', 'd.psd', 'dir.v/file', '.hidden', 'a.png.', 'noext', '']) {
    assert.equal(R.isImagePath(value), false, value);
  }
  assert.equal(R.isVideoPath('A.MOV'), true);
  assert.equal(R.isVideoPath('a.webm'), true);
  assert.equal(R.isVideoPath('a.png'), false);
  assert.equal(R.isAudioPath('a.FLAC'), true);
  assert.equal(R.isAudioPath('a.wav'), true);
  assert.equal(R.isAudioPath('a.mp4'), false);
  assert.equal(R.isFbxPath('A.FBX'), true);
  assert.equal(R.isFbxPath('a.fbx.bak'), false);
  assert.equal(R.isPsdPath('poster.PSD'), true);
  assert.equal(R.isPsdPath('poster.png'), false);
});

test('classifyDroppedPaths：保持原顺序/重复项；PSD 与未知扩展名进 images', () => {
  const paths = [
    'a.mp4',
    'b.WAV',
    'c.fbx',
    'd.psd',
    'e.png',
    'f.unknown',
    'dir.v/file',
    '.hidden',
    'a.png.',
    'noext',
    'a.mp4',
  ];
  const g = R.classifyDroppedPaths(paths);
  assert.deepStrictEqual(g.videos, ['a.mp4', 'a.mp4']);
  assert.deepStrictEqual(g.audios, ['b.WAV']);
  assert.deepStrictEqual(g.fbxes, ['c.fbx']);
  assert.deepStrictEqual(g.psds, ['d.psd']);
  assert.deepStrictEqual(g.images, ['d.psd', 'e.png', 'f.unknown', 'dir.v/file', '.hidden', 'a.png.', 'noext']);
});

test('classifyDroppedPaths：空/非法输入返回空组；单 PSD 同时出现在 psds 与 images', () => {
  assert.deepStrictEqual(R.classifyDroppedPaths([]), { videos: [], audios: [], fbxes: [], psds: [], images: [] });
  assert.deepStrictEqual(R.classifyDroppedPaths(undefined), {
    videos: [],
    audios: [],
    fbxes: [],
    psds: [],
    images: [],
  });
  const g = R.classifyDroppedPaths(['x.psd', 'y.mp3']);
  assert.deepStrictEqual(g.psds, ['x.psd']);
  assert.deepStrictEqual(g.images, ['x.psd']);
  assert.deepStrictEqual(g.audios, ['y.mp3']);
});

test('placementDialogDefaults：镜像 App 四参数（library 优先、多源非音频 new、audio/单源 auto、currentFrame 透传）', () => {
  assert.deepStrictEqual(
    R.placementDialogDefaults({ intent: 'library', kind: 'video', sourceCount: 5, currentFrame: 12 }),
    {
      defaultMode: 'sequence',
      defaultTarget: 'library',
      defaultStart: 12,
    },
  );
  assert.deepStrictEqual(
    R.placementDialogDefaults({ intent: 'library', kind: 'audio', sourceCount: 1, currentFrame: 0 }),
    {
      defaultMode: 'sequence',
      defaultTarget: 'library',
      defaultStart: 0,
    },
  );
  assert.deepStrictEqual(
    R.placementDialogDefaults({ intent: 'timeline', kind: 'video', sourceCount: 2, currentFrame: 7 }),
    {
      defaultMode: 'sequence',
      defaultTarget: 'new',
      defaultStart: 7,
    },
  );
  assert.deepStrictEqual(
    R.placementDialogDefaults({ intent: 'timeline', kind: 'images', sourceCount: 3, currentFrame: 0 }),
    {
      defaultMode: 'sequence',
      defaultTarget: 'new',
      defaultStart: 0,
    },
  );
  assert.deepStrictEqual(
    R.placementDialogDefaults({ intent: 'timeline', kind: 'audio', sourceCount: 3, currentFrame: 5 }),
    {
      defaultMode: 'sequence',
      defaultTarget: 'auto',
      defaultStart: 5,
    },
  );
  assert.deepStrictEqual(
    R.placementDialogDefaults({ intent: 'timeline', kind: 'single', sourceCount: 1, currentFrame: 1 }),
    {
      defaultMode: 'sequence',
      defaultTarget: 'auto',
      defaultStart: 1,
    },
  );
  assert.deepStrictEqual(
    R.placementDialogDefaults({ intent: 'timeline', kind: 'fbx', sourceCount: 2, currentFrame: 23 }),
    {
      defaultMode: 'sequence',
      defaultTarget: 'new',
      defaultStart: 23,
    },
  );
});
