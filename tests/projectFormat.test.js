'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const F = require('../main/projectFormat.js');

const baseDir = path.join(os.tmpdir(), 'p3b format base');

function expectCode(fn, code, pattern) {
  assert.throws(fn, (error) => {
    assert.equal(error.code, code);
    if (pattern) assert.match(error.message, pattern);
    return true;
  });
}

function legacyProject(over = {}) {
  return {
    version: 1,
    name: '旧工程',
    playQueue: ['c1'],
    queueEnabled: true,
    sources: [],
    tracks: [],
    ...over,
  };
}

function fileText(project, extra = {}) {
  return JSON.stringify({ format: F.FORMAT, formatVersion: 1, project, ...extra });
}

test('asRelative / asAbsolute：baseDir 内相对化、外部不相对化、空格路径与相对路径解析', () => {
  const inside = path.join(baseDir, 'sources', 'a b.png');
  assert.equal(F.asRelative(inside, baseDir), './sources/a b.png');
  assert.equal(F.asRelative(path.join(baseDir, 'top.ptproj'), baseDir), './top.ptproj');
  assert.equal(F.asRelative(baseDir, baseDir), null);
  assert.equal(F.asRelative(path.join(baseDir, '..', 'outside.png'), baseDir), null);
  assert.equal(F.asRelative(path.resolve('D:/other-dir/x.png'), baseDir), null);
  assert.equal(F.asAbsolute(inside, baseDir), inside);
  assert.equal(F.asAbsolute('./sources/a b.png', baseDir), inside);
  assert.equal(F.asAbsolute('sources/a b.png', baseDir), inside);
  assert.equal(F.asAbsolute('', baseDir), null);
  assert.equal(F.asAbsolute(null, baseDir), null);
});

test('stripRuntime：source/asset 运行态 URL 与 baseDir 外缓存路径被删除，内部缓存与 waveform 相对化，不改入参', () => {
  const project = {
    schemaVersion: 2,
    sources: [
      {
        id: 'seq-1',
        type: 'images',
        path: path.join(baseDir, 'shots', 'seq'),
        url: 'http://x',
        proxyUrl: 'blob:proxy',
        thumbUrl: 'blob:thumb',
        waveformUrl: 'blob:wav',
        waveformPath: path.join(baseDir, 'audio', 'w.wav'),
        proxyPath: path.join(baseDir, 'cache', 'p.webp'),
        thumbPath: path.resolve('D:/outside-cache/t.webp'),
        assets: [
          {
            id: 'a1',
            path: path.join(baseDir, 'shots', 'seq', '001.png'),
            originalUrl: 'blob:o',
            proxyUrl: 'blob:p',
            thumbUrl: 'blob:t',
            proxyPath: path.join(baseDir, 'cache', 'a1.webp'),
            thumbPath: path.join(baseDir, 'cache', 'a1t.webp'),
          },
          {
            id: 'a2',
            path: path.resolve('D:/outside-shots/002.png'),
            proxyPath: path.resolve('D:/outside-cache/a2.webp'),
            thumbPath: path.resolve('D:/outside-cache/a2t.webp'),
            originalUrl: 'blob:o2',
          },
        ],
      },
      {
        id: 'vid-1',
        type: 'video',
        path: path.join(baseDir, 'v', 'a.mov'),
        proxyPath: path.join(baseDir, 'c', 'v.mp4'),
        thumbPath: path.resolve('D:/out/vt.webp'),
        proxyUrl: 'blob:vp',
        thumbUrl: 'blob:vt',
      },
      {
        id: 'aud-1',
        type: 'audio',
        path: path.resolve('D:/out/a.wav'),
        waveformPath: path.join(baseDir, 'c', 'a.wav'),
        waveformUrl: 'blob:aw',
      },
    ],
  };
  const before = JSON.stringify(project);
  const out = F.stripRuntime(project, baseDir);
  assert.equal(JSON.stringify(project), before);
  const img = out.sources[0];
  assert.equal(img.path, './shots/seq');
  assert.equal(img.proxyPath, './cache/p.webp');
  assert.equal(Object.hasOwn(img, 'thumbPath'), false);
  assert.equal(img.waveformPath, './audio/w.wav');
  for (const key of ['url', 'proxyUrl', 'thumbUrl', 'waveformUrl']) assert.equal(Object.hasOwn(img, key), false);
  assert.equal(img.assets[0].path, './shots/seq/001.png');
  assert.equal(img.assets[0].proxyPath, './cache/a1.webp');
  assert.equal(img.assets[0].thumbPath, './cache/a1t.webp');
  for (const key of ['originalUrl', 'proxyUrl', 'thumbUrl']) assert.equal(Object.hasOwn(img.assets[0], key), false);
  assert.equal(img.assets[1].path, path.resolve('D:/outside-shots/002.png'));
  assert.equal(Object.hasOwn(img.assets[1], 'proxyPath'), false);
  assert.equal(Object.hasOwn(img.assets[1], 'thumbPath'), false);
  assert.equal(Object.hasOwn(img.assets[1], 'originalUrl'), false);
  const vid = out.sources[1];
  assert.equal(vid.path, './v/a.mov');
  assert.equal(vid.proxyPath, './c/v.mp4');
  assert.equal(Object.hasOwn(vid, 'thumbPath'), false);
  assert.equal(Object.hasOwn(vid, 'proxyUrl'), false);
  const aud = out.sources[2];
  assert.equal(aud.path, path.resolve('D:/out/a.wav'));
  assert.equal(aud.waveformPath, './c/a.wav');
  assert.equal(Object.hasOwn(aud, 'waveformUrl'), false);
});

