// T20 回归（T17 唯一独立置顶画笔窗）：设置/绘制/撤销/重开/生命周期/失败注入/bounds 持久化。
// T20 回归（DEF-001/DEF-002/DEF-003 · T17 唯一独立画笔窗）：审片/剪辑点画笔只出现原生置顶画笔窗（?brush=1），主窗无应用内浮层；独立窗标题拖动跟手可移出主窗、工具仍可点、关闭退出且标注保留、重开恢复。
// 脚手架沿用 T11/T20：真 Electron + CDP；用法：node demo/tools/t20-verify.mjs；输出写入 demo/tools/out/。
// T11 验证：真沉浸（无白边/标题行/底栏，贴边唤出，Esc 退出）；审片导航正常流、不遮画面/HUD、可收起并记忆；编辑浅色 Orbit 去套娃；审片保留画笔（DEF-001，1.3.2 起）、仍隐藏性能/FBX；快捷键与 T6b 在审片可用。
// 用法：node demo/tools/t11-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9492), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T20_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't20-userdata');
const LOGFILE = path.join(OUT, 't20-progress.log'); fs.writeFileSync(LOGFILE, '');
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
const project = { version: 1, name: 'T20 审片画笔与窄窗 Maya 自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'mirror-quad', prefix: 'mirror_quad_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clipA, clipB] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [clipC] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false, reviewSequence: [{ id: 'seg-a', clipId: 'clip-a', trackId: 'tv1', in: 0, out: 48, name: '开场' }, { id: 'seg-b', clipId: 'clip-b', trackId: 'tv1', in: 0, out: 48, name: '中段' }, { id: 'seg-c', clipId: 'clip-c', trackId: 'tv2', in: 0, out: 48, name: '收尾' }] };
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
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T20 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32T20]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32T20]::SetWindowPos($p.MainWindowHandle,[IntPtr]::Zero,10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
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



// ---------- T20 helpers ----------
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

async function pixelAt(c, nx, ny) {
  return c.ev('(() => { const cv = window.__p1Test.compositor.full; const d = cv.getContext("2d").getImageData(Math.floor(cv.width * ' + nx + '), Math.floor(cv.height * ' + ny + '), 1, 1).data; return [d[0], d[1], d[2]]; })()');
}
async function t20Drag(c, pts) {
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pts[0][0], y: pts[0][1], button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i < pts.length; i += 1) { await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pts[i][0], y: pts[i][1], button: 'left', buttons: 1, clickCount: 1 }); await sleep(30); }
  const last = pts[pts.length - 1];
  await sleep(220);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: last[0], y: last[1], button: 'left', buttons: 0, clickCount: 1 });
  await sleep(650);
}

