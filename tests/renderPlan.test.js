'use strict';
const assert = require('node:assert');
const { test } = require('node:test');
const R = require('../shared/renderPlan.js');

const BASE_CROP = { left: 0, top: 0, right: 0, bottom: 0 };
const BASE_TRANSFORM = { scale: 1, x: 0, y: 0, rotation: 0 };

function clip(id, type, sourceId, over = {}) {
  return {
    id,
    name: id,
    type,
    sourceId,
    start: 0,
    duration: 10,
    inFrame: 0,
    outFrame: 10,
    opacity: 1,
    crop: { ...BASE_CROP },
    transform: { ...BASE_TRANSFORM },
    keyframes: [],
    disabled: false,
    ...over,
  };
}
function imageClip(id, over = {}) {
  return clip(id, 'images', 'si', over);
}
function videoClip(id, over = {}) {
  return clip(id, 'video', 'sv', over);
}
function fbxClip(id, over = {}) {
  return clip(id, 'fbx', 'sf', over);
}
function seqClip(id, sequenceId, over = {}) {
  return clip(id, 'sequence', '', { sequenceId, ...over });
}
function track(id, type = 'video', over = {}) {
  return { id, name: id, type, muted: false, volume: 100, clips: [], ...over };
}
function imgSource(id = 'si', over = {}) {
  return { id, type: 'images', name: id, alignment: 'automatic', ...over };
}
function videoSource(id = 'sv', over = {}) {
  return { id, type: 'video', name: id, path: '/video/' + id + '.mp4', alignment: 'automatic', ...over };
}
function fbxSource(id = 'sf', over = {}) {
  return { id, type: 'fbx', name: id, alignment: 'automatic', ...over };
}
function project(over = {}) {
  return {
    schemaVersion: 2,
    name: 'p',
    width: 640,
    height: 360,
    fpsValue: 24,
    crop: { ...BASE_CROP },
    tracks: [],
    sources: [],
    sequences: [],
    ...over,
  };
}
const clone = (value) => JSON.parse(JSON.stringify(value));

test('常量与 activeClips：倒序、跳过非视频/静音/禁用、区间左闭右开', () => {
  assert.strictEqual(R.COMPARE_OVERLAY_ALPHA, 0.5);
  assert.strictEqual(R.COMPARE_DIFF_GAIN, 4);
  assert.strictEqual(R.COMPARE_MAX_SIDE, 1280);
  const bottom = track('bottom', 'video', { clips: [imageClip('b1', { start: 0, duration: 10 })] });
  const top = track('top', 'video', { clips: [imageClip('t1', { start: 5, duration: 5 })] });
  const audio = track('audio', 'audio', { clips: [imageClip('a1')] });
  const muted = track('muted', 'video', { muted: true, clips: [imageClip('m1')] });
  const disabled = track('dis', 'video', { clips: [imageClip('d1', { disabled: true })] });
  const tracks = [bottom, top, audio, muted, disabled];
  assert.deepStrictEqual(
    R.activeClips(tracks, 5).map((x) => x.clip.id),
    ['t1', 'b1'],
  );
  assert.deepStrictEqual(R.activeClips(tracks, 10), []);
  assert.deepStrictEqual(
    R.activeClips(tracks, 4.999).map((x) => x.clip.id),
    ['b1'],
  );
  assert.deepStrictEqual(
    R.activeClips(tracks, 9.999).map((x) => x.clip.id),
    ['t1', 'b1'],
  );
  const first = R.activeClips(tracks, 5)[0];
  assert.strictEqual(first.track, top);
  assert.strictEqual(first.clip, top.clips[0]);
  assert.deepStrictEqual(R.activeClips([], 0), []);
});

test('cropSize：无裁剪、四边裁剪与偶尺寸、超限夹紧、最小尺寸', () => {
  assert.deepStrictEqual(R.cropSize(project()), { x: 0, y: 0, width: 640, height: 360 });
  assert.deepStrictEqual(
    R.cropSize(project({ width: 1000, height: 500, crop: { left: 0.1, top: 0.1, right: 0.2, bottom: 0.2 } })),
    { x: 100, y: 50, width: 700, height: 350 },
  );
  assert.deepStrictEqual(R.cropSize(project({ crop: { left: 2, top: 0.9, right: 2, bottom: 0.9 } })), {
    x: 314,
    y: 176,
    width: 12,
    height: 8,
  });
  assert.deepStrictEqual(
    R.cropSize(project({ width: 2, height: 2, crop: { left: 0.49, top: 0.49, right: 0.49, bottom: 0.49 } })),
    { x: 1, y: 1, width: 2, height: 2 },
  );
});

test('montageBoxes：radial/custom/null、2x2、1+2、1+3、center 与未知预设兜底', () => {
  assert.deepStrictEqual(R.montageBoxes('radial', 640, 360), []);
  assert.deepStrictEqual(R.montageBoxes('2x2', 640, 360, [{ x: 0.1, y: 0.2, w: 0.5, h: 0.25 }, null]), [
    { x: 64, y: 72, w: 320, h: 90 },
    { x: 0, y: 0, w: 0, h: 0 },
  ]);
  assert.deepStrictEqual(R.montageBoxes('2x2', 640, 360), [
    { x: 0, y: 0, w: 315, h: 175 },
    { x: 325, y: 0, w: 315, h: 175 },
    { x: 0, y: 185, w: 315, h: 175 },
    { x: 325, y: 185, w: 315, h: 175 },
  ]);
  assert.deepStrictEqual(R.montageBoxes('1+2', 640, 360), [
    { x: 0, y: 0, w: 422, h: 360 },
    { x: 432, y: 0, w: 208, h: 175 },
    { x: 432, y: 185, w: 208, h: 175 },
  ]);
  assert.deepStrictEqual(R.montageBoxes('1+3', 640, 360), [
    { x: 0, y: 0, w: 422, h: 360 },
    { x: 432, y: 0, w: 208, h: 113 },
    { x: 432, y: 123, w: 208, h: 113 },
    { x: 432, y: 246, w: 208, h: 114 },
  ]);
  const center = [
    { x: 147, y: 79, w: 346, h: 202 },
    { x: 18, y: 18, w: 141, h: 86 },
    { x: 481, y: 18, w: 141, h: 86 },
    { x: 18, y: 256, w: 141, h: 86 },
    { x: 481, y: 256, w: 141, h: 86 },
  ];
  assert.deepStrictEqual(R.montageBoxes('center', 640, 360), center);
  assert.deepStrictEqual(R.montageBoxes('unknown-preset', 640, 360), center);
});

