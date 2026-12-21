'use strict';
// S5（P4-3）：src-react/lib/i18n 按域拆分结构边界单测（D1-A..F）。
// 只证明结构/归属/DAG/数据形状与调用面；行为等价由 scripts/i18n-parity.mjs（D2）+ tsc + build + E2E 证明。
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const BUCKET_REL = 'src-react/lib/i18n.ts';
const INTERNAL = ['locale', 'dictionaries', 'phrases', 'engine'];
const INTERNAL_RELS = INTERNAL.map((name) => `src-react/lib/i18n/${name}.ts`);
const VALUE_EXPORTS = ['getLocale', 'setLocale', 't', 'translatePhrase', 'useLocale', 'useT'];
const TYPE_EXPORTS = ['Locale'];
const EXPECTED_CALLERS = [
  'src-react/App.tsx',
  'src-react/components/CropDialog.tsx',
  'src-react/components/CropWindow.tsx',
  'src-react/components/EffectsPanel.tsx',
  'src-react/components/ExportDialog.tsx',
  'src-react/components/ImportDialog.tsx',
  'src-react/components/Inspector.tsx',
  'src-react/components/MaterialLibrary.tsx',
  'src-react/components/QueueDialog.tsx',
  'src-react/components/SettingsDialog.tsx',
  'src-react/components/Timeline.tsx',
  'src-react/components/Viewer.tsx',
];
const EXPECTED_IMPORT_COUNT = 13;
const EXPECTED_EDGES = [
  'i18n.ts->locale',
  'i18n.ts->engine',
  'engine->locale',
  'engine->dictionaries',
  'engine->phrases',
  'dictionaries->locale',
];
const STATE_TOKENS = [
  'window',
  'localStorage',
  'useSyncExternalStore',
  'LOCALE_KEY',
  'listeners',
  'current',
  'subscribe',
];
const PREFIX_MARKERS = [
  '已导入视频：',
  '已导入音频：',
  '已导入单张图片：',
  '已加入轨道：',
  '已分离音频并加入音频轨：',
  '正在读取视频…',
  '正在读取音频…',
  '正在读取图片…',
  '正在扫描序列…',
];

function walkFiles(dirRel, extensions) {
  const out = [];
  const dir = path.join(ROOT, dirRel);
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (extensions.some((ext) => entry.name.endsWith(ext)))
        out.push(path.relative(ROOT, full).split(path.sep).join('/'));
    }
  }
  return out.sort();
}

function readVirtual() {
  const virtual = {};
  for (const dir of ['src-react', 'tests', 'scripts']) {
    for (const rel of walkFiles(dir, ['.ts', '.tsx', '.js', '.mjs', '.cjs'])) {
      virtual[rel] = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    }
  }
  return virtual;
}

// 轻量 JS/TS/TSX 词法器：剥注释/字符串（可选），识别 regex literal（与 tests/windowApiBoundary.test.js 同款）。
function stripSource(source, blankStrings) {
  const out = source.split('');
  const blank = (from, to) => {
    for (let k = from; k < to; k += 1) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
  };
  const n = source.length;
  let i = 0;
  let regexAllowed = true;
  while (i < n) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      let j = source.indexOf('\n', i + 2);
      if (j < 0) j = n;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && next === '*') {
      let j = source.indexOf('*/', i + 2);
      j = j < 0 ? n : j + 2;
      blank(i, j);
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
      if (blankStrings) blank(i, j);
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
        blank(i, j);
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

function stripCommentsOnly(source) {
  return stripSource(source, false);
}

function readQuoted(source, quoteIndex) {
  const quote = source[quoteIndex];
  if (quote !== "'" && quote !== '"') return null;
  let value = '';
  let i = quoteIndex + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      value += source[i + 1] ?? '';
      i += 2;
      continue;
    }
    if (ch === quote) return { value, end: i + 1 };
    value += ch;
    i += 1;
  }
  return null;
}

function skipSpaces(text, index) {
  let i = index;
  while (i < text.length && /\s/.test(text[i])) i += 1;
  return i;
}

