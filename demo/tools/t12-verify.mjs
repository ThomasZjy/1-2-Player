// T12 验证：查看器临时对比（叠画面 50% / 差值 ×4）——仅预览，不改工程、不进导出。
// 用法：node demo/tools/t12-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9440), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T12_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't12-userdata');
const assetsDir = path.join(OUT, 't12-assets');
const exportDir = path.join(OUT, 't12-export', 'png');
const LOGFILE = path.join(OUT, 't12-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : ' :: ' + JSON.stringify(detail))); };
for (const d of [userData, exportDir, assetsDir]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
fs.mkdirSync(exportDir, { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true });
// —— 纯色 PNG 生成（640×360）——
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0); return Buffer.concat([len, td, crc]); }
function solidPng(w, h, rgb) { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; } const raw = Buffer.concat(Array.from({ length: h }, () => row)); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]); }
const COLOR = { top: [120, 100, 80], mid: [80, 60, 70], low: [20, 40, 100], muted: [240, 20, 220] };
const FILES = { top: 'top_0001.png', mid: 'mid_0001.png', low: 'low_0001.png', muted: 'muted_0001.png' };
for (const k of Object.keys(COLOR)) fs.writeFileSync(path.join(assetsDir, FILES[k]), solidPng(640, 360, COLOR[k]));
function imgSource(id, key) { const f = path.join(assetsDir, FILES[key]); const u = 'file:///' + f; const a = { id: 'a-' + key, frameNumber: 1, name: FILES[key], ext: 'png', path: f, url: u, thumbUrl: u, width: 640, height: 360, size: fs.statSync(f).size }; return { id, type: 'images', name: key, prefix: key + '_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets: [a], missingFrames: [], missingCount: 0 }; }
const base = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const clipTop = { ...base, id: 'clip-top', name: '上层 A', type: 'images', sourceId: 'src-top', start: 0, duration: 48, inFrame: 1, outFrame: 1, holds: { 'a-top': 48 } };
const clipMid = { ...base, id: 'clip-mid', name: '中层 B', type: 'images', sourceId: 'src-mid', start: 0, duration: 24, inFrame: 1, outFrame: 1, holds: { 'a-mid': 24 }, opacity: 0.5 };
const clipLow = { ...base, id: 'clip-low', name: '下层 C', type: 'images', sourceId: 'src-low', start: 0, duration: 24, inFrame: 1, outFrame: 1, holds: { 'a-low': 24 } };
const clipMuted = { ...base, id: 'clip-muted', name: '静音轨洋红', type: 'images', sourceId: 'src-muted', start: 0, duration: 48, inFrame: 1, outFrame: 1, holds: { 'a-muted': 48 } };
const project = { version: 1, name: 'T12 查看器临时对比自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [imgSource('src-top', 'top'), imgSource('src-mid', 'mid'), imgSource('src-low', 'low'), imgSource('src-muted', 'muted')], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clipTop] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [clipMid] }, { id: 'tv3', type: 'video', name: '视频 3', muted: false, volume: 100, clips: [clipLow] }, { id: 'tv4', type: 'video', name: '视频 4', muted: true, volume: 100, clips: [clipMuted] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
// 期望：底层 C 被中层 B(50%) 覆盖 => (50,50,85)；上层 A 不透明。叠画面 50% => (85,75,83)；差值 ×4 => (255,200,20)。
const EXPECT = { base: COLOR.top, overlay: [85, 75, 83], diff: [255, 200, 20] };
const tol = (a, b, t = 3) => Array.isArray(a) && Array.isArray(b) && a.length >= 3 && b.length >= 3 && Math.abs(a[0] - b[0]) <= t && Math.abs(a[1] - b[1]) <= t && Math.abs(a[2] - b[2]) <= t;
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
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') { const t = m.params.entry.text || ''; if (!/Failed to load resource/.test(t)) problems.push('log:' + t.slice(0, 300)); } });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 30000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { log('EV ' + x.replace(/\s+/g, ' ').slice(0, 100)); const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name) => { await sleep(250); const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); log('SHOT ' + name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, page, close: () => { try { ws.close(); } catch {} } };
}
function psWin(w, h) {
  const ow = Math.round(w + 16), oh = Math.round(h + 8);
  // 按标题找主窗：Electron 运行中 Get-Process 的 MainWindowHandle 可能飘到无标题弹层窗
  const dll = '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(IntPtr cls, string title);';
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T12 { " + dll + " }'; $h=[W32T12]::FindWindow([IntPtr]::Zero,'1-2-Player'); if($h -ne [IntPtr]::Zero){ [W32T12]::ShowWindow($h,9) | Out-Null; [W32T12]::SetWindowPos($h,[IntPtr](-1),10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
  try { spawnSync('powershell', ['-NoProfile', '-STA', '-Command', cmd], { encoding: 'utf8', timeout: 8000 }); } catch {}
}
async function waitFor(ev, fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await ev(fn); if (last && (typeof last !== 'object' || last.ok !== false)) return last; } catch (e) { last = { error: String(e) }; } await sleep(220); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
async function recover(c) { let clicked = false; for (let i = 0; i < 40; i++) { const b = await c.ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "恢复"); if (b) { b.click(); return true; } return false; })()'); if (b) { clicked = true; break; } await sleep(250); } log('recover clicked=' + clicked); if (clicked) await sleep(1900); return clicked; }
const HELPERS = `(() => {
  const c2d = () => { const c = document.querySelector('.viewport-cell.main canvas'); if (!c) return null; return c; };
  window.__t12 = {
    state: () => { const s = window.__p1Test.store.getState(); const p = s.project; return { mode: s.editorMode, shell: document.querySelector('.p1-shell').className, theme: document.documentElement.dataset.theme || '', tone: document.documentElement.dataset.tone || '', frame: p.currentFrame, past: s.history.past.length, future: s.history.future.length, projectStr: JSON.stringify(p), selectedClipId: s.selectedClipId || null, selectedTrackId: s.selectedTrackId || null, hasCompareState: Object.keys(s).filter((k) => /compare/i.test(k)).length }; },
    canvas: () => { const c = c2d(); if (!c) return null; const x = c.getContext('2d'); const w = c.width, h = c.height; const mx = Math.floor(w / 2), my = Math.floor(h / 2); const pts = [[mx, my], [mx - 40, my], [mx + 40, my], [mx, my - 30], [mx, my + 30]]; return { w, h, pts: pts.map((p) => Array.from(x.getImageData(p[0], p[1], 1, 1).data)) }; },
    ui: () => { const t = document.querySelector('[data-compare-toggle]'); const b = document.querySelector('[data-compare-badge]'); const pop = document.querySelector('.compare-popover'); const vc = document.querySelector('.view-controls'); const rr = (el) => { if (!el) return null; const q = el.getBoundingClientRect(); return { x: Math.round(q.x), y: Math.round(q.y), w: Math.round(q.width), h: Math.round(q.height), r: Math.round(q.right), b: Math.round(q.bottom) }; }; return { exists: !!t, pressed: t ? t.getAttribute('aria-pressed') : null, active: t ? t.classList.contains('active') : null, expanded: t ? t.getAttribute('aria-expanded') : null, badge: b ? b.textContent.replace(/\s+/g, ' ').trim() : null, badgeRect: rr(b), popover: pop ? true : false, options: pop ? [...pop.querySelectorAll('[data-compare-mode]')].map((o) => ({ mode: o.getAttribute('data-compare-mode'), text: o.textContent.replace(/\s+/g, ' ').trim(), active: o.classList.contains('active'), pressed: o.getAttribute('aria-pressed') })) : [], hint: pop && pop.querySelector('.compare-popover-hint') ? pop.querySelector('.compare-popover-hint').textContent.replace(/\s+/g, ' ').trim() : null, title: pop && pop.querySelector('.compare-popover-title') ? pop.querySelector('.compare-popover-title').textContent.replace(/\s+/g, ' ').trim() : null, toggleRect: rr(t), controls: rr(vc), popoverRect: rr(pop), viewport: { w: innerWidth, h: innerHeight }, toggleVisible: t ? !!(t.offsetWidth && t.offsetHeight) : false, toggleDisplay: t ? getComputedStyle(t).display : null, popoverHeight: pop ? pop.offsetHeight : 0, popoverScrollH: pop ? pop.scrollHeight : 0, popoverPosition: pop ? getComputedStyle(pop).position : null }; },
    open: () => { const t = document.querySelector('[data-compare-toggle]'); if (!t) return false; t.click(); return true; },
    pick: (m) => { const o = [...document.querySelectorAll('.compare-popover [data-compare-mode]')].find((x) => x.getAttribute('data-compare-mode') === m); if (!o) return false; o.click(); return true; },
    seek: (f) => { window.__p1Test.store.getState().setCurrentFrame(f); return true; },
    themeToggle: () => { const b = document.querySelector('.theme-toggle'); if (b) b.click(); return !!b; },
    work: (t) => { const b = [...document.querySelectorAll('.workspace-switch button')].find((x) => x.textContent.trim() === t); if (b) b.click(); return !!b; },
    decodePng: async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return { w: c.width, h: c.height, center: Array.from(x.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data) }; },
    renderExpected: async (frame) => { const p = window.__p1Test.store.getState().project; const c = await window.__p1Test.compositor.renderFull(p, frame, true, false); return { w: c.width, h: c.height, center: Array.from(c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data) }; }
  };
  return true;
})()`;
async function waitPixels(c, expected, label, t = 3, timeout = 12000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { last = await c.ev('window.__t12.canvas()'); if (last && last.pts && last.pts.every((p) => Math.abs(p[0] - expected[0]) <= t && Math.abs(p[1] - expected[1]) <= t && Math.abs(p[2] - expected[2]) <= t)) return last; await sleep(220); } throw new Error('PIXEL_TIMEOUT ' + label + ' expected=' + JSON.stringify(expected) + ' last=' + JSON.stringify(last)); }
const esc = (x) => JSON.stringify(x);
async function run() {
  log('launch'); launch(); let c = await connect();
  await waitFor(c.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store && window.__p1Test.compositor))()', 'app ready', 30000);
  psWin(1280, 800); await sleep(1100);
  await c.ev(HELPERS);
  await recover(c); await sleep(600);
  let ev = c.ev, shot = c.shot;
  log('// 1. 基线');
  let s0 = await c.ev('window.__t12.state()'); steps.initial = s0;
  let ui0 = await c.ev('window.__t12.ui()'); steps.ui0 = ui0;
  check('initial-edit-mode', s0.mode === 'edit' && s0.shell.indexOf('review-mode') < 0 && s0.frame === 0, { mode: s0.mode, frame: s0.frame });
  check('initial-toggle-visible-off', ui0.exists && ui0.toggleVisible && ui0.pressed === 'false' && !ui0.active && !ui0.badge && !ui0.popover, { exists: ui0.exists, visible: ui0.toggleVisible, pressed: ui0.pressed, badge: ui0.badge });
  check('initial-no-compare-state-in-store', s0.hasCompareState === 0, { hasCompareState: s0.hasCompareState });
  let base = await waitPixels(c, EXPECT.base, 'baseline top A');
  steps.basePixels = base;
  check('baseline-pixels-top-A', base.w > 200 && base.h > 100 && base.pts.every((p) => tol(p, EXPECT.base)), base);
  await shot('t12-baseline-edit');
  log('// 2. popover');
  await c.ev('window.__t12.open()'); await sleep(500);
  let uiPop = await c.ev('window.__t12.ui()'); steps.popover = uiPop;
  check('popover-opens', uiPop.popover && uiPop.expanded === 'true' && uiPop.options.length === 3 && uiPop.options.map((o) => o.mode).join(',') === 'off,overlay,difference', { popover: uiPop.popover, expanded: uiPop.expanded, options: uiPop.options });
  check('popover-copy-and-hint', !!uiPop.title && uiPop.title.indexOf('临时对比') >= 0 && uiPop.title.indexOf('不导出') >= 0 && uiPop.options.every((o) => o.text.length > 2) && uiPop.hint && uiPop.hint.indexOf('至少需要两层可见画面') >= 0 && uiPop.hint.indexOf('不会改动工程或导出') >= 0, { title: uiPop.title, hint: uiPop.hint });
  check('popover-initial-off-active', uiPop.options.find((o) => o.mode === 'off').active && uiPop.options.find((o) => o.mode === 'off').pressed === 'true', uiPop.options);
  let sPop = await c.ev('window.__t12.state()');
  check('opening-popover-no-mutation', sPop.projectStr === s0.projectStr && sPop.past === s0.past && sPop.future === s0.future, { past: sPop.past, basePast: s0.past });
  await shot('t12-compare-popover');
  await c.ev('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }))'); await sleep(450);
  let uiEsc = await c.ev('window.__t12.ui()');
  check('popover-escape-closes', uiEsc.popover === false && uiEsc.expanded === 'false' && uiEsc.pressed === 'false', { popover: uiEsc.popover, expanded: uiEsc.expanded, pressed: uiEsc.pressed });
  // 读 keyboard Escape 后需重新打开
  await c.ev('window.__t12.open()'); await sleep(350);
  log('// 3. overlay');
  let pickO = await c.ev('window.__t12.pick("overlay")'); steps.pickOverlay = pickO;
  await sleep(300);
  let uiO = await c.ev('window.__t12.ui()'); steps.uiOverlay = uiO;
  check('overlay-ui-state', uiO.pressed === 'true' && uiO.active === true && uiO.expanded === 'false' && uiO.popover === false && uiO.badge && uiO.badge.indexOf('叠画面 50%') >= 0, { pressed: uiO.pressed, badge: uiO.badge, popover: uiO.popover });
  let pixO = await waitPixels(c, EXPECT.overlay, 'overlay 50%'); steps.overlayPixels = pixO;
  check('overlay-pixels-50-50', pixO.pts.every((p) => tol(p, EXPECT.overlay)), pixO);
  await shot('t12-overlay');
  let sO = await c.ev('window.__t12.state()');
  check('overlay-no-mutation', sO.projectStr === s0.projectStr && sO.past === s0.past && sO.future === s0.future, { past: sO.past, basePast: s0.past });
  log('// 4. difference');
  await c.ev('window.__t12.open()'); await sleep(350);
  let uiOpen2 = await c.ev('window.__t12.ui()');
  check('popover-shows-overlay-active', uiOpen2.options.find((o) => o.mode === 'overlay').active === true && uiOpen2.options.find((o) => o.mode === 'overlay').pressed === 'true', uiOpen2.options);
  await c.ev('window.__t12.pick("difference")'); await sleep(300);
  let uiD = await c.ev('window.__t12.ui()');
  check('difference-ui-state', uiD.pressed === 'true' && uiD.badge && uiD.badge.indexOf('差值 ×4') >= 0 && uiD.popover === false, { pressed: uiD.pressed, badge: uiD.badge });
  let pixD = await waitPixels(c, EXPECT.diff, 'difference x4'); steps.diffPixels = pixD;
  check('difference-pixels-x4', pixD.pts.every((p) => tol(p, EXPECT.diff)), pixD);
  await shot('t12-difference');
  let sD = await c.ev('window.__t12.state()');
  check('difference-no-mutation', sD.projectStr === s0.projectStr && sD.past === s0.past && sD.future === s0.future && sD.selectedClipId === s0.selectedClipId, { projectEqual: sD.projectStr === s0.projectStr, past: sD.past, basePast: s0.past, sel: sD.selectedClipId, baseSel: s0.selectedClipId });
  log('// 5. dark');
  await c.ev('window.__t12.themeToggle()');
  await waitFor(ev, '(() => ({ ok: document.documentElement.dataset.theme === "orbit" && document.documentElement.dataset.tone === "dark", theme: document.documentElement.dataset.theme, tone: document.documentElement.dataset.tone || "" }))()', 'dark tone');
  await sleep(900);
  let uiDk = await c.ev('window.__t12.ui()');
  check('dark-keeps-compare', uiDk.pressed === 'true' && uiDk.badge && uiDk.badge.indexOf('差值 ×4') >= 0, { pressed: uiDk.pressed, badge: uiDk.badge });
  let pixDk = await waitPixels(c, EXPECT.diff, 'difference dark');
  check('difference-pixels-dark', pixDk.pts.every((p) => tol(p, EXPECT.diff)), pixDk);
  await shot('t12-difference-dark');
  await c.ev('window.__t12.open()'); await sleep(450);
  let uiPopDk = await c.ev('window.__t12.ui()'); steps.popoverDark = uiPopDk;
  check('popover-dark-fits', uiPopDk.popover && uiPopDk.popoverRect && uiPopDk.popoverRect.r <= uiPopDk.viewport.w && uiPopDk.popoverRect.b <= uiPopDk.viewport.h && uiPopDk.popoverRect.x >= 0, { rect: uiPopDk.popoverRect, viewport: uiPopDk.viewport });
  await shot('t12-compare-popover-dark');
  await c.ev('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }))'); await sleep(450);
  await c.ev('window.__t12.themeToggle()');
  await waitFor(ev, '(() => ({ ok: document.documentElement.dataset.theme === "orbit" && !document.documentElement.dataset.tone, theme: document.documentElement.dataset.theme }))()', 'light restore');
  await sleep(600);
  log('// 6. export while compare=diff is ON');
  let exportResult = await c.ev('window.__p1Test.export(' + esc(exportDir) + ', "png", 0, 2, "maya")'); steps.exportResult = exportResult;
  await sleep(600);
  let files = fs.existsSync(exportDir) ? fs.readdirSync(exportDir).sort() : [];
  steps.exportFiles = files;
  check('export-two-pngs-top-base', files.length === 2 && files.every((f) => /^top\.\d{4}\.png$/.test(f)), files);
  let expPng = null, expectedExport = null;
  if (files.length) { const b64 = fs.readFileSync(path.join(exportDir, files[0])).toString('base64'); expPng = await c.ev('window.__t12.decodePng(' + esc(b64) + ')'); expectedExport = await c.ev('window.__t12.renderExpected(0)'); }
  steps.exportPixels = { expPng, expectedExport, baseline: EXPECT.base, overlay: EXPECT.overlay, diff: EXPECT.diff };
  check('export-unaffected-by-compare', !!expPng && expPng.w === 640 && expPng.h === 360 && tol(expPng.center, EXPECT.base, 1) && !tol(expPng.center, EXPECT.overlay, 3) && !tol(expPng.center, EXPECT.diff, 3), steps.exportPixels);
  check('export-equals-baseline-renderFull', !!expPng && !!expectedExport && tol(expPng.center, expectedExport.center, 1) && tol(expectedExport.center, EXPECT.base, 1), { exp: expPng && expPng.center, rf: expectedExport && expectedExport.center });
  await shot('t12-export-with-compare-on');
  let uiAfterExport = await c.ev('window.__t12.ui()');
  check('compare-still-on-after-export', uiAfterExport.pressed === 'true' && uiAfterExport.badge && uiAfterExport.badge.indexOf('差值 ×4') >= 0, { pressed: uiAfterExport.pressed, badge: uiAfterExport.badge });
  log('// 7. off -> baseline');
  await c.ev('window.__t12.open()'); await sleep(350);
  await c.ev('window.__t12.pick("off")'); await sleep(300);
  let uiOff = await c.ev('window.__t12.ui()');
  check('off-ui-state', uiOff.pressed === 'false' && !uiOff.active && !uiOff.badge && !uiOff.popover, { pressed: uiOff.pressed, active: uiOff.active, badge: uiOff.badge, popover: uiOff.popover });
  let pixOff = await waitPixels(c, EXPECT.base, 'off baseline');
  check('off-pixels-back-to-top-A', pixOff.pts.every((p) => tol(p, EXPECT.base)), pixOff);
  await shot('t12-after-off');
  log('// 8. single-layer fallback');
  await c.ev('window.__t12.open()'); await sleep(350); await c.ev('window.__t12.pick("overlay")');
  await waitPixels(c, EXPECT.overlay, 'overlay before seek');
  await c.ev('window.__t12.seek(30)');
  let st30 = await waitFor(ev, '(() => { const s = window.__t12.state(); return { ok: s.frame === 30, frame: s.frame, shell: s.shell }; })()', 'frame 30');
  let pix30 = await waitPixels(c, EXPECT.base, 'single-layer frame 30');
  let ui30 = await c.ev('window.__t12.ui()'); steps.singleLayer = { st30, pix30, ui30 };
  check('single-layer-falls-back-to-normal', st30.frame === 30 && pix30.pts.every((p) => tol(p, EXPECT.base)) && ui30.pressed === 'true' && ui30.badge && ui30.badge.indexOf('叠画面 50%') >= 0, { frame: st30.frame, pix: pix30.pts, pressed: ui30.pressed, badge: ui30.badge });
  await shot('t12-single-layer-fallback');
  await c.ev('window.__t12.seek(0)');
  await waitFor(ev, '(() => { const s = window.__t12.state(); return { ok: s.frame === 0, frame: s.frame }; })()', 'frame 0');
  let pixBack = await waitPixels(c, EXPECT.overlay, 'overlay after back to 0');
  check('back-to-frame0-overlay-again', pixBack.pts.every((p) => tol(p, EXPECT.overlay)), pixBack.pts);
  log('// 9. review mode');
  await c.ev('window.__t12.work("审片")'); await sleep(1200);
  let sR = await c.ev('window.__t12.state()'); let uiR = await c.ev('window.__t12.ui()'); steps.review = { state: sR, ui: uiR };
  check('review-mode-keeps-compare-control', sR.shell.indexOf('review-mode') >= 0 && uiR.exists && uiR.toggleVisible && uiR.pressed === 'true' && uiR.badge && uiR.badge.indexOf('叠画面 50%') >= 0, { shell: sR.shell, exists: uiR.exists, visible: uiR.toggleVisible, pressed: uiR.pressed, badge: uiR.badge });
  let pixR = await waitPixels(c, EXPECT.overlay, 'overlay in review');
  check('review-overlay-pixels', pixR.pts.every((p) => tol(p, EXPECT.overlay)), pixR.pts);
  await shot('t12-review-compare');
  await c.ev('window.__t12.open()'); await sleep(500);
  let uiRpop = await c.ev('window.__t12.ui()');
  check('review-popover-opens', uiRpop.popover && uiRpop.options.length === 3 && uiRpop.popoverRect && uiRpop.popoverRect.r <= uiRpop.viewport.w && uiRpop.popoverRect.b <= uiRpop.viewport.h, { popover: uiRpop.popover, rect: uiRpop.popoverRect, viewport: uiRpop.viewport });
  await shot('t12-review-popover');
  await c.ev('window.__t12.pick("off")'); await sleep(350);
  let pixRoff = await waitPixels(c, EXPECT.base, 'review off');
  check('review-off-pixels', pixRoff.pts.every((p) => tol(p, EXPECT.base)), pixRoff.pts);
  await c.ev('window.__t12.work("剪辑")'); await sleep(1000);
  log('// 10. 1000x640 compact');
  psWin(1000, 640); await sleep(1100);
  let uiSmall0 = await c.ev('window.__t12.ui()'); let sSmall = await c.ev('window.__t12.state()');
  steps.small = { ui: uiSmall0, state: sSmall, innerW: await c.ev('innerWidth'), innerH: await c.ev('innerHeight'), scrollW: await c.ev('document.documentElement.scrollWidth') };
  check('small-window-1000x640', Math.abs(steps.small.innerW - 1000) <= 2 && Math.abs(steps.small.innerH - 640) <= 2 && steps.small.scrollW <= steps.small.innerW + 1 && uiSmall0.exists && uiSmall0.toggleVisible, { w: steps.small.innerW, h: steps.small.innerH, scrollW: steps.small.scrollW, visible: uiSmall0.toggleVisible });
  check('small-toggle-inside-controls', !!uiSmall0.toggleRect && !!uiSmall0.controls && uiSmall0.toggleRect.x >= uiSmall0.controls.x && uiSmall0.toggleRect.r <= uiSmall0.controls.r + 1 && uiSmall0.toggleRect.r <= uiSmall0.viewport.w, { toggle: uiSmall0.toggleRect, controls: uiSmall0.controls, viewport: uiSmall0.viewport });
  await c.ev('window.__t12.open()'); await sleep(350);
  let uiSp = await c.ev('window.__t12.ui()');
  check('small-popover-fits-viewport', uiSp.popover && uiSp.popoverRect && uiSp.popoverRect.x >= 0 && uiSp.popoverRect.r <= uiSp.viewport.w && uiSp.popoverRect.b <= uiSp.viewport.h, { rect: uiSp.popoverRect, viewport: uiSp.viewport });
  check('small-popover-not-clipped', uiSp.popover && uiSp.popoverPosition === 'fixed' && uiSp.popoverRect && uiSp.popoverRect.h >= 170 && Math.abs(uiSp.popoverRect.h - uiSp.popoverHeight) <= 2 && uiSp.popoverRect.b <= uiSp.viewport.h - 4, { rect: uiSp.popoverRect, height: uiSp.popoverHeight, scrollH: uiSp.popoverScrollH, position: uiSp.popoverPosition });
  await shot('t12-1000x640-popover');
  await c.ev('window.__t12.pick("overlay")'); await sleep(300);
  let pixSm = await waitPixels(c, EXPECT.overlay, 'small overlay');
  check('small-overlay-pixels', pixSm.pts.every((p) => tol(p, EXPECT.overlay)), pixSm.pts);
  await shot('t12-1000x640-overlay');
  await c.ev('window.__t12.open()'); await sleep(300); await c.ev('window.__t12.pick("off")'); await sleep(300);
  log('// 11. invariants after all');
  let sEnd = await c.ev('window.__t12.state()'); let uiEnd = await c.ev('window.__t12.ui()');
  steps.end = { state: sEnd, ui: uiEnd };
  check('end-state-restored-no-mutation', sEnd.projectStr === s0.projectStr && sEnd.past === s0.past && sEnd.future === s0.future && sEnd.selectedClipId === s0.selectedClipId && sEnd.selectedTrackId === s0.selectedTrackId, { projectEqual: sEnd.projectStr === s0.projectStr, past: sEnd.past, basePast: s0.past, future: sEnd.future, frame: sEnd.frame });
  check('end-compare-off', uiEnd.pressed === 'false' && !uiEnd.badge && !uiEnd.popover, { pressed: uiEnd.pressed, badge: uiEnd.badge, popover: uiEnd.popover });
  await waitPixels(c, EXPECT.base, 'final baseline');
  check('no-runtime-problems', problems.length === 0, problems.slice(0, 5));
}
try { await run(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
try { if (c0()) await c0().send('Browser.close'); } catch {}
function c0() { return null; }
await sleep(900);
try { if (child && !child.killed) child.kill(); } catch {}
try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {}
results.summary = { checks: checks.length, failed: checks.filter((x) => !x.pass).length, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't12-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T12_RESULT ' + JSON.stringify(results.summary));
process.exit(results.summary.failed ? 1 : 0);
