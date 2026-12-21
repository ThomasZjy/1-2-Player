'use strict';

// P4-3 S2（ADR-0010 / T28）：main/p1.js 兼容桶与 main/p1/ 6 域的结构、出口、归属、DAG、状态单写者测试。
// 纯静态：只读源码文本，不 require main/p1.js、不 require electron、不启 Electron、不写磁盘。
// 结构测试不证明运行时语义等价；运行时等价由 D3 纯搬迁审计与 D4/D5/E2E 证明。

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const P1_DIR = path.join(ROOT, 'main', 'p1');
const BUCKET_FILE = path.join(ROOT, 'main', 'p1.js');

const ALL_DOMAINS = ['common', 'imports', 'session', 'frameExport', 'streamExport', 'directExport'];
const DOMAINS = ['imports', 'session', 'frameExport', 'streamExport', 'directExport'];
const DOMAIN_FILES = ALL_DOMAINS.map((d) => d + '.js');
const BUCKET_REQUIRES = ['imports', 'session', 'frameExport', 'streamExport', 'directExport'];
const COMMON_TOOLS = ['normalizeFsPath', 'safeName', 'assertWritableTarget', 'notify'];
const PUBLIC_ORDER = [
  'VIDEO_EXTENSIONS',
  'commitImages',
  'sourceFromSequence',
  'importVideo',
  'importSingleImage',
  'separateAudio',
  'importAudio',
  'waveform',
  'saveSession',
  'loadSession',
  'clearSession',
  'wasSessionActive',
  'beginFrameExport',
  'previewSequenceExport',
  'beginStreamExport',
  'directVideoExport',
  'writeStreamFrame',
  'writeStreamChunk',
  'finishStreamExport',
  'cancelStreamExport',
  'writeFrame',
  'finishFrameExport',
  'cancelFrameExport',
  'rehydrateProject',
  'restoreImageProxies',
];
const DOMAIN_EXPORTS = {
  common: ['normalizeFsPath', 'safeName', 'assertWritableTarget', 'notify'],
  imports: [
    'VIDEO_EXTENSIONS',
    'commitImages',
    'sourceFromSequence',
    'importVideo',
    'importSingleImage',
    'separateAudio',
    'importAudio',
    'waveform',
  ],
  session: [
    'saveSession',
    'loadSession',
    'clearSession',
    'wasSessionActive',
    'rehydrateProject',
    'restoreImageProxies',
  ],
  frameExport: ['beginFrameExport', 'previewSequenceExport', 'writeFrame', 'finishFrameExport', 'cancelFrameExport'],
  streamExport: [
    'beginStreamExport',
    'writeStreamFrame',
    'writeStreamChunk',
    'finishStreamExport',
    'cancelStreamExport',
  ],
  directExport: ['directVideoExport'],
};
const EXPECTED_DECLARATIONS = {
  common: {
    function: ['normalizeFsPath', 'safeName', 'assertWritableTarget', 'notify'],
    const: [],
    let: [],
  },
  imports: {
    function: [
      'parseVideoInfo',
      'probeVideo',
      'makeVideoDerivatives',
      'sourceFromSequence',
      'commitImages',
      'importVideo',
      'importSingleImage',
      'separateAudio',
      'importAudio',
      'waveform',
    ],
    const: ['VIDEO_EXTENSIONS', 'videoJobs', 'waveformJobs'],
    let: [],
  },
  session: {
    function: [
      'sessionPath',
      'hydrateCachedSource',
      'rehydrateProject',
      'saveSession',
      'loadSession',
      'restoreImageProxies',
      'clearSession',
      'wasSessionActive',
    ],
    const: ['SAFE_MODE'],
    let: ['sessionActive'],
  },
  frameExport: {
    function: [
      'timestamp',
      'resolveSequenceExportPlan',
      'previewSequenceExport',
      'beginFrameExport',
      'writeFrame',
      'finishFrameExport',
      'cancelFrameExport',
    ],
    const: ['activeExports'],
    let: [],
  },
  streamExport: {
    function: ['beginStreamExport', 'writeStreamFrame', 'finishStreamExport', 'writeStreamChunk', 'cancelStreamExport'],
    const: ['activeStreams'],
    let: [],
  },
  directExport: {
    function: ['directVideoExport'],
    const: [],
    let: [],
  },
  bucket: { function: [], const: [], let: [] },
};
const MUTABLE_STATE_OWNERS = {
  videoJobs: 'imports',
  waveformJobs: 'imports',
  activeExports: 'frameExport',
  activeStreams: 'streamExport',
  sessionActive: 'session',
  SAFE_MODE: 'session',
};
const ALLOWED_EXTERNAL = {
  common: ['node:fs', 'node:path', 'electron'],
  imports: [
    'node:fs',
    'node:path',
    'node:crypto',
    'node:child_process',
    'electron',
    '../ffmpeg',
    '../media',
    '../sequences',
    '../proxy',
    '../cache',
    '../settings',
    '../logger',
  ],
  session: ['node:fs', 'node:path', 'electron', '../media', '../proxy', '../cache', '../settings', '../projectFormat'],
  frameExport: [
    'node:fs',
    'node:path',
    'node:crypto',
    '../ffmpeg',
    '../cache',
    '../logger',
    '../../shared/sequenceNaming',
  ],
  streamExport: ['node:fs', 'node:path', 'node:crypto', '../ffmpeg', '../cache', '../logger'],
  directExport: ['node:fs', '../ffmpeg', '../logger'],
};
const PUBLIC_OWNER = {};
for (const d of DOMAINS) for (const k of DOMAIN_EXPORTS[d]) PUBLIC_OWNER[k] = d;
const DECLARATION_OWNER = {};
for (const d of ALL_DOMAINS) {
  const exp = EXPECTED_DECLARATIONS[d];
  for (const k of exp.function) DECLARATION_OWNER[k] = { domain: d, kind: 'function' };
  for (const k of exp.const) DECLARATION_OWNER[k] = { domain: d, kind: 'const' };
  for (const k of exp.let) DECLARATION_OWNER[k] = { domain: d, kind: 'let' };
}
const ALL_DECLARATION_NAMES = new Set(Object.keys(DECLARATION_OWNER));

