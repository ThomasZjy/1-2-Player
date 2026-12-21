'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const SRC_ROOT = path.join(ROOT, 'src-react');
const FIXTURE_FILE = 'src-react/components/__boundary_fixture__.tsx';
const PLATFORM_MODULES = ['files', 'settings', 'window', 'maya', 'transcode', 'storage', 'export', 'events', 'tools'];
const PLATFORM_FILES = PLATFORM_MODULES.map((name) => `src-react/platform/${name}.ts`).sort();
const APP_CHANNELS = [
  'proxy:updates',
  'proxy:progress',
  'proxy:error',
  'video:derivative',
  'maya:status',
  'maya:bridge',
  'p1:maya-frame',
  'p1:safe-mode',
  'p1:crop-apply',
  'p1:paint-apply',
  'p1:montage-apply',
  'p1:open-psd',
];
const EVENT_CHANNELS = [
  ...APP_CHANNELS,
  'p1:brush-state',
  'p1:brush-command',
  'p1:crop-payload',
  'p1:montage-payload',
  'p1:paint-payload',
  'p1:transcode-progress',
  'p1:transcode-done',
];
const SUBSCRIPTION_FILES = {
  'src-react/App.tsx': APP_CHANNELS,
  'src-react/components/Viewer.tsx': ['p1:brush-state', 'p1:brush-command'],
  'src-react/components/CropWindow.tsx': ['p1:crop-payload'],
  'src-react/components/MontageWindow.tsx': ['p1:montage-payload'],
  'src-react/components/PaintWindow.tsx': ['p1:paint-payload'],
  'src-react/components/TranscoderWindow.tsx': ['p1:transcode-progress', 'p1:transcode-done'],
};
const WHITELIST = {
  'src-react/platform/events.ts': { optional: 1, nonNull: 0, bare: 0, value: 0 },
  'src-react/platform/export.ts': { optional: 6, nonNull: 10, bare: 0, value: 0 },
  'src-react/platform/files.ts': { optional: 27, nonNull: 12, bare: 0, value: 1 },
  'src-react/platform/maya.ts': { optional: 5, nonNull: 2, bare: 0, value: 0 },
  'src-react/platform/settings.ts': { optional: 3, nonNull: 1, bare: 0, value: 0 },
  'src-react/platform/storage.ts': { optional: 0, nonNull: 0, bare: 0, value: 0 },
  'src-react/platform/tools.ts': { optional: 13, nonNull: 0, bare: 0, value: 0 },
  'src-react/platform/transcode.ts': { optional: 14, nonNull: 0, bare: 0, value: 0 },
  'src-react/platform/window.ts': { optional: 17, nonNull: 0, bare: 0, value: 0 },
};
const CHAIN_POINTS = {
  'src-react/components/SettingsDialog.tsx': [
    'cacheStats',
    'probeMayaBridge',
    'getMayaBridgeStatus',
    'setZoom',
    'setZoom',
    'setZoom',
    'createDiagnostics',
  ],
  'src-react/components/ExportDialog.tsx': [
    'getSettings',
    'getAppInfo',
    'previewSequenceExport',
    'updateSettings',
    'updateSettings',
    'getRecentLog',
    'getRecentLog',
  ],
  'src-react/components/ImportDialog.tsx': ['getSettings', 'updateSettings'],
  'src-react/components/Viewer.tsx': ['getBrushState', 'setMayaFrame'],
};
const UNRELATED_CAST_FILES = [
  'src-react/App.tsx',
  'src-react/lib/audioEngine.ts',
  'src-react/lib/compositor.ts',
  'src-react/lib/exporter.ts',
  'src-react/lib/fbx.ts',
  'src-react/lib/psd.ts',
  'src-react/lib/seqProvider.ts',
  'src-react/store/editorStore.ts',
];

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function rel(full) {
  return path.relative(ROOT, full).split(path.sep).join('/');
}

const SOURCE_FILES = walk(SRC_ROOT).map(rel).sort();
const SOURCES = Object.fromEntries(SOURCE_FILES.map((file) => [file, read(file)]));

function blank(out, start, end) {
  for (let k = start; k < end; k += 1) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
}