// 识别真实模块引用：在剥掉注释/字符串/正则后的代码里找 import/export/require 关键字，再从原文读说明符。
function scanModuleRefs(source) {
  const code = stripCommentsAndStrings(source);
  const refs = [];
  const kwRe = /\b(import|export|require)\b/g;
  let match;
  while ((match = kwRe.exec(code))) {
    const kw = match[1];
    const j = match.index + kw.length;
    if (kw === 'require') {
      let k = skipSpaces(source, j);
      if (source[k] !== '(') continue;
      k = skipSpaces(source, k + 1);
      const quoted = readQuoted(source, k);
      if (quoted) refs.push({ kind: 'require', spec: quoted.value });
      continue;
    }
    if (kw === 'import') {
      let k = skipSpaces(source, j);
      if (source[k] === '(') {
        k = skipSpaces(source, k + 1);
        const quoted = readQuoted(source, k);
        if (quoted) refs.push({ kind: 'dynamic-import', spec: quoted.value });
        continue;
      }
      if (code[k] === '.') continue;
      if (source[k] === "'" || source[k] === '"') {
        const quoted = readQuoted(source, k);
        if (quoted) refs.push({ kind: 'import', spec: quoted.value, clause: '' });
        continue;
      }
      const fromMatch = /\bfrom\b/g;
      fromMatch.lastIndex = k;
      const fm = fromMatch.exec(code);
      if (!fm) continue;
      let q = skipSpaces(source, fm.index + 4);
      if (source[q] !== "'" && source[q] !== '"') continue;
      const quoted = readQuoted(source, q);
      if (quoted) {
        refs.push({ kind: 'import', spec: quoted.value, clause: code.slice(j, fm.index).trim() });
      }
      continue;
    }
    if (kw === 'export') {
      const mm = /^\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*from\b/.exec(code.slice(j));
      if (!mm) continue;
      let q = skipSpaces(source, j + mm[0].length);
      const quoted = readQuoted(source, q);
      if (quoted) refs.push({ kind: 'export-from', spec: quoted.value });
    }
  }
  return refs;
}

function normalizeRel(fromRel, spec) {
  const base = path.posix.dirname(fromRel);
  return path.posix.normalize(path.posix.join(base, spec)).replace(/\.(ts|tsx|js|mjs|cjs)$/, '');
}

function parseBucket(source) {
  const errors = [];
  const code = stripCommentsAndStrings(source);
  if (/\bexport\s+default\b/.test(code)) errors.push({ code: 'bucket-default', detail: 'export default 不允许' });
  if (/\bexport\s*\*/.test(code)) errors.push({ code: 'bucket-star', detail: 'export * 不允许' });
  const statements = [];
  const re = /export\s+(type\s+)?\{([^}]*)\}\s*from\b/g;
  let cursor = 0;
  let match;
  while ((match = re.exec(code))) {
    if (code.slice(cursor, match.index).replace(/[;\s]/g, '') !== '') {
      errors.push({ code: 'bucket-extra-code', detail: code.slice(cursor, match.index).trim().slice(0, 80) });
    }
    let q = skipSpaces(source, re.lastIndex);
    const quoted = readQuoted(source, q);
    if (!quoted) {
      errors.push({ code: 'bucket-syntax', detail: '说明符缺失' });
      break;
    }
    const names = match[2]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    statements.push({ type: Boolean(match[1]), names, spec: quoted.value });
    cursor = quoted.end;
    re.lastIndex = quoted.end;
  }
  if (code.slice(cursor).replace(/[;\s]/g, '') !== '') {
    errors.push({ code: 'bucket-extra-code', detail: code.slice(cursor).trim().slice(0, 80) });
  }
  return { statements, errors };
}

function extractFunctionBody(code, name) {
  const re = new RegExp(`function\\s+${name}\\s*\\(`);
  const m = re.exec(code);
  if (!m) return null;
  const open = code.indexOf('{', m.index);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1;
    else if (code[i] === '}') {
      depth -= 1;
      if (depth === 0) return code.slice(open + 1, i);
    }
  }
  return null;
}

function hasDirectedCycle(edges) {
  const graph = new Map();
  for (const edge of edges) {
    const [from, to] = edge.split('->');
    if (!graph.has(from)) graph.set(from, []);
    graph.get(from).push(to);
  }
  const visiting = new Set();
  const done = new Set();
  const visit = (node) => {
    if (visiting.has(node)) return true;
    if (done.has(node)) return false;
    visiting.add(node);
    for (const next of graph.get(node) || []) if (visit(next)) return true;
    visiting.delete(node);
    done.add(node);
    return false;
  };
  for (const node of graph.keys()) if (visit(node)) return true;
  return false;
}

function evaluateDictionaries(source) {
  let js = source.replace(/^import\s+type[\s\S]*?;\s*$/m, '');
  js = js.replace(/^const\s+(zh|en|ja)\s*:\s*Record<string,\s*string>\s*=\s*/gm, 'const $1 = ');
  js = js.replace(/^export\s+const\s+dictionaries\s*:\s*Record<[^=]+=\s*/m, 'const dictionaries = ');
  js = js.replace(/^export\s*\{\s*zh\s*\}\s*;?\s*$/m, '');
  js += '\nmodule.exports = { zh, en, ja, dictionaries };';
  const sandbox = { module: { exports: {} } };
  vm.runInNewContext(js, sandbox, { timeout: 2000 });
  return sandbox.module.exports;
}