test('buildProjectFilePayload：迁移后写信封 v2，savedAt 支持 Date/字符串/缺省', () => {
  const project = legacyProject({
    sources: [{ id: 's1', type: 'images', path: path.join(baseDir, 'a', 'b.png'), url: 'blob:x', assets: [] }],
  });
  const payload = F.buildProjectFilePayload(project, baseDir, new Date('2026-12-19T00:00:00.000Z'));
  assert.equal(payload.format, '1-2-player-project');
  assert.equal(payload.formatVersion, 1);
  assert.equal(payload.schemaVersion, 2);
  assert.equal(payload.savedAt, '2026-12-19T00:00:00.000Z');
  assert.equal(payload.project.schemaVersion, 2);
  assert.equal(Object.hasOwn(payload.project, 'version'), false);
  assert.equal(Object.hasOwn(payload.project, 'playQueue'), false);
  assert.equal(Object.hasOwn(payload.project, 'queueEnabled'), false);
  assert.equal(payload.project.sources[0].path, './a/b.png');
  assert.equal(Object.hasOwn(payload.project.sources[0], 'url'), false);
  assert.equal(
    F.buildProjectFilePayload(project, baseDir, '2026-01-01T00:00:00.000Z').savedAt,
    '2026-01-01T00:00:00.000Z',
  );
  assert.match(F.buildProjectFilePayload(project, baseDir).savedAt, /^\d{4}-\d{2}-\d{2}T/);
  expectCode(() => F.buildProjectFilePayload({ schemaVersion: 99 }, baseDir), 'PROJECT_TOO_NEW');
});

test('parseProjectFileText：空/坏 JSON/BOM/根非对象/非工程/缺工程/formatVersion 非法', () => {
  for (const bad of [null, undefined, '', '   ', '{', 'not json']) {
    expectCode(() => F.parseProjectFileText(bad), 'PROJECT_INVALID', /不是有效的 JSON/);
  }
  for (const root of [[], 1, 'x', true]) {
    expectCode(() => F.parseProjectFileText(JSON.stringify(root)), 'PROJECT_INVALID', /根内容不是对象/);
  }
  expectCode(
    () => F.parseProjectFileText(JSON.stringify({ format: 'other', formatVersion: 1, project: {} })),
    'PROJECT_INVALID',
    /不是 1-2-Player 工程文件/,
  );
  expectCode(
    () => F.parseProjectFileText(JSON.stringify({ format: F.FORMAT, formatVersion: 1 })),
    'PROJECT_INVALID',
    /缺少工程数据/,
  );
  expectCode(
    () => F.parseProjectFileText(JSON.stringify({ format: F.FORMAT, formatVersion: 1, project: [] })),
    'PROJECT_INVALID',
    /缺少工程数据/,
  );
  expectCode(
    () => F.parseProjectFileText(JSON.stringify({ format: F.FORMAT, formatVersion: 1, project: null })),
    'PROJECT_INVALID',
    /缺少工程数据/,
  );
  for (const fv of [undefined, 0, -1, 1.5, '1', null, true]) {
    expectCode(
      () =>
        F.parseProjectFileText(JSON.stringify({ format: F.FORMAT, formatVersion: fv, project: { schemaVersion: 2 } })),
      'PROJECT_INVALID',
      /formatVersion 无效/,
    );
  }
  const bom = '\uFEFF' + fileText({ schemaVersion: 2, name: '带 BOM' });
  assert.equal(F.parseProjectFileText(bom).project.name, '带 BOM');
});

