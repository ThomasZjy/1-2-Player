// P1/T18 E2E full：本地全量回归 runner（不计入 PR 门禁；CI 只跑 e2e:smoke）。
// 用 e2e-registry 的 22 个 harness 顺序执行，每个动态分配空闲端口 PT_E2E_PORT，日志与结果留在 demo/tools/out。
// 可选：node scripts/run-e2e-full.mjs t15-verify t17-verify（只跑指定项）。需要本地 runtime/playbacktool.exe 与已构建 dist-react。
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/tools/e2e-registry.json'), 'utf8'));
const only = process.argv.slice(2).filter((x) => !x.startsWith('--'));
const chosen = registry.harnesses.filter((h) => h.suites.includes('full') && (!only.length || only.includes(h.name)));
if (!chosen.length) {
  console.error('没有匹配的 full harness');
  process.exit(2);
}
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
const summaryPath = path.join(OUT, 'e2e-full-summary.log');
fs.writeFileSync(summaryPath, 'START ' + new Date().toISOString() + '\n');
const log = (line) => {
  fs.appendFileSync(summaryPath, line + '\n');
  console.log(line);
};
let bad = 0;
let totalMs = 0;
for (const h of chosen) {
  const port = await freePort();
  const env = { ...process.env, PT_E2E_PORT: String(port) };
  delete env.ELECTRON_RUN_AS_NODE;
  if (h.name === 't15-verify') env.T15_PORT = String(port);
  const logFile = path.join(OUT, 'e2e-full-' + h.name + '.log');
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, h.file)], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    maxBuffer: 80 * 1024 * 1024,
    timeout: 420000,
  });
  const ms = Date.now() - t;
  totalMs += ms;
  fs.writeFileSync(
    logFile,
    (r.stdout || '') + (r.stderr || '') + '\n[exit ' + r.status + ' signal ' + r.signal + ' port ' + port + ']\n',
  );
  const ok = r.status === 0;
  if (!ok) bad++;
  log(
    h.name +
      ' exit=' +
      r.status +
      ' sec=' +
      (ms / 1000).toFixed(1) +
      ' port=' +
      port +
      (r.error ? ' error=' + String(r.error) : ''),
  );
  if (!ok && r.pid) {
    try {
      spawnSync('taskkill', ['/F', '/T', '/PID', String(r.pid)], { stdio: 'ignore', timeout: 8000 });
    } catch {}
  }
}
log(
  'DONE ' +
    new Date().toISOString() +
    ' scripts=' +
    chosen.length +
    ' bad=' +
    bad +
    ' totalSec=' +
    (totalMs / 1000).toFixed(1),
);
process.exit(bad ? 1 : 0);
