'use strict';
// S4（P4-3）：src-react/types 按域拆分结构快照单测。
// 只证明结构/归属/类型桶/DAG；不证明语义等价（由 D3 纯搬迁比对 + tsc + 构建哈希 + 全量 E2E 证明）。
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src-react');
const TYPES_DIR = path.join(SRC_DIR, 'types');
const BUCKET_FILE = path.join(SRC_DIR, 'types.ts');

const DOMAINS = ['sources', 'timeline', 'montage', 'annotation', 'review', 'scan', 'project', 'app'];
const EXPECTED = {
  sources: ['AlignmentMode', 'ImageAsset', 'ImageSource', 'VideoSource', 'AudioSource', 'FbxSource', 'Source'],
  timeline: [
    'EasingMode',
    'ClipTransform',
    'BlendMode',
    'ChromaKeySettings',
    'Keyframe',
    'EffectPreset',
    'KeyframeProperty',
    'TransitionType',
    'TransitionIn',
    'CropRect',
    'ImageClip',
    'VideoClip',
    'AudioClip',
    'FbxCamera',
    'FbxDisplay',
    'FbxClip',
    'SequenceClip',
    'Clip',
    'Track',
  ],
  montage: [
    'MontagePreset',
    'MontageMode',
    'MontageLine',
    'MontageRegion',
    'MontagePip',
    'Montage',
    'MontageWindowClip',
    'MontageWindowPayload',
  ],
  annotation: [
    'AnnotationTool',
    'AnnotationLayer',
    'BrushTool',
    'AnnotationView',
    'AnnotationPoint',
    'AnnotationErasure',
    'Annotation',
  ],
  review: ['ReviewTransition', 'ReviewCompositeLayout', 'ReviewCompositeCell', 'ReviewComposite', 'ReviewSegment'],
  scan: ['ScanGroup', 'ScanRule', 'NamingDetection', 'ScanResult'],
  project: ['Project', 'Sequence', 'PsdLayerInput', 'Marker', 'CropWindowSource', 'CropWindowPayload'],
  app: [
    'EditorMode',
    'TimeDisplay',
    'ExportProgress',
    'AppSettings',
    'MayaState',
    'MayaStatus',
    'MayaBridgeClient',
    'MayaBridgeStatus',
    'AppInfo',
    'TranscodePlan',
  ],
};
const ALLOWED_EDGES = {
  timeline: ['sources'],
  project: ['annotation', 'montage', 'review', 'sources', 'timeline'],
};
const ALLOWED_EDGE_LIST = [
  'project->annotation',
  'project->montage',
  'project->review',
  'project->sources',
  'project->timeline',
  'timeline->sources',
];
const EXPORT_COUNT = 66;
const IDENT = /^[A-Za-z0-9_]+$/;

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
}

function err(errors, code, message) {
  errors.push({ code, message });
}

function parseNames(text) {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function collectToSemicolon(lines, start) {
  for (let i = start; i < lines.length; i++) {
    if (lines[i].trimEnd().endsWith(';')) return { text: lines.slice(start, i + 1).join('\n'), next: i + 1 };
  }
  return { text: lines.slice(start).join('\n'), next: lines.length };
}

function collectBraceBlock(lines, start) {
  let depth = 0;
  let opened = false;
  for (let i = start; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === '{') {
        depth++;
        opened = true;
      } else if (ch === '}') {
        depth--;
      }
    }
    if (opened && depth === 0) return { text: lines.slice(start, i + 1).join('\n'), next: i + 1 };
    if (depth < 0) return null;
  }
  return null;
}