test('parseProjectFileText：过新版本（formatVersion/根 schema/project schema）一律 PROJECT_TOO_NEW', () => {
  expectCode(
    () => F.parseProjectFileText(JSON.stringify({ format: F.FORMAT, formatVersion: 2, project: { schemaVersion: 2 } })),
    'PROJECT_TOO_NEW',
    /版本过新.*升级 1-2-Player/,
  );
  expectCode(() => F.parseProjectFileText(fileText({ schemaVersion: 2 }, { schemaVersion: 3 })), 'PROJECT_TOO_NEW');
  expectCode(() => F.parseProjectFileText(fileText({ schemaVersion: 3 })), 'PROJECT_TOO_NEW');
  expectCode(() => F.parseProjectFileText(fileText({ schemaVersion: 3 }, { schemaVersion: 3 })), 'PROJECT_TOO_NEW');
});

test('parseProjectFileText：版本标记非法/根与 project 不一致/缺版本号', () => {
  for (const rootValue of [0, -1, 1.5, '2', null, true]) {
    expectCode(
      () =>
        F.parseProjectFileText(
          JSON.stringify({
            format: F.FORMAT,
            formatVersion: 1,
            schemaVersion: rootValue,
            project: { schemaVersion: 1 },
          }),
        ),
      'PROJECT_INVALID',
      /版本标记无效/,
    );
  }
  for (const projectValue of [0, -1, 1.5, '2', null, true]) {
    expectCode(
      () => F.parseProjectFileText(fileText({ schemaVersion: projectValue })),
      'PROJECT_INVALID',
      /版本标记无效/,
    );
  }
  expectCode(
    () => F.parseProjectFileText(fileText({ schemaVersion: 2 }, { schemaVersion: 1 })),
    'PROJECT_INVALID',
    /版本标记不一致/,
  );
  expectCode(
    () => F.parseProjectFileText(fileText({ schemaVersion: 1 }, { schemaVersion: 2 })),
    'PROJECT_INVALID',
    /版本标记不一致/,
  );
});

test('parseProjectFileText：v1 旧工程迁移到 v2，v2 保持；混合 v2 旧字段被剥；根仅前置预检', () => {
  const v1 = F.parseProjectFileText(fileText(legacyProject({ tracks: [{ id: 't1', clips: [{ id: 'c1' }] }] })));
  assert.equal(v1.fromVersion, 1);
  assert.equal(v1.schemaVersion, 2);
  assert.equal(v1.migrated, true);
  assert.equal(v1.project.schemaVersion, 2);
  for (const key of ['version', 'playQueue', 'queueEnabled']) assert.equal(Object.hasOwn(v1.project, key), false);
  assert.equal(v1.project.tracks[0].clips[0].id, 'c1');
  assert.equal(JSON.stringify(v1).includes('playQueue'), false);

  const v2 = F.parseProjectFileText(fileText({ schemaVersion: 2, name: 'v2 工程' }));
  assert.equal(v2.fromVersion, 2);
  assert.equal(v2.migrated, false);
  assert.equal(v2.project.name, 'v2 工程');

  const mixed = F.parseProjectFileText(
    fileText({ schemaVersion: 2, version: 1, playQueue: ['x'], queueEnabled: true, keep: 1 }),
  );
  assert.equal(mixed.migrated, false);
  assert.equal(Object.hasOwn(mixed.project, 'playQueue'), false);
  assert.equal(mixed.project.keep, 1);

  const noRoot = F.parseProjectFileText(fileText({ schemaVersion: 2, name: '无根标记' }));
  assert.equal(noRoot.project.name, '无根标记');
  const root2 = F.parseProjectFileText(fileText({ schemaVersion: 2, name: '根2' }, { schemaVersion: 2 }));
  assert.equal(root2.migrated, false);
  const root1v1 = F.parseProjectFileText(
    JSON.stringify({ format: F.FORMAT, formatVersion: 1, schemaVersion: 1, project: legacyProject() }),
  );
  assert.equal(root1v1.migrated, true);
});