function evaluatePhrases(source) {
  let js = source.replace(/^export\s+const\s+phrases\s*:\s*[\s\S]*?=\s*\{/m, 'module.exports = {');
  js = js.replace(/^export\s+/gm, '');
  const sandbox = { module: { exports: {} } };
  vm.runInNewContext(js, sandbox, { timeout: 2000 });
  return sandbox.module.exports;
}

function phraseSourceEntries(source) {
  const keyRe = /^ {2}(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|[^:\s][^:]*?)\s*:\s*(?:\{|$)/;
  const entries = [];
  for (const line of source.split('\n')) {
    if (!keyRe.test(line)) continue;
    const colon = line.indexOf(':');
    let key = line.slice(2, colon).trim();
    if ((key.startsWith("'") && key.endsWith("'")) || (key.startsWith('"') && key.endsWith('"'))) {
      key = key.slice(1, -1);
    }
    entries.push({ key, multiline: !line.includes('{ en:'), lateBrace: /:\s*$/.test(line) });
  }
  return entries;
}

function audit(virtual) {
  const errors = [];
  const push = (code, detail) => errors.push({ code, detail });
  const bucket = virtual[BUCKET_REL];
  if (typeof bucket !== 'string') {
    push('bucket-missing', BUCKET_REL);
    return errors;
  }
  const parsed = parseBucket(bucket);
  errors.push(...parsed.errors);
  const typeStmt = parsed.statements.filter((s) => s.type);
  const valueStmt = parsed.statements.filter((s) => !s.type);
  if (
    typeStmt.length !== 1 ||
    typeStmt[0].spec !== './i18n/locale' ||
    JSON.stringify(typeStmt[0].names) !== JSON.stringify(TYPE_EXPORTS)
  ) {
    push('bucket-type-exports', JSON.stringify(typeStmt));
  }
  const valueNames = valueStmt.flatMap((s) => s.names);
  if (
    valueStmt.length !== 1 ||
    valueStmt[0].spec !== './i18n/engine' ||
    new Set(valueNames).size !== valueNames.length ||
    JSON.stringify([...valueNames].sort()) !== JSON.stringify([...VALUE_EXPORTS].sort())
  ) {
    push('bucket-value-exports', JSON.stringify(valueStmt));
  }
  if (valueNames.includes('Locale') || typeStmt.length !== 1) push('bucket-export-surface', '编译期 1 type + 6 值');

  const expectedInternal = new Set(INTERNAL_RELS);
  for (const rel of Object.keys(virtual)) {
    if (!rel.startsWith('src-react/lib/i18n/')) continue;
    if (!expectedInternal.has(rel)) {
      push(rel.endsWith('/index.ts') ? 'index-file' : 'unexpected-module-file', rel);
    }
  }
  for (const rel of INTERNAL_RELS) if (typeof virtual[rel] !== 'string') push('missing-module-file', rel);

  const codeByName = {};
  for (const name of INTERNAL) {
    const rel = `src-react/lib/i18n/${name}.ts`;
    if (typeof virtual[rel] === 'string') codeByName[name] = stripCommentsAndStrings(virtual[rel]);
  }
  const edges = new Set();
  if (typeStmt[0]?.spec === './i18n/locale') edges.add('i18n.ts->locale');
  if (valueStmt[0]?.spec === './i18n/engine') edges.add('i18n.ts->engine');
  for (const name of INTERNAL) {
    const rel = `src-react/lib/i18n/${name}.ts`;
    if (typeof virtual[rel] !== 'string') continue;
    for (const ref of scanModuleRefs(virtual[rel])) {
      if (ref.spec === 'react') {
        if (name !== 'engine') push('data-module-import', `${name} -> react`);
        continue;
      }
      if (!ref.spec.startsWith('.')) {
        push('unexpected-external-import', `${name} -> ${ref.spec}`);
        continue;
      }
      const resolved = normalizeRel(rel, ref.spec);
      const target = resolved.startsWith('src-react/lib/i18n/') ? resolved.slice('src-react/lib/i18n/'.length) : null;
      if (!target || !INTERNAL.includes(target)) {
        push('unexpected-import', `${name} -> ${ref.spec}`);
        continue;
      }
      edges.add(`${name}->${target}`);
    }
  }
  const edgeList = [...edges].sort();
  if (JSON.stringify(edgeList) !== JSON.stringify([...EXPECTED_EDGES].sort())) push('dag-edges', edgeList.join(','));
  if (hasDirectedCycle(edgeList)) push('dependency-cycle', edgeList.join(','));

  for (const name of INTERNAL) {
    const code = codeByName[name];
    if (code === undefined) continue;
    if (name !== 'engine') {
      for (const token of STATE_TOKENS) {
        if (new RegExp(`\\b${token}\\b`).test(code)) push('state-outside-engine', `${name}: ${token}`);
      }
    }
  }
  const engineCode = codeByName.engine || '';
  const stateRe = [
    ['LOCALE_KEY', /\bconst\s+LOCALE_KEY\b/g],
    ['listeners', /\bconst\s+listeners\b/g],
    ['current', /\blet\s+current\b/g],
    ['subscribe', /\bfunction\s+subscribe\b/g],
  ];
  for (const [label, re] of stateRe) {
    const count = (engineCode.match(re) || []).length;
    if (count !== 1) push('state-definition-count', `${label}=${count}`);
  }
  const normalizedEngine = engineCode.replace(/\s+/g, '');
  const setBody = extractFunctionBody(engineCode, 'setLocale');
  if (!setBody) push('setLocale-missing', 'setLocale');
  else {
    const loc = setBody.replace(/\s+/g, '');
    const a = loc.indexOf('if(next===current)return;');
    const b = loc.indexOf('current=next;');
    const c = loc.indexOf('window.localStorage.setItem(LOCALE_KEY,next);');
    const d = loc.indexOf('listeners.forEach(');
    if (!(a >= 0 && b > a && c > b && d > c)) push('setLocale-order', loc);
  }
  const subBody = extractFunctionBody(engineCode, 'subscribe');
  if (!subBody) push('subscribe-missing', 'subscribe');
  else {
    const sub = subBody.replace(/\s+/g, '');
    if (!sub.includes('listeners.add(listener);') || !sub.includes('return()=>listeners.delete(listener);')) {
      push('subscribe-wiring', sub);
    }
  }
  const useTBody = extractFunctionBody(engineCode, 'useT');
  if (!useTBody) push('useT-missing', 'useT');
  else {
    const ut = useTBody.replace(/\s+/g, '');
    if (
      !ut.includes('useLocale();') ||
      !/return\s+t\s*;/.test(useTBody) ||
      useTBody.indexOf('useLocale()') > useTBody.indexOf('return t')
    )
      push('useT-wiring', ut);
  }
  if (!normalizedEngine.includes('useSyncExternalStore(subscribe,getLocale,getLocale)'))
    push('hooks-wiring', 'useLocale');

  // D1-C 调用面
  const callerFiles = new Set();
  let callerImports = 0;
  for (const rel of Object.keys(virtual)) {
    if (!rel.startsWith('src-react/') || !/\.(ts|tsx)$/.test(rel)) continue;
    if (rel === BUCKET_REL || rel.startsWith('src-react/lib/i18n/')) continue;
    for (const ref of scanModuleRefs(virtual[rel])) {
      if (!ref.spec.startsWith('.')) continue;
      const resolved = normalizeRel(rel, ref.spec);
      if (resolved === 'src-react/lib/i18n') {
        callerImports += 1;
        callerFiles.add(rel);
        if (ref.kind !== 'import') push('caller-import-shape', `${rel}: ${ref.kind}`);
        if (ref.kind === 'import' && !/^\{/.test(ref.clause || ''))
          push('caller-import-shape', `${rel}: ${ref.clause}`);
      } else if (resolved.startsWith('src-react/lib/i18n/')) {
        push('deep-import', `${rel}: ${ref.spec}`);
      }
    }
  }
  if (JSON.stringify([...callerFiles].sort()) !== JSON.stringify([...EXPECTED_CALLERS].sort())) {
    push('caller-file-set', [...callerFiles].sort().join(','));
  }
  if (callerImports !== EXPECTED_IMPORT_COUNT) push('caller-import-count', String(callerImports));
  for (const rel of Object.keys(virtual)) {
    if (!(rel.startsWith('tests/') || rel.startsWith('scripts/'))) continue;
    if (!/\.(js|mjs|cjs|ts|tsx)$/.test(rel)) continue;
    for (const ref of scanModuleRefs(virtual[rel])) {
      if (!ref.spec.startsWith('.')) continue;
      const resolved = normalizeRel(rel, ref.spec);
      if (resolved === 'src-react/lib/i18n' || resolved.startsWith('src-react/lib/i18n/')) {
        push('test-script-internal-import', `${rel}: ${ref.spec}`);
      }
    }
  }

  // D1-D 数据与规则形状
  try {
    const dicts = evaluateDictionaries(virtual['src-react/lib/i18n/dictionaries.ts']);
    const zh = Object.keys(dicts.zh);
    const en = Object.keys(dicts.en);
    const ja = Object.keys(dicts.ja);
    if (zh.length !== 77 || en.length !== 77 || ja.length !== 76)
      push('dictionary-keys', `${zh.length}/${en.length}/${ja.length}`);
    if (en.some((k) => !zh.includes(k)) || zh.some((k) => !en.includes(k))) push('dictionary-keys', 'en != zh');
    const missingJa = zh.filter((k) => !ja.includes(k));
    if (missingJa.length !== 1 || missingJa[0] !== 'inspector.markers')
      push('dictionary-keys', `ja missing ${missingJa.join(',')}`);
    for (const localeName of ['zh', 'en', 'ja']) {
      for (const [k, val] of Object.entries(dicts[localeName])) {
        if (typeof val !== 'string' || val.length === 0) push('dictionary-values', `${localeName}.${k}`);
      }
    }
    if (Object.keys(dicts.dictionaries).length !== 3 || dicts.dictionaries['zh-CN'] !== dicts.zh) {
      push('dictionary-map', 'dictionaries');
    }
  } catch (error) {
    push('dictionary-parse', String(error && error.message));
  }
  try {
    const phrases = evaluatePhrases(virtual['src-react/lib/i18n/phrases.ts']);
    const keys = Object.keys(phrases);
    if (keys.length !== 632) push('phrases-count', String(keys.length));
    const entries = phraseSourceEntries(virtual['src-react/lib/i18n/phrases.ts']);
    const sourceKeys = entries.map((e) => e.key);
    const duplicates = sourceKeys.filter((key, index) => sourceKeys.indexOf(key) !== index);
    if (duplicates.length) push('phrases-duplicate', [...new Set(duplicates)].join(','));
    if (entries.length !== 632) push('phrases-count', `source=${entries.length}`);
    const multi = entries.filter((e) => e.multiline).length;
    const late = entries.filter((e) => e.lateBrace).length;
    if (multi !== 138 || late !== 3) push('phrases-shape', `multi=${multi} late=${late}`);
    for (const key of keys) {
      const val = phrases[key];
      if (!val || typeof val.en !== 'string' || !val.en || typeof val.ja !== 'string' || !val.ja) {
        push('phrases-empty', key);
      }
    }
    const dictKeys = new Set();
    try {
      for (const key of Object.keys(evaluateDictionaries(virtual['src-react/lib/i18n/dictionaries.ts']).zh))
        dictKeys.add(key);
    } catch {}
    for (const key of keys) if (dictKeys.has(key)) push('phrases-overlap', key);
  } catch (error) {
    push('phrases-parse', String(error && error.message));
  }
  try {
    const raw = virtual['src-react/lib/i18n/engine.ts'];
    const start = raw.indexOf('export function translatePhrase');
    const end = raw.indexOf('export function getLocale');
    if (start < 0 || end < 0) push('translate-rules', 'translatePhrase/getLocale missing');
    else {
      const body = raw.slice(start, end);
      const prefixLines = body.match(/^\s*\['[^']+',\s*'[^']+',\s*'[^']+'\],?\s*$/gm) || [];
      if (prefixLines.length !== 9) push('translate-rules', `prefixes=${prefixLines.length}`);
      let lastIndex = -1;
      for (const marker of PREFIX_MARKERS) {
        const index = body.indexOf(marker);
        if (index < 0 || index <= lastIndex) push('translate-rules', `prefix-order ${marker}`);
        lastIndex = index;
      }
      const p0 = body.indexOf('const patterns');
      const c0 = body.indexOf('const count');
      if (p0 < 0 || c0 < 0 || c0 < p0) push('translate-rules', 'patterns/count block missing');
      else {
        const patternsBlock = body.slice(p0, c0);
        const countBlock = body.slice(c0);
        const patternRegexes = patternsBlock.match(/\/\^/g) || [];
        const countRegexes = countBlock.match(/\/\^/g) || [];
        if (patternRegexes.length !== 18) push('translate-rules', `patterns=${patternRegexes.length}`);
        if (countRegexes.length !== 1) push('translate-rules', `count=${countRegexes.length}`);
        const distinct = new Set(patternsBlock.match(/\/\^[^\n]*\//g) || []);
        if (distinct.size !== 18) push('translate-rules', `distinct=${distinct.size}`);
      }
      if (!body.includes('已导入 (\\d+) 个视频') || !body.includes('Imported ' + '$' + '{count[1]} video(s)')) {
        push('translate-rules', 'count special');
      }
    }
  } catch (error) {
    push('translate-rules', String(error && error.message));
  }
  return errors;
}

const EXPECTED_ERRORS = {
  'bucket default': [
    'bucket-default',
    (v) => {
      v[BUCKET_REL] += 'export default 1;\n';
    },
  ],
  'bucket implementation': [
    'bucket-extra-code',
    (v) => {
      v[BUCKET_REL] += 'export const impl = 1;\n';
    },
  ],
  'bucket export star': [
    'bucket-star',
    (v) => {
      v[BUCKET_REL] += "export * from './i18n/engine';\n";
    },
  ],
  'bucket missing export': [
    'bucket-value-exports',
    (v) => {
      v[BUCKET_REL] = v[BUCKET_REL].replace(', useT', '');
    },
  ],
  'bucket extra export': [
    'bucket-value-exports',
    (v) => {
      v[BUCKET_REL] = v[BUCKET_REL].replace('useT }', 'useT, extra }');
    },
  ],
  'bucket wrong module': [
    'bucket-type-exports',
    (v) => {
      v[BUCKET_REL] = v[BUCKET_REL].replace('./i18n/locale', './i18n/locales');
    },
  ],
  'deep import in caller': [
    'deep-import',
    (v) => {
      v['src-react/components/CropDialog.tsx'] = v['src-react/components/CropDialog.tsx'].replace(
        "from '../lib/i18n'",
        "from '../lib/i18n/engine'",
      );
    },
  ],
  'index file appears': [
    'index-file',
    (v) => {
      v['src-react/lib/i18n/index.ts'] = 'export {};\n';
    },
  ],
  'data module imports react': [
    'data-module-import',
    (v) => {
      v['src-react/lib/i18n/phrases.ts'] = "import { useState } from 'react';\n" + v['src-react/lib/i18n/phrases.ts'];
    },
  ],
  'state defined twice': [
    'state-definition-count',
    (v) => {
      v['src-react/lib/i18n/engine.ts'] = v['src-react/lib/i18n/engine.ts'].replace(
        'const listeners = new Set',
        'const listeners = new Set(); const listeners = new Set',
      );
    },
  ],
  'dependency cycle': [
    'dependency-cycle',
    (v) => {
      v['src-react/lib/i18n/phrases.ts'] = "import { t } from './engine';\n" + v['src-react/lib/i18n/phrases.ts'];
    },
  ],
  'phrases duplicate key': [
    'phrases-duplicate',
    (v) => {
      v['src-react/lib/i18n/phrases.ts'] = v['src-react/lib/i18n/phrases.ts'].replace(
        "  审片: { en: 'Review', ja: 'レビュー' },",
        "  审片: { en: 'Review', ja: 'レビュー' },\n  审片: { en: 'Review', ja: 'レビュー' },",
      );
    },
  ],
  'dictionary keyset changed': [
    'dictionary-keys',
    (v) => {
      v['src-react/lib/i18n/dictionaries.ts'] = v['src-react/lib/i18n/dictionaries.ts'].replace(
        "  'app.subtitle': '多轨审片',\n",
        '',
      );
    },
  ],
  'caller file set changed': [
    'caller-file-set',
    (v) => {
      v['src-react/components/CropDialog.tsx'] = v['src-react/components/CropDialog.tsx'].replace(
        /^import \{ translatePhrase \} from '\.\.\/lib\/i18n';\r?\n/m,
        '',
      );
    },
  ],
  'script imports internal module': [
    'test-script-internal-import',
    (v) => {
      v['scripts/i18n-parity.mjs'] += "\nimport { t } from '../src-react/lib/i18n/engine';\n";
    },
  ],
  'caller default import': [
    'caller-import-shape',
    (v) => {
      v['src-react/components/CropDialog.tsx'] = v['src-react/components/CropDialog.tsx'].replace(
        "import { translatePhrase } from '../lib/i18n'",
        "import translatePhrase from '../lib/i18n'",
      );
    },
  ],
  'caller dynamic import': [
    'caller-import-shape',
    (v) => {
      v['src-react/components/CropDialog.tsx'] += "\nconst dyn = import('../lib/i18n');\n";
    },
  ],
  'translate regex removed': [
    'translate-rules',
    (v) => {
      v['src-react/lib/i18n/engine.ts'] = v['src-react/lib/i18n/engine.ts'].replace(
        / {4}\[\/\^音频 \(\\d\+\)\$\/[^\n]*\n/,
        '',
      );
    },
  ],
};

function cloneVirtual(base) {
  return { ...base };
}

test('S5 D1-A 兼容桶与导出面：2 条再导出、编译期 7 名（1 type + 6 值）、无实现/默认/星号', () => {
  const v = readVirtual();
  const bucket = v[BUCKET_REL];
  const parsed = parseBucket(bucket);
  assert.deepStrictEqual(parsed.errors, []);
  assert.strictEqual(parsed.statements.length, 2);
  const typeStmt = parsed.statements.find((s) => s.type);
  const valueStmt = parsed.statements.find((s) => !s.type);
  assert.deepStrictEqual(typeStmt, { type: true, names: ['Locale'], spec: './i18n/locale' });
  assert.strictEqual(valueStmt.spec, './i18n/engine');
  assert.deepStrictEqual([...valueStmt.names].sort(), [...VALUE_EXPORTS].sort());
  assert.strictEqual(valueStmt.names.length, 6);
  const compileNames = [...typeStmt.names, ...valueStmt.names];
  assert.strictEqual(new Set(compileNames).size, 7);
  assert.strictEqual(compileNames.includes('Locale'), true);
  assert.strictEqual(
    /\b(?:const|let|var|function|class)\b|\bexport\s+default\b|\bexport\s*\*/.test(stripCommentsAndStrings(bucket)),
    false,
  );
  assert.strictEqual(
    parsed.statements.filter((s) => s.type).length + parsed.statements.filter((s) => !s.type).length,
    2,
  );
});

test('S5 D1-B 模块集合、依赖 DAG、状态单例与 hooks/setLocale/subscribe 接线', () => {
  const v = readVirtual();
  const errors = audit(v);
  assert.deepStrictEqual(errors, []);
  const files = Object.keys(v).filter((rel) => rel.startsWith('src-react/lib/i18n/'));
  assert.deepStrictEqual(files.sort(), [...INTERNAL_RELS].sort());
  assert.strictEqual(
    files.some((rel) => rel.endsWith('/index.ts')),
    false,
  );
  const engineCode = stripCommentsAndStrings(v['src-react/lib/i18n/engine.ts']);
  assert.match(engineCode, /\bconst\s+LOCALE_KEY\b/);
  assert.match(engineCode, /\bconst\s+listeners\b/);
  assert.match(engineCode, /\blet\s+current\b/);
  assert.match(engineCode, /\bfunction\s+subscribe\b/);
  for (const name of ['locale', 'dictionaries', 'phrases']) {
    const code = stripCommentsAndStrings(v[`src-react/lib/i18n/${name}.ts`]);
    for (const token of STATE_TOKENS) assert.doesNotMatch(code, new RegExp(`\\b${token}\\b`), `${name}: ${token}`);
  }
  assert.match(v['src-react/lib/i18n/phrases.ts'], /window/i);
  assert.match(v['src-react/lib/i18n/phrases.ts'], /current/i);
});

test('S5 D1-C 调用面：12 文件 / 13 条 import 全部经桶，无 deep/default/namespace/动态/require；tests/scripts 不 import 内部模块', () => {
  const v = readVirtual();
  const errors = audit(v);
  assert.deepStrictEqual(errors, []);
  const refs = [];
  for (const rel of Object.keys(v).filter((r) => r.startsWith('src-react/') && /\.(ts|tsx)$/.test(r))) {
    for (const ref of scanModuleRefs(v[rel])) {
      if (ref.spec.startsWith('.') && normalizeRel(rel, ref.spec) === 'src-react/lib/i18n') refs.push({ rel, ...ref });
    }
  }
  assert.strictEqual(refs.length, 13);
  assert.strictEqual(new Set(refs.map((r) => r.rel)).size, 12);
  assert.ok(refs.every((r) => r.kind === 'import' && /^\{/.test(r.clause)));
  assert.strictEqual(refs.filter((r) => r.rel === 'src-react/components/Timeline.tsx').length, 2);
  for (const rel of ['tests/i18nSplit.test.js', 'scripts/i18n-parity.mjs']) assert.strictEqual(typeof v[rel], 'string');
});

test('S5 D1-D 数据与规则结构：77/77/76 字典、632 短语（138 多行 / 3 晚 {）、9 前缀 + 18 正则 + count 特例', () => {
  const v = readVirtual();
  const errors = audit(v);
  assert.deepStrictEqual(errors, []);
  const dicts = evaluateDictionaries(v['src-react/lib/i18n/dictionaries.ts']);
  assert.deepStrictEqual(
    [Object.keys(dicts.zh).length, Object.keys(dicts.en).length, Object.keys(dicts.ja).length],
    [77, 77, 76],
  );
  assert.strictEqual('inspector.markers' in dicts.ja, false);
  assert.strictEqual('inspector.markers' in dicts.zh, true);
  const phrases = evaluatePhrases(v['src-react/lib/i18n/phrases.ts']);
  assert.strictEqual(Object.keys(phrases).length, 632);
  const entries = phraseSourceEntries(v['src-react/lib/i18n/phrases.ts']);
  assert.strictEqual(entries.length, 632);
  assert.strictEqual(entries.filter((e) => e.multiline).length, 138);
  assert.strictEqual(entries.filter((e) => e.lateBrace).length, 3);
  assert.strictEqual(new Set(entries.map((e) => e.key)).size, 632);
  const raw = v['src-react/lib/i18n/engine.ts'];
  const body = raw.slice(raw.indexOf('export function translatePhrase'), raw.indexOf('export function getLocale'));
  assert.strictEqual((body.match(/^\s*\['[^']+',\s*'[^']+',\s*'[^']+'\],?\s*$/gm) || []).length, 9);
  const p0 = body.indexOf('const patterns');
  const c0 = body.indexOf('const count');
  assert.strictEqual((body.slice(p0, c0).match(/\/\^/g) || []).length, 18);
  assert.strictEqual((body.slice(c0).match(/\/\^/g) || []).length, 1);
});

test('S5 D1-E 负向 fixture（18 类）全部被同一 audit 检出，并给出对应错误码', () => {
  const base = readVirtual();
  const names = Object.keys(EXPECTED_ERRORS);
  assert.ok(names.length >= 12);
  for (const name of names) {
    const [code, mutate] = EXPECTED_ERRORS[name];
    const v = cloneVirtual(base);
    mutate(v);
    const errors = audit(v);
    const codes = errors.map((e) => e.code);
    assert.ok(codes.includes(code), `${name}: 期望 ${code}，实得 [${[...new Set(codes)].join(', ')}]`);
  }
});

test('S5 D1-E 正例/形变（10 类）不误报：引号/分号/重排/注释/字符串/正则/alias/行尾空白/晚 {/window-current 译文', () => {
  const base = readVirtual();
  const positive = [
    [
      '单引号桶',
      (v) => {
        v[BUCKET_REL] = v[BUCKET_REL].replace(/"/g, "'");
      },
    ],
    [
      '双引号桶',
      (v) => {
        v[BUCKET_REL] = v[BUCKET_REL].replace(/'/g, '"');
      },
    ],
    [
      '无分号桶',
      (v) => {
        v[BUCKET_REL] = v[BUCKET_REL].replace(/;/g, '');
      },
    ],
    [
      '导出重排跨行',
      (v) => {
        v[BUCKET_REL] =
          "export {\n  useT,\n  useLocale,\n  translatePhrase,\n  t,\n  setLocale,\n  getLocale,\n} from './i18n/engine';\n\nexport type { Locale } from './i18n/locale';\n";
      },
    ],
    [
      '注释内伪 import / 伪状态不误报',
      (v) => {
        v['src-react/lib/i18n/phrases.ts'] =
          "// import { t } from './engine'; window current localStorage\n/* const listeners = new Set(); subscribe */\n" +
          v['src-react/lib/i18n/phrases.ts'];
      },
    ],
    [
      '字符串/正则字面量内伪 import 与 window/current 不误报',
      (v) => {
        v['src-react/lib/i18n/engine.ts'] +=
          "\nconst __fixtureText = \"import { t } from './phrases'; window current localStorage\";\nconst __fixtureRe = /window|current|import .* from '\\.\\/x'/;\n";
      },
    ],
    [
      'import alias 重命名',
      (v) => {
        v['src-react/lib/i18n/dictionaries.ts'] = v['src-react/lib/i18n/dictionaries.ts']
          .replace("import type { Locale } from './locale';", "import type { Locale as Lang } from './locale';")
          .replace(/Record<Locale,/g, 'Record<Lang,');
      },
    ],
    [
      '行尾空白',
      (v) => {
        v[BUCKET_REL] = v[BUCKET_REL].replace(/\n/g, '   \n');
      },
    ],
    [
      '3 条晚 { 条目计数的真实语料',
      () => {
        const entries = phraseSourceEntries(base['src-react/lib/i18n/phrases.ts']);
        assert.strictEqual(entries.length, 632);
        assert.strictEqual(entries.filter((e) => e.lateBrace).length, 3);
      },
    ],
    [
      '翻译值含 window/current 不误报',
      () => {
        const phrases = base['src-react/lib/i18n/phrases.ts'];
        assert.match(phrases, /window/i);
        assert.match(phrases, /current/i);
        assert.deepStrictEqual(audit(base), []);
      },
    ],
  ];
  assert.ok(positive.length >= 8);
  for (const [name, mutate] of positive) {
    const v = cloneVirtual(base);
    mutate(v);
    const errors = audit(v);
    assert.deepStrictEqual(errors, [], `${name}: ${JSON.stringify(errors.slice(0, 5))}`);
  }
});

test('S5 D1-F 真实源码审计 0 错误（D1-A..D 的同一 audit）', () => {
  assert.deepStrictEqual(audit(readVirtual()), []);
});