// S17：先规范化带引号的 bracket 成员（保留行号），再剥注释/字符串字面量。
function normalizeApiAccess(source) {
  return source.replace(
    /window\s*\[\s*(['"`])api\1\s*\]/g,
    (match) => 'window.api' + match.slice(10).replace(/[^\n]/g, ' '),
  );
}

// 轻量 JS/TS/TSX 词法器：剥注释/字符串（可选），并识别 regex literal，避免 `/['"]/` 内引号吞掉后续代码。
function stripSource(source, blankStrings) {
  const out = source.split('');
  const n = source.length;
  let i = 0;
  let regexAllowed = true;
  while (i < n) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      let j = source.indexOf('\n', i + 2);
      if (j < 0) j = n;
      blank(out, i, j);
      i = j;
      continue;
    }
    if (c === '/' && next === '*') {
      let j = source.indexOf('*/', i + 2);
      j = j < 0 ? n : j + 2;
      blank(out, i, j);
      i = j;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      let j = i + 1;
      while (j < n) {
        if (source[j] === '\\') {
          j += 2;
          continue;
        }
        if (source[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      if (blankStrings) blank(out, i, j);
      i = j;
      regexAllowed = false;
      continue;
    }
    if (c === '/' && regexAllowed) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n) {
        const ch = source[j];
        if (ch === '\n' || ch === '\r') break;
        if (ch === '\\') {
          j += 2;
          continue;
        }
        if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '/' && !inClass) {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      if (closed) {
        while (j < n && /[A-Za-z]/.test(source[j])) j += 1;
        blank(out, i, j);
        i = j;
        regexAllowed = false;
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(source[j])) j += 1;
      const word = source.slice(i, j);
      regexAllowed = [
        'return',
        'throw',
        'case',
        'delete',
        'void',
        'typeof',
        'instanceof',
        'in',
        'of',
        'new',
        'yield',
        'await',
        'else',
        'do',
      ].includes(word);
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z._]/.test(source[j])) j += 1;
      regexAllowed = false;
      i = j;
      continue;
    }
    if (c === '<' && next === '/') {
      regexAllowed = false;
      i += 1;
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      regexAllowed = false;
      i += 1;
      continue;
    }
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (c === '+' && next === '+') {
      regexAllowed = false;
      i += 2;
      continue;
    }
    if (c === '-' && next === '-') {
      regexAllowed = false;
      i += 2;
      continue;
    }
    regexAllowed = c !== '>' || source[i - 1] === '=';
    i += 1;
  }
  return out.join('');
}

function stripCommentsAndStrings(source) {
  return stripSource(source, true);
}

// 只剥注释、保留字符串（channel 字面量扫描用）。
function stripCommentsOnly(source) {
  return stripSource(source, false);
}

const WINDOW_API_TOKEN = /window\s*(?:\?\.|\.)\s*api\b/g;

function classifyWindowApi(source) {
  const text = stripCommentsAndStrings(normalizeApiAccess(source));
  const tokens = [];
  for (const match of text.matchAll(WINDOW_API_TOKEN)) {
    const after = text.slice(match.index + match[0].length);
    const trimmed = after.replace(/^\s+/, '');
    let kind = 'value';
    if (trimmed.startsWith('?.')) kind = 'optional';
    else if (trimmed.startsWith('!')) kind = 'nonNull';
    else if (trimmed.startsWith('.')) kind = 'bare';
    tokens.push({
      index: match.index,
      line: text.slice(0, match.index).split('\n').length,
      kind,
      context: text.slice(Math.max(0, match.index - 30), match.index + match[0].length + 40),
    });
  }
  return tokens;
}

function countTokenKinds(tokens) {
  const counts = { optional: 0, nonNull: 0, bare: 0, value: 0 };
  for (const token of tokens) counts[token.kind] += 1;
  return counts;
}

function findDestructuredApi(source) {
  const text = stripCommentsAndStrings(normalizeApiAccess(source));
  const issues = [];
  for (const match of text.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*window\b/g)) {
    if (/\bapi\b/.test(match[1]))
      issues.push({ index: match.index, line: text.slice(0, match.index).split('\n').length });
  }
  return issues;
}

function platformWhitelistViolations(source, fileRel) {
  const issues = [];
  for (const token of classifyWindowApi(source)) {
    if (token.kind === 'bare') issues.push(`${fileRel}:${token.line} 裸 window.api.`);
    else if (token.kind === 'value') {
      const allowed =
        fileRel === 'src-react/platform/files.ts' &&
        /Boolean\(\s*window\.api\s*\)|typeof\s+window\.api\b/.test(token.context);
      if (!allowed) issues.push(`${fileRel}:${token.line} 非白名单值访问`);
    }
  }
  return issues;
}

