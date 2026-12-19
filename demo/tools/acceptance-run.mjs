#!/usr/bin/env node
// 验收自动化阶段1（用户 m05864 选①；提案 docs/计划评审-2026-12-19-验收自动化与证据流程.md §4）
// 用法：
//   node demo/tools/acceptance-run.mjs --target T23
//   node demo/tools/acceptance-run.mjs --target T23 --archive [<dir>]
// 只写 demo/tools/out/acceptance/；不写产品代码、不改真实 user-data/fixtures/台账；不自动写「已验收」。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_FILE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT_FILE), '..', '..');
const OUT_ROOT = path.join(ROOT, 'demo', 'tools', 'out', 'acceptance');
const DEFAULT_MANIFEST = path.join(ROOT, 'demo', 'tools', 'acceptance-manifest.json');
const DEFAULT_ALLOWED = ['docs/', 'demo/tools/', 'tests/', 'README.md', 'CHANGELOG.md', 'AGENTS.md', '使用手册.md'];
const STATUS_LABEL = { pass: '通过', fail: '失败', manual: '需人工', uncovered: '未覆盖' };

function toPosix(p) {
  return String(p).split(path.sep).join('/');
}

function relToRoot(p) {
  return toPosix(path.relative(ROOT, p));
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function two(n) {
  return String(n).padStart(2, '0');
}

function localStamp(d = new Date()) {
  return String(d.getFullYear()) + two(d.getMonth() + 1) + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
}

function sanitizeText(input, max = 600) {
  let s = String(input == null ? '' : input);
  const pairs = [
    [ROOT, '<仓库>'],
    [ROOT.split('\\').join('/'), '<仓库>'],
    [os.homedir(), '<用户目录>'],
    [os.homedir().split('\\').join('/'), '<用户目录>']
  ].filter((x) => x[0] && x[0].length > 1).sort((a, b) => b[0].length - a[0].length);
  for (const [from, to] of pairs) s = s.split(from).join(to);
  s = s.replace(/[A-Za-z]:[\\/][^\s"'<>|，。；）]+/g, '<路径>');
  s = s.replace(/\/(?:Users|home)\/[^\s"'<>|，。；）]+/g, '<路径>');
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > max) s = s.slice(0, max) + '…';
  return s;
}

function parsePorcelain(text) {
  const paths = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    let rest = line.slice(3).trim();
    if (!rest) continue;
    const chunks = rest.includes(' -> ') ? rest.split(' -> ') : [rest];
    for (let p of chunks) {
      p = p.trim();
      if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
      paths.push(p.split('\\').join('/'));
    }
  }
  return paths;
}

function matchAllowed(file, allowed) {
  const f = String(file).split('\\').join('/');
  return allowed.some((rule) => (String(rule).endsWith('/') ? f.startsWith(String(rule)) : f === String(rule)));
}

function gitRaw(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

function gitText(args) {
  const raw = gitRaw(args);
  return raw == null ? null : raw.trim();
}

function isAncestor(a, b) {
  const r = spawnSync('git', ['merge-base', '--is-ancestor', a, b], { cwd: ROOT, stdio: 'ignore' });
  return r.status === 0;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

function decodeTextBuffer(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.slice(3).toString('utf8');
  if (buf.includes(0)) return buf.toString('utf16le');
  return buf.toString('utf8');
}

function walkFiles(dir, out = [], depth = 0) {
  if (depth > 6) return out;
  let ents = [];
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out, depth + 1);
    else out.push(p);
  }
  return out;
}

function pickRuntimeVersions(evidenceDir) {
  const logs = walkFiles(evidenceDir).filter((f) => /logs[\\/]error\.log$/.test(f));
  let electron = null;
  let chrome = null;
  for (const f of logs) {
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let j;
      try { j = JSON.parse(line); } catch { continue; }
      if (j && j.operation === 'main.boot' && j.electron) { electron = j.electron; chrome = j.chrome || chrome; }
    }
  }
  return { electron, chrome, source: electron ? 'userData 启动日志 main.boot' : '未记录（归档无 userData 启动日志）' };
}

function validateManifest(m) {
  const errors = [];
  if (!m || typeof m !== 'object') return ['manifest 不是 JSON 对象'];
  if (m.schemaVersion !== 1) errors.push('schemaVersion 必须为 1');
  if (!m.targets || typeof m.targets !== 'object' || !Object.keys(m.targets).length) errors.push('targets 为空');
  for (const [tid, t] of Object.entries(m.targets || {})) {
    const p = 'targets.' + tid + '.';
    if (!t || typeof t !== 'object') { errors.push(p + '不是对象'); continue; }
    if (!t.title) errors.push(p + 'title 缺失');
    const ex = t.expected;
    if (!ex || typeof ex.commit !== 'string' || !/^[0-9a-f]{7,40}$/i.test(ex.commit)) errors.push(p + 'expected.commit 需为 7–40 位十六进制');
    if (!ex || !ex.build || !ex.build.entry || !ex.build.sha256 || !ex.build.css || !ex.build.cssSha256) errors.push(p + 'expected.build 需含 entry/sha256/css/cssSha256');
    if (t.allowedPaths !== undefined && !Array.isArray(t.allowedPaths)) errors.push(p + 'allowedPaths 需为数组');
    if (!Array.isArray(t.harnesses) || !t.harnesses.length) errors.push(p + 'harnesses 为空');
    const names = new Set();
    for (const h of t.harnesses || []) {
      if (!h || !h.name || !h.file || !h.outEnv || !h.resultFile || !h.progressLog) { errors.push(p + 'harness 需含 name/file/outEnv/resultFile/progressLog'); continue; }
      if (names.has(h.name)) errors.push(p + 'harness 名称重复: ' + h.name);
      names.add(h.name);
      if (!fs.existsSync(path.join(ROOT, h.file))) errors.push(p + 'harness 文件不存在: ' + h.file);
      if (!(Number(h.timeoutMs) > 0)) errors.push(p + h.name + '.timeoutMs 需为正数');
    }
    if (!Array.isArray(t.uItems) || !t.uItems.length) errors.push(p + 'uItems 为空');
    const ids = new Set();
    for (const u of t.uItems || []) {
      if (!u || !u.id || !u.text) { errors.push(p + 'uItem 需含 id/text'); continue; }
      if (ids.has(u.id)) errors.push(p + 'U 项 id 重复: ' + u.id);
      ids.add(u.id);
      if (u.assertions !== undefined && !Array.isArray(u.assertions)) errors.push(p + u.id + '.assertions 需为数组');
      for (const a of u.assertions || []) {
        if (!a || !names.has(a.harness)) errors.push(p + u.id + ' 引用了未知 harness: ' + (a && a.harness));
        if (!a || !a.check) errors.push(p + u.id + ' 断言缺少 check');
      }
      if (u.screenshots !== undefined && !Array.isArray(u.screenshots)) errors.push(p + u.id + '.screenshots 需为数组');
      if (u.manualSteps !== undefined && !Array.isArray(u.manualSteps)) errors.push(p + u.id + '.manualSteps 需为数组');
    }
  }
  return errors;
}

function loadManifest(manifestPath) {
  const abs = path.resolve(ROOT, manifestPath);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (e) {
    throw new Error('无法读取 manifest: ' + e.message);
  }
  const errors = validateManifest(manifest);
  if (errors.length) throw new Error('manifest 校验失败：\n - ' + errors.join('\n - '));
  return { manifest, manifestRel: relToRoot(abs) };
}

function parseArgs(argv) {
  const opts = { target: null, archive: false, archiveDir: null, manifest: DEFAULT_MANIFEST, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--target' || a === '-t') {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error('--target 缺少值');
      opts.target = argv[++i];
    } else if (a === '--manifest') {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error('--manifest 缺少值');
      opts.manifest = argv[++i];
    } else if (a === '--archive') {
      opts.archive = true;
      if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) opts.archiveDir = argv[++i];
    } else throw new Error('未知参数: ' + a);
  }
  return opts;
}

