// P3b 性能基准与门禁（真实 Electron + CDP）。详见 ADR-0007 §4。
// 用法：
//   node demo/tools/p3b-bench.mjs                      仅测量并写 out/p3b-bench-report.json（非门禁）
//   node demo/tools/p3b-bench.mjs --write-baseline     干净工作区显式生成参考基线（写入 fixtures）
//   node demo/tools/p3b-bench.mjs --gate               严格只读门禁：只向 stdout 打印 JSON 与标记；exit 0 通过 / 2 阻断
// 注意：必须用 bundled Node 运行；不要与 E2E 并发；只按自身子进程 PID 清理，绝不 taskkill /IM。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { encode } from 'fast-png';

const require = createRequire(import.meta.url);
const { evaluatePerfGate, stableStringify } = require('../../shared/perfGate.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT_DIR = path.join(ROOT, 'demo/tools/out');
const BUDGET_PATH = path.join(ROOT, 'demo/tools/fixtures/p3b-perf-budget.json');
const BASELINE_PATH = path.join(ROOT, 'demo/tools/fixtures/p3b-perf-baseline.json');
const REPORT_PATH = path.join(OUT_DIR, 'p3b-bench-report.json');
const ARGS = new Set(process.argv.slice(2));
const WRITE = ARGS.has('--write-baseline');
const GATE = ARGS.has('--gate');
if (WRITE && GATE) { console.error('--write-baseline 与 --gate 不能同时使用'); process.exit(1); }
const BASE_PORT = Number(process.env.PT_E2E_BENCH_PORT || 9498);
const STARTUP_MEASURED = 10;
const RENDER_WARMUPS = 2;
const RENDER_SAMPLES = 30;
const RUN_ID = String(process.pid) + '-' + Date.now();
const TEMP_ROOT = path.join(os.tmpdir(), 'p3b-bench-' + RUN_ID);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round2 = (x) => Math.round(x * 100) / 100;
const round1 = (x) => Math.round(x * 10) / 10;
function progress(msg) {
  if (GATE) { console.error('[p3b-bench] ' + msg); return; }
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.appendFileSync(path.join(OUT_DIR, 'p3b-bench-progress.log'), new Date().toISOString().slice(11, 23) + ' ' + msg + '\n');
  } catch {}
}
function sha256(data) { return crypto.createHash('sha256').update(data).digest('hex'); }
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  return { status: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
function gitHead() { const r = git(['rev-parse', 'HEAD']); if (r.status !== 0) throw new Error('git rev-parse HEAD 失败'); return r.out; }
function gitDirty() { const r = git(['status', '--porcelain', '--untracked-files=all']); if (r.status !== 0) throw new Error('git status 失败'); return r.out ? r.out.split(/\r?\n/) : []; }
function isAncestor(commit) { if (!commit) return false; const r = git(['merge-base', '--is-ancestor', commit, 'HEAD']); return r.status === 0; }
function buildInfo() {
  const dir = path.join(ROOT, 'dist-react');
  const htmlPath = path.join(dir, 'index.html');
  if (!fs.existsSync(htmlPath)) throw new Error('dist-react/index.html 不存在，请先 pnpm build:react');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const files = [...new Set([...html.matchAll(/\.\/(assets\/index-[A-Za-z0-9_-]+\.(?:js|css))/g)].map((m) => m[1]))].sort();
  if (!files.some((f) => f.endsWith('.js')) || !files.some((f) => f.endsWith('.css'))) throw new Error('无法从 dist-react/index.html 解析入口 JS/CSS');
  const h = crypto.createHash('sha256');
  h.update('index.html'); h.update('|'); h.update(html);
  for (const f of files) { h.update('|'); h.update(f); h.update('|'); h.update(fs.readFileSync(path.join(dir, f))); }
  return { hash: h.digest('hex'), files };
}

// ---------- 确定性性能 fixture（生成在系统临时目录；不写工作区，--gate 也不写） ----------
function buildFixtures(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const defs = [
    { name: 'preview-red.png', w: 1920, h: 1080, fn: (x, y, w, h) => [220, 24 + Math.round(60 * x / w), 24 + Math.round(60 * y / h)] },
    { name: 'preview-green.png', w: 1920, h: 1080, fn: (x, y, w, h) => [24 + Math.round(40 * x / w), 190, 36 + Math.round(60 * y / h)] },
    { name: 'preview-blue.png', w: 1920, h: 1080, fn: (x, y, w, h) => [24 + Math.round(50 * y / h), 60 + Math.round(50 * x / w), 224] },
    { name: 'preview-yellow.png', w: 1920, h: 1080, fn: (x, y, w, h) => [244, 205 - Math.round(40 * y / h), 40 + Math.round(50 * x / w)] },
    { name: 'chroma-green.png', w: 3840, h: 2160, fn: (x, y, w, h) => {
      const inSubject = x > w * 0.3 && x < w * 0.7 && y > h * 0.2 && y < h * 0.8;
      if (inSubject) return [178 + Math.round(46 * x / w), 118 + Math.round(36 * y / h), 88 + Math.round(28 * x / w)];
      return [0, 177, 64];
    } },
  ];
  const byName = {}; const manifest = [];
  for (const d of defs) {
    const data = new Uint8Array(d.w * d.h * 4);
    for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) {
      const c = d.fn(x, y, d.w, d.h); const o = (y * d.w + x) * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
    }
    const bytes = encode({ width: d.w, height: d.h, data, channels: 4, depth: 8 });
    const file = path.join(dir, d.name);
    fs.writeFileSync(file, bytes);
    byName[d.name] = file;
    manifest.push({ name: d.name, width: d.w, height: d.h, sha256: sha256(bytes) });
  }
  const fixturesHash = sha256(manifest.map((f) => f.name + ':' + f.sha256).join('\n'));
  return { byName, manifest, fixturesHash };
}