function forbiddenApiPatternViolations(source) {
  const text = stripCommentsAndStrings(normalizeApiAccess(source));
  const issues = [];
  if (/\bSeqApi\b/.test(text)) issues.push('SeqApi');
  if (/\bwindow\s*\??\.\s*api\s+as\s+unknown\s+as\b/.test(text)) issues.push('window.api as unknown as');
  return issues;
}

function collectPlatformExports() {
  const modules = new Map();
  for (const mod of PLATFORM_MODULES) {
    const code = stripCommentsAndStrings(normalizeApiAccess(read(`src-react/platform/${mod}.ts`)));
    const declarations = [
      ...code.matchAll(/export\s+(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z_$][\w$]*)/g),
    ];
    const members = new Map();
    for (let i = 0; i < declarations.length; i += 1) {
      const start = declarations[i].index;
      const end = i + 1 < declarations.length ? declarations[i + 1].index : code.length;
      const block = code.slice(start, end);
      let strict = null;
      if (/\bwindow\s*\??\.\s*api\s*!/.test(block)) strict = true;
      else if (/\bwindow\s*\??\.\s*api\s*\?\./.test(block)) strict = false;
      members.set(declarations[i][1], { strict });
    }
    modules.set(mod, members);
  }
  return modules;
}

const PLATFORM_EXPORTS = collectPlatformExports();

function platformModuleFromSpecifier(spec, importerRel) {
  if (!spec.startsWith('.')) return null;
  let target = path.resolve(path.dirname(path.join(ROOT, importerRel)), spec);
  if (!path.extname(spec)) target += '.ts';
  const targetRel = rel(target);
  const match = /^src-react\/platform\/([A-Za-z0-9_-]+)\.ts$/.exec(targetRel);
  return match ? match[1] : null;
}

