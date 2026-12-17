// T19 回归（T17 唯一独立置顶画笔窗）：设置/绘制/撤销/重开/生命周期/失败注入/bounds 持久化。
// T19 回归（DEF-001/DEF-002/DEF-003 · T17 唯一独立画笔窗）：审片/剪辑点画笔只出现原生置顶画笔窗（?brush=1），主窗无应用内浮层；独立窗标题拖动跟手可移出主窗、工具仍可点、关闭退出且标注保留、重开恢复。
// 脚手架沿用 T11/T19：真 Electron + CDP；用法：node demo/tools/t19-verify.mjs；输出写入 demo/tools/out/。
// T11 验证：真沉浸（无白边/标题行/底栏，贴边唤出，Esc 退出）；审片导航正常流、不遮画面/HUD、可收起并记忆；编辑浅色 Orbit 去套娃；审片保留画笔（DEF-001，1.3.2 起）、仍隐藏性能/FBX；快捷键与 T6b 在审片可用。
// 用法：node demo/tools/t11-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9490), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T19_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't19-userdata');
const LOGFILE = path.join(OUT, 't19-progress.log'); fs.writeFileSync(LOGFILE, '');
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
const project = { version: 1, name: 'T19 审片画笔与窄窗 Maya 自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'mirror-quad', prefix: 'mirror_quad_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clipA, clipB] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [clipC] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false, reviewSequence: [{ id: 'seg-a', clipId: 'clip-a', trackId: 'tv1', in: 0, out: 48, name: '开场' }, { id: 'seg-b', clipId: 'clip-b', trackId: 'tv1', in: 0, out: 48, name: '中段' }, { id: 'seg-c', clipId: 'clip-c', trackId: 'tv2', in: 0, out: 48, name: '收尾' }] };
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
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T19 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32T19]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32T19]::SetWindowPos($p.MainWindowHandle,[IntPtr]::Zero,10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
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



// ---------- T19 helpers ----------
const WINPS = path.join(ROOT, 'demo/tools/t19-win.ps1');
function winCall(mode, ...args) {
  const r = spawnSync('powershell', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', WINPS, mode, ...args.map(String)], { encoding: 'utf8', timeout: 15000 });
  const out = String(r.stdout || '').trim().split('\n').map((s) => s.trim()).filter(Boolean).pop() || 'null';
  if (r.status !== 0) throw new Error('WIN_CALL ' + mode + ' status=' + r.status + ' ' + String(r.stderr || '').slice(0, 300) + ' out=' + out.slice(0, 200));
  return JSON.parse(out);
}
function winList() { const x = winCall('list'); return Array.isArray(x) ? x : (x ? [x] : []); }
function winMain() { return winList().filter((w) => w.visible && w.w >= 900 && w.h >= 500).sort((a, b) => b.w * b.h - a.w * a.h)[0] || null; }
function winBrush() { return winList().filter((w) => w.visible && w.w >= 280 && w.w < 800 && w.h >= 420).sort((a, b) => a.w * a.h - b.w * b.h)[0] || null; }
const boundsFile = path.join(userData, 'brush-window.json');
function readBoundsFile() { try { return JSON.parse(fs.readFileSync(boundsFile, 'utf8')); } catch { return null; } }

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
async function waitBrushDom(b) { for (let i = 0; i < 60; i++) { try { if (await b.ev2("(() => !!document.querySelector('.brush-os-window') && !!document.querySelector('.brush-os-tools') && !!document.querySelector('.brush-os-head'))()")) return; } catch {} await sleep(150); } throw new Error('brush dom not ready'); }
const bClickText = (b, sel, text) => b.ev2("(() => { const el = [...document.querySelectorAll(" + JSON.stringify(sel) + ")].find((e) => e.textContent.trim() === " + JSON.stringify(text) + "); if (!el) return false; el.click(); return true; })()");
const bSetRange = (b, label, value) => b.ev2("(() => { const row = [...document.querySelectorAll('.brush-os-row')].find((r) => (r.querySelector('.brush-os-label')?.textContent || '').trim() === " + JSON.stringify(label) + "); const inp = row?.querySelector('input.brush-os-width'); if (!inp) return { ok: false }; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, " + JSON.stringify(String(value)) + "); inp.dispatchEvent(new Event('input', { bubbles: true })); return { ok: true, val: inp.value }; })()");
const brushKey = async (b, kind) => {
  if (kind === 'F8') {
    // F8 由画笔窗自己处理并立刻销毁窗口，CDP 的 rawKeyDown 回包可能随窗口销毁丢失：只等短时间，不把丢包当失败，由后续 targets/overlay 校验确认确实关闭。
    const p = b.send2('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F8', code: 'F8', windowsVirtualKeyCode: 119, nativeVirtualKeyCode: 119 });
    p.catch(() => {});
    await Promise.race([p.then(() => {}, () => {}), sleep(350)]);
    return;
  } else if (kind === 'CtrlZ') {
    await b.send2('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers: 2, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90 });
    await b.send2('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90 });
  }
  await sleep(120);
};
const brushRead = (b) => b.ev2("(() => { const st = JSON.parse(localStorage.getItem('p12.brushState') || '{}'); const rowVal = (label) => { const row = [...document.querySelectorAll('.brush-os-row')].find((r) => (r.querySelector('.brush-os-label')?.textContent || '').trim() === label); return row ? { value: row.querySelector('input.brush-os-width')?.value, switchText: row.querySelector('.mini-btn')?.textContent.trim(), valueText: row.querySelector('.brush-os-value')?.textContent.trim() } : null; }; return { title: document.title, screen: [screenX, screenY], outer: [outerWidth, outerHeight], inner: [innerWidth, innerHeight], toolActive: [...document.querySelectorAll('.brush-os-tools button.active')].map((x) => x.textContent.trim()), colorActive: document.querySelector('.brush-os-color.active')?.title || null, layerActive: [...document.querySelectorAll('.brush-os-row .mini-btn.active')].map((x) => x.textContent.trim()), width: rowVal('粗细'), opacity: rowVal('不透明'), duration: rowVal('持续'), onion: rowVal('洋葱'), state: st }; })()");
async function drawOnMain(c, opts) {
  const s = await p17(c); const ov = s.overlay.r; const dx = (opts && opts.dx) || 0, dy = (opts && opts.dy) || 0;
  const x1 = ov.left + ov.w * 0.40 + dx, y1 = ov.top + ov.h * 0.48 + dy, x2 = ov.left + ov.w * 0.62 + dx, y2 = ov.top + ov.h * 0.56 + dy;
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i++) { await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1 + (x2 - x1) * i / 8, y: y1 + (y2 - y1) * i / 8, button: 'left', buttons: 1, clickCount: 1 }); await sleep(30); }
  await sleep(220); const mid = await p17(c);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(450);
  return { mid, after: await p17(c) };
}
const fullAnnotations = (c) => c.ev('window.__p1Test.store.getState().project.annotations || []');
async function clickPaint(c) { return c.ev("(() => { const b = Array.from(document.querySelectorAll('.view-controls button')).find((x) => x.textContent.trim() === '画笔'); if (!b) return false; b.click(); return true; })()"); }
async function waitClosed(c, timeout = 6000) { await waitTargets(0, timeout); await waitFor(c.ev, "(() => ({ ok: !document.querySelector('.paint-overlay.active') && !(document.querySelector('.view-controls button.active') && document.querySelector('.view-controls button.active').textContent.trim() === '画笔') }))()", 'brush closed', timeout); await sleep(350); }
async function relaunchMain() {
  try { ctx?.close(); } catch {} await sleep(200); killProc(); await sleep(1400);
  launch(); ctx = await connect();
  await waitFor(ctx.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store && window.__p1Test.compositor))()', 'app ready after relaunch', 30000);
  await sleep(1300); await recover(ctx); await sleep(500);
  return ctx;
}