test('splitRect/centroid/pointInPolygon：空线集、竖线二分、极小面积丢弃、退化重心', () => {
  const unit = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  assert.deepStrictEqual(R.splitRect([]), [unit]);
  const polys = R.splitRect([{ id: 'v', x1: 0.5, y1: 0, x2: 0.5, y2: 1 }]);
  assert.strictEqual(polys.length, 2);
  assert.deepStrictEqual(polys[0], [
    { x: 0.5, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0.5, y: 1 },
  ]);
  assert.deepStrictEqual(R.centroid(polys[0]), { x: 0.75, y: 0.5 });
  assert.deepStrictEqual(R.centroid(polys[1]), { x: 0.25, y: 0.5 });
  // 面积 0.0001 小于 0.0004 阈值：该次分割结果为空，保留原多边形
  const tiny = R.splitRect([{ id: 'tiny', x1: 0.0001, y1: 0, x2: 0.0001, y2: 1 }]);
  assert.strictEqual(tiny.length, 1);
  assert.strictEqual(R.centroid(unit).x, 0.5);
  assert.strictEqual(R.centroid(unit).y, 0.5);
  // 退化多边形（线）total 约 0 → 固定兜底
  assert.deepStrictEqual(
    R.centroid([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]),
    { x: 0.5, y: 0.5 },
  );
  assert.strictEqual(R.pointInPolygon({ x: 0.75, y: 0.5 }, polys[0]), true);
  assert.strictEqual(R.pointInPolygon({ x: 0.25, y: 0.5 }, polys[0]), false);
  assert.strictEqual(R.pointInPolygon({ x: 0.5, y: 0.5 }, unit), true);
  assert.strictEqual(R.pointInPolygon({ x: 2, y: 2 }, unit), false);
  // 超过 4 条线只取前 4 条
  const many = R.splitRect([
    { id: 'a', x1: 0.5, y1: 0, x2: 0.5, y2: 1 },
    { id: 'b', x1: 0, y1: 0.5, x2: 1, y2: 0.5 },
    { id: 'c', x1: 0.2, y1: 0, x2: 0.2, y2: 1 },
    { id: 'd', x1: 0, y1: 0.8, x2: 1, y2: 0.8 },
    { id: 'ignored', x1: 0.9, y1: 0, x2: 0.9, y2: 1 },
  ]);
  assert.ok(many.length > 1);
  assert.deepStrictEqual(
    many,
    R.splitRect([
      { id: 'a', x1: 0.5, y1: 0, x2: 0.5, y2: 1 },
      { id: 'b', x1: 0, y1: 0.5, x2: 1, y2: 0.5 },
      { id: 'c', x1: 0.2, y1: 0, x2: 0.2, y2: 1 },
      { id: 'd', x1: 0, y1: 0.8, x2: 1, y2: 0.8 },
    ]),
  );
});

test('buildComparePlan：off/无工程/多画面/不足两层返回 null；其余按旧规则拆分 top/bottom', () => {
  assert.strictEqual(R.buildComparePlan(null, 0, 'overlay'), null);
  const two = project({
    sources: [imgSource('si')],
    tracks: [
      track('t1', 'video', { clips: [imageClip('a', { start: 0, duration: 10 })] }),
      track('t2', 'video', { clips: [imageClip('b', { start: 0, duration: 10 })] }),
    ],
  });
  assert.strictEqual(R.buildComparePlan(two, 0, 'off'), null);
  assert.strictEqual(R.buildComparePlan({ ...two, montage: { preset: '2x2' } }, 0, 'overlay'), null);
  assert.strictEqual(R.buildComparePlan(two, 10, 'overlay'), null);
  const one = clone(two);
  one.tracks[1].clips[0].disabled = true;
  assert.strictEqual(R.buildComparePlan(one, 0, 'overlay'), null);
  const fbxOnly = clone(two);
  fbxOnly.tracks[1].clips[0] = fbxClip('b');
  assert.strictEqual(R.buildComparePlan(fbxOnly, 0, 'overlay'), null);
  const mutedTop = clone(two);
  mutedTop.tracks[1].muted = true;
  assert.strictEqual(R.buildComparePlan(mutedTop, 0, 'overlay'), null);

  const overlay = R.buildComparePlan(two, 0, 'overlay');
  assert.strictEqual(overlay.mode, 'overlay');
  assert.strictEqual(overlay.layerCount, 2);
  // active 倒序收集后取末位为 top；这里是 t1 的 a，其余为 t2 的 b
  assert.strictEqual(overlay.topLabel, 't1 · a');
  assert.strictEqual(overlay.bottomLabel, 't2 · b');
  assert.strictEqual(overlay.topProject.tracks.length, 1);
  assert.strictEqual(overlay.topProject.tracks[0].clips[0].id, 'a');
  assert.strictEqual(overlay.topProject.tracks[0].muted, false);
  assert.strictEqual(overlay.bottomProject.tracks.length, 1);
  assert.strictEqual(overlay.bottomProject.tracks[0].clips[0].id, 'b');
  assert.strictEqual(overlay.topProject.reviewSequence, undefined);
  assert.strictEqual(Object.hasOwn(overlay.topProject, 'playQueue'), false);
  assert.strictEqual(Object.hasOwn(overlay.topProject, 'queueEnabled'), false);
  assert.strictEqual(overlay.topProject.schemaVersion, 2);
  assert.strictEqual(R.buildComparePlan(two, 0, 'difference').mode, 'difference');
  // 未识别 mode 按旧实现落到 difference
  assert.strictEqual(R.buildComparePlan(two, 0, 'weird').mode, 'difference');

  const many = project({
    sources: [imgSource('si')],
    tracks: [
      track('t0', 'video', {
        clips: [imageClip('a', { start: 0, duration: 10 }), imageClip('b', { start: 0, duration: 10 })],
      }),
      track('t1', 'video', { clips: [imageClip('c', { start: 0, duration: 10 })] }),
      track('t2', 'video', { clips: [imageClip('d', { start: 0, duration: 10 })] }),
      track('audio', 'audio', { clips: [imageClip('x')] }),
      track('muted', 'video', { muted: true, clips: [imageClip('y')] }),
    ],
  });
  const plan = R.buildComparePlan(many, 0, 'overlay');
  assert.strictEqual(plan.layerCount, 4);
  assert.strictEqual(plan.topLabel, 't0 · b');
  assert.strictEqual(plan.bottomLabel, '其余 3 层合成');
  assert.deepStrictEqual(
    plan.topProject.tracks[0].clips.map((c) => c.id),
    ['b'],
  );
  assert.deepStrictEqual(
    plan.bottomProject.tracks.map((t) => t.clips.map((c) => c.id)),
    [['a'], ['c'], ['d']],
  );
  assert.strictEqual(plan.topProject.tracks[0].muted, false);
  assert.strictEqual(plan.topProject.name, 'p');
});