async function runT20() {
  log('launch T20');
  let c = await boot(); let ev = c.ev; let shot = c.shot;
  await recover(c); await sleep(400);
  let p = await probe(c);
  if (!p.shellClass.includes('review-mode')) await clickText(c, '.workspace-switch button', '审片');
  await sleep(900);
  await ev("(() => { const st = window.__p1Test.store.getState(); st.clearAnnotations(); return true; })()");
  await sleep(250);
  let opened = await clickPaint(c);
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'brush open', 8000);
  await waitTargets(1, 8000); await sleep(500);
  let b = await attachBrush((await listBrushTargets())[0]); await waitBrushDom(b);
  let ui = await b.ev2("(() => ({ tools: [...document.querySelectorAll('.brush-os-tools button')].map((x) => x.textContent.trim()), actions: [...document.querySelectorAll('.brush-os-actions button')].map((x) => x.textContent.trim()), body: (() => { const el = document.querySelector('.brush-os-body'); return el ? { scrollH: el.scrollHeight, clientH: el.clientHeight } : null; })() }))()");
  steps.ui = ui;
  check('t20-brush-window-has-eraser-and-two-clear-buttons', opened === true && ui.tools.includes('橡皮擦') && ui.actions.includes('清空全部标注') && ui.actions.includes('清空当前帧') && ui.actions.includes('撤销上一笔'), ui);
  check('t20-brush-window-fits-new-buttons-without-scroll', !!ui.body && ui.body.scrollH <= ui.body.clientH + 1, ui.body);
  await b.shot2('t20-brush-window-new-buttons');

  // 清空全部标注：复用既有 clearAnnotations，不修改旧撤销。
  let cur = await ev('window.__p1Test.store.getState().project.currentFrame');
  let ids = await ev("(() => { const st = window.__p1Test.store.getState(); return [st.addAnnotation({ tool: 'pen', color: '#ff4d4f', width: 6, frame: " + cur + ", duration: 1, layer: 'foreground', opacity: 100, points: [{ x: 0.12, y: 0.18 }, { x: 0.32, y: 0.18 }] }), st.addAnnotation({ tool: 'line', color: '#38bdf8', width: 6, frame: " + (cur + 5) + ", duration: 1, layer: 'foreground', opacity: 100, points: [{ x: 0.12, y: 0.25 }, { x: 0.32, y: 0.25 }] }), st.addAnnotation({ tool: 'ellipse', color: '#4ade80', width: 6, frame: 0, duration: 1, layer: 'background', opacity: 100, points: [{ x: 0.2, y: 0.6 }, { x: 0.4, y: 0.72 }] })]; })()");
  let before = await fullAnnotations(c);
  let clickAll = await bClickText(b, '.brush-os-actions button', '清空全部标注'); await sleep(600);
  let after = await fullAnnotations(c);
  steps.clearAll = { opened, ids, before: before.length, clickAll, after: after.length };
  check('t20-clear-all-removes-all-annotations', before.length === 3 && clickAll === true && after.length === 0, steps.clearAll);
  await shot('t20-clear-all-after');
  await ev('window.__p1Test.store.getState().undo(); true'); await sleep(350);
  let undone = await fullAnnotations(c);
  check('t20-clear-all-existing-history-undo-restores-same-ids', undone.length === 3 && ids.slice().sort().join('|') === undone.map((x) => x.id).sort().join('|'), { undone: undone.map((x) => x.id) });
  await ev('window.__p1Test.store.getState().redo(); true'); await sleep(300);
  check('t20-clear-all-existing-history-redo-empties-again', (await fullAnnotations(c)).length === 0, {});

  // 只清当前帧：当前帧可见=背景常显 + 前景活跃区间。
  await ev('window.__p1Test.store.getState().setCurrentFrame(10); true'); await sleep(350);
  let visIds = await ev("(() => { const st = window.__p1Test.store.getState(); const mk = (frame, duration, layer) => ({ tool: 'line', color: '#ff4d4f', width: 6, frame, duration, layer, opacity: 100, points: [{ x: 0.1, y: 0.3 }, { x: 0.3, y: 0.3 }] }); return { a: st.addAnnotation(mk(10, 3, 'foreground')), b: st.addAnnotation(mk(20, 1, 'foreground')), c: st.addAnnotation(mk(9, 2, 'foreground')), d: st.addAnnotation(mk(0, 1, 'background')), e: st.addAnnotation(mk(5, 1, 'foreground')) }; })()");
  let vBefore = await fullAnnotations(c); let frameNow = await ev('window.__p1Test.store.getState().project.currentFrame');
  let clickFrame = await bClickText(b, '.brush-os-actions button', '清空当前帧'); await sleep(650);
  let vAfter = await fullAnnotations(c); let rem = vAfter.map((x) => x.id).sort().join('|'); let expectRemain = [visIds.b, visIds.e].sort().join('|');
  steps.clearFrame = { frameNow, visIds, before: vBefore.length, clickFrame, remain: vAfter.map((x) => x.id) };
  check('t20-clear-current-frame-removes-visible-background-and-crossing-only', frameNow === 10 && vBefore.length === 5 && clickFrame === true && rem === expectRemain && vAfter.length === 2, steps.clearFrame);
  await ev('window.__p1Test.store.getState().undo(); true'); await sleep(350);
  check('t20-clear-current-frame-existing-undo-restores-all-five', (await fullAnnotations(c)).length === 5, {});

  // 局部橡皮擦（B）：前景洋红横线，竖直擦过中点，只应出现缺口，不应整笔删。
  await ev('window.__p1Test.store.getState().clearAnnotations(); true'); await ev('window.__p1Test.store.getState().setCurrentFrame(20); true'); await sleep(500);
  let lineId = await ev("window.__p1Test.store.getState().addAnnotation({ tool: 'line', color: '#ff00ff', width: 10, frame: 20, duration: 1, layer: 'foreground', opacity: 100, points: [{ x: 0.2, y: 0.35 }, { x: 0.8, y: 0.35 }] })");
  await sleep(700);
  let beforeLeft = await pixelAt(c, 0.3, 0.35); let beforeMid = await pixelAt(c, 0.5, 0.35);
  let selEraser = await bClickText(b, '.brush-os-tools button', '橡皮擦'); await sleep(500);
  let activeTools = await b.ev2("[...document.querySelectorAll('.brush-os-tools button.active')].map((x) => x.textContent.trim())");
  let ov = (await p17(c)).overlay.r; let ex = ov.left + ov.w * 0.5; let ey1 = ov.top + ov.h * 0.31; let ey2 = ov.top + ov.h * 0.40;
  let ep = []; for (let i = 0; i <= 10; i += 1) ep.push([ex, ey1 + (ey2 - ey1) * i / 10]);
  await t20Drag(c, ep);
  let afterAnn = await fullAnnotations(c); let fa = afterAnn[0] || {};
  let afterLeft = await pixelAt(c, 0.3, 0.35); let afterMid = await pixelAt(c, 0.5, 0.35);
  steps.eraser = { lineId, selEraser, activeTools, beforeLeft, beforeMid, afterLeft, afterMid, count: afterAnn.length, erasures: fa.erasures ? fa.erasures.length : null, sameId: fa.id === lineId, width: fa.erasures && fa.erasures[0] ? fa.erasures[0].width : null };
  check('t20-eraser-tool-selectable-not-new-annotation', selEraser === true && activeTools.includes('橡皮擦') && afterAnn.length === 1 && fa.id === lineId, { selEraser, activeTools, count: afterAnn.length });
  check('t20-eraser-adds-local-mask-keeps-original-geometry', !!(fa.erasures && fa.erasures.length === 1) && Array.isArray(fa.erasures[0].points) && fa.erasures[0].points.length >= 2 && fa.erasures[0].width > 0 && Array.isArray(fa.points) && fa.points.length === 2, { erasures: fa.erasures, points: fa.points });
  let leftSame = afterLeft.join(',') === beforeLeft.join(','); let midChanged = afterMid.join(',') !== beforeMid.join(','); let beforeInk = beforeMid[0] > 180 && beforeMid[2] > 180 && beforeMid[1] < 120; let afterNoMagenta = !(afterMid[0] > 180 && afterMid[2] > 180 && afterMid[1] < 120);
  check('t20-eraser-removes-only-crossed-segment-keeps-line-elsewhere', beforeInk && leftSame && midChanged && afterNoMagenta, { beforeLeft, afterLeft, beforeMid, afterMid });
  await shot('t20-eraser-partial-gap'); await b.shot2('t20-eraser-window');

  // 当前层边界：背景笔在选前景时不擦，切背景后才擦。
  let bgId = await ev("window.__p1Test.store.getState().addAnnotation({ tool: 'line', color: '#00ffff', width: 10, frame: 20, duration: 1, layer: 'background', opacity: 100, points: [{ x: 0.2, y: 0.65 }, { x: 0.8, y: 0.65 }] })");
  await sleep(700);
  let cyan0 = await pixelAt(c, 0.5, 0.65);
  let bx = ov.left + ov.w * 0.5; let by1 = ov.top + ov.h * 0.60; let by2 = ov.top + ov.h * 0.70; let bp = []; for (let i = 0; i <= 10; i += 1) bp.push([bx, by1 + (by2 - by1) * i / 10]);
  await t20Drag(c, bp); let fgBgAttempt = await fullAnnotations(c); let bgAttempt = fgBgAttempt.find((x) => x.id === bgId) || {}; let cyan1 = await pixelAt(c, 0.5, 0.65);
  check('t20-eraser-on-foreground-layer-does-not-touch-background', !bgAttempt.erasures || bgAttempt.erasures.length === 0, { bgErasures: bgAttempt.erasures && bgAttempt.erasures.length, cyan0, cyan1 });
  let clickBg = await bClickText(b, '.brush-os-row .mini-btn', '背景'); await sleep(400);
  await t20Drag(c, bp); let afterBg = await fullAnnotations(c); let bgDone = afterBg.find((x) => x.id === bgId) || {}; let cyan2 = await pixelAt(c, 0.5, 0.65); let fgAfter = afterBg.find((x) => x.id === lineId) || {};
  steps.layer = { clickBg, bgErasures: bgDone.erasures ? bgDone.erasures.length : null, fgErasures: fgAfter.erasures ? fgAfter.erasures.length : null, cyan0, cyan1, cyan2 };
  check('t20-background-layer-eraser-cuts-background-and-only-current-layer', clickBg === true && bgDone.erasures && bgDone.erasures.length === 1 && fgAfter.erasures && fgAfter.erasures.length === 1 && cyan2.join(',') !== cyan0.join(','), steps.layer);
  await shot('t20-eraser-background-layer');
  await b.ev2("document.querySelector('.brush-os-head button').click(); true"); await sleep(500); b.close();
  await sleep(200);
}

try { await runT20(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
try { ctx?.close(); } catch {} await sleep(300); killProc();
const failed = checks.filter((x) => !x.pass).length;
results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't20-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T20_RESULT ' + JSON.stringify(results.summary) + (results.fatal ? ' FATAL ' + results.fatal : ''));
process.exit(failed || results.fatal || problems.length ? 1 : 0);
