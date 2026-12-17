// T18 回归（DEF-001/DEF-002/DEF-003 · T17 唯一独立画笔窗）：审片/剪辑点画笔只出现原生置顶画笔窗（?brush=1），主窗无应用内浮层；独立窗标题拖动跟手可移出主窗、工具仍可点、关闭退出且标注保留、重开恢复。
// 脚手架沿用 T11：真 Electron + CDP；用法：node demo/tools/t18-verify.mjs；输出写入 demo/tools/out/。
// T11 验证：真沉浸（无白边/标题行/底栏，贴边唤出，Esc 退出）；审片导航正常流、不遮画面/HUD、可收起并记忆；编辑浅色 Orbit 去套娃；审片保留画笔（DEF-001，1.3.2 起）、仍隐藏性能/FBX；快捷键与 T6b 在审片可用。
// 用法：node demo/tools/t11-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9480), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T18_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't18-userdata');
const LOGFILE = path.join(OUT, 't18-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : ' :: ' + JSON.stringify(detail))); };
for (const d of [userData]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
// —— 种子工程：24fps，6 张四象限序列帧；3 个片段各 48 帧（6 张各保持 8 帧）分在两条视频轨，审片序列 开场/中段/收尾 ——
const assetDir = path.join(ROOT, 'demo/tools/out/t8-assets');
const assets = [1, 2, 3, 4, 5, 6].map((i) => { const name = 'mirror_quad_' + String(i).padStart(4, '0') + '.png'; const f = path.join(assetDir, name); const u = 'file:///' + f; return { id: 'img-' + i, frameNumber: i, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 320, height: 180, size: fs.statSync(f).size }; });
const holds = Object.fromEntries(assets.map((a) => [a.id, 8]));
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const clipA = { ...cb, id: 'clip-a', name: '开场镜头', type: 'images', sourceId: 'src-img', start: 0, duration: 48, inFrame: 1, outFrame: 6, holds };
const clipB = { ...cb, id: 'clip-b', name: '中段镜头', type: 'images', sourceId: 'src-img', start: 48, duration: 48, inFrame: 1, outFrame: 6, holds };
const clipC = { ...cb, id: 'clip-c', name: '收尾镜头', type: 'images', sourceId: 'src-img', start: 96, duration: 48, inFrame: 1, outFrame: 6, holds };
const project = { version: 1, name: 'T18 审片画笔与窄窗 Maya 自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'mirror-quad', prefix: 'mirror_quad_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clipA, clipB] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [clipC] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false, reviewSequence: [{ id: 'seg-a', clipId: 'clip-a', trackId: 'tv1', in: 0, out: 48, name: '开场' }, { id: 'seg-b', clipId: 'clip-b', trackId: 'tv1', in: 0, out: 48, name: '中段' }, { id: 'seg-c', clipId: 'clip-c', trackId: 'tv2', in: 0, out: 48, name: '收尾' }] };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
let child = null, ctx = null;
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
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T18 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32T18]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32T18]::SetWindowPos($p.MainWindowHandle,[IntPtr](-1),10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
  try { spawnSync('powershell', ['-NoProfile', '-STA', '-Command', cmd], { encoding: 'utf8', timeout: 8000 }); } catch {}
}
async function boot() {
  launch(); ctx = await connect();
  await waitFor(ctx.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store && window.__p1Test.compositor))()', 'app ready', 30000);
  psWin(1280, 800); await sleep(1100);
  return ctx;
}
async function waitFor(ev, fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await ev(fn); if (last && (typeof last !== 'object' || last.ok !== false)) return last; } catch (e) { last = { error: String(e) }; } await sleep(220); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
async function recover(c) { let clicked = false; for (let i = 0; i < 40; i++) { const b = await c.ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "恢复"); if (b) { b.click(); return true; } return false; })()'); if (b) { clicked = true; break; } await sleep(250); } log('recover clicked=' + clicked); if (clicked) await sleep(1900); return clicked; }
function killProc() { try { if (child && !child.killed) child.kill(); } catch {} try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {} }
const PROBE = `(() => {
  const q = (s) => document.querySelector(s);
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) }; };
  const cs = (el, props) => { if (!el) return null; const s = getComputedStyle(el); const o = {}; props.forEach((p) => { o[p] = s[p]; }); return o; };
  const shell = q('.p1-shell'), pane = q('.viewer-pane'), wrap = q('.viewer-wrap'), dock = q('.review-dock'), head = q('.viewer-head'), foot = q('.app-foot'), topbar = q('.topbar');
  const st = window.__p1Test.store.getState();
  const playBtn = q('.transport .play') || q('.transport .play-btn');
  const frameInput = q('.frame-input') || q('.transport input[type=number]');
  const speedSel = q('.speed-select') || q('.transport select');
  const scrub = q('.immersive-scrub');
  const vc = q('.view-controls');
  return { innerW: innerWidth, innerH: innerHeight, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
    shellClass: shell ? shell.className : '', theme: document.documentElement.dataset.theme || '', tone: document.documentElement.dataset.tone || '', mode: st.editorMode,
    rects: { pane: r(pane), wrap: r(wrap), dock: r(dock), head: r(head), foot: r(foot), hud: r(q('.viewer-hud')), topbar: r(topbar), transport: r(q('.transport')), scrub: r(scrub), timeline: r(q('.timeline-pane')), inspector: r(q('.inspector')) },
    paneCS: cs(pane, ['paddingTop', 'paddingLeft', 'borderTopWidth', 'borderTopLeftRadius', 'backgroundColor', 'backgroundImage', 'boxShadow', 'colorScheme']),
    wrapCS: cs(wrap, ['borderTopWidth', 'borderTopLeftRadius', 'backgroundColor', 'boxShadow']),
    headDisplay: head ? getComputedStyle(head).display : null, footDisplay: foot ? getComputedStyle(foot).display : null,
    topbarCS: cs(topbar, ['opacity', 'transform', 'pointerEvents']), scrubDisplay: scrub ? getComputedStyle(scrub).display : null,
    titleColor: q('.viewer-title') ? getComputedStyle(q('.viewer-title')).color : null,
    playCS: cs(playBtn, ['backgroundColor', 'color']), frameCS: cs(frameInput, ['backgroundColor', 'color']), speedCS: cs(speedSel, ['backgroundColor', 'color']),
    dock: dock ? { rect: r(dock), position: getComputedStyle(dock).position, cls: dock.className, text: dock.textContent.replace(/\\s+/g, ' ').trim(), expanded: [...dock.querySelectorAll('button')].map((b) => ({ text: b.textContent.trim(), ariaExpanded: b.getAttribute('aria-expanded'), ariaLabel: b.getAttribute('aria-label'), title: b.title })) } : null,
    queueHud: document.querySelectorAll('.queue-hud').length,
    controls: vc ? [...vc.querySelectorAll('button')].map((b) => ({ text: b.textContent.trim(), aria: b.getAttribute('aria-label'), title: b.title, display: getComputedStyle(b).display })) : [],
    brushTools: document.querySelectorAll('[data-brush-toolbox]').length, perfOverlays: document.querySelectorAll('.perf-overlay').length,
    doc: { cw: document.documentElement.clientWidth, ch: document.documentElement.clientHeight, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, htmlOverflow: getComputedStyle(document.documentElement).overflow, bodyOverflow: getComputedStyle(document.body).overflow },
    chrome: { topbar: topbar ? { s: topbar.scrollWidth, c: topbar.clientWidth } : null, transport: q('.transport') ? { s: q('.transport').scrollWidth, c: q('.transport').clientWidth } : null },
    frame: st.project ? st.project.currentFrame : -1, layout: st.project ? (st.project.viewportLayout || 1) : 0, lsDock: localStorage.getItem('p12.reviewDockCollapsed'), lsWs: localStorage.getItem('p12.workspace'),
  };
})()`;
const KEY = (key, code, extra) => `window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, bubbles: true, cancelable: true }, ${JSON.stringify(extra || {})})))`;
async function probe(c) { return c.ev(PROBE); }
async function clickText(c, sel, text) { return c.ev(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)}); if (!el) return false; el.click(); return true; })()`); }
async function ensureEdit(c) {
  let p = await probe(c);
  if (p.mode !== 'edit' || !p.shellClass.includes('review-mode') === false) { /* noop */ }
  if (!p.shellClass.includes('review-mode')) {
    if (!p.rects.timeline) { await c.ev('(() => { const b = document.querySelector("button[title=\\"显示/隐藏时间线\\"]"); if (b) b.click(); return !!b; })()'); await sleep(450); }
    if (!p.rects.inspector) { await c.ev('(() => { const b = document.querySelector("button[title=\\"显示/隐藏检查器\\"]"); if (b) b.click(); return !!b; })()'); await sleep(450); }
    p = await probe(c);
  }
  if (p.shellClass.includes('review-mode')) { await clickText(c, '.workspace-switch button', '剪辑'); await sleep(800); p = await probe(c); }
  return p;
}
async function ensureReview(c) {
  let p = await probe(c);
  if (!p.shellClass.includes('review-mode')) { await clickText(c, '.workspace-switch button', '审片'); await sleep(800); p = await probe(c); }
  return p;
}
const overlap = (a, b) => !!a && !!b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function readState() {
  const q = (s) => document.querySelector(s);
  const R = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
  const topbar = q('.topbar'), badge = q('.maya-badge'), vc = q('.view-controls'), overlay = q('.paint-overlay'), shell = q('.p1-shell'), st = window.__p1Test.store.getState(), pj = st.project;
  const kids = topbar ? Array.from(topbar.children).filter((el) => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && b.width > 0 && b.height > 0; }).map((el) => ({ cls: String(el.className).slice(0, 60), r: R(el) })) : [];
  const overlaps = [];
  for (let i = 0; i < kids.length; i++) { for (let j = i + 1; j < kids.length; j++) { const a = kids[i].r, b = kids[j].r; if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) overlaps.push([kids[i].cls, kids[j].cls]); } }
  let canvasInk = null, cvw = null, cvh = null;
  const cv = overlay ? overlay.querySelector('canvas') : null;
  if (cv) { cvw = cv.width; cvh = cv.height; const cx = cv.getContext('2d'); if (cx) { const d = cx.getImageData(0, 0, cvw, cvh).data; let n = 0; for (let i = 3; i < d.length; i += 16) { if (d[i] > 0) n++; } canvasInk = n; } }
  const badgeCS = badge ? getComputedStyle(badge) : null;
  const btns = vc ? Array.from(vc.querySelectorAll('button')).map((b) => { const s = getComputedStyle(b); return { text: b.textContent.trim(), active: b.classList.contains('active'), display: s.display, visibility: s.visibility, r: R(b), sw: b.scrollWidth, cw: b.clientWidth }; }) : [];
  const dialog = q('.settings-modal');
  const tb = badge ? badge.querySelector('.dot') : null;
  return {
    innerW: window.innerWidth, innerH: window.innerHeight, mode: st.editorMode, shellClass: shell ? shell.className : '', theme: document.documentElement.dataset.theme || '', tone: document.documentElement.dataset.tone || '',
    scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
    topbar: topbar ? { r: R(topbar), sw: topbar.scrollWidth, cw: topbar.clientWidth } : null,
    badge: badge ? { text: badge.textContent.trim(), title: badge.title, cls: badge.className, r: R(badge), display: badgeCS.display, visibility: badgeCS.visibility, opacity: badgeCS.opacity, color: badgeCS.color, bg: badgeCS.backgroundColor, dotBg: tb ? getComputedStyle(tb).backgroundColor : null, sw: badge.scrollWidth, cw: badge.clientWidth } : null,
    topOverlaps: overlaps,
    controls: vc ? { r: R(vc), sw: vc.scrollWidth, cw: vc.clientWidth, btns: btns } : null,
    brushTools: document.querySelectorAll('[data-brush-toolbox]').length,
    toolbox: (() => { const el = q('[data-brush-toolbox]'); if (!el) return null; const s = getComputedStyle(el); return { r: R(el), display: s.display, visibility: s.visibility, dock: el.dataset.brushDock || null }; })(),
    overlay: overlay ? { cls: overlay.className, r: R(overlay), active: overlay.classList.contains('active'), tip: overlay.querySelector('.paint-tip') ? overlay.querySelector('.paint-tip').textContent.trim() : '', pointerEvents: getComputedStyle(overlay).pointerEvents } : null,
    perfOverlays: document.querySelectorAll('.perf-overlay').length,
    canvasInk: canvasInk, canvasW: cvw, canvasH: cvh,
    annotations: (pj.annotations || []).map((a) => ({ id: a.id, tool: a.tool, frame: a.frame, layer: a.layer, color: a.color, width: a.width, duration: a.duration, n: a.points ? a.points.length : 0 })),
    tracks: JSON.stringify(pj.tracks), frame: pj.currentFrame, layout: pj.viewportLayout || 1,
    dialog: dialog ? { activeTab: q('.settings-nav button.active') ? q('.settings-nav button.active').textContent.trim() : '', text: dialog.textContent.replace(/\s+/g, ' ').trim().slice(0, 1600) } : null
  };
}
async function p17(c) { return c.ev('(' + readState.toString() + ')()'); }
const ctlNames = (s) => s.controls ? s.controls.btns.filter((b) => b.display !== 'none' && b.visibility !== 'hidden' && b.r.w > 0).map((b) => b.text) : [];
const ctlBtn = (s, name) => s.controls ? s.controls.btns.find((b) => b.text === name) : null;
const badgeShown = (s) => !!(s.badge && s.badge.display !== 'none' && s.badge.visibility !== 'hidden' && parseFloat(s.badge.opacity) > 0.9 && s.badge.r.w > 0 && s.badge.r.h > 0 && s.badge.r.left >= 0 && s.badge.r.right <= s.innerW + 1 && s.topbar && s.badge.r.top >= s.topbar.r.top && s.badge.r.bottom <= s.topbar.r.bottom + 1 && s.badge.text.includes('Maya') && s.badge.title.includes('双向桥') && s.badge.sw <= s.badge.cw + 1);
const badgeGeo = (s) => s.badge ? { r: s.badge.r, text: s.badge.text, title: s.badge.title, display: s.badge.display, sw: s.badge.sw, cw: s.badge.cw, topbar: s.topbar } : null;
const controlsFit = (s) => !!(s.controls && s.controls.sw <= s.controls.cw + 1 && s.controls.r.left >= 0 && s.controls.r.right <= s.innerW + 1);
const clickBadge = "(() => { const b = document.querySelector('.maya-badge'); if (!b) return false; b.click(); return true; })()";
const readMayaEnabled = (want) => "window.api.getSettings().then((s) => ({ ok: !!(s && s.maya && s.maya.enabled === " + (want ? "true" : "false") + "), enabled: s && s.maya ? !!s.maya.enabled : null }))";


async function listBrushTargets() {
  try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); return l.filter((t) => t.type === 'page' && /[?&]brush=1/.test(t.url)); } catch { return []; }
}
async function waitTargets(n, timeout = 8000) {
  const start = Date.now(); let last = -1;
  while (Date.now() - start < timeout) { const l = await listBrushTargets(); last = l.length; if (last === n) return l; await sleep(150); }
  throw new Error('WAIT_BRUSH_TARGETS ' + n + ' last=' + last);
}
async function attachBrush(bt) {
  const ws = new WebSocket(bt.webSocketDebuggerUrl); await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('brush-exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); });
  const send2 = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('BRUSH_CDP_TIMEOUT ' + method)); }, 15000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev2 = async (x) => { const r = await send2('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot2 = async (name) => { await sleep(250); const { data } = await send2('Page.captureScreenshot', { format: 'png' }); if (data) fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(data, 'base64')); shots.push('(brush)' + name); };
  await send2('Runtime.enable'); await send2('Page.enable');
  return { send2, ev2, shot2, close: () => { try { ws.close(); } catch {} } };
}
async function runT18() {
  log('launch T18'); const c = await boot(); const ev = c.ev, shot = c.shot;
  await recover(c); await sleep(500);
  let p = await probe(c);
  if (!p.shellClass.includes('review-mode')) await clickText(c, '.workspace-switch button', '审片');
  await waitFor(ev, "(() => ({ ok: document.querySelector('.p1-shell').classList.contains('review-mode') }))()", 'review-mode', 8000);
  await sleep(900);
  // 冷态：没有应用内工具箱，也没有原生画笔窗
  let cold = await p17(c); steps.cold = { brushTools: cold.brushTools, overlay: cold.overlay, targets: (await listBrushTargets()).length };
  check('t18-cold-no-inapp-toolbox-no-brush-window', cold.brushTools === 0 && steps.cold.targets === 0 && !!cold.overlay && cold.overlay.active === false, steps.cold);
  const clickedPaint = await ev("(() => { const b = Array.from(document.querySelectorAll('.view-controls button')).find((x) => x.textContent.trim() === '画笔'); if (!b) return false; b.click(); return true; })()");
  steps.clickedPaint = clickedPaint;
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'overlay active', 6000);
  let ts = await waitTargets(1); await sleep(600);
  let s1 = await p17(c); steps.opened = { targets: ts.map((t) => ({ url: t.url, title: t.title })), state: { brushTools: s1.brushTools, overlay: s1.overlay, controls: ctlNames(s1) } };
  const paintBtn = ctlBtn(s1, '画笔');
  check('t18-paint-button-opens-only-native-window', ts.length === 1 && /[?&]brush=1/.test(ts[0].url) && s1.brushTools === 0 && !!s1.overlay && s1.overlay.active === true && !!paintBtn && paintBtn.active === true && !ctlNames(s1).includes('性能') && !ctlNames(s1).includes('FBX'), steps.opened);
  await shot('t18-review-native-brush-open');
  const bt = (await listBrushTargets())[0];
  const b = await attachBrush(bt); const ev2 = b.ev2, send2 = b.send2;
  for (let i = 0; i < 40; i++) { if (await ev2("(() => !!document.querySelector('.brush-os-window'))()")) break; await sleep(150); }
  steps.brushInitial = await ev2('(() => ({ inner: [innerWidth, innerHeight], screen: [screenX, screenY], outer: [outerWidth, outerHeight], screenSize: [screen.width, screen.height], title: document.title, root: !!document.querySelector(".brush-os-window"), note: document.querySelector(".brush-os-note")?.textContent?.trim(), exitText: [...document.querySelectorAll(".brush-os-actions button")].map(x => x.textContent.trim()) }))()');
  check('t18-native-window-title-and-exit-copy', steps.brushInitial.root === true && steps.brushInitial.title === '画笔工具箱' && /关闭窗口或按 F8 退出画笔/.test(steps.brushInitial.note || '') && steps.brushInitial.exitText.includes('退出画笔') && !steps.brushInitial.exitText.includes('停止绘制'), steps.brushInitial);
  steps.mainScreen = await ev('(() => ({ screen: [screenX, screenY], outer: [outerWidth, outerHeight], inner: [innerWidth, innerHeight], screenSize: [screen.width, screen.height] }))()');
  // 为可预测的拖动测试，把独立窗先移到屏幕中段（本机 1920×1080）；之后用 CDP pen 指针（与实体鼠标 pointerId 隔离）拖动可见标题区。
  await ev2('window.moveTo(600, 256)'); await sleep(500);
  const outer0 = await ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })');
  steps.detachedBefore = outer0;
  await shot('t18-detached-main');
  await b.shot2('t18-detached-window');
  const hr = await ev2("(() => { const r = document.querySelector('.brush-os-head').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()");
  steps.brushHeadStyle = await ev2('(() => { const e = document.querySelector(".brush-os-head"); const s = e && getComputedStyle(e); return e ? { webkitAppRegion: s.webkitAppRegion || s.getPropertyValue("-webkit-app-region"), height: e.getBoundingClientRect().height, cursor: s.cursor } : null; })()');
  const dsx = Math.round(hr.left + 50), dsy = Math.round(hr.top + hr.height / 2);
  const pen = (type, x, y, buttons = 0, button = 'none') => send2('Input.dispatchMouseEvent', { pointerType: 'pen', type, x, y, button, buttons, clickCount: 1 });
  await pen('mouseMoved', dsx, dsy);
  await pen('mousePressed', dsx, dsy, 1, 'left');
  await sleep(100);
  const dtrace = []; let Dprev = 0; const TARGET = 800, STEP = 40, N = TARGET / STEP;
  for (let i = 1; i <= N; i++) {
    const target = i * STEP;
    const vx = Math.round(dsx + (target - Dprev));
    await pen('mouseMoved', vx, dsy, 1, 'left');
    await sleep(75);
    const cur = await ev2('({ x: screenX, y: screenY })');
    dtrace.push({ i, target, vx, x: cur.x, y: cur.y });
    Dprev = cur.x - outer0.x;
  }
  steps.detachedTrace = dtrace;
  const maxDetachedErr = Math.max(...dtrace.map((t) => Math.abs((t.x - outer0.x) - t.target)));
  check('t18-detached-header-drag-follows-pointer', maxDetachedErr <= 4, { maxErr: maxDetachedErr, trace: dtrace });
  await pen('mouseReleased', dsx, dsy, 0, 'left');
  await sleep(400);
  const outerAfter = await ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })');
  steps.detachedAfter = outerAfter;
  const mainScreen = steps.mainScreen;
  check('t18-detached-header-drag-moves-outside-main', outerAfter.x - outer0.x >= 500 && outerAfter.x >= mainScreen.screen[0] + mainScreen.outer[0] + 50, { before: outer0, after: outerAfter, main: mainScreen });
  await shot('t18-detached-after-drag-main');
  await b.shot2('t18-detached-window-outside');
  // 拖标题后工具按钮仍可点（拖动 handler 不吞按钮点击），窗口也不因点击按钮而移动。
  const tr = await ev2("(() => { const b = [...document.querySelectorAll('.brush-os-tools button')].find(x => x.textContent.trim() === '直线'); const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
  await pen('mouseMoved', tr.x, tr.y);
  await pen('mousePressed', tr.x, tr.y, 1, 'left');
  await pen('mouseReleased', tr.x, tr.y, 0, 'left');
  await sleep(350);
  const toolAfter = await ev2("(() => ({ active: [...document.querySelectorAll('.brush-os-tools button.active')].map(b => b.textContent.trim()), screen: [screenX, screenY], state: JSON.parse(localStorage.getItem('p12.brushState') || '{}').tool }))()");
  steps.toolAfter = toolAfter;
  check('t18-detached-tool-buttons-still-clickable', toolAfter.active.includes('直线') && toolAfter.screen[0] === outerAfter.x, { toolAfter, outerAfter });
  // 点可见标题区的「关闭」：退出画笔（overlay 停用/按钮取消），不再回应用内工具箱；原生窗消失。
  const cr = await ev2("(() => { const r = document.querySelector('.brush-os-head button').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
  await pen('mouseMoved', cr.x, cr.y);
  await pen('mousePressed', cr.x, cr.y, 1, 'left');
  await pen('mouseReleased', cr.x, cr.y, 0, 'left');
  try { await waitTargets(0, 5000); } catch (e) { log('waitTargets0 fail: ' + e.message); }
  await sleep(500);
  const afterClose = await p17(c); const leftTargets = (await listBrushTargets()).length; steps.afterDetachedClose = { targets: leftTargets, overlay: afterClose.overlay, brushTools: afterClose.brushTools, btn: ctlBtn(afterClose, '画笔'), annotations: afterClose.annotations.length };
  check('t18-header-close-exits-brush-without-inapp-fallback', leftTargets === 0 && afterClose.brushTools === 0 && !!afterClose.overlay && afterClose.overlay.active === false && !!ctlBtn(afterClose, '画笔') && ctlBtn(afterClose, '画笔').active === false, steps.afterDetachedClose);
  await shot('t18-review-after-brush-close');
  b.close();
  // 主窗按钮重开：只新建一个原生窗，按钮高亮/overlay 生效，记住上次选的工具。
  await ev("(() => { const b = Array.from(document.querySelectorAll('.view-controls button')).find((x) => x.textContent.trim() === '画笔'); if (!b) return false; b.click(); return true; })()");
  await waitTargets(1); await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'reopen overlay active', 6000); await sleep(500);
  const s2 = await p17(c); steps.reopened = { targets: (await listBrushTargets()).length, overlayActive: s2.overlay && s2.overlay.active, btn: ctlBtn(s2, '画笔') };
  const bt2 = (await listBrushTargets())[0]; const b2 = await attachBrush(bt2);
  for (let i = 0; i < 40; i++) { if (await b2.ev2("(() => document.querySelectorAll('.brush-os-tools button').length > 0)()")) break; await sleep(150); }
  const reopenActive = await b2.ev2("[...document.querySelectorAll('.brush-os-tools button.active')].map(b => b.textContent.trim())");
  steps.reopened.toolActive = reopenActive;
  check('t18-main-button-reopens-one-native-window', steps.reopened.targets === 1 && steps.reopened.overlayActive === true && !!steps.reopened.btn && steps.reopened.btn.active === true && reopenActive.includes('直线'), steps.reopened);
  await b2.shot2('t18-detached-window-reopened');
  // 关闭方式之二：底部「退出画笔」也应退出且不遗留学生窗。
  const ex = await b2.ev2("(() => { const btn = [...document.querySelectorAll('.brush-os-actions button')].find(x => x.textContent.trim() === '退出画笔'); const r = btn.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
  const pen2 = (type, x, y, buttons = 0, button = 'none') => b2.send2('Input.dispatchMouseEvent', { pointerType: 'pen', type, x, y, button, buttons, clickCount: 1 });
  await pen2('mouseMoved', ex.x, ex.y); await pen2('mousePressed', ex.x, ex.y, 1, 'left'); await pen2('mouseReleased', ex.x, ex.y, 0, 'left');
  try { await waitTargets(0, 5000); } catch (e) { log('waitTargets0 after exit fail: ' + e.message); }
  await sleep(600);
  const s3 = await p17(c); const exitLeft = (await listBrushTargets()).length; steps.afterExitButton = { targets: exitLeft, overlay: s3.overlay, btn: ctlBtn(s3, '画笔') };
  check('t18-exit-button-closes-native-window-and-overlay', exitLeft === 0 && !!s3.overlay && s3.overlay.active === false && !!ctlBtn(s3, '画笔') && ctlBtn(s3, '画笔').active === false, steps.afterExitButton);
  b2.close();
  await sleep(200);
}

try { await runT18(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
try { ctx?.close(); } catch {} await sleep(300); killProc();
const failed = checks.filter((x) => !x.pass).length;
results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't18-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T18_RESULT ' + JSON.stringify(results.summary) + (results.fatal ? ' FATAL ' + results.fatal : ''));
process.exit(failed || results.fatal || problems.length ? 1 : 0);
