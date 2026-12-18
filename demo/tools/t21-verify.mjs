// T21 P2a 验证：正式能力/命令入口 executeCommand/Result、双轨 facade、undo/redo 携带 capability、拒绝矩阵、place/旧返回值、toast 去重、会话不含命令字段。
// 真 Electron + CDP；用法：node demo/tools/t21-verify.mjs；输出 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { COMMAND_LIST, COMMANDS } = require('../../shared/commands.js');
const { can } = require('../../shared/capabilities.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PT_E2E_PORT || 9494), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T21_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't21-userdata');
const LOGFILE = path.join(OUT, 't21-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900))); };
for (const d of [userData]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
// —— 种子工程：沿用 T20 的 24fps 四象限序列工程，3 个片段分两条视频轨、审片三段 ——
const assetDir = path.join(ROOT, 'demo/tools/out/t8-assets');
const assets = [1, 2, 3, 4, 5, 6].map((i) => { const name = 'mirror_quad_' + String(i).padStart(4, '0') + '.png'; const f = path.join(assetDir, name); const u = 'file:///' + f; return { id: 'img-' + i, frameNumber: i, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 320, height: 180, size: fs.statSync(f).size }; });
const holds = Object.fromEntries(assets.map((a) => [a.id, 8]));
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const clipA = { ...cb, id: 'clip-a', name: '开场镜头', type: 'images', sourceId: 'src-img', start: 0, duration: 48, inFrame: 1, outFrame: 6, holds };
const clipB = { ...cb, id: 'clip-b', name: '中段镜头', type: 'images', sourceId: 'src-img', start: 48, duration: 48, inFrame: 1, outFrame: 6, holds };
const clipC = { ...cb, id: 'clip-c', name: '收尾镜头', type: 'images', sourceId: 'src-img', start: 96, duration: 48, inFrame: 1, outFrame: 6, holds };
const project = { version: 1, name: 'T21 P2a 命令入口自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'mirror-quad', prefix: 'mirror_quad_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clipA, clipB] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [clipC] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false, reviewSequence: [{ id: 'seg-a', clipId: 'clip-a', trackId: 'tv1', in: 0, out: 48, name: '开场' }, { id: 'seg-b', clipId: 'clip-b', trackId: 'tv1', in: 0, out: 48, name: '中段' }, { id: 'seg-c', clipId: 'clip-c', trackId: 'tv2', in: 0, out: 48, name: '收尾' }] };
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
async function waitFor(ev, fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await ev(fn); if (last && (typeof last !== 'object' || last.ok !== false)) return last; } catch (e) { last = { error: String(e) }; } await sleep(220); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
async function recover(c) { let clicked = false; for (let i = 0; i < 40; i++) { const b = await c.ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "恢复"); if (b) { b.click(); return true; } return false; })()'); if (b) { clicked = true; break; } await sleep(250); } log('recover clicked=' + clicked); if (clicked) await sleep(1900); return clicked; }
function killProc() { try { if (child && child.pid) execFileSync('taskkill', ['/F', '/PID', String(child.pid), '/T'], { stdio: 'ignore' }); } catch {} try { if (child && !child.killed) child.kill(); } catch {} }
async function boot() {
  launch(); ctx = await connect();
  await waitFor(ctx.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store && window.__p1Test.compositor))()', 'app ready', 30000);
  await sleep(900); await recover(ctx); await sleep(450);
  return ctx;
}
const probe = (c) => c.ev("(() => { const st=window.__p1Test.store.getState(); const shell=document.querySelector('.p1-shell'); return { mode: st.editorMode, review: !!(shell && shell.classList.contains('review-mode')), shellClass: shell ? shell.className : '' }; })()");
async function clickText(c, sel, text) { return c.ev("(() => { const el = [...document.querySelectorAll(" + JSON.stringify(sel) + ")].find((e) => e.textContent.trim() === " + JSON.stringify(text) + "); if (!el) return false; el.click(); return true; })()"); }
async function setMode(c, mode) {
  const cur = await c.ev('window.__p1Test.store.getState().editorMode');
  if (cur === mode) { await sleep(120); return cur; }
  if (mode === 'review' || mode === 'edit') {
    await clickText(c, '.workspace-switch button', mode === 'review' ? '审片' : '剪辑');
    try { await waitFor(c.ev, 'window.__p1Test.store.getState().editorMode === ' + JSON.stringify(mode), 'mode ' + mode, 3000); } catch {}
  }
  const now = await c.ev('window.__p1Test.store.getState().editorMode');
  if (now !== mode) { await c.ev('window.__p1Test.store.getState().setEditorMode(' + JSON.stringify(mode) + '); true'); await sleep(250); }
  await sleep(450);
  return c.ev('window.__p1Test.store.getState().editorMode');
}
const SNAP = "(x)=>JSON.stringify({project:x.project,history:x.history,selectedClipId:x.selectedClipId,selectedClipIds:x.selectedClipIds,clipboard:x.clipboard})";