function directProject() {
  return project({
    fpsValue: 24,
    tracks: [
      track('vt', 'video', {
        clips: [videoClip('vc', { start: 2, duration: 10, inFrame: 4, outFrame: 14 })],
      }),
    ],
    sources: [videoSource('sv')],
  });
}
const MOV = { format: 'mov', crf: 18, preset: 'fast', includeAudio: true };
function withDirect(mutate, options = MOV, runtime) {
  const p = directProject();
  const opts = { ...options };
  if (mutate) mutate(p, opts);
  return R.buildDirectVideoPlan(p, 4, 8, opts, runtime);
}

test('buildDirectVideoPlan：可直通时字段与起止秒换算完整一致（默认 / 边界 / 无 options）', () => {
  assert.deepStrictEqual(withDirect(), {
    source: '/video/sv.mp4',
    startSeconds: 0.25,
    durationSeconds: 4 / 24,
    width: 640,
    height: 360,
    fpsValue: 24,
    crf: 18,
    preset: 'fast',
    includeAudio: true,
    volume: 1,
  });
  // 省略 options → format 非 mov → 不直通；runtime 省略可正常调用
  assert.strictEqual(R.buildDirectVideoPlan(directProject(), 4, 8), null);
  // startFrame=clip.start 且 endFrame=clip 末尾：闭区间边界允许直通
  assert.ok(R.buildDirectVideoPlan(directProject(), 2, 12, { format: 'mov' }));
  const p2 = directProject();
  const ok = R.buildDirectVideoPlan(p2, 2, 12, { format: 'mov' });
  assert.deepStrictEqual(ok, {
    source: '/video/sv.mp4',
    startSeconds: 4 / 24,
    durationSeconds: 10 / 24,
    width: 640,
    height: 360,
    fpsValue: 24,
    crf: undefined,
    preset: undefined,
    includeAudio: true,
    volume: 1,
  });
  // fpsValue 缺省回退 24
  const p3 = directProject();
  delete p3.fpsValue;
  assert.strictEqual(R.buildDirectVideoPlan(p3, 4, 8, { format: 'mov' }).fpsValue, 24);
  // includeAudio=false 与 audioDetached 源允许直通（不带走分离音频）
  const out = withDirect(
    (proj) => {
      proj.sources[0].audioDetached = true;
      proj.tracks[0].clips[0].alignment = 'automatic';
    },
    { ...MOV, includeAudio: false },
  );
  assert.strictEqual(out.includeAudio, false);
  // burnIn none 允许
  assert.ok(withDirect(null, { ...MOV, burnIn: 'none' }));
  // 源缺 alignment 字段按 automatic
  assert.ok(
    withDirect((proj) => {
      delete proj.sources[0].alignment;
    }),
  );
  // clip 的 alignment 优先于源（automatic 时放行）
  assert.ok(
    withDirect((proj) => {
      proj.sources[0].alignment = 'center';
      proj.tracks[0].clips[0].alignment = 'automatic';
    }),
  );
  // 轨道 volume 缺省/null 按 100；masterVolume 缺省/null 按 100
  assert.ok(
    withDirect(
      (proj) => {
        proj.tracks[0].volume = null;
      },
      { ...MOV, masterVolume: null },
    ),
  );
});

test('buildDirectVideoPlan：所有直通拒绝条件逐项返回 null', () => {
  const rejects = [
    ['reviewSequence 非空', (p) => (p.reviewSequence = [{ id: 'r' }])],
    ['montage', (p) => (p.montage = {})],
    ['annotations 非空', (p) => (p.annotations = [{ id: 'a' }])],
    ['工程裁剪非零', (p) => (p.crop = { ...BASE_CROP, left: 0.1 })],
    ['没有视频轨', (p) => (p.tracks = [])],
    ['两条非空视频轨', (p) => p.tracks.push(track('v2', 'video', { clips: [videoClip('x')] }))],
    ['单轨多片段', (p) => p.tracks[0].clips.push(videoClip('x', { start: 20, duration: 5 }))],
    ['含片段的音频轨', (p) => p.tracks.push(track('at', 'audio', { clips: [videoClip('a')] }))],
    ['clip 不是 video', (p) => (p.tracks[0].clips[0].type = 'images')],
    ['clip disabled', (p) => (p.tracks[0].clips[0].disabled = true)],
    ['startFrame 早于 clip.start', null],
    ['endFrame 超出 clip 末尾', null],
    ['transitionIn 存在', (p) => (p.tracks[0].clips[0].transitionIn = { duration: 0 })],
    ['fadeIn', (p) => (p.tracks[0].clips[0].fadeIn = 1)],
    ['fadeOut', (p) => (p.tracks[0].clips[0].fadeOut = 1)],
    ['keyframes 非空', (p) => (p.tracks[0].clips[0].keyframes = [{ frame: 0, opacity: 1 }])],
    ['opacity 非 1', (p) => (p.tracks[0].clips[0].opacity = 0.5)],
    ['clip crop 非零', (p) => (p.tracks[0].clips[0].crop = { ...BASE_CROP, left: 0.1 })],
    ['transform.scale', (p) => (p.tracks[0].clips[0].transform.scale = 1.1)],
    ['transform.x', (p) => (p.tracks[0].clips[0].transform.x = 1)],
    ['transform.y', (p) => (p.tracks[0].clips[0].transform.y = 1)],
    ['transform.rotation', (p) => (p.tracks[0].clips[0].transform.rotation = 1)],
    ['transform.flipX', (p) => (p.tracks[0].clips[0].transform.flipX = true)],
    ['transform.flipY', (p) => (p.tracks[0].clips[0].transform.flipY = true)],
    ['chromaKey 启用', (p) => (p.tracks[0].clips[0].chromaKey = { enabled: true })],
    ['reverse', (p) => (p.tracks[0].clips[0].reverse = true)],
    ['freezeFrame', (p) => (p.tracks[0].clips[0].freezeFrame = true)],
    ['clip.alignment 非 automatic', (p) => (p.tracks[0].clips[0].alignment = 'center')],
    ['source.alignment 非 automatic', (p) => (p.sources[0].alignment = 'center')],
    ['轨道 muted', (p) => (p.tracks[0].muted = true)],
    ['轨道 solo', (p) => (p.tracks[0].solo = true)],
    ['轨道 volume 非 100', (p) => (p.tracks[0].volume = 50)],
    ['源缺失', (p) => (p.sources = [])],
    ['源类型非 video', (p) => (p.sources[0].type = 'images')],
    ['源 path 为空', (p) => (p.sources[0].path = '')],
    ['audioDetached 且包含音频', (p) => (p.sources[0].audioDetached = true)],
  ];
  for (const [name, mutate] of rejects) {
    if (!mutate) continue;
    assert.strictEqual(withDirect(mutate), null, name);
  }
  // 帧范围边界
  assert.strictEqual(R.buildDirectVideoPlan(directProject(), 1, 8, MOV), null, 'startFrame < clip.start');
  assert.strictEqual(R.buildDirectVideoPlan(directProject(), 4, 13, MOV), null, 'endFrame > clip end');
  // 选项 / runtime / 源条件
  assert.strictEqual(withDirect(null, { ...MOV, format: 'mp4' }), null, 'format 非 mov');
  assert.strictEqual(withDirect(null, { ...MOV, burnIn: 'frames' }), null, 'burnIn 非 none');
  assert.strictEqual(withDirect(null, { ...MOV, masterVolume: 50 }), null, 'masterVolume');
  assert.strictEqual(withDirect(null, { ...MOV, muted: true }), null, 'muted');
  assert.strictEqual(withDirect(null, MOV, { disableDirect: true }), null, 'runtime.disableDirect');
  // 允许项：chromaKey 未启用、transform 缺省、clip 空 crop
  assert.ok(
    withDirect((p) => {
      p.tracks[0].clips[0].chromaKey = { enabled: false };
      delete p.tracks[0].clips[0].transform;
    }),
  );
});

