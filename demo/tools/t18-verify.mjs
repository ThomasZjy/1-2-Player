// T18 回归（DEF-001/DEF-002/DEF-003 · 1.3.3）：审片可点画笔/可画可撤销、性能与 FBX 仍隐藏；≤1120px Orbit 顶栏 Maya 按钮可见可点、右键打开 Maya 设置、浅色/夜间与 1000/1120 宽度不溢出；画笔箱拖动跟手/左右停靠、独立窗可见标题可拖出主窗。
// 脚手架沿用 T11：真 Electron + CDP；用法：node demo/tools/t18-verify.mjs；输出写入 demo/tools/out/。
// T11 验证：真沉浸（无白边/标题行/底栏，贴边唤出，Esc 退出）；审片导航正常流、不遮画面/HUD、可收起并记忆；编辑浅色 Orbit 去套娃；审片保留画笔（DEF-001，1.3.2 起）、仍隐藏性能/FBX；快捷键与 T6b 在审片可用。
// 用法：node demo/tools/t11-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = 9480, EXE = path.join(ROOT, 'runtime/playbacktool.exe');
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


async function readBox(c) {
  return c.ev("(() => { const e = document.querySelector('[data-brush-toolbox]'); if (!e) return null; const r = e.getBoundingClientRect(); const h = e.querySelector('.brush-head'); const hr = h.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, head: { left: hr.left, top: hr.top, width: hr.width, height: hr.height }, dock: e.dataset.brushDock, ls: localStorage.getItem('p12.brushToolbox') }; })()");
}
async function runT18() {
  log('launch T18'); const c = await boot(); const ev = c.ev, shot = c.shot, send = c.send;
  await recover(c); await sleep(500);
  let p = await probe(c);
  if (!p.shellClass.includes('review-mode')) await clickText(c, '.workspace-switch button', '审片');
  await waitFor(ev, "(() => ({ ok: document.querySelector('.p1-shell').classList.contains('review-mode') }))()", 'review-mode', 8000);
  await sleep(900);
  await ev("(() => { const b = Array.from(document.querySelectorAll('.view-controls button')).find((x) => x.textContent.trim() === '画笔'); if (!b) return false; b.click(); return true; })()");
  await waitFor(ev, "(() => ({ ok: document.querySelectorAll('[data-brush-toolbox]').length === 1 }))()", 'toolbox', 4000);
  await sleep(450);
  let b0 = await readBox(c);
  steps.initial = b0;
  const sx = Math.round(b0.head.left + 28), sy = Math.round(b0.head.top + b0.head.height / 2);
  steps.start = { sx, sy, hit: await ev("(() => { const e = document.elementFromPoint(" + sx + "," + sy + "); return e ? { cls: e.className, tag: e.tagName } : null; })()") };
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx, y: sy });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', buttons: 1, clickCount: 1 });
  const trace = [];
  const N = 12, step = 5;
  for (let i = 1; i <= N; i++) {
    const x = sx + step * i, y = sy + 2 * i;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(60);
    const b = await readBox(c);
    trace.push({ i, dx: step * i, dy: 2 * i, left: b && Math.round(b.left), top: b && Math.round(b.top), expectedLeft: Math.round(b0.left + step * i), expectedTop: Math.round(b0.top + 2 * i), dock: b && b.dock });
  }
  steps.trace = trace;
  await shot('t18-drag-mid');
  const maxErr = Math.max(...trace.map(t => Math.max(Math.abs(t.left - t.expectedLeft), Math.abs(t.top - t.expectedTop))));
  check('t18-drag-follows-pointer', maxErr <= 4, { maxErr, trace });
  const xEnd = sx + step * N, yEnd = sy + 2 * N;
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: xEnd, y: yEnd, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(350);
  const b1 = await readBox(c); steps.afterRelease = b1;
  check('t18-drag-release-keeps-finger-position', !!b1 && Math.abs(b1.left - (b0.left + step * N)) <= 4 && Math.abs(b1.top - (b0.top + 2 * N)) <= 4, { b0, b1 });
  await shot('t18-drag-end');
  // 应用内浮层受主窗口裁剪：拖到右缘保留可抓宽度，松手吸附右侧；再从右侧拖回左侧吸附。
  let b2 = await readBox(c);
  const cx = Math.round(b2.head.left + 28), cy = Math.round(b2.head.top + b2.head.height / 2);
  const iw = await ev('innerWidth');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 20; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + i * 60, y: cy, button: 'left', buttons: 1, clickCount: 1 }); await sleep(25); }
  const bBeyond = await readBox(c); steps.beyondMove = { pointerX: cx + 1200, box: bBeyond, innerW: iw };
  await shot('t18-drag-beyond');
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx + 1200, y: cy, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(500);
  const b3 = await readBox(c); steps.beyondRelease = b3;
  check('t18-in-app-drag-stays-grabbable-at-edge', !!bBeyond && bBeyond.dock === 'float' && Math.abs(bBeyond.left - (iw - 52)) <= 2 && bBeyond.left + bBeyond.width > iw, { beyond: bBeyond, iw });
  check('t18-in-app-release-docks-right', !!b3 && b3.dock === 'right' && Math.abs((b3.left + b3.width) - (iw - 12)) <= 3, { b3, iw });
  await shot('t18-drag-dock-right');
  // 从右侧停靠再拖回左侧：仍跟手，松手吸回 dock-left。
  const lx = Math.round(b3.head.left + 28), ly = Math.round(b3.head.top + b3.head.height / 2);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: lx, y: ly });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: lx, y: ly, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 20; i++) { const x = Math.round(lx + (18 - lx) * i / 20); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: ly, button: 'left', buttons: 1, clickCount: 1 }); await sleep(25); }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 18, y: ly, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(450);
  const bLeft = await readBox(c); steps.leftDock = bLeft;
  check('t18-drag-back-docks-left', !!bLeft && bLeft.dock === 'left' && Math.abs(bLeft.left - 12) <= 2, bLeft);
  // 日志：独立按钮 -> OS 窗 target / screen metrics
  const det = await ev("(() => { const b = Array.from(document.querySelectorAll('.brush-toolbox button')).find((x) => x.textContent.trim() === '独立'); if (!b) return false; b.click(); return true; })()");
  steps.detachClicked = det;
  await sleep(1200);
  let ts = []; try { ts = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); } catch {}
  steps.targets = ts.filter(t => t.type === 'page').map(t => ({ url: t.url, title: t.title, id: t.id }));
  const bt = ts.find(t => t.type === 'page' && t.url.includes('brush=1'));
  if (bt) {
    const ws = new WebSocket(bt.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r, { once: true }));
    let seq = 0; const pending = new Map();
    ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } });
    const send2 = (method, params = {}) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
    const ev2 = async x => (await send2('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value;
    steps.brushTarget = await ev2('(() => ({ inner: [innerWidth, innerHeight], screen: [screenX, screenY], outer: [outerWidth, outerHeight], screenSize: [screen.width, screen.height], title: document.title, root: !!document.querySelector(".brush-os-window") }))()');
    steps.mainScreen = await ev('(() => ({ screen: [screenX, screenY], outer: [outerWidth, outerHeight], inner: [innerWidth, innerHeight], screenSize: [screen.width, screen.height] }))()');
    try { await ev2('window.moveTo(screenX - 200, screenY + 40)'); await sleep(500); steps.brushAfterMoveTo = await ev2('(() => ({ screen: [screenX, screenY], outer: [outerWidth, outerHeight] }))()'); } catch (e) { steps.moveErr = String(e); }
    await shot('t18-detached-main');
    const { data } = await send2('Page.captureScreenshot', { format: 'png' });
    if (data) fs.writeFileSync(path.join(OUT, 't18-detached-window.png'), Buffer.from(data, 'base64'));
    steps.brushHeadStyle = await ev2('(() => { const e = document.querySelector(".brush-os-head"); const s = e && getComputedStyle(e); return e ? { webkitAppRegion: s.webkitAppRegion || s.getPropertyValue("-webkit-app-region"), height: e.getBoundingClientRect().height, draggable: !!e.querySelector("[draggable]"), cursor: s.cursor } : null; })()');
    // DEF-003：CDP 注入 pen 指针（pointerId 与真实鼠标隔离，不抢用户前台输入）测独立窗可见标题自带的 pointer-capture 拖动。
    const outer0 = await ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })');
    steps.detachedBefore = outer0;
    const hr = await ev2("(() => { const r = document.querySelector('.brush-os-head').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; })()");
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
    const maxDetachedErr = Math.max(...dtrace.map(t => Math.abs((t.x - outer0.x) - t.target)));
    check('t18-detached-header-drag-follows-pointer', maxDetachedErr <= 4, { maxErr: maxDetachedErr, trace: dtrace });
    await pen('mouseReleased', dsx, dsy, 0, 'left');
    await sleep(400);
    const outerAfter = await ev2('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })');
    steps.detachedAfter = outerAfter;
    const mainScreen = steps.mainScreen;
    check('t18-detached-header-drag-moves-outside-main', outerAfter.x - outer0.x >= 500 && outerAfter.x >= mainScreen.screen[0] + mainScreen.outer[0] + 50, { before: outer0, after: outerAfter, main: mainScreen });
    await shot('t18-detached-after-drag-main');
    if (data) { const d2 = await send2('Page.captureScreenshot', { format: 'png' }); if (d2.data) fs.writeFileSync(path.join(OUT, 't18-detached-window-outside.png'), Buffer.from(d2.data, 'base64')); }
    // 拖标题后工具按钮仍可点（拖动 handler 不吞按钮点击），窗口也不因点击按钮而移动。
    const tr = await ev2("(() => { const b = [...document.querySelectorAll('.brush-os-tools button')].find(x => x.textContent.trim() === '直线'); const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
    await pen('mouseMoved', tr.x, tr.y);
    await pen('mousePressed', tr.x, tr.y, 1, 'left');
    await pen('mouseReleased', tr.x, tr.y, 0, 'left');
    await sleep(350);
    const toolAfter = await ev2("(() => ({ active: [...document.querySelectorAll('.brush-os-tools button.active')].map(b => b.textContent.trim()), screen: [screenX, screenY] }))()");
    steps.toolAfter = toolAfter;
    check('t18-detached-tool-buttons-still-clickable', toolAfter.active.includes('直线') && toolAfter.screen[0] === outerAfter.x, { toolAfter, outerAfter });
    // 点可见标题区的「关闭」应关闭独立窗并回应用内工具箱（no-drag 不被拖动吞掉）。
    const cr = await ev2("(() => { const r = document.querySelector('.brush-os-head button').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
    await pen('mouseMoved', cr.x, cr.y);
    await pen('mousePressed', cr.x, cr.y, 1, 'left');
    await pen('mouseReleased', cr.x, cr.y, 0, 'left');
    await sleep(700);
    const afterClose = await ev("(() => ({ toolbox: document.querySelectorAll('[data-brush-toolbox]').length, open: !!document.querySelector('[data-brush-toolbox]') }))()");
    steps.afterDetachedClose = afterClose;
    check('t18-detached-close-returns-to-in-app', afterClose.toolbox === 1, afterClose);
    ws.close();
  } else {
    check('t18-detached-window-exists', false, { targets: steps.targets });
  }
  await sleep(200);
}

try { await runT18(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
try { ctx?.close(); } catch {} await sleep(300); killProc();
const failed = checks.filter((x) => !x.pass).length;
results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't18-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T18_RESULT ' + JSON.stringify(results.summary) + (results.fatal ? ' FATAL ' + results.fatal : ''));
process.exit(failed || results.fatal || problems.length ? 1 : 0);