function imageSource(id, name, file, w, h) {
  const f = file.replace(/\\/g, '/');
  const url = 'file:///' + f;
  const size = fs.statSync(file).size;
  const asset = { id: id + '-a1', name: path.basename(file), path: file, ext: 'png', size, frameNumber: 1,
    originalUrl: url, proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, width: w, height: h, hasAlpha: false };
  return { id, type: 'images', name, prefix: name, fps: '24', fpsValue: 24, width: w, height: h, defaultHold: 120, alignment: 'automatic',
    assets: [asset], missingFrames: [], missingCount: 0 };
}
function makeClip(id, sourceId, assetId, over) {
  return { id, name: id, sourceId, start: 0, duration: 24, inFrame: 1, outFrame: 1, opacity: 1,
    crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, keyframes: [],
    disabled: false, blendMode: 'normal', type: 'images', holds: { [assetId]: 999 }, ...(over || {}) };
}
function makeProject(name, width, height, sources, tracks) {
  return { schemaVersion: 2, name, fps: '24', fpsValue: 24, width, height,
    crop: { left: 0, top: 0, right: 0, bottom: 0 }, tracks, sources, currentFrame: 0, exportRange: null,
    viewportLayout: 1, viewports: [null, null, null, null],
    viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }],
    markers: [], annotations: [], sequences: [] };
}
function previewProject(fx) {
  const names = ['preview-red.png', 'preview-green.png', 'preview-blue.png', 'preview-yellow.png'];
  const ids = ['p3b-red', 'p3b-green', 'p3b-blue', 'p3b-yellow'];
  const sources = []; const tracks = [];
  for (let i = 0; i < 4; i++) {
    const s = imageSource('src-' + ids[i], 'perf-' + ids[i], fx.byName[names[i]], 1920, 1080);
    sources.push(s);
    tracks.push({ id: 'trk-' + ids[i], type: 'video', name: 'track-' + (i + 1), muted: false, volume: 100,
      clips: [makeClip('clip-' + ids[i], s.id, s.assets[0].id)] });
  }
  return makeProject('P3b 1080p 4-track preview bench', 1920, 1080, sources, tracks);
}
function chromaProject(fx) {
  const s = imageSource('src-p3b-chroma', 'perf-chroma', fx.byName['chroma-green.png'], 3840, 2160);
  const clip = makeClip('clip-p3b-chroma', s.id, s.assets[0].id, { chromaKey: { enabled: true, color: '#00B140', tolerance: 32, softness: 18, spill: 28 } });
  return makeProject('P3b 4K single-frame chroma bench', 3840, 2160, [s], [{ id: 'trk-p3b-chroma', type: 'video', name: 'track-1', muted: false, volume: 100, clips: [clip] }]);
}