test('buildRenderPlan 普通模式：层级顺序、图片/视频层、audioPercent 淡入淡出与音量', () => {
  const p = project({
    tracks: [
      track('bottom', 'video', { volume: 100, clips: [imageClip('b1', { start: 0, duration: 20 })] }),
      track('top', 'video', {
        volume: 80,
        clips: [videoClip('v1', { start: 10, duration: 10, fadeIn: 4, fadeOut: 4 })],
      }),
      track('audio', 'audio', { clips: [videoClip('au')] }),
    ],
    sources: [imgSource('si'), videoSource('sv')],
  });
  const plan = R.buildRenderPlan(p, 10);
  assert.strictEqual(plan.version, 1);
  assert.strictEqual(plan.purpose, 'preview');
  assert.strictEqual(plan.context, 'root');
  assert.strictEqual(plan.frame, 10);
  assert.strictEqual(plan.mode, 'normal');
  assert.deepStrictEqual(plan.canvas, { width: 640, height: 360 });
  assert.deepStrictEqual(plan.crop, { x: 0, y: 0, width: 640, height: 360 });
  assert.deepStrictEqual(plan.decorations, []);
  assert.deepStrictEqual(plan.annotations, { include: false });
  assert.deepStrictEqual(plan.layers, [
    { clipId: 'v1', trackId: 'top', audioPercent: 20 },
    { clipId: 'b1', trackId: 'bottom' },
  ]);
  assert.strictEqual(R.buildRenderPlan(p, 12).layers[0].audioPercent, 60);
  assert.strictEqual(R.buildRenderPlan(p, 16).layers[0].audioPercent, 80);
  assert.strictEqual(R.buildRenderPlan(p, 19).layers[0].audioPercent, 20);
  assert.deepStrictEqual(
    R.buildRenderPlan(p, 9).layers.map((l) => l.clipId),
    ['b1'],
  );
  assert.deepStrictEqual(R.buildRenderPlan(p, 20).layers, []);
});

test('buildRenderPlan 普通模式：缺源/类型不匹配跳过；FBX 给 passBoxToFbx=false 且不看转场；序列走 subplan', () => {
  const p = project({
    tracks: [
      track('t', 'video', {
        clips: [
          imageClip('prev', { start: 0, duration: 10 }),
          imageClip('miss', { start: 10, duration: 10, sourceId: 'nope' }),
          fbxClip('fb', { start: 10, duration: 10, transitionIn: { duration: 3 } }),
          imageClip('img', { start: 10, duration: 10 }),
          videoClip('vid', { start: 10, duration: 10 }),
          imageClip('wrongtype', { start: 10, duration: 10, sourceId: 'sv' }),
        ],
      }),
    ],
    sources: [imgSource('si'), videoSource('sv'), fbxSource('sf')],
  });
  const plan = R.buildRenderPlan(p, 10);
  assert.deepStrictEqual(
    plan.layers.map((l) => l.clipId),
    ['fb', 'img', 'vid'],
  );
  assert.deepStrictEqual(plan.layers[0], { clipId: 'fb', trackId: 't', passBoxToFbx: false });
  assert.strictEqual(Object.hasOwn(plan.layers[0], 'transition'), false);
  assert.deepStrictEqual(plan.layers[1], { clipId: 'img', trackId: 't' });
  assert.deepStrictEqual(plan.layers[2], { clipId: 'vid', trackId: 't', audioPercent: 100 });
  // 缺 sequence 的 sequence clip 被跳过
  const missingSeq = project({
    tracks: [track('t', 'video', { clips: [seqClip('sqc', 'nope')] })],
    sources: [],
  });
  assert.deepStrictEqual(R.buildRenderPlan(missingSeq, 0).layers, []);
});

test('buildRenderPlan 转场：窗口用 transition.duration，duration=0 不触发，帧边界左闭右开', () => {
  const make = (transition, clipOver = {}) =>
    project({
      tracks: [
        track('t', 'video', {
          clips: [
            imageClip('prevA', { start: 0, duration: 10 }),
            imageClip('curr', { start: 10, duration: 10, transitionIn: transition, ...clipOver }),
          ],
        }),
      ],
      sources: [imgSource('si')],
    });
  const dur3 = make({ duration: 3 });
  for (const frame of [10, 11, 12]) {
    const layer = R.buildRenderPlan(dur3, frame).layers[0];
    assert.strictEqual(layer.clipId, 'curr', String(frame));
    assert.deepStrictEqual(layer.transition, { previousClipId: 'prevA' });
    assert.strictEqual(layer.audioPercent, 100);
  }
  for (const frame of [9, 13]) {
    const layer = R.buildRenderPlan(dur3, frame).layers[0];
    assert.strictEqual(layer.clipId, frame === 9 ? 'prevA' : 'curr');
    assert.strictEqual(Object.hasOwn(layer, 'transition'), false);
  }
  const dur0 = make({ duration: 0 });
  assert.strictEqual(Object.hasOwn(R.buildRenderPlan(dur0, 10).layers[0], 'transition'), false);
  const dur25 = make({ duration: 2.5 });
  assert.ok(R.buildRenderPlan(dur25, 12.49).layers[0].transition);
  assert.strictEqual(Object.hasOwn(R.buildRenderPlan(dur25, 12.5).layers[0], 'transition'), false);
  assert.strictEqual(R.buildRenderPlan(dur25, 12).layers[0].transition.previousClipId, 'prevA');
});

