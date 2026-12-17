// T17 回归（DEF-001/DEF-002 · 1.3.2）：审片可点画笔/可画可撤销、性能与 FBX 仍隐藏；≤1120px Orbit 顶栏 Maya 按钮可见可点、右键打开 Maya 设置、浅色/夜间与 1000/1120 宽度不溢出。
// 脚手架沿用 T11：真 Electron + CDP；用法：node demo/tools/t17-verify.mjs；输出写入 demo/tools/out/。
// T11 验证：真沉浸（无白边/标题行/底栏，贴边唤出，Esc 退出）；审片导航正常流、不遮画面/HUD、可收起并记忆；编辑浅色 Orbit 去套娃；审片保留画笔（DEF-001，1.3.2 起）、仍隐藏性能/FBX；快捷键与 T6b 在审片可用。
// 用法：node demo/tools/t11-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9471), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T17_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't17-userdata');
const LOGFILE = path.join(OUT, 't17-progress.log'); fs.writeFileSync(LOGFILE, '');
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
const project = { version: 1, name: 'T17 审片画笔与窄窗 Maya 自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'mirror-quad', prefix: 'mirror_quad_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clipA, clipB] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [clipC] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false, reviewSequence: [{ id: 'seg-a', clipId: 'clip-a', trackId: 'tv1', in: 0, out: 48, name: '开场' }, { id: 'seg-b', clipId: 'clip-b', trackId: 'tv1', in: 0, out: 48, name: '中段' }, { id: 'seg-c', clipId: 'clip-c', trackId: 'tv2', in: 0, out: 48, name: '收尾' }] };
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
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T17 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32T17]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32T17]::SetWindowPos($p.MainWindowHandle,[IntPtr](-1),10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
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
// T17（唯一独立置顶画笔窗）：画笔工具箱不再挂在主 DOM 里，而是单独的 ?brush=1 窗口。
const brushTargets = async () => { try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); return l.filter((t) => t.type === 'page' && /[?&]brush=1/.test(t.url)); } catch { return []; } };
async function waitBrushTargets(n, timeout = 6000) { const start = Date.now(); let last = []; while (Date.now() - start < timeout) { last = await brushTargets(); if (last.length === n) return last; await sleep(200); } throw new Error('WAIT_BRUSH_TARGETS ' + n + ' got ' + last.length); }
const ctlBtn = (s, name) => s.controls ? s.controls.btns.find((b) => b.text === name) : null;
const badgeShown = (s) => !!(s.badge && s.badge.display !== 'none' && s.badge.visibility !== 'hidden' && parseFloat(s.badge.opacity) > 0.9 && s.badge.r.w > 0 && s.badge.r.h > 0 && s.badge.r.left >= 0 && s.badge.r.right <= s.innerW + 1 && s.topbar && s.badge.r.top >= s.topbar.r.top && s.badge.r.bottom <= s.topbar.r.bottom + 1 && s.badge.text.includes('Maya') && s.badge.title.includes('双向桥') && s.badge.sw <= s.badge.cw + 1);
const badgeGeo = (s) => s.badge ? { r: s.badge.r, text: s.badge.text, title: s.badge.title, display: s.badge.display, sw: s.badge.sw, cw: s.badge.cw, topbar: s.topbar } : null;
const controlsFit = (s) => !!(s.controls && s.controls.sw <= s.controls.cw + 1 && s.controls.r.left >= 0 && s.controls.r.right <= s.innerW + 1);
const clickBadge = "(() => { const b = document.querySelector('.maya-badge'); if (!b) return false; b.click(); return true; })()";
const readMayaEnabled = (want) => "window.api.getSettings().then((s) => ({ ok: !!(s && s.maya && s.maya.enabled === " + (want ? "true" : "false") + "), enabled: s && s.maya ? !!s.maya.enabled : null }))";

