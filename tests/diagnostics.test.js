'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const d = require('../shared/diagnostics.js');

const root = path.join(__dirname, '..');

test('diagnostics sanitize：Windows 盘符路径（含空格）与中文提示', () => {
  const text = d.sanitize('打开 C:\\Users\\zhang\\My Project\\a.mov，失败');
  assert.equal(text, '打开 <路径>，失败');
  assert.ok(!text.includes('zhang'));
  assert.ok(!text.includes('My Project'));
});

test('diagnostics sanitize：正斜杠、file URL、JSON 转义、UNC', () => {
  assert.equal(d.sanitize('C:/Users/zhang/My Project/a.mov'), '<路径>');
  assert.equal(d.sanitize('file:///C:/Users/zhang/My%20Project/a.mov'), '<路径>');
  assert.equal(d.sanitize('\\\\server\\share\\My Folder\\a.mov'), '<路径>');
  const jsonLine = JSON.stringify({ path: 'C:\\Users\\zhang\\My Project\\a.mov', ok: true });
  const safeJson = d.sanitize(jsonLine);
  assert.ok(safeJson.includes('<路径>'));
  assert.ok(!safeJson.includes('zhang'));
  assert.equal(JSON.parse(safeJson).ok, true);

  const text = 'raw "C:\\\\Users\\\\zhang\\\\My Project\\\\a.mov" 与 "\\\\server\\\\share\\\\My Folder\\\\a.mov"';
  const safe = d.sanitize(text);
  assert.ok(!safe.includes('zhang'));
  assert.ok(!safe.includes('share'));
  assert.ok(safe.includes('<路径>'));
});

test('diagnostics sanitize：POSIX /home 等含空格路径（整串与嵌入）', () => {
  assert.equal(d.sanitize('/home/alice/My Project/a.mov'), '<路径>');
  assert.equal(d.sanitize('见 /home/alice/My Project/a.mov，结束'), '见 <路径>，结束');
  assert.equal(d.sanitize(' /Users/alice/a.png'), ' <路径>');
  assert.ok(!d.sanitize(' /Users/alice/a.png').includes('alice'));
});

test('diagnostics sanitize：不误伤相对路径、时间戳、http(s) URL 主机', () => {
  assert.equal(d.sanitize('assets/proxy/a.webp'), 'assets/proxy/a.webp');
  assert.equal(d.sanitize('./a.mov'), './a.mov');
  assert.equal(d.sanitize('cache/videos-x/a.mp4'), 'cache/videos-x/a.mp4');
  assert.equal(d.sanitize('2026-12-19T02:00:00.000Z'), '2026-12-19T02:00:00.000Z');
  assert.equal(d.sanitize('https://example.com/home/user/page'), 'https://example.com/home/user/page');
  assert.equal(d.sanitize('https://example.com/docs/Users/guide'), 'https://example.com/docs/Users/guide');
});

test('diagnostics sanitizeDeep：递归、键不改、非字符串保留', () => {
  const input = {
    message: '打开 C:\\Users\\zhang\\My Project\\a.mov，失败',
    nested: { list: ['/home/alice/x y.png', 3, null, true], relative: 'cache/a.webp' },
    'C:\\temp\\key': 1,
  };
  const out = d.sanitizeDeep(input);
  assert.equal(out.message, '打开 <路径>，失败');
  assert.equal(out.nested.list[0], '<路径>');
  assert.equal(out.nested.list[1], 3);
  assert.equal(out.nested.list[2], null);
  assert.equal(out.nested.list[3], true);
  assert.equal(out.nested.relative, 'cache/a.webp');
  assert.equal(out['C:\\temp\\key'], 1);
  assert.notEqual(out, input);
  assert.ok(!JSON.stringify(out).includes('zhang'));
});

test('diagnostics sanitizeLogText：JSONL 逐行结构化脱敏、坏行回退文本', () => {
  const jsonl = [
    JSON.stringify({
      time: '2026-12-19T02:00:00.000Z',
      level: 'info',
      message: '保存 C:\\Users\\zhang\\My Project\\a.ptproj',
    }),
    '',
    '纯文本 C:/Users/zhang/My Project/a.mov 失败',
    JSON.stringify({ nested: { p: '/home/alice/a b/c.png' } }),
  ].join('\n');
  const out = d.sanitizeLogText(jsonl);
  assert.ok(out.includes('"level":"info"'));
  assert.ok(out.includes('<路径>'));
  assert.ok(!out.includes('zhang'));
  assert.ok(!out.includes('alice'));
  const all = out.split('\n');
  assert.equal(JSON.parse(all[0]).level, 'info');
  assert.equal(all[1], '');
  assert.ok(all[2].includes('<路径>'));
  assert.ok(!all[2].includes('zhang'));
  assert.equal(JSON.parse(all[3]).nested.p, '<路径>');
});

function makeProject(overrides = {}) {
  const clips = [];
  for (let i = 0; i < 205; i += 1) {
    clips.push({ id: 'c' + i, type: 'video', sourceId: 's0', start: i * 2, duration: 2, inFrame: 0 });
  }
  const sources = [];
  for (let i = 0; i < 205; i += 1) {
    sources.push({
      id: 's' + i,
      type: 'video',
      name: '素材' + i + '.mov',
      path: 'C:\\Users\\zhang\\My Project\\素材' + i + '.mov',
    });
  }
  return {
    schemaVersion: 2,
    name: '工程 A',
    fps: 24,
    fpsValue: 25,
    width: 1920,
    height: 1080,
    tracks: [
      { id: 'v1', type: 'video', name: '视频 1', muted: false, volume: 100, clips },
      {
        id: 'a1',
        type: 'audio',
        name: '音频 1',
        muted: false,
        volume: 100,
        clips: [{ start: 10, duration: 30, inFrame: 0 }],
      },
    ],
    sources,
    annotations: [{ id: 'a' }, { id: 'b' }],
    markers: [{ id: 'm' }],
    sequences: [{ id: 'seq1', tracks: [{ type: 'video', clips: [{ start: 0, duration: 30, inFrame: 2 }] }] }],
    reviewSequence: [
      { in: 0, out: 24 },
      { in: 2, out: 12 },
    ],
    ...overrides,
  };
}