test('buildRenderPlan previousClip：并列先出现者胜、更长者胜、间隔仍算、禁用跳过、缺源回落、FBX 可作 previous、视频转场带 audioPercent', () => {
  const withPrev = (clips) =>
    project({
      tracks: [track('t', 'video', { clips })],
      sources: [imgSource('si'), videoSource('sv'), fbxSource('sf')],
    });
  const curr = (over = {}) => imageClip('curr', { start: 10, duration: 10, transitionIn: { duration: 3 }, ...over });
  // 并列同 end=10：先出现的 prevA 胜（严格 >）
  const tie = withPrev([
    imageClip('prevA', { start: 0, duration: 10 }),
    imageClip('prevB', { start: 2, duration: 8 }),
    curr(),
  ]);
  assert.strictEqual(R.buildRenderPlan(tie, 10).layers[0].transition.previousClipId, 'prevA');
  // 更长者后出现仍胜（end8 → end10）
  const longer = withPrev([
    imageClip('prevA', { start: 0, duration: 8 }),
    imageClip('prevB', { start: 2, duration: 8 }),
    curr(),
  ]);
  assert.strictEqual(R.buildRenderPlan(longer, 10).layers[0].transition.previousClipId, 'prevB');
  // 间隔：previous 在 clip.start 前已结束也仍是 previous
  const gap = withPrev([imageClip('prev', { start: 0, duration: 6 }), curr()]);
  assert.strictEqual(R.buildRenderPlan(gap, 10).layers[0].transition.previousClipId, 'prev');
  // 禁用的 previous 跳过
  const disabledPrev = withPrev([imageClip('prev', { start: 0, duration: 10, disabled: true }), curr()]);
  assert.strictEqual(Object.hasOwn(R.buildRenderPlan(disabledPrev, 10).layers[0], 'transition'), false);
  // previous source 缺失 → 回落当前 clip 普通层
  const missingPrevSource = withPrev([imageClip('prev', { start: 0, duration: 10, sourceId: 'nope' }), curr()]);
  const fallback = R.buildRenderPlan(missingPrevSource, 10).layers[0];
  assert.strictEqual(fallback.clipId, 'curr');
  assert.strictEqual(Object.hasOwn(fallback, 'transition'), false);
  // previous 是 FBX：只要 source 存在就走转场层
  const fbxPrev = withPrev([fbxClip('prev', { start: 0, duration: 10 }), curr()]);
  const fbxLayer = R.buildRenderPlan(fbxPrev, 10).layers[0];
  assert.strictEqual(fbxLayer.clipId, 'curr');
  assert.deepStrictEqual(fbxLayer.transition, { previousClipId: 'prev' });
  assert.strictEqual(fbxLayer.audioPercent, 100);
  // 视频转场：audioPercent 由当前 clip 的淡入/轨道音量算出
  const videoTrans = project({
    tracks: [
      track('t', 'video', {
        volume: 80,
        clips: [
          videoClip('prevV', { start: 0, duration: 10 }),
          videoClip('currV', { start: 10, duration: 10, fadeIn: 4, transitionIn: { duration: 3 } }),
        ],
      }),
    ],
    sources: [videoSource('sv')],
  });
  const vt = R.buildRenderPlan(videoTrans, 10).layers[0];
  assert.strictEqual(vt.transition.previousClipId, 'prevV');
  assert.strictEqual(vt.audioPercent, 20);
});

test('buildRenderPlan 序列：localFrame=inFrame+max(0,frame-start)、按 sequence.tracks 取层、subplan 不含标注、转场与 FBX 不进普通序列', () => {
  const seq = {
    id: 'sq',
    name: 'sq',
    tracks: [
      track('st', 'video', {
        clips: [
          imageClip('aImg', { start: 4, duration: 2 }),
          fbxClip('aFbx', { start: 4, duration: 2 }),
          imageClip('prev', { start: 0, duration: 4 }),
        ],
      }),
    ],
  };
  const rootSeq = seqClip('rootSeq', 'sq', { start: 5, duration: 10, inFrame: 2 });
  const p = project({
    tracks: [track('rt', 'video', { clips: [rootSeq] })],
    sources: [imgSource('si'), fbxSource('sf')],
    sequences: [seq],
    annotations: [{ id: 'ann' }],
  });
  const plan = R.buildRenderPlan(p, 7);
  assert.strictEqual(plan.mode, 'normal');
  assert.strictEqual(plan.layers.length, 1);
  const layer = plan.layers[0];
  assert.strictEqual(layer.clipId, 'rootSeq');
  assert.strictEqual(layer.trackId, 'rt');
  assert.strictEqual(Object.hasOwn(layer, 'transition'), false);
  assert.strictEqual(layer.subplan.mode, 'sequence');
  assert.strictEqual(layer.subplan.context, 'sequence');
  assert.strictEqual(layer.subplan.frame, 4);
  assert.deepStrictEqual(
    layer.subplan.layers.map((l) => l.clipId),
    ['aImg'],
  );
  assert.strictEqual(layer.subplan.annotations.include, false);
  assert.strictEqual(plan.annotations.include, true);
  // frame 9 → localFrame 6：4..6 已不活跃
  assert.deepStrictEqual(R.buildRenderPlan(p, 9).layers[0].subplan.layers, []);
  // 根序列 clip 的 transitionIn 不改变「序列层走 subplan」的分派（即使同一 track 有 previous）
  const p2 = clone(p);
  p2.tracks[0].clips.unshift(imageClip('prevRoot', { start: 0, duration: 5 }));
  p2.tracks[0].clips[1].transitionIn = { duration: 3 };
  const l2 = R.buildRenderPlan(p2, 5).layers[0];
  assert.strictEqual(l2.clipId, 'rootSeq');
  assert.strictEqual(Object.hasOwn(l2, 'transition'), false);
  assert.strictEqual(l2.subplan.mode, 'sequence');
});

