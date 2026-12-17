// T8 验证：画面镜像（水平/垂直、整轨、撤销重做、与预设/旋转/嵌套叠加、预览=导出逐像素、持久化、MOV 直通守卫）。
// 用法：node demo/tools/t8-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9389), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T8_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't8-userdata');
const movUserData = path.join(OUT, 't8-mov-userdata');
const EXPORT_ROOT = path.join(OUT, 't8-export');
const ASSETS = path.join(OUT, 't8-assets');
const FFMPEG = path.join(ROOT, 'resources/ffmpeg/ffmpeg.exe');
const LOGFILE = path.join(OUT, 't8-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = []; const problems = []; const checks = []; const results = { steps: {}, checks, problems, shots };
const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail }); if (!ok) problems.push('check:' + name + ' :: ' + JSON.stringify(detail).slice(0, 400)); };
for (const d of [userData, movUserData, EXPORT_ROOT, ASSETS]) fs.rmSync(d, { recursive: true, force: true });
for (const d of [userData, movUserData, EXPORT_ROOT, ASSETS]) fs.mkdirSync(d, { recursive: true });
// —— 手写 320×180 四象限 PNG（TL 红 / TR 绿 / BL 蓝 / BR 黄） ——
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function quadPng(w, h) { const raw = Buffer.alloc((w * 3 + 1) * h); const colors = [[224, 40, 40], [40, 176, 76], [44, 72, 224], [244, 208, 44]]; for (let y = 0; y < h; y++) { const row = y * (w * 3 + 1); for (let x = 0; x < w; x++) { const c = colors[(y < h / 2 ? 0 : 2) + (x < w / 2 ? 0 : 1)]; const o = row + 1 + x * 3; raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; } } const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]); }
const quadBuf = quadPng(320, 180);
const assetNames = [];
for (let i = 1; i <= 6; i++) { const n = 'mirror_quad_' + String(i).padStart(4, '0') + '.png'; assetNames.push(n); fs.writeFileSync(path.join(ASSETS, n), quadBuf); }
const assets = assetNames.map((name, i) => { const f = path.join(ASSETS, name); const u = 'file:///' + f; return { id: 'img-' + (i + 1), frameNumber: i + 1, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 320, height: 180, size: quadBuf.length }; });
const holds = Object.fromEntries(assets.map((a) => [a.id, 1]));
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const mkClip = (id, name, start) => ({ ...cb, id, name, type: 'images', sourceId: 'src-img', start, duration: 6, inFrame: 1, outFrame: 6, holds: { ...holds } });
const project = { version: 1, name: 'T8 画面镜像自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'mirror-quad', prefix: 'mirror_quad_', fps: '24', fpsValue: 24, width: 320, height: 180, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [mkClip('clip-a', 'clip-a', 0), mkClip('clip-b', 'clip-b', 6)] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [mkClip('clip-c', 'clip-c', 12)] }, { id: 'ta1', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
fs.writeFileSync(path.join(movUserData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
let child = null;
function launch(ud) { const env = { ...process.env, PT_USER_DATA: ud, PT_APP_ROOT: ROOT }; delete env.ELECTRON_RUN_AS_NODE; child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore', detached: false }); }
async function stopApp() { try { if (child && !child.killed) child.kill(); } catch {} await sleep(600); try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {} await sleep(400); }
async function connect() {
  let page = null;
  for (let i = 0; i < 100; i++) { await sleep(350); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) break; } catch {} }
  if (!page) throw new Error('no main page at ' + PORT);
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log:' + m.params.entry.text.slice(0, 300)); });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 120000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { log('EV ' + x.replace(/\s+/g, ' ').slice(0, 120)); const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, page };
}
const q = JSON.stringify;
const HELPERS = `(() => {
  const C = { red: [224,40,40], green: [40,176,76], blue: [44,72,224], yellow: [244,208,44] };
  const pts = [[80,50],[560,50],[80,310],[560,310]];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const classify = (p) => { let best = '?', bd = 1e18; for (const k of Object.keys(C)) { const c = C[k]; const d = Math.pow(p[0]-c[0],2)+Math.pow(p[1]-c[1],2)+Math.pow(p[2]-c[2],2); if (d < bd) { bd = d; best = k; } } return best; };
  const tr = (c) => c && c.transform ? { flipX: !!c.transform.flipX, flipY: !!c.transform.flipY, rotation: c.transform.rotation || 0 } : null;
  window.__t8 = { C, pts, sleep, classify,
    async corners(frame = 0, forExport = false, proj = null) { const p = proj || window.__p1Test.store.getState().project; const c = await window.__p1Test.compositor.renderFull(p, frame, !!forExport, false); const ctx = c.getContext('2d'); const d = ctx.getImageData(0, 0, c.width, c.height).data; const raw = pts.map(([x, y]) => { const i = (y * c.width + x) * 4; return [d[i], d[i+1], d[i+2]]; }); return { w: c.width, h: c.height, raw, names: raw.map(classify) }; },
    ui() { const bs = [...document.querySelectorAll('.effects-mirror [data-mirror]')]; return { exists: bs.length > 0, buttons: bs.map((b) => ({ axis: b.dataset.mirror, pressed: b.getAttribute('aria-pressed'), active: b.classList.contains('active'), disabled: b.disabled, text: b.textContent.replace(/\s+/g, ' ').trim() })), target: (document.querySelector('.effects-target-modes button.active') ? document.querySelector('.effects-target-modes button.active').textContent.trim() : ''), hint: (document.querySelector('.effects-target-hint') ? document.querySelector('.effects-target-hint').textContent.trim() : ''), notice: (document.querySelector('.effects-panel-foot span') ? document.querySelector('.effects-panel-foot span').textContent : '').trim() }; },
    sel() { const s = window.__p1Test.store.getState(); const f = (id) => s.project.tracks.flatMap((t) => t.clips).find((c) => c.id === id); return { clipA: tr(f('clip-a')), clipB: tr(f('clip-b')), clipC: tr(f('clip-c')), selectedClipId: s.selectedClipId, selectedTrackId: s.selectedTrackId, past: s.history.past.length, future: s.history.future.length, last: s.history.past.length ? s.history.past[s.history.past.length - 1].label : null, effectPreset: (f('clip-a') && f('clip-a').effectPreset) || 'none', opacity: f('clip-a') ? f('clip-a').opacity : null }; },
    clickTab(name) { const b = [...document.querySelectorAll('.inspector-tabs button')].find((x) => x.textContent.trim() === name); if (!b) return false; b.click(); return true; },
    clickMirror(axis) { const b = document.querySelector('.effects-mirror [data-mirror="' + axis + '"]'); if (!b) return 'missing'; if (b.disabled) return 'disabled'; b.click(); return 'clicked'; },
    clickClip(id) { const el = document.querySelector('[data-clip-id="' + id + '"]'); if (!el) return false; const r = el.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, view: window, clientX: Math.round(r.left + Math.max(4, r.width / 2)), clientY: Math.round(r.top + Math.max(4, r.height / 2)), button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, ctrlKey: false, metaKey: false, shiftKey: false }; el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 }))); return true; },
    clickTrack(id) { const el = document.querySelector('.track-header[data-track-id="' + id + '"]'); if (!el) return false; el.click(); return true; },
    dblEffect(id) { const el = document.querySelector('.effect-card[data-effect="' + id + '"]'); if (!el) return false; el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window })); return true; },
    inspectorMirror() { return [...document.querySelectorAll('.clip-mirror-row button')].map((b) => ({ text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed'), active: b.classList.contains('active'), disabled: b.disabled })); },
    clickInspectorMirror(label) { const b = [...document.querySelectorAll('.clip-mirror-row button')].find((x) => x.textContent.trim() === label); if (!b) return 'missing'; if (b.disabled) return 'disabled'; b.click(); return 'clicked'; },
    async ensureUi() { const st = () => window.__p1Test.store.getState(); if (st().editorMode !== 'edit') { const b = [...document.querySelectorAll('.workspace-switch button')].find((x) => x.textContent.trim() === '剪辑'); if (b) b.click(); await sleep(600); } let v = { tl: !!document.querySelector('.timeline-pane'), ins: !!document.querySelector('.inspector') }; if (!v.tl) { const b = [...document.querySelectorAll('button')].find((x) => x.title === '显示/隐藏时间线'); if (b) { b.click(); await sleep(600); } } v = { tl: !!document.querySelector('.timeline-pane'), ins: !!document.querySelector('.inspector') }; if (!v.ins) { const b = [...document.querySelectorAll('button')].find((x) => x.title === '显示/隐藏检查器'); if (b) { b.click(); await sleep(600); } } v = { tl: !!document.querySelector('.timeline-pane'), ins: !!document.querySelector('.inspector') }; return { editorMode: st().editorMode, ...v }; },
    async comparePng(b64, frame = 0) { const proj = window.__p1Test.store.getState().project; const c = await window.__p1Test.compositor.renderFull(proj, frame, false, false); const da = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const bmp = await createImageBitmap(new Blob([u], { type: 'image/png' })); const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height; const ctx = cv.getContext('2d'); ctx.drawImage(bmp, 0, 0); const db = ctx.getImageData(0, 0, cv.width, cv.height).data; let max = 0, diff = 0; const first = []; const total = Math.min(da.length, db.length) / 4; for (let i = 0; i < db.length; i += 4) { const m = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i+1] - db[i+1]), Math.abs(da[i+2] - db[i+2]), Math.abs(da[i+3] - db[i+3])); if (m > max) max = m; if (m > 2) { diff++; if (first.length < 5) first.push({ p: i / 4, preview: [da[i], da[i+1], da[i+2], da[i+3]], exported: [db[i], db[i+1], db[i+2], db[i+3]] }); } } const expRaw = pts.map(([x, y]) => { const i = (y * cv.width + x) * 4; return [db[i], db[i+1], db[i+2]]; }); return { pw: cv.width, ph: cv.height, previewW: c.width, previewH: c.height, total, maxDiff: max, diffPixels: diff, first, exportedRaw: expRaw, exportedNames: expRaw.map(classify) }; },
    async exportPng(dir, start = 0, end = 6) { try { const r = await window.__p1Test.export(dir, 'png', start, end, 'maya'); return { ok: true, outputPath: r && r.outputPath || null, frames: r && r.frames != null ? r.frames : null }; } catch (e) { return { ok: false, error: String(e && e.stack || e).slice(0, 600) }; } },
    async exportMov(file, pipeline) { try { const r = await window.__p1Test.export(file, 'mov', 0, 6, 'maya', pipeline || undefined); return { ok: true, outputPath: r && r.outputPath || null, frames: r && r.frames != null ? r.frames : null }; } catch (e) { return { ok: false, error: String(e && e.stack || e).slice(0, 600) }; } },
    async combo() { const base = JSON.parse(JSON.stringify(window.__p1Test.store.getState().project)); const srcA = base.tracks.flatMap((t) => t.clips).find((c) => c.id === 'clip-a'); const build = (top, tf) => { const p = JSON.parse(JSON.stringify(base)); p.tracks = p.tracks.filter((t) => t.id === 'tv1').map((t) => ({ ...t, clips: t.clips.filter((c) => c.id === 'clip-a').map((c) => ({ ...c, ...top, transform: { ...c.transform, flipX: false, flipY: false, ...tf } })) })); return p; }; const names = async (p, f = 0) => (await this.corners(f, false, p)).names; const out = {}; out.rot180 = await names(build({}, { rotation: 180 })); out.rot180flipX = await names(build({}, { rotation: 180, flipX: true })); const op = await this.corners(0, false, build({ opacity: 0.5 }, { flipX: true })); out.opacity50flipX = { names: op.names, raw: op.raw }; const mkNested = (innerFlip, outerFlip) => { const p = JSON.parse(JSON.stringify(base)); const clip = { ...JSON.parse(JSON.stringify(srcA)), id: 'inner-clip', start: 0 }; clip.transform = { ...clip.transform, flipX: !!innerFlip, flipY: false }; p.sequences = [{ id: 'seq-t8', name: '测试集合', tracks: [{ id: 'it1', type: 'video', name: '内轨', muted: false, volume: 100, clips: [clip] }] }]; const outer = { ...JSON.parse(JSON.stringify(srcA)), id: 'outer-clip', name: '测试集合', type: 'sequence', sourceId: '', sequenceId: 'seq-t8', start: 0, duration: 6, inFrame: 0, outFrame: 5 }; outer.transform = { ...outer.transform, flipX: !!outerFlip, flipY: false }; p.tracks = [{ id: 'ot1', type: 'video', name: '外轨', muted: false, volume: 100, clips: [outer] }]; return p; }; out.nestedBase = await names(mkNested(false, false)); out.nestedOuterFlip = await names(mkNested(false, true)); out.nestedInnerFlip = await names(mkNested(true, false)); out.nestedBothFlip = await names(mkNested(true, true)); return out; },
  };
  return true;
})()`;
async function waitFor(ev, fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await ev(fn); if (last && (typeof last !== 'object' || last.ok !== false)) return last; } catch (e) { last = { error: String(e) }; } await sleep(220); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
// 让应用窗口置顶并保持原尺寸：后台被遮挡时 Chromium 不重绘被覆盖区域，CDP 截图会在滚动后出现残留像素；置顶后截图才是真实画面。
function raiseApp() { try { spawnSync('powershell', ['-NoProfile', '-STA', '-Command', "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32]::SetWindowPos($p.MainWindowHandle,[IntPtr](-1),10,10,1300,840,0x0040) | Out-Null }"], { encoding: 'utf8', timeout: 8000 }); } catch {} }
async function boot(ud) { launch(ud); const ctx = await connect(); await waitFor(ctx.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store && window.__p1Test.compositor))()', 'app ready', 30000); raiseApp(); await sleep(900); await ctx.ev(HELPERS); return ctx; }
async function recover(ctx) { let clicked = false; for (let i = 0; i < 40; i++) { const b = await ctx.ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "恢复"); if (b) { b.click(); return true; } return false; })()'); if (b) { clicked = true; break; } await sleep(250); } log('recover clicked=' + clicked); await sleep(1800); }
async function waitSel(ctx, expr, label, timeout = 15000) { return waitFor(ctx.ev, '(() => { const s = window.__t8.sel(); return { ok: !!( ' + expr + ' ), s }; })()', label, timeout); }
const EXPECT = { base: ['red', 'green', 'blue', 'yellow'], flipX: ['green', 'red', 'yellow', 'blue'], flipY: ['blue', 'yellow', 'red', 'green'], both: ['yellow', 'blue', 'green', 'red'] };
const sameNames = (a, b) => Array.isArray(a) && a.length === 4 && a.every((x, i) => x === b[i]);
function readDir(dir) { return fs.existsSync(dir) ? fs.readdirSync(dir).sort().map((name) => { const st = fs.statSync(path.join(dir, name)); return { name, dir: st.isDirectory(), size: st.size }; }) : []; }
function walkFiles(dir, out = []) { if (!fs.existsSync(dir)) return out; for (const n of fs.readdirSync(dir)) { const f = path.join(dir, n); try { const st = fs.statSync(f); if (st.isDirectory()) walkFiles(f, out); else out.push(f); } catch {} } return out; }
async function phaseOne() {
  log('phase1: launch'); let ctx = await boot(userData); let { ev, shot } = ctx;
  results.steps.url = ctx.page.url;
  await recover(ctx);
  results.steps.ui0 = await ev('window.__t8.ensureUi()');
  check('edit-ui-visible', results.steps.ui0.editorMode === 'edit' && results.steps.ui0.tl && results.steps.ui0.ins, results.steps.ui0);
  await ev('window.__t8.clickClip("clip-a")');
  await waitSel(ctx, 's.selectedClipId === "clip-a"', 'select clip-a');
  await ev('window.__t8.clickTab("效果")');
  await waitFor(ev, '(() => window.__t8.ui().exists)()', 'effects mirror UI');
  await sleep(900);
  results.steps.before = { sel: await ev('window.__t8.sel()'), ui: await ev('window.__t8.ui()') };
  check('initial-mirror-off', results.steps.before.ui.buttons.length === 2 && results.steps.before.ui.buttons.every((b) => b.pressed === 'false' && !b.active && !b.disabled && /关$/.test(b.text)), results.steps.before.ui.buttons);
  results.steps.baseCorners = await waitFor(ev, '(() => { const r = window.__t8.corners(0); return r.then((x) => ({ ok: true, x })); })()', 'baseline corners');
  check('baseline-pixels', sameNames(results.steps.baseCorners.x.names, EXPECT.base), results.steps.baseCorners.x);
  await shot('t8-effects-default');
  log('// mirror X');
  results.steps.clickX = await ev('window.__t8.clickMirror("x")');
  await waitSel(ctx, 's.clipA && s.clipA.flipX === true && s.clipA.flipY === false', 'flipX on');
  await sleep(700);
  results.steps.afterX = { sel: await ev('window.__t8.sel()'), ui: await ev('window.__t8.ui()'), corners: await ev('window.__t8.corners(0)') };
  check('x-on-state', results.steps.afterX.sel.clipA.flipX === true && results.steps.afterX.ui.buttons.find((b) => b.axis === 'x').pressed === 'true' && results.steps.afterX.ui.buttons.find((b) => b.axis === 'x').active === true && /开$/.test(results.steps.afterX.ui.buttons.find((b) => b.axis === 'x').text), { sel: results.steps.afterX.sel, ui: results.steps.afterX.ui });
  check('x-on-pixels', sameNames(results.steps.afterX.corners.names, EXPECT.flipX), results.steps.afterX.corners);
  check('x-on-notice', results.steps.afterX.ui.notice.includes('片段开启水平镜像'), results.steps.afterX.ui.notice);
  check('x-on-undo-available', results.steps.afterX.sel.past > 0 && results.steps.afterX.sel.last === '镜像画面 · 水平', results.steps.afterX.sel);
  await shot('t8-effects-mirror-x');
  log('// dark screenshot');
  await ev('(() => { const b = document.querySelector(".theme-toggle"); if (b) b.click(); return true; })()');
  await waitFor(ev, '(() => ({ ok: document.documentElement.dataset.theme === "orbit" && document.documentElement.dataset.tone === "dark", theme: document.documentElement.dataset.theme, tone: document.documentElement.dataset.tone || "" }))()', 'dark tone');
  await sleep(1600); await ev('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))'); await sleep(200); await shot('t8-effects-mirror-dark');
  results.steps.darkAttr = await ev('({ theme: document.documentElement.dataset.theme, tone: document.documentElement.dataset.tone || "" })');
  await ev('(() => { const b = document.querySelector(".theme-toggle"); if (b) b.click(); return true; })()');
  await waitFor(ev, '(() => ({ ok: document.documentElement.dataset.theme === "orbit" && !document.documentElement.dataset.tone, theme: document.documentElement.dataset.theme, tone: document.documentElement.dataset.tone || "" }))()', 'light tone restore');
  await sleep(500);
  log('// mirror Y -> both -> undo -> redo -> undo');
  await ev('window.__t8.clickMirror("y")');
  await waitSel(ctx, 's.clipA && s.clipA.flipX === true && s.clipA.flipY === true', 'flipY on'); await sleep(500);
  results.steps.both = { sel: await ev('window.__t8.sel()'), ui: await ev('window.__t8.ui()'), corners: await ev('window.__t8.corners(0)') };
  check('both-pixels', sameNames(results.steps.both.corners.names, EXPECT.both), results.steps.both.corners);
  check('both-ui', results.steps.both.ui.buttons.every((b) => b.pressed === 'true' && b.active && /开$/.test(b.text)), results.steps.both.ui.buttons);
  await shot('t8-effects-mirror-both');
  await ev('window.__p1Test.store.getState().undo()'); await sleep(350);
  results.steps.undo1 = { sel: await ev('window.__t8.sel()'), corners: await ev('window.__t8.corners(0)') };
  check('undo-y-only', results.steps.undo1.sel.clipA.flipX === true && results.steps.undo1.sel.clipA.flipY === false && sameNames(results.steps.undo1.corners.names, EXPECT.flipX), results.steps.undo1);
  await ev('window.__p1Test.store.getState().redo()'); await sleep(350);
  results.steps.redo1 = { sel: await ev('window.__t8.sel()'), corners: await ev('window.__t8.corners(0)') };
  check('redo-both', results.steps.redo1.sel.clipA.flipX === true && results.steps.redo1.sel.clipA.flipY === true && sameNames(results.steps.redo1.corners.names, EXPECT.both), results.steps.redo1);
  await ev('window.__p1Test.store.getState().undo()'); await sleep(350);
  results.steps.undo2 = { sel: await ev('window.__t8.sel()'), corners: await ev('window.__t8.corners(0)') };
  check('undo2-x-only', results.steps.undo2.sel.clipA.flipX === true && results.steps.undo2.sel.clipA.flipY === false && sameNames(results.steps.undo2.corners.names, EXPECT.flipX), results.steps.undo2);
  log('// preset independence');
  results.steps.dblBlur = await ev('window.__t8.dblEffect("blur")');
  await waitSel(ctx, 'window.__p1Test.store.getState().project.tracks.flatMap((t) => t.clips).find((c) => c.id === "clip-a").effectPreset === "blur"', 'blur applied');
  await sleep(700);
  results.steps.afterBlur = { sel: await ev('window.__t8.sel()'), corners: await ev('window.__t8.corners(0)') };
  check('blur-keeps-flip', results.steps.afterBlur.sel.effectPreset === 'blur' && results.steps.afterBlur.sel.clipA.flipX === true && sameNames(results.steps.afterBlur.corners.names, EXPECT.flipX), results.steps.afterBlur);
  await shot('t8-blur-plus-mirror');
  await ev('window.__t8.dblEffect("grayscale")');
  await waitSel(ctx, 'window.__p1Test.store.getState().project.tracks.flatMap((t) => t.clips).find((c) => c.id === "clip-a").effectPreset === "grayscale"', 'grayscale applied');
  await sleep(450);
  results.steps.afterGray = { sel: await ev('window.__t8.sel()'), corners: await ev('window.__t8.corners(0)') };
  check('grayscale-keeps-flip', results.steps.afterGray.sel.effectPreset === 'grayscale' && results.steps.afterGray.sel.clipA.flipX === true, results.steps.afterGray.sel);
  await ev('window.__p1Test.store.getState().resetClipEffect("clip-a")'); await sleep(450);
  results.steps.afterReset = { sel: await ev('window.__t8.sel()'), corners: await ev('window.__t8.corners(0)') };
  check('reset-keeps-flip', results.steps.afterReset.sel.effectPreset === 'none' && results.steps.afterReset.sel.clipA.flipX === true && results.steps.afterReset.sel.clipA.flipY === false && sameNames(results.steps.afterReset.corners.names, EXPECT.flipX), results.steps.afterReset);
  resultStep('afterReset');
  log('// Inspector mirror row');
  await ev('window.__t8.clickTab("片段")');
  await waitFor(ev, '(() => document.querySelectorAll(".clip-mirror-row button").length === 2)()', 'inspector mirror row');
  await sleep(400);
  results.steps.inspectorBefore = await ev('window.__t8.inspectorMirror()');
  check('inspector-shows-x', results.steps.inspectorBefore[0].pressed === 'true' && results.steps.inspectorBefore[0].active === true && results.steps.inspectorBefore[1].pressed === 'false' && results.steps.inspectorBefore.every((b) => !b.disabled), results.steps.inspectorBefore);
  await ev('(() => { const e = document.querySelector(".clip-mirror-row"); if (e) e.scrollIntoView({ block: "center" }); return true; })()'); await sleep(350);
  await shot('t8-inspector-mirror');
  results.steps.inspectYClick = await ev('window.__t8.clickInspectorMirror("垂直镜像")');
  await waitSel(ctx, 's.clipA && s.clipA.flipY === true', 'inspector flipY on'); await sleep(450);
  results.steps.inspectorYOn = { mirrors: await ev('window.__t8.inspectorMirror()'), sel: await ev('window.__t8.sel()'), corners: await ev('window.__t8.corners(0)') };
  check('inspector-y-on', results.steps.inspectorYOn.mirrors[1].pressed === 'true' && results.steps.inspectorYOn.mirrors[1].active === true && results.steps.inspectorYOn.sel.clipA.flipX === true && results.steps.inspectorYOn.sel.clipA.flipY === true && sameNames(results.steps.inspectorYOn.corners.names, EXPECT.both), results.steps.inspectorYOn);
  await shot('t8-inspector-both');
  await ev('window.__t8.clickInspectorMirror("垂直镜像")');
  await waitSel(ctx, 's.clipA && s.clipA.flipY === false', 'inspector flipY off'); await sleep(350);
  results.steps.inspectorYOff = { mirrors: await ev('window.__t8.inspectorMirror()'), sel: await ev('window.__t8.sel()') };
  log('// track toggle');
  await ev('window.__t8.clickTab("效果")'); await sleep(450);
  await ev('window.__t8.clickTrack("tv1")');
  await waitSel(ctx, 's.selectedTrackId === "tv1" && s.selectedClipId === null', 'select track tv1'); await sleep(500);
  results.steps.trackBefore = { sel: await ev('window.__t8.sel()'), ui: await ev('window.__t8.ui()') };
  check('track-before-mixed', results.steps.trackBefore.ui.target === '自动' && results.steps.trackBefore.ui.hint.includes('整轨') && results.steps.trackBefore.ui.buttons.find((b) => b.axis === 'x').pressed === 'false' && results.steps.trackBefore.sel.clipA.flipX === true && (!results.steps.trackBefore.sel.clipB || results.steps.trackBefore.sel.clipB.flipX === false), results.steps.trackBefore);
  results.steps.trackClickX = await ev('window.__t8.clickMirror("x")');
  await waitSel(ctx, 's.clipA && s.clipA.flipX === true && s.clipB && s.clipB.flipX === true && (!s.clipC || !s.clipC.flipX)', 'track flipX on'); await sleep(600);
  results.steps.trackOn = { sel: await ev('window.__t8.sel()'), ui: await ev('window.__t8.ui()'), corners8: await ev('window.__t8.corners(8, true)'), corners13: await ev('window.__t8.corners(13, true)') };
  check('track-on-state', results.steps.trackOn.sel.clipA.flipX === true && results.steps.trackOn.sel.clipB.flipX === true && results.steps.trackOn.sel.clipC.flipX === false && results.steps.trackOn.ui.buttons.find((b) => b.axis === 'x').pressed === 'true', results.steps.trackOn);
  check('track-on-pixels', sameNames(results.steps.trackOn.corners8.names, EXPECT.flipX) && sameNames(results.steps.trackOn.corners13.names, EXPECT.base), results.steps.trackOn);
  await shot('t8-effects-track-mirror');
  await ev('window.__p1Test.store.getState().undo()'); await sleep(400);
  results.steps.trackUndo = { sel: await ev('window.__t8.sel()'), ui: await ev('window.__t8.ui()') };
  check('track-undo-one-step', results.steps.trackUndo.sel.clipA.flipX === true && (!results.steps.trackUndo.sel.clipB || results.steps.trackUndo.sel.clipB.flipX === false) && results.steps.trackUndo.sel.clipC.flipX === false, results.steps.trackUndo);
  await ev('window.__p1Test.store.getState().redo()'); await sleep(400);
  results.steps.trackRedo = { sel: await ev('window.__t8.sel()') };
  check('track-redo-both', results.steps.trackRedo.sel.clipA.flipX === true && results.steps.trackRedo.sel.clipB.flipX === true && results.steps.trackRedo.sel.clipC.flipX === false, results.steps.trackRedo);
  await ev('window.__t8.clickMirror("x")');
  await waitSel(ctx, 's.clipA && s.clipA.flipX === false && s.clipB && s.clipB.flipX === false', 'track flipX off'); await sleep(450);
  results.steps.trackOff = { sel: await ev('window.__t8.sel()'), ui: await ev('window.__t8.ui()'), corners8: await ev('window.__t8.corners(8, true)') };
  check('track-off-state', results.steps.trackOff.sel.clipA.flipX === false && results.steps.trackOff.sel.clipB.flipX === false && results.steps.trackOff.sel.clipC.flipX === false && results.steps.trackOff.ui.buttons.find((b) => b.axis === 'x').pressed === 'false' && sameNames(results.steps.trackOff.corners8.names, EXPECT.base), results.steps.trackOff);
  await ev('window.__p1Test.store.getState().undo()'); await sleep(450);
  results.steps.trackRestored = { sel: await ev('window.__t8.sel()'), ui: await ev('window.__t8.ui()') };
  check('track-off-undo-restores-both', results.steps.trackRestored.sel.clipA.flipX === true && results.steps.trackRestored.sel.clipB.flipX === true && results.steps.trackRestored.sel.clipC.flipX === false, results.steps.trackRestored);
  log('// audio empty track disabled');
  await ev('window.__t8.clickTrack("ta1")');
  await waitSel(ctx, 's.selectedTrackId === "ta1" && s.selectedClipId === null', 'select track ta1'); await sleep(500);
  results.steps.audioTrack = { ui: await ev('window.__t8.ui()'), sel: await ev('window.__t8.sel()') };
  check('audio-track-disabled', results.steps.audioTrack.ui.exists && results.steps.audioTrack.ui.buttons.length === 2 && results.steps.audioTrack.ui.buttons.every((b) => b.disabled === true && b.pressed === 'false'), results.steps.audioTrack.ui);
  await shot('t8-effects-audio-disabled');
  log('// final state: clip-a both, clip-b X, clip-c none; save & restart');
  await ev('window.__t8.clickClip("clip-a")'); await waitSel(ctx, 's.selectedClipId === "clip-a"', 'select clip-a again'); await sleep(450);
  await ev('window.__t8.clickTab("片段")'); await waitFor(ev, '(() => document.querySelectorAll(".clip-mirror-row button").length === 2)()', 'inspector row again'); await sleep(400); await ev('(() => { const e = document.querySelector(".clip-mirror-row"); if (e) e.scrollIntoView({ block: "center" }); return true; })()'); await sleep(300);
  results.steps.finalYClick = await ev('window.__t8.clickInspectorMirror("垂直镜像")');
  await waitSel(ctx, 's.clipA && s.clipA.flipX === true && s.clipA.flipY === true', 'final both'); await sleep(500);
  results.steps.finalBeforeSave = { sel: await ev('window.__t8.sel()'), corners: await ev('window.__t8.corners(0)'), mirrors: await ev('window.__t8.inspectorMirror()') };
  check('final-before-save', results.steps.finalBeforeSave.sel.clipA.flipX === true && results.steps.finalBeforeSave.sel.clipA.flipY === true && results.steps.finalBeforeSave.sel.clipB.flipX === true && results.steps.finalBeforeSave.sel.clipC.flipX === false && sameNames(results.steps.finalBeforeSave.corners.names, EXPECT.both), results.steps.finalBeforeSave.sel);
  await shot('t8-before-save-both');
  results.steps.saveResult = await ev('(() => window.api.p1.saveSession(window.__p1Test.store.getState().project).then((r) => ({ ok: true, r: r === undefined ? null : r })).catch((e) => ({ ok: false, error: String(e) })))()'); await sleep(700);
  const sess = JSON.parse(fs.readFileSync(path.join(userData, 'session-cache/session.json'), 'utf8'));
  const sf = (p, id) => { const c = p.tracks.flatMap((t) => t.clips).find((x) => x.id === id); return c && c.transform ? { flipX: !!c.transform.flipX, flipY: !!c.transform.flipY } : null; };
  results.steps.savedFile = { name: sess.project?.name, clipA: sf(sess.project, 'clip-a'), clipB: sf(sess.project, 'clip-b'), clipC: sf(sess.project, 'clip-c') };
  check('saved-file-has-flips', results.steps.savedFile.clipA?.flipX === true && results.steps.savedFile.clipA?.flipY === true && results.steps.savedFile.clipB?.flipX === true && results.steps.savedFile.clipC?.flipX === false, results.steps.savedFile);
  log('phase1: simulating crash (forced kill) to keep recovery snapshot for restart-restore'); try { if (child && !child.killed) child.kill(); } catch {} await sleep(900); await stopApp(); child = null;
  log('after kill session exists=' + fs.existsSync(path.join(userData, 'session-cache/session.json')));
  log('phase1b: relaunch & restore'); ctx = await boot(userData); ev = ctx.ev; shot = ctx.shot;
  await recover(ctx);
  await waitFor(ev, '(() => { const p = window.__p1Test.store.getState().project; return { ok: p.name === "T8 画面镜像自测", name: p.name }; })()', 'restored project', 20000);
  await sleep(700);
  results.steps.afterRestart = { sel: await ev('window.__t8.sel()'), ui0: await ev('window.__t8.ensureUi()') };
  check('restart-keeps-flips', results.steps.afterRestart.sel.clipA.flipX === true && results.steps.afterRestart.sel.clipA.flipY === true && results.steps.afterRestart.sel.clipB.flipX === true && results.steps.afterRestart.sel.clipC.flipX === false, results.steps.afterRestart.sel);
  await ev('window.__t8.clickClip("clip-a")'); await waitSel(ctx, 's.selectedClipId === "clip-a"', 'select clip-a after restart'); await sleep(450);
  await ev('window.__t8.clickTab("效果")'); await waitFor(ev, '(() => window.__t8.ui().exists)()', 'effects UI after restart'); await sleep(650);
  results.steps.afterRestartUi = { ui: await ev('window.__t8.ui()'), corners: await ev('window.__t8.corners(0)') };
  check('restart-ui-shows-on', results.steps.afterRestartUi.ui.buttons.every((b) => b.pressed === 'true' && b.active && /开$/.test(b.text)), results.steps.afterRestartUi.ui.buttons);
  check('restart-pixels', sameNames(results.steps.afterRestartUi.corners.names, EXPECT.both), results.steps.afterRestartUi.corners);
  await shot('t8-after-restart-both');
  log('// PNG export pixel compare');
  const pngDir = path.join(EXPORT_ROOT, 'png'); fs.rmSync(pngDir, { recursive: true, force: true }); fs.mkdirSync(pngDir, { recursive: true });
  results.steps.pngExport = await ev('window.__t8.exportPng(' + q(pngDir) + ', 0, 6)');
  await sleep(500);
  const pngEntries = readDir(pngDir); const pngFiles = pngEntries.filter((e) => /^mirror-quad\.\d{4}\.png$/.test(e.name));
  results.steps.pngDir = { entries: pngEntries, pngCount: pngFiles.length };
  check('png-export-result', results.steps.pngExport.ok === true && results.steps.pngExport.frames === 6, results.steps.pngExport);
  check('png-export-files', pngFiles.length === 6 && pngEntries.every((e) => !e.dir) && pngEntries.length === 6, pngEntries);
  if (pngFiles.length) { const b64 = fs.readFileSync(path.join(pngDir, pngFiles[0].name)).toString('base64'); results.steps.pngCompare = await ev('window.__t8.comparePng(' + q(b64) + ', 0)'); check('preview-equals-export', results.steps.pngCompare.pw === 640 && results.steps.pngCompare.ph === 360 && results.steps.pngCompare.maxDiff === 0 && results.steps.pngCompare.diffPixels === 0, { pw: results.steps.pngCompare.pw, ph: results.steps.pngCompare.ph, maxDiff: results.steps.pngCompare.maxDiff, diffPixels: results.steps.pngCompare.diffPixels, first: results.steps.pngCompare.first, total: results.steps.pngCompare.total }); check('exported-png-mirrored', sameNames(results.steps.pngCompare.exportedNames, EXPECT.both), results.steps.pngCompare.exportedRaw); }
  await shot('t8-exported-png-state');
  log('// combo tests');
  results.steps.combo = await ev('window.__t8.combo()');
  check('combo-rot180', sameNames(results.steps.combo.rot180, ['yellow', 'blue', 'green', 'red']), results.steps.combo.rot180);
  check('combo-rot180-flipX', sameNames(results.steps.combo.rot180flipX, ['blue', 'yellow', 'red', 'green']), results.steps.combo.rot180flipX);
  check('combo-opacity50-flipX', (() => { const r = results.steps.combo.opacity50flipX.raw; return r[0][1] > r[0][0] && r[0][0] < 100 && r[1][0] > r[1][1] && r[2][0] > r[2][1] && r[2][0] > r[2][2] && r[2][1] > r[2][2] && r[3][2] > r[3][0] && r[3][2] > r[3][1]; })(), results.steps.combo.opacity50flipX);
  check('combo-nested-base', sameNames(results.steps.combo.nestedBase, EXPECT.base), results.steps.combo.nestedBase);
  check('combo-nested-outer-flip', sameNames(results.steps.combo.nestedOuterFlip, EXPECT.flipX), results.steps.combo.nestedOuterFlip);
  check('combo-nested-inner-flip', sameNames(results.steps.combo.nestedInnerFlip, EXPECT.flipX), results.steps.combo.nestedInnerFlip);
  check('combo-nested-both', sameNames(results.steps.combo.nestedBothFlip, EXPECT.base), results.steps.combo.nestedBothFlip);
  try { await ctx.send('Browser.close'); } catch {} await sleep(1000); await stopApp(); child = null;
}
function resultStep(k) { const v = results.steps[k]; if (v && v.sel) { /* keep */ } }
function sampleFrame(file) { const r = spawnSync(FFMPEG, ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { maxBuffer: 40 * 1024 * 1024 }); if (r.status !== 0 || !r.stdout || r.stdout.length < 640 * 360 * 3) return { error: String(r.stderr || '').slice(0, 400), bytes: r.stdout ? r.stdout.length : 0 }; const b = r.stdout; const px = (x, y) => { const i = (y * 640 + x) * 3; return [b[i], b[i + 1], b[i + 2]]; }; const name = (p) => { if (p[0] > 150 && p[0] > p[1] + 60 && p[0] > p[2] + 60) return 'red'; if (p[1] > 130 && p[2] > 130 && p[0] < 130) return 'cyan'; if (p[1] > p[0] + 50 && p[1] > p[2] + 50) return 'green'; if (p[2] > p[0] + 50 && p[2] > p[1] + 50) return 'blue'; if (p[0] > 150 && p[2] > 150 && p[1] < 120) return 'magenta'; if (p[0] > 150 && p[1] > 150 && p[2] < 130) return 'yellow'; return 'other'; }; const L = px(24, 90), R = px(616, 90); return { bytes: b.length, left: L, right: R, leftName: name(L), rightName: name(R), classify: name }; }
async function phaseTwo() {
  log('phase2: MOV direct guard');
  let ctx = await boot(movUserData); let { ev } = ctx;
  const av = path.join(ROOT, 'testdata/av.mp4');
  results.steps.movImport = await ev('window.__p1Test.importVideo(' + q(av) + ').then(() => ({ ok: true })).catch((e) => ({ ok: false, error: String(e) }))');
  await waitFor(ev, '(() => { const s = window.__p1Test.store.getState(); const c = s.project.tracks.flatMap((t) => t.clips).filter((x) => x.type === "video"); return { ok: c.length === 1, clips: c.length, duration: c.length ? c[0].duration : null, start: c.length ? c[0].start : null, name: s.project.name, message: (document.querySelector(".toast") ? document.querySelector(".toast").textContent : "") }; })()', 'video imported', 30000);
  results.steps.movImported = await ev('(() => { const s = window.__p1Test.store.getState(); const c = s.project.tracks.flatMap((t) => t.clips).filter((x) => x.type === "video"); return { clips: c.map((x) => ({ id: x.id, type: x.type, start: x.start, duration: x.duration, inFrame: x.inFrame })), tracks: s.project.tracks.map((t) => ({ id: t.id, type: t.type, n: t.clips.length })), source: s.project.sources.map((x) => ({ type: x.type, name: x.name, path: x.path, audioDetached: x.audioDetached || false })) }; })()');
  const baseMov = path.join(EXPORT_ROOT, 'mov-baseline.mov'), mirrorMov = path.join(EXPORT_ROOT, 'mov-mirror.mov');
  results.steps.movBaseExport = await ev('window.__t8.exportMov(' + q(baseMov) + ')');
  await sleep(300); results.steps.movBaseFile = fs.existsSync(baseMov) ? { size: fs.statSync(baseMov).size } : null;
  check('mov-baseline-exported', results.steps.movBaseExport.ok === true && !!results.steps.movBaseFile && results.steps.movBaseFile.size > 5000, { exp: results.steps.movBaseExport, file: results.steps.movBaseFile });
  results.steps.movToggle = await ev('(() => { const s = window.__p1Test.store.getState(); const clip = s.project.tracks.flatMap((t) => t.clips).find((x) => x.type === "video"); if (!clip) return "no-clip"; s.toggleClipMirror(clip.id, "x"); const after = window.__p1Test.store.getState().project.tracks.flatMap((t) => t.clips).find((x) => x.id === clip.id); return { id: clip.id, flipX: !!(after && after.transform && after.transform.flipX) }; })()');
  await sleep(500);
  results.steps.movMirrorExport = await ev('window.__t8.exportMov(' + q(mirrorMov) + ')');
  if (!results.steps.movMirrorExport.ok) { results.steps.movMirrorRetry = await ev('window.__t8.exportMov(' + q(mirrorMov) + ', "jpeg")'); }
  await sleep(300); results.steps.movMirrorFile = fs.existsSync(mirrorMov) ? { size: fs.statSync(mirrorMov).size } : null;
  check('mov-mirror-exported', results.steps.movMirrorExport.ok === true && !!results.steps.movMirrorFile && results.steps.movMirrorFile.size > 5000, { exp: results.steps.movMirrorExport, file: results.steps.movMirrorFile });
  results.steps.movToggleResult = results.steps.movToggle;
  try { await ctx.send('Browser.close'); } catch {} await sleep(1000); await stopApp(); child = null;
  // logs：基线应出现 export.direct.begin；镜像后不应再出现 direct.begin（应走逐帧合成）。
  const logs = walkFiles(movUserData).filter((f) => f.endsWith('.log')); let text = ''; for (const f of logs) { try { text += fs.readFileSync(f, 'utf8'); } catch {} } results.steps.movLogFiles = logs.map((f) => path.relative(movUserData, f)); results.steps.directBeginCount = (text.match(/export\.direct\.begin/g) || []).length; results.steps.directFinishCount = (text.match(/export\.direct\.finish/g) || []).length; results.steps.logTail = text.split(/\r?\n/).filter((l) => /export\./.test(l)).slice(-12);
  check('direct-only-for-baseline', results.steps.movBaseFile != null && results.steps.movMirrorFile != null && results.steps.directBeginCount === 1, { begin: results.steps.directBeginCount, tail: results.steps.logTail });
  if (fs.existsSync(baseMov)) { results.steps.movBaseSample = sampleFrame(baseMov); check('mov-baseline-unmirrored', results.steps.movBaseSample.leftName === 'red' && results.steps.movBaseSample.rightName === 'cyan', results.steps.movBaseSample); }
  if (fs.existsSync(mirrorMov)) { results.steps.movMirrorSample = sampleFrame(mirrorMov); check('mov-mirror-flipped', results.steps.movMirrorSample.leftName === 'cyan' && results.steps.movMirrorSample.rightName === 'red', results.steps.movMirrorSample); }
}
try {
  try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {}
  await phaseOne();
  await phaseTwo();
} catch (err) { results.fatal = String(err?.stack || err); log('FATAL ' + results.fatal); await stopApp(); }
results.problems = problems.slice(); results.summary = { checks: checks.length, failed: checks.filter((c) => !c.ok).length, problems: problems.length };
fs.writeFileSync(path.join(OUT, 't8-verify-result.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results.summary) + '\n' + JSON.stringify(checks.filter((c) => !c.ok), null, 2) + '\n' + JSON.stringify(problems.slice(0, 12), null, 2));
if (results.fatal || checks.some((c) => !c.ok)) process.exit(1);