function auditDomain(domain, source, errors) {
  const edges = [];
  const code = stripComments(source);
  if (/\brequire\s*\(/.test(code)) err(errors, 'DOMAIN_REQUIRE', domain + ': 域文件禁止 require()');
  if (/\bimport\s*\(/.test(code)) err(errors, 'DOMAIN_DYNAMIC_IMPORT', domain + ': 域文件禁止动态 import()');
  if (/^[ \t]*export\s+default\b/m.test(code))
    err(errors, 'DOMAIN_EXPORT_DEFAULT', domain + ': 域文件禁止 export default');
  if (/^[ \t]*export\s+\*/m.test(code)) err(errors, 'DOMAIN_EXPORT_STAR', domain + ': 域文件禁止 export *');
  if (/^[ \t]*export\s+(?:const|let|var|function|class|enum)\b/m.test(code))
    err(errors, 'DOMAIN_VALUE_EXPORT', domain + ': 域文件禁止值导出');
  if (/^[ \t]*export\s+(?:type\s+)?\{[^}]*\}\s*from\b/m.test(code))
    err(errors, 'DOMAIN_REEXPORT', domain + ': 域文件禁止 re-export（由桶唯一转发）');

  const lines = code.split('\n');
  const exports = new Set();
  let clipBase = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (/^\s/.test(line)) {
      err(errors, 'DOMAIN_UNEXPECTED_STATEMENT', domain + ':' + (i + 1) + ': 顶层语句必须顶格');
      i++;
      continue;
    }
    if (/^import\b/.test(line)) {
      const chunk = collectToSemicolon(lines, i);
      i = chunk.next;
      const m = chunk.text.match(/^import\s+type\s+\{([^}]*)\}\s+from\s+'(\.\/[a-z]+)'\s*;$/);
      if (!m) {
        err(errors, 'IMPORT_INVALID', domain + ': 只允许单行 import type { … } from "./<域>"');
        continue;
      }
      const target = m[2].slice(2);
      if (!DOMAINS.includes(target)) {
        err(errors, 'IMPORT_TARGET_UNKNOWN', domain + ': 未知导入目标 ' + target);
        continue;
      }
      for (const name of parseNames(m[1])) {
        if (!IDENT.test(name) || !EXPECTED[target].includes(name)) {
          err(errors, 'IMPORT_NAME_UNKNOWN', domain + ': 导入名 ' + name + ' 不在 ' + target + ' 的导出集');
        }
      }
      edges.push(domain + '->' + target);
      continue;
    }
    let m = line.match(/^(export\s+)?interface\s+([A-Za-z0-9_]+)\b/);
    if (m) {
      const chunk = collectBraceBlock(lines, i);
      if (!chunk) {
        err(errors, 'DOMAIN_PARSE', domain + ':' + (i + 1) + ': interface 块未闭合');
        break;
      }
      i = chunk.next;
      const isExport = Boolean(m[1]);
      const name = m[2];
      if (name === 'ClipBase') {
        clipBase++;
        if (isExport) err(errors, 'CLIPBASE_EXPORTED', domain + ': ClipBase 不得导出');
        else if (domain !== 'timeline')
          err(errors, 'CLIPBASE_WRONG_DOMAIN', domain + ': ClipBase 只能留在 timeline.ts');
      } else if (isExport) {
        if (exports.has(name)) err(errors, 'DOMAIN_DUPLICATE', domain + ': 重复导出 ' + name);
        exports.add(name);
      } else {
        err(errors, 'DOMAIN_UNEXPECTED_DECLARATION', domain + ': 不允许非导出声明 ' + name);
      }
      continue;
    }
    m = line.match(/^export\s+type\s+([A-Za-z0-9_]+)\b/);
    if (m) {
      const chunk = collectToSemicolon(lines, i);
      i = chunk.next;
      if (m[1] === 'ClipBase') err(errors, 'CLIPBASE_EXPORTED', domain + ': ClipBase 不得导出');
      if (exports.has(m[1])) err(errors, 'DOMAIN_DUPLICATE', domain + ': 重复导出 ' + m[1]);
      exports.add(m[1]);
      continue;
    }
    err(
      errors,
      'DOMAIN_UNEXPECTED_STATEMENT',
      domain + ':' + (i + 1) + ': 不允许的顶层语句: ' + line.trim().slice(0, 60),
    );
    i++;
  }
  const expected = new Set(EXPECTED[domain]);
  for (const name of exports) {
    if (!expected.has(name)) err(errors, 'DOMAIN_EXTRA', domain + ': 多出未预期导出 ' + name);
  }
  for (const name of expected) {
    if (!exports.has(name)) err(errors, 'DOMAIN_MISSING', domain + ': 缺少导出 ' + name);
  }
  if (domain === 'timeline') {
    if (clipBase !== 1) err(errors, 'CLIPBASE_MISSING', 'timeline.ts 必须恰好有 1 个非导出 interface ClipBase');
  }
  return edges;
}