function helpText() {
  return [
    '验收自动化阶段1 · demo/tools/acceptance-run.mjs',
    '',
    '用法：',
    '  node demo/tools/acceptance-run.mjs --target T23                    重新取证（隔离 userData，约 60s）',
    '  node demo/tools/acceptance-run.mjs --target T23 --archive [<dir>]  只读汇总 T23 归档证据（不重跑 harness）',
    '  node demo/tools/acceptance-run.mjs --target T23 --manifest <file>  用其他 manifest（默认 demo/tools/acceptance-manifest.json）',
    '  node demo/tools/acceptance-run.mjs --help',
    '',
    '输出：只写 demo/tools/out/acceptance/<T>-<YYYYMMDD-HHmmss>/ 或 <T>-archive-<stamp>/：summary.md + result.json + 证据副本。',
    '退出码：0=自动取证无失败（仍可能有需人工/未覆盖项）；1=存在自动失败项；2=参数/manifest/版本守卫阻断。',
    '安全：不改真实 dist/1-2-Player/.user-data、不杀非自身启动的子进程、不覆盖 fixtures、不写「已验收」。',
    '注意：不要与其他 E2E 或桌面验收并发；运行期间勿操作键鼠；阶段1 不自动重试（重跑会新建证据目录）。'
  ].join('\n');
}