// ---------- Electron + CDP ----------
function launchElectron(port, userData, tag) {
  fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
  const env = { ...process.env, PT_APP_ROOT: ROOT, PT_USER_DATA: userData };
  delete env.ELECTRON_RUN_AS_NODE;
  const t0 = process.hrtime.bigint();
  const child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + port, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--enable-precise-memory-info'], { cwd: ROOT, env, stdio: 'ignore', detached: false });
  const now = () => Number(process.hrtime.bigint() - t0) / 1e6;
  return { child, now, tag };
}
async function openCdp(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let target = null;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      target = list.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url));
      if (target) break;
    } catch {}
    await sleep(12);
  }
  if (!target) throw new Error('CDP page target 未出现 port=' + port);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('CDP WebSocket open 超时')), 6000);
    ws.addEventListener('open', () => { clearTimeout(timer); res(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); rej(new Error('CDP WebSocket 连接失败')); }, { once: true });
  });
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id); clearTimeout(p.timer);
      if (m.error) p.reject(new Error('CDP_ERROR ' + m.error.message)); else p.resolve(m.result);
    }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 30000);
    pending.set(id, { resolve: res, reject: rej, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) throw new Error('EVAL_ERROR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || ''));
    return r && r.result ? r.result.value : undefined;
  };
  const close = async () => { try { await Promise.race([send('Browser.close', {}), sleep(1500)]); } catch {} try { ws.close(); } catch {} };
  await send('Runtime.enable');
  return { ws, send, evaluate, close };
}
async function closeInstance(inst, cdp) {
  try { if (cdp) await cdp.close(); } catch {}
  const child = inst.child;
  if (child.exitCode === null) await Promise.race([new Promise((res) => child.once('exit', res)), sleep(3500)]);
  if (child.exitCode === null) { try { child.kill(); } catch {} await sleep(300); }
  if (child.exitCode === null) { try { spawnSync('taskkill', ['/F', '/PID', String(child.pid), '/T'], { stdio: 'ignore', timeout: 8000 }); } catch {} await sleep(200); }
  try { if (cdp && cdp.ws) cdp.ws.close(); } catch {}
}

async function oneStartup(i, tempRoot) {
  const dir = path.join(tempRoot, 'startup-' + i);
  fs.rmSync(dir, { recursive: true, force: true });
  const port = BASE_PORT + i;
  const inst = launchElectron(port, dir, 'startup-' + i);
  let cdp = null;
  try {
    cdp = await openCdp(port, 30000);
    let shellAt = null;
    while (inst.now() < 30000) {
      const has = await cdp.evaluate("!!document.querySelector('.p1-shell')");
      if (has) { shellAt = inst.now(); break; }
      await sleep(8);
    }
    if (shellAt === null) throw new Error('shell 未在 30s 内出现');
    await cdp.evaluate('new Promise(function(res){requestAnimationFrame(function(){res(true);});})');
    const rafAt = inst.now();
    const ua = await cdp.evaluate('navigator.userAgent');
    return { shellMs: round2(shellAt), rafMs: round2(rafAt), ua: String(ua || '') };
  } finally {
    await closeInstance(inst, cdp);
    for (let k = 0; k < 4; k++) { try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(200); } }
  }
}

function envFingerprint(ua) {
  const electron = (ua.match(/Electron\/([\d.]+)/) || [])[1] || 'unknown';
  const chrome = (ua.match(/Chrome\/([\d.]+)/) || [])[1] || 'unknown';
  const cpus = os.cpus() || [];
  return { platform: os.platform(), arch: os.arch(), cpuModel: String((cpus[0] && cpus[0].model) || 'unknown').replace(/\s+/g, ' ').trim(), cores: cpus.length, totalMemGB: round1(os.totalmem() / 1073741824), electron, chrome, node: process.version };
}

function readMemoryPsi(pid) {
  const ps = "$procs = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize; " +
    "$ids = New-Object 'System.Collections.Generic.HashSet[int]'; [void]$ids.Add(" + pid + "); $changed = $true; " +
    "while ($changed) { $changed = $false; foreach ($p in $procs) { if ($ids.Contains([int]$p.ProcessId)) { continue }; if ($ids.Contains([int]$p.ParentProcessId)) { [void]$ids.Add([int]$p.ProcessId); $changed = $true } } }; " +
    "$root = $procs | Where-Object { $_.ProcessId -eq " + pid + " } | Select-Object -First 1; $sum = 0; foreach ($p in $procs) { if ($ids.Contains([int]$p.ProcessId)) { $sum += [int64]$p.WorkingSetSize } }; " +
    "@{ root = [double]$root.WorkingSetSize; total = $sum; count = $ids.Count } | ConvertTo-Json -Compress";
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 25000 });
  if (r.status !== 0 || !r.stdout) return { error: 'powershell 不可用：' + String(r.stderr || r.error || '').replace(/\s+/g, ' ').slice(0, 100) };
  try {
    const v = JSON.parse(r.stdout.trim());
    return { mainWorkingSetMB: round1(Number(v.root) / 1048576), totalProcessWorkingSetMB: round1(Number(v.total) / 1048576), processCount: Number(v.count) };
  } catch { return { error: 'powershell 输出无法解析' }; }
}