function auditBucket(source, errors) {
  const code = stripComments(source);
  if (/^[ \t]*export\s+default\b/m.test(code)) err(errors, 'BUCKET_EXPORT_DEFAULT', '桶禁止 export default');
  if (/^[ \t]*export\s+\*/m.test(code)) err(errors, 'BUCKET_EXPORT_STAR', '桶禁止 export *');
  if (/^[ \t]*export\s+(?:const|let|var|function|class|enum)\b/m.test(code))
    err(errors, 'BUCKET_VALUE_EXPORT', '桶禁止值导出');
  if (/^[ \t]*import\b/m.test(code)) err(errors, 'BUCKET_IMPORT', '桶禁止 import');
  const lines = code.split('\n');
  const seenDomains = new Set();
  const seenNames = new Set();
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const chunk = collectToSemicolon(lines, i);
    i = chunk.next;
    const m = chunk.text.match(/^export\s+type\s+\{([\s\S]*?)\}\s+from\s+'(\.\/types\/([a-z]+))'\s*;$/);
    if (!m) {
      err(errors, 'BUCKET_UNEXPECTED_STATEMENT', '桶只允许 export type { … } from "./types/<域>";');
      continue;
    }
    const domain = m[3];
    if (!DOMAINS.includes(domain)) {
      err(errors, 'BUCKET_DOMAIN_UNKNOWN', '桶引用未知域 ' + domain);
      continue;
    }
    if (seenDomains.has(domain)) err(errors, 'BUCKET_DUPLICATE', '桶重复导出域 ' + domain);
    seenDomains.add(domain);
    const expected = new Set(EXPECTED[domain]);
    const blockNames = new Set();
    for (const name of parseNames(m[1])) {
      if (!IDENT.test(name) || /\bas\b/.test(name)) {
        err(errors, 'BUCKET_ALIAS', '桶禁止别名或非标识符导出: ' + name);
        continue;
      }
      if (!expected.has(name)) err(errors, 'BUCKET_EXTRA', '桶在 ' + domain + ' 多出导出 ' + name);
      if (blockNames.has(name) || seenNames.has(name)) err(errors, 'BUCKET_DUPLICATE', '桶重复导出 ' + name);
      blockNames.add(name);
      seenNames.add(name);
    }
    for (const name of expected) {
      if (!blockNames.has(name)) err(errors, 'BUCKET_MISSING', '桶缺少导出 ' + name + '（' + domain + '）');
    }
  }
  for (const domain of DOMAINS) {
    if (!seenDomains.has(domain)) err(errors, 'BUCKET_MISSING', '桶缺少域导出块 ' + domain);
  }
  return seenNames;
}

function audit(virtual) {
  const errors = [];
  const expectedKeys = DOMAINS.map((d) => d + '.ts').sort();
  const actualKeys = Object.keys(virtual.files).sort();
  if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
    err(errors, 'FILESET', '域文件集合应为 8 个: ' + expectedKeys.join(', ') + '；实际: ' + actualKeys.join(', '));
  }
  const edges = [];
  for (const domain of DOMAINS) {
    if (typeof virtual.files[domain + '.ts'] === 'string') {
      edges.push(...auditDomain(domain, virtual.files[domain + '.ts'], errors));
    }
  }
  auditBucket(virtual.bucket, errors);
  const adj = {};
  for (const d of DOMAINS) adj[d] = [];
  for (const edge of edges) {
    const parts = edge.split('->');
    const from = parts[0];
    const to = parts[1];
    if (!(ALLOWED_EDGES[from] || []).includes(to)) err(errors, 'EDGE_FORBIDDEN', '不允许依赖边 ' + edge);
    adj[from].push(to);
  }
  const state = {};
  const stack = [];
  let hasCycle = false;
  function dfs(node) {
    state[node] = 1;
    stack.push(node);
    for (const next of adj[node]) {
      if (state[next] === 1) {
        hasCycle = true;
        err(errors, 'CYCLE', '循环依赖 ' + stack.slice(stack.indexOf(next)).concat(next).join(' -> '));
      } else if (!state[next]) {
        dfs(next);
      }
    }
    stack.pop();
    state[node] = 2;
  }
  for (const d of DOMAINS) if (!state[d]) dfs(d);
  return { errors, edges: [...edges].sort(), hasCycle };
}