test('buildRenderPlan context="sequence"：只走 sequence 层（跳过 FBX/转场），正常项目 montage 不在此入口生效', () => {
  const p = project({
    tracks: [
      track('t', 'video', {
        clips: [
          imageClip('img', { start: 0, duration: 5 }),
          fbxClip('fb', { start: 0, duration: 5 }),
          videoClip('vid', { start: 0, duration: 5 }),
        ],
      }),
    ],
    sources: [imgSource('si'), fbxSource('sf'), videoSource('sv')],
    montage: { mode: 'single', baseClipId: 'img' },
    annotations: [{ id: 'ann' }],
  });
  const plan = R.buildRenderPlan(p, 0, { context: 'sequence' });
  assert.strictEqual(plan.mode, 'sequence');
  assert.strictEqual(plan.context, 'sequence');
  assert.deepStrictEqual(plan.annotations, { include: false });
  assert.deepStrictEqual(
    plan.layers.map((l) => l.clipId),
    ['img', 'vid'],
  );
  assert.strictEqual(plan.layers[1].audioPercent, 100);
});

test('buildRenderPlan 根分派：mode 真→montage-new（优先于 radial）；无 mode 且 preset radial→legacy radial；否则 legacy grid', () => {
  const base = project({
    tracks: [track('t', 'video', { clips: [imageClip('base')] })],
    sources: [imgSource('si')],
  });
  assert.strictEqual(
    R.buildRenderPlan({ ...base, montage: { mode: 'single', preset: 'radial', baseClipId: 'base' } }, 0).mode,
    'montage-new',
  );
  assert.strictEqual(
    R.buildRenderPlan({ ...base, montage: { preset: 'radial', slots: ['base'] } }, 0).mode,
    'montage-legacy-radial',
  );
  assert.strictEqual(
    R.buildRenderPlan({ ...base, montage: { preset: '2x2', slots: ['base'] } }, 0).mode,
    'montage-legacy-grid',
  );
  assert.strictEqual(R.buildRenderPlan({ ...base, montage: {} }, 0).mode, 'montage-legacy-grid');
  assert.strictEqual(R.buildRenderPlan({ ...base, montage: { preset: 'radial' } }, 0).mode, 'montage-legacy-radial');
});

test('buildRenderPlan montage-new single：base 活跃即单层（忽略轨道静音），支持 FBX passBoxToFbx=true', () => {
  const p = project({
    tracks: [track('t', 'video', { muted: true, clips: [imageClip('base', { start: 0, duration: 10 })] })],
    sources: [imgSource('si')],
    montage: { mode: 'single', baseClipId: 'base' },
  });
  assert.deepStrictEqual(R.buildRenderPlan(p, 0).layers, [{ clipId: 'base', trackId: 't' }]);
  assert.deepStrictEqual(R.buildRenderPlan(p, 10).layers, []);
  const pFbx = project({
    tracks: [track('t', 'video', { clips: [fbxClip('fb', { start: 0, duration: 10 })] })],
    sources: [fbxSource('sf')],
    montage: { mode: 'single', baseClipId: 'fb' },
  });
  assert.deepStrictEqual(R.buildRenderPlan(pFbx, 0).layers, [{ clipId: 'fb', trackId: 't', passBoxToFbx: true }]);
  const pDisabled = clone(p);
  pDisabled.tracks[0].clips[0].disabled = true;
  assert.deepStrictEqual(R.buildRenderPlan(pDisabled, 0).layers, []);
  assert.deepStrictEqual(R.buildRenderPlan({ ...p, montage: { mode: 'single' } }, 0).layers, []);
});

test('buildRenderPlan montage-new pip：box/圆角/阴影/边框公式、默认值、管道缺失或未活跃分支', () => {
  const p = project({
    tracks: [
      track('t', 'video', {
        clips: [imageClip('base', { start: 0, duration: 10 }), videoClip('pipv', { start: 0, duration: 10 })],
      }),
    ],
    sources: [imgSource('si'), videoSource('sv')],
    montage: {
      mode: 'pip',
      baseClipId: 'base',
      pip: { clipId: 'pipv', x: 0.6, y: 0.1, w: 0.3, h: 0.4, radius: 20, border: false, shadow: false },
    },
  });
  const layers = R.buildRenderPlan(p, 0).layers;
  assert.strictEqual(layers.length, 2);
  assert.deepStrictEqual(layers[0], { clipId: 'base', trackId: 't' });
  assert.deepStrictEqual(layers[1], {
    clipId: 'pipv',
    trackId: 't',
    box: { x: 384, y: 36, w: 192, h: 144 },
    audioPercent: 100,
    pip: {
      x: 384,
      y: 36,
      w: 192,
      h: 144,
      radius: 20,
      shadow: false,
      border: false,
      shadowBlur: 8,
      shadowOffsetY: 2,
      borderWidth: 2,
    },
  });
  // 默认 shadow/border true，radius 取 min（并夹紧）；负 radius → 0
  const p2 = clone(p);
  p2.montage.pip = { clipId: 'pipv', x: 0.05, y: 0.05, w: 0.9, h: 0.9, radius: 999 };
  const pip2 = R.buildRenderPlan(p2, 0).layers[1].pip;
  assert.deepStrictEqual(pip2, {
    x: 32,
    y: 18,
    w: 576,
    h: 324,
    radius: 162,
    shadow: true,
    border: true,
    shadowBlur: 8,
    shadowOffsetY: 2,
    borderWidth: 2,
  });
  p2.montage.pip.radius = -5;
  assert.strictEqual(R.buildRenderPlan(p2, 0).layers[1].pip.radius, 0);
  // pip 未活跃：只剩 base
  const pInactivePip = clone(p);
  pInactivePip.tracks[0].clips[1].start = 20;
  assert.deepStrictEqual(
    R.buildRenderPlan(pInactivePip, 0).layers.map((l) => l.clipId),
    ['base'],
  );
  // base 未活跃：pip 仍单独绘制
  const pInactiveBase = clone(p);
  pInactiveBase.tracks[0].clips[0].start = 20;
  assert.deepStrictEqual(
    R.buildRenderPlan(pInactiveBase, 0).layers.map((l) => l.clipId),
    ['pipv'],
  );
  // pip 缺失 clipId：只剩 base
  const pNoPip = clone(p);
  pNoPip.montage.pip.clipId = 'nope';
  assert.deepStrictEqual(
    R.buildRenderPlan(pNoPip, 0).layers.map((l) => l.clipId),
    ['base'],
  );
});

