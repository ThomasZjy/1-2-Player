// T11 验证：真沉浸（无白边/标题行/底栏，贴边唤出，Esc 退出）；审片导航正常流、不遮画面/HUD、可收起并记忆；编辑浅色 Orbit 去套娃；审片保留画笔（DEF-001，1.3.2 起）、仍隐藏性能/FBX；快捷键与 T6b 在审片可用。
// 用法：node demo/tools/t11-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9430), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T11_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't11-userdata');
const LOGFILE = path.join(OUT, 't11-progress.log'); fs.writeFileSync(LOGFILE, '');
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
const project = { version: 1, name: 'T11 沉浸与审片导航自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'mirror-quad', prefix: 'mirror_quad_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clipA, clipB] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [clipC] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false, reviewSequence: [{ id: 'seg-a', clipId: 'clip-a', trackId: 'tv1', in: 0, out: 48, name: '开场' }, { id: 'seg-b', clipId: 'clip-b', trackId: 'tv1', in: 0, out: 48, name: '中段' }, { id: 'seg-c', clipId: 'clip-c', trackId: 'tv2', in: 0, out: 48, name: '收尾' }] };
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
  // 按标题找主窗：Electron 运行中 Get-Process 的 MainWindowHandle 可能飘到无标题弹层窗
  const dll = '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(IntPtr cls, string title);';
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T11 { " + dll + " }'; $h=[W32T11]::FindWindow([IntPtr]::Zero,'1-2-Player'); if($h -ne [IntPtr]::Zero){ [W32T11]::ShowWindow($h,9) | Out-Null; [W32T11]::SetWindowPos($h,[IntPtr](-1),10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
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
async function run() {
  log('launch'); let c = await boot(); let ev = c.ev, shot = c.shot, send = c.send;
  await recover(c); await sleep(500);
  log('// A 编辑浅色 1280x800：去套娃放映舱');
  let p = await ensureEdit(c); steps.editLight = p;
  check('edit-mode-visible', p.mode === 'edit' && !p.shellClass.includes('review-mode') && !!p.rects.timeline && !!p.rects.inspector, { mode: p.mode, timeline: !!p.rects.timeline, inspector: !!p.rects.inspector });
  check('edit-1280x800', Math.abs(p.innerW - 1280) <= 2 && Math.abs(p.innerH - 800) <= 2, { innerW: p.innerW, innerH: p.innerH });
  check('edit-pane-dark-cabin', p.paneCS && p.paneCS.colorScheme === 'dark' && /linear-gradient/.test(p.paneCS.backgroundImage || '') && p.paneCS.borderTopWidth === '1px', p.paneCS);
  check('edit-wrap-dark', p.wrapCS && p.wrapCS.backgroundColor === 'rgb(4, 11, 22)', p.wrapCS);
  check('edit-controls-readable', p.playCS && /rgb\(59, 142, 234\)/.test(p.playCS.backgroundColor) && p.frameCS && p.frameCS.color === 'rgb(230, 238, 248)' && p.titleColor === 'rgb(219, 233, 248)', { play: p.playCS, frame: p.frameCS, speed: p.speedCS, title: p.titleColor });
  check('edit-no-horizontal-overflow', p.scrollW <= p.innerW + 1, { scrollW: p.scrollW, innerW: p.innerW });
  check('edit-no-review-dock', !p.dock, { dock: !!p.dock, editQueueHud: p.queueHud });
  await sleep(500); await shot('t11-edit-light-1280');
  log('// B 编辑深色');
  await ev('(() => { const b = document.querySelector(".theme-toggle"); b.click(); return true; })()');
  await waitFor(ev, '(() => ({ ok: document.documentElement.dataset.tone === "dark", tone: document.documentElement.dataset.tone }))()', 'dark tone', 5000); await sleep(900);
  p = await probe(c); steps.editDark = p;
  check('edit-dark-tone', p.tone === 'dark' && p.theme === 'orbit', { theme: p.theme, tone: p.tone });
  check('edit-dark-no-overflow', p.scrollW <= p.innerW + 1, { scrollW: p.scrollW, innerW: p.innerW });
  await shot('t11-edit-dark-1280');
  await ev('(() => { const b = document.querySelector(".theme-toggle"); b.click(); return true; })()'); await sleep(700);
  log('// C 编辑 1000x640');
  psWin(1000, 640); await sleep(1100); p = await probe(c); steps.edit1000 = p;
  check('edit-1000x640-size', Math.abs(p.innerW - 1000) <= 2 && Math.abs(p.innerH - 640) <= 2, { innerW: p.innerW, innerH: p.innerH });
  check('edit-1000x640-no-overflow', p.scrollW <= p.innerW + 1 && !!p.rects.pane && p.rects.pane.right <= p.innerW + 1 && p.rects.pane.bottom <= p.innerH + 1, { scrollW: p.scrollW, innerW: p.innerW, pane: p.rects.pane, chrome: p.chrome });
  check('edit-1000x640-chrome-fits', !!p.chrome.topbar && !!p.chrome.transport && p.chrome.topbar.s <= p.chrome.topbar.c + 1 && p.chrome.transport.s <= p.chrome.transport.c + 1 && !!p.rects.topbar && p.rects.topbar.h <= 54, { chrome: p.chrome, topbarRect: p.rects.topbar, transportRect: p.rects.transport });
  await shot('t11-edit-light-1000x640');
  psWin(1280, 800); await sleep(1100);
  log('// D 审片模式 1280x800：dock 正常流、不遮画面/HUD、精简控件');
  p = await ensureReview(c); await waitFor(ev, '(() => { const d = document.querySelector(".review-dock"); return { ok: !!d, cls: d ? d.className : "" }; })()', 'review dock', 8000); await sleep(800); p = await probe(c); steps.review = p;
  const rv = p.rects; const wrapRect = rv.wrap, dockRect = rv.dock, hudRect = rv.hud;
  check('review-mode-on', p.shellClass.includes('review-mode') && p.mode === 'review', { mode: p.mode, shell: p.shellClass });
  check('review-dock-in-flow', p.dock && p.dock.position === 'static', p.dock && p.dock.position);
  check('review-dock-below-viewer-no-overlap', !!dockRect && !!wrapRect && dockRect.top >= wrapRect.bottom - 0.5 && !overlap(dockRect, wrapRect), { wrap: wrapRect, dock: dockRect });
  check('review-dock-hud-no-overlap', !overlap(dockRect, hudRect), { dock: dockRect, hud: hudRect });
  check('review-hud-not-duplicated', p.queueHud === 0, { queueHud: p.queueHud });
  const ctlTexts = p.controls.map((x) => x.text + '|' + (x.aria || '') + '|' + (x.title || ''));
  // DEF-001（1.3.2）：审片恢复画笔（ADR-0001 不变量 2 / 原则 4）；性能/FBX 仍属剪辑工具，审片不显示；未点画笔前不渲染工具箱。
  check('review-controls-brush-kept-edit-tools-hidden', ctlTexts.some((t) => /画笔/.test(t)) && !ctlTexts.some((t) => /性能|FBX/.test(t)) && ctlTexts.length >= 4, ctlTexts);
  check('review-brush-cold-toolbox-and-perf-hidden', p.brushTools === 0 && p.perfOverlays === 0, { brush: p.brushTools, perf: p.perfOverlays });
  check('review-dock-content', /审片/.test(p.dock.text) && /1\/3/.test(p.dock.text) && /开场/.test(p.dock.text) && p.dock.text.includes('上一段') && p.dock.text.includes('下一段') && p.dock.text.includes('队列') && p.dock.text.includes('收起'), p.dock.text);
  check('review-no-horizontal-overflow', p.scrollW <= p.innerW + 1 && dockRect.left >= 0 && dockRect.right <= p.innerW + 1, { scrollW: p.scrollW, innerW: p.innerW, dock: dockRect });
  await shot('t11-review-light-1280');
  log('// E 审片四视口 + T6b 视口快捷键');
  await ev(KEY('4', 'Digit4')); await waitFor(ev, '(() => ({ ok: (window.__p1Test.store.getState().project.viewportLayout || 1) === 4 && !!document.querySelector(".viewport-grid.layout-4"), layout: window.__p1Test.store.getState().project.viewportLayout }))()', 'review layout 4', 5000); await sleep(900);
  p = await probe(c); steps.review4 = p;
  check('review-4up-keyboard', p.layout === 4, p.layout);
  check('review-4up-dock-no-overlap', !!p.rects.dock && !!p.rects.wrap && p.rects.dock.top >= p.rects.wrap.bottom - 0.5 && !overlap(p.rects.dock, p.rects.wrap) && p.scrollW <= p.innerW + 1, { wrap: p.rects.wrap, dock: p.rects.dock, scrollW: p.scrollW });
  await shot('t11-review-4up-1280');
  await ev(KEY('1', 'Digit1')); await waitFor(ev, '(() => ({ ok: (window.__p1Test.store.getState().project.viewportLayout || 1) === 1, layout: window.__p1Test.store.getState().project.viewportLayout }))()', 'review layout 1', 5000);
  await ev(KEY('2', 'Digit2')); await waitFor(ev, '(() => ({ ok: (window.__p1Test.store.getState().project.viewportLayout || 1) === 2, layout: window.__p1Test.store.getState().project.viewportLayout }))()', 'review layout 2', 5000);
  let pp = await probe(c); check('review-2up-keyboard', pp.layout === 2, pp.layout);
  await ev(KEY('1', 'Digit1')); await sleep(700);
  log('// F dock 收起 + 记忆 + Alt+左右切段');
  await ev('(() => { const b = document.querySelector(".review-dock-toggle"); if (!b) return false; b.click(); return true; })()'); await sleep(800);
  p = await probe(c); steps.collapsed = p;
  check('dock-collapsed-class', !!p.dock && /collapsed/.test(p.dock.cls) && p.dock.rect.h < dockRect.h, { cls: p.dock && p.dock.cls, h: p.dock && p.dock.rect.h, expandedH: dockRect.h });
  check('dock-collapsed-state-ls', p.lsDock === '1' && p.dock.text.includes('展开') && !p.dock.text.includes('上一段') && !p.dock.text.includes('队列'), { ls: p.lsDock, text: p.dock.text });
  check('dock-collapsed-in-flow', p.dock.position === 'static' && p.dock.rect.top >= p.rects.wrap.bottom - 0.5, { wrap: p.rects.wrap, dock: p.dock.rect });
  const toggles = p.dock.expanded.filter((b) => b.text === '展开'); check('dock-collapsed-toggle-label', toggles.length === 1 && toggles[0].ariaExpanded === 'false' && /展开审片导航/.test(toggles[0].ariaLabel || ''), p.dock.expanded);
  await shot('t11-review-dock-collapsed-1280');
  await ev(KEY('ArrowRight', 'ArrowRight', { altKey: true })); await sleep(700);
  let nav = await ev('(() => { const st = window.__p1Test.store.getState(); const d = document.querySelector(".review-dock"); return { frame: st.project.currentFrame, text: d ? d.textContent.replace(/\\s+/g, " ").trim() : "" }; })()'); steps.altRight = nav;
  check('alt-right-next-segment', nav.frame === 48 && /2\/3/.test(nav.text) && /中段/.test(nav.text), nav);
  await ev(KEY('ArrowLeft', 'ArrowLeft', { altKey: true })); await sleep(700);
  nav = await ev('(() => { const st = window.__p1Test.store.getState(); const d = document.querySelector(".review-dock"); return { frame: st.project.currentFrame, text: d ? d.textContent.replace(/\\s+/g, " ").trim() : "" }; })()'); steps.altLeft = nav;
  check('alt-left-prev-segment', nav.frame === 0 && /1\/3/.test(nav.text) && /开场/.test(nav.text), nav);
  log('// G 审片 1000x640（收起态）');
  psWin(1000, 640); await sleep(1100); p = await probe(c); steps.review1000 = p;
  check('review-1000x640-size', Math.abs(p.innerW - 1000) <= 2 && Math.abs(p.innerH - 640) <= 2, { innerW: p.innerW, innerH: p.innerH });
  check('review-1000x640-flow-no-overflow', p.scrollW <= p.innerW + 1 && p.dock && p.rects.dock.top >= p.rects.wrap.bottom - 0.5 && p.rects.dock.right <= p.innerW + 1, { scrollW: p.scrollW, wrap: p.rects.wrap, dock: p.dock && p.rects.dock });
  await shot('t11-review-collapsed-1000x640');
  psWin(1280, 800); await sleep(1100);
  log('// H 刷新后仍记收起；展开恢复按钮');
  try { await send('Page.reload'); } catch {}
  await sleep(1800);
  await waitFor(ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store))()', 'app after reload', 30000);
  await recover(c); await sleep(900);
  let afterReload = await probe(c); steps.afterReload = afterReload;
  check('reload-keeps-collapsed-flag', afterReload.lsDock === '1', { ls: afterReload.lsDock });
  if (!afterReload.shellClass.includes('review-mode')) { await clickText(c, '.workspace-switch button', '审片'); await sleep(800); }
  await waitFor(ev, '(() => { const d = document.querySelector(".review-dock"); return { ok: !!d && d.classList.contains("collapsed"), cls: d ? d.className : "" }; })()', 'review dock after reload collapsed', 8000);
  afterReload = await probe(c); steps.afterReloadReview = afterReload;
  check('reload-dock-still-collapsed', !!afterReload.dock && /collapsed/.test(afterReload.dock.cls) && afterReload.dock.position === 'static', afterReload.dock && { cls: afterReload.dock.cls, pos: afterReload.dock.position });
  await shot('t11-review-after-reload-collapsed');
  await ev('(() => { const b = document.querySelector(".review-dock-toggle"); if (!b) return false; b.click(); return true; })()'); await sleep(800);
  p = await probe(c); steps.expandedAgain = p;
  check('dock-expand-restores-buttons', !!p.dock && !/collapsed/.test(p.dock.cls) && p.dock.text.includes('上一段') && p.dock.text.includes('队列') && p.lsDock === '0', { cls: p.dock && p.dock.cls, ls: p.lsDock, text: p.dock && p.dock.text });
  log('// I 沉浸：从剪辑模式进入');
  await ensureEdit(c); await sleep(700);
  await ev('(() => { const b = document.querySelector(".win-controls button[title^=\\"沉浸全屏\\"]"); if (!b) return false; b.click(); return true; })()');
  await waitFor(ev, '(() => ({ ok: document.querySelector(".p1-shell").classList.contains("immersive"), cls: document.querySelector(".p1-shell").className }))()', 'immersive on', 6000);
  await sleep(1500); p = await probe(c); steps.immersive = p;
  check('immersive-on', p.shellClass.includes('immersive'), p.shellClass);
  check('immersive-head-foot-hidden', p.headDisplay === 'none' && p.footDisplay === 'none', { head: p.headDisplay, foot: p.footDisplay });
  check('immersive-pane-full-bleed', p.paneCS && p.paneCS.paddingTop === '0px' && p.paneCS.paddingLeft === '0px' && p.paneCS.borderTopWidth === '0px' && p.paneCS.borderTopLeftRadius === '0px' && p.paneCS.backgroundColor === 'rgb(4, 10, 20)', p.paneCS);
  check('immersive-wrap-full-viewport', !!p.rects.wrap && p.rects.wrap.x === 0 && p.rects.wrap.y === 0 && Math.abs(p.rects.wrap.w - p.innerW) <= 1 && Math.abs(p.rects.wrap.h - p.innerH) <= 1, { innerW: p.innerW, innerH: p.innerH, wrap: p.rects.wrap, pane: p.rects.pane, doc: p.doc });
  check('immersive-no-timeline-inspector-dock', (!p.rects.timeline || p.rects.timeline.w === 0) && (!p.rects.inspector || p.rects.inspector.w === 0) && !p.dock, { timeline: p.rects.timeline, inspector: p.rects.inspector, dock: !!p.dock });
  await shot('t11-immersive-light');
  await ev('window.dispatchEvent(new MouseEvent("mousemove", { clientY: 2, bubbles: true }))'); await sleep(650); p = await probe(c); steps.peekTop = p;
  check('immersive-peek-top', p.shellClass.includes('peek-top') && p.topbarCS && parseFloat(p.topbarCS.opacity) > 0.9 && p.topbarCS.pointerEvents !== 'none', { cls: p.shellClass, topbar: p.topbarCS });
  await shot('t11-immersive-peek-top');
  await ev('window.dispatchEvent(new MouseEvent("mousemove", { clientY: window.innerHeight - 4, bubbles: true }))'); await sleep(650); p = await probe(c); steps.peekBottom = p;
  check('immersive-peek-bottom', p.shellClass.includes('peek-bottom') && p.scrubDisplay === 'flex' && !!p.rects.scrub, { cls: p.shellClass, scrubDisplay: p.scrubDisplay, scrub: p.rects.scrub });
  await shot('t11-immersive-peek-bottom');
  await ev('window.dispatchEvent(new MouseEvent("mousemove", { clientY: Math.round(window.innerHeight / 2), bubbles: true }))'); await sleep(1000); p = await probe(c); steps.peekHidden = p;
  check('immersive-peek-hidden-again', !p.shellClass.includes('peek-top') && !p.shellClass.includes('peek-bottom') && p.scrubDisplay === 'none', { cls: p.shellClass, scrub: p.scrubDisplay, topbar: p.topbarCS });
  await ev('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }))');
  await waitFor(ev, '(() => ({ ok: !document.querySelector(".p1-shell").classList.contains("immersive") && !!document.querySelector(".timeline-pane"), cls: document.querySelector(".p1-shell").className }))()', 'immersive off', 8000); await sleep(1400); p = await probe(c); steps.afterImmersive = p;
  check('esc-exits-immersive-restores-ui', !p.shellClass.includes('immersive') && p.headDisplay !== 'none' && p.footDisplay !== 'none' && !!p.rects.timeline && p.rects.timeline.w > 0 && !!p.rects.inspector && p.rects.inspector.w > 0, { cls: p.shellClass, head: p.headDisplay, foot: p.footDisplay, timeline: !!p.rects.timeline, inspector: !!p.rects.inspector });
  await shot('t11-after-exit-immersive');
  log('// J 深色沉浸');
  await ev('(() => { const b = document.querySelector(".theme-toggle"); b.click(); return true; })()'); await waitFor(ev, '(() => ({ ok: document.documentElement.dataset.tone === "dark", tone: document.documentElement.dataset.tone }))()', 'dark tone 2', 5000); await sleep(700);
  await ev('(() => { const b = document.querySelector(".win-controls button[title^=\\"沉浸全屏\\"]"); if (!b) return false; b.click(); return true; })()');
  await waitFor(ev, '(() => ({ ok: document.querySelector(".p1-shell").classList.contains("immersive") }))()', 'immersive dark on', 6000); await sleep(1500); p = await probe(c); steps.immersiveDark = p;
  check('immersive-dark-full-bleed', p.tone === 'dark' && p.headDisplay === 'none' && p.footDisplay === 'none' && p.rects.wrap && p.rects.wrap.x === 0 && p.rects.wrap.y === 0 && Math.abs(p.rects.wrap.w - p.innerW) <= 1 && Math.abs(p.rects.wrap.h - p.innerH) <= 1, { tone: p.tone, innerW: p.innerW, innerH: p.innerH, wrap: p.rects.wrap, doc: p.doc });
  await shot('t11-immersive-dark');
  await ev('window.dispatchEvent(new MouseEvent("mousemove", { clientY: 2, bubbles: true }))'); await sleep(650); let pd = await probe(c); steps.darkPeekTop = { cls: pd.shellClass, topbar: pd.topbarCS, tone: pd.tone };
  check('immersive-dark-peek-top', pd.tone === 'dark' && pd.shellClass.includes('peek-top') && pd.topbarCS && parseFloat(pd.topbarCS.opacity) > 0.9, steps.darkPeekTop);
  await shot('t11-immersive-dark-peek-top');
  await ev('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }))'); await sleep(1600);
  await ev('(() => { const b = document.querySelector(".theme-toggle"); if (b) b.click(); return true; })()'); await sleep(600);
  log('// 完成');
}
try { await run(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
try { ctx?.close(); } catch {} await sleep(300); killProc();
const failed = checks.filter((x) => !x.pass).length;
results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't11-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T11_RESULT ' + JSON.stringify(results.summary) + (results.fatal ? ' FATAL ' + results.fatal : ''));
process.exit(failed || results.fatal || problems.length ? 1 : 0);