test('parseSessionData：空/坏根/缺 project/root 版本非法 → rejected invalid（带中文提示）', () => {
  for (const bad of [null, undefined, [], 1, 'x', true, {}, { version: 1 }, { project: null }, { project: [] }]) {
    const r = F.parseSessionData(bad, baseDir);
    assert.equal(r.rejected, true);
    assert.equal(r.reason, 'invalid');
    assert.match(r.message, /上次会话已损坏，未恢复（原文件已保留）/);
  }
  for (const v of [0, -1, 1.5, '1', null, true, 2.5]) {
    const r = F.parseSessionData({ version: v, project: { schemaVersion: 1 } }, baseDir);
    assert.equal(r.rejected, true);
    assert.equal(r.reason, 'invalid');
  }
});

test('parseSessionData：过新 session（根 version>2 / project schema>2）→ rejected too-new；不返回 project', () => {
  for (const data of [
    { version: 3, project: { schemaVersion: 2, name: 'future' } },
    { version: 99, project: { schemaVersion: 2 } },
  ]) {
    const r = F.parseSessionData(data, baseDir);
    assert.equal(r.rejected, true);
    assert.equal(r.reason, 'too-new');
    assert.match(r.message, /上次会话来自更新版本，未恢复（原文件已保留）/);
    assert.equal(Object.hasOwn(r, 'project'), false);
  }
  for (const data of [
    { version: 1, project: { schemaVersion: 3 } },
    { version: 2, project: { schemaVersion: 3 } },
    { project: { schemaVersion: 4 } },
  ]) {
    const r = F.parseSessionData(data, baseDir);
    assert.equal(r.rejected, true);
    assert.equal(r.reason, 'too-new');
  }
});

test('parseSessionData：v2 根要求 project schemaVersion===2；其它组合判损坏', () => {
  for (const project of [{ version: 1 }, {}, { schemaVersion: 1 }, { schemaVersion: '2' }, []]) {
    const r = F.parseSessionData({ version: 2, project }, baseDir);
    assert.equal(r.rejected, true);
    assert.equal(r.reason, 'invalid');
  }
  for (const projectSchema of [0, -1, 1.5, '2', true]) {
    const r = F.parseSessionData({ version: 1, project: { schemaVersion: projectSchema } }, baseDir);
    assert.equal(r.rejected, true);
    assert.equal(r.reason, 'invalid');
  }
});

test('parseSessionData：无版本/version 1 旧会话可读并迁移；savedAt 归一；剥离运行态与旧字段', () => {
  const legacy = {
    savedAt: 123,
    project: legacyProject({
      sources: [{ id: 's1', type: 'video', path: path.join(baseDir, 'a.mov'), url: 'blob:u' }],
    }),
  };
  for (const data of [legacy, { ...legacy, version: 1 }]) {
    const r = F.parseSessionData(data, baseDir);
    assert.equal(r.rejected, undefined);
    assert.equal(r.savedAt, 123);
    assert.equal(r.schemaVersion, 2);
    assert.equal(r.migrated, true);
    assert.equal(r.project.schemaVersion, 2);
    assert.equal(Object.hasOwn(r.project, 'playQueue'), false);
    assert.equal(Object.hasOwn(r.project, 'version'), false);
    assert.equal(r.project.sources[0].path, './a.mov');
    assert.equal(Object.hasOwn(r.project.sources[0], 'url'), false);
  }
  const v2 = F.parseSessionData({ version: 2, savedAt: '456', project: { schemaVersion: 2, name: '新会话' } }, baseDir);
  assert.equal(v2.rejected, undefined);
  assert.equal(v2.savedAt, 456);
  assert.equal(v2.migrated, false);
  assert.equal(v2.project.name, '新会话');
  for (const savedAt of [undefined, null, 'nope', {}, Number.NaN]) {
    const r = F.parseSessionData({ version: 2, savedAt, project: { schemaVersion: 2 } }, baseDir);
    assert.equal(r.savedAt, 0);
  }
});