test('buildRenderPlan montage-new split：按 region.anchor 匹配多边形（回退 index）、多边形 mask 像素坐标、忽略静音', () => {
  const line = { id: 'l1', x1: 0.5, y1: 0, x2: 0.5, y2: 1 };
  const regions = [
    { id: 'rr', clipId: 'right', anchor: { x: 0.75, y: 0.5 } },
    { id: 'rl', clipId: 'left', anchor: { x: 0.25, y: 0.5 } },
  ];
  const p = project({
    tracks: [
      track('t', 'video', {
        muted: true,
        clips: [videoClip('right', { start: 0, duration: 10 }), imageClip('left', { start: 0, duration: 10 })],
      }),
    ],
    sources: [imgSource('si'), videoSource('sv')],
    montage: { mode: 'split', lines: [line], regions },
  });
  const layers = R.buildRenderPlan(p, 0).layers;
  assert.deepStrictEqual(
    layers.map((l) => l.clipId),
    ['right', 'left'],
  );
  assert.deepStrictEqual(layers[0].mask, {
    kind: 'polygon',
    points: [
      { x: 320, y: 0 },
      { x: 640, y: 0 },
      { x: 640, y: 360 },
      { x: 320, y: 360 },
    ],
  });
  assert.strictEqual(layers[0].audioPercent, 0);
  assert.deepStrictEqual(layers[1].mask, {
    kind: 'polygon',
    points: [
      { x: 0, y: 0 },
      { x: 320, y: 0 },
      { x: 320, y: 360 },
      { x: 0, y: 360 },
    ],
  });
  assert.strictEqual(Object.hasOwn(layers[1], 'audioPercent'), false);
  // 无区域命中：regions[index] 兜底；第二条无 region → 跳过
  const pFallback = clone(p);
  pFallback.montage.regions = [{ id: 'only', clipId: 'right', anchor: { x: 2, y: 2 } }];
  assert.deepStrictEqual(
    R.buildRenderPlan(pFallback, 0).layers.map((l) => l.clipId),
    ['right'],
  );
  // 无 lines / regions：整幅矩形一个多边形，clipId 缺失 → 无层
  const pEmpty = clone(p);
  pEmpty.montage = { mode: 'split' };
  assert.deepStrictEqual(R.buildRenderPlan(pEmpty, 0).layers, []);
  // 区域对应 clip 未活跃 → 跳过
  const pInactive = clone(p);
  pInactive.tracks[0].clips[0].start = 20;
  assert.deepStrictEqual(
    R.buildRenderPlan(pInactive, 0).layers.map((l) => l.clipId),
    ['left'],
  );
});

test('buildRenderPlan legacy radial：四角三角 mask、分隔线 decorations 恒在、空 slots 无层', () => {
  const p = project({
    tracks: [
      track('t', 'video', {
        clips: [imageClip('r0', { start: 0, duration: 10 }), videoClip('r2', { start: 0, duration: 10 })],
      }),
    ],
    sources: [imgSource('si'), videoSource('sv')],
    montage: { preset: 'radial', slots: ['r0', null, 'r2', 'missing'] },
  });
  const plan = R.buildRenderPlan(p, 0);
  assert.strictEqual(plan.mode, 'montage-legacy-radial');
  assert.strictEqual(plan.layers.length, 2);
  assert.deepStrictEqual(plan.layers[0].mask, {
    kind: 'polygon',
    points: [
      { x: 320, y: 180 },
      { x: 0, y: 0 },
      { x: 640, y: 0 },
    ],
  });
  assert.deepStrictEqual(plan.layers[1].mask, {
    kind: 'polygon',
    points: [
      { x: 320, y: 180 },
      { x: 640, y: 360 },
      { x: 0, y: 360 },
    ],
  });
  const deco = [
    {
      kind: 'radial-separators',
      cx: 320,
      cy: 180,
      corners: [
        { x: 0, y: 0 },
        { x: 640, y: 0 },
        { x: 640, y: 360 },
        { x: 0, y: 360 },
      ],
    },
  ];
  assert.deepStrictEqual(plan.decorations, deco);
  const empty = clone(p);
  empty.montage.slots = [];
  const emptyPlan = R.buildRenderPlan(empty, 0);
  assert.deepStrictEqual(emptyPlan.layers, []);
  assert.deepStrictEqual(emptyPlan.decorations, deco);
});

test('buildRenderPlan legacy grid：默认 2x2、center 顺序、自定义 boxes/null 跳过、FBX 不传 box、静音轨仍可画', () => {
  const p = project({
    tracks: [
      track('tm', 'video', {
        muted: true,
        clips: [imageClip('g0', { start: 0, duration: 10 }), fbxClip('g1', { start: 0, duration: 10 })],
      }),
      track('tv', 'video', {
        clips: [
          videoClip('g2', { start: 0, duration: 10 }),
          imageClip('g3', { start: 0, duration: 10, disabled: true }),
          imageClip('g4', { start: 0, duration: 10 }),
        ],
      }),
    ],
    sources: [imgSource('si'), fbxSource('sf'), videoSource('sv')],
    montage: { slots: ['g0', 'g1', 'g2', 'g3'] },
  });
  const plan = R.buildRenderPlan(p, 0);
  assert.strictEqual(plan.mode, 'montage-legacy-grid');
  assert.deepStrictEqual(plan.layers, [
    { clipId: 'g0', trackId: 'tm', box: { x: 0, y: 0, w: 315, h: 175 } },
    { clipId: 'g1', trackId: 'tm', box: { x: 325, y: 0, w: 315, h: 175 }, passBoxToFbx: false },
    { clipId: 'g2', trackId: 'tv', box: { x: 0, y: 185, w: 315, h: 175 }, audioPercent: 100 },
  ]);
  const pCenter = project({
    tracks: [
      track('t', 'video', {
        clips: [imageClip('a0'), imageClip('a1'), imageClip('a2'), imageClip('a3'), imageClip('a4')],
      }),
    ],
    sources: [imgSource('si')],
    montage: { preset: 'center', slots: ['a0', 'a1', 'a2', 'a3', 'a4'] },
  });
  const centerLayers = R.buildRenderPlan(pCenter, 0).layers;
  assert.deepStrictEqual(
    centerLayers.map((l) => l.clipId),
    ['a1', 'a2', 'a3', 'a4', 'a0'],
  );
  assert.deepStrictEqual(
    centerLayers.map((l) => l.box),
    [
      { x: 18, y: 18, w: 141, h: 86 },
      { x: 481, y: 18, w: 141, h: 86 },
      { x: 18, y: 256, w: 141, h: 86 },
      { x: 481, y: 256, w: 141, h: 86 },
      { x: 147, y: 79, w: 346, h: 202 },
    ],
  );
  const pCustom = project({
    tracks: [track('t', 'video', { clips: [imageClip('c0'), imageClip('c1')] })],
    sources: [imgSource('si')],
    montage: {
      preset: '2x2',
      slots: ['c0', 'c1'],
      boxes: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, null],
    },
  });
  // 注意：montageBoxes 会把 boxes 中 null 映射为 {0,0,0,0}，故 c1 仍会产出零尺寸 box 的层（旧行为）
  assert.deepStrictEqual(R.buildRenderPlan(pCustom, 0).layers, [
    { clipId: 'c0', trackId: 't', box: { x: 64, y: 36, w: 128, h: 72 } },
    { clipId: 'c1', trackId: 't', box: { x: 0, y: 0, w: 0, h: 0 } },
  ]);
});