async function renderSession(fx, tempRoot) {
  const dir = path.join(tempRoot, 'render');
  fs.rmSync(dir, { recursive: true, force: true });
  const port = BASE_PORT + 20;
  const inst = launchElectron(port, dir, 'render');
  let cdp = null;
  try {
    cdp = await openCdp(port, 30000);
    let ready = false;
    while (inst.now() < 30000) {
      ready = await cdp.evaluate("!!(window.__p1Test && window.__p1Test.store && window.__p1Test.compositor)");
      if (ready) break;
      await sleep(20);
    }
    if (!ready) throw new Error('renderer __p1Test 未就绪');
    await sleep(500);
    const P1080 = previewProject(fx);
    const P4K = chromaProject(fx);
    await cdp.evaluate('(function(){const c=window.__p1Test.compositor; window.__p3b={P1080:' + JSON.stringify(P1080) + ',P4K:' + JSON.stringify(P4K) + '}; c.drawPreview=async function(){}; return true;})()');
    await sleep(100);
    // 预热：导出路径 await 图片解码并把位图放入缓存；随后 preview 路径直接命中缓存。
    await cdp.evaluate("(async function(){const c=window.__p1Test.compositor; await c.renderFull(window.__p3b.P1080,0,true,false,false,true); return true;})()");
    await cdp.evaluate("(async function(){const c=window.__p1Test.compositor; for(let i=0;i<2;i++){await c.renderFull(window.__p3b.P1080,0,false,false,false,true); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));} return true;})()");
    const preview = await cdp.evaluate("(async function(){const c=window.__p1Test.compositor; const out=[]; for(let i=0;i<" + RENDER_SAMPLES + ";i++){const t0=performance.now(); await c.renderFull(window.__p3b.P1080,0,false,false,false,true); const t1=performance.now(); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); const t2=performance.now(); out.push([t1-t0,t2-t0]);} return out;})()");
    await cdp.evaluate("(async function(){const c=window.__p1Test.compositor; await c.renderFull(window.__p3b.P4K,0,true,false,false,true); for(let i=0;i<2;i++){await c.renderFull(window.__p3b.P4K,0,true,false,false,true); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));} return true;})()");
    const previewPixels = await cdp.evaluate("(function(){const c=window.__p1Test.compositor; const ctx=c.full.getContext('2d'); const pts=[[20,20],[960,540],[1900,1060]]; return pts.map(function(p){return Array.from(ctx.getImageData(p[0],p[1],1,1).data);});})()");
    const chroma = await cdp.evaluate("(async function(){const c=window.__p1Test.compositor; const out=[]; for(let i=0;i<" + RENDER_SAMPLES + ";i++){const t0=performance.now(); await c.renderFull(window.__p3b.P4K,0,true,false,false,true); const t1=performance.now(); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); const t2=performance.now(); out.push([t1-t0,t2-t0]);} return out;})()");
    const chromaPixels = await cdp.evaluate("(function(){const c=window.__p1Test.compositor; const ctx=c.full.getContext('2d'); const pts=[[20,20],[1920,1080],[3800,2100]]; return pts.map(function(p){return Array.from(ctx.getImageData(p[0],p[1],1,1).data);});})()");
    const norm = await cdp.evaluate("(function(){const P=window.__p3b.P1080; const s=window.__p1Test.store.getState(); const t0=performance.now(); for(let i=0;i<1000;i++){ s.setProject(P); } const t1=performance.now(); return t1-t0;})()");
    const heap = await cdp.evaluate("(function(){const m=performance.memory; return m?{usedMB:Math.round(m.usedJSHeapSize/1048576*10)/10,totalMB:Math.round(m.totalJSHeapSize/1048576*10)/10,limitMB:Math.round(m.jsHeapSizeLimit/1048576*10)/10}:null;})()");
    const mem = readMemoryPsi(inst.child.pid);
    if (!Array.isArray(preview) || preview.length !== RENDER_SAMPLES || !Array.isArray(chroma) || chroma.length !== RENDER_SAMPLES) throw new Error('渲染采样数量异常');
    if (!Array.isArray(previewPixels) || previewPixels.every((p) => !p || p[3] === 0)) throw new Error('1080p 预览像素为空：图片未真正绘制');
    if (!Array.isArray(chromaPixels) || chromaPixels.every((p) => !p || p[3] === 0)) throw new Error('4K 抠像像素为空：图片未真正绘制');
    return { preview, chroma, normMs: Number(norm), heap, mem, previewPixels, chromaPixels };
  } finally {
    await closeInstance(inst, cdp);
    for (let k = 0; k < 4; k++) { try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(200); } }
  }
}

