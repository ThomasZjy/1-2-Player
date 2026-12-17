// P1/T18 单元测试入口：自动发现 tests/*.test.js 并用当前 Node 逐个执行；本地与 CI 共用。
// 用法：pnpm test 或 pnpm test:coverage（c8 通过 NODE_V8_COVERAGE 跨子进程收集覆盖率）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tests = fs
  .readdirSync(path.join(ROOT, 'tests'))
  .filter((f) => f.endsWith('.test.js'))
  .sort();
if (!tests.length) {
  console.error('未发现 tests/*.test.js');
  process.exit(1);
}
const failed = [];
const started = Date.now();
for (const file of tests) {
  console.log(`\n▶ ${file}`);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tests', file)], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  });
  if (r.error || r.status !== 0) failed.push({ file, status: r.status, error: r.error ? String(r.error) : null });
}
const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(`\nUNIT_SUMMARY files=${tests.length} failed=${failed.length} seconds=${seconds}`);
if (failed.length) {
  console.error(JSON.stringify(failed));
  process.exit(1);
}