test('buildRenderPlan 嵌套：sequence.montage 合成 synthetic 作用域、内嵌非 montage 序列用 sequence.tracks 查找并继承 audio scope', () => {
  const aVid = videoClip('aVid', { start: 0, duration: 10, fadeIn: 2 });
  const aImg = imageClip('aImg', { start: 0, duration: 10 });
  const seqA = {
    id: 'seqA',
    name: 'A',
    tracks: [track('at', 'video', { volume: 80, clips: [aVid, aImg] })],
  };
  const bBase = imageClip('bBase', { start: 0, duration: 10 });
  const bNest = seqClip('bNest', 'seqA', { start: 0, duration: 10, inFrame: 0 });
  const seqB = {
    id: 'seqB',
    name: 'B',
    tracks: [track('bt', 'video', { volume: 100, clips: [bBase, bNest] })],
    montage: { mode: 'pip', baseClipId: 'bBase', pip: { clipId: 'bNest', x: 0, y: 0, w: 0.5, h: 0.5 } },
  };
  const rootSeq = seqClip('rootSeq', 'seqB', { start: 0, duration: 10, inFrame: 0 });
  const soloRoot = track('soloRoot', 'video', {
    solo: true,
    volume: 100,
    clips: [imageClip('soloClip', { start: 0, duration: 10 })],
  });
  const p = project({
    tracks: [soloRoot, track('rootT', 'video', { clips: [rootSeq] })],
    sources: [imgSource('si'), videoSource('sv')],
    sequences: [seqA, seqB],
    annotations: [{ id: 'ann' }],
  });
  const root = R.buildRenderPlan(p, 0);
  assert.strictEqual(root.layers.length, 2);
  assert.strictEqual(root.layers[0].clipId, 'rootSeq');
  const montage = root.layers[0].subplan;
  assert.strictEqual(montage.mode, 'sequence-montage');
  assert.strictEqual(montage.context, 'sequence');
  assert.strictEqual(montage.annotations.include, false);
  assert.strictEqual(montage.layers.length, 2);
  assert.strictEqual(montage.layers[0].clipId, 'bBase');
  const pipLayer = montage.layers[1];
  assert.strictEqual(pipLayer.clipId, 'bNest');
  assert.deepStrictEqual(pipLayer.box, { x: 0, y: 0, w: 320, h: 180 });
  assert.strictEqual(pipLayer.audioPercent, undefined);
  const nested = pipLayer.subplan;
  assert.strictEqual(nested.mode, 'sequence');
  assert.strictEqual(nested.context, 'sequence');
  assert.deepStrictEqual(
    nested.layers.map((l) => l.clipId),
    ['aVid', 'aImg'],
  );
  // 根 solo 不影响 sequence.montage 内部：audio scope 换成 synthetic；at.volume=80 * fadeIn (0+1)/2 = 40
  assert.strictEqual(nested.layers[0].audioPercent, 40);
  assert.strictEqual(nested.layers[0].trackId, 'at');
  // 根层 soloClip 是图片层，不带 audioPercent
  assert.strictEqual(root.layers[1].clipId, 'soloClip');
  assert.strictEqual(Object.hasOwn(root.layers[1], 'audioPercent'), false);
  // frame 5：nested audio = 80（淡入结束）
  const root5 = R.buildRenderPlan(p, 5);
  assert.strictEqual(root5.layers[0].subplan.frame, 5);
  assert.strictEqual(root5.layers[0].subplan.layers[1].subplan.frame, 5);
  assert.strictEqual(root5.layers[0].subplan.layers[1].subplan.layers[0].audioPercent, 80);

  // 非 montage 序列：audio scope 继承根（根有 solo → at 非 solo → 0；去掉根 solo → 40）
  const pDirect = clone(p);
  pDirect.sequences = [seqA];
  pDirect.tracks[1].clips = [seqClip('rootSeqA', 'seqA', { start: 0, duration: 10, inFrame: 0 })];
  const direct = R.buildRenderPlan(pDirect, 0);
  assert.strictEqual(direct.layers[0].subplan.mode, 'sequence');
  assert.strictEqual(direct.layers[0].subplan.layers[0].clipId, 'aVid');
  assert.strictEqual(direct.layers[0].subplan.layers[0].audioPercent, 0);
  pDirect.tracks[0].solo = false;
  const direct2 = R.buildRenderPlan(pDirect, 0);
  assert.strictEqual(direct2.layers[0].subplan.layers[0].audioPercent, 40);
  assert.strictEqual(direct2.layers[1].clipId, 'soloClip');
});

test('buildRenderPlan 选项：purpose/includeAnnotations 默认与透传、canvas 最小 2x2、context 默认 root、annotations 空数组', () => {
  const p = project({
    width: 1,
    height: 0,
    tracks: [],
    sources: [],
    annotations: [{ id: 'a' }],
  });
  const plan = R.buildRenderPlan(p, 3, { purpose: 'export', includeAnnotations: false });
  assert.strictEqual(plan.version, 1);
  assert.strictEqual(plan.frame, 3);
  assert.strictEqual(plan.purpose, 'export');
  assert.strictEqual(plan.context, 'root');
  assert.deepStrictEqual(plan.canvas, { width: 2, height: 2 });
  assert.deepStrictEqual(plan.crop, { x: 0, y: 0, width: 2, height: 2 });
  assert.deepStrictEqual(plan.layers, []);
  assert.deepStrictEqual(plan.annotations, { include: false });
  assert.strictEqual(R.buildRenderPlan(p, 3, { purpose: 'weird' }).purpose, 'preview');
  assert.strictEqual(R.buildRenderPlan(p, 3).annotations.include, true);
  const pNoAnn = clone(p);
  pNoAnn.annotations = [];
  assert.strictEqual(R.buildRenderPlan(pNoAnn, 3).annotations.include, false);
  const pUndefAnn = clone(p);
  delete pUndefAnn.annotations;
  assert.strictEqual(R.buildRenderPlan(pUndefAnn, 3).annotations.include, false);
  assert.strictEqual(R.buildRenderPlan(p, 3, { context: 'weird' }).context, 'root');
});