function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b); const n = sorted.length;
  const q = (p) => sorted[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))];
  const mean = sorted.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const variance = sorted.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, n - 1);
  const p50 = q(0.5); const p95 = q(0.95);
  return { min: round2(sorted[0]), p50: round2(p50), p95: round2(p95), max: round2(sorted[n - 1]), n, stdev: round2(Math.sqrt(variance)), spreadP95OverP50: p50 > 0 ? round2(p95 / p50) : null };
}

async function measure() {
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
  fs.mkdirSync(TEMP_ROOT, { recursive: true });
  const fixtureDir = path.join(TEMP_ROOT, 'fixtures');
  progress('生成确定性性能 fixture...');
  const fx = buildFixtures(fixtureDir);
  progress('fixturesHash=' + fx.fixturesHash);
  const build = buildInfo();
  progress('buildHash=' + build.hash + ' files=' + build.files.join(','));
  // 1 次预热 + 10 次冷启动（每次新 userData）
  let warm = null; let lastErr = null;
  for (let attempt = 0; attempt < 2 && !warm; attempt++) {
    try { warm = await oneStartup(0, path.join(TEMP_ROOT, 'w-' + attempt)); } catch (e) { lastErr = e; await sleep(500); }
  }
  if (!warm) throw new Error('启动预热失败：' + String(lastErr && lastErr.message));
  progress('启动预热 shell=' + warm.shellMs + 'ms raf=' + warm.rafMs + 'ms');
  const startup = { shell: [], raf: [] };
  for (let i = 1; i <= STARTUP_MEASURED; i++) {
    let rec = null; let err = null;
    for (let attempt = 0; attempt < 2 && !rec; attempt++) {
      try { rec = await oneStartup(i, path.join(TEMP_ROOT, 'm-' + attempt)); } catch (e) { err = e; await sleep(400); }
    }
    if (!rec) throw new Error('冷启动第 ' + i + ' 次失败：' + String(err && err.message));
    startup.shell.push(rec.shellMs); startup.raf.push(rec.rafMs);
    progress('startup ' + i + '/' + STARTUP_MEASURED + ' shell=' + rec.shellMs + ' raf=' + rec.rafMs);
  }
  progress('开始渲染采样（1080p 4 轨预览 / 4K 单帧抠像）...');
  const render = await renderSession(fx, TEMP_ROOT);
  const previewSubmit = render.preview.map((v) => round2(v[0]));
  const previewPresented = render.preview.map((v) => round2(v[1]));
  const chromaSubmit = render.chroma.map((v) => round2(v[0]));
  const chromaPresented = render.chroma.map((v) => round2(v[1]));
  const samples = {
    startupShellMs: startup.shell,
    startupRafMs: startup.raf,
    preview1080p4TrackSubmitMs: previewSubmit,
    preview1080p4TrackPresentedMs: previewPresented,
    chroma4kSubmitMs: chromaSubmit,
    chroma4kPresentedMs: chromaPresented,
  };
  const metrics = {};
  for (const k of Object.keys(samples)) metrics[k] = stats(samples[k]);
  const memory = {
    mainWorkingSetMB: render.mem.mainWorkingSetMB !== undefined ? render.mem.mainWorkingSetMB : null,
    totalProcessWorkingSetMB: render.mem.totalProcessWorkingSetMB !== undefined ? render.mem.totalProcessWorkingSetMB : null,
    processCount: render.mem.processCount !== undefined ? render.mem.processCount : null,
    rendererJsHeapMB: render.heap ? render.heap.usedMB : null,
    rendererJsHeapTotalMB: render.heap ? render.heap.totalMB : null,
    note: render.mem.error ? render.mem.error : '仅报告；WorkingSet 为 PowerShell 对 bench Electron 根进程及其子进程快照，renderer JS heap 为 performance.memory（GC 时序相关，仅参考）。',
  };
  const env = envFingerprint(warm.ua);
  return { samples, metrics, memory, normMs: round2(render.normMs), env, build, fixturesHash: fx.fixturesHash, sanity: { previewPixels: render.previewPixels, chromaPixels: render.chromaPixels } };
}