test('prepareSessionProject：保存前迁移、剥旧字段与运行态；不修改入参', () => {
  const input = legacyProject({
    sources: [{ id: 's1', type: 'images', path: path.join(baseDir, 'x.png'), url: 'blob:u', assets: [] }],
  });
  const snapshot = JSON.stringify(input);
  const out = F.prepareSessionProject(input, baseDir);
  assert.equal(out.schemaVersion, 2);
  assert.equal(Object.hasOwn(out, 'version'), false);
  assert.equal(Object.hasOwn(out, 'playQueue'), false);
  assert.equal(out.sources[0].path, './x.png');
  assert.equal(Object.hasOwn(out.sources[0], 'url'), false);
  assert.equal(JSON.stringify(input), snapshot);
  expectCode(() => F.prepareSessionProject({ schemaVersion: 5 }, baseDir), 'PROJECT_TOO_NEW');
});

test('probeCachedDerived：图片按根顺序探测 webp 优先 png、thumb 独立命中、只读 exists 不创建目录', () => {
  const roots = [path.join(baseDir, 'cache'), path.join(baseDir, 'cache-alt')];
  const existing = new Set([
    path.join(roots[0], 'seq-1', 'proxy', 'a1.webp'),
    path.join(roots[0], 'seq-1', 'thumb', 'a1.png'),
    path.join(roots[1], 'seq-1', 'proxy', 'a2.png'),
    path.join(roots[1], 'seq-1', 'thumb', 'a2.webp'),
    path.join(roots[1], 'seq-1', 'proxy', 'a3.webp'),
  ]);
  const calls = [];
  const exists = (p) => {
    calls.push(p);
    return existing.has(p);
  };
  const source = { id: 'seq-1', type: 'images', assets: [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }, { id: 'a4' }] };
  const out = F.probeCachedDerived(source, roots, exists);
  const byId = Object.fromEntries(out.assets.map((a) => [a.assetId, a]));
  assert.deepEqual(byId.a1, {
    assetId: 'a1',
    proxyPath: path.join(roots[0], 'seq-1', 'proxy', 'a1.webp'),
    thumbPath: path.join(roots[0], 'seq-1', 'thumb', 'a1.png'),
  });
  assert.deepEqual(byId.a2, {
    assetId: 'a2',
    proxyPath: path.join(roots[1], 'seq-1', 'proxy', 'a2.png'),
    thumbPath: path.join(roots[1], 'seq-1', 'thumb', 'a2.webp'),
  });
  assert.deepEqual(byId.a3, { assetId: 'a3', proxyPath: path.join(roots[1], 'seq-1', 'proxy', 'a3.webp') });
  assert.equal(Object.hasOwn(byId, 'a4'), false);
  assert.equal(out.assets.length, 3);
  assert.ok(calls.length > 0);
  assert.deepEqual(F.probeCachedDerived({ id: 'seq-empty', type: 'images', assets: [] }, roots, exists), {
    assets: [],
  });
});