function evaluateVersionGuard(manifest, target) {
  const ex = target.expected || {};
  const allowed = target.allowedPaths || DEFAULT_ALLOWED;
  const guard = {
    ok: false, reasons: [], warnings: [],
    expectedCommit: ex.commit || null,
    head: null, headShort: null, branch: null, isAncestor: null,
    changedSinceExpected: { product: [], nonProduct: [] },
    worktree: { product: [], nonProduct: [] },
    build: { ok: false, entry: null, sha256: null, bytes: null, mtime: null, css: null, cssSha256: null, cssBytes: null, cssMtime: null, reasons: [] }
  };
  const head = gitText(['rev-parse', 'HEAD']);
  guard.head = head;
  guard.headShort = head ? head.slice(0, 7) : null;
  guard.branch = gitText(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!head) guard.reasons.push('无法读取 git HEAD（是否不在 git 仓库？）');
  if (ex.commit) {
    guard.isAncestor = isAncestor(ex.commit, 'HEAD');
    if (!guard.isAncestor) guard.reasons.push('期望基线 commit ' + ex.commit.slice(0, 7) + ' 不是当前 HEAD 的祖先（待验版本不一致）');
    const diff = gitRaw(['-c', 'core.quotepath=false', 'diff', '--name-only', ex.commit + '..HEAD']);
    if (diff === null) guard.reasons.push('无法比较 ' + ex.commit.slice(0, 7) + '..HEAD');
    else {
      for (const f of diff.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
        if (matchAllowed(f, allowed)) guard.changedSinceExpected.nonProduct.push(f);
        else guard.changedSinceExpected.product.push(f);
      }
    }
  }
  const st = gitRaw(['-c', 'core.quotepath=false', 'status', '--porcelain']);
  if (st === null) guard.reasons.push('无法读取 git status');
  else {
    for (const f of parsePorcelain(st)) {
      if (matchAllowed(f, allowed)) guard.worktree.nonProduct.push(f);
      else guard.worktree.product.push(f);
    }
  }
  if (guard.changedSinceExpected.product.length) guard.reasons.push('自期望基线起有产品代码/配置改动: ' + guard.changedSinceExpected.product.join(', '));
  if (guard.worktree.product.length) guard.reasons.push('工作区有未提交的产品代码/配置改动: ' + guard.worktree.product.join(', '));
  if (guard.worktree.nonProduct.length) guard.warnings.push('工作区有未提交的非产品改动（允许，不阻断）: ' + guard.worktree.nonProduct.join(', '));
  if (guard.changedSinceExpected.nonProduct.length) guard.warnings.push('自期望基线起仅有非产品改动（允许）: ' + guard.changedSinceExpected.nonProduct.length + ' 个文件');
  const b = guard.build;
  const assetsDir = path.join(ROOT, 'dist-react', 'assets');
  let files = [];
  try { files = fs.readdirSync(assetsDir); } catch { b.reasons.push('无法读取 dist-react/assets'); }
  const js = files.filter((f) => /^index-.*\.js$/.test(f));
  const css = files.filter((f) => /^index-.*\.css$/.test(f));
  if (js.length !== 1) b.reasons.push('dist-react/assets 期望 1 个 index-*.js，实际 ' + js.length + ' 个' + (js.length ? ': ' + js.join(', ') : ''));
  if (css.length !== 1) b.reasons.push('dist-react/assets 期望 1 个 index-*.css，实际 ' + css.length + ' 个' + (css.length ? ': ' + css.join(', ') : ''));
  if (js.length === 1) {
    const abs = path.join(assetsDir, js[0]);
    b.entry = js[0];
    b.sha256 = sha256File(abs);
    b.bytes = fs.statSync(abs).size;
    b.mtime = fs.statSync(abs).mtime.toISOString();
  }
  if (css.length === 1) {
    const abs = path.join(assetsDir, css[0]);
    b.css = css[0];
    b.cssSha256 = sha256File(abs);
    b.cssBytes = fs.statSync(abs).size;
    b.cssMtime = fs.statSync(abs).mtime.toISOString();
  }
  if (ex.build) {
    if (b.entry !== ex.build.entry) b.reasons.push('构建 JS 文件名不符：期望 ' + ex.build.entry + '，实际 ' + (b.entry || '缺失'));
    if (b.sha256 !== ex.build.sha256) b.reasons.push('构建 JS SHA-256 不符：期望 ' + ex.build.sha256 + '，实际 ' + (b.sha256 || '缺失'));
    if (b.css !== ex.build.css) b.reasons.push('构建 CSS 文件名不符：期望 ' + ex.build.css + '，实际 ' + (b.css || '缺失'));
    if (b.cssSha256 !== ex.build.cssSha256) b.reasons.push('构建 CSS SHA-256 不符：期望 ' + ex.build.cssSha256 + '，实际 ' + (b.cssSha256 || '缺失'));
  }
  b.ok = b.reasons.length === 0;
  for (const r of b.reasons) guard.reasons.push(r);
  guard.ok = guard.reasons.length === 0;
  return guard;
}

function normalizeHarnessResult(h, result, meta) {
  const checks = Array.isArray(result && result.checks)
    ? result.checks.filter((c) => c && typeof c.name === 'string').map((c) => ({ name: c.name, pass: c.pass === true }))
    : [];
  const declaredFailed = typeof (result && result.failed) === 'number' ? result.failed : (typeof (result && result.summary && result.summary.failed) === 'number' ? result.summary.failed : null);
  const problems = Array.isArray(result && result.problems) ? result.problems : [];
  const fatal = !!(result && result.fatal === true);
  const failedDetails = Array.isArray(result && result.checks)
    ? result.checks.filter((c) => c && c.pass !== true).map((c) => ({ name: c.name, detail: sanitizeText(c.detail, 800) }))
    : [];
  const allPass = checks.length > 0 && checks.every((c) => c.pass === true);
  const resultOk = !meta.jsonError && !fatal && problems.length === 0 && allPass && (declaredFailed === null || declaredFailed === 0) && (typeof (result && result.ok) === 'boolean' ? result.ok : true);
  const exitCode = meta.exitCode === undefined ? null : meta.exitCode;
  const ok = resultOk && !meta.timedOut && (exitCode === null || exitCode === 0);
  return {
    name: h.name, file: h.file, mode: meta.mode, port: meta.port === undefined ? null : meta.port,
    command: meta.command || null,
    exitCode, timedOut: meta.timedOut === true,
    durationMs: meta.durationMs == null ? (result && typeof result.durationMs === 'number' ? result.durationMs : null) : meta.durationMs,
    startedAt: meta.startedAt || null, finishedAt: meta.finishedAt || (result && result.finishedAt) || null,
    ok, resultOk, jsonError: meta.jsonError || null, fatal,
    checksCount: checks.length, passedChecks: checks.filter((c) => c.pass).length, failedChecks: checks.filter((c) => !c.pass).length,
    declaredFailed, problems: problems.length, checks, failedDetails,
    resultJson: h.resultFile, progressLog: h.progressLog, consoleLog: h.consoleLog || null
  };
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true });
    else child.kill('SIGKILL');
  } catch {
    /* ignore */
  }
  try { child.kill('SIGKILL'); } catch { /* ignore */ }
}

