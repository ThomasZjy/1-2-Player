// T7 验证：导出序列帧落盘（素材名.0001 / 无自动子目录 / 无 CSV / 直接目录 / 子文件夹 / 旧命名 / 冲突阻止 / CSV 可选）。
// 用法：node demo/tools/t7-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9388), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T7_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't7-userdata');
const EXPORT_ROOT = path.join(OUT, 't7-export');
const LOGFILE = path.join(OUT, 't7-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = []; const problems = []; const results = { steps: {}, problems, shots };
const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
for (const d of [userData, EXPORT_ROOT]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
for (const c of ['case1', 'case2', 'case3', 'case4', 'case5', 'case-exr']) fs.mkdirSync(path.join(EXPORT_ROOT, c), { recursive: true });
// —— 种子工程：素材名 shot_010（不是工程名），6 帧 images clip ——
const seqDir = path.join(ROOT, 'testdata/seqA');
const assetNames = ['A0001.png', 'A0002.png', 'A0003.png', 'A0004.png', 'A0005.png', 'A0006.png'];
const assets = assetNames.map((name, i) => { const f = path.join(seqDir, name); const u = 'file:///' + f; return { id: 'img-' + (i + 1), frameNumber: i + 1, name: 'shot_010_' + String(i + 1).padStart(4, '0') + '.png', ext: 'png', path: f, url: u, thumbUrl: u, width: 640, height: 360, size: fs.statSync(f).size }; });
const holds = Object.fromEntries(assets.map((a) => [a.id, 1]));
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const project = { version: 1, name: 'T7 序列导出自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'shot_010', prefix: 'shot_010_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-img', name: 'shot_010', type: 'images', sourceId: 'src-img', start: 0, duration: 6, inFrame: 1, outFrame: 6, holds }] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
// 旧设置值 numbered：验证读取后归一为 maya。
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' }, export: { pngNaming: 'numbered' } }, null, 2));
let child = null;
function launch() {
  const env = { ...process.env, PT_USER_DATA: userData, PT_APP_ROOT: ROOT }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore', detached: false });
}
async function connect() {
  let page = null;
  for (let i = 0; i < 100; i++) { await sleep(350); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) break; } catch {} }
  if (!page) throw new Error('no main page at ' + PORT);
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log:' + m.params.entry.text.slice(0, 300)); });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 30000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { log('EV ' + x.replace(/\s+/g, ' ').slice(0, 120)); const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, page };
}
const q = JSON.stringify;
const setSelect = (sel, val) => `(()=>{const s=document.querySelector(${q(sel)});if(!s)return 'missing';const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(s,${q(String(val))});s.dispatchEvent(new Event('change',{bubbles:true}));return s.value})()`;
const setText = (sel, val) => `(()=>{const i=document.querySelector(${q(sel)});if(!i)return false;const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(i,${q(String(val))});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`;
const readPreview = `(()=>{const p=document.querySelector('[data-seq-preview]');const c=document.querySelector('[data-seq-conflict]');const e=document.querySelector('[data-seq-preview-error]');const b=document.querySelector('.export-modal .primary-btn');const s=(x)=>x?x.textContent.trim():'';return {preview:s(p),conflict:s(c),error:s(e),naming:document.querySelector('[data-seq-naming]')?.value||null,layout:document.querySelector('[data-seq-layout]')?.value||null,csv:document.querySelector('[data-seq-csv]')?.checked??null,format:document.querySelector('.export-modal select')?.value||null,path:document.querySelector('.export-modal .text-input')?.value||'',primaryDisabled:!!b?.disabled,success:s(document.querySelector('.export-modal .success-line')),err:s(document.querySelector('.export-modal .error-line'))}})()`;
async function waitFor(ev, fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await ev(fn); if (last && (typeof last !== 'object' || last.ok !== false)) return last; } catch (e) { last = { error: String(e) }; } await sleep(220); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
const previewReady = (dir) => `(()=>{const p=document.querySelector('[data-seq-preview]')?.textContent.trim()||'';const err=document.querySelector('[data-seq-preview-error]')?.textContent.trim()||'';return {ok:p.includes(${q(dir)}),preview:p,err}})()`;
const writeReady = (dir) => `(()=>{const s=(document.querySelector('.export-modal .success-line')?.textContent.trim()||'').split(String.fromCharCode(92)).join('/');const e=document.querySelector('.export-modal .error-line')?.textContent.trim()||'';const b=document.querySelector('.export-modal .primary-btn');const busy=!!b&&b.disabled&&/导出中/.test(b.textContent);return {ok:s.includes(${q(norm(dir))})&&!busy,success:s,err:e,busy}})()`;
async function waitPreview(ctx, dir) { return await waitFor(ctx.ev, previewReady(dir), 'preview ' + dir); }
async function waitWrite(ctx, dir) { return await waitFor(ctx.ev, writeReady(dir), 'write ' + dir, 90000); }
function readDir(dir) { return fs.readdirSync(dir).sort().map((name) => { const st = fs.statSync(path.join(dir, name)); return { name, dir: st.isDirectory(), size: st.size }; }); }
function pngInfo(file) { const b = fs.readFileSync(file); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), sig: b.subarray(0, 8).toString('hex') }; }
function parsePreview(preview) { const m = preview.match(/将写入：(.+?) · (\d+) 帧 · (.+?) → (.+?)(?: · |$)/); return m ? { outDir: norm(m[1]), count: Number(m[2]), first: m[3], last: m[4] } : null; }
async function setPath(ctx, value) { await ctx.ev(setText('.export-modal .text-input', value)); await sleep(300); }
async function openExport(ctx) {
  const { ev } = ctx;
  for (let i = 0; i < 30; i++) { const b = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();return true}return false})()`); if (b) break; await sleep(220); }
  await sleep(1800);
  const opened = await ev(`(()=>{const b=document.querySelector('.top-export');if(!b)return false;b.click();return true})()`);
  if (!opened) throw new Error('top-export not found');
  await sleep(700);
}
async function run() {
  log('launch'); launch(); const ctx = await connect(); let { ev, shot } = ctx;
  results.steps.url = ctx.page.url;
  await openExport(ctx);
  log('// 1. 切到 PNG 序列：旧设置 numbered 应迁移为 maya，默认直接目录、无 CSV');
  results.steps.formatSet = await ev(setSelect('.export-modal select', 'png'));
  await sleep(1200);
  await setPath(ctx, path.join(EXPORT_ROOT, 'case1'));
  await waitPreview(ctx, path.join(EXPORT_ROOT, 'case1'));
  await sleep(500);
  results.steps.initialPreview = await ev(readPreview);
  results.steps.settingsAfterLoad = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')).export || null;
  await shot('t7-export-direct-default');
  // 2. 直接输出到所选目录：仅 6 个 Maya 文件名，无子目录、无 CSV
  log('// 2. 直接导出 case1');
  await ev(`(()=>{const b=document.querySelector('.export-modal .primary-btn');if(!b||b.disabled)return false;b.click();return true})()`);
  await waitWrite(ctx, path.join(EXPORT_ROOT, 'case1'));
  await sleep(400);
  results.steps.case1 = { entries: readDir(path.join(EXPORT_ROOT, 'case1')), png: pngInfo(path.join(EXPORT_ROOT, 'case1', 'shot_010.0001.png')), success: (await ev(readPreview)).success };
  await shot('t7-export-done');
  // 3. 勾选 CSV → case2
  log('// 3. CSV 可选 case2');
  await setPath(ctx, path.join(EXPORT_ROOT, 'case2'));
  await ev(`(()=>{const c=document.querySelector('[data-seq-csv]');if(!c)return false;c.click();return true})()`);
  await sleep(500);
  await waitPreview(ctx, path.join(EXPORT_ROOT, 'case2'));
  await waitFor(ev, `(()=>{const p=document.querySelector('[data-seq-preview]')?.textContent||'';return {ok:p.includes('frame_map.csv'),p}})()`, 'csv preview');
  results.steps.case2Before = await ev(readPreview);
  await ev(`(()=>{const b=document.querySelector('.export-modal .primary-btn');if(!b||b.disabled)return false;b.click();return true})()`);
  await waitWrite(ctx, path.join(EXPORT_ROOT, 'case2'));
  await sleep(400);
  const csvBuf = fs.readFileSync(path.join(EXPORT_ROOT, 'case2', 'frame_map.csv'));
  results.steps.case2 = { entries: readDir(path.join(EXPORT_ROOT, 'case2')), csvHexHead: csvBuf.subarray(0, 8).toString('hex'), csvText: csvBuf.toString('utf8') };
  await shot('t7-export-csv-done');
  // 4. 回到已有文件的 case1：冲突必须阻止导出
  log('// 4. 冲突阻止 case1');
  await setPath(ctx, path.join(EXPORT_ROOT, 'case1'));
  await waitFor(ev, `(()=>{const c=document.querySelector('[data-seq-conflict]')?.textContent.trim()||'';return {ok:c.includes('已有 6 个同名文件'),c}})()`, 'conflict');
  results.steps.conflict = await ev(readPreview);
  const beforeStat = fs.statSync(path.join(EXPORT_ROOT, 'case1', 'shot_010.0001.png'));
  const clicked = await ev(`(()=>{const b=document.querySelector('.export-modal .primary-btn');if(!b)return 'missing';const dis=b.disabled;b.click();return {disabled:dis}})()`);
  await sleep(900);
  const afterStat = fs.statSync(path.join(EXPORT_ROOT, 'case1', 'shot_010.0001.png'));
  results.steps.conflictClick = { clicked, entries: readDir(path.join(EXPORT_ROOT, 'case1')), mtimeSame: beforeStat.mtimeMs === afterStat.mtimeMs, sizeSame: beforeStat.size === afterStat.size, successAfterClick: (await ev(readPreview)).success };
  await shot('t7-export-conflict');
  // 5. 子文件夹 + 关闭 CSV
  log('// 5. 子文件夹 case3');
  await setPath(ctx, path.join(EXPORT_ROOT, 'case3'));
  await ev(setSelect('[data-seq-layout]', 'subfolder'));
  await ev(`(()=>{const c=document.querySelector('[data-seq-csv]');if(c&&c.checked)c.click();return c?.checked})()`);
  await waitFor(ev, `(()=>{const p=document.querySelector('[data-seq-preview]')?.textContent.trim()||'';return {ok:p.includes(${q(path.join(EXPORT_ROOT, 'case3'))})&&p.includes('不生成 CSV')&&!p.includes(${q(path.join(EXPORT_ROOT, 'case3') + ' ·')}),p}})()`, 'subfolder preview');
  results.steps.case3Before = await ev(readPreview);
  const parsed3 = parsePreview(results.steps.case3Before.preview);
  results.steps.case3Parsed = parsed3;
  await shot('t7-export-subfolder-preview');
  await ev(`(()=>{const b=document.querySelector('.export-modal .primary-btn');if(!b||b.disabled)return false;b.click();return true})()`);
  await waitWrite(ctx, parsed3 ? parsed3.outDir : path.join(EXPORT_ROOT, 'case3'));
  await sleep(400);
  results.steps.case3 = { rootEntries: readDir(path.join(EXPORT_ROOT, 'case3')), outDir: parsed3?.outDir || null, outEntries: parsed3 ? readDir(parsed3.outDir) : [], success: (await ev(readPreview)).success };
  await shot('t7-export-subfolder-done');
  // 6. 旧版文件名 frame_000001 → case4
  log('// 6. legacy 命名 case4');
  await setPath(ctx, path.join(EXPORT_ROOT, 'case4'));
  await ev(setSelect('[data-seq-naming]', 'legacy'));
  await ev(setSelect('[data-seq-layout]', 'direct'));
  await waitFor(ev, `(()=>{const p=document.querySelector('[data-seq-preview]')?.textContent||'';return {ok:p.includes('frame_000001.png → frame_000006.png')&&p.includes(${q(path.join(EXPORT_ROOT, 'case4'))}),p}})()`, 'legacy preview');
  results.steps.case4Before = await ev(readPreview);
  await ev(`(()=>{const b=document.querySelector('.export-modal .primary-btn');if(!b||b.disabled)return false;b.click();return true})()`);
  await waitWrite(ctx, path.join(EXPORT_ROOT, 'case4'));
  await sleep(350);
  results.steps.case4 = { entries: readDir(path.join(EXPORT_ROOT, 'case4')) };
  await shot('t7-export-legacy-done');
  // 7. 保留原图名 → case5
  log('// 7. original 命名 case5');
  await setPath(ctx, path.join(EXPORT_ROOT, 'case5'));
  await ev(setSelect('[data-seq-naming]', 'original'));
  await waitFor(ev, `(()=>{const p=document.querySelector('[data-seq-preview]')?.textContent||'';return {ok:p.includes('shot_010_0001.png → shot_010_0006.png')&&p.includes(${q(path.join(EXPORT_ROOT, 'case5'))}),p}})()`, 'original preview');
  results.steps.case5Before = await ev(readPreview);
  await ev(`(()=>{const b=document.querySelector('.export-modal .primary-btn');if(!b||b.disabled)return false;b.click();return true})()`);
  await waitWrite(ctx, path.join(EXPORT_ROOT, 'case5'));
  await sleep(350);
  results.steps.case5 = { entries: readDir(path.join(EXPORT_ROOT, 'case5')) };
  await shot('t7-export-original-done');
  // 8. EXR 序列（Maya 命名）→ case-exr
  log('// 8. EXR 序列 case-exr');
  await setPath(ctx, path.join(EXPORT_ROOT, 'case-exr'));
  await ev(setSelect('.export-modal select', 'exr'));
  await sleep(1200);
  await setPath(ctx, path.join(EXPORT_ROOT, 'case-exr'));
  await ev(setSelect('[data-seq-naming]', 'maya'));
  await waitFor(ev, `(()=>{const p=document.querySelector('[data-seq-preview]')?.textContent||'';return {ok:p.includes('shot_010.0001.exr → shot_010.0006.exr')&&p.includes(${q(path.join(EXPORT_ROOT, 'case-exr'))}),p}})()`, 'exr preview', 25000);
  results.steps.caseExrBefore = await ev(readPreview);
  await shot('t7-export-exr-preview');
  await ev(`(()=>{const b=document.querySelector('.export-modal .primary-btn');if(!b||b.disabled)return false;b.click();return true})()`);
  await waitWrite(ctx, path.join(EXPORT_ROOT, 'case-exr'));
  await sleep(400);
  results.steps.caseExr = { entries: readDir(path.join(EXPORT_ROOT, 'case-exr')) };
  try { await shot('t7-export-exr-done'); } catch {}
  results.steps.finalSettings = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')).export || null;
  results.steps.mainProblems = problems.slice();
  try { await ctx.send('Browser.close'); } catch {}
}
try { await run(); } catch (err) { results.fatal = String(err?.stack || err); results.problems = problems.slice(); log('FATAL ' + results.fatal); }
await sleep(1200); try { if (child && !child.killed) child.kill(); } catch {}
await sleep(500);
try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {}
fs.writeFileSync(path.join(OUT, 't7-verify-result.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
if (results.fatal) process.exit(1);