async function runT17() {
  log('launch T17'); const c = await boot(); const ev = c.ev, shot = c.shot, send = c.send;
  await recover(c); await sleep(500);
  let p = await probe(c);
  if (!p.shellClass.includes('review-mode')) await clickText(c, '.workspace-switch button', '审片');
  await waitFor(ev, "(() => ({ ok: document.querySelector('.p1-shell').classList.contains('review-mode') }))()", 'review-mode', 8000);
  await sleep(900);
  let s = await p17(c); const baseTracks = s.tracks, baseFrame = s.frame;
  let names = ctlNames(s);
  check('t17-review-mode-ready', s.shellClass.includes('review-mode') && s.mode === 'review', { mode: s.mode, shell: s.shellClass });
  check('t17-review-brush-button-visible', names.includes('画笔') && !names.includes('性能') && !names.includes('FBX'), names);
  check('t17-review-brush-cold', s.brushTools === 0 && !!s.overlay && s.overlay.active === false && s.perfOverlays === 0 && s.annotations.length === 0 && s.tracks === baseTracks, { brushTools: s.brushTools, overlay: s.overlay && { active: s.overlay.active, cls: s.overlay.cls }, perf: s.perfOverlays, annotations: s.annotations.length });
  check('t17-brush-cold-no-native-window', (await brushTargets()).length === 0, { targets: (await brushTargets()).length });
  check('t17-review-controls-fit-1280', controlsFit(s), s.controls ? { sw: s.controls.sw, cw: s.controls.cw, r: s.controls.r } : null);
  check('t17-maya-1280-review-visible', badgeShown(s) && s.topbar.sw <= s.topbar.cw + 1 && s.topOverlaps.length === 0, { badge: badgeGeo(s), overlaps: s.topOverlaps });
  await shot('t17-review-1280-cold');

  // —— DEF-001：审片点“画笔”→工具箱 + 笔刷层；实际拖动画一笔→入项目标注；Ctrl+Z 撤销 ——
  log('// brush click + draw');
  const clicked = await ev("(() => { const b = Array.from(document.querySelectorAll('.view-controls button')).find((x) => x.textContent.trim() === '画笔'); if (!b) return false; b.click(); return true; })()");
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay') && document.querySelector('.paint-overlay').classList.contains('active') }))()", 'brush active', 6000);
  await waitBrushTargets(1);
  await sleep(400); s = await p17(c); names = ctlNames(s);
  const bb = ctlBtn(s, '画笔');
  const btl0 = await brushTargets();
  check('t17-review-brush-click-activates', clicked === true && !!bb && bb.active === true && s.brushTools === 0 && btl0.length === 1 && /[?&]brush=1/.test(btl0[0].url) && !!s.overlay && s.overlay.active === true && s.overlay.tip.includes('画笔') && s.overlay.pointerEvents !== 'none', { clicked, brushActive: bb && bb.active, brushTools: s.brushTools, brushTargets: btl0.map((t) => t.url), overlay: s.overlay && { active: s.overlay.active, tip: s.overlay.tip, pointerEvents: s.overlay.pointerEvents } });
  check('t17-review-brush-perf-fbx-still-hidden', s.perfOverlays === 0 && !names.includes('性能') && !names.includes('FBX'), { names, perf: s.perfOverlays });
  check('t17-review-brush-no-inapp-toolbox', s.brushTools === 0 && btl0.length === 1, { brushTools: s.brushTools, brushTargets: btl0.length });
  await shot('t17-review-brush-open-1280');

  const ov = s.overlay.r;
  const x1 = ov.left + ov.w * 0.40, y1 = ov.top + ov.h * 0.48, x2 = ov.left + ov.w * 0.60, y2 = ov.top + ov.h * 0.54;
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1 + (x2 - x1) * i / 8, y: y1 + (y2 - y1) * i / 8, button: 'left', buttons: 1, clickCount: 1 }); await sleep(30); }
  await sleep(220); const mid = await p17(c);
  check('t17-review-brush-draft-ink-visible', mid.canvasInk !== null && mid.canvasInk > 0, { canvasInk: mid.canvasInk, canvas: [mid.canvasW, mid.canvasH], annotationsWhileDown: mid.annotations.length });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1 });
  await waitFor(ev, "(() => ({ ok: (window.__p1Test.store.getState().project.annotations || []).length === 1 }))()", 'annotation committed', 4000);
  await sleep(400); let s2 = await p17(c);
  const a0 = s2.annotations[0];
  check('t17-review-brush-draw-commits-annotation', s2.annotations.length === 1 && !!a0 && a0.n >= 2 && a0.frame === baseFrame && a0.tool === 'pen' && /^#/.test(a0.color || '') && a0.width > 0, { annotations: s2.annotations, baseFrame });
  check('t17-review-brush-draw-keeps-timeline', s2.tracks === baseTracks && s2.frame === baseFrame, { sameTracks: s2.tracks === baseTracks, frame: s2.frame, baseFrame });
  await shot('t17-review-brush-stroke-1280');

  await ev(KEY('z', 'KeyZ', { ctrlKey: true }));
  await waitFor(ev, "(() => ({ ok: (window.__p1Test.store.getState().project.annotations || []).length === 0 }))()", 'undo annotation', 4000);
  await sleep(300); let s3 = await p17(c);
  check('t17-review-brush-ctrl-z-undo', s3.annotations.length === 0 && s3.tracks === baseTracks && s3.frame === baseFrame && s3.brushTools === 0 && (await brushTargets()).length === 1, { annotations: s3.annotations.length, sameTracks: s3.tracks === baseTracks, frame: s3.frame, brushTools: s3.brushTools, nativeTargets: (await brushTargets()).length });
  await shot('t17-review-brush-after-undo-1280');

  // —— F8 在审片重新生效（开/关），关后工具箱与笔刷层都退场 ——
  await ev(KEY('F8', 'F8'));
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay') && !document.querySelector('.paint-overlay').classList.contains('active') }))()", 'F8 brush off', 5000);
  await waitBrushTargets(0);
  await sleep(280); let s4 = await p17(c);
  check('t17-review-f8-hides-brush', s4.brushTools === 0 && (await brushTargets()).length === 0 && !!s4.overlay && s4.overlay.active === false && ctlBtn(s4, '画笔') && ctlBtn(s4, '画笔').active === false && s4.perfOverlays === 0, { brushTools: s4.brushTools, overlayActive: s4.overlay && s4.overlay.active, btn: ctlBtn(s4, '画笔') });
  await ev(KEY('F8', 'F8'));
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay') && document.querySelector('.paint-overlay').classList.contains('active') }))()", 'F8 brush on', 6000);
  await waitBrushTargets(1);
  await sleep(280); let s5 = await p17(c);
  check('t17-review-f8-shows-brush', s5.brushTools === 0 && (await brushTargets()).length === 1 && !!s5.overlay && s5.overlay.active === true && ctlBtn(s5, '画笔') && ctlBtn(s5, '画笔').active === true, { brushTools: s5.brushTools, overlayActive: s5.overlay && s5.overlay.active, nativeTargets: (await brushTargets()).length });

  // —— 1000×640（最小窗口）：审片画笔仍可用且 view-controls 不溢出；Maya 按钮可见 ——
  log('// 1000x640 review light (brush on)');
  // T17：原生画笔窗存在时进程 MainWindowHandle 可能漂移到它；先 F8 收起画笔窗再缩主窗，再 F8 打开核对画笔仍可用。
  await ev(KEY('F8', 'F8'));
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay') && !document.querySelector('.paint-overlay').classList.contains('active') }))()", 'brush off before resize', 5000);
  await waitBrushTargets(0);
  psWin(1000, 640); await sleep(1200);
  await ev(KEY('F8', 'F8'));
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay.active') }))()", 'brush on after resize', 5000);
  await waitBrushTargets(1); await sleep(350);
  let s6 = await p17(c); names = ctlNames(s6);
  check('t17-window-1000x640-review', Math.abs(s6.innerW - 1000) <= 2 && Math.abs(s6.innerH - 640) <= 2, { innerW: s6.innerW, innerH: s6.innerH });
  check('t17-review-1000-brush-button-visible', names.includes('画笔') && !names.includes('性能') && !names.includes('FBX') && !!ctlBtn(s6, '画笔') && ctlBtn(s6, '画笔').r.right <= s6.innerW + 1 && controlsFit(s6), { names, controls: s6.controls && { sw: s6.controls.sw, cw: s6.controls.cw, r: s6.controls.r, brush: ctlBtn(s6, '画笔') } });
  check('t17-review-1000-brush-native-window-alive', s6.brushTools === 0 && (await brushTargets()).length === 1 && s6.overlay.active === true, { brushTools: s6.brushTools, nativeTargets: (await brushTargets()).length, overlayActive: s6.overlay && s6.overlay.active });
  check('t17-maya-1000-review-light-visible', badgeShown(s6), badgeGeo(s6));
  check('t17-maya-1000-review-light-no-overflow', s6.topbar.sw <= s6.topbar.cw + 1 && s6.topOverlaps.length === 0 && s6.scrollW <= s6.innerW + 1, { topbar: s6.topbar, overlaps: s6.topOverlaps, scrollW: s6.scrollW, innerW: s6.innerW });
  await shot('t17-review-brush-1000x640-light');

  // —— 1000×640 夜间：Maya 按钮仍可见，顶栏不重叠不溢出 ——
  log('// 1000x640 review dark');
  await ev("(() => { const b = document.querySelector('.theme-toggle'); if (!b) return false; b.click(); return true; })()");
  await waitFor(ev, "(() => ({ ok: document.documentElement.dataset.tone === 'dark', tone: document.documentElement.dataset.tone }))()", 'dark tone', 5000);
  await sleep(850); let s7 = await p17(c);
  check('t17-maya-1000-review-dark-visible', s7.tone === 'dark' && badgeShown(s7), badgeGeo(s7));
  check('t17-maya-1000-review-dark-layout', s7.topbar.sw <= s7.topbar.cw + 1 && s7.topOverlaps.length === 0 && s7.scrollW <= s7.innerW + 1 && controlsFit(s7) && ctlNames(s7).includes('画笔'), { topbar: s7.topbar, overlaps: s7.topOverlaps, scrollW: s7.scrollW, controls: s7.controls && { sw: s7.controls.sw, cw: s7.controls.cw } });
  await shot('t17-review-brush-1000x640-dark');
  await ev("(() => { const b = document.querySelector('.theme-toggle'); if (!b) return false; b.click(); return true; })()");
  await waitFor(ev, "(() => ({ ok: document.documentElement.dataset.tone !== 'dark', tone: document.documentElement.dataset.tone || '' }))()", 'light tone', 5000);
  await sleep(600);
  await ev(KEY('F8', 'F8'));
  await waitFor(ev, "(() => ({ ok: !!document.querySelector('.paint-overlay') && !document.querySelector('.paint-overlay').classList.contains('active') }))()", 'brush off before maya tests', 5000);
  await waitBrushTargets(0);
  await sleep(300);

  // —— 1120px 紧凑断点边界：Maya 仍可见 ——
  log('// 1120x640 boundary');
  psWin(1120, 640); await sleep(1200); let s8 = await p17(c);
  check('t17-maya-1120-boundary-visible', Math.abs(s8.innerW - 1120) <= 2 && badgeShown(s8) && s8.topbar.sw <= s8.topbar.cw + 1 && s8.topOverlaps.length === 0 && s8.scrollW <= s8.innerW + 1, { innerW: s8.innerW, badge: badgeGeo(s8), overlaps: s8.topOverlaps });
  await shot('t17-maya-1120x640');
  psWin(1000, 640); await sleep(1200);

  // —— DEF-002：右键 badge 打开 设置→Maya 同步；左键仍切换桥开关；状态变后按钮仍可见 ——
  log('// maya right click + left click');
  await ev("(() => { const b = document.querySelector('.maya-badge'); if (!b) return false; const r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 8, clientY: r.y + 8, button: 2 })); return true; })()");
  await waitFor(ev, "(() => { const m = document.querySelector('.settings-modal'); if (!m) return { ok: false }; const t = m.textContent; return { ok: !!document.querySelector('.settings-nav button.active') && t.includes('Maya') && t.includes('commandPort') && !t.includes('正在读取设置'), tab: document.querySelector('.settings-nav button.active').textContent.trim() }; })()", 'maya settings modal loaded', 6000);
  await sleep(400); let s9 = await p17(c);
  check('t17-maya-right-click-opens-maya-settings', !!s9.dialog && s9.dialog.activeTab.includes('Maya') && s9.dialog.text.includes('双向桥') && s9.dialog.text.includes('commandPort') && !s9.dialog.text.includes('正在读取设置'), s9.dialog ? { activeTab: s9.dialog.activeTab, text: s9.dialog.text.slice(0, 300) } : null);
  await shot('t17-maya-settings-rightclick-1000x640');
  await ev("(() => { const b = document.querySelector('.settings-modal .icon-close'); if (!b) return false; b.click(); return true; })()");
  await waitFor(ev, "(() => ({ ok: document.querySelector('.settings-modal') === null }))()", 'settings closed', 5000);
  await sleep(500);
  const beforeTitle = (await p17(c)).badge.title;
  await ev(clickBadge);
  let en1 = null; try { en1 = await waitFor(ev, readMayaEnabled(true), 'maya enabled by badge click', 6000); } catch (e) { problems.push('maya-enable-poll: ' + String(e).slice(0, 200)); }
  await sleep(1500); let s10 = await p17(c);
  check('t17-maya-left-click-enables-bridge', !!en1 && en1.enabled === true && badgeShown(s10) && s10.badge.title !== beforeTitle && s10.topbar.sw <= s10.topbar.cw + 1 && s10.topOverlaps.length === 0, { enabled: en1 && en1.enabled, beforeTitle: beforeTitle, afterTitle: s10.badge && s10.badge.title, badge: badgeGeo(s10) });
  await shot('t17-maya-after-left-click-1000x640');
  await ev(clickBadge);
  let en2 = null; try { en2 = await waitFor(ev, readMayaEnabled(false), 'maya disabled by badge click', 6000); } catch (e) { problems.push('maya-disable-poll: ' + String(e).slice(0, 200)); }
  await sleep(1100); let s11 = await p17(c);
  check('t17-maya-left-click-toggles-off-still-visible', !!en2 && en2.enabled === false && badgeShown(s11) && s11.topbar.sw <= s11.topbar.cw + 1 && s11.topOverlaps.length === 0 && s11.scrollW <= s11.innerW + 1, { enabled: en2 && en2.enabled, badge: badgeGeo(s11), overlaps: s11.topOverlaps });

  // —— 编辑模式 1000×640 回归：性能/画笔/FBX 仍在；Maya 可见且不挤 ——
  log('// edit 1000x640 regression');
  await clickText(c, '.workspace-switch button', '剪辑'); await sleep(900);
  let s12 = await p17(c); names = ctlNames(s12);
  check('t17-edit-1000-all-view-tools-visible', !s12.shellClass.includes('review-mode') && names.includes('性能') && names.includes('画笔') && names.includes('FBX'), { mode: s12.mode, names });
  check('t17-edit-1000-maya-visible-layout', badgeShown(s12) && s12.topbar.sw <= s12.topbar.cw + 1 && s12.topOverlaps.length === 0 && s12.scrollW <= s12.innerW + 1 && controlsFit(s12), { badge: badgeGeo(s12), topbar: s12.topbar, overlaps: s12.topOverlaps, controls: s12.controls && { sw: s12.controls.sw, cw: s12.controls.cw } });
  await shot('t17-edit-1000x640-light');
}

try { await runT17(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
try { ctx?.close(); } catch {} await sleep(300); killProc();
const failed = checks.filter((x) => !x.pass).length;
results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't17-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T17_RESULT ' + JSON.stringify(results.summary) + (results.fatal ? ' FATAL ' + results.fatal : ''));
process.exit(failed || results.fatal || problems.length ? 1 : 0);
