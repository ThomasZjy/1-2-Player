// T10 启动性能基准：spawn → 可交互首屏的墙钟时间 + 主/渲染进程阶段埋点 + 资源体积。
// 用法：node demo/tools/t10-bench.mjs <label> [runs=6]；第 1 次为冷启动预热，不计入汇总。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const OUT = process.env.T10_OUT || path.join(ROOT, 'demo/tools/out');
const EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const LABEL = process.argv[2] || 'baseline';
const RUNS = Math.max(2, Number(process.argv[3] || 6));
const userData = path.join(OUT, 't10-userdata');
const LOGFILE = path.join(OUT, 't10-bench-progress.log');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
log('=== bench ' + LABEL + ' runs=' + RUNS + ' ===');
fs.rmSync(userData, { recursive: true, force: true }); fs.mkdirSync(userData, { recursive: true });
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
const errorLog = path.join(userData, 'logs/error.log');
const OPS = ['main.boot','main.didFinishLoad','main.readyToShow','renderer.moduleEval','renderer.mount','renderer.firstPaint','renderer.settingsApplied','renderer.sessionChecked','renderer.sessionRestored'];
function killAll() { try { spawnSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore', timeout: 8000 }); } catch {} }
const round = (x) => Math.round(x * 10) / 10;
async function oneRun(i) {
  const port = 9410 + i;
  const used = { ...process.env, PT_USER_DATA: userData, PT_APP_ROOT: ROOT }; delete used.ELECTRON_RUN_AS_NODE;
  const before = fs.existsSync(errorLog) ? fs.statSync(errorLog).size : 0;
  const t0 = process.hrtime.bigint(); const now = () => Number(process.hrtime.bigint() - t0) / 1e6;
  const child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + port, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env: used, stdio: 'ignore', detached: false });
  let page = null; let tTarget = null; let tWs = null; let tShell = null; let tRaf = null; let ws = null; let seq = 0; const pending = new Map(); const problems = [];
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    try { const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json(); page = list.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) { tTarget = now(); break; } } catch {}
    await sleep(12);
  }
  if (!page) { try { child.kill(); } catch {} killAll(); throw new Error('no page target run ' + i); }
  try {
    ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); }); tWs = now();
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); clearTimeout(p.timer); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
    const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 15000); pending.set(id, { resolve: res, reject: rej, timer }); ws.send(JSON.stringify({ id, method, params })); });
    await send('Runtime.enable');
    const READY = "(()=>{const sh=!!document.querySelector('.p1-shell');const api=!!(window.__p1Test&&window.__p1Test.store&&window.__p1Test.compositor);return {sh:sh,api:api,rs:document.readyState,now:Math.round(performance.now())}})()";
    let readyInfo = null;
    while (now() < 25000) { const r = await send('Runtime.evaluate', { expression: READY, returnByValue: true }); const v = r.result && r.result.value; if (v && v.sh && v.api) { tShell = now(); readyInfo = v; break; } await sleep(8); }
    if (!tShell) throw new Error('shell not ready run ' + i);
    const raf = await send('Runtime.evaluate', { expression: "new Promise(function(res){let n=0;function f(){if(++n>=2){res({ms:Math.round(performance.now()),rs:document.readyState});}else{requestAnimationFrame(f);}}requestAnimationFrame(f);})", awaitPromise: true, returnByValue: true }); tRaf = now();
    // 等 App 的 settings/session 首轮异步与日志 IPC 落盘。
    await sleep(650);
    const perf = await send('Runtime.evaluate', { expression: "(()=>{const n=performance.getEntriesByType('navigation')[0]||{};const p=performance.getEntriesByType('paint').map(function(x){return {name:x.name,t:Math.round(x.startTime)}});const res=performance.getEntriesByType('resource').map(function(r){return {name:r.name.split('/').pop(),duration:Math.round(r.duration),transfer:r.transferSize,decoded:r.decodedBodySize}});return {nav:{dcl:Math.round(n.domContentLoadedEventEnd||0),load:Math.round(n.loadEventEnd||0),responseEnd:Math.round(n.responseEnd||0),domInteractive:Math.round(n.domInteractive||0)},paint:p,res:res};})()", returnByValue: true });
    const interactive = await send('Runtime.evaluate', { expression: "new Promise(function(res){requestAnimationFrame(function(){requestAnimationFrame(function(){res({ruler:!!document.querySelector('.ruler'),clips:document.querySelectorAll('.timeline-clip').length,now:Math.round(performance.now())});});});})", awaitPromise: true, returnByValue: true });
    try { ws.send(JSON.stringify({ id: ++seq, method: 'Browser.close', params: {} })); } catch {}
    await Promise.race([new Promise((res) => child.once('exit', res)), sleep(4000)]);
    const rec = { run: i, warm: i === 0, port, wallTargetMs: round(tTarget), wallWsMs: round(tWs), wallShellMs: round(tShell), wallRafMs: round(tRaf), readyInfo, raf: raf.result && raf.result.value, perf: perf.result && perf.result.value, interactive: interactive.result && interactive.result.value };
    try { child.kill(); } catch {}
    await sleep(120); killAll(); await sleep(300);
    const after = fs.existsSync(errorLog) ? fs.statSync(errorLog).size : 0; let chunk = '';
    if (after > before) { const fd = fs.openSync(errorLog, 'r'); const buf = Buffer.alloc(after - before); fs.readSync(fd, buf, 0, buf.length, before); fs.closeSync(fd); chunk = buf.toString('utf8'); }
    const entries = []; for (const line of chunk.split(/\r?\n/)) { const t = line.trim(); if (!t.startsWith('{')) continue; try { entries.push(JSON.parse(t)); } catch {} }
    const marks = {}; for (const e of entries) { const op = e.operation || e.op; if (op && OPS.includes(op)) marks[op] = { t: e.time || null, ms: e.ms !== undefined ? e.ms : (e.data && e.data.ms !== undefined ? e.data.ms : null) }; }
    rec.marks = marks; rec.logOperations = entries.map((e) => e.operation).filter(Boolean);
    if (i > 0) { const parts = [round(tTarget), round(tWs), round(tShell), round(tRaf)]; log('run ' + i + ' target/ws/shell/raf ms = ' + parts.join('/') + ' | ' + JSON.stringify(Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, v.ms])))); }
    return rec;
  } finally { try { ws && ws.close(); } catch {} try { if (child.exitCode === null) child.kill(); } catch {} }
}
const runs = [];
for (let i = 0; i < RUNS; i++) { try { runs.push(await oneRun(i)); } catch (e) { log('ERR run ' + i + ': ' + String(e)); runs.push({ run: i, warm: i === 0, error: String(e) }); killAll(); await sleep(600); } }
killAll();
const median = (a) => { const b = a.filter((x) => typeof x === 'number' && isFinite(x)).sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : Math.round((b[b.length / 2 - 1] + b[b.length / 2]) / 2 * 10) / 10) : null; };
const measured = runs.filter((r) => !r.warm && !r.error);
const pick = (fn) => measured.map(fn);
const med = (fn) => median(pick(fn));
const summary = { label: LABEL, runs: RUNS, measured: measured.length, medians: { wallShellMs: med((r) => r.wallShellMs), wallRafMs: med((r) => r.wallRafMs), wallTargetMs: med((r) => r.wallTargetMs), domContentLoadedMs: med((r) => r.perf && r.perf.nav.dcl), loadEventMs: med((r) => r.perf && r.perf.nav.load), mainReadyToShowMs: med((r) => r.marks['main.readyToShow'] && r.marks['main.readyToShow'].ms), mainDidFinishLoadMs: med((r) => r.marks['main.didFinishLoad'] && r.marks['main.didFinishLoad'].ms), rendererModuleEvalMs: med((r) => r.marks['renderer.moduleEval'] && r.marks['renderer.moduleEval'].ms), rendererMountMs: med((r) => r.marks['renderer.mount'] && r.marks['renderer.mount'].ms), rendererFirstPaintMs: med((r) => r.marks['renderer.firstPaint'] && r.marks['renderer.firstPaint'].ms), rendererSettingsAppliedMs: med((r) => r.marks['renderer.settingsApplied'] && r.marks['renderer.settingsApplied'].ms), rendererSessionCheckedMs: med((r) => r.marks['renderer.sessionChecked'] && r.marks['renderer.sessionChecked'].ms) }, resources: (measured[measured.length - 1] && measured[measured.length - 1].perf && measured[measured.length - 1].perf.res) || [] };
const outFile = path.join(OUT, 't10-bench-' + LABEL + '.json'); fs.writeFileSync(outFile, JSON.stringify({ summary, runs }, null, 2));
log('SUMMARY ' + JSON.stringify(summary.medians));
console.log(JSON.stringify(summary.medians));
console.log('resources: ' + summary.resources.map((r) => r.name + ' ' + (r.decoded || r.transfer || 0)).join(', '));
console.log('written ' + outFile);