async function runOneHarness(h, evidenceDir) {
  const tmpDir = path.join(evidenceDir, 'tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const port = await freePort();
  const env = { ...process.env, PT_E2E_PORT: String(port), [h.outEnv]: evidenceDir, TEMP: tmpDir, TMP: tmpDir };
  delete env.ELECTRON_RUN_AS_NODE;
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const commandText = 'PT_E2E_PORT=' + port + ' ' + h.outEnv + '=' + relToRoot(evidenceDir) + ' node ' + h.file;
  const res = await new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let finished = false;
    let timer = null;
    const child = spawn(process.execPath, [h.file], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const done = (exitCode, signal) => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      resolve({ exitCode, signal, timedOut, stdout, stderr });
    };
    if (Number(h.timeoutMs) > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        process.stderr.write('[runner] ' + h.name + ' 超时 ' + h.timeoutMs + 'ms，终止自身子进程树 PID ' + child.pid + '\n');
        killTree(child);
      }, Number(h.timeoutMs));
    }
    child.stdout.on('data', (d) => { const s = d.toString(); stdout += s; process.stdout.write(s); });
    child.stderr.on('data', (d) => { const s = d.toString(); stderr += s; process.stderr.write(s); });
    child.on('error', (err) => { stderr += '\n[runner] spawn error: ' + err.message + '\n'; done(-1, null); });
    child.on('close', (code, signal) => done(code === null ? -1 : code, signal));
  });
  const durationMs = Date.now() - t0;
  const finishedAt = new Date().toISOString();
  const consoleName = h.consoleLog || (h.name + '.console.log');
  const consoleText = [
    '>>> ' + commandText,
    '>>> startedAt ' + startedAt,
    '>>> exitCode ' + res.exitCode + (res.timedOut ? ' (TIMEOUT)' : ''),
    '--- stdout ---', res.stdout, '--- stderr ---', res.stderr, ''
  ].join('\n');
  fs.writeFileSync(path.join(evidenceDir, consoleName), consoleText, 'utf8');
  let result = null;
  let jsonError = null;
  const resultPath = path.join(evidenceDir, h.resultFile);
  if (!fs.existsSync(resultPath)) jsonError = '结果文件缺失: ' + h.resultFile;
  else {
    try { result = JSON.parse(fs.readFileSync(resultPath, 'utf8')); } catch (e) { jsonError = '结果 JSON 解析失败: ' + e.message; }
  }
  return normalizeHarnessResult(h, result, { mode: 'run', exitCode: res.exitCode, timedOut: res.timedOut, durationMs, startedAt, finishedAt, port, jsonError, command: commandText });
}

function readArchiveExit(h, archiveDir) {
  if (!h.runLog || !h.exitCodeMarker) return null;
  const p = path.join(archiveDir, h.runLog);
  if (!fs.existsSync(p)) return null;
  let text;
  try { text = decodeTextBuffer(fs.readFileSync(p)); } catch { return null; }
  const idx = text.lastIndexOf(h.exitCodeMarker);
  if (idx < 0) return null;
  const m = /^(\d+)/.exec(text.slice(idx + h.exitCodeMarker.length));
  return m ? Number(m[1]) : null;
}

function prepareArchiveEvidence(target, archiveDirAbs, evidenceDirAbs) {
  const want = [];
  for (const h of target.harnesses) {
    want.push(h.resultFile, h.progressLog);
    if (h.runLog) want.push(h.runLog);
  }
  for (const u of target.uItems || []) {
    for (const s of u.screenshots || []) want.push(s.endsWith('.png') ? s : s + '.png');
  }
  const copied = [];
  const missing = [];
  const extrasCopied = [];
  const extrasMissing = [];
  for (const f of [...new Set(want)]) {
    const src = path.join(archiveDirAbs, f);
    if (!fs.existsSync(src)) { missing.push(f); continue; }
    const dest = path.join(evidenceDirAbs, f);
    if (path.resolve(src) !== path.resolve(dest)) fs.copyFileSync(src, dest);
    copied.push(f);
  }
  for (const f of target.archiveExtraFiles || []) {
    const src = path.join(archiveDirAbs, f);
    if (!fs.existsSync(src)) { extrasMissing.push(f); continue; }
    const dest = path.join(evidenceDirAbs, f);
    if (path.resolve(src) !== path.resolve(dest)) fs.copyFileSync(src, dest);
    extrasCopied.push(f);
  }
  return { copied, missing, extrasCopied, extrasMissing };
}