function collectBindings(fileRel, source) {
  const bindings = [];
  const importRe = /^import\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm;
  for (const match of source.matchAll(importRe)) {
    const clause = match[1].trim();
    const mod = platformModuleFromSpecifier(match[2], fileRel);
    if (!mod) continue;
    const namespace = /^\*\s+as\s+([A-Za-z_$][\w$]*)$/.exec(clause);
    if (namespace) {
      bindings.push({ alias: namespace[1], mod, member: null, named: false });
      continue;
    }
    const braces = /^\{([\s\S]*)\}$/.exec(clause);
    if (!braces) continue;
    for (const part of braces[1].split(',')) {
      const piece = part.trim();
      if (!piece) continue;
      const parsed = /^(?:type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(piece);
      if (!parsed) continue;
      bindings.push({ alias: parsed[2] || parsed[1], mod, member: parsed[1], named: true });
    }
  }
  return bindings;
}

function adapterCalls(fileRel, source) {
  const bindings = collectBindings(fileRel, source);
  const code = stripCommentsAndStrings(normalizeApiAccess(source));
  const calls = [];
  for (const binding of bindings) {
    if (binding.named) {
      const re = new RegExp(`\\b${binding.alias}\\s*(?:\\?\\.)?\\s*\\(`, 'g');
      for (const match of code.matchAll(re)) {
        calls.push({ alias: binding.alias, mod: binding.mod, method: binding.member, named: true, index: match.index });
      }
    } else {
      const re = new RegExp(`\\b${binding.alias}\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*(?:\\?\\.)?\\s*\\(`, 'g');
      for (const match of code.matchAll(re)) {
        calls.push({
          alias: binding.alias,
          mod: binding.mod,
          method: match[1],
          named: false,
          index: match.index,
          openIndex: match.index + match[0].length - 1,
        });
      }
    }
  }
  calls.sort((a, b) => a.index - b.index);
  return calls;
}

function adapterCallViolations(fileRel, source) {
  return adapterCalls(fileRel, source).filter((call) => !PLATFORM_EXPORTS.get(call.mod)?.has(call.method));
}

function findAdapterChains(fileRel, source) {
  const bindings = collectBindings(fileRel, source).filter((binding) => !binding.named);
  const code = stripCommentsAndStrings(normalizeApiAccess(source));
  const rows = [];
  for (const binding of bindings) {
    const re = new RegExp(`\\b${binding.alias}\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*(?:\\?\\.)?\\s*\\(`, 'g');
    for (const match of code.matchAll(re)) {
      let i = match.index + match[0].length;
      let depth = 1;
      while (i < code.length && depth > 0) {
        if (code[i] === '(') depth += 1;
        else if (code[i] === ')') depth -= 1;
        i += 1;
      }
      const after = code.slice(i);
      const optional = /^\s*\?\.\s*(then|catch|finally)\b/.exec(after);
      const bare = /^\s*\.\s*(then|catch|finally)\b/.exec(after);
      if (!optional && !bare) continue;
      const info = PLATFORM_EXPORTS.get(binding.mod)?.get(match[1]);
      const strict = info ? info.strict : null;
      rows.push({
        file: fileRel,
        alias: binding.alias,
        method: match[1],
        index: match.index,
        line: code.slice(0, match.index).split('\n').length,
        optional: Boolean(optional),
        strict,
        safe: Boolean(optional) || strict === true,
      });
    }
  }
  rows.sort((a, b) => a.index - b.index);
  return rows;
}

function extractEventChannels(source) {
  const code = stripCommentsOnly(source);
  const channels = [];
  for (const match of code.matchAll(/eventsApi\s*\.\s*on\(\s*(['"`])([^'"`]+)\1/g)) channels.push(match[2]);
  return channels;
}

function declaredEventChannels() {
  const code = stripCommentsOnly(read('src-react/platform/events.ts'));
  const list = /const\s+EVENT_CHANNELS\s*=\s*\[([\s\S]*?)\]\s*as\s+const/.exec(code);
  return list ? [...list[1].matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1]) : [];
}

function checkEventWiring(sources) {
  const issues = [];
  const all = [];
  const perFile = {};
  for (const [file, source] of Object.entries(sources)) {
    const channels = extractEventChannels(source);
    if (!channels.length) continue;
    perFile[file] = channels;
    all.push(...channels);
  }
  const expectedFiles = Object.keys(SUBSCRIPTION_FILES).sort();
  for (const file of Object.keys(perFile)) {
    if (!SUBSCRIPTION_FILES[file]) issues.push({ code: 'unexpected-file', detail: file });
  }
  for (const file of expectedFiles) {
    const expected = SUBSCRIPTION_FILES[file].length;
    const actual = perFile[file]?.length || 0;
    if (actual !== expected) issues.push({ code: 'per-file-count', detail: `${file} ${actual}/${expected}` });
  }
  if (all.length !== EVENT_CHANNELS.length)
    issues.push({ code: 'total-count', detail: `${all.length}/${EVENT_CHANNELS.length}` });
  const counts = new Map();
  for (const channel of all) counts.set(channel, (counts.get(channel) || 0) + 1);
  for (const [channel, count] of counts) {
    if (!EVENT_CHANNELS.includes(channel)) issues.push({ code: 'unknown-channel', detail: channel });
    if (count > 1) issues.push({ code: 'duplicate-channel', detail: `${channel} x${count}` });
  }
  for (const channel of EVENT_CHANNELS) {
    if (!counts.has(channel)) issues.push({ code: 'missing-channel', detail: channel });
  }
  const appChannels = perFile['src-react/App.tsx'] || [];
  const appSet = new Set(appChannels);
  if (appSet.size !== new Set(APP_CHANNELS).size || !APP_CHANNELS.every((channel) => appSet.has(channel))) {
    issues.push({ code: 'app-set', detail: [...appSet].join(',') });
  }
  return { issues, perFile, all };
}

function makeEventSources(overrides = {}) {
  const merged = { ...SUBSCRIPTION_FILES, ...overrides };
  const sources = {};
  for (const [file, channels] of Object.entries(merged)) {
    sources[file] = channels.map((channel) => `eventsApi.on('${channel}', handler);`).join('\n');
  }
  return sources;
}

function platformSetViolations(files) {
  const issues = [];
  const set = new Set(files);
  if (set.has('src-react/platform/index.ts')) issues.push('index.ts 不允许');
  for (const file of PLATFORM_FILES) if (!set.has(file)) issues.push(`缺少 ${file}`);
  for (const file of set) if (!PLATFORM_FILES.includes(file)) issues.push(`多余 ${file}`);
  return issues;
}

test('D1-A：platform 外 window.api 归零，App 仅经 eventsApi.on 订阅 12 个基线事件', () => {
  const outside = [];
  for (const file of SOURCE_FILES) {
    if (file.startsWith('src-react/platform/')) continue;
    const tokens = classifyWindowApi(SOURCES[file]);
    if (tokens.length) outside.push(...tokens.map((token) => `${file}:${token.line}`));
    const destructured = findDestructuredApi(SOURCES[file]);
    if (destructured.length) outside.push(...destructured.map((item) => `${file}:${item.line} 解构`));
  }
  assert.deepStrictEqual(outside, [], 'platform 外仍有 window.api/解构别名');
  const app = SOURCES['src-react/App.tsx'];
  assert.strictEqual(extractEventChannels(app).length, 12);
  assert.deepStrictEqual(new Set(extractEventChannels(app)), new Set(APP_CHANNELS));
  assert.strictEqual((app.match(/if \(!filesApi\.hasApi\(\)\) return;/g) || []).length, 1);
  assert.strictEqual((app.match(/import \* as eventsApi from '\.\/platform\/events';/g) || []).length, 1);
  assert.ok(!/\bwindow\.api\b/.test(stripCommentsAndStrings(app)));
});

test('D1-B：platform 恰 9 个模块文件，无 index 桶', () => {
  const actual = SOURCE_FILES.filter((file) => file.startsWith('src-react/platform/')).sort();
  assert.deepStrictEqual(actual, PLATFORM_FILES);
  assert.deepStrictEqual(platformSetViolations(actual), []);
  assert.ok(!fs.existsSync(path.join(SRC_ROOT, 'platform', 'index.ts')));
});

test('D1-C：platform 内 window.api 白名单按文件+形态精确，SeqApi/强转 0，无关强转 9 处未动', () => {
  const actual = {};
  for (const file of PLATFORM_FILES) {
    const tokens = classifyWindowApi(SOURCES[file]);
    actual[file] = countTokenKinds(tokens);
    assert.deepStrictEqual(platformWhitelistViolations(SOURCES[file], file), [], file);
  }
  assert.deepStrictEqual(actual, WHITELIST);
  const totals = { optional: 0, nonNull: 0, bare: 0, value: 0 };
  for (const counts of Object.values(actual)) for (const kind of Object.keys(totals)) totals[kind] += counts[kind];
  assert.deepStrictEqual(totals, { optional: 86, nonNull: 25, bare: 0, value: 1 });
  const valueTokens = classifyWindowApi(SOURCES['src-react/platform/files.ts']).filter(
    (token) => token.kind === 'value',
  );
  assert.strictEqual(valueTokens.length, 1);
  assert.match(valueTokens[0].context, /Boolean\(window\.api\)/);
  const forbidden = [];
  const castFiles = [];
  let castOccurrences = 0;
  for (const file of SOURCE_FILES) {
    const code = stripCommentsAndStrings(normalizeApiAccess(SOURCES[file]));
    if (/\bSeqApi\b/.test(code)) forbidden.push(`${file} SeqApi`);
    if (/\bwindow\s*\??\.\s*api\s+as\s+unknown\s+as\b/.test(code)) forbidden.push(`${file} window.api cast`);
    const casts = code.match(/\bas\s+unknown\s+as\b/g) || [];
    castOccurrences += casts.length;
    if (casts.length) castFiles.push(file);
  }
  assert.deepStrictEqual(forbidden, []);
  assert.strictEqual(castOccurrences, 9);
  assert.deepStrictEqual(castFiles.sort(), UNRELATED_CAST_FILES);
});

test('D1-D：所有适配器调用均能解析到 platform 导出（命名空间/命名/换名/跨行）', () => {
  const violations = [];
  let totalCalls = 0;
  for (const file of SOURCE_FILES) {
    const calls = adapterCalls(file, SOURCES[file]);
    totalCalls += calls.length;
    for (const call of adapterCallViolations(file, SOURCES[file])) {
      violations.push(`${file}: ${call.alias}.${call.method} 未在 platform/${call.mod}.ts 导出`);
    }
  }
  assert.deepStrictEqual(violations, []);
  assert.ok(totalCalls > 80, '真实适配器调用数异常：' + totalCalls);
  const fixture = (body) => body;
  assert.deepStrictEqual(
    adapterCallViolations(
      FIXTURE_FILE,
      "import * as settingsApi from '../platform/settings';\nsettingsApi.getSettings();",
    ),
    [],
  );
  assert.deepStrictEqual(
    adapterCallViolations(FIXTURE_FILE, "import { getSettings } from '../platform/settings';\ngetSettings();"),
    [],
  );
  assert.deepStrictEqual(
    adapterCallViolations(
      FIXTURE_FILE,
      "import { getSettings as loadSettings } from '../platform/settings';\nloadSettings();",
    ),
    [],
  );
  assert.deepStrictEqual(
    adapterCallViolations(FIXTURE_FILE, "import * as win from '../platform/window';\nwin\n  .getWindowState();"),
    [],
  );
  assert.deepStrictEqual(
    adapterCallViolations(
      FIXTURE_FILE,
      'const fileBridge = { getImageSource: () => 1 };\nfileBridge.getImageSource();',
    ),
    [],
    '同名局部对象不应被误判为适配器',
  );
  assert.ok(fixture);
});

test('D1-E：EVENT_CHANNELS 19 个，订阅字面量 19、分文件计数与 App 12 集合精确', () => {
  assert.deepStrictEqual(declaredEventChannels(), EVENT_CHANNELS);
  const result = checkEventWiring(SOURCES);
  assert.deepStrictEqual(result.issues, []);
  assert.strictEqual(result.all.length, 19);
  const perFileCounts = Object.fromEntries(
    Object.entries(result.perFile).map(([file, channels]) => [file, channels.length]),
  );
  assert.deepStrictEqual(perFileCounts, {
    'src-react/App.tsx': 12,
    'src-react/components/Viewer.tsx': 2,
    'src-react/components/CropWindow.tsx': 1,
    'src-react/components/MontageWindow.tsx': 1,
    'src-react/components/PaintWindow.tsx': 1,
    'src-react/components/TranscoderWindow.tsx': 2,
  });
  assert.deepStrictEqual(new Set(result.perFile['src-react/App.tsx']), new Set(APP_CHANNELS));
  for (const channel of EVENT_CHANNELS)
    assert.strictEqual(result.all.filter((item) => item === channel).length, 1, channel);
});

test('D1-F：负向自测 ≥18 类全部被真实 detector 命中', () => {
  const caught = [];
  const hit = (name, ok) => {
    assert.ok(ok, '负向未命中：' + name);
    caught.push(name);
  };
  hit('platform 外 window.api', classifyWindowApi('const x = window.api;').length === 1);
  hit('platform 外 window?.api', classifyWindowApi('const x = window?.api;').length === 1);
  hit('window["api"]', classifyWindowApi("const x = window['api'];").length === 1);
  hit("window [ 'api' ]", classifyWindowApi("const x = window [ 'api' ];").length === 1);
  const unknownChannel = checkEventWiring(
    makeEventSources({ 'src-react/App.tsx': APP_CHANNELS.map((c) => (c === 'p1:open-psd' ? 'p1:unknown' : c)) }),
  ).issues;
  hit(
    '未知 channel',
    unknownChannel.some((issue) => issue.code === 'unknown-channel'),
  );
  const missingApp = checkEventWiring(makeEventSources({ 'src-react/App.tsx': APP_CHANNELS.slice(0, -1) })).issues;
  hit(
    'App 少一个订阅',
    missingApp.some((issue) => issue.code === 'missing-channel' || issue.code === 'per-file-count'),
  );
  const dupAppChannels = [...APP_CHANNELS];
  dupAppChannels[dupAppChannels.length - 1] = dupAppChannels[0];
  const dupApp = checkEventWiring(makeEventSources({ 'src-react/App.tsx': dupAppChannels })).issues;
  hit(
    'App 重复 channel',
    dupApp.some((issue) => issue.code === 'duplicate-channel'),
  );
  const dupOther = checkEventWiring(
    makeEventSources({
      'src-react/components/Viewer.tsx': ['p1:brush-state', 'p1:brush-command', 'p1:brush-state'],
    }),
  ).issues;
  hit(
    '非 App 重复订阅（总数 20）',
    dupOther.some((issue) => issue.code === 'duplicate-channel'),
  );
  hit('多一个 platform 文件', platformSetViolations([...PLATFORM_FILES, 'src-react/platform/extra.ts']).length > 0);
  hit('platform/index.ts', platformSetViolations([...PLATFORM_FILES, 'src-react/platform/index.ts']).length > 0);
  hit(
    'platform 内裸 window.api.',
    platformWhitelistViolations('export function f() { return window.api.p1.x(); }', 'src-react/platform/files.ts')
      .length > 0,
  );
  hit(
    '别名 unknownMethod',
    adapterCallViolations(
      FIXTURE_FILE,
      "import * as windowAdapter from '../platform/window';\nwindowAdapter.unknownMethod();",
    ).length > 0,
  );
  hit(
    'fileBridge.getImageSource 假别名',
    adapterCallViolations(
      FIXTURE_FILE,
      "import * as fileBridge from '../platform/transcode';\nfileBridge.getImageSource('a');",
    ).length > 0,
  );
  hit(
    '命名导入未知方法',
    adapterCallViolations(FIXTURE_FILE, "import { notInFiles } from '../platform/files';\nnotInFiles();").length > 0,
  );
  hit(
    '跨行调用未知方法',
    adapterCallViolations(FIXTURE_FILE, "import * as win from '../platform/window';\nwin\n  .unknownAcrossLines();")
      .length > 0,
  );
  hit(
    'platform 外 window.api as unknown as',
    forbiddenApiPatternViolations('const a = window.api as unknown as { x: number };').includes(
      'window.api as unknown as',
    ),
  );
  hit('SeqApi', forbiddenApiPatternViolations('type SeqApi = { seqOpen(): void };').includes('SeqApi'));
  hit('const { api } = window 解构别名', findDestructuredApi('const { api } = window;').length === 1);
  hit('const { api: bridge } = window 解构换名', findDestructuredApi('const { api: bridge } = window;').length === 1);
  const chainFixture = (body) => `import * as adapter from '../platform/files';\n${body}`;
  for (const [name, body] of [
    ['.then', 'adapter.cacheStats().then((v) => v);'],
    ['.catch', 'adapter.cacheStats().catch(() => undefined);'],
    ['.finally', 'adapter.cacheStats().finally(() => undefined);'],
    ['跨行 .then', 'adapter.cacheStats()\n  .then((v) => v);'],
  ]) {
    const rows = findAdapterChains(FIXTURE_FILE, chainFixture(body));
    hit('可选链裸链 ' + name, rows.length === 1 && rows[0].safe === false);
  }
  assert.ok(caught.length >= 18, '负向类别不足 18：' + caught.length);
  assert.strictEqual(caught.length, 23);
});

test('D1-F：正例 ≥12 类不误报（守卫、可选链、注释/字符串、别名解析）', () => {
  const passed = [];
  const clean = (name, ok) => {
    assert.ok(ok, '正例误报：' + name);
    passed.push(name);
  };
  const calls = (src) => adapterCallViolations(FIXTURE_FILE, src);
  clean(
    '命名空间别名解析',
    calls("import * as settingsApi from '../platform/settings';\nsettingsApi.getSettings();").length === 0,
  );
  clean('命名导入解析', calls("import { getSettings } from '../platform/settings';\ngetSettings();").length === 0);
  clean('换名导入解析', calls("import { getSettings as load } from '../platform/settings';\nload();").length === 0);
  clean('跨行调用解析', calls("import * as win from '../platform/window';\nwin\n  .getWindowState();").length === 0);
  clean(
    '同名局部对象不误判',
    calls('const fileBridge = { getImageSource: () => 1 };\nfileBridge.getImageSource();').length === 0,
  );
  clean(
    '注释中的 window.api 不误报',
    classifyWindowApi('// window.api\n/* window["api"] */\nconst a = 1;').length === 0,
  );
  clean(
    '字符串中的 window.api 不误报',
    classifyWindowApi('const a = "window.api"; const b = \'window["api"]\';').length === 0,
  );
  clean('模板字符串中的 window.api 不误报', classifyWindowApi('const a = `window.api`;').length === 0);
  clean(
    'Promise.all 守卫原形不误报',
    findAdapterChains(
      FIXTURE_FILE,
      "import * as settingsApi from '../platform/settings';\nimport * as filesApi from '../platform/files';\nPromise.all([settingsApi.getSettings(), filesApi.loadSession()]).then((x) => x);",
    ).length === 0,
  );
  const optThen = findAdapterChains(
    FIXTURE_FILE,
    "import * as adapter from '../platform/files';\nadapter.cacheStats()?.then((v) => v);",
  );
  clean('adapter.cacheStats()?.then', optThen.length === 1 && optThen[0].optional && optThen[0].safe);
  const optCatch = findAdapterChains(
    FIXTURE_FILE,
    "import * as adapter from '../platform/files';\nadapter.x()?.catch(() => undefined);",
  );
  clean('adapter.x()?.catch', optCatch.length === 1 && optCatch[0].optional && optCatch[0].safe);
  const optFinally = findAdapterChains(
    FIXTURE_FILE,
    "import * as adapter from '../platform/files';\nadapter.x()?.finally(() => undefined);",
  );
  clean('adapter.x()?.finally', optFinally.length === 1 && optFinally[0].optional && optFinally[0].safe);
  clean('其他对象解构不误报', findDestructuredApi('const { api } = other;').length === 0);
  clean('无关 as unknown as 不误报', forbiddenApiPatternViolations('const a = obj as unknown as Foo;').length === 0);
  clean(
    '合法 channel 字面量识别',
    extractEventChannels("eventsApi.on('proxy:updates', handler);").join() === 'proxy:updates',
  );
  const strictBare = findAdapterChains(
    FIXTURE_FILE,
    "import * as adapter from '../platform/files';\nadapter.readFbx('x').then((r) => r);",
  );
  clean(
    '严格适配器保留裸 .then（基线 window.api! 语义）',
    strictBare.length === 1 && strictBare[0].strict === true && strictBare[0].safe,
  );
  clean(
    'platform 允许的 ?. / ! 形态',
    platformWhitelistViolations(
      'export function a() { return window.api?.p1.x(); }\nexport function b() { return window.api!.p1.y(); }',
      'src-react/platform/files.ts',
    ).length === 0,
  );
  clean(
    '真实源码 Promise 守卫不产生裸链',
    Object.keys(CHAIN_POINTS).every((file) => findAdapterChains(file, SOURCES[file]).every((row) => row.safe)),
  );
  assert.ok(passed.length >= 12, '正例类别不足 12：' + passed.length);
});

test('D1-G：18 处可选链贯穿逐点断言；全局无可选适配器裸链；3 个既有守卫保持原写法', () => {
  const allRows = SOURCE_FILES.flatMap((file) => findAdapterChains(file, SOURCES[file]));
  assert.deepStrictEqual(
    allRows.filter((row) => !row.safe).map((row) => `${row.file}:${row.line} ${row.alias}.${row.method}`),
    [],
  );
  let pointCount = 0;
  for (const [file, expected] of Object.entries(CHAIN_POINTS)) {
    const rows = findAdapterChains(file, SOURCES[file]);
    assert.deepStrictEqual(
      rows.map((row) => row.method),
      expected,
      file,
    );
    assert.ok(
      rows.every((row) => row.optional && row.safe),
      file + ' 链点必须为 ?. 贯穿',
    );
    pointCount += rows.length;
  }
  assert.strictEqual(pointCount, 18);
  const fbxRows = findAdapterChains('src-react/lib/fbx.ts', SOURCES['src-react/lib/fbx.ts']);
  assert.strictEqual(fbxRows.length, 1);
  assert.strictEqual(fbxRows[0].method, 'readFbx');
  assert.strictEqual(fbxRows[0].strict, true);
  assert.strictEqual(fbxRows[0].optional, false);
  assert.strictEqual(fbxRows[0].safe, true);
  const settings = SOURCES['src-react/components/SettingsDialog.tsx'];
  assert.match(
    settings,
    /Promise\.all\(\[settingsApi\.getSettings\(\), settingsApi\.getAppInfo\(\), mayaApi\.getMayaStatus\(\)\]\)\s*\.then\(/,
  );
  const exportDialog = SOURCES['src-react/components/ExportDialog.tsx'];
  assert.match(exportDialog, /if \(request\)\s*void request\.then\(\(p\) => \{/);
  const transcoder = SOURCES['src-react/components/TranscoderWindow.tsx'];
  assert.match(transcoder, /if \(!request\) return;\s*request\s*\.then\(\(next\) => \{/);
});