test('diagnostics buildProjectSummary：口径、上限与 schemaVersion', () => {
  const project = makeProject();
  const summary = d.buildProjectSummary(project);
  assert.equal(summary.schemaVersion, 2);
  assert.equal(summary.name, '工程 A');
  assert.equal(summary.fps, '24');
  assert.equal(summary.fpsValue, 25);
  assert.equal(summary.width, 1920);
  assert.equal(summary.height, 1080);
  assert.equal(summary.trackCount, 2);
  assert.equal(summary.tracks[0].type, 'video');
  assert.equal(summary.tracks[0].clipCount, 205);
  assert.equal(summary.tracks[1].type, 'audio');
  assert.equal(summary.tracks[1].clipCount, 1);
  assert.equal(summary.clipCount, 206);
  assert.equal(summary.clips.length, 200);
  assert.deepEqual(Object.keys(summary.clips[0]).sort(), ['duration', 'inFrame', 'sourceId', 'start', 'type']);
  assert.equal(summary.sources.length, 200);
  assert.deepEqual(Object.keys(summary.sources[0]).sort(), ['id', 'name', 'type']);
  assert.ok(!JSON.stringify(summary).includes('zhang'));
  assert.ok(!JSON.stringify(summary).includes('My Project'));
  assert.equal(summary.annotationCount, 2);
  assert.equal(summary.markerCount, 1);
  assert.equal(summary.sequenceCount, 1);
  assert.deepEqual(summary.sequences, [{ trackCount: 1, clipCount: 1 }]);
  assert.equal(summary.reviewSequenceCount, 2);
  assert.equal(summary.durationSeconds, 410);
  assert.equal(summary.sequencesMaxDurationSeconds, 30);
  assert.equal(summary.reviewSequenceMaxDurationSeconds, 34);
  assert.equal(d.buildProjectSummary({ tracks: [], sources: [] }).schemaVersion, 1);
  assert.equal(d.buildProjectSummary({ tracks: [] }).reviewSequenceMaxDurationSeconds, null);
  assert.equal(d.buildProjectSummary({ tracks: [] }).sequencesMaxDurationSeconds, 0);
});

test('diagnostics 摘要文字与 UI 说明：诚实隐私声明、本地不上传', () => {
  const readme = d.buildDiagnosticsReadme({ generatedAt: '2026-12-19T02:00:00.000Z', version: '1.3.4' });
  assert.ok(readme.includes('仅在本机生成，不上传'));
  assert.ok(readme.includes('不包含任何素材文件、画面截图或缩略图'));
  assert.ok(readme.includes('素材文件名'));
  assert.ok(readme.includes('sourceId'));
  assert.ok(readme.includes('已替换为 <路径>'));
  assert.ok(readme.includes('2026-12-19T02:00:00.000Z'));
  assert.ok(readme.includes('1.3.4'));
  assert.ok(d.DIAGNOSTICS_UI_NOTE.includes('不上传'));
  assert.ok(d.DIAGNOSTICS_UI_NOTE.includes('路径已脱敏'));
  assert.ok(d.DIAGNOSTICS_UI_NOTE.includes('sourceId'));
  assert.ok(d.DIAGNOSTICS_UI_NOTE.includes('不含素材画面'));
});

test('main/diagnostics 接线：递归脱敏、结构化日志、privacy 与本地 zip（无网络）', () => {
  const src = fs.readFileSync(path.join(root, 'main', 'diagnostics.js'), 'utf8');
  assert.ok(src.includes("require('../shared/diagnostics.js')"));
  assert.ok(src.includes('sanitizeDeep(manifest)'));
  assert.ok(src.includes('sanitizeLogText(text)'));
  assert.ok(src.includes('sanitizeDeep(settings)'));
  assert.ok(src.includes('sanitizeDeep(summary)'));
  assert.ok(src.includes('buildDiagnosticsReadme'));
  assert.ok(src.includes('buildProjectSummary'));
  assert.ok(src.includes('projectSchemaVersion: 2'));
  assert.ok(src.includes('localOnly: true, uploaded: false, includesMedia: false'));
  assert.ok(!/require\(['"](?:https?|net|dgram|tls)['"]\)/.test(src));
  assert.ok(!/\bfetch\s*\(/.test(src));
  assert.ok(!/XMLHttpRequest|WebSocket/.test(src));

  const app = fs.readFileSync(path.join(root, 'src-react', 'App.tsx'), 'utf8');
  const settings = fs.readFileSync(path.join(root, 'src-react', 'components', 'SettingsDialog.tsx'), 'utf8');
  assert.ok(app.includes('buildProjectSummary(project)'));
  assert.ok(settings.includes('buildProjectSummary(project)'));
  assert.ok(settings.includes('DIAGNOSTICS_UI_NOTE'));
  assert.ok(
    !app.includes('const clips = project.tracks.flatMap((track) => track.clips);\n          const projectSummary = {'),
  );
  assert.ok(
    !settings.includes(
      'const clips = project.tracks.flatMap((track) => track.clips);\n                        const projectSummary = {',
    ),
  );
});