test('probeCachedDerived：视频按根顺序探测 proxy.mp4/thumb.webp；非图片/视频返回空对象', () => {
  const roots = [path.join(baseDir, 'cache'), path.join(baseDir, 'cache-alt')];
  const existing = new Set([
    path.join(roots[1], 'videos-v1', 'proxy.mp4'),
    path.join(roots[1], 'videos-v1', 'thumb.webp'),
  ]);
  const out = F.probeCachedDerived({ id: 'v1', type: 'video' }, roots, (p) => existing.has(p));
  assert.deepEqual(out, {
    proxyPath: path.join(roots[1], 'videos-v1', 'proxy.mp4'),
    thumbPath: path.join(roots[1], 'videos-v1', 'thumb.webp'),
  });
  assert.deepEqual(
    F.probeCachedDerived({ id: 'v2', type: 'video' }, roots, () => false),
    {},
  );
  assert.deepEqual(
    F.probeCachedDerived({ id: 'a1', type: 'audio' }, roots, () => true),
    {},
  );
  assert.deepEqual(
    F.probeCachedDerived({ id: 'f1', type: 'fbx' }, roots, () => true),
    {},
  );
});

test('fixtures 1.2.5 / 1.3.0：旧工程打开→迁移→保存→重解析往返保真、旧键清除、相对路径保留', () => {
  const dir = path.join(__dirname, 'fixtures', 'projects');
  const dirBase = path.join(os.tmpdir(), 'p3b fixture base');
  const raw125 = fs.readFileSync(path.join(dir, 'legacy-1.2.5.ptproj'), 'utf8');
  const raw130 = fs.readFileSync(path.join(dir, 'legacy-1.3.0.ptproj'), 'utf8');
  const r125 = F.parseProjectFileText(raw125);
  assert.equal(r125.migrated, true);
  assert.equal(r125.fromVersion, 1);
  assert.equal(r125.project.schemaVersion, 2);
  assert.equal(Object.hasOwn(r125.project, 'playQueue'), false);
  assert.equal(Object.hasOwn(r125.project, 'queueEnabled'), false);
  assert.equal(Object.hasOwn(r125.project, 'version'), false);
  assert.equal(r125.project.name, '旧工程 1.2.5（脱敏夹具）');
  assert.equal(r125.project.tracks[0].clips.length, 2);
  assert.equal(Object.hasOwn(r125.project.tracks[0].clips[0], 'crop'), false);
  assert.equal(r125.project.tracks[0].clips[1].crop.left, 0.1);
  assert.equal(r125.project.tracks[0].clips[1].keyframes.length, 1);
  assert.equal(r125.project.sequences[0].tracks[0].clips[0].id, 'clip-nested');
  assert.equal(r125.project.reviewSequence[0].clipId, 'clip-a');
  assert.equal(r125.project.sources[0].assets[0].path, './media/shot.0001.png');

  const r130 = F.parseProjectFileText(raw130);
  assert.equal(r130.migrated, true);
  assert.equal(r130.project.montage.preset, '2x2');
  assert.deepEqual(r130.project.montage.slots, ['clip-a', 'clip-b']);
  assert.equal(r130.project.annotations[0].tool, 'pen');
  assert.equal(r130.project.annotations[0].points.length, 2);
  assert.equal(r130.project.markers[0].note, '旧标记');
  assert.equal(r130.project.exportRange.end, 4);

  for (const parsed of [r125, r130]) {
    const payload = F.buildProjectFilePayload(parsed.project, dirBase);
    assert.equal(payload.format, F.FORMAT);
    assert.equal(payload.formatVersion, F.FORMAT_VERSION);
    assert.equal(payload.schemaVersion, 2);
    assert.equal(payload.project.schemaVersion, 2);
    assert.equal(Object.hasOwn(payload.project, 'playQueue'), false);
    assert.equal(Object.hasOwn(payload.project, 'queueEnabled'), false);
    assert.equal(Object.hasOwn(payload.project, 'version'), false);
    assert.equal(JSON.stringify(payload.project).includes('file:///'), false);
    assert.equal(Object.hasOwn(payload.project.sources[0].assets[0], 'originalUrl'), false);
    const again = F.parseProjectFileText(JSON.stringify(payload));
    assert.equal(again.migrated, false);
    assert.deepEqual(again.project, payload.project);
  }
  // 迁移幂等：已迁移对象再迁移不改变字段。
  assert.deepEqual(JSON.parse(JSON.stringify(r125.project)), r125.project);
  assert.deepEqual(require('../shared/projectMigration.js').migrateProject(r125.project), r125.project);
});