function makeEvidenceDir(targetId, mode) {
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  const safe = String(targetId).replace(/[^A-Za-z0-9_-]/g, '_');
  const base = safe + '-' + (mode === 'archive' ? 'archive-' : '') + localStamp();
  for (let n = 1; n < 100; n++) {
    const dir = path.join(OUT_ROOT, n === 1 ? base : base + '-' + n);
    try {
      fs.mkdirSync(dir);
      return dir;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  throw new Error('无法创建证据目录（名称冲突过多）');
}

function evaluateItems(target, harnessRuns, evidenceDir) {
  const byName = new Map(harnessRuns.map((r) => [r.name, r]));
  const items = [];
  for (const u of target.uItems) {
    const assertions = (u.assertions || []).map((a) => {
      const run = byName.get(a.harness);
      if (!run) return { harness: a.harness, check: a.check, status: 'fail', detail: 'harness 未执行' };
      if (run.jsonError) return { harness: a.harness, check: a.check, status: 'fail', detail: run.jsonError };
      const c = (run.checks || []).find((x) => x.name === a.check);
      if (!c) return { harness: a.harness, check: a.check, status: 'fail', detail: '结果中缺少该断言' };
      if (c.pass !== true) {
        const fd = (run.failedDetails || []).find((x) => x.name === a.check);
        return { harness: a.harness, check: a.check, status: 'fail', detail: fd ? fd.detail : '断言未通过' };
      }
      if (!run.ok) {
        return { harness: a.harness, check: a.check, status: 'fail', detail: '断言通过，但 harness 整体未通过（exit=' + run.exitCode + (run.timedOut ? ', 超时' : '') + '；problems=' + run.problems + '）' };
      }
      return { harness: a.harness, check: a.check, status: 'pass', detail: '' };
    });
    const screenshots = (u.screenshots || []).map((name) => {
      const file = name.endsWith('.png') ? name : name + '.png';
      const abs = path.join(evidenceDir, file);
      if (!fs.existsSync(abs)) return { name: file, exists: false, sha256: null, bytes: null, relative: file, repoPath: relToRoot(abs) };
      return { name: file, exists: true, sha256: sha256File(abs), bytes: fs.statSync(abs).size, relative: file, repoPath: relToRoot(abs) };
    });
    const failures = [];
    for (const a of assertions) if (a.status !== 'pass') failures.push(a.harness + ' / ' + a.check + '：' + (a.detail || '未通过'));
    for (const s of screenshots) if (!s.exists) failures.push('证据截图缺失：' + s.name + '（断言结果见上）');
    const manualSteps = Array.isArray(u.manualSteps) ? u.manualSteps : [];
    let status;
    if (failures.length) status = 'fail';
    else if (manualSteps.length) status = 'manual';
    else if (!assertions.length) status = 'uncovered';
    else status = 'pass';
    items.push({ id: u.id, text: u.text, status, assertions, screenshots, manualSteps, notes: u.notes || '', failure: failures.length ? failures.map((m) => sanitizeText(m, 600)).join('；') : null });
  }
  return items;
}

function computeCoverage(target, harnessRuns, items) {
  const declared = new Set();
  for (const it of items) for (const a of it.assertions) declared.add(a.harness + '::' + a.check);
  const all = [];
  for (const r of harnessRuns) for (const c of r.checks || []) all.push({ harness: r.name, check: c.name });
  return { declaredAssertions: declared.size, harnessChecks: all.length, unmappedChecks: all.filter((x) => !declared.has(x.harness + '::' + x.check)) };
}

function countItems(items) {
  const c = { total: items.length, pass: 0, fail: 0, manual: 0, uncovered: 0 };
  for (const it of items) c[it.status]++;
  c.notCovered = c.manual + c.uncovered;
  return c;
}

function conclusionFor(verdict, counts, guard) {
  const head = String(counts.pass) + ' 通过 / ' + String(counts.fail) + ' 失败 / ' + String(counts.notCovered) + ' 未覆盖（其中需人工 ' + String(counts.manual) + '）';
  if (verdict === 'blocked') return '⛔ 版本守卫未通过：' + (guard.reasons[0] || '待验构建/基线不一致') + '。本轮不构成有效自动取证，拒绝出「通过」摘要。';
  if (verdict === 'auto-fail') return '自动取证：' + head + '。存在失败项，需先处理，不构成通过。';
  return '自动取证：' + head + '。尚未验收，须用户查看证据后点选（脚本不自动写「已验收」）。';
}

function buildForUser(targetId, target, verdict, counts, evidenceRel, guard) {
  const headShort = guard.head ? guard.head.slice(0, 7) : '未知';
  const expectedShort = target.expected && target.expected.commit ? target.expected.commit.slice(0, 7) : '未知';
  const entry = target.expected && target.expected.build ? target.expected.build.entry : '未知';
  const question = targetId + ' 验收：自动取证 ' + counts.pass + ' 通过 / ' + counts.fail + ' 失败 / ' + counts.notCovered + ' 未覆盖（其中需人工 ' + counts.manual + '）。待验构建 ' + entry + ' @ ' + headShort + '（基线 ' + expectedShort + '）；证据摘要：' + evidenceRel + '/summary.md。请选择本轮验收结论：';
  const options = [];
  if (verdict === 'auto-pass') options.push({ key: 'A', label: '通过（按证据）', description: '认可本轮自动取证结果与已知限制；据此回填用户验收记录（仅代表凭证据通过，不冒充逐项实机）。' });
  if (verdict === 'auto-fail') options.push({ key: 'B', label: '有问题（自动取证有失败项）', description: '登记/更新缺陷或补证，不写已验收；P0/P1 触发 stop-the-line。' });
  else if (verdict !== 'auto-fail') options.push({ key: 'B', label: '有问题（需修正后重验）', description: '登记/更新缺陷或补证，不写已验收；P0/P1 触发 stop-the-line。' });
  options.push({ key: 'C', label: '需人工复测', description: '按需人工项与手动清单复测后再决定；先不写已验收。' });
  options.push({ key: 'D', label: '暂缓/先看证据', description: '不改变验收状态，待看完证据再定。' });
  return { question, options, note: '由 lead 决定是否通过 ask_user_question 发起；脚本只输出问题模板，不自动提问、不自动写已验收、不自动关闭缺陷。' };
}

function readArchiveHead(evidenceDir) {
  const f = path.join(evidenceDir, '00-环境.md');
  if (!fs.existsSync(f)) return null;
  try { const m = /(?:git\s*)?HEAD\s*[:：]?\s*`?([0-9a-f]{7,40})/i.exec(fs.readFileSync(f, 'utf8')); return m ? m[1] : null; } catch { return null; }
}

function buildEnvironment({ target, guard, evidenceDir, mode, archiveSource, manifestRel, harnessRuns }) {
  const rt = pickRuntimeVersions(evidenceDir);
  const b = guard.build || {};
  return {
    os: os.type() + ' ' + os.release() + ' ' + os.arch(), node: process.version,
    runtime: { electron: rt.electron, chrome: rt.chrome, source: rt.source },
    git: { head: guard.head, headShort: guard.headShort, branch: guard.branch, expectedCommit: guard.expectedCommit, isAncestor: guard.isAncestor },
    build: { entry: b.entry || null, sha256: b.sha256 || null, bytes: b.bytes || null, mtime: b.mtime || null, css: b.css || null, cssSha256: b.cssSha256 || null, cssBytes: b.cssBytes || null, cssMtime: b.cssMtime || null, ok: !!b.ok },
    manifest: manifestRel, mode, generatedAt: new Date().toISOString(),
    evidenceDir: relToRoot(evidenceDir), archiveSource: archiveSource ? relToRoot(archiveSource) : null,
    archiveHead: mode === 'archive' ? readArchiveHead(evidenceDir) : null,
    userDataDirs: harnessRuns.map((r) => r.name + ': <证据>/' + (r.name === 't24-verify' ? 't24-userdata' : r.name === 't23-verify' ? 't23-userdata' : r.name + '-userdata')),
    tempDir: '<证据>/tmp',
    commands: harnessRuns.map((r) => ({ harness: r.name, command: r.command, exitCode: r.exitCode, timedOut: r.timedOut })),
    versionGuardWarnings: guard.warnings || []
  };
}

function mdCell(s) {
  return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function renderSummary(result, target, evidenceRel) {
  const g = result.versionGuard;
  const env = result.environment;
  const c = result.counts;
  const out = [];
  out.push('# ' + result.target + ' 验收证据摘要（自动取证 · 阶段1）'); out.push('');
  out.push('> 本摘要由 `demo/tools/acceptance-run.mjs` 生成；**不是验收结论，不写「已验收」**。验收状态只由用户点选并回填台账后生效。'); out.push('');
  out.push('## 1. 待验对象'); out.push('');
  out.push('- 台账：**' + result.target + '** — ' + result.title);
  out.push('- 版本：' + (result.versionLabel || '未标注'));
  out.push('- 历史验收：' + (result.historicalAcceptance || '无记录'));
  out.push('- 待验构建：`' + (env.build.entry || '缺失') + '`（SHA-256 `' + (env.build.sha256 || '缺失') + '`，' + (env.build.bytes == null ? '?' : env.build.bytes) + ' B，mtime ' + (env.build.mtime || '?') + '）');
  out.push('- 待验 CSS：`' + (env.build.css || '缺失') + '`（SHA-256 `' + (env.build.cssSha256 || '缺失') + '`）');
  out.push('- 代码基线：期望 commit `' + (g.expectedCommit || '?') + '`；当前 HEAD `' + (g.head || '?') + '`（' + (g.branch || '?') + '，期望为 HEAD 祖先：' + (g.isAncestor === null ? '未知' : g.isAncestor ? '是' : '否') + '）');
  out.push('- 取证方式：' + (result.mode === 'archive' ? '只读汇总归档证据（不重跑 harness）' : '重新运行 harness（隔离 userData/tmp）') + (result.archiveSource ? '；归档源 `' + result.archiveSource + '`' : '') + (env.archiveHead ? '；归档记录 HEAD `' + env.archiveHead + '`' : ''));
  out.push('- 生成时间：' + result.generatedAt);
  out.push('- 环境：' + env.os + '；Node ' + env.node + '；Electron ' + (env.runtime.electron || '未记录') + '；Chrome ' + (env.runtime.chrome || '未记录'));
  out.push('- 证据目录：`' + evidenceRel + '/`'); out.push('');
  out.push('## 2. 结论草案'); out.push('');
  out.push('**' + result.conclusionDraft + '**'); out.push('');
  out.push('- 自动项：' + c.pass + ' 通过 / ' + c.fail + ' 失败；需人工 ' + c.manual + '；未覆盖 ' + c.uncovered + '（共 ' + c.total + ' 个 U 项）。');
  out.push('- 说明：即使自动项全部通过，也只代表所列断言在本次环境下通过，不等于 U 验收；需人工项须由用户/指定验收人实机或点选。'); out.push('');
  out.push('## 3. U 项对照表'); out.push('');
  out.push('| U 项 | 验收关注点 | 自动结果 | 证据（harness / 断言 / 截图） | 备注 |'); out.push('|---|---|---|---|---|');
  for (const it of result.uItems) {
    const ev = [];
    for (const a of it.assertions) ev.push('`' + a.harness + '` / `' + a.check + '`：' + STATUS_LABEL[a.status] + (a.status !== 'pass' && a.detail ? '（' + a.detail + '）' : ''));
    for (const s of it.screenshots) ev.push('截图 `' + s.name + '`' + (s.exists ? '（sha256 ' + String(s.sha256).slice(0, 12) + '…，' + s.bytes + ' B）' : '（缺失）'));
    if (it.manualSteps.length) ev.push('需人工复测（见下）');
    const note = it.status === 'fail' ? (it.failure || '') : (it.notes || '');
    out.push('| ' + mdCell(it.id) + ' | ' + mdCell(it.text) + ' | **' + STATUS_LABEL[it.status] + '** | ' + mdCell(ev.join('；')) + ' | ' + mdCell(note) + ' |');
  }
  out.push('');
  const manualItems = result.uItems.filter((it) => it.manualSteps.length);
  if (manualItems.length) {
    out.push('### 需人工复测 / 手动清单'); out.push('');
    for (const it of manualItems) {
      out.push('**' + it.id + ' · ' + it.text + '**'); out.push('');
      it.manualSteps.forEach((s, i) => out.push(String(i + 1) + '. ' + s));
      out.push('');
    }
  }
  out.push('## 4. 本轮限制与残余风险'); out.push('');
  for (const l of result.limitations || []) out.push('- ' + l);
  out.push('- 断言全通过 ≠ 用户验收；验收结论由用户点选，台账为唯一状态来源。');
  if (g.warnings && g.warnings.length) for (const w of g.warnings) out.push('- 版本守卫提示：' + w);
  if (result.mode === 'archive') out.push('- 归档模式只读汇总既有证据，不重新执行 harness；归档内 electron/chrome 未记录时以「未记录」标注。');
  if (result.coverage.unmappedChecks.length) out.push('- 有 ' + result.coverage.unmappedChecks.length + ' 个 harness 断言未映射到任何 U 项（请补 manifest）。');
  if (result.uItems.some((it) => it.status === 'fail')) {
    out.push(''); out.push('### 失败明细'); out.push('');
    for (const it of result.uItems.filter((x) => x.status === 'fail')) out.push('- ' + it.id + '：' + (it.failure || '失败'));
  }
  out.push(''); out.push('## 5. 复现方式'); out.push('');
  out.push('- 证据目录：`' + evidenceRel + '/`（`summary.md`、`result.json`、harness 结果/日志/截图副本）。');
  out.push('- 重新取证（隔离 userData，约 60s）：`node demo/tools/acceptance-run.mjs --target ' + result.target + '`');
  out.push('- 归档只读汇总：`node demo/tools/acceptance-run.mjs --target ' + result.target + ' --archive <归档目录>`');
  out.push('- 本 manifest：`' + env.manifest + '`；脚本不会修改真实 `dist/1-2-Player/.user-data`、fixtures 或验收台账。');
  out.push('- 本轮命令：');
  if (!env.commands.length) out.push('  - （版本守卫阻断或未执行 harness）');
  for (const cmd of env.commands) out.push('  - `' + cmd.command + '` → exit ' + cmd.exitCode + (cmd.timedOut ? '（超时）' : ''));
  out.push(''); out.push('## 6. 请用户选择'); out.push('');
  out.push('```'); out.push(result.forUser.question); out.push('```'); out.push('');
  for (const o of result.forUser.options) out.push('- **' + o.key + '** ' + o.label + (o.description ? ' — ' + o.description : ''));
  out.push(''); out.push('> ' + result.forUser.note); out.push('');
  out.push('## 附：版本守卫'); out.push('');
  out.push('- 结果：' + (g.ok ? '通过（基线/构建与待验对象一致，无产品改动）' : '未通过（' + g.reasons.join('；') + '）'));
  if (g.changedSinceExpected.nonProduct.length) out.push('- 自基线起非产品改动：' + g.changedSinceExpected.nonProduct.map((x) => '`' + x + '`').join('、'));
  if (g.worktree.nonProduct.length) out.push('- 工作区未提交非产品改动：' + g.worktree.nonProduct.map((x) => '`' + x + '`').join('、'));
  out.push('');
  return out.join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { console.log(helpText()); return; }
  if (!opts.target) throw new Error('缺少 --target（例如 --target T23）；--help 查看用法');
  const { manifest, manifestRel } = loadManifest(opts.manifest);
  const targetId = opts.target;
  const target = manifest.targets[targetId];
  if (!target) throw new Error('manifest 中无此目标: ' + targetId + '（可用：' + Object.keys(manifest.targets).join(', ') + '）');
  const mode = opts.archive ? 'archive' : 'run';
  let archiveDirAbs = null;
  if (mode === 'archive') {
    const ar = opts.archiveDir || target.archiveEvidence;
    if (!ar) throw new Error('缺少归档目录：--archive <dir> 或 manifest archiveEvidence');
    archiveDirAbs = path.resolve(ROOT, ar);
    if (!fs.existsSync(archiveDirAbs) || !fs.statSync(archiveDirAbs).isDirectory()) throw new Error('归档目录不存在: ' + ar);
  }
  const guard = evaluateVersionGuard(manifest, target);
  const evidenceDir = makeEvidenceDir(targetId, mode);
  const evidenceRel = relToRoot(evidenceDir);
  let harnessRuns = [];
  let copy = null;
  let items;
  if (!guard.ok) {
    items = target.uItems.map((u) => ({ id: u.id, text: u.text, status: 'uncovered', assertions: [], screenshots: [], manualSteps: Array.isArray(u.manualSteps) ? u.manualSteps : [], notes: '未评估（版本守卫未通过）', failure: null }));
  } else {
    if (mode === 'archive') {
      copy = prepareArchiveEvidence(target, archiveDirAbs, evidenceDir);
      harnessRuns = target.harnesses.map((h) => {
        const resultPath = path.join(evidenceDir, h.resultFile);
        let result = null; let jsonError = null;
        if (!fs.existsSync(resultPath)) jsonError = '归档中缺少结果文件: ' + h.resultFile;
        else { try { result = JSON.parse(fs.readFileSync(resultPath, 'utf8')); } catch (e) { jsonError = '结果 JSON 解析失败: ' + e.message; } }
        const exitCode = readArchiveExit(h, evidenceDir);
        return normalizeHarnessResult(h, result, { mode: 'archive', exitCode, timedOut: false, durationMs: null, startedAt: null, finishedAt: result && result.finishedAt ? result.finishedAt : null, port: null, jsonError, command: '（归档，不重跑）node ' + h.file });
      });
    } else {
      for (const h of target.harnesses) harnessRuns.push(await runOneHarness(h, evidenceDir));
    }
    items = evaluateItems(target, harnessRuns, evidenceDir);
  }
  const counts = countItems(items);
  let verdict; let exitCode;
  if (!guard.ok) { verdict = 'blocked'; exitCode = 2; } else if (counts.fail > 0) { verdict = 'auto-fail'; exitCode = 1; } else { verdict = 'auto-pass'; exitCode = 0; }
  const generatedAt = new Date().toISOString();
  const conclusionDraft = conclusionFor(verdict, counts, guard);
  const forUser = buildForUser(targetId, target, verdict, counts, evidenceRel, guard);
  const environment = buildEnvironment({ target, guard, evidenceDir, mode, archiveSource: archiveDirAbs, manifestRel, harnessRuns });
  const coverage = computeCoverage(target, harnessRuns, items);
  const result = {
    schemaVersion: 1, kind: 'acceptance-evidence', target: targetId, title: target.title, versionLabel: target.versionLabel || null,
    historicalAcceptance: target.historicalAcceptance || null, mode, generatedAt, verdict, exitCode, counts, conclusionDraft,
    versionGuard: guard, environment, harnesses: harnessRuns, uItems: items, coverage,
    limitations: target.limitations || [], forUser,
    archiveSource: mode === 'archive' ? relToRoot(archiveDirAbs) : null, archiveCopy: copy,
    files: { summary: 'summary.md', result: 'result.json' }
  };
  const summary = renderSummary(result, target, evidenceRel);
  fs.writeFileSync(path.join(evidenceDir, 'result.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(evidenceDir, 'summary.md'), summary, 'utf8');
  console.log('ACCEPTANCE_RESULT ' + JSON.stringify({ target: targetId, mode, verdict, exitCode, counts, evidence: evidenceRel }));
  console.log('摘要：' + path.join(evidenceDir, 'summary.md'));
  console.log('');
  console.log(forUser.question);
  for (const o of forUser.options) console.log('  ' + o.key + ' ' + o.label);
  console.log('');
  console.log(forUser.note);
  process.exitCode = exitCode;
}

export { validateManifest, loadManifest, parseArgs, helpText, evaluateVersionGuard, normalizeHarnessResult, evaluateItems, computeCoverage, countItems, buildForUser, conclusionFor, sanitizeText, makeEvidenceDir };

const IS_MAIN = !!process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === SCRIPT_FILE.toLowerCase();
if (IS_MAIN) {
  main().catch((e) => {
    console.error('验收自动化运行失败：' + (e && e.message ? e.message : e));
    process.exitCode = 2;
  });
}