function wordRe(name) {
  return new RegExp('(?<![A-Za-z0-9_$])' + name.replace(/\$/g, '\\$') + '(?![A-Za-z0-9_$])');
}

// 去掉注释/字符串/正则，保留换行与长度，便于按行做顶层语句切分与标识符扫描。
function scrub(source) {
  const s = source;
  const out = new Array(s.length);
  let i = 0;
  let prev = '';
  const blank = (a, b) => {
    for (let k = a; k < b; k++) out[k] = s[k] === '\n' ? '\n' : ' ';
  };
  const prevNonWs = () => {
    let j = i - 1;
    while (j >= 0 && /\s/.test(s[j])) j--;
    return j >= 0 ? s[j] : '';
  };
  const wordBefore = () => {
    let j = i - 1;
    while (j >= 0 && /\s/.test(s[j])) j--;
    if (j < 0) return '';
    const e = j;
    while (j >= 0 && /[A-Za-z0-9_$]/.test(s[j])) j--;
    return s.slice(j + 1, e + 1);
  };
  while (i < s.length) {
    const c = s[i];
    const n = s[i + 1];
    if (c === '/' && n === '/') {
      let j = i;
      while (j < s.length && s[j] !== '\n') j++;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && n === '*') {
      let j = s.indexOf('*/', i + 2);
      j = j < 0 ? s.length : j + 2;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '\\') {
          j += 2;
          continue;
        }
        if (s[j] === c || s[j] === '\n') break;
        j++;
      }
      blank(i, Math.min(j + 1, s.length));
      i = Math.min(j + 1, s.length);
      prev = 'str';
      continue;
    }
    if (c === '\u0060') {
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '\\') {
          j += 2;
          continue;
        }
        if (s[j] === '\u0060') break;
        j++;
      }
      blank(i, Math.min(j + 1, s.length));
      i = Math.min(j + 1, s.length);
      prev = 'str';
      continue;
    }
    if (c === '/') {
      const p = prevNonWs();
      const w = wordBefore();
      const ok =
        prev === '' ||
        '([{,;:=!&|?~+-*%^<>'.includes(p) ||
        [
          'return',
          'typeof',
          'case',
          'in',
          'of',
          'instanceof',
          'new',
          'delete',
          'void',
          'throw',
          'do',
          'else',
          'yield',
          'await',
        ].includes(w);
      if (ok) {
        let j = i + 1;
        let cls = false;
        while (j < s.length) {
          if (s[j] === '\\') {
            j += 2;
            continue;
          }
          if (s[j] === '[') cls = true;
          else if (s[j] === ']') cls = false;
          else if (s[j] === '/' && !cls) break;
          else if (s[j] === '\n') break;
          j++;
        }
        j++;
        while (j < s.length && /[a-z]/i.test(s[j])) j++;
        blank(i, j);
        i = j;
        prev = 'regex';
        continue;
      }
    }
    out[i] = c;
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out.join('');
}

