// T14 验证：超级键（绿幕/蓝幕色键抠像）——面板、像素、撤销、整轨、持久化、PNG 导出、MOV 直通守卫。
// 用法：node demo/tools/t14-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9460), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T14_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't14-userdata');
const movUserData = path.join(OUT, 't14-mov-userdata');
const assetsDir = path.join(OUT, 't14-assets');
const exportRoot = path.join(OUT, 't14-export');
const exportDir = path.join(exportRoot, 'png');
const movDir = path.join(exportRoot, 'mov');
const LOGFILE = path.join(OUT, 't14-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + String.fromCharCode(10)); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : ' :: ' + JSON.stringify(detail))); };
for (const d of [userData, movUserData, exportRoot, assetsDir]) fs.rmSync(d, { recursive: true, force: true });
for (const d of [path.join(userData, 'session-cache'), movUserData, exportDir, movDir, assetsDir]) fs.mkdirSync(d, { recursive: true });
// ---- PNG 生成（RGBA）----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0); return Buffer.concat([len, td, crc]); }
function rgbaPng(w, h, paint) { const stride = w * 4 + 1; const raw = Buffer.alloc(stride * h); for (let y = 0; y < h; y++) { raw[y * stride] = 0; for (let x = 0; x < w; x++) { const c = paint(x, y); const i = y * stride + 1 + x * 4; raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2]; raw[i + 3] = 255; } } const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); }
const C = { green: [0, 177, 64], bg: [30, 80, 220], white: [230, 230, 230], red: [220, 40, 40], skin: [224, 172, 140], spill: [180, 190, 120], cloth: [90, 180, 90], blue: [0, 71, 187] };
const inR = (x, y, x0, y0, x1, y1) => x >= x0 && x < x1 && y >= y0 && y < y1;
function paintGreen(x, y) { if (inR(x, y, 40, 30, 120, 90)) return C.white; if (inR(x, y, 140, 30, 200, 90)) return C.red; if (inR(x, y, 40, 100, 120, 150)) return C.skin; if (inR(x, y, 230, 40, 300, 100)) return C.spill; if (inR(x, y, 230, 110, 300, 160)) return C.cloth; return C.green; }
function paintBlue(x, y) { if (inR(x, y, 40, 30, 120, 90)) return C.white; if (inR(x, y, 140, 30, 200, 90)) return C.red; return C.blue; }
function paintBg(x, y) { return C.bg; }
fs.writeFileSync(path.join(assetsDir, 'green_0001.png'), rgbaPng(320, 180, paintGreen));
fs.writeFileSync(path.join(assetsDir, 'blue_0001.png'), rgbaPng(320, 180, paintBlue));
fs.writeFileSync(path.join(assetsDir, 'bg_0001.png'), rgbaPng(320, 180, paintBg));
function imgSource(id, name, file, w, h) { const f = path.join(assetsDir, file); const u = 'file:///' + f; const a = { id: 'a-' + name, frameNumber: 1, name: file, ext: 'png', path: f, url: u, thumbUrl: u, width: w, height: h, size: fs.statSync(f).size }; return { id, type: 'images', name, prefix: name + '_', fps: '24', fpsValue: 24, width: w, height: h, defaultHold: 1, alignment: 'automatic', assets: [a], missingFrames: [], missingCount: 0 }; }
const base = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const clipGreen = { ...base, id: 'green-clip', name: '绿幕镜头', type: 'images', sourceId: 'src-green', start: 0, duration: 6, inFrame: 1, outFrame: 1, holds: { 'a-green': 6 } };
const clipGreen2 = { ...base, id: 'green2-clip', name: '绿幕镜头二', type: 'images', sourceId: 'src-green', start: 6, duration: 6, inFrame: 1, outFrame: 1, holds: { 'a-green': 6 } };
const clipBlue = { ...base, id: 'blue-clip', name: '蓝幕镜头', type: 'images', sourceId: 'src-blue', start: 12, duration: 6, inFrame: 1, outFrame: 1, holds: { 'a-blue': 6 } };
const clipBg = { ...base, id: 'bg-clip', name: '蓝色底板', type: 'images', sourceId: 'src-bg', start: 0, duration: 18, inFrame: 1, outFrame: 1, holds: { 'a-bg': 18 } };
const project = { version: 1, name: 'T14 超级键自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [imgSource('src-green', 'green', 'green_0001.png', 320, 180), imgSource('src-blue', 'blue', 'blue_0001.png', 320, 180), imgSource('src-bg', 'bg', 'bg_0001.png', 320, 180)], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clipGreen, clipGreen2] }, { id: 'tv3', type: 'video', name: '视频 3', muted: false, volume: 100, clips: [clipBlue] }, { id: 'tv4', type: 'video', name: '视频 4', muted: false, volume: 100, clips: [clipBg] }, { id: 'ta1', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
fs.writeFileSync(path.join(movUserData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
const PTS = [[40, 40], [160, 120], [340, 120], [160, 260], [530, 140], [530, 260]];
const NAMES = ['greenArea', 'white', 'red', 'skin', 'spill', 'cloth'];
const near = (a, b, t = 4) => Array.isArray(a) && a.length >= 3 && Math.abs(a[0] - b[0]) <= t && Math.abs(a[1] - b[1]) <= t && Math.abs(a[2] - b[2]) <= t;
const pick = (arr, idx) => arr && arr[idx] ? arr[idx] : null;
let child = null;
function launch(ud) {
  const env = { ...process.env, PT_USER_DATA: ud, PT_APP_ROOT: ROOT }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore', detached: false });
}
async function connect() {
  let page = null; for (let i = 0; i < 100; i++) { await sleep(350); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) break; } catch {} }
  if (!page) throw new Error('no main page at ' + PORT);
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails && m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log:' + (m.params.entry.text || '').slice(0, 200)); });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 60000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result ? r.result.value : undefined; };
  const shot = async (name) => { await sleep(300); const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); log('SHOT ' + name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, page, close: () => { try { ws.close(); } catch {} } };
}
function psWin(w, h) {
  const ow = Math.round(w + 16), oh = Math.round(h + 8);
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T14 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32T14]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32T14]::SetWindowPos($p.MainWindowHandle,[IntPtr](-1),10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
  try { spawnSync('powershell', ['-NoProfile', '-STA', '-Command', cmd], { encoding: 'utf8', timeout: 8000 }); } catch {}
}
async function waitFor(ev, fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await ev(fn); if (last && (typeof last !== 'object' || last.ok !== false)) return last; } catch (e) { last = { error: String(e) }; } await sleep(220); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
async function recover(c) { let clicked = false; for (let i = 0; i < 40; i++) { const b = await c.ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "恢复"); if (b) { b.click(); return true; } return false; })()'); if (b) { clicked = true; break; } await sleep(250); } log('recover clicked=' + clicked); if (clicked) await sleep(1900); return clicked; }
function pageHelpers() {
  window.__T14_PTS = [[40, 40], [160, 120], [340, 120], [160, 260], [530, 140], [530, 260]];
  window.__T14_NAMES = ['greenArea', 'white', 'red', 'skin', 'spill', 'cloth'];
  const q = (sel) => document.querySelector(sel);
  const findClip = (p, id) => { let c = null; for (const t of p.tracks) for (const x of t.clips) if (x.id === id) c = x; return c; };
  window.__t14 = {
    state: () => { const s = window.__p1Test.store.getState(); const p = s.project; const g = findClip(p, 'green-clip'); const g2 = findClip(p, 'green2-clip'); const b = findClip(p, 'blue-clip'); const bg = findClip(p, 'bg-clip'); return { mode: s.editorMode, theme: document.documentElement.dataset.theme || '', tone: document.documentElement.dataset.tone || '', frame: p.currentFrame, selectedClipId: s.selectedClipId || null, selectedTrackId: s.selectedTrackId || null, past: s.history.past.length, future: s.history.future.length, green: g ? (g.chromaKey || null) : null, green2: g2 ? (g2.chromaKey || null) : null, blue: b ? (b.chromaKey || null) : null, bg: bg ? (bg.chromaKey || null) : null, projectName: p.name }; },
    panel: () => { const root = q('[data-chroma-panel]'); if (!root) return { exists: false }; const sw = q('[data-ck-enable]'); const ci = q('[data-ck-color]'); const cl = q('[data-ck-clear]'); const r = root.getBoundingClientRect(); const sliders = {}; for (const i of document.querySelectorAll('[data-ck-slider]')) sliders[i.getAttribute('data-ck-slider')] = i.value; const act = []; for (const b of document.querySelectorAll('[data-ck-target]')) if (b.classList.contains('active')) act.push(b.getAttribute('data-ck-target')); const tabs = []; for (const b of document.querySelectorAll('.inspector-tabs button')) tabs.push(b.textContent.trim()); const pres = []; for (const b of document.querySelectorAll('[data-ck-preset]')) pres.push(b.getAttribute('data-ck-preset') + ':' + b.getAttribute('aria-pressed')); return { exists: true, empty: !!q('.ck-empty'), enabled: sw ? sw.getAttribute('aria-checked') : null, enabledAttr: sw ? sw.getAttribute('data-ck-enabled') : null, targetActive: act, targetLabel: q('[data-ck-target-label]') ? q('[data-ck-target-label]').textContent.trim() : '', presets: pres, color: ci ? ci.value : null, sliders, clearDisabled: cl ? cl.disabled : null, notice: q('[data-ck-notice]') ? q('[data-ck-notice]').textContent.trim() : '', tabs, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, scrollH: root.scrollHeight }; },
    samples: async (frame) => { const p = window.__p1Test.store.getState().project; const cv = await window.__p1Test.compositor.renderFull(p, frame === undefined ? p.currentFrame : frame, true, false); const x = cv.getContext('2d'); const vals = []; for (const pt of window.__T14_PTS) vals.push(Array.from(x.getImageData(pt[0], pt[1], 1, 1).data)); return { w: cv.width, h: cv.height, values: vals }; },
    ensureUi: () => { const st = window.__p1Test.store.getState(); if (st.editorMode !== 'edit') { for (const b of document.querySelectorAll('.workspace-switch button')) { if (b.textContent.trim() === '剪辑') { b.click(); break; } } } if (!q('.inspector')) { const b = q('button[title="显示/隐藏检查器"]'); if (b) b.click(); } if (!q('.timeline-pane')) { const b = q('button[title="显示/隐藏时间线"]'); if (b) b.click(); } return true; },
    tab: (text) => { for (const b of document.querySelectorAll('.inspector-tabs button')) { if (b.textContent.trim() === text) { b.click(); return true; } } return false; },
    selectClip: (id) => { const el = q('[data-clip-id="' + id + '"]'); if (!el) return false; const r = el.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }; el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 }))); return true; },
    selectTrack: (id) => { const el = q('.track-header[data-track-id="' + id + '"]'); if (!el) return false; el.click(); return true; },
    seek: (f) => { window.__p1Test.store.getState().setCurrentFrame(f); return true; },
    undo: () => { window.__p1Test.store.getState().undo(); return true; },
    redo: () => { window.__p1Test.store.getState().redo(); return true; },
    clickPreset: (k) => { const b = q('[data-ck-preset="' + k + '"]'); if (!b) return false; b.click(); return true; },
    clickTarget: (k) => { const b = q('[data-ck-target="' + k + '"]'); if (!b) return false; b.click(); return true; },
    clickClear: () => { const b = q('[data-ck-clear]'); if (!b) return false; b.click(); return true; },
    setRange: (k, v) => { const el = q('[data-ck-slider="' + k + '"]'); if (!el) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, String(v)); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; },
    themeToggle: () => { const b = q('.theme-toggle'); if (b) { b.click(); return true; } return false; },
    save: async () => { const p = window.__p1Test.store.getState().project; try { await window.api.p1.saveSession(p); return true; } catch (e) { return String(e); } },
    comparePng: async (b64, frame) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); const ex = x.getImageData(0, 0, c.width, c.height); const p = window.__p1Test.store.getState().project; const ref = await window.__p1Test.compositor.renderFull(p, frame, false, false); const rx = ref.getContext('2d').getImageData(0, 0, ref.width, ref.height); const pts = []; for (const pt of window.__T14_PTS) pts.push(Array.from(x.getImageData(pt[0], pt[1], 1, 1).data)); if (rx.width !== ex.width || rx.height !== ex.height) return { sizeError: true, exportW: ex.width, exportH: ex.height, refW: rx.width, refH: rx.height, pts }; let maxDiff = 0; let diffPixels = 0; for (let i = 0; i < ex.data.length; i += 4) { let d = 0; for (let k = 0; k < 4; k++) { const v = Math.abs(ex.data[i + k] - rx.data[i + k]); if (v > d) d = v; } if (d > 0) { diffPixels++; if (d > maxDiff) maxDiff = d; } } return { w: ex.width, h: ex.height, maxDiff, diffPixels, pts }; },
    exportPng: async (dir, start, end) => { try { const r = await window.__p1Test.export(dir, 'png', start, end, 'maya'); return { ok: true, outputPath: r && r.outputPath || null, frames: r && r.frames != null ? r.frames : null }; } catch (e) { return { ok: false, error: String(e) }; } },
    exportMov: async (file) => { try { const r = await window.__p1Test.export(file, 'mov', 0, 6, 'maya', undefined); return { ok: true, outputPath: r && r.outputPath || null, frames: r && r.frames != null ? r.frames : null }; } catch (e) { return { ok: false, error: String(e && e.stack ? e.stack : e) }; } },
    setKeyOnClip: (id, key) => { window.__p1Test.store.getState().setClipChromaKey(id, key); return true; }
  };
  return true;
}
const HELPERS = '(' + pageHelpers.toString() + ')()';
async function bootPhase(ud) {
  log('launch ' + ud); launch(ud); const c = await connect();
  await waitFor(c.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store && window.__p1Test.compositor))()', 'app ready', 30000);
  await sleep(300); psWin(1280, 800); await sleep(1200); await c.ev(HELPERS); await recover(c); await c.ev('window.__t14.ensureUi()'); await sleep(700); return c;
}
function readSession(ud) { try { return JSON.parse(fs.readFileSync(path.join(ud, 'session-cache/session.json'), 'utf8')); } catch (e) { return null; } }
function walk(dir, out) { if (!fs.existsSync(dir)) return out || []; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, out); else if (out) out.push(f); } return out || []; }
function sampleMovFrame(file) { const ff = path.join(ROOT, 'resources/ffmpeg/ffmpeg.exe'); const r = spawnSync(ff, ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { maxBuffer: 20 * 1024 * 1024 }); if (r.status !== 0) return { error: String(r.stderr || '').slice(0, 300) }; const buf = r.stdout; const px = (x, y) => { const i = (y * 640 + x) * 3; return i + 2 < buf.length ? [buf[i], buf[i + 1], buf[i + 2]] : null; }; return { bytes: buf.length, redBar: px(24, 90), greenBar: px(160, 90), greenBar2: px(180, 270), yellowBar: px(260, 90) }; }
async function runPhaseOne() {
  let c = await bootPhase(userData);
  let s = await c.ev('window.__t14.state()'); steps.recovered = s;
  check('recovered-seed', s && s.projectName === 'T14 超级键自测', s);
  check('edit-mode', s && s.mode === 'edit', s && s.mode);
  await sleep(500);
  steps.selectGreen = await c.ev('window.__t14.selectClip("green-clip")'); await sleep(500);
  steps.tabKey = await c.ev('window.__t14.tab("抠像")'); await sleep(600);
  let p = await c.ev('window.__t14.panel()'); steps.panelInitial = p;
  check('key-tab-exists', steps.tabKey === true && p.exists === true, p);
  check('tabs-six', p.tabs.indexOf('效果') >= 0 && p.tabs.indexOf('抠像') >= 0 && p.tabs.length === 6, p.tabs);
  check('initial-key-off', p.enabled === 'false' && p.enabledAttr === 'false' && p.color === '#00b140' && p.sliders.tolerance === '44' && p.sliders.softness === '14' && p.sliders.spill === '60' && p.clearDisabled === true, p);
  check('initial-clip-target', p.targetActive.indexOf('clip') >= 0 || p.targetActive.indexOf('auto') >= 0, p.targetActive);
  let s0 = await c.ev('window.__t14.samples(0)'); steps.samplesInitial = s0;
  check('baseline-green-opaque', near(s0.values[0], [0, 177, 64]) && near(s0.values[1], [230, 230, 230]) && near(s0.values[2], [220, 40, 40]) && near(s0.values[3], [224, 172, 140]) && near(s0.values[4], [180, 190, 120]) && near(s0.values[5], [90, 180, 90]), s0.values);
  await c.shot('t14-key-panel-initial');
  steps.clickGreen = await c.ev('window.__t14.clickPreset("green")');
  await waitFor(c.ev, '(() => { const s = window.__t14.state(); return !!(s.green && s.green.enabled && s.green.color === "#00B140"); })()', 'green key applied');
  await sleep(700);
  let s1 = await c.ev('window.__t14.state()'); steps.afterGreen = s1;
  check('green-preset-state', !!(s1.green && s1.green.enabled === true && s1.green.color === '#00B140' && s1.green.tolerance === 44 && s1.green.softness === 14 && s1.green.spill === 60), s1.green);
  check('green-history-once', s1.past === steps.recovered.past + 1, { before: steps.recovered.past, after: s1.past });
  check('green-selection-unchanged', s1.selectedClipId === 'green-clip', s1.selectedClipId);
  let g1 = await c.ev('window.__t14.samples(0)'); steps.samplesGreen = g1;
  check('green-keyed-through', near(g1.values[0], [30, 80, 220], 3), g1.values[0]);
  check('green-subject-white-kept', near(g1.values[1], [230, 230, 230], 3), g1.values[1]);
  check('green-subject-red-kept', near(g1.values[2], [220, 40, 40], 3), g1.values[2]);
  check('green-subject-skin-kept', near(g1.values[3], [224, 172, 140], 3), g1.values[3]);
  check('green-spill60', near(g1.values[4], [180, 184, 120], 3), g1.values[4]);
  check('green-cloth-keyed', near(g1.values[5], [30, 80, 220], 3), g1.values[5]);
  let p1 = await c.ev('window.__t14.panel()'); steps.panelGreen = p1;
  check('panel-on-after-preset', p1.enabled === 'true' && p1.color === '#00b140' && p1.presets.indexOf('green:true') >= 0 && p1.clearDisabled === false, { enabled: p1.enabled, color: p1.color, presets: p1.presets, clear: p1.clearDisabled, rect: p1.rect });
  await c.shot('t14-key-green');
  // ---- 溢色抑制滑块 ----
  await sleep(700); await c.ev('window.__t14.setRange("spill", 0)'); await sleep(750);
  let ss = await c.ev('window.__t14.state()'); let sv = await c.ev('window.__t14.samples(0)');
  check('spill-0-green-restored', ss.green.spill === 0 && near(sv.values[4], [180, 190, 120], 3), { spill: ss.green.spill, px: sv.values[4], past: ss.past });
  await c.ev('window.__t14.undo()'); await sleep(650); ss = await c.ev('window.__t14.state()'); sv = await c.ev('window.__t14.samples(0)');
  check('spill-undo', ss.green.spill === 60 && near(sv.values[4], [180, 184, 120], 3), { spill: ss.green.spill, px: sv.values[4] });
  await c.ev('window.__t14.redo()'); await sleep(650); ss = await c.ev('window.__t14.state()'); sv = await c.ev('window.__t14.samples(0)');
  check('spill-redo', ss.green.spill === 0 && near(sv.values[4], [180, 190, 120], 3), { spill: ss.green.spill, px: sv.values[4] });
  await c.ev('window.__t14.setRange("spill", 100)'); await sleep(750); ss = await c.ev('window.__t14.state()'); sv = await c.ev('window.__t14.samples(0)');
  check('spill-100-flattened', ss.green.spill === 100 && near(sv.values[4], [180, 180, 120], 3), { spill: ss.green.spill, px: sv.values[4] });
  await c.ev('window.__t14.setRange("spill", 60)'); await sleep(750);
  // ---- 容差 / 柔边 ----
  await c.ev('window.__t14.setRange("tolerance", 25)'); await sleep(750);
  let ct = await c.ev('window.__t14.state()'); let cv = await c.ev('window.__t14.samples(0)'); steps.tolerance25 = { key: ct.green, px: cv.values };
  check('tolerance-25-cloth-visible', ct.green.tolerance === 25 && near(cv.values[0], [30, 80, 220], 3) && near(cv.values[4], [180, 184, 120], 3) && near(cv.values[5], [90, 126, 90], 4), { tol: ct.green.tolerance, px: cv.values });
  await c.shot('t14-key-tolerance');
  await c.ev('window.__t14.setRange("softness", 100)'); await sleep(750);
  let csoft = await c.ev('window.__t14.state()'); let cvs = await c.ev('window.__t14.samples(0)'); steps.softness100 = { key: csoft.green, px: cvs.values };
  check('softness-100-cloth-blended', csoft.green.softness === 100 && csoft.green.tolerance === 25 && cvs.values[5][0] >= 32 && cvs.values[5][0] <= 58 && cvs.values[5][1] >= 78 && cvs.values[5][1] <= 112 && cvs.values[5][2] >= 195 && cvs.values[5][2] <= 218, cvs.values[5]);
  await c.shot('t14-key-softness');
  await c.ev('window.__t14.undo()'); await sleep(650); let su = await c.ev('window.__t14.state()'); let vu = await c.ev('window.__t14.samples(0)');
  check('softness-undo', su.green.softness === 14 && near(vu.values[5], [90, 126, 90], 4), { soft: su.green.softness, px: vu.values[5] });
  await c.ev('window.__t14.undo()'); await sleep(650); su = await c.ev('window.__t14.state()'); vu = await c.ev('window.__t14.samples(0)');
  check('tolerance-undo', su.green.tolerance === 44 && near(vu.values[5], [30, 80, 220], 3), { tol: su.green.tolerance, px: vu.values[5] });
  await c.ev('window.__t14.redo()'); await sleep(650); su = await c.ev('window.__t14.state()'); vu = await c.ev('window.__t14.samples(0)');
  check('tolerance-redo', su.green.tolerance === 25 && near(vu.values[5], [90, 126, 90], 4), { tol: su.green.tolerance, px: vu.values[5] });
  await sleep(700); await c.ev('window.__t14.clickPreset("green")'); await sleep(750);
  su = await c.ev('window.__t14.state()'); vu = await c.ev('window.__t14.samples(0)');
  check('reset-green-defaults', su.green.tolerance === 44 && su.green.softness === 14 && su.green.spill === 60 && near(vu.values[5], [30, 80, 220], 3), { key: su.green, px: vu.values[5] });
  // ---- 深色截图 ----
  await c.ev('window.__t14.themeToggle()'); await sleep(800); let sd = await c.ev('window.__t14.state()');
  check('dark-key-panel', sd.theme === 'orbit' && sd.tone === 'dark', { theme: sd.theme, tone: sd.tone });
  await c.shot('t14-key-green-dark');
  await c.ev('window.__t14.themeToggle()'); await sleep(700);
  // ---- 整轨 ----
  await sleep(400); steps.selectTrackTv1 = await c.ev('window.__t14.selectTrack("tv1")'); await sleep(500); await c.ev('window.__t14.tab("抠像")'); await sleep(650);
  let pt = await c.ev('window.__t14.panel()'); steps.panelTrackBefore = pt; let stt = await c.ev('window.__t14.state()');
  check('track-auto-target', stt.selectedTrackId === 'tv1' && stt.selectedClipId === null && pt.exists && (pt.targetActive.indexOf('auto') >= 0 || pt.targetActive.indexOf('track') >= 0), { sel: [stt.selectedTrackId, stt.selectedClipId], target: pt.targetActive, label: pt.targetLabel });
  let pre6 = await c.ev('window.__t14.samples(6)'); steps.trackBeforeFrame6 = pre6;
  check('track-before-second-clip-unkeyed', near(pre6.values[0], [0, 177, 64], 3) && near(pre6.values[1], [230, 230, 230], 3), pre6.values);
  await c.ev('window.__t14.clickPreset("green")');
  await waitFor(c.ev, '(() => { const s = window.__t14.state(); return !!(s.green2 && s.green2.enabled && s.green2.color === "#00B140"); })()', 'track green applied'); await sleep(750);
  let st2 = await c.ev('window.__t14.state()'); let post6 = await c.ev('window.__t14.samples(6)'); steps.trackAfter = { state: st2, px6: post6.values };
  check('track-applies-both-green-clips', st2.green && st2.green.enabled && st2.green2 && st2.green2.enabled && st2.green2.color === '#00B140' && st2.bg === null, { g: st2.green, g2: st2.green2, bg: st2.bg });
  check('track-second-clip-now-keyed', near(post6.values[0], [30, 80, 220], 3) && near(post6.values[1], [230, 230, 230], 3) && near(post6.values[3], [224, 172, 140], 3), post6.values);
  await c.ev('window.__t14.seek(6)'); await sleep(650); await c.shot('t14-key-track');
  await c.ev('window.__t14.undo()'); await sleep(700); let st3 = await c.ev('window.__t14.state()'); let u6 = await c.ev('window.__t14.samples(6)');
  check('track-undo-single-step', !!st3.green && st3.green.enabled === true && st3.green2 === null && near(u6.values[0], [0, 177, 64], 3), { g: st3.green, g2: st3.green2, px: u6.values[0] });
  await c.ev('window.__t14.redo()'); await sleep(700); let st4 = await c.ev('window.__t14.state()'); let r6 = await c.ev('window.__t14.samples(6)');
  check('track-redo', !!(st4.green2 && st4.green2.enabled) && near(r6.values[0], [30, 80, 220], 3), { g2: st4.green2, px: r6.values[0] });
  // ---- 音频轨空态 ----
  await c.ev('window.__t14.selectTrack("ta1")'); await sleep(500); await c.ev('window.__t14.tab("抠像")'); await sleep(650);
  let pa = await c.ev('window.__t14.panel()'); steps.panelAudio = pa;
  check('audio-track-empty-state', pa.exists && pa.empty === true && pa.enabled === null && pa.clearDisabled === null, { empty: pa.empty, enabled: pa.enabled, clear: pa.clearDisabled, notice: pa.notice });
  await c.shot('t14-key-audio-disabled');
  // ---- 蓝幕 ----
  steps.selectBlue = await c.ev('window.__t14.selectClip("blue-clip")'); await sleep(500); await c.ev('window.__t14.tab("抠像")'); await sleep(500); await c.ev('window.__t14.seek(12)'); await sleep(700);
  await c.ev('window.__t14.clickTarget("clip")'); await sleep(500);
  let pb = await c.ev('window.__t14.panel()'); let sb = await c.ev('window.__t14.state()'); let bpre = await c.ev('window.__t14.samples(12)'); steps.blueBefore = { panel: pb, state: { blue: sb.blue, selectedClipId: sb.selectedClipId }, px: bpre.values };
  check('blue-before-opaque', pb.exists && pb.enabled === 'false' && pb.targetActive.indexOf('clip') >= 0 && sb.blue === null && near(bpre.values[0], [0, 71, 187], 4) && near(bpre.values[1], [230, 230, 230], 3) && near(bpre.values[2], [220, 40, 40], 3), steps.blueBefore);
  await c.ev('window.__t14.clickPreset("blue")');
  await waitFor(c.ev, '(() => { const s = window.__t14.state(); return !!(s.blue && s.blue.enabled && s.blue.color === "#0047BB"); })()', 'blue key applied'); await sleep(750);
  let sblue = await c.ev('window.__t14.state()'); let bafter = await c.ev('window.__t14.samples(12)'); steps.blueAfter = { blue: sblue.blue, px: bafter.values };
  check('blue-preset-state', !!(sblue.blue && sblue.blue.enabled && sblue.blue.color === '#0047BB' && sblue.blue.tolerance === 44 && sblue.blue.softness === 14 && sblue.blue.spill === 60), sblue.blue);
  check('blue-keyed-through', near(bafter.values[0], [30, 80, 220], 3), bafter.values[0]);
  check('blue-subject-white-kept', near(bafter.values[1], [230, 230, 230], 3), bafter.values[1]);
  check('blue-subject-red-kept', near(bafter.values[2], [220, 40, 40], 3), bafter.values[2]);
  await c.shot('t14-key-blue');
  // ---- 清除 / 撤销 ----
  await sleep(400); let pc = await c.ev('window.__t14.panel()');
  check('panel-blue-active', pc.enabled === 'true' && pc.color === '#0047bb' && pc.presets.indexOf('blue:true') >= 0, { enabled: pc.enabled, color: pc.color, presets: pc.presets });
  await c.ev('window.__t14.clickClear()'); await sleep(700); let scl = await c.ev('window.__t14.state()'); let clv = await c.ev('window.__t14.samples(12)');
  check('clear-restores-original', scl.blue === null && near(clv.values[0], [0, 71, 187], 4), { blue: scl.blue, px: clv.values[0] });
  await c.ev('window.__t14.undo()'); await sleep(650); scl = await c.ev('window.__t14.state()'); clv = await c.ev('window.__t14.samples(12)');
  check('clear-undo', !!(scl.blue && scl.blue.enabled) && near(clv.values[0], [30, 80, 220], 3), { blue: scl.blue, px: clv.values[0] });
  await c.ev('window.__t14.redo()'); await sleep(650); scl = await c.ev('window.__t14.state()');
  check('clear-redo', scl.blue === null, scl.blue);
  await c.ev('window.__t14.undo()'); await sleep(650);
  // ---- 保存 + 崩溃恢复持久化 ----
  await c.ev('window.__t14.seek(0)'); await sleep(500);
  let saveRes = await c.ev('window.__t14.save()'); await sleep(600); let saved = readSession(userData);
  let sc = null; if (saved && saved.project) { sc = { green: null, green2: null, blue: null }; for (const t of saved.project.tracks) for (const x of t.clips) { if (x.id === 'green-clip') sc.green = x.chromaKey || null; if (x.id === 'green2-clip') sc.green2 = x.chromaKey || null; if (x.id === 'blue-clip') sc.blue = x.chromaKey || null; } }
  steps.savedKeys = sc;
  check('saved-session-has-chroma', saveRes === true && !!sc && !!sc.green && sc.green.enabled === true && sc.green.color === '#00B140' && !!sc.green2 && sc.green2.enabled === true && !!sc.blue && sc.blue.enabled === true && sc.blue.color === '#0047BB', { saveRes, sc });
  log('simulating crash for recovery'); try { child.kill(); } catch {} await sleep(900); try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {} child = null;
  c = await bootPhase(userData);
  await waitFor(c.ev, '(() => window.__p1Test.store.getState().project.name === "T14 超级键自测")()', 'project restored'); await sleep(600);
  let sr = await c.ev('window.__t14.state()'); steps.restored = sr;
  check('restart-keeps-chroma', !!(sr.green && sr.green.enabled && sr.green.color === '#00B140' && sr.green2 && sr.green2.enabled && sr.blue && sr.blue.enabled && sr.blue.color === '#0047BB'), { g: sr.green, g2: sr.green2, b: sr.blue });
  await c.ev('window.__t14.selectClip("green-clip")'); await sleep(550); await c.ev('window.__t14.tab("抠像")'); await sleep(650);
  let pr = await c.ev('window.__t14.panel()'); let rr = await c.ev('window.__t14.samples(0)'); steps.panelRestored = pr;
  check('restart-panel-restored', pr.exists && pr.enabled === 'true' && pr.color === '#00b140' && pr.sliders.tolerance === '44' && pr.sliders.softness === '14' && near(rr.values[0], [30, 80, 220], 3) && near(rr.values[1], [230, 230, 230], 3), { enabled: pr.enabled, color: pr.color, sliders: pr.sliders, px0: rr.values[0] });
  await c.shot('t14-after-restart-green');
  // ---- PNG 导出（含抠像，预览=导出） ----
  let ex = await c.ev('window.__t14.exportPng(' + JSON.stringify(exportDir) + ', 0, 2)'); steps.pngExport = ex; await sleep(600);
  const files = fs.readdirSync(exportDir).sort(); steps.pngFiles = files;
  check('png-exported-material-names', ex.ok === true && files.length === 2 && files[0] === 'green.0001.png' && files[1] === 'green.0002.png', { ex, files });
  if (files.length) {
    const b64 = fs.readFileSync(path.join(exportDir, files[0])).toString('base64');
    let cmp = await c.ev('window.__t14.comparePng(' + JSON.stringify(b64) + ', 0)'); steps.pngCompare = cmp;
    check('png-export-keyed-points', !!cmp && cmp.pts && near(cmp.pts[0], [30, 80, 220], 3) && near(cmp.pts[1], [230, 230, 230], 3) && near(cmp.pts[3], [224, 172, 140], 3) && near(cmp.pts[4], [180, 184, 120], 3) && near(cmp.pts[5], [30, 80, 220], 3), cmp && cmp.pts);
    check('png-preview-equals-export', !!cmp && !cmp.sizeError && cmp.maxDiff <= 2 && cmp.diffPixels <= 200, { maxDiff: cmp && cmp.maxDiff, diffPixels: cmp && cmp.diffPixels, sizeError: cmp && cmp.sizeError, w: cmp && cmp.w, h: cmp && cmp.h });
  }
  await c.shot('t14-export-png-state');
  steps.closePng = true; try { await c.send('Browser.close'); } catch {} await sleep(1500); try { if (child) child.kill(); } catch {} child = null; try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {} await sleep(500);
}
async function runPhaseTwo() {
  log('phase2 mov direct guard');
  let c = await bootPhase(movUserData); await sleep(700);
  let imp = await c.ev('window.__p1Test.importVideo(' + JSON.stringify(ROOT + '/testdata/av.mp4') + ').then(() => ({ ok: true })).catch((e) => ({ ok: false, error: String(e) }))'); steps.movImport = imp; await sleep(1000);
  let ms = await c.ev('(() => { const s = window.__p1Test.store.getState(); const p = s.project; const clips = []; for (const t of p.tracks) for (const x of t.clips) clips.push({ id: x.id, type: x.type, duration: x.duration }); return { clips, name: p.name, sources: p.sources.map((x) => x.name) }; })()'); steps.movState = ms;
  check('mov-import', imp.ok === true && ms.clips.length === 1, { imp, ms });
  if (!ms.clips.length) return;
  const clipId = ms.clips[0].id;
  const baseFile = path.join(movDir, 'mov-baseline.mov');
  steps.movBaseExport = await c.ev('window.__t14.exportMov(' + JSON.stringify(baseFile) + ')'); await sleep(4000);
  await c.ev('window.__t14.setKeyOnClip(' + JSON.stringify(clipId) + ', { enabled: true, color: "#00B140", tolerance: 44, softness: 14, spill: 60 })'); await sleep(700);
  let ks = await c.ev('(() => { const p = window.__p1Test.store.getState().project; let k = null; for (const t of p.tracks) for (const x of t.clips) if (x.id === ' + JSON.stringify(clipId) + ') k = x.chromaKey || null; return k; })()'); steps.movKeyState = ks;
  check('mov-clip-key-on', !!(ks && ks.enabled && ks.color === '#00B140'), ks);
  const keyedFile = path.join(movDir, 'mov-keyed.mov');
  steps.movKeyedExport = await c.ev('window.__t14.exportMov(' + JSON.stringify(keyedFile) + ')'); await sleep(4000);
  const logs = walk(movUserData, []).filter((f) => f.endsWith('.log')); let text = ''; for (const f of logs) { try { text += fs.readFileSync(f, 'utf8'); } catch {} }
  let directBegin = 0; let directFinish = 0; let streamFinish = 0; const encoders = []; for (const l of text.split(String.fromCharCode(10))) { if (l.indexOf('export.direct.begin') >= 0) directBegin++; if (l.indexOf('export.direct.finish') >= 0) directFinish++; if (l.indexOf('export.stream.finish') >= 0) { streamFinish++; const m = l.match(/"encoder":"([^"]+)"/); if (m) encoders.push(m[1]); } }
  steps.movLog = { logCount: logs.length, directBegin, directFinish, streamFinish, encoders };
  check('mov-base-exported', steps.movBaseExport.ok === true && fs.existsSync(baseFile) && fs.statSync(baseFile).size > 1000, steps.movBaseExport);
  check('mov-keyed-exported', steps.movKeyedExport.ok === true && fs.existsSync(keyedFile) && fs.statSync(keyedFile).size > 1000, steps.movKeyedExport);
  check('mov-direct-only-baseline', directBegin === 1 && directFinish === 1, steps.movLog);
  check('mov-keyed-reencoded', directBegin === 1 && streamFinish >= 1 && encoders.indexOf('webcodecs-h264') >= 0, steps.movLog);
  const baseS = fs.existsSync(baseFile) ? sampleMovFrame(baseFile) : null; const keyS = fs.existsSync(keyedFile) ? sampleMovFrame(keyedFile) : null; steps.movBaseSample = baseS; steps.movKeyedSample = keyS;
  const isGreen = (px) => !!px && px[1] > 140 && px[1] > px[0] + 60 && px[1] > px[2] + 60;
  check('mov-base-green-bar-present', isGreen(baseS && baseS.greenBar), baseS);
  check('mov-keyed-green-bar-removed', !!keyS && !isGreen(keyS.greenBar) && keyS.greenBar && keyS.greenBar[1] < 130, keyS);
  check('mov-keyed-red-bar-kept', !!keyS && keyS.redBar && keyS.redBar[0] > 150 && keyS.redBar[0] > keyS.redBar[1] + 60, keyS && keyS.redBar);
  log('phase2 close'); try { await c.send('Browser.close'); } catch {} await sleep(1200); try { if (child) child.kill(); } catch {}
}
async function main() {
  try { await runPhaseOne(); await runPhaseTwo(); }
  catch (e) { results.fatal = String(e && e.stack ? e.stack : e); log('FATAL ' + results.fatal); }
  finally { try { if (child) child.kill(); } catch {} try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {} }
  const failed = checks.filter((x) => !x.pass).length;
  results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
  fs.writeFileSync(path.join(OUT, 't14-verify-result.json'), JSON.stringify(results, null, 2));
  console.log('T14_RESULT ' + JSON.stringify(results.summary));
  if (results.fatal) console.log('FATAL ' + results.fatal.slice(0, 3000));
  for (const x of checks.filter((x) => !x.pass)) console.log('FAILED ' + x.name + ' :: ' + JSON.stringify(x.detail).slice(0, 1200));
  process.exit(failed || results.fatal ? 1 : 0);
}
main();