function realVirtual() {
  const files = {};
  for (const d of DOMAINS) files[d + '.ts'] = fs.readFileSync(path.join(TYPES_DIR, d + '.ts'), 'utf8');
  return { files, bucket: fs.readFileSync(BUCKET_FILE, 'utf8') };
}

function formatErrors(errors) {
  return errors.map((e) => e.code + ': ' + e.message).join('\n');
}

function expectErrors(mutate, codes) {
  const v = realVirtual();
  mutate(v);
  const result = audit(v);
  for (const code of codes) {
    assert.ok(
      result.errors.some((e) => e.code === code),
      '期望错误码 ' + code + '，实际:\n' + formatErrors(result.errors),
    );
  }
}

test('S4 文件集合：桶 types.ts + 8 个域文件，无 index.ts 或多余文件', () => {
  assert.deepEqual(fs.readdirSync(TYPES_DIR).sort(), DOMAINS.map((d) => d + '.ts').sort());
  assert.ok(fs.existsSync(BUCKET_FILE), 'src-react/types.ts 桶必须存在');
  assert.ok(!fs.existsSync(path.join(TYPES_DIR, 'index.ts')), '不得创建 src-react/types/index.ts');
  const result = audit(realVirtual());
  assert.deepEqual(result.errors, [], formatErrors(result.errors));
});

test('S4 桶快照与导出归属：66 个导出、8 域、无重复/遗漏/别名，依赖边与允许 DAG 一致', () => {
  const v = realVirtual();
  const result = audit(v);
  assert.deepEqual(result.errors, [], formatErrors(result.errors));
  assert.deepEqual(result.edges, ALLOWED_EDGE_LIST);
  assert.equal(result.hasCycle, false);
  const all = DOMAINS.flatMap((d) => EXPECTED[d]);
  assert.equal(all.length, EXPORT_COUNT);
  assert.equal(new Set(all).size, EXPORT_COUNT);
  const bucketCode = stripComments(v.bucket);
  assert.ok(!/\bClipBase\b/.test(bucketCode), 'ClipBase 不得进入桶');
  assert.equal((bucketCode.match(/^export\s+type\s+\{/gm) || []).length, 8);
  const timelineCode = stripComments(v.files['timeline.ts']);
  assert.equal((timelineCode.match(/^interface\s+ClipBase\b/gm) || []).length, 1);
  assert.ok(!/^export\s+interface\s+ClipBase\b/m.test(timelineCode));
  // 域文件不直接 re-export（由桶唯一转发）
  for (const d of DOMAINS)
    assert.ok(!/^export\s+(?:type\s+)?\{[^}]*\}\s*from\b/m.test(stripComments(v.files[d + '.ts'])));
});

test('S4 域文件结构：仅 export interface/type + 允许的 import type + 私有 ClipBase（审计逐文件）', () => {
  const v = realVirtual();
  for (const d of DOMAINS) {
    const errors = [];
    auditDomain(d, v.files[d + '.ts'], errors);
    assert.deepEqual(errors, [], d + '.ts:\n' + formatErrors(errors));
  }
  assert.throws(() => {
    const w = realVirtual();
    w.files['timeline.ts'] = w.files['timeline.ts'].replace('interface ClipBase {', 'export interface ClipBase {');
    const errors = [];
    auditDomain('timeline', w.files['timeline.ts'], errors);
    assert.deepEqual(errors, [], formatErrors(errors));
  }, /ClipBase/);
});