// 顶层语句切分：function/async function 与 module.exports = { … } 按花括号深度；其余收集到顶层分号。
function splitTopStatements(source) {
  const scrubbed = scrub(source);
  const sLines = scrubbed.split('\n');
  const rLines = source.split('\n');
  const statements = [];
  const errors = [];
  let i = 0;
  while (i < sLines.length) {
    const sLine = sLines[i];
    if (!sLine.trim()) {
      i++;
      continue;
    }
    const rTrim = rLines[i].trim();
    const directive = /^['"]use strict['"];?$/.test(rTrim);
    if (/^\s/.test(sLine) && !directive) {
      errors.push({ code: 'TOPLEVEL_INDENTED', message: 'line ' + (i + 1) });
      i++;
      continue;
    }
    const start = i;
    let end = i;
    const trim = sLine.trim();
    if (directive) {
      end = i;
    } else if (/^(?:async\s+)?function\b/.test(trim) || /^module\.exports\s*=\s*\{/.test(trim)) {
      let depth = 0;
      let opened = false;
      for (let j = i; j < sLines.length; j++) {
        for (const ch of sLines[j]) {
          if (ch === '{') {
            depth++;
            opened = true;
          } else if (ch === '}') depth--;
        }
        end = j;
        if (opened && depth <= 0) break;
      }
      if (depth !== 0) errors.push({ code: 'UNBALANCED_BRACES', message: 'line ' + (i + 1) });
    } else {
      let depth = 0;
      for (let j = i; j < sLines.length; j++) {
        for (const ch of sLines[j]) {
          if ('({['.includes(ch)) depth++;
          else if (')}]'.includes(ch)) depth--;
        }
        end = j;
        if (depth <= 0 && /;\s*$/.test(sLines[j])) break;
        if (depth < 0) break;
      }
    }
    statements.push({
      line: start + 1,
      raw: rLines
        .slice(start, end + 1)
        .join('\n')
        .trim(),
      code: sLines
        .slice(start, end + 1)
        .join('\n')
        .trim(),
    });
    i = end + 1;
  }
  return { statements, errors };
}

function parseNames(binding) {
  const t = binding.trim();
  if (!t.startsWith('{')) return [t];
  return t
    .slice(1, -1)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.split(':').pop().trim());
}

function classifyStatement(st) {
  const raw = st.raw.trim();
  if (/^['"]use strict['"];?$/.test(raw)) return { kind: 'directive' };
  if (/^module\.exports\s*=\s*require\s*\(/.test(raw)) return { kind: 'moduleExports', forward: true };
  if (/^module\.exports\s*=/.test(raw)) return { kind: 'moduleExports' };
  if (/^(?:exports\s*\.|module\.exports\s*\.)/.test(raw)) return { kind: 'exportsAssign' };
  const req = /^const\s+(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*=\s*require\(\s*(['"])([^'"]+)\2\s*\)\s*;?$/.exec(raw);
  if (req) return { kind: 'require', binding: req[1], names: parseNames(req[1]), spec: req[3] };
  const fn = /^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(raw);
  if (fn) return { kind: 'function', name: fn[1] };
  const decl = /^(const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([\s\S]*?);?\s*$/.exec(raw);
  if (decl) return { kind: 'declaration', declKind: decl[1], name: decl[2], raw };
  return { kind: 'other', raw };
}

function hasTopLevelComma(code) {
  const eq = code.indexOf('=');
  if (eq < 0) return false;
  let depth = 0;
  for (let i = eq + 1; i < code.length; i++) {
    const c = code[i];
    if ('({['.includes(c)) depth++;
    else if (')}]'.includes(c)) depth--;
    else if (c === ',' && depth === 0) return true;
  }
  return false;
}

function exportBody(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  const m = /(?:^|\n)\s*module\.exports\s*=\s*\{([\s\S]*)\}\s*;?\s*$/.exec(normalized);
  return m ? m[1] : null;
}

function auditBucket(source, errors) {
  const { statements, errors: scanErrors } = splitTopStatements(source);
  errors.push(...scanErrors);
  if (/Object\.assign\s*\(\s*module\.exports/.test(scrub(source))) errors.push({ code: 'EXPORTS_ASSIGN' });
  const requires = [];
  const actualKeys = [];
  const seen = new Set();
  let moduleCount = 0;
  for (const st of statements) {
    const c = classifyStatement(st);
    if (c.kind === 'directive') continue;
    if (c.kind === 'require') {
      requires.push(c);
      continue;
    }
    if (c.kind === 'moduleExports') {
      moduleCount++;
      if (c.forward) {
        errors.push({ code: 'BUCKET_REEXPORT' });
        continue;
      }
      const body = exportBody(st.raw);
      if (body === null) {
        errors.push({ code: 'BUCKET_EXPORT_SYNTAX' });
        continue;
      }
      for (const line of body.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        if (t.startsWith('...')) {
          errors.push({ code: 'BUCKET_SPREAD' });
          continue;
        }
        if (/^(?:get|set)\s/.test(t)) {
          errors.push({ code: 'BUCKET_GETTER' });
          continue;
        }
        if (t.startsWith('[')) {
          errors.push({ code: 'BUCKET_COMPUTED' });
          continue;
        }
        if (/^['"]/.test(t)) {
          errors.push({ code: 'BUCKET_STRING_KEY' });
          continue;
        }
        let key;
        let owner = null;
        let member = null;
        let m = /^([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\s*,?$/.exec(t);
        if (m) {
          key = m[1];
          owner = m[2];
          member = m[3];
        } else {
          m = /^([A-Za-z_$][\w$]*)\s*,?$/.exec(t);
          if (!m) {
            errors.push({ code: 'BUCKET_SYNTAX', message: t });
            continue;
          }
          key = m[1];
          errors.push({ code: 'BUCKET_SHORTHAND', name: key });
        }
        if (key === '__proto__') {
          errors.push({ code: 'BUCKET_PROTO' });
          continue;
        }
        if (seen.has(key)) errors.push({ code: 'BUCKET_DUPLICATE', name: key });
        seen.add(key);
        actualKeys.push(key);
        if (!PUBLIC_ORDER.includes(key)) {
          if (ALL_DECLARATION_NAMES.has(key)) errors.push({ code: 'BUCKET_INTERNAL_EXPORT', name: key });
          else errors.push({ code: 'BUCKET_EXTRA', name: key });
          continue;
        }
        if (owner !== PUBLIC_OWNER[key] || member !== key) errors.push({ code: 'BUCKET_BINDING', name: key });
      }
      continue;
    }
    if (c.kind === 'exportsAssign') {
      errors.push({ code: 'EXPORTS_ASSIGN' });
      continue;
    }
    errors.push({ code: 'BUCKET_UNEXPECTED_STATEMENT', message: st.raw.split('\n')[0] });
  }
  if (moduleCount === 0) errors.push({ code: 'MODULE_EXPORTS_MISSING' });
  if (moduleCount > 1) errors.push({ code: 'MULTIPLE_MODULE_EXPORTS' });
  const expectedSpecs = BUCKET_REQUIRES.map((d) => './p1/' + d);
  const seenSpecs = [];
  for (const r of requires) {
    if (r.binding.startsWith('{')) {
      errors.push({ code: 'BUCKET_REQUIRE', message: 'destructured require in bucket' });
      continue;
    }
    if (!expectedSpecs.includes(r.spec)) {
      errors.push({ code: 'BUCKET_REQUIRE', spec: r.spec });
      continue;
    }
    const d = r.spec.slice('./p1/'.length);
    if (r.binding !== d) errors.push({ code: 'BUCKET_REQUIRE_BINDING', name: r.binding });
    if (seenSpecs.includes(r.spec)) errors.push({ code: 'BUCKET_REQUIRE_DUPLICATE', spec: r.spec });
    seenSpecs.push(r.spec);
  }
  const actualOrder = seenSpecs.map((s) => s.slice('./p1/'.length));
  if (JSON.stringify(actualOrder) !== JSON.stringify(BUCKET_REQUIRES)) {
    if (actualOrder.length === BUCKET_REQUIRES.length && new Set(actualOrder).size === BUCKET_REQUIRES.length) {
      errors.push({ code: 'BUCKET_REQUIRE_ORDER', actual: actualOrder });
    } else {
      errors.push({ code: 'BUCKET_REQUIRE', message: 'requires must be exactly 5 domains in order' });
    }
  }
  for (const k of PUBLIC_ORDER) if (!seen.has(k)) errors.push({ code: 'BUCKET_MISSING', name: k });
  if (actualKeys.length === PUBLIC_ORDER.length && actualKeys.every((k, idx) => k === PUBLIC_ORDER[idx]) === false) {
    if (actualKeys.every((k) => PUBLIC_ORDER.includes(k)) && new Set(actualKeys).size === PUBLIC_ORDER.length) {
      errors.push({ code: 'BUCKET_ORDER' });
    }
  }
}

function parseDomainExports(domain, raw, errors) {
  const body = exportBody(raw);
  if (body === null) {
    errors.push({ code: 'DOMAIN_EXPORT_SYNTAX', domain });
    return;
  }
  const keys = [];
  const seen = new Set();
  for (const line of body.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('...')) {
      errors.push({ code: 'DOMAIN_SPREAD', domain });
      continue;
    }
    if (/^(?:get|set)\s/.test(t)) {
      errors.push({ code: 'DOMAIN_GETTER', domain });
      continue;
    }
    if (t.startsWith('[')) {
      errors.push({ code: 'DOMAIN_COMPUTED', domain });
      continue;
    }
    if (/^['"]/.test(t)) {
      errors.push({ code: 'DOMAIN_STRING_KEY', domain });
      continue;
    }
    let key;
    let m = /^([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)\s*,?$/.exec(t);
    if (m) {
      key = m[1];
      if (m[2] !== key) errors.push({ code: 'DOMAIN_ALIAS', domain, name: key });
    } else {
      m = /^([A-Za-z_$][\w$]*)\s*,?$/.exec(t);
      if (!m) {
        errors.push({ code: 'DOMAIN_EXPORT_SYNTAX', domain, message: t });
        continue;
      }
      key = m[1];
    }
    if (key === '__proto__') {
      errors.push({ code: 'DOMAIN_PROTO', domain });
      continue;
    }
    if (seen.has(key)) errors.push({ code: 'DOMAIN_DUPLICATE', domain, name: key });
    seen.add(key);
    keys.push(key);
    if (!DOMAIN_EXPORTS[domain].includes(key)) {
      if (ALL_DECLARATION_NAMES.has(key)) {
        if (PUBLIC_OWNER[key] && PUBLIC_OWNER[key] !== domain)
          errors.push({ code: 'DOMAIN_OTHER_DOMAIN_EXPORT', domain, name: key });
        else errors.push({ code: 'DOMAIN_INTERNAL_EXPORT', domain, name: key });
      } else {
        errors.push({ code: 'DOMAIN_EXTRA', domain, name: key });
      }
    }
  }
  for (const k of DOMAIN_EXPORTS[domain]) if (!seen.has(k)) errors.push({ code: 'DOMAIN_MISSING', domain, name: k });
}

function auditDomain(domain, source, errors) {
  const { statements, errors: scanErrors } = splitTopStatements(source);
  errors.push(...scanErrors);
  const scrubbed = scrub(source);
  if (/Object\.assign\s*\(\s*module\.exports/.test(scrubbed)) errors.push({ code: 'EXPORTS_ASSIGN' });
  if (/\bimport\s*\(/.test(scrubbed)) errors.push({ code: 'DYNAMIC_IMPORT' });
  const declared = new Map();
  const requires = [];
  let moduleCount = 0;
  let requireLiteralCount = 0;
  const addDeclared = (name, kind) => {
    if (declared.has(name)) errors.push({ code: 'DUPLICATE_DECLARATION', domain, name });
    declared.set(name, kind);
  };
  for (const st of statements) {
    const c = classifyStatement(st);
    if (c.kind === 'directive') continue;
    if (c.kind === 'require') {
      requires.push(c);
      requireLiteralCount++;
      continue;
    }
    if (c.kind === 'function') {
      addDeclared(c.name, 'function');
      continue;
    }
    if (c.kind === 'declaration') {
      if (c.declKind === 'var') errors.push({ code: 'TOPLEVEL_VAR', domain, name: c.name });
      addDeclared(c.name, c.declKind);
      if (hasTopLevelComma(st.code)) errors.push({ code: 'MULTI_DECLARATOR', domain, name: c.name });
      if (/\brequire\s*\(/.test(st.code)) errors.push({ code: 'DYNAMIC_REQUIRE', domain, name: c.name });
      continue;
    }
    if (c.kind === 'moduleExports') {
      moduleCount++;
      if (c.forward) errors.push({ code: 'MODULE_EXPORTS_FORWARD', domain });
      else parseDomainExports(domain, st.raw, errors);
      continue;
    }
    if (c.kind === 'exportsAssign') {
      errors.push({ code: 'EXPORTS_ASSIGN', domain });
      continue;
    }
    errors.push({ code: 'TOPLEVEL_EXPRESSION', domain, message: st.raw.split('\n')[0] });
  }
  for (const [name, kind] of declared) {
    const exp = DECLARATION_OWNER[name];
    if (!exp) {
      errors.push({ code: 'DECLARATION_EXTRA', domain, name });
      continue;
    }
    if (exp.domain !== domain) errors.push({ code: 'DECLARATION_WRONG_DOMAIN', domain, name, owner: exp.domain });
    if (exp.kind !== kind) errors.push({ code: 'DECLARATION_KIND', domain, name, expected: exp.kind, actual: kind });
  }
  for (const k of Object.keys(DECLARATION_OWNER)) {
    if (DECLARATION_OWNER[k].domain === domain && !declared.has(k))
      errors.push({ code: 'DECLARATION_MISSING', domain, name: k });
  }
  if (moduleCount === 0) errors.push({ code: 'MODULE_EXPORTS_MISSING', domain });
  if (moduleCount > 1) errors.push({ code: 'MULTIPLE_MODULE_EXPORTS', domain });
  const reqCount = (scrubbed.match(/\brequire\s*\(/g) || []).length;
  if (reqCount > requireLiteralCount)
    errors.push({ code: 'DYNAMIC_REQUIRE', domain, message: 'require() must be a top-level literal statement' });
  for (const r of requires) {
    const local = r.spec.startsWith('./') || r.spec.startsWith('../');
    if (domain === 'common') {
      if (local) errors.push({ code: 'COMMON_LOCAL_REQUIRE', spec: r.spec });
      else if (!ALLOWED_EXTERNAL.common.includes(r.spec))
        errors.push({ code: 'REQUIRE_TARGET_FORBIDDEN', domain, spec: r.spec });
    } else if (r.spec === './common') {
      if (!r.binding.startsWith('{')) errors.push({ code: 'COMMON_REQUIRE_SHAPE', domain });
      for (const n of r.names)
        if (!COMMON_TOOLS.includes(n)) errors.push({ code: 'REQUIRE_NAME_UNKNOWN', domain, name: n });
    } else if (r.spec.startsWith('./') || r.spec.startsWith('../p1')) {
      errors.push({ code: 'DOMAIN_LOCAL_REQUIRE_FORBIDDEN', domain, spec: r.spec });
    } else if (!ALLOWED_EXTERNAL[domain].includes(r.spec)) {
      errors.push({ code: 'REQUIRE_TARGET_FORBIDDEN', domain, spec: r.spec });
    }
  }
}

function auditStateOwners(files, errors) {
  const scrubbed = { bucket: scrub(files.bucket) };
  for (const d of ALL_DOMAINS) scrubbed[d] = scrub(files.domains[d] || '');
  for (const [name, owner] of Object.entries(MUTABLE_STATE_OWNERS)) {
    const re = wordRe(name);
    if (!re.test(scrubbed[owner])) errors.push({ code: 'STATE_MISSING_OWNER', name, owner });
    for (const d of ALL_DOMAINS) {
      if (d !== owner && re.test(scrubbed[d])) errors.push({ code: 'STATE_WRONG_OWNER', name, file: d, owner });
    }
    if (re.test(scrubbed.bucket)) errors.push({ code: 'STATE_WRONG_OWNER', name, file: 'bucket', owner });
  }
  const videoRe = wordRe('VIDEO_EXTENSIONS');
  for (const d of ALL_DOMAINS) {
    if (d !== 'imports' && videoRe.test(scrubbed[d]))
      errors.push({ code: 'STATE_WRONG_OWNER', name: 'VIDEO_EXTENSIONS', file: d, owner: 'imports' });
  }
}

function collectRequires(source) {
  const out = [];
  for (const st of splitTopStatements(source).statements) {
    const c = classifyStatement(st);
    if (c.kind === 'require') out.push(c);
  }
  return out;
}

function resolveLocalNode(from, spec) {
  if (from === 'bucket') {
    if (spec.startsWith('./p1/')) {
      const t = spec.slice('./p1/'.length);
      return DOMAINS.includes(t) ? t : null;
    }
    return null;
  }
  if (spec === './common') return 'common';
  if (spec === '../p1') return 'bucket';
  if (spec.startsWith('../p1/')) {
    const t = spec.slice('../p1/'.length);
    return DOMAINS.includes(t) ? t : null;
  }
  if (spec.startsWith('./')) {
    const t = spec.slice(2);
    return ALL_DOMAINS.includes(t) ? t : null;
  }
  return null;
}

function auditGraph(files, errors) {
  const nodes = ['bucket', ...ALL_DOMAINS];
  const adj = new Map();
  for (const n of nodes) adj.set(n, new Set());
  const addEdge = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a).add(b);
  };
  for (const r of collectRequires(files.bucket)) {
    if (r.spec.startsWith('./p1/')) addEdge('bucket', r.spec.slice('./p1/'.length));
  }
  for (const d of ALL_DOMAINS) {
    for (const r of collectRequires(files.domains[d] || '')) {
      if (!r.spec.startsWith('./') && !r.spec.startsWith('../')) continue;
      const t = resolveLocalNode(d, r.spec);
      if (t) addEdge(d, t);
    }
  }
  const allowed = new Set();
  for (const d of BUCKET_REQUIRES) allowed.add('bucket->' + d);
  for (const d of DOMAINS) allowed.add(d + '->common');
  for (const [a, bs] of adj) {
    for (const b of bs) if (!allowed.has(a + '->' + b)) errors.push({ code: 'DAG_EDGE_FORBIDDEN', edge: a + '->' + b });
  }
  const color = new Map();
  const visit = (n) => {
    color.set(n, 1);
    for (const b of adj.get(n) || []) {
      if (color.get(b) === 1) errors.push({ code: 'REQUIRE_CYCLE', edge: n + '->' + b });
      else if (!color.get(b)) visit(b);
    }
    color.set(n, 2);
  };
  for (const n of adj.keys()) if (!color.get(n)) visit(n);
}

function auditFileset(dirEntries, errors) {
  const expected = [...DOMAIN_FILES].sort();
  const actual = [...dirEntries].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    errors.push({ code: 'FILESET_MISMATCH', expected, actual });
  }
}

function auditAll(v) {
  const errors = [];
  auditFileset(v.dirEntries, errors);
  auditBucket(v.files.bucket, errors);
  for (const d of ALL_DOMAINS) {
    if (typeof v.files.domains[d] !== 'string') {
      errors.push({ code: 'FILE_MISSING', name: d });
      continue;
    }
    auditDomain(d, v.files.domains[d], errors);
  }
  auditStateOwners(v.files, errors);
  auditGraph(v.files, errors);
  return errors;
}

function readReal() {
  const dirEntries = fs.readdirSync(P1_DIR);
  const domains = {};
  for (const d of ALL_DOMAINS) {
    const p = path.join(P1_DIR, d + '.js');
    domains[d] = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  }
  return { files: { bucket: fs.readFileSync(BUCKET_FILE, 'utf8'), domains }, dirEntries };
}

function replaceOnce(source, from, to) {
  assert.ok(source.includes(from), 'mutation anchor missing: ' + from.slice(0, 80));
  return source.replace(from, to);
}

function addBeforeBucketEnd(source, lines) {
  const from = '  restoreImageProxies: session.restoreImageProxies,\n};';
  return replaceOnce(source, from, '  restoreImageProxies: session.restoreImageProxies,\n' + lines + '\n};');
}

function addAfterDirective(source, code) {
  return replaceOnce(source, "'use strict';\n", "'use strict';\n" + code + '\n');
}

function addBeforeDomainEnd(domain, source, lines) {
  const marker = DOMAIN_EXPORTS[domain].slice(-1)[0];
  const from = '  ' + marker + ',\n};';
  return replaceOnce(source, from, '  ' + marker + ',\n' + lines + '\n};');
}

const NEGATIVES = [
  {
    name: 'bucket missing export',
    mutate(v) {
      v.files.bucket = replaceOnce(v.files.bucket, '  cancelFrameExport: frameExport.cancelFrameExport,\n', '');
    },
    codes: ['BUCKET_MISSING'],
  },
  {
    name: 'bucket extra export',
    mutate(v) {
      v.files.bucket = addBeforeBucketEnd(v.files.bucket, '  ghostExport: imports.ghostExport,');
    },
    codes: ['BUCKET_EXTRA'],
  },
  {
    name: 'bucket duplicate export',
    mutate(v) {
      v.files.bucket = addBeforeBucketEnd(v.files.bucket, '  finishFrameExport: frameExport.finishFrameExport,');
    },
    codes: ['BUCKET_DUPLICATE'],
  },
  {
    name: 'bucket swapped order',
    mutate(v) {
      const from =
        '  finishFrameExport: frameExport.finishFrameExport,\n  cancelFrameExport: frameExport.cancelFrameExport,';
      const to =
        '  cancelFrameExport: frameExport.cancelFrameExport,\n  finishFrameExport: frameExport.finishFrameExport,';
      v.files.bucket = replaceOnce(v.files.bucket, from, to);
    },
    codes: ['BUCKET_ORDER'],
  },
  {
    name: 'bucket internal tool export',
    mutate(v) {
      v.files.bucket = addBeforeBucketEnd(v.files.bucket, '  notify: imports.notify,');
    },
    codes: ['BUCKET_INTERNAL_EXPORT'],
  },
  {
    name: 'bucket contains function',
    mutate(v) {
      v.files.bucket += '\nfunction ghostBucket() {\n  return 1;\n}\n';
    },
    codes: ['BUCKET_UNEXPECTED_STATEMENT'],
  },
  {
    name: 'bucket contains state',
    mutate(v) {
      v.files.bucket += '\nconst hiddenState = new Map();\n';
    },
    codes: ['BUCKET_UNEXPECTED_STATEMENT'],
  },
  {
    name: 'bucket value swap',
    mutate(v) {
      const from =
        '  finishFrameExport: frameExport.finishFrameExport,\n  cancelFrameExport: frameExport.cancelFrameExport,';
      const to =
        '  finishFrameExport: frameExport.cancelFrameExport,\n  cancelFrameExport: frameExport.finishFrameExport,';
      v.files.bucket = replaceOnce(v.files.bucket, from, to);
    },
    codes: ['BUCKET_BINDING'],
  },
  {
    name: 'bucket alias',
    mutate(v) {
      v.files.bucket = replaceOnce(
        v.files.bucket,
        '  finishFrameExport: frameExport.finishFrameExport,',
        '  finishFrameExport: frameExport.cancelFrameExport,',
      );
    },
    codes: ['BUCKET_BINDING'],
  },
  {
    name: 'bucket getter',
    mutate(v) {
      v.files.bucket = replaceOnce(
        v.files.bucket,
        '  finishFrameExport: frameExport.finishFrameExport,',
        '  get finishFrameExport() {\n    return frameExport.finishFrameExport;\n  },',
      );
    },
    codes: ['BUCKET_GETTER'],
  },
  {
    name: 'bucket spread',
    mutate(v) {
      v.files.bucket = addBeforeBucketEnd(v.files.bucket, '  ...session,');
    },
    codes: ['BUCKET_SPREAD'],
  },
  {
    name: 'bucket computed key',
    mutate(v) {
      v.files.bucket = addBeforeBucketEnd(v.files.bucket, "  ['ghost']: imports.ghost,");
    },
    codes: ['BUCKET_COMPUTED'],
  },
  {
    name: 'bucket string key',
    mutate(v) {
      v.files.bucket = addBeforeBucketEnd(v.files.bucket, "  'ghost': imports.ghost,");
    },
    codes: ['BUCKET_STRING_KEY'],
  },
  {
    name: 'bucket __proto__ key',
    mutate(v) {
      v.files.bucket = addBeforeBucketEnd(v.files.bucket, '  __proto__: imports.waveform,');
    },
    codes: ['BUCKET_PROTO'],
  },
  {
    name: 'bucket missing require',
    mutate(v) {
      v.files.bucket = replaceOnce(v.files.bucket, "const session = require('./p1/session');\n", '');
    },
    codes: ['BUCKET_REQUIRE'],
  },
  {
    name: 'bucket extra require',
    mutate(v) {
      v.files.bucket += "\nconst os = require('node:os');\n";
    },
    codes: ['BUCKET_REQUIRE'],
  },
  {
    name: 'bucket require order',
    mutate(v) {
      const a = "const imports = require('./p1/imports');\nconst session = require('./p1/session');";
      const b = "const session = require('./p1/session');\nconst imports = require('./p1/imports');";
      v.files.bucket = replaceOnce(v.files.bucket, a, b);
    },
    codes: ['BUCKET_REQUIRE_ORDER'],
  },
  {
    name: 'bucket re-export forward',
    mutate(v) {
      v.files.bucket += "\nmodule.exports = require('./p1/imports');\n";
    },
    codes: ['BUCKET_REEXPORT'],
  },
  {
    name: 'domain missing export',
    mutate(v) {
      v.files.domains.frameExport = replaceOnce(v.files.domains.frameExport, '  finishFrameExport,\n', '');
    },
    codes: ['DOMAIN_MISSING'],
  },
  {
    name: 'domain exports internal function',
    mutate(v) {
      v.files.domains.imports = addBeforeDomainEnd('imports', v.files.domains.imports, '  parseVideoInfo,');
    },
    codes: ['DOMAIN_INTERNAL_EXPORT'],
  },
  {
    name: 'domain exports other domain name',
    mutate(v) {
      v.files.domains.imports = addBeforeDomainEnd('imports', v.files.domains.imports, '  directVideoExport,');
    },
    codes: ['DOMAIN_OTHER_DOMAIN_EXPORT'],
  },
  {
    name: 'domain alias export',
    mutate(v) {
      v.files.domains.imports = replaceOnce(
        v.files.domains.imports,
        '  importVideo,\n',
        '  importVideo: importSingleImage,\n',
      );
    },
    codes: ['DOMAIN_ALIAS'],
  },
  {
    name: 'domain getter export',
    mutate(v) {
      v.files.domains.imports = replaceOnce(
        v.files.domains.imports,
        '  importVideo,\n',
        '  get importVideo() {\n    return importSingleImage;\n  },\n',
      );
    },
    codes: ['DOMAIN_GETTER'],
  },
  {
    name: 'domain spread export',
    mutate(v) {
      v.files.domains.directExport = addBeforeDomainEnd(
        'directExport',
        v.files.domains.directExport,
        '  ...extraExports,',
      );
    },
    codes: ['DOMAIN_SPREAD'],
  },
  {
    name: 'domain cross require',
    mutate(v) {
      v.files.domains.imports = replaceOnce(
        v.files.domains.imports,
        "const fs = require('node:fs');",
        "const frameExport = require('./frameExport');\nconst fs = require('node:fs');",
      );
    },
    codes: ['DOMAIN_LOCAL_REQUIRE_FORBIDDEN', 'DAG_EDGE_FORBIDDEN'],
  },
  {
    name: 'domain requires bucket',
    mutate(v) {
      v.files.domains.imports = replaceOnce(
        v.files.domains.imports,
        "const fs = require('node:fs');",
        "const p1 = require('../p1');\nconst fs = require('node:fs');",
      );
    },
    codes: ['DOMAIN_LOCAL_REQUIRE_FORBIDDEN', 'REQUIRE_CYCLE'],
  },
  {
    name: 'common requires domain',
    mutate(v) {
      v.files.domains.common = replaceOnce(
        v.files.domains.common,
        "const fs = require('node:fs');",
        "const imports = require('./imports');\nconst fs = require('node:fs');",
      );
    },
    codes: ['COMMON_LOCAL_REQUIRE', 'REQUIRE_CYCLE'],
  },
  {
    name: 'state moved to wrong module',
    mutate(v) {
      v.files.domains.streamExport = replaceOnce(
        v.files.domains.streamExport,
        'const activeStreams = new Map();\n',
        '',
      );
      v.files.domains.common = addAfterDirective(v.files.domains.common, 'const activeStreams = new Map();');
    },
    codes: ['STATE_WRONG_OWNER', 'DECLARATION_WRONG_DOMAIN', 'DECLARATION_MISSING'],
  },
  {
    name: 'index.js exists',
    mutate(v) {
      v.files.domains.index = "'use strict';\nmodule.exports = {};\n";
      v.dirEntries.push('index.js');
    },
    codes: ['FILESET_MISMATCH'],
  },
  {
    name: 'dynamic require',
    mutate(v) {
      v.files.domains.imports = replaceOnce(
        v.files.domains.imports,
        "const fs = require('node:fs');",
        "const dyn = require('node:' + 'fs');\nconst fs = require('node:fs');",
      );
    },
    codes: ['DYNAMIC_REQUIRE'],
  },
  {
    name: 'dynamic import()',
    mutate(v) {
      v.files.domains.imports += "\nconst later = import('node:fs');\n";
    },
    codes: ['DYNAMIC_IMPORT'],
  },
  {
    name: 'external require beyond whitelist',
    mutate(v) {
      v.files.domains.imports = replaceOnce(
        v.files.domains.imports,
        "const fs = require('node:fs');",
        "const os = require('node:os');\nconst fs = require('node:fs');",
      );
    },
    codes: ['REQUIRE_TARGET_FORBIDDEN'],
  },
  {
    name: 'exports.x assignment',
    mutate(v) {
      v.files.domains.imports += '\nexports.ghost = 1;\n';
    },
    codes: ['EXPORTS_ASSIGN'],
  },
  {
    name: 'second module.exports',
    mutate(v) {
      v.files.domains.imports += '\nmodule.exports = {};\n';
    },
    codes: ['MULTIPLE_MODULE_EXPORTS'],
  },
  {
    name: 'Object.assign module.exports',
    mutate(v) {
      v.files.domains.imports += '\nObject.assign(module.exports, { ghost: 1 });\n';
    },
    codes: ['EXPORTS_ASSIGN'],
  },
  {
    name: 'duplicate declaration',
    mutate(v) {
      v.files.domains.imports += '\nfunction waveform() {\n  return 1;\n}\n';
    },
    codes: ['DUPLICATE_DECLARATION'],
  },
  {
    name: 'multi declarator',
    mutate(v) {
      v.files.domains.imports += '\nconst extraA = 1, extraB = 2;\n';
    },
    codes: ['MULTI_DECLARATOR'],
  },
  {
    name: 'top-level var',
    mutate(v) {
      v.files.domains.imports += '\nvar legacyState = 1;\n';
    },
    codes: ['TOPLEVEL_VAR'],
  },
  {
    name: 'top-level IIFE',
    mutate(v) {
      v.files.domains.imports += '\n(function ghost() {\n  return 1;\n})();\n';
    },
    codes: ['TOPLEVEL_EXPRESSION'],
  },
  {
    name: 'top-level indented statement',
    mutate(v) {
      v.files.domains.imports += '\n  const sneaky = 1;\n';
    },
    codes: ['TOPLEVEL_INDENTED'],
  },
];

test('p1Split: real p1 bucket and domains pass structural audit', () => {
  assert.ok(fs.existsSync(BUCKET_FILE), 'main/p1.js must exist');
  assert.ok(fs.existsSync(P1_DIR), 'main/p1/ must exist');
  assert.equal(fs.existsSync(path.join(P1_DIR, 'index.js')), false, 'main/p1/index.js must not exist');
  const v = readReal();
  assert.deepEqual([...v.dirEntries].sort(), [...DOMAIN_FILES].sort());
  const errors = auditAll(v);
  assert.deepEqual(errors, [], 'unexpected audit errors: ' + JSON.stringify(errors));
});

test('p1Split: bucket keys are explicit and in baseline order', () => {
  const v = readReal();
  const bucketErrors = [];
  auditBucket(v.files.bucket, bucketErrors);
  assert.deepEqual(bucketErrors, []);
  const body = exportBody(v.files.bucket);
  assert.ok(body);
  const keys = body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split(':')[0].trim());
  assert.deepEqual(keys, PUBLIC_ORDER);
  assert.equal(keys.length, 25);
});

test('p1Split: state and constant ownership is single-writer', () => {
  const v = readReal();
  const errors = [];
  auditStateOwners(v.files, errors);
  assert.deepEqual(errors, []);
});

test('p1Split: require graph is acyclic and within allowlist', () => {
  const v = readReal();
  const errors = [];
  auditGraph(v.files, errors);
  assert.deepEqual(errors, []);
});

for (const item of NEGATIVES) {
  test('p1Split negative: ' + item.name, () => {
    const v = readReal();
    item.mutate(v);
    const errors = auditAll(v);
    for (const code of item.codes) {
      assert.ok(
        errors.some((e) => e.code === code),
        'expected ' + code + ' for "' + item.name + '"; got ' + JSON.stringify(errors.map((e) => e.code)),
      );
    }
  });
}
