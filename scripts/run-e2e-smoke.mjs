// P1/T18 E2E smoke：先用最快且自包含的 t15（真实 Electron + CDP，批量改名）作为 CI 冒烟门禁。
// 动态空闲端口→子进程 PT_E2E_PORT/T15_PORT；本地优先未入库 runtime，CI 回退到 electron devDependency。
// 超时只按自己子进程 PID 结束进程树；结果/截图归档到 demo/tools/out/e2e-smoke*（CI upload-artifact）。
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'demo/tools/out');
const SMOKE_OUT = path.join(OUT, 'e2e-smoke');
const SUMMARY = path.join(OUT, 'e2e-smoke-result.json');
const LOG = path.join(OUT, 'e2e-smoke.log');
fs.mkdirSync(OUT, { recursive: true });
fs.rmSync(SMOKE_OUT, { recursive: true, force: true });
fs.mkdirSync(SMOKE_OUT, { recursive: true });
fs.writeFileSync(LOG, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/tools/e2e-registry.json'), 'utf8'));
const entry = registry.harnesses.find((h) => h.suites.includes('smoke'));
if (!entry) throw new Error('e2e-registry 未登记 smoke harness');
const harness = path.join(ROOT, entry.file);
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
function resolveLauncher() {
  if (process.env.PT_E2E_EXE)
    return { exe: path.resolve(process.env.PT_E2E_EXE), app: process.env.PT_E2E_APP || '', kind: 'explicit-env' };
  const runtime = path.join(ROOT, 'runtime/playbacktool.exe');
  if (fs.existsSync(runtime)) return { exe: runtime, app: '', kind: 'local-runtime' };
  const require = createRequire(import.meta.url);
  const electron = require('electron'); // Electron 44 在缺少 dist 时首次 require 会下载到 node_modules（CI 用）。
  return { exe: electron, app: ROOT, kind: 'electron-devDependency' };
}
const startedAt = new Date().toISOString();
const t0 = Date.now();
const port = await freePort();
let launcher;
let result = null;
let exitCode = 1;
let timedOut = false;
let spawnError = null;
try {
  launcher = resolveLauncher();
  console.log(`[e2e:smoke] ${entry.name} port=${port} launcher=${launcher.kind} exe=${launcher.exe}`);
  const env = {
    ...process.env,
    PT_E2E_PORT: String(port),
    T15_PORT: String(port),
    T15_OUT: SMOKE_OUT,
    PT_E2E_EXE: launcher.exe,
  };
  if (launcher.app) env.PT_E2E_APP = launcher.app;
  else delete env.PT_E2E_APP;
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(process.execPath, [harness], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const append = (d) => {
    fs.appendFileSync(LOG, d);
    process.stdout.write(d);
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  const timeoutMs = Number(process.env.PT_E2E_SMOKE_TIMEOUT_MS || 170000);
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      if (child.pid) spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore', timeout: 8000 });
    } catch {}
    try {
      child.kill();
    } catch {}
  }, timeoutMs);
  exitCode = await new Promise((resolve) => {
    child.once('error', (e) => {
      spawnError = String(e);
      resolve(1);
    });
    child.once('close', (code) => resolve(code === null ? 1 : code));
  });
  clearTimeout(timer);
  try {
    result = JSON.parse(fs.readFileSync(path.join(SMOKE_OUT, 't15-verify-result.json'), 'utf8'));
  } catch {}
} catch (e) {
  spawnError = String(e && e.stack ? e.stack : e);
  console.error(spawnError);
}
const summary = result && result.summary ? result.summary : { checks: 0, failed: 0, shots: 0, problems: 0 };
const ok =
  exitCode === 0 &&
  !timedOut &&
  !spawnError &&
  !!result &&
  result.fatal === null &&
  summary.failed === 0 &&
  summary.problems === 0 &&
  summary.checks > 0;
const report = {
  ok,
  name: entry.name,
  suite: 'smoke',
  startedAt,
  durationMs: Date.now() - t0,
  port,
  launcherKind: launcher ? launcher.kind : null,
  exitCode,
  timedOut,
  spawnError,
  summary,
  failed: result ? result.failed : null,
  artifacts: {
    harnessResult: 'demo/tools/out/e2e-smoke/t15-verify-result.json',
    shots: result && result.shots ? result.shots.map((s) => 'demo/tools/out/e2e-smoke/' + s + '.png') : [],
    log: 'demo/tools/out/e2e-smoke.log',
  },
};
fs.writeFileSync(SUMMARY, JSON.stringify(report, null, 2));
console.log(
  'E2E_SMOKE ' +
    JSON.stringify({
      ok,
      checks: summary.checks,
      failed: summary.failed,
      problems: summary.problems,
      seconds: (report.durationMs / 1000).toFixed(1),
      port,
    }),
);
process.exit(ok ? 0 : 1);