const METHODOLOGY = {
  startupShellMs: 'spawn→CDP 轮询可见 .p1-shell 的墙钟（含 target 发现与 WebSocket 连接）；1 次预热不计，10 次冷启动各用全新临时 userData；gate 用 p50。',
  startupRafMs: 'spawn→.p1-shell 出现后首个 requestAnimationFrame 回调完成；gate 用 p50。',
  preview1080p4TrackPresentedMs: '4×1920×1080 图片源各 1 轨；暂停 Viewer RAF 后 compositor.renderFull(project,0,false,false)；预热 2 + 30 采样；每样本 = renderFull 提交 → 两次 rAF 呈现栅栏；gate 用 p95（nearest-rank）。',
  preview1080p4TrackSubmitMs: '同上，仅 renderFull 调用返回到提交完成；仅报告，不进 gate。',
  chroma4kPresentedMs: '1×3840×2160 绿幕图片源 + chromaKey.enabled；compositor.renderFull(project,0,true,false)（导出路径）；预热 2 + 30 采样；同 presented 口径；gate 用 p95。仅宣称单帧合成。',
  chroma4kSubmitMs: '同上，仅 renderFull 调用返回；仅报告，不进 gate。',
  percentile: 'nearest-rank：p 分位取排序后索引 ceil(p*n)-1（0 基）。',
  normalizeProjectMs: '通过 store.setProject 连续应用同一 1080p 工程 1000 次的墙钟（含 normalize 与状态应用）；仅报告。',
  limits: '开发 runtime（非安装包）、当前机器、图片轨不代表视频解码；rAF 栅栏不等于 GPU 像素读回完成；内存默认只报告。',
};

