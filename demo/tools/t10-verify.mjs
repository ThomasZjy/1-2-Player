// T10 验证：懒加载后启动、设置/导出/队列/转码窗口、FBX 懒加载与 FBX 导出路径、启动计时日志。
// 用法：node demo/tools/t10-verify.mjs；输出 demo/tools/out/t10-*.png 与 t10-verify-result.json。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const OUT = process.env.T10_OUT || path.join(ROOT, 'demo/tools/out');
const PORT = Number(process.env.PT_E2E_PORT || 9420), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const userData = path.join(OUT, 't10-verify-userdata');
const LOGFILE = path.join(OUT, 't10-verify-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], shots = [], problems = [], steps = {}; const results = { checks, shots, problems, steps, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name); };
for (const d of [userData, path.join(OUT, 't10-export')]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(userData, { recursive: true }); fs.mkdirSync(path.join(OUT, 't10-export'), { recursive: true });
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
let child = null; let main = null;
function killAll() { try { spawnSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore', timeout: 8000 }); } catch {} }
function raiseApp() { try { spawnSync('powershell', ['-NoProfile', '-STA', '-Command', "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32]::SetWindowPos($p.MainWindowHandle,[IntPtr](-1),10,10,1300,840,0x0040) | Out-Null }"], { encoding: 'utf8', timeout: 8000 }); } catch {} }
async function attach(wsUrl) {
  const ws = new WebSocket(wsUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log:' + m.params.entry.text.slice(0, 300)); });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 30000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name, outDir = OUT) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(outDir, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, close: () => { try { ws.close(); } catch {} } };
}
async function connectMain(timeout = 20000) { let page = null; const t = Date.now(); while (Date.now() - t < timeout) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find((x) => x.type === 'page' && /index\.html(\?|$)/.test(x.url)); if (page) break; } catch {} await sleep(100); } if (!page) throw new Error('no main page'); return attach(page.webSocketDebuggerUrl); }
async function waitFor(fn, label, timeout = 15000) { const t = Date.now(); let last = null; while (Date.now() - t < timeout) { try { last = await fn(); if (last) return last; } catch (e) { last = String(e); } await sleep(150); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
const clickByText = (sel, text) => `(()=>{const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.trim()===${JSON.stringify(text)}); if(!b) return false; b.click(); return true;})()`;
async function boot() {
  const env = { ...process.env, PT_USER_DATA: userData, PT_APP_ROOT: ROOT }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore' });
  main = await connectMain(); await waitFor(() => main.ev("(()=>!!(document.querySelector('.p1-shell')&&window.__p1Test&&window.__p1Test.store&&window.__p1Test.compositor))()"), 'app ready');
  raiseApp(); await sleep(900);
}
try {
  await boot();
  check('startup-shell', true);
  steps.startup = await main.ev("(()=>({fbxLayers:document.querySelectorAll('.fbx-layer').length,cols:document.querySelectorAll('.viewport-cell').length,shell:!!document.querySelector('.p1-shell'),theme:document.documentElement.dataset.theme||''}))()");
  check('startup-without-fbx-layer', steps.startup.fbxLayers === 0, steps.startup);
  await main.shot('t10-startup');
  // 1) 设置弹窗（懒加载）
  await main.ev("window.__p1Test.openSettings('edit')");
  await waitFor(() => main.ev("!!document.querySelector('.settings-modal')"), 'settings modal');
  await sleep(350); await main.shot('t10-settings-lazy');
  const closed1 = await main.ev(clickByText('.settings-modal button', '关闭')); await sleep(350);
  check('settings-dialog-lazy', closed1 && !(await main.ev("!!document.querySelector('.settings-modal')")));
  // 2) 导出弹窗（懒加载）
  await main.ev("window.__p1Test.openExport()");
  await waitFor(() => main.ev("!!document.querySelector('.export-modal')"), 'export modal');
  await sleep(450); await main.shot('t10-export-lazy');
  const closed2 = await main.ev(clickByText('.export-modal button', '关闭')); await sleep(350);
  check('export-dialog-lazy', closed2 && !(await main.ev("!!document.querySelector('.export-modal')")));
  // 3) 审片队列
  const openedQueue = await main.ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.title||'').includes('素材库与待播')); if(!b) return false; b.click(); return true;})()");
  if (openedQueue) { await waitFor(() => main.ev("!!document.querySelector('.queue-modal')"), 'queue modal'); await sleep(350); await main.shot('t10-queue-lazy'); await main.ev("(()=>{const b=[...document.querySelectorAll('.queue-tabs button')].find(x=>x.textContent.trim()==='待播序列'); if(!b) return false; b.click(); return true;})()"); await sleep(350); await main.shot('t10-queue-lazy'); const qc = await main.ev("(()=>{const b=document.querySelector('.queue-modal .modal-header > .mini-btn'); if(!b) return false; b.click(); return true;})()"); await sleep(350); check('queue-dialog-lazy', qc && !(await main.ev("!!document.querySelector('.queue-modal')"))); } else check('queue-dialog-lazy', false, 'queue button not found');
  // 4) 独立转码窗口（懒加载工具窗 chunk）
  await main.ev("window.api.p1.openTranscoder()");
  let tpage = null; for (let i = 0; i < 60; i++) { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); tpage = l.find((x) => x.type === 'page' && /transcode=1/.test(x.url)); if (tpage) break; } catch {} await sleep(200); }
  check('transcoder-window-opens', !!tpage, tpage && tpage.url);
  if (tpage) { const tr = await attach(tpage.webSocketDebuggerUrl); await waitFor(() => tr.ev("document.body.innerText.includes('图片格式')||document.body.innerText.includes('格式转换')"), 'transcoder content', 12000); await sleep(500); const text = await tr.ev("document.body.innerText.slice(0,240)"); steps.transcoderText = text; await tr.shot('t10-transcoder-lazy'); check('transcoder-content-loaded', /图片|格式/.test(text), text.slice(0, 80)); tr.close(); }
  // 5) FBX 懒加载：导入 Samba Dancing.fbx，应动态加载 fbx/FbxLayer/three 并在真实 DOM 出现 fbx-layer。
  const fbxPath = path.join(ROOT, 'demo/fbx/Samba Dancing.fbx');
  const t0 = Date.now(); await main.ev('window.__p1Test.importFbx(' + JSON.stringify(fbxPath) + ')'); steps.fbxImportMs = Date.now() - t0;
  const fbxState = await waitFor(() => main.ev("(()=>{const st=window.__p1Test.store.getState(); const clips=st.project.tracks.flatMap(t=>t.clips); const f=clips.filter(c=>c.type==='fbx'); const d=document.querySelector('.fbx-layer'); return f.length?{ok:true,fbxClips:f.length,source:st.project.sources.filter(s=>s.type==='fbx').length,dom:!!d,canvases:d?d.querySelectorAll('canvas').length:0,busy:document.body.innerText.includes('正在解析 FBX')}:null;})()"), 'fbx imported', 30000);
  steps.fbxClip = fbxState;
  let fbxDom = null; try { fbxDom = await waitFor(() => main.ev("(()=>{const d=document.querySelector('.fbx-layer'); return d?{dom:true,canvases:d.querySelectorAll('canvas').length,visible:getComputedStyle(d).display}:null;})()"), 'fbx-layer dom', 12000); } catch (e) { steps.fbxDomError = String(e).slice(0, 300); }
  steps.fbx = Object.assign({}, fbxState, fbxDom || {}); check('fbx-import-and-lazy-layer', fbxState.ok && fbxState.fbxClips > 0 && fbxState.source > 0 && !!fbxDom && fbxDom.dom && fbxDom.canvases >= 1, steps.fbx);
  await sleep(1200); await main.shot('t10-fbx-lazy');
  // 6) FBX 导出：走 compositor.drawFbx → 动态加载 fbxExport；导 2 帧 PNG 验证成功。
  const expDir = path.join(OUT, 't10-export', 'fbx-png'); fs.rmSync(expDir, { recursive: true, force: true }); fs.mkdirSync(expDir, { recursive: true });
  let expResult = null; try { expResult = await main.ev('window.__p1Test.export(' + JSON.stringify(expDir) + ',"png",0,2,"maya")'); } catch (e) { steps.fbxExportError = String(e).slice(0, 500); }
  const files = fs.existsSync(expDir) ? fs.readdirSync(expDir) : []; steps.fbxExport = expResult ? { ok: expResult.ok, outputPath: expResult.outputPath, frames: expResult.frames } : null; steps.fbxExportFiles = files;
  check('fbx-export-lazy-renderer', files.length === 2 && files.every((f) => /\.png$/.test(f)), { files, expResult: steps.fbxExport, error: steps.fbxExportError || null });
  // 7) 启动计时日志：读本次 userData 日志，确认 main/renderer 埋点落盘。
  await sleep(2200);
  const errorLog = path.join(userData, 'logs/error.log'); const entries = fs.existsSync(errorLog) ? fs.readFileSync(errorLog, 'utf8').split(/\r?\n/).filter((l) => l.trim().startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
  const ops = entries.map((e) => e.operation).filter(Boolean); steps.logOps = Array.from(new Set(ops)); steps.cacheCleanup = entries.find((e) => e.operation === 'main.cacheCleanup') || null; steps.marks = entries.filter((e) => /^renderer\.|^main\./.test(e.operation || '')).map((e) => ({ op: e.operation, ms: e.ms, hasRecovery: e.hasRecovery }));
  check('startup-timing-logs', ['main.readyToShow', 'renderer.moduleEval', 'renderer.mount', 'renderer.firstPaint', 'renderer.settingsApplied', 'renderer.sessionChecked'].every((o) => steps.logOps.includes(o)), steps.logOps);
  check('deferred-cache-cleanup-logged', !!steps.cacheCleanup, steps.cacheCleanup);
  // 8) 回归：打开转码窗口/FBX 后主界面仍可用（效果面板可打开）
  await main.ev("(()=>{const b=[...document.querySelectorAll('.inspector-tabs button')].find(x=>x.textContent.trim()==='效果'); if(b) b.click(); return true;})()"); await sleep(500);
  const uiOk = await main.ev("(()=>({effects:!!document.querySelector('.effects-panel'),trackHeaders:document.querySelectorAll('.track-header').length,clips:document.querySelectorAll('.timeline-clip').length}))()"); steps.finalUi = uiOk; check('main-ui-usable-after-lazy', uiOk.effects && uiOk.clips > 0, uiOk);
  await main.shot('t10-fbx-effects');
  try { await main.send('Browser.close'); } catch {} await sleep(1200);
} catch (e) { results.fatal = String(e && e.stack ? e.stack : e).slice(0, 1500); log('FATAL ' + results.fatal); try { if (main) await main.shot('t10-failure'); } catch {} }
finally { try { if (main) main.close(); } catch {} try { if (child) child.kill(); } catch {} await sleep(500); killAll(); }
results.summary = { checks: checks.length, failed: checks.filter((c) => !c.pass).length, problems: problems.length };
fs.writeFileSync(path.join(OUT, 't10-verify-result.json'), JSON.stringify(results, null, 2));
log('SUMMARY ' + JSON.stringify(results.summary)); console.log(JSON.stringify(results.summary));
process.exit(results.fatal || results.summary.failed ? 1 : 0);