const NEGATIVE = [
  {
    name: '桶漏一个导出',
    mutate: (v) => {
      v.bucket = v.bucket.replace('  Source,\n', '');
    },
    codes: ['BUCKET_MISSING'],
  },
  {
    name: '桶重复一个导出',
    mutate: (v) => {
      v.bucket = v.bucket.replace('  Source,\n', '  Source,\n  Source,\n');
    },
    codes: ['BUCKET_DUPLICATE'],
  },
  {
    name: '导出归属错位（桶把 AlignmentMode 从 sources 挪到 app）',
    mutate: (v) => {
      v.bucket = v.bucket.replace('  AlignmentMode,\n', '').replace('  AppInfo,\n', '  AlignmentMode,\n  AppInfo,\n');
    },
    codes: ['BUCKET_MISSING', 'BUCKET_EXTRA'],
  },
  {
    name: '桶 export *',
    mutate: (v) => {
      v.bucket = "export * from './types/sources';\n";
    },
    codes: ['BUCKET_EXPORT_STAR'],
  },
  {
    name: '桶别名导出 as',
    mutate: (v) => {
      v.bucket = v.bucket.replace('  Source,\n', '  Source as SourceAlias,\n');
    },
    codes: ['BUCKET_ALIAS'],
  },
  {
    name: '域多一个导出',
    mutate: (v) => {
      v.files['scan.ts'] += '\nexport interface Ghost { x: number; }\n';
    },
    codes: ['DOMAIN_EXTRA'],
  },
  {
    name: '域值导出 export const',
    mutate: (v) => {
      v.files['app.ts'] += '\nexport const ghost = 1;\n';
    },
    codes: ['DOMAIN_VALUE_EXPORT'],
  },
  {
    name: '域 export default',
    mutate: (v) => {
      v.files['app.ts'] += '\nexport default AppInfo;\n';
    },
    codes: ['DOMAIN_EXPORT_DEFAULT'],
  },
  {
    name: '域值 import（非 import type）',
    mutate: (v) => {
      v.files['timeline.ts'] = "import { AlignmentMode } from './sources';\n" + v.files['timeline.ts'];
    },
    codes: ['IMPORT_INVALID'],
  },
  {
    name: '循环依赖（sources → timeline）',
    mutate: (v) => {
      v.files['sources.ts'] = "import type { Track } from './timeline';\n" + v.files['sources.ts'];
    },
    codes: ['CYCLE', 'EDGE_FORBIDDEN'],
  },
  {
    name: '不允许的依赖边（app → scan，无环）',
    mutate: (v) => {
      v.files['app.ts'] = "import type { ScanGroup } from './scan';\n" + v.files['app.ts'];
    },
    codes: ['EDGE_FORBIDDEN'],
  },
  {
    name: 'ClipBase 被导出',
    mutate: (v) => {
      v.files['timeline.ts'] = v.files['timeline.ts'].replace(
        '\ninterface ClipBase {',
        '\nexport interface ClipBase {',
      );
    },
    codes: ['CLIPBASE_EXPORTED'],
  },
  {
    name: '多一个域文件（index.ts）',
    mutate: (v) => {
      v.files['index.ts'] = 'export {};\n';
    },
    codes: ['FILESET'],
  },
  {
    name: '缺少域文件（app.ts）',
    mutate: (v) => {
      delete v.files['app.ts'];
    },
    codes: ['FILESET'],
  },
  {
    name: '域内 re-export',
    mutate: (v) => {
      v.files['timeline.ts'] += "\nexport type { Source } from './sources';\n";
    },
    codes: ['DOMAIN_REEXPORT'],
  },
  {
    name: '域内动态 import()',
    mutate: (v) => {
      v.files['sources.ts'] += "\ntype DynamicSource = import('./timeline').Track;\n";
    },
    codes: ['DOMAIN_DYNAMIC_IMPORT'],
  },
  {
    name: '域内 require()',
    mutate: (v) => {
      v.files['sources.ts'] += "\nconst req = require('./timeline');\n";
    },
    codes: ['DOMAIN_REQUIRE'],
  },
  {
    name: '域内非导出 interface',
    mutate: (v) => {
      v.files['scan.ts'] += '\ninterface Sneaky { x: number; }\n';
    },
    codes: ['DOMAIN_UNEXPECTED_DECLARATION'],
  },
  {
    name: '域内重复导出名',
    mutate: (v) => {
      v.files['scan.ts'] += '\nexport interface ScanGroup { dup: true; }\n';
    },
    codes: ['DOMAIN_DUPLICATE'],
  },
  {
    name: '域导出改名（漏 old / 多 new）',
    mutate: (v) => {
      v.files['scan.ts'] = v.files['scan.ts'].replace('export interface ScanGroup {', 'export interface ScanGroupX {');
    },
    codes: ['DOMAIN_MISSING', 'DOMAIN_EXTRA'],
  },
];

for (const c of NEGATIVE) {
  test('S4 负向变异：' + c.name + ' → ' + c.codes.join(' + '), () => {
    expectErrors(c.mutate, c.codes);
  });
}

test('S4 负向基线：真实源码未变异审计 0 错误', () => {
  const result = audit(realVirtual());
  assert.deepEqual(result.errors, [], formatErrors(result.errors));
});