async function main() {
  const dirtyBefore = gitDirty();
  if (WRITE && dirtyBefore.length > 0) {
    throw new Error('--write-baseline 要求在干净工作区（HEAD 提交）生成；当前有 ' + dirtyBefore.length + ' 项改动，请先提交。');
  }
  const head = gitHead();
  const scriptHash = sha256(fs.readFileSync(fileURLToPath(import.meta.url)));
  progress('mode=' + (GATE ? 'gate' : WRITE ? 'write-baseline' : 'report') + ' head=' + head + ' scriptHash=' + scriptHash);
  const measured = await measure();
  const rawReport = {
    reportVersion: 1,
    generatedAt: new Date().toISOString(),
    head,
    dirty: dirtyBefore.length > 0,
    buildHash: measured.build.hash,
    buildFiles: measured.build.files,
    envFingerprint: measured.env,
    scriptHash,
    fixturesHash: measured.fixturesHash,
    methodology: METHODOLOGY,
    samples: measured.samples,
    metrics: measured.metrics,
    rawSamplesSha256: sha256(stableStringify(measured.samples)),
    memory: measured.memory,
    normalizeProjectMs: measured.normMs,
    normalizeProjectIterations: 1000,
    sanity: measured.sanity,
  };
  if (GATE) {
    if (!fs.existsSync(BUDGET_PATH)) throw new Error('缺少预算 fixture: ' + path.relative(ROOT, BUDGET_PATH));
    if (!fs.existsSync(BASELINE_PATH)) throw new Error('缺少参考基线: ' + path.relative(ROOT, BASELINE_PATH));
    const budget = readJson(BUDGET_PATH);
    const baseline = readJson(BASELINE_PATH);
    const baselineSha = sha256(fs.readFileSync(BASELINE_PATH));
    const candidate = { ...rawReport, baselineUsed: { baselineSha256: baselineSha }, thresholdsVersion: budget.budgetVersion, thresholdsApproval: budget.approval };
    const gate = evaluatePerfGate({
      budget, baseline, candidate,
      scriptHash, fixturesHash: measured.fixturesHash,
      baselineAncestor: isAncestor(baseline.baseCommit),
      dirty: dirtyBefore.length > 0,
      baselineSha256: baselineSha,
    });
    candidate.gate = gate;
    progress('gate status=' + gate.status + ' ok=' + gate.ok);
    console.log('P3B_BENCH_GATE ' + JSON.stringify({ gate, head, buildHash: rawReport.buildHash, baselineSha256: baselineSha, metrics: rawReport.metrics, memory: rawReport.memory, normalizeProjectMs: rawReport.normalizeProjectMs }));
    console.log(gate.ok ? 'P3B_BENCH_PASS' : 'P3B_BENCH_BLOCK_RELEASE');
    return gate.ok ? 0 : 2;
  }
  if (WRITE) {
    if (!fs.existsSync(BUDGET_PATH)) throw new Error('缺少预算 fixture（阈值需先落盘，最终会按实测校准）: ' + path.relative(ROOT, BUDGET_PATH));
    const budget = readJson(BUDGET_PATH);
    const baseline = {
      baselineVersion: 1,
      generatedAt: rawReport.generatedAt,
      baseCommit: head,
      buildHash: rawReport.buildHash,
      envFingerprint: rawReport.envFingerprint,
      scriptHash,
      fixturesHash: measured.fixturesHash,
      dirty: false,
      generatedClean: true,
      samples: measured.samples,
      metrics: measured.metrics,
      rawSamplesSha256: rawReport.rawSamplesSha256,
      memory: measured.memory,
      normalizeProjectMs: measured.normMs,
    };
    fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n');
    const baselineSha = sha256(fs.readFileSync(BASELINE_PATH));
    const report = { ...rawReport, thresholdsVersion: budget.budgetVersion, thresholdsApproval: budget.approval, baselineUsed: { baselineSha256: baselineSha }, gate: { ok: null, blocked: null, status: 'baseline-written', reasons: [], metrics: [] } };
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + '\n');
    console.log('P3B_BENCH_BASELINE_WRITTEN ' + JSON.stringify({ baseCommit: head, buildHash: rawReport.buildHash, baselineSha256: baselineSha, metrics: measured.metrics }));
    return 0;
  }
  // 普通报告模式：若预算/基线存在则计算门禁并写入报告（归档用）。
  let gate = { ok: null, blocked: null, status: 'no-baseline', reasons: [], metrics: [] };
  let baselineUsed = null;
  if (fs.existsSync(BUDGET_PATH) && fs.existsSync(BASELINE_PATH)) {
    const budget = readJson(BUDGET_PATH);
    const baseline = readJson(BASELINE_PATH);
    const baselineSha = sha256(fs.readFileSync(BASELINE_PATH));
    const candidate = { ...rawReport, baselineUsed: { baselineSha256: baselineSha }, thresholdsVersion: budget.budgetVersion, thresholdsApproval: budget.approval };
    gate = evaluatePerfGate({ budget, baseline, candidate, scriptHash, fixturesHash: measured.fixturesHash, baselineAncestor: isAncestor(baseline.baseCommit), dirty: dirtyBefore.length > 0, baselineSha256: baselineSha });
    baselineUsed = { path: 'demo/tools/fixtures/p3b-perf-baseline.json', baselineSha256: baselineSha, baseCommit: baseline.baseCommit };
  }
  const report = { ...rawReport, thresholdsVersion: fs.existsSync(BUDGET_PATH) ? readJson(BUDGET_PATH).budgetVersion : null, thresholdsApproval: fs.existsSync(BUDGET_PATH) ? readJson(BUDGET_PATH).approval : null, baselineUsed, gate };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + '\n');
  console.log('P3B_BENCH_REPORT ' + JSON.stringify({ head, buildHash: rawReport.buildHash, envFingerprint: rawReport.envFingerprint, scriptHash, fixturesHash: measured.fixturesHash, metrics: measured.metrics, memory: measured.memory, normalizeProjectMs: measured.normMs, gate: { ok: gate.ok, blocked: gate.blocked, status: gate.status, reasons: gate.reasons }, report: 'demo/tools/out/p3b-bench-report.json' }));
  return 0;
}

let exitCode = 1;
try { exitCode = await main(); }
catch (e) { console.error('P3B_BENCH_ERROR ' + String((e && e.stack) || e)); exitCode = 1; }
finally { try { fs.rmSync(TEMP_ROOT, { recursive: true, force: true }); } catch {} }
process.exit(exitCode);