async function runT21() {
  log('launch T21');
  const c = await boot(); const ev = c.ev; const shot = c.shot;
  // ① 状态形状：只增加 executeCommand/commandError，不把 rawActions / mutate / 闭包泄漏进 state。
  let mode = await setMode(c, 'edit');
  const shape = await ev("(() => { const st=window.__p1Test.store.getState(); const keys=Object.keys(st); return { mode: st.editorMode, exec: typeof st.executeCommand, ce: st.commandError, rawLeak: keys.filter((k)=>/rawActions|mutate|commandStack|commandErrorSeq|^fail$/.test(k)), hist: st.history.past.length, future: st.history.future.length, baselineKeys: Object.keys(st.project).sort() }; })()");
  steps.shape = shape;
  check('t21-store-exposes-executeCommand-and-commandError-without-raw-closure-leak', shape.exec === 'function' && shape.ce === null && shape.rawLeak.length === 0 && shape.mode === 'edit' && shape.hist === 0, shape);

  // ② edit 下直接 executeCommand：annotation / 视图跳帧 / 改名 / 效果，history 条目带对应 capability。
  const editCmds = await ev(`(() => {
    const s = window.__p1Test.store; const out = {};
    const h0 = s.getState().history.past.length;
    const r1 = s.getState().executeCommand({ type: 'annotation.add', annotation: { tool: 'pen', color: '#ff4d4f', width: 6, frame: 0, duration: 1, layer: 'foreground', opacity: 100, points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.2 }] } });
    const st1 = s.getState(); const id = r1.ok ? r1.value : null; const t1 = st1.history.past[st1.history.past.length - 1];
    out.annotation = { ok: r1.ok, idType: typeof id, found: !!id && st1.project.annotations.some((a) => a.id === id), topCap: t1 && t1.capability, label: t1 && t1.label, delta: st1.history.past.length - h0 };
    const h1 = s.getState().history.past.length;
    const r2 = s.getState().executeCommand({ type: 'view.setCurrentFrame', frame: 20 });
    const st2 = s.getState(); out.frame = { ok: r2.ok, frame: st2.project.currentFrame, histDelta: st2.history.past.length - h1 };
    const h2 = s.getState().history.past.length;
    const r3 = s.getState().executeCommand({ type: 'timeline.setName', name: 'T21 改名' });
    const st3 = s.getState(); const t3 = st3.history.past[st3.history.past.length - 1];
    out.name = { ok: r3.ok, name: st3.project.name, topCap: t3 && t3.capability, label: t3 && t3.label, delta: st3.history.past.length - h2 };
    const h3 = s.getState().history.past.length;
    const r4 = s.getState().executeCommand({ type: 'effect.setClipOpacity', clipId: 'clip-a', opacity: 0.5 });
    const st4 = s.getState(); const ca = st4.project.tracks.flatMap((t) => t.clips).find((x) => x.id === 'clip-a'); const t4 = st4.history.past[st4.history.past.length - 1];
    out.opacity = { ok: r4.ok, opacity: ca ? ca.opacity : null, topCap: t4 && t4.capability, label: t4 && t4.label, delta: st4.history.past.length - h3 };
    return out;
  })()`);
  steps.editCmds = editCmds;
  check('t21-edit-executeCommand-annotation-view-name-effect', editCmds.annotation.ok === true && editCmds.annotation.idType === 'string' && editCmds.annotation.found && editCmds.annotation.topCap === 'annotation.edit' && editCmds.annotation.delta === 1 && editCmds.frame.ok === true && editCmds.frame.frame === 20 && editCmds.frame.histDelta === 0 && editCmds.name.ok === true && editCmds.name.name === 'T21 改名' && editCmds.name.topCap === 'timeline.edit' && editCmds.name.delta === 1 && editCmds.opacity.ok === true && editCmds.opacity.opacity === 0.5 && editCmds.opacity.topCap === 'effect.edit' && editCmds.opacity.delta === 1, editCmds);

  // ③ undo/redo：能力来自被撤销/重做条目，而不是当前模式；审片不能撤销剪辑/效果条目。
  await setMode(c, 'review');
  const revUndo = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const snap = ${SNAP}; const base = snap(b); const seq = b.commandError ? b.commandError.seq : 0; const r = s.getState().executeCommand({ type: 'history.undo' }); const a = s.getState(); const top = b.history.past[b.history.past.length - 1]; return { r, sameP: JSON.stringify(a.project) === JSON.stringify(b.project), sameH: JSON.stringify(a.history) === JSON.stringify(b.history), sameSel: a.selectedClipId === b.selectedClipId, seqUp: (a.commandError ? a.commandError.seq : 0) === seq + 1, topCap: top && top.capability, futureLen: b.history.future.length, snapSame: snap(a) === base }; })()`);
  steps.revUndo = revUndo;
  check('t21-review-cannot-undo-effect-entry-by-current-origin-capability', revUndo.r.ok === false && revUndo.r.reason === 'forbidden' && revUndo.r.capability === 'effect.edit' && typeof revUndo.r.message === 'string' && revUndo.r.message.includes('当前模式不允许「撤销」') && revUndo.sameP && revUndo.sameH && revUndo.sameSel && revUndo.seqUp && revUndo.topCap === 'effect.edit' && revUndo.snapSame, revUndo);
  await setMode(c, 'edit');
  const editUndo = await ev(`(() => { const s = window.__p1Test.store; const r = s.getState().executeCommand({ type: 'history.undo' }); const a = s.getState(); const ca = a.project.tracks.flatMap((t) => t.clips).find((x) => x.id === 'clip-a'); const f = a.history.future[0]; const top = a.history.past[a.history.past.length - 1]; return { rOk: r.ok, opacity: ca ? ca.opacity : null, futureCap: f && f.capability, futureLabel: f && f.label, topCap: top && top.capability, futureLen: a.history.future.length }; })()`);
  steps.editUndo = editUndo;
  check('t21-edit-undo-restores-effect-and-future-keeps-capability', editUndo.rOk === true && editUndo.opacity === 1 && editUndo.futureCap === 'effect.edit' && editUndo.futureLen === 1 && editUndo.topCap === 'timeline.edit', editUndo);
  await setMode(c, 'review');
  const revRedo = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const snap = ${SNAP}; const base = snap(b); const r = s.getState().executeCommand({ type: 'history.redo' }); const a = s.getState(); return { r, same: snap(a) === base, futureCap: b.history.future[0] && b.history.future[0].capability }; })()`);
  steps.revRedo = revRedo;
  check('t21-review-cannot-redo-effect-entry-after-mode-switch', revRedo.r.ok === false && revRedo.r.reason === 'forbidden' && revRedo.r.capability === 'effect.edit' && revRedo.r.message.includes('当前模式不允许「重做」') && revRedo.same && revRedo.futureCap === 'effect.edit', revRedo);
  await setMode(c, 'edit');
  const editRedo = await ev(`(() => { const s = window.__p1Test.store; const r = s.getState().executeCommand({ type: 'history.redo' }); const a = s.getState(); const ca = a.project.tracks.flatMap((t) => t.clips).find((x) => x.id === 'clip-a'); return { rOk: r.ok, opacity: ca ? ca.opacity : null, futureLen: a.history.future.length, topCap: a.history.past[a.history.past.length - 1] && a.history.past[a.history.past.length - 1].capability }; })()`);
  steps.editRedo = editRedo;
  check('t21-edit-redo-reapplies-effect', editRedo.rOk === true && editRedo.opacity === 0.5 && editRedo.futureLen === 0 && editRedo.topCap === 'effect.edit', editRedo);
  await setMode(c, 'review');
  const revAnn = await ev(`(() => { const s = window.__p1Test.store; const add = s.getState().executeCommand({ type: 'annotation.add', annotation: { tool: 'line', color: '#38bdf8', width: 6, frame: 0, duration: 1, layer: 'foreground', opacity: 100, points: [{ x: 0.2, y: 0.2 }, { x: 0.5, y: 0.2 }] } }); const stA = s.getState(); const topA = stA.history.past[stA.history.past.length - 1]; const u = s.getState().executeCommand({ type: 'history.undo' }); const stU = s.getState(); const f = stU.history.future[0]; const rd = s.getState().executeCommand({ type: 'history.redo' }); const stR = s.getState(); return { addOk: add.ok, addCap: topA && topA.capability, countAfterAdd: stA.project.annotations.length, undoOk: u.ok, countAfterUndo: stU.project.annotations.length, futureCap: f && f.capability, redoOk: rd.ok, countAfterRedo: stR.project.annotations.length, futureLen: stR.history.future.length }; })()`);
  steps.revAnn = revAnn;
  check('t21-review-add-undo-redo-annotation-keeps-annotation-capability', revAnn.addOk === true && revAnn.addCap === 'annotation.edit' && revAnn.countAfterAdd === 2 && revAnn.undoOk === true && revAnn.countAfterUndo === 1 && revAnn.futureCap === 'annotation.edit' && revAnn.redoOk === true && revAnn.countAfterRedo === 2 && revAnn.futureLen === 0, revAnn);

  // 缺 capability 的历史条目直接拒绝，不 fallback 到 timeline.edit；空栈是幂等 no-op。
  await setMode(c, 'edit');
  const missing = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const seq = b.commandError ? b.commandError.seq : 0; s.setState({ history: { ...b.history, past: [...b.history.past, { project: b.project, label: '旧条目缺能力', selectedClipId: b.selectedClipId }] } }); const before = s.getState(); const r = s.getState().executeCommand({ type: 'history.undo' }); const a = s.getState(); return { r, msg: a.commandError && a.commandError.message, seqDelta: (a.commandError ? a.commandError.seq : 0) - seq, pastKept: a.history.past.length === before.history.past.length, sameP: a.project === before.project, sameH: JSON.stringify(a.history) === JSON.stringify(before.history), topHasCap: !!before.history.past[before.history.past.length - 1].capability }; })()`);
  check('t21-undo-without-capability-rejected-no-fallback', missing.r.ok === false && missing.r.reason === 'invalid' && typeof missing.r.message === 'string' && missing.r.message.includes('缺少可用的能力声明') && missing.topHasCap === false && missing.pastKept && missing.sameP && missing.sameH && missing.seqDelta === 1 && missing.msg === missing.r.message, missing);
  await setMode(c, 'review');
  const missingReview = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const r = s.getState().executeCommand({ type: 'history.undo' }); const a = s.getState(); return { r, same: a.history.past.length === b.history.past.length && a.project === b.project }; })()`);
  check('t21-review-undo-without-capability-also-rejected', missingReview.r.ok === false && missingReview.r.reason === 'invalid' && missingReview.r.message.includes('缺少可用的能力声明') && missingReview.same, missingReview);
  const cleaned = await ev("(() => { const s = window.__p1Test.store; const st = s.getState(); const last = st.history.past[st.history.past.length - 1]; const isSynth = !!(last && last.label === '旧条目缺能力'); s.setState({ history: { ...st.history, past: isSynth ? st.history.past.slice(0, -1) : st.history.past } }); return { removed: isSynth, len: s.getState().history.past.length }; })()");
  const emptyUndo = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const saved = b.history; const seq = b.commandError ? b.commandError.seq : 0; s.setState({ history: { past: [], future: [], lastKey: null, lastTime: 0 } }); const r = s.getState().executeCommand({ type: 'history.undo' }); const a = s.getState(); const out = { rOk: r.ok, isUndefined: r.ok && r.value === undefined, projectSame: a.project === b.project, seqSame: (a.commandError ? a.commandError.seq : 0) === seq, pastLen: a.history.past.length, futureLen: a.history.future.length }; s.setState({ history: saved }); return out; })()`);
  steps.emptyUndo = { cleaned, emptyUndo };
  check('t21-empty-history-undo-is-idempotent-noop-without-commandError', cleaned.removed === true && emptyUndo.rOk === true && emptyUndo.isUndefined && emptyUndo.projectSame && emptyUndo.seqSame && emptyUndo.pastLen === 0 && emptyUndo.futureLen === 0, { cleaned, emptyUndo });

  // ④ 全量拒绝矩阵：审片 51 条；拒绝时 project/history/selection/clipboard 不变，commandError.seq 逐次 +1。
  // P3b/T23 起旧 effects 角色已删除（归并为 edit），不再有独立的 effects 权限档；见下方 legacy-effects 检查。
  const reviewForbidden = COMMAND_LIST.filter((d) => !d.dynamic && !can('review', d.capability)).map((d) => ({ type: d.type, label: d.label, capability: d.capability }));
  const runMatrix = (list) => ev(`(() => { const list = ${JSON.stringify(list)}; const s = window.__p1Test.store; const st0 = s.getState(); const snap = ${SNAP}; const base = snap(st0); let seq = st0.commandError ? st0.commandError.seq : 0; const seqBefore = seq; const bad = []; for (const item of list) { const r = s.getState().executeCommand({ type: item.type }); const a = s.getState(); const same = snap(a) === base; const ce = a.commandError; const ok = r.ok === false && r.reason === 'forbidden' && r.capability === item.capability && typeof r.message === 'string' && r.message.includes('当前模式不允许') && r.message.includes(item.label) && r.message.includes(item.capability) && same && !!ce && ce.seq === seq + 1 && ce.message === r.message; if (ce) seq = ce.seq; if (!ok) bad.push({ type: item.type, r, same, ce }); } return { total: list.length, badCount: bad.length, bad: bad.slice(0, 8), seqBefore, seqAfter: seq, intact: snap(s.getState()) === base }; })()`);
  const matrixReview = await runMatrix(reviewForbidden);
  steps.matrixReview = matrixReview;
  check('t21-review-forbidden-matrix-all-51-leave-state-untouched', matrixReview.total === 51 && matrixReview.badCount === 0 && matrixReview.seqAfter - matrixReview.seqBefore === 51 && matrixReview.intact, matrixReview);
  const toEdit = await setMode(c, 'edit');
  const legacyEffectsUi = await c.ev("(() => { const st = window.__p1Test.store.getState(); return { mode: st.editorMode, buttons: [...document.querySelectorAll('.workspace-switch button')].map((b) => b.textContent.trim()) }; })()");
  steps.legacyEffectsRole = { toEdit, legacyEffectsUi };
  check('t21-p3b-legacy-effects-role-removed-only-review-edit', toEdit === 'edit' && legacyEffectsUi.mode === 'edit' && legacyEffectsUi.buttons.length === 2 && legacyEffectsUi.buttons.includes('审片') && legacyEffectsUi.buttons.includes('剪辑'), { toEdit, legacyEffectsUi });
  const effectsFlow = await ev(`(() => { const s = window.__p1Test.store; const r = s.getState().executeCommand({ type: 'effect.setClipOpacity', clipId: 'clip-b', opacity: 0.7 }); const a = s.getState(); const cb = a.project.tracks.flatMap((t) => t.clips).find((x) => x.id === 'clip-b'); const top = a.history.past[a.history.past.length - 1]; const u = s.getState().executeCommand({ type: 'history.undo' }); const b = s.getState(); const cb2 = b.project.tracks.flatMap((t) => t.clips).find((x) => x.id === 'clip-b'); return { ok: r.ok, opacity: cb && cb.opacity, topCap: top && top.capability, undoOk: u.ok, opacityAfterUndo: cb2 && cb2.opacity }; })()`);
  steps.effectsFlow = effectsFlow;
  check('t21-effects-allowed-effect-command-and-undo-with-entry-capability', effectsFlow.ok === true && effectsFlow.opacity === 0.7 && effectsFlow.topCap === 'effect.edit' && effectsFlow.undoOk === true && effectsFlow.opacityAfterUndo === 1, effectsFlow);
  await c.ev("window.__p1Test.store.getState().setEditorMode('edit'); true"); await sleep(500);
  check('t21-back-to-edit-after-effects', (await c.ev('window.__p1Test.store.getState().editorMode')) === 'edit', {});

  // ⑤ 未知/原型键/坏参数：invalid，不写 project/history，seq 逐次 +1。
  const invalidCases = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const snap = ${SNAP}; const base = snap(b); let seq = b.commandError ? b.commandError.seq : 0; const bad = []; const out = []; const cases = [ { label: 'unknown', make: () => s.getState().executeCommand({ type: 'timeline.notACommand' }), expect: '未知命令' }, { label: 'toString', make: () => s.getState().executeCommand({ type: 'toString' }), expect: '未知命令' }, { label: 'proto', make: () => s.getState().executeCommand({ type: '__proto__' }), expect: '未知命令' }, { label: 'constructor', make: () => s.getState().executeCommand({ type: 'constructor' }), expect: '未知命令' }, { label: 'emptyObj', make: () => s.getState().executeCommand({}), expect: '未知命令' }, { label: 'null', make: () => s.getState().executeCommand(null), expect: '未知命令' }, { label: 'updateMissing', make: () => s.getState().executeCommand({ type: 'media.updateSource', sourceId: 'no-such', patch: { name: 'x' } }), expect: '目标素材不存在' }, { label: 'addSourceMissing', make: () => s.getState().executeCommand({ type: 'media.addSource' }), expect: '缺少素材对象' }, { label: 'psdEmpty', make: () => s.getState().executeCommand({ type: 'timeline.importPsdLayers', layers: [] }), expect: 'PSD 中没有可导入的图层' }, { label: 'placeBad', make: () => s.getState().executeCommand({ type: 'timeline.placeImportedSources', sources: 'nope' }), expect: '缺少素材列表' } ]; for (const item of cases) { const r = item.make(); const a = s.getState(); const ce = a.commandError; const ok = r.ok === false && r.reason === 'invalid' && typeof r.message === 'string' && r.message.includes(item.expect) && snap(a) === base && !!ce && ce.seq === seq + 1 && ce.message === r.message; if (ce) seq = ce.seq; const row = { label: item.label, ok, reason: r.reason, message: r.message }; out.push(row); if (!ok) bad.push(row); } return { total: cases.length, badCount: bad.length, bad, out }; })()`);
  steps.invalidCases = invalidCases;
  check('t21-unknown-prototype-and-malformed-commands-invalid-no-state-write', invalidCases.total === 10 && invalidCases.badCount === 0, invalidCases);

  // ⑥ 旧 facade 兼容 + 落位双命令 + addSource 画布中立。
  const neutral = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const cv = { name: b.project.name, width: b.project.width, height: b.project.height, fps: b.project.fps, fpsValue: b.project.fpsValue }; const h = b.history.past.length; const src = { id: 't21-neutral-src', type: 'images', name: 'T21 中立素材', path: 't21://neutral', fps: '30', fpsValue: 30, width: 1920, height: 1080, defaultHold: 1, alignment: 'automatic', assets: [], prefix: 'neutral', missingFrames: [], missingCount: 0 }; const r = s.getState().executeCommand({ type: 'media.addSource', source: src }); const a = s.getState(); return { ok: r.ok, added: a.project.sources.some((x) => x.id === 't21-neutral-src'), canvasSame: cv.name === a.project.name && cv.width === a.project.width && cv.height === a.project.height && cv.fps === a.project.fps && cv.fpsValue === a.project.fpsValue, histSame: a.history.past.length === h, canvasBefore: cv, canvasAfter: { name: a.project.name, width: a.project.width, height: a.project.height, fps: a.project.fps, fpsValue: a.project.fpsValue } }; })()`);
  steps.neutral = neutral;
  check('t21-media-addSource-canvas-neutral-no-history', neutral.ok === true && neutral.added === true && neutral.canvasSame === true && neutral.histSame === true, neutral);
  await setMode(c, 'review');
  const libPlace = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const cv = { name: b.project.name, width: b.project.width, height: b.project.height, fps: b.project.fps, fpsValue: b.project.fpsValue }; const h = b.history.past.length; const src = { id: 't21-lib-src', type: 'images', name: 'T21 素材库图', path: 't21://lib', fps: '24', fpsValue: 24, width: 1280, height: 720, defaultHold: 1, alignment: 'automatic', assets: [], prefix: 'lib', missingFrames: [], missingCount: 0 }; const r = s.getState().placeImportedSources([src], { mode: 'sequence', target: 'library' }); const a = s.getState(); const top = a.history.past[a.history.past.length - 1]; return { ok: r && r.ok, sourceIds: r && r.sourceIds, clipIds: r && r.clipIds, added: a.project.sources.some((x) => x.id === 't21-lib-src'), canvasSame: cv.name === a.project.name && cv.width === a.project.width && cv.height === a.project.height && cv.fps === a.project.fps && cv.fpsValue === a.project.fpsValue, histDelta: a.history.past.length - h, topCap: top && top.capability, topLabel: top && top.label, tracks: a.project.tracks.length }; })()`);
  steps.libPlace = libPlace;
  check('t21-review-library-place-succeeds-canvas-kept-history-media-stage', libPlace.ok === true && libPlace.added && libPlace.clipIds && libPlace.clipIds.length === 0 && libPlace.canvasSame && libPlace.histDelta === 1 && libPlace.topCap === 'media.stage' && libPlace.topLabel === '导入到素材库' && libPlace.tracks === 2, libPlace);
  const autoFail = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const snap = ${SNAP}; const base = snap(b); const seq = b.commandError ? b.commandError.seq : 0; const src = { id: 't21-auto-src', type: 'images', name: 'T21 自动摆放', path: 't21://auto', fps: '24', fpsValue: 24, width: 800, height: 600, defaultHold: 1, alignment: 'automatic', assets: [], prefix: 'auto', missingFrames: [], missingCount: 0 }; const r = s.getState().placeImportedSources([src], { mode: 'sequence', target: 'auto' }); const a = s.getState(); return { ok: r && r.ok, reason: r && r.reason, message: r && r.message, same: snap(a) === base, added: a.project.sources.some((x) => x.id === 't21-auto-src'), seqUp: (a.commandError ? a.commandError.seq : 0) === seq + 1, ceMsg: a.commandError && a.commandError.message }; })()`);
  steps.autoFail = autoFail;
  check('t21-review-auto-place-rejected-need-timeline-edit-without-write', autoFail.ok === false && autoFail.reason === 'need-timeline-edit' && typeof autoFail.message === 'string' && autoFail.message.includes('当前模式不允许「导入并摆放素材」') && autoFail.same && autoFail.added === false && autoFail.seqUp && autoFail.ceMsg === autoFail.message, autoFail);
  const legacyReview = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const snap = ${SNAP}; const base = snap(b); const out = {}; const grab = (key, fn) => { out[key] = fn(); const st = s.getState(); out[key + 'Msg'] = st.commandError && st.commandError.message; }; grab('addClip', () => s.getState().addClip('src-img')); grab('removeTrack', () => s.getState().removeTrack('tv1')); grab('nest', () => s.getState().nestClips(['nope'])); grab('paste', () => s.getState().pasteClip()); let st = s.getState(); out.sameAfterForbidden = snap(st) === base; out.removeUsed = s.getState().removeSource('src-img'); st = s.getState(); out.removeUsedMsg = st.commandError && st.commandError.message; out.usedStill = st.project.sources.some((x) => x.id === 'src-img'); out.sameAfterUsed = snap(st) === base; return out; })()`);
  steps.legacyReview = legacyReview;
  check('t21-review-legacy-facades-return-old-falsy-and-set-commandError', legacyReview.addClip === null && legacyReview.removeTrack === false && legacyReview.nest === null && legacyReview.paste === undefined && legacyReview.addClipMsg.includes('当前模式不允许「添加片段」') && legacyReview.removeTrackMsg.includes('当前模式不允许「删除轨道」') && legacyReview.nestMsg.includes('当前模式不允许「合并为嵌套序列」') && legacyReview.pasteMsg.includes('当前模式不允许「粘贴片段」') && legacyReview.sameAfterForbidden === true && legacyReview.removeUsed === false && legacyReview.removeUsedMsg.includes('素材仍被时间线引用') && legacyReview.usedStill === true && legacyReview.sameAfterUsed === true, legacyReview);
  const reviewCleanup = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const unused = b.project.sources.filter((x) => x.id !== 'src-img'); const h = b.history.past.length; const n = s.getState().cleanupUnusedSources(); const a = s.getState(); const top = a.history.past[a.history.past.length - 1]; const remaining = a.project.sources.map((x) => x.id); const r = s.getState().executeCommand({ type: 'history.undo' }); const c = s.getState(); return { unusedCount: unused.length, n, remaining, histDelta: a.history.past.length - h, topCap: top && top.capability, topLabel: top && top.label, undoOk: r.ok, restored: c.project.sources.map((x) => x.id) }; })()`);
  steps.reviewCleanup = reviewCleanup;
  check('t21-review-cleanup-unused-legacy-number-history-media-stage-undo', reviewCleanup.unusedCount === 2 && reviewCleanup.n === 2 && reviewCleanup.remaining.length === 1 && reviewCleanup.remaining[0] === 'src-img' && reviewCleanup.histDelta === 1 && reviewCleanup.topCap === 'media.stage' && typeof reviewCleanup.topLabel === 'string' && reviewCleanup.topLabel.includes('清理未使用素材') && reviewCleanup.undoOk === true && reviewCleanup.restored.length === 3, reviewCleanup);
  await setMode(c, 'edit');
  const emptyPlace = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const snap = ${SNAP}; const base = snap(b); const r = s.getState().placeImportedSources([], { mode: 'sequence', target: 'auto' }); const a = s.getState(); return { ok: r && r.ok, reason: r && r.reason, message: r && r.message, same: snap(a) === base }; })()`);
  steps.emptyPlace = emptyPlace;
  check('t21-edit-empty-place-returns-empty-outcome-without-write', emptyPlace.ok === false && emptyPlace.reason === 'empty' && emptyPlace.message === '没有可摆放的素材' && emptyPlace.same === true, emptyPlace);
  const emptyPaste = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const snap = ${SNAP}; const base = snap(b); const r = s.getState().executeCommand({ type: 'timeline.pasteClip', trackId: 'tv1', start: 10 }); const a = s.getState(); const facade = s.getState().pasteClip(); const c = s.getState(); return { ok: r.ok, reason: r.reason, message: r.message, same: snap(a) === base, facade, facadeMsg: c.commandError && c.commandError.message, same2: snap(c) === base }; })()`);
  steps.emptyPaste = emptyPaste;
  check('t21-edit-paste-empty-clipboard-invalid-keeps-legacy-undefined', emptyPaste.ok === false && emptyPaste.reason === 'invalid' && emptyPaste.message.includes('剪贴板为空') && emptyPaste.same === true && emptyPaste.facade === undefined && emptyPaste.facadeMsg === emptyPaste.message && emptyPaste.same2 === true, emptyPaste);
  const cleanup = await ev(`(() => { const s = window.__p1Test.store; const b = s.getState(); const unused = b.project.sources.filter((x) => x.id !== 'src-img').map((x) => x.id); const h = b.history.past.length; const n = s.getState().cleanupUnusedSources(); const a = s.getState(); const top = a.history.past[a.history.past.length - 1]; return { n, expected: unused.length, remaining: a.project.sources.map((x) => x.id), histDelta: a.history.past.length - h, topCap: top && top.capability, topLabel: top && top.label }; })()`);
  steps.cleanup = cleanup;
  check('t21-edit-cleanup-unused-legacy-number-history-capability', cleanup.expected === 2 && cleanup.n === 2 && cleanup.remaining.length === 1 && cleanup.remaining[0] === 'src-img' && cleanup.histDelta === 1 && cleanup.topCap === 'media.stage', cleanup);
  const undoCleanup = await ev("(() => { const s = window.__p1Test.store; const r = s.getState().executeCommand({ type: 'history.undo' }); return { ok: r.ok, sources: s.getState().project.sources.map((x) => x.id) }; })()");
  check('t21-edit-undo-cleanup-restores-sources', undoCleanup.ok === true && undoCleanup.sources.length === 3, undoCleanup);

  // 首素材跟随画布仍只由「导入并摆放」（timeline.edit）负责：reset 后空未命名工程首次非 library 摆放才跟随。
  const firstFollow = await ev(`(() => { const s = window.__p1Test.store; const r0 = s.getState().executeCommand({ type: 'project.reset' }); let st = s.getState(); const resetKeys = Object.keys(st.project).sort(); const before = { name: st.project.name, width: st.project.width, height: st.project.height, fps: st.project.fps, fpsValue: st.project.fpsValue, sources: st.project.sources.length, tracks: st.project.tracks.length }; const src = { id: 't21-first-src', type: 'images', name: 'T21 首素材', path: 't21://first', fps: '25', fpsValue: 25, width: 1280, height: 720, defaultHold: 1, alignment: 'automatic', assets: [], prefix: 'first', missingFrames: [], missingCount: 0 }; const r = s.getState().placeImportedSources([src], { mode: 'sequence', target: 'auto' }); st = s.getState(); const top = st.history.past[st.history.past.length - 1]; return { resetOk: r0.ok, resetKeys, before, ok: r.ok, clipIds: r.clipIds, after: { name: st.project.name, width: st.project.width, height: st.project.height, fps: st.project.fps, fpsValue: st.project.fpsValue, sources: st.project.sources.length, tracks: st.project.tracks.length }, topCap: top && top.capability, topLabel: top && top.label }; })()`);
  steps.firstFollow = firstFollow;
  check('t21-reset-then-first-placement-follows-canvas-via-timeline-command', firstFollow.resetOk === true && firstFollow.ok === true && Array.isArray(firstFollow.clipIds) && firstFollow.clipIds.length === 1 && firstFollow.after.name === 'T21 首素材' && firstFollow.after.width === 1280 && firstFollow.after.height === 720 && firstFollow.after.fps === '25' && firstFollow.after.fpsValue === 25 && firstFollow.after.sources === 1 && firstFollow.after.tracks === 1 && firstFollow.topCap === 'timeline.edit' && firstFollow.topLabel === '导入并摆放素材', firstFollow);

  // ⑦ commandError → toast：每次失败只弹一次最新原因，成功命令不重复弹旧错误。
  await sleep(4200);
  await setMode(c, 'review');
  await c.ev("window.__p1Test.store.getState().addClip('t21-first-src'); true");
  await sleep(550);
  const toast1 = await ev("(() => { const t = document.querySelector('.toast'); const st = window.__p1Test.store.getState(); return { count: document.querySelectorAll('.toast').length, text: t ? t.textContent.trim() : null, cls: t ? t.className : null, msg: st.commandError && st.commandError.message, seq: st.commandError && st.commandError.seq }; })()");
  await shot('t21-command-error-toast');
  await sleep(600);
  const toast2 = await ev("(() => { const t = document.querySelector('.toast'); return { count: document.querySelectorAll('.toast').length, text: t ? t.textContent.trim() : null }; })()");
  steps.toast = { toast1, toast2 };
  check('t21-command-error-shows-single-error-toast-with-reason', toast1.count === 1 && toast1.text === toast1.msg && typeof toast1.text === 'string' && toast1.text.includes('当前模式不允许') && String(toast1.cls).includes('error') && toast2.count === 1 && toast2.text === toast1.text, { toast1, toast2 });
  await sleep(4000);
  const toastGone = await ev("(() => ({ count: document.querySelectorAll('.toast').length, seq: window.__p1Test.store.getState().commandError && window.__p1Test.store.getState().commandError.seq }))()");
  const afterSuccess = await ev("(() => { const s = window.__p1Test.store; const r = s.getState().executeCommand({ type: 'annotation.add', annotation: { tool: 'pen', color: '#38bdf8', width: 6, frame: 0, duration: 1, layer: 'foreground', opacity: 100, points: [{ x: 0.2, y: 0.3 }, { x: 0.5, y: 0.3 }] } }); const a = s.getState(); return { ok: r.ok, annotations: a.project.annotations.length, seq: a.commandError && a.commandError.seq }; })()");
  await sleep(650);
  const toastAfterSuccess = await ev("(() => ({ count: document.querySelectorAll('.toast').length, seq: window.__p1Test.store.getState().commandError && window.__p1Test.store.getState().commandError.seq }))()");
  steps.toastAfterSuccess = { toastGone, afterSuccess, toastAfterSuccess };
  check('t21-stale-commandError-not-re-toasted-on-success', toastGone.count === 0 && afterSuccess.ok === true && afterSuccess.annotations === 1 && afterSuccess.seq === toastGone.seq && toastAfterSuccess.count === 0 && toastAfterSuccess.seq === toastGone.seq, { toastGone, afterSuccess, toastAfterSuccess });

  // ⑧ 会话持久化不含 capability / commandError（schema 未改）；命令失败也不改 project。
  await c.ev("window.__p1Test.store.getState().addTrack('video'); true"); await sleep(1500);
  const sessionPath = path.join(userData, 'session-cache/session.json');
  let saved = null; try { saved = JSON.parse(fs.readFileSync(sessionPath, 'utf8')); } catch (e) { steps.sessionErr = String(e); }
  const rawSession = (() => { try { return fs.readFileSync(sessionPath, 'utf8'); } catch { return ''; } })();
  const savedKeys = saved && saved.project ? Object.keys(saved.project).sort() : [];
  const allowedSessionKeys = Array.from(new Set([...shape.baselineKeys, ...firstFollow.resetKeys])).sort(); const unknownSessionKeys = savedKeys.filter((k) => !allowedSessionKeys.includes(k)); const sessionCheck = { exists: !!saved, hasProject: !!(saved && saved.project), projectKeys: savedKeys, keysMatch: unknownSessionKeys.length === 0, unknownSessionKeys, hasCapability: rawSession.includes('capability'), hasCommandError: rawSession.includes('commandError'), hasRawActions: rawSession.includes('rawActions'), savedSource: saved && saved.project && saved.project.sources ? saved.project.sources.map((x) => x.id) : null, savedName: saved && saved.project ? saved.project.name : null };
  steps.session = sessionCheck;
  check('t21-session-persists-project-without-capability-or-commandError-schema-keys-same', sessionCheck.exists && sessionCheck.hasProject && sessionCheck.keysMatch && !sessionCheck.hasCapability && !sessionCheck.hasCommandError && !sessionCheck.hasRawActions && JSON.stringify(sessionCheck.savedSource) === JSON.stringify(['t21-first-src']), sessionCheck);
  await shot('t21-final');
}

try { await runT21(); } catch (e) { results.fatal = String((e && e.stack) || e); log('FATAL ' + results.fatal); }
try { ctx?.close(); } catch {} await sleep(300); killProc();
const failed = checks.filter((x) => !x.pass).length;
results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't21-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T21_RESULT ' + JSON.stringify(results.summary) + (results.fatal ? ' FATAL ' + results.fatal : ''));
process.exit(failed || results.fatal || problems.length ? 1 : 0);