async function runT19() {
  log('launch T19'); process.env.PT_TEST_BRUSH_FAIL_ONCE = '1';
  let c = await boot(); let ev = c.ev; let shot = c.shot;
  await recover(c); await sleep(400);
  let p = await probe(c);
  if (!p.shellClass.includes('review-mode')) await clickText(c, '.workspace-switch button', '审片');
  await sleep(900);
  const baseTracks = await ev('JSON.stringify(window.__p1Test.store.getState().project.tracks)');
  let s0 = await p17(c); const baseFrame = s0.frame;
  steps.cold = { brushTools: s0.brushTools, overlay: s0.overlay, targets: (await listBrushTargets()).length, wins: winList().map((w) => ({ cls: w.cls, visible: w.visible, w: w.w, h: w.h, topmost: w.topmost })).slice(0, 12) };
  check('t19-cold-no-inapp-toolbox-no-window', s0.brushTools === 0 && (await listBrushTargets()).length === 0 && !!s0.overlay && s0.overlay.active === false, steps.cold);
  const legacy = await ev("({ hasOpen: typeof window.api?.p1?.openBrushToolbox, hasToggle: typeof window.api?.p1?.brushToggle, hasClose: typeof window.api?.p1?.brushClose, hasState: typeof window.api?.p1?.getBrushState, oldBtn: [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === '独立' || (b.getAttribute('aria-label') || '').includes('独立窗口')).length, oldDom: document.querySelectorAll('.brush-toolbox, [data-brush-toolbox]').length })");
  steps.legacy = legacy;
  check('t19-single-entry-no-legacy-api-or-ui', legacy.hasOpen === 'undefined' && legacy.hasToggle === 'function' && legacy.hasClose === 'function' && legacy.hasState === 'function' && legacy.oldBtn === 0 && legacy.oldDom === 0, legacy);

  // —— 失败注入：打开失败要给出可操作原因，不点亮 overlay/按钮，也不留空窗 ——
  await clickPaint(c);
  let errText = null; for (let i = 0; i < 50; i++) { errText = await ev("document.querySelector('[data-brush-error]')?.textContent?.trim() || null"); if (errText) break; await sleep(180); }
  await sleep(300); let sf = await p17(c); const wf = winList(); const vf = wf.filter((w) => w.visible && w.w >= 280 && w.h >= 420); steps.openFailure = { errText, targets: (await listBrushTargets()).length, overlay: sf.overlay && sf.overlay.active, btn: ctlBtn(sf, '画笔'), visibleWins: vf.map((w) => ({ w: w.w, h: w.h, topmost: w.topmost })) };
  check('t19-open-failure-toast-no-window', !!errText && errText.includes('画笔工具箱未能打开') && errText.includes('测试注入：画笔工具箱未能创建') && errText.includes('可重试') && steps.openFailure.targets === 0 && sf.overlay && sf.overlay.active === false && (!ctlBtn(sf, '画笔') || ctlBtn(sf, '画笔').active === false) && vf.length === 1, steps.openFailure);
  await shot('t19-open-failure-toast');
  delete process.env.PT_TEST_BRUSH_FAIL_ONCE;
  await sleep(700);
  await clickPaint(c);
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'overlay active after retry', 8000);
  await waitTargets(1); await sleep(650);
  let s1 = await p17(c); const errAfter = await ev("document.querySelector('[data-brush-error]')?.textContent?.trim() || null");
  let b = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(b); let br = await brushRead(b);
  let wl = winList(); const wb = winBrush(), wm = winMain();
  steps.retryOpen = { errAfter, s: { overlay: s1.overlay && s1.overlay.active, btn: ctlBtn(s1, '画笔'), brushTools: s1.brushTools, controls: ctlNames(s1) }, br, win: wb, mainWin: wm };
  check('t19-open-failure-retry-succeeds-clean', errAfter === null && s1.overlay.active === true && ctlBtn(s1, '画笔')?.active === true && s1.brushTools === 0 && (await listBrushTargets()).length === 1 && br.title === '画笔工具箱', steps.retryOpen);
  check('t19-native-brush-topmost-title-copy', !!wb && wb.topmost === true && wb.visible === true && !!wm && wm.topmost === false && /关闭窗口或按 F8 退出画笔/.test(await b.ev2("document.querySelector('.brush-os-note')?.textContent || ''")) && (await b.ev2("[...document.querySelectorAll('.brush-os-actions button')].map(x => x.textContent.trim())")).includes('退出画笔'), { wb, wm });
  await shot('t19-review-native-brush-open');
  await b.shot2('t19-native-brush-window');

  // —— 设置联动：直线 / #38bdf8 / 粗细10 / 不透明70 / 持续3 / 洋葱开+4 ——
  await bClickText(b, '.brush-os-tools button', '直线'); await sleep(250);
  await b.ev2("(() => { const el = document.querySelector('.brush-os-color[title=\"#38bdf8\"]'); if (!el) return false; el.click(); return true; })()"); await sleep(250);
  await bSetRange(b, '粗细', 10); await sleep(180);
  await bSetRange(b, '不透明', 70); await sleep(180);
  await bSetRange(b, '持续', 3); await sleep(180);
  await bClickText(b, '.brush-os-row .mini-btn', '关'); await sleep(300);
  await bSetRange(b, '洋葱', 4); await sleep(500);
  br = await brushRead(b); const mainSet = await ev("(() => { const st = window.__p1Test.store.getState(); return { view: st.project.annotationView, ls: JSON.parse(localStorage.getItem('p12.brushState') || '{}') }; })()");
  steps.settings = { brush: br, main: mainSet }; log('settings ' + JSON.stringify(steps.settings).slice(0, 500));
  check('t19-settings-tool-color-width-start-end-sync', br.state.tool === 'line' && br.state.color === '#38bdf8' && br.state.width === 10 && br.state.opacity === 70 && br.state.duration === 3 && br.state.onion === true && br.state.onionCount === 4 && br.toolActive.includes('直线') && br.colorActive === '#38bdf8' && br.width.value === '10' && br.opacity.value === '70' && br.duration.value === '3' && br.onion.switchText === '开' && br.onion.value === '4', { br, mainSet });
  check('t19-onion-duration-main-synced', mainSet.view && mainSet.view.onion === true && mainSet.view.onionCount === 4 && mainSet.ls.duration === 3 && mainSet.ls.onionCount === 4 && mainSet.ls.onion === true, mainSet);

  // —— 画线并撤销（主窗 Ctrl+Z 已在 T17 覆盖；这里覆盖画笔窗聚焦 Ctrl+Z 和撤销按钮） ——
  let dr = await drawOnMain(c, {}); let anns = await fullAnnotations(c); let a0 = anns[0] || {};
  steps.drawFg = { midInk: dr.mid.canvasInk, midCount: dr.mid.annotations.length, afterCount: dr.after.annotations.length, a0 };
  check('t19-draw-line-uses-native-settings', dr.mid.canvasInk > 0 && dr.mid.annotations.length === 0 && anns.length === 1 && a0.tool === 'line' && a0.color === '#38bdf8' && a0.width === 10 && a0.opacity === 70 && a0.duration === 3 && a0.layer === 'foreground' && a0.frame === baseFrame && Array.isArray(a0.points) && a0.points.length >= 2, steps.drawFg);
  let sdr = await p17(c); check('t19-draw-does-not-change-timeline-frame', sdr.tracks === baseTracks && sdr.frame === baseFrame, { sameTracks: sdr.tracks === baseTracks, frame: sdr.frame, baseFrame });
  await shot('t19-review-line-foreground');
  await b.ev2('document.activeElement && document.activeElement.blur && document.activeElement.blur(); true'); await sleep(120);
  await brushKey(b, 'CtrlZ');
  await waitFor(ev, "(() => ({ ok: (window.__p1Test.store.getState().project.annotations || []).length === 0 }))()", 'brush ctrlz undo', 5000); await sleep(250);
  steps.undoKey = { anns: (await p17(c)).annotations.length };
  check('t19-brush-focused-ctrlz-undo', steps.undoKey.anns === 0, steps.undoKey);

  // —— 再画一笔，用画笔窗「撤销上一笔」按钮撤销 ——
  dr = await drawOnMain(c, { dx: 20, dy: 12 }); await sleep(250);
  let n1 = (await p17(c)).annotations.length;
  let undoClicked = await bClickText(b, '.brush-os-actions button', '撤销上一笔'); await sleep(500);
  let n2 = (await p17(c)).annotations.length;
  steps.undoButton = { undoClicked, before: n1, after: n2 };
  check('t19-undo-last-stroke-button', undoClicked === true && n1 === 1 && n2 === 0, steps.undoButton);

  // —— 保留一笔前景，再画背景、Ctrl+Z 只撤当前层背景，前景保留 ——
  dr = await drawOnMain(c, { dx: -10, dy: 0 }); await sleep(250);
  let keep = await fullAnnotations(c);
  await bClickText(b, '.brush-os-row .mini-btn', '背景'); await sleep(350); await shot('t19-review-line-foreground-retained');
  let dr2 = await drawOnMain(c, { dx: 25, dy: 20 }); await sleep(200);
  let anns2 = await fullAnnotations(c); let bg = anns2[anns2.length - 1] || {};
  steps.bgLayer = { count: anns2.length, bgLayer: bg.layer, bgTool: bg.tool, midInk: dr2.mid.canvasInk };
  check('t19-background-layer-line-stored', anns2.length === 2 && bg.layer === 'background' && bg.tool === 'line', steps.bgLayer);
  await b.ev2('document.activeElement && document.activeElement.blur && document.activeElement.blur(); true'); await sleep(120);
  await brushKey(b, 'CtrlZ');
  await waitFor(ev, "(() => ({ ok: (window.__p1Test.store.getState().project.annotations || []).length === 1 }))()", 'undo bg only', 5000); await sleep(200);
  let anns3 = await fullAnnotations(c); steps.undoLayer = { count: anns3.length, layer0: anns3[0] && anns3[0].layer, idSame: anns3[0] && keep[0] && anns3[0].id === keep[0].id };
  check('t19-undo-only-current-layer-keeps-foreground', anns3.length === 1 && anns3[0].layer === 'foreground' && anns3[0].id === keep[0].id, steps.undoLayer);
  await bClickText(b, '.brush-os-row .mini-btn', '前景'); await sleep(300);

  // —— 画笔窗 F8 关闭：overlay 退场、标注保留；主窗 F8 打开/关闭 ——
  await b.ev2('document.activeElement && document.activeElement.blur && document.activeElement.blur(); true'); await sleep(150);
  await brushKey(b, 'F8'); try { await waitClosed(c, 6000); } catch (e) { log('waitClosed after brushF8: ' + e.message); }
  await sleep(400); let s4 = await p17(c); let a4 = await fullAnnotations(c); let w4 = winList();
  steps.closeByBrushF8 = { targets: (await listBrushTargets()).length, overlay: s4.overlay && s4.overlay.active, btn: ctlBtn(s4, '画笔'), annotations: a4.length, brushWins: w4.filter((w) => w.visible && w.w >= 280 && w.w < 800 && w.h >= 420).length };
  check('t19-brush-f8-close-keeps-annotation', steps.closeByBrushF8.targets === 0 && steps.closeByBrushF8.overlay === false && steps.closeByBrushF8.btn && steps.closeByBrushF8.btn.active === false && a4.length === 1 && steps.closeByBrushF8.brushWins === 0, steps.closeByBrushF8);
  await shot('t19-after-brush-close-keeps-annotation'); b.close(); await sleep(200);

  await ev(KEY('F8', 'F8'));
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'main F8 reopen', 8000); await waitTargets(1); await sleep(700);
  let b2 = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(b2); let br2 = await brushRead(b2);
  let w2 = winBrush(); steps.reopenByMainF8 = { br: br2, win: w2, targets: (await listBrushTargets()).length };
  check('t19-main-f8-opens-native-window', steps.reopenByMainF8.targets === 1 && !!w2 && w2.visible && w2.topmost && br2.title === '画笔工具箱', steps.reopenByMainF8);
  check('t19-reopen-restores-settings-and-annotation', br2.state.tool === 'line' && br2.state.color === '#38bdf8' && br2.state.width === 10 && br2.state.opacity === 70 && br2.state.duration === 3 && br2.state.onion === true && br2.state.onionCount === 4 && br2.toolActive.includes('直线') && br2.colorActive === '#38bdf8' && br2.width.value === '10' && br2.onion.value === '4' && br2.layerActive.includes('前景') && (await fullAnnotations(c)).length === 1, br2);
  await b2.shot2('t19-native-brush-reopened-settings'); b2.close(); await sleep(200);
  await ev(KEY('F8', 'F8')); try { await waitClosed(c, 6000); } catch (e) { log('waitClosed after mainF8: ' + e.message); }
  let s5 = await p17(c); steps.closeByMainF8 = { targets: (await listBrushTargets()).length, overlay: s5.overlay && s5.overlay.active, btn: ctlBtn(s5, '画笔'), annotations: (await fullAnnotations(c)).length };
  check('t19-main-f8-closes-brush-keeps-annotation', steps.closeByMainF8.targets === 0 && steps.closeByMainF8.overlay === false && steps.closeByMainF8.btn && steps.closeByMainF8.btn.active === false && steps.closeByMainF8.annotations === 1, steps.closeByMainF8);

  // —— 快速连开 20 次（从关闭态开始，偶数结束仍关闭）：任何时刻至多一个窗口，状态一致 ——
  // 原生窗口观察器在高速触发期间每 ~20ms 枚举一次顶层窗口（只读）；通过临时文件握手（PowerShell 重定向输出会缓冲），READY 后再 20 连点，确保采样覆盖整个创建/销毁窗口期。
  const watchFile = path.join(OUT, 't19-watch-busy.txt').replace(/\\/g, '/'); fs.rmSync(watchFile, { force: true });
  process.env.T19_WATCH_OUT = watchFile;
  let watcherOut = '', watcherErr = ''; const watchTrace = watchFile + '.trace'; fs.rmSync(watchTrace, { force: true });
  const watcher = spawn('powershell', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', WINPS, 'watch-brush', '8000', '20'], { env: { ...process.env, T19_WATCH_OUT: watchFile, T19_WATCH_TRACE: watchTrace }, stdio: ['ignore', 'pipe', 'pipe'] });
  watcher.stdout.on('data', (d) => { watcherOut += d; }); watcher.stderr.on('data', (d) => { watcherErr += d; });
  const watcherExitP = new Promise((resolve) => { watcher.on('close', (code) => resolve(code)); watcher.on('error', (e) => { watcherErr += String(e); resolve(-1); }); });
  let watcherExit = null; watcherExitP.then((code) => { watcherExit = code; });
  let readySeen = false; const readyDeadline = Date.now() + 8000;
  while (Date.now() < readyDeadline) { if (fs.existsSync(watchFile) && fs.readFileSync(watchFile, 'utf8').trim() === 'READY') { readySeen = true; break; } await sleep(100); }
  if (!readySeen) throw new Error('T19 native watcher did not become READY: fileExists=' + fs.existsSync(watchFile) + ' path=' + watchFile + ' pid=' + watcher.pid + ' exit=' + watcherExit + ' out=' + watcherOut.slice(0, 200) + ' err=' + watcherErr.slice(0, 300) + ' trace=' + (fs.existsSync(watchTrace) ? fs.readFileSync(watchTrace, 'utf8').slice(0, 800) : '(none)'));
  const rapid = ev("(async () => { const out = []; for (let i = 0; i < 20; i++) out.push(window.api.p1.brushToggle()); const res = await Promise.all(out); return { n: res.length, last: res[res.length - 1], anyNotOk: res.filter((x) => !x || x.ok === false).map((x) => ({ ok: x && x.ok, code: x && x.code, reason: x && x.reason })) }; })()");
  let rapidDone = false; let rapidVal = null; let rapidErr = null; rapid.then((v) => { rapidVal = v; rapidDone = true; }, (e) => { rapidErr = String(e); rapidDone = true; });
  let maxTargets = 0; let maxVisible = 0; let maxAnyBrushWin = 0; let rapidSamples = 0; const rstart = Date.now();
  while (!rapidDone && Date.now() - rstart < 15000) { maxTargets = Math.max(maxTargets, (await listBrushTargets()).length); const brushWins = winList().filter((w) => w.cls === 'Chrome_WidgetWin_1' && w.w >= 280 && w.w < 800 && w.h >= 420); maxVisible = Math.max(maxVisible, brushWins.filter((w) => w.visible).length); maxAnyBrushWin = Math.max(maxAnyBrushWin, brushWins.length); rapidSamples++; await sleep(30); }
  if (rapidErr) throw new Error('rapid toggle failed: ' + rapidErr);
  let wjson = null; const watchDeadline = Date.now() + 20000;
  while (Date.now() < watchDeadline) { try { const txt = fs.readFileSync(watchFile, 'utf8').trim(); if (txt.startsWith('{')) { wjson = JSON.parse(txt); break; } } catch {} await sleep(100); }
  if (wjson) { const exitDeadline = Date.now() + 4000; while (watcherExit === null && Date.now() < exitDeadline) await sleep(100); }
  delete process.env.T19_WATCH_OUT;
  await sleep(700); const stRapid = await ev('window.api.p1.getBrushState()'); const sR = await p17(c); const targetsR = (await listBrushTargets()).length;
  steps.rapid = { samples: rapidSamples, maxTargets, maxVisible, maxAnyBrushWin, watcher: wjson, watcherExit, state: stRapid, targets: targetsR, overlay: sR.overlay && sR.overlay.active, btnActive: ctlBtn(sR, '画笔')?.active, res: rapidVal && { n: rapidVal.n, anyNotOk: rapidVal.anyNotOk } };
  // 评审修正：want 在 IPC 到达时立即翻转，20 次快速切换在 opening 期间被偶数次取消，原生观察器必须从未见到可见画笔窗（sawActive=false / maxVisible=0），且任一瞬间最多 1 个画笔窗对象；CDP target 最终归零见下一 check。
  const rapidNativeOk = wjson && wjson.ok === true && wjson.samples >= 20 && wjson.sawActive === false && wjson.maxVisible === 0 && wjson.maxAny <= 1;
  check('t19-rapid-toggle-never-more-than-one-window', rapidNativeOk && rapidVal && rapidVal.n === 20 && rapidVal.anyNotOk && rapidVal.anyNotOk.length === 0, steps.rapid);
  check('t19-rapid-toggle-final-state-consistent', targetsR === 0 && stRapid && stRapid.active === false && stRapid.windowOpen === false && sR.overlay && sR.overlay.active === false && ctlBtn(sR, '画笔')?.active === false, { stRapid, targetsR, overlay: sR.overlay && sR.overlay.active, btnActive: ctlBtn(sR, '画笔')?.active });

  // —— 评审修正：opening 期间主窗最小化，loadFile 成功后画笔窗不得抢到前台；恢复主窗后才显示（仍置顶） ——
  const mainHwndOpeningMin = winMain()?.hwnd; if (!mainHwndOpeningMin) throw new Error('main hwnd not found before opening-minimize');
  const openMinVal = await ev("(() => { const p = window.api.p1.brushToggle(); void window.api.windowControl('minimize'); return p; })()");
  await sleep(1300);
  const winsOpeningMin = winList(); const omMain = winsOpeningMin.find((w) => w.hwnd === mainHwndOpeningMin) || null;
  const omBrushAny = winsOpeningMin.filter((w) => w.cls === 'Chrome_WidgetWin_1' && w.w >= 280 && w.w < 800 && w.h >= 420);
  const omBrushVisible = omBrushAny.filter((w) => w.visible);
  const stOpenMin = await ev('window.api.p1.getBrushState()'); const sOpenMin = await p17(c);
  steps.openingMin = { result: openMinVal, main: omMain, brushAny: omBrushAny, brushVisible: omBrushVisible, state: stOpenMin, overlayActive: sOpenMin.overlay && sOpenMin.overlay.active, btnActive: ctlBtn(sOpenMin, '画笔')?.active };
  winCall('restore-main', 0, 0, mainHwndOpeningMin); await sleep(1400);
  const omRestoredMain = winList().find((w) => w.hwnd === mainHwndOpeningMin) || null; const omRestoredBrush = winBrush(); const sOpenMinRestored = await p17(c);
  const openingMinOk = openMinVal && openMinVal.ok === true && openMinVal.active === true && openMinVal.windowOpen === true && !!omMain && omMain.minimized === true && omBrushAny.length === 1 && omBrushVisible.length === 0 && stOpenMin && stOpenMin.active === true && stOpenMin.windowOpen === true && sOpenMin.overlay && sOpenMin.overlay.active === true && ctlBtn(sOpenMin, '画笔')?.active === true && !!omRestoredMain && omRestoredMain.minimized === false && !!omRestoredBrush && omRestoredBrush.visible === true && omRestoredBrush.topmost === true && sOpenMinRestored.overlay && sOpenMinRestored.overlay.active === true && ctlBtn(sOpenMinRestored, '画笔')?.active === true;
  steps.openingMin.restored = { main: omRestoredMain, brush: omRestoredBrush, overlayActive: sOpenMinRestored.overlay && sOpenMinRestored.overlay.active, btnActive: ctlBtn(sOpenMinRestored, '画笔')?.active };
  check('t19-opening-minimized-main-keeps-brush-hidden-until-restore', !!openingMinOk, steps.openingMin);
  await ev('window.api.p1.brushClose()'); await waitClosed(c, 7000); await sleep(400);

  // —— 打开；标题拖动移出主窗仍置顶；设置自定义 bounds 并等 debounce 保存 ——
  await clickPaint(c); await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'reopen before bounds', 8000); await waitTargets(1); await sleep(650);
  let b3 = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(b3);
  await b3.ev2('window.moveTo(600, 256)'); await sleep(500);
  const wh0 = winBrush(); const wm0 = winMain(); steps.winBeforeDrag = { brush: wh0, main: wm0 };
  let hr = await b3.ev2("(() => { const r = document.querySelector('.brush-os-head').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()");
  const pen = (type, x, y, buttons = 0, button = 'none') => b3.send2('Input.dispatchMouseEvent', { pointerType: 'pen', type, x, y, button, buttons, clickCount: 1 });
  const dsx = Math.round(hr.left + 50), dsy = Math.round(hr.top + hr.height / 2); await pen('mouseMoved', dsx, dsy); await pen('mousePressed', dsx, dsy, 1, 'left'); await sleep(100);
  let Dprev = 0; const TARGET = 800, STEP = 40;
  for (let i = 1; i <= TARGET / STEP; i++) { const target = i * STEP; const vx = Math.round(dsx + (target - Dprev)); await pen('mouseMoved', vx, dsy, 1, 'left'); await sleep(75); const cur = await b3.ev2('({ x: screenX, y: screenY })'); Dprev = cur.x - wh0.x; }
  await pen('mouseReleased', dsx, dsy, 0, 'left'); await sleep(500);
  const wa = await b3.ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })'); const wha = winBrush();
  steps.moveOutside = { before: wh0, after: wa, winAfter: wha, main: winMain(), mainRight: wm0.x + wm0.w };
  check('t19-header-drag-to-outside-main-still-topmost', wa.x > wm0.x + wm0.w && wha && wha.topmost === true && wha.visible === true && wa.w === wh0.w && wa.h === wh0.h, steps.moveOutside);
  await shot('t19-drag-brush-outside-main'); await b3.shot2('t19-brush-outside-main');

  // —— 大小/位置记忆：moveTo + resizeTo → debounce 文件 → 关闭/重开恢复 ——
  await b3.ev2('window.moveTo(520, 200); window.resizeTo(420, 650); true'); await sleep(1100);
  let bnd0 = await b3.ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })'); let file0 = readBoundsFile();
  steps.boundsSaved = { live: bnd0, file: file0 };
  check('t19-bounds-debounce-saved', !!file0 && file0.x === bnd0.x && file0.y === bnd0.y && file0.width === bnd0.w && file0.height === bnd0.h, steps.boundsSaved);
  await shot('t19-brush-resized-main'); await b3.shot2('t19-brush-resized');
  await b3.shot2('t19-brush-before-close'); await b3.ev2("document.querySelector('.brush-os-head button').click(); true");
  await waitClosed(c, 6000); await sleep(300); b3.close();
  let fileAfterClose = readBoundsFile();
  await clickPaint(c); await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'reopen after bounds', 8000); await waitTargets(1); await sleep(700);
  let b4 = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(b4); let bnd1 = await b4.ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })');
  steps.boundsReopen = { before: bnd0, afterClose: fileAfterClose, reopen: bnd1 };
  check('t19-bounds-reopen-restores-size-and-position', bnd1.x === bnd0.x && bnd1.y === bnd0.y && bnd1.w === bnd0.w && bnd1.h === bnd0.h, steps.boundsReopen);
  await b4.shot2('t19-brush-reopened-bounds');
  await b4.ev2("document.querySelector('.brush-os-head button').click(); true"); await waitClosed(c, 6000); await sleep(250); b4.close();

  // —— 离屏/损坏记录：reopen 必须仍在 workArea 可见；非法 JSON 走默认 320×600 ——
  const screenInfo = await ev('({ ax: screen.availLeft, ay: screen.availTop, aw: screen.availWidth, ah: screen.availHeight, sw: screen.width, sh: screen.height })');
  fs.writeFileSync(boundsFile, JSON.stringify({ x: -99999, y: -99999, width: 420, height: 650 }));
  await clickPaint(c); await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'reopen offscreen', 8000); await waitTargets(1); await sleep(700);
  let b5 = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(b5); let bnd2 = await b5.ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })'); let wh2 = winBrush();
  steps.offscreen = { screenInfo, live: bnd2, win: wh2 };
  check('t19-offscreen-bounds-clamped-into-workarea', bnd2.x >= screenInfo.ax && bnd2.y >= screenInfo.ay && bnd2.x + bnd2.w <= screenInfo.ax + screenInfo.aw + 1 && bnd2.y + bnd2.h <= screenInfo.ay + screenInfo.ah + 1 && wh2 && wh2.visible === true && wh2.topmost === true && bnd2.w === 420 && bnd2.h === 650, steps.offscreen);
  await shot('t19-brush-offscreen-clamped');
  await b5.ev2("document.querySelector('.brush-os-head button').click(); true"); await waitClosed(c, 6000); await sleep(300); b5.close();
  fs.writeFileSync(boundsFile, '{broken json');
  await clickPaint(c); await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'reopen corrupt', 8000); await waitTargets(1); await sleep(700);
  let b6 = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(b6); let bnd3 = await b6.ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })'); let wh3 = winBrush();
  steps.corrupt = { live: bnd3, win: wh3, screenInfo };
  check('t19-corrupt-bounds-fall-back-to-visible-default', wh3 && wh3.visible === true && bnd3.w === 320 && bnd3.h === 600 && bnd3.x >= screenInfo.ax && bnd3.y >= screenInfo.ay && bnd3.x + bnd3.w <= screenInfo.ax + screenInfo.aw + 1 && bnd3.y + bnd3.h <= screenInfo.ay + screenInfo.ah + 1, steps.corrupt);

  // —— 自定义最终 bounds（用于重启后恢复）、最小化主窗隐藏画笔、恢复显示置顶 ——
  await b6.ev2('window.moveTo(520, 180); window.resizeTo(430, 640); true'); await sleep(1100);
  let bndF = await b6.ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })'); let fileF = readBoundsFile(); steps.finalBounds = { live: bndF, file: fileF };
  check('t19-bounds-resize-before-restart-saved', !!fileF && fileF.x === bndF.x && fileF.y === bndF.y && fileF.width === bndF.w && fileF.height === bndF.h, steps.finalBounds);
  let beforeMin = winList().filter((w) => w.visible && (w.w >= 900 || (w.w >= 280 && w.w < 800 && w.h >= 420))).map((w) => ({ w: w.w, h: w.h, cls: w.cls, topmost: w.topmost }));
  const mainHwndBefore = winMain()?.hwnd; if (!mainHwndBefore) throw new Error('main hwnd not found before minimize');
  winCall('minimize-main'); await sleep(900);
  // 最小化后 GetWindowRect 可能变成任务栏小矩形/负坐标，不能再用尺寸找主窗：按已知 hwnd 读取 IsIconic，画笔窗则按“当前是否有可见画笔系窗口”判断是否已隐藏。
  const allAfterMin = winList(); const minMain = allAfterMin.find((w) => w.hwnd === mainHwndBefore) || null; const visibleBrushAfterMin = allAfterMin.filter((w) => w.visible && w.w >= 280 && w.w < 800 && w.h >= 420);
  steps.minimized = { before: beforeMin, mainHwndBefore, main: minMain, brush: visibleBrushAfterMin[0] || null, visibleBrushCount: visibleBrushAfterMin.length };
  const hiddenOk = !!minMain && minMain.minimized === true && visibleBrushAfterMin.length === 0;
  check('t19-minimize-main-hides-brush', !!hiddenOk, steps.minimized);
  winCall('restore-main', 0, 0, mainHwndBefore); await sleep(1200);
  const resMain = winList().find((w) => w.hwnd === mainHwndBefore) || winMain(); const resBrush = winBrush(); let sRes = await p17(c);
  steps.restored = { main: resMain, brush: resBrush, overlayActive: sRes.overlay && sRes.overlay.active, btnActive: ctlBtn(sRes, '画笔')?.active };
  check('t19-restore-main-shows-brush-again', !!resBrush && resBrush.visible === true && resBrush.topmost === true && !!resMain && resMain.minimized === false && sRes.overlay.active === true && ctlBtn(sRes, '画笔')?.active === true, steps.restored);
  await shot('t19-after-restore-main-brush-visible'); await b6.shot2('t19-brush-after-restore'); b6.close(); await sleep(200);
  await sleep(600);
  let boundsFinalOnDisk = readBoundsFile();

  // —— 主窗关闭：画笔窗不得成为 alwaysOnTop 孤窗；进程应完全退出 ——
  winCall('close-main');
  let quitOk = false; const qstart = Date.now(); let qWins = [], qTargets = [];
  while (Date.now() - qstart < 8000) { await sleep(300); qWins = winList(); qTargets = await listBrushTargets(); if (qWins.length === 0 && qTargets.length === 0) { quitOk = true; break; } }
  await sleep(600);
  steps.closeMain = { quitOk, wins: qWins.length, targets: qTargets.length, elapsedMs: Date.now() - qstart, childExitCode: child ? child.exitCode : null };
  check('t19-close-main-no-brush-target-no-orphan-window', quitOk && qWins.length === 0 && qTargets.length === 0, steps.closeMain);
  try { ctx?.close(); } catch {} ctx = null; await sleep(400);

  // —— 重启同一 userData：bounds 与画笔设置仍恢复（localStorage，不写入工程） ——
  launch(); ctx = await connect();
  await waitFor(ctx.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store))()', 'app ready after restart', 30000);
  await sleep(1400); await recover(ctx); await sleep(500);
  let pR = await probe(ctx);
  if (!pR.shellClass.includes('review-mode')) await clickText(ctx, '.workspace-switch button', '审片');
  await sleep(600);
  await clickPaint(ctx); await waitFor(ctx.ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'reopen after restart', 9000); await waitTargets(1); await sleep(800);
  let bR = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(bR); let brR = await brushRead(bR); let whR = winBrush(); let wmR = winMain();
  steps.restart = { brush: brR, win: whR, main: wmR, saved: boundsFinalOnDisk };
  check('t19-restart-restores-brush-bounds', !!whR && whR.visible === true && whR.topmost === true && brR.outer[0] === bndF.w && brR.outer[1] === bndF.h && brR.screen[0] === bndF.x && brR.screen[1] === bndF.y && bndF.x + bndF.w <= screenInfo.ax + screenInfo.aw + 1 && bndF.y + bndF.h <= screenInfo.ay + screenInfo.ah + 1, steps.restart);
  check('t19-restart-restores-brush-settings', brR.state.tool === 'line' && brR.state.color === '#38bdf8' && brR.state.width === 10 && brR.state.opacity === 70 && brR.state.duration === 3 && brR.state.onion === true && brR.state.onionCount === 4 && brR.layerActive.includes('前景') && brR.toolActive.includes('直线'), brR.state);
  await ctx.shot('t19-after-restart-brush-restored'); await bR.shot2('t19-after-restart-brush-window');
  await bR.ev2('document.activeElement && document.activeElement.blur && document.activeElement.blur(); true'); await sleep(150); await brushKey(bR, 'F8'); try { await waitClosed(ctx, 7000); } catch (e) { log('waitClosed after restart brushF8: ' + e.message); } bR.close();

  // —— 剪辑模式也仅一个入口 ——
  await clickText(ctx, '.workspace-switch button', '剪辑'); await sleep(900);
  let pe = await probe(ctx); steps.editMode = { mode: pe.mode };
  check('t19-edit-mode-available', pe.mode === 'edit', steps.editMode);
  await clickPaint(ctx); await waitFor(ctx.ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'edit brush open', 9000); await waitTargets(1); await sleep(700);
  let se = await p17(ctx); let bE = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(bE); let brE = await brushRead(bE); let whE = winBrush();
  steps.editBrush = { controls: ctlNames(se), brushTools: se.brushTools, overlayActive: se.overlay && se.overlay.active, btnActive: ctlBtn(se, '画笔')?.active, targets: (await listBrushTargets()).length, win: whE, title: brE.title };
  check('t19-edit-mode-uses-same-single-native-brush-window', ctlNames(se).includes('画笔') && ctlNames(se).includes('性能') && ctlNames(se).includes('FBX') && se.brushTools === 0 && se.overlay.active === true && ctlBtn(se, '画笔')?.active === true && steps.editBrush.targets === 1 && !!whE && whE.topmost === true && brE.title === '画笔工具箱', steps.editBrush);
  await ctx.shot('t19-edit-mode-native-brush'); await bE.shot2('t19-edit-mode-brush-window');
  await bE.ev2('document.activeElement && document.activeElement.blur && document.activeElement.blur(); true'); await sleep(150); await brushKey(bE, 'F8'); try { await waitClosed(ctx, 7000); } catch (e) { log('waitClosed after edit brushF8: ' + e.message); } bE.close();
  await clickText(ctx, '.workspace-switch button', '审片'); await sleep(800);
  let srEnd = await p17(ctx); steps.reviewAgain = { controls: ctlNames(srEnd), overlay: srEnd.overlay && srEnd.overlay.active, btnActive: ctlBtn(srEnd, '画笔')?.active, targets: (await listBrushTargets()).length };
  check('t19-review-still-hides-edit-tools-after-switch-back', !ctlNames(srEnd).includes('性能') && !ctlNames(srEnd).includes('FBX') && ctlNames(srEnd).includes('画笔') && srEnd.overlay.active === false && srEnd.brushTools === 0 && steps.reviewAgain.targets === 0, steps.reviewAgain);
  await ctx.shot('t19-review-restored-after-edit');
  await sleep(300);
}

try { await runT19(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
try { ctx?.close(); } catch {} await sleep(300); killProc();
const failed = checks.filter((x) => !x.pass).length;
results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't19-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T19_RESULT ' + JSON.stringify(results.summary) + (results.fatal ? ' FATAL ' + results.fatal : ''));
process.exit(failed || results.fatal || problems.length ? 1 : 0);
