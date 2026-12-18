// T22 P2b 验证：useImportPlacement + platform 适配后的真实导入/摆放编排回归。
// 真 Electron + CDP；自建 PNG/视频夹具（不依赖 t8 输出）；输出 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PT_E2E_PORT || 9495), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T22_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't22-userdata');
const assetsDir = path.join(OUT, 't22-assets');
const LOGFILE = path.join(OUT, 't22-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900))); };
for (const d of [userData, assetsDir]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true });
// —— 自建夹具：纯色 PNG 序列 + 单图；bundled ffmpeg 生成 0.5s 小视频（不依赖其他 harness 的 out 产物） ——
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0); return Buffer.concat([len, td, crc]); }
function solidPng(w, h, rgb) { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; } const raw = Buffer.concat(Array.from({ length: h }, () => row)); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]); }
const seqPaths = [];
for (let i = 1; i <= 4; i++) { const name = 't22_shot_' + String(i).padStart(4, '0') + '.png'; const p = path.join(assetsDir, name); fs.writeFileSync(p, solidPng(160, 90, [30 + i * 40, 80, 200 - i * 20])); seqPaths.push(p.replace(/\\/g, '/')); }
const singlePath = path.join(assetsDir, 't22_single.png').replace(/\\/g, '/'); fs.writeFileSync(singlePath, solidPng(160, 90, [230, 190, 40]));
const videoPath = path.join(assetsDir, 't22_direct.mp4').replace(/\\/g, '/');
const ff = spawnSync(path.join(ROOT, 'resources/ffmpeg/ffmpeg.exe'), ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=24', '-t', '0.5', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', videoPath], { encoding: 'utf8', timeout: 60000 });
if (ff.status !== 0 || !fs.existsSync(videoPath)) throw new Error('fixture ffmpeg failed: ' + String(ff.stderr || '').slice(-300));
const project = { version: 1, name: 'T22 P2b 编排自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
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
  await ctx.ev('(' + installHelpers.toString() + ')()');
  return ctx;
}
async function clickText(c, sel, text) { return c.ev("(() => { const el = [...document.querySelectorAll(" + JSON.stringify(sel) + ")].find((e) => e.textContent.trim() === " + JSON.stringify(text) + "); if (!el) return false; el.click(); return true; })()"); }
async function setMode(c, mode) {
  const cur = await c.ev('window.__p1Test.store.getState().editorMode');
  if (cur === mode) { await sleep(150); return cur; }
  if (mode === 'review' || mode === 'edit') {
    await clickText(c, '.workspace-switch button', mode === 'review' ? '审片' : '剪辑');
    try { await waitFor(c.ev, 'window.__p1Test.store.getState().editorMode === ' + JSON.stringify(mode), 'mode ' + mode, 3000); } catch {}
  }
  const now = await c.ev('window.__p1Test.store.getState().editorMode');
  if (now !== mode) { await c.ev('window.__p1Test.store.getState().setEditorMode(' + JSON.stringify(mode) + '); true'); await sleep(250); }
  await sleep(450);
  return c.ev('window.__p1Test.store.getState().editorMode');
}
function installHelpers() {
  const q = (s, r) => (r || document).querySelector(s);
  const qa = (s, r) => [...(r || document).querySelectorAll(s)];
  const top = (s) => { const p = s.history.past; return p.length ? p[p.length - 1] : null; };
  window.__t22 = {
    state: () => { const s = window.__p1Test.store.getState(); const p = s.project; const t = top(s); return { mode: s.editorMode, review: !!(document.querySelector('.p1-shell') && document.querySelector('.p1-shell').classList.contains('review-mode')), sources: p.sources.map((x) => ({ id: x.id, name: x.name, type: x.type, assets: x.assets ? x.assets.length : 0 })), clips: p.tracks.reduce((n, tr) => n + tr.clips.length, 0), tracks: p.tracks.length, past: s.history.past.length, future: s.history.future.length, topLabel: t ? t.label : null, topCap: t ? t.capability : null, name: p.name, frame: p.currentFrame, ce: s.commandError ? { seq: s.commandError.seq, message: s.commandError.message } : null }; },
    placement: () => { const m = q('.placement-modal'); if (!m) return { open: false }; const ti = qa('input[name=p12-place-target]', m); const mi = qa('input[name=p12-place-mode]', m); return { open: true, review: m.getAttribute('data-placement-review'), targets: ti.map((i) => ({ value: i.value, checked: i.checked, disabled: i.disabled })), modes: mi.map((i) => ({ value: i.value, checked: i.checked })), start: (q('input[data-placement-start]', m) || {}).value, confirm: ((q('[data-placement-confirm]', m) || {}).textContent || '').trim(), summary: ((q('[data-placement-summary]', m) || {}).textContent || '').replace(/\s+/g, ' ').trim() }; },
    toast: () => { const t = q('.toast'); return t ? { text: t.textContent.trim(), cls: t.className, count: qa('.toast').length } : { text: '', cls: '', count: 0 }; },
    clickTarget: (v) => { const i = q('.placement-modal input[name=p12-place-target][value="' + v + '"]'); if (!i) return false; i.click(); return true; },
    clickConfirm: () => { const b = q('.placement-modal [data-placement-confirm]'); if (!b || b.disabled) return false; b.click(); return true; },
    clickCancel: () => { const b = qa('.placement-modal .modal-footer button').find((x) => x.textContent.trim() === '取消'); if (!b) return false; b.click(); return true; },
    stubPlace: (on) => { const st = window.__p1Test.store; if (on) { if (!window.__t22OrigPlace) window.__t22OrigPlace = st.getState().placeImportedSources; st.setState({ placeImportedSources: () => { const cur = st.getState(); st.setState({ commandError: { seq: (cur.commandError ? cur.commandError.seq : 0) + 1, message: '注入通用命令失败（不应覆盖待摆文案）' } }); return { ok: false, reason: 'forbidden-media-stage', message: '注入失败测试：素材仍保留在待摆队列' }; } }); } else if (window.__t22OrigPlace) { st.setState({ placeImportedSources: window.__t22OrigPlace }); window.__t22OrigPlace = null; } return true; },
    scanInfo: () => { const m = q('.import-modal:not(.placement-modal)'); if (!m) return { open: false }; return { open: true, header: ((q('.modal-header > div', m) || {}).textContent || '').trim(), buttons: qa('.modal-footer button', m).map((b) => ({ text: b.textContent.trim(), disabled: b.disabled })) }; },
    clickScanImport: () => { const m = q('.import-modal:not(.placement-modal)'); if (!m) return { ok: false }; const b = qa('.modal-footer button', m).find((x) => x.textContent.trim().indexOf('导入并加入轨道') >= 0); if (!b) return { ok: false }; if (b.disabled) return { ok: false, disabled: true }; b.click(); return { ok: true }; },
    cancelScan: () => { const m = q('.import-modal:not(.placement-modal)'); if (!m) return false; const b = qa('.modal-footer button', m).find((x) => x.textContent.trim() === '取消'); if (!b) return false; b.click(); return true; },
  };
  return true;
}
const reOpen = 'true';

async function runT22() {
  log('launch T22'); const c = await boot(); const ev = c.ev; const shot = c.shot;
  const st = () => ev('window.__t22.state()');
  const placement = () => ev('window.__t22.placement()');
  const toast = () => ev('window.__t22.toast()');
  const srcSingle = async () => ev('window.api.p1.importSingleImage(' + JSON.stringify(singlePath) + ')');
  const waitPlacement = async (open, label) => { await waitFor(ev, '!!document.querySelector(".placement-modal") === ' + (open ? 'true' : 'false'), label || ('placement ' + open), 15000); await sleep(320); };
  let s = await st();
  check('t22-boot-edit-seeded-empty', s.mode === 'edit' && s.clips === 0 && s.sources.length === 0 && s.past === 0 && s.review === false, s);

  // ① direct 视频：__p1Test.importVideo（首渲染闭包）→ hook importVideo → platform/files → place auto。
  await ev('window.__p1Test.importVideo(' + JSON.stringify(videoPath) + ').then(() => new Promise((r) => setTimeout(r, 650)))');
  s = await st(); const tDirect = await toast();
  steps.directVideo = { s, t: tDirect };
  check('t22-direct-video-import-via-first-render-hook', s.clips === 1 && s.sources.length === 1 && s.sources[0].type === 'video' && s.past === 1 && s.topLabel === '导入并摆放素材' && s.topCap === 'timeline.edit' && tDirect.text.indexOf('已导入视频：') === 0 && String(tDirect.cls).indexOf('ok') >= 0, steps.directVideo);
  await shot('t22-direct-video');

  // ② 待摆队列：单图默认 sequence/auto/当前帧；取消零副作用。
  const src1 = await srcSingle(); const beforeCancel = await st();
  await ev('window.__p1Test.queueSources([' + JSON.stringify(src1) + '], "single", "timeline"); true'); await waitPlacement(true, 'single auto dialog');
  const p1 = await placement();
  const cancelOk = await ev('window.__t22.clickCancel()'); await waitPlacement(false, 'cancel closes'); await sleep(350);
  s = await st();
  steps.queueAutoCancel = { p1, cancelOk, s, before: { clips: beforeCancel.clips, sources: beforeCancel.sources.length, past: beforeCancel.past, frame: beforeCancel.frame } };
  const checkedTarget = (p, v) => p.targets.some((x) => x.value === v && x.checked);
  check('t22-queued-single-default-sequence-auto-current-frame', p1.open === true && p1.review === '0' && checkedTarget(p1, 'auto') && p1.modes.some((m) => m.value === 'sequence' && m.checked) && Number(p1.start) === beforeCancel.frame + 1 && p1.confirm === '确认摆放', p1);
  check('t22-queue-cancel-closes-without-side-effects', cancelOk === true && s.clips === beforeCancel.clips && s.sources.length === beforeCancel.sources.length && s.past === beforeCancel.past && s.mode === 'edit', { cancelOk, s, before: beforeCancel });

  // ③ 待摆确认（单图 auto）：入轨/入素材库/历史/文案。
  await ev('window.__p1Test.queueSources([' + JSON.stringify(src1) + '], "single", "timeline"); true'); await waitPlacement(true, 'single dialog 2');
  const confirm1 = await ev('window.__t22.clickConfirm()'); await waitPlacement(false, 'confirm closes'); await sleep(1100);
  s = await st(); const t1 = await toast();
  steps.queueAutoConfirm = { confirm1, s, t1 };
  check('t22-queue-confirm-places-single-and-notifies', confirm1 === true && s.clips === beforeCancel.clips + 1 && s.sources.length === beforeCancel.sources.length + 1 && s.past === beforeCancel.past + 1 && s.topLabel === '导入并摆放素材' && s.topCap === 'timeline.edit' && t1.text.indexOf('已摆放 1 个片段：') === 0, steps.queueAutoConfirm);

  // ④ edit 下 intent=library：App 传参 defaultTarget=library（shared helper + hook placementDefaults 接线），只入库不入轨。
  const src2 = await srcSingle(); const beforeLib = await st();
  await ev('window.__p1Test.queueSources([' + JSON.stringify(src2) + '], "single", "library"); true'); await waitPlacement(true, 'library intent dialog');
  const p2 = await placement();
  await ev('window.__t22.clickConfirm()'); await waitPlacement(false, 'library confirm closes'); await sleep(500);
  s = await st(); const t2 = await toast();
  steps.editLibrary = { p2, s, t2 };
  check('t22-edit-library-intent-defaults-library-and-stores-only', p2.open === true && checkedTarget(p2, 'library') && p2.confirm === '存入素材库' && s.clips === beforeLib.clips && s.sources.length === beforeLib.sources.length + 1 && s.past === beforeLib.past + 1 && s.topLabel === '导入到素材库' && s.topCap === 'media.stage' && t2.text.indexOf('已存入素材库：') === 0, steps.editLibrary);

  // ⑤ 审片默认 library：即使 intent=timeline、App defaultTarget=auto，由 ImportDialog reviewOnly 初始为 library；确认仅入库，仍在审片。
  await setMode(c, 'review');
  const src3 = await srcSingle(); const beforeRevLib = await st();
  await ev('window.__p1Test.queueSources([' + JSON.stringify(src3) + '], "single", "timeline"); true'); await waitPlacement(true, 'review dialog library');
  const p3 = await placement();
  await ev('window.__t22.clickConfirm()'); await waitPlacement(false, 'review library closes'); await sleep(550);
  s = await st(); const t3 = await toast();
  steps.reviewLibrary = { p3, s, t3 };
  check('t22-review-default-library-via-reviewOnly-stores-only', p3.open === true && p3.review === '1' && checkedTarget(p3, 'library') && p3.confirm === '存入素材库' && s.mode === 'review' && s.review === true && s.clips === beforeRevLib.clips && s.sources.length === beforeRevLib.sources.length + 1 && s.past === beforeRevLib.past + 1 && s.topLabel === '导入到素材库' && s.topCap === 'media.stage' && t3.text.indexOf('已存入素材库：') === 0, steps.reviewLibrary);
  await shot('t22-review-library');

  // ⑥ 审片里选择非 library → 确认前先恢复剪辑布局并摆放成功（workspace/restoreEditLayout/setShowTimeline 注入）。
  const src4 = await srcSingle(); const beforeSwitch = await st();
  await ev('window.__p1Test.queueSources([' + JSON.stringify(src4) + '], "single", "timeline"); true'); await waitPlacement(true, 'review dialog switch');
  const p4 = await placement();
  const targetSet = await ev('window.__t22.clickTarget("auto")'); await sleep(250);
  const p4b = await placement();
  await ev('window.__t22.clickConfirm()'); await waitPlacement(false, 'review switch confirm closes');
  try { await waitFor(ev, 'window.__p1Test.store.getState().editorMode === "edit"', 'switch to edit', 5000); } catch {}
  await sleep(1000);
  s = await st(); const t4 = await toast();
  steps.reviewSwitchEdit = { p4, targetSet, p4b, s, t4 };
  check('t22-review-non-library-switches-to-edit-and-places', p4.review === '1' && checkedTarget(p4, 'library') && targetSet === true && checkedTarget(p4b, 'auto') && s.mode === 'edit' && s.review === false && s.clips === beforeSwitch.clips + 1 && s.sources.length === beforeSwitch.sources.length + 1 && s.past === beforeSwitch.past + 1 && s.topLabel === '导入并摆放素材' && s.topCap === 'timeline.edit' && t4.text.indexOf('已摆放 1 个片段：') === 0, steps.reviewSwitchEdit);
  await shot('t22-review-switch-edit');

  // ⑦ 失败注入：保留待摆队列/弹窗，commandError 通用 toast 不覆盖更具体的待摆文案；恢复后重试成功。
  const src5 = await srcSingle(); await ev('window.__p1Test.queueSources([' + JSON.stringify(src5) + '], "single", "timeline"); true'); await waitPlacement(true, 'failure dialog');
  await ev('window.__t22.stubPlace(true)'); await sleep(180);
  const beforeFail = await st();
  await ev('window.__t22.clickConfirm()'); await sleep(650);
  const failOpen = await ev('!!document.querySelector(".placement-modal")');
  const failState = await st(); const failToast = await toast();
  await sleep(700);
  const failToast2 = await toast(); const failState2 = await st();
  steps.failureRetention = { failOpen, failState, failToast, failToast2, failState2 };
  check('t22-failed-placement-keeps-dialog-and-queue-with-specific-toast-once', failOpen === true && failState.clips === beforeFail.clips && failState.sources.length === beforeFail.sources.length && failState.past === beforeFail.past && failState.ce && failState.ce.message === '注入通用命令失败（不应覆盖待摆文案）' && failToast.count === 1 && failToast.text === '注入失败测试：素材仍保留在待摆队列' && String(failToast.cls).indexOf('error') >= 0 && failToast2.count === 1 && failToast2.text === failToast.text && failState2.ce.seq === failState.ce.seq, steps.failureRetention);
  await shot('t22-failure-keeps-queue');
  await ev('window.__t22.stubPlace(false)'); await sleep(220);
  const beforeRetry = await st();
  await ev('window.__t22.clickConfirm()'); await waitPlacement(false, 'retry closes'); await sleep(1000);
  s = await st(); const tRetry = await toast();
  steps.failureRetry = { s, tRetry, beforeRetry: { clips: beforeRetry.clips, sources: beforeRetry.sources.length, past: beforeRetry.past } };
  check('t22-failed-placement-retry-succeeds-after-restore', s.clips === beforeRetry.clips + 1 && s.sources.length === beforeRetry.sources.length + 1 && s.past === beforeRetry.past + 1 && s.topLabel === '导入并摆放素材' && tRetry.text.indexOf('已摆放 1 个片段：') === 0, steps.failureRetry);

  // ⑧ 真实 scanImages + openImport 扫描态：打开、取消零副作用；再次打开并导入→onImportedSource→待摆 images→确认（含 800ms refreshImageSource 适配路径）。
  const scan = await ev('window.api.p1.scanImages(' + JSON.stringify(seqPaths) + ')');
  const beforeScan = await st();
  await ev('window.__p1Test.openImport(' + JSON.stringify(scan) + '); true');
  await waitFor(ev, '!!document.querySelector(".import-modal:not(.placement-modal)")', 'scan dialog open', 5000); await sleep(350);
  const scanInfo1 = await ev('window.__t22.scanInfo()');
  const scanCancel = await ev('window.__t22.cancelScan()');
  await waitFor(ev, '!document.querySelector(".import-modal:not(.placement-modal)")', 'scan dialog closed', 5000); await sleep(350);
  s = await st();
  steps.scanOpenCancel = { scanInfo1, scanCancel, s, before: beforeScan };
  check('t22-openImport-scan-dialog-cancel-no-side-effects', scanInfo1.open === true && scanInfo1.header === '导入序列帧' && scanInfo1.buttons.some((b) => b.text === '导入并加入轨道') && scanCancel === true && s.clips === beforeScan.clips && s.sources.length === beforeScan.sources.length && s.past === beforeScan.past, steps.scanOpenCancel);
  await ev('window.__p1Test.openImport(' + JSON.stringify(scan) + '); true');
  await waitFor(ev, '!!document.querySelector(".import-modal:not(.placement-modal)")', 'scan dialog reopen', 5000); await sleep(350);
  let scanClick = { ok: false };
  for (let i = 0; i < 30; i++) { scanClick = await ev('window.__t22.clickScanImport()'); if (scanClick.ok) break; await sleep(300); }
  let scanImported = false;
  try { await waitFor(ev, '!!document.querySelector(".placement-modal")', 'scan->pending images dialog', 12000); scanImported = true; } catch (e) { steps.scanImportErr = String(e).slice(0, 400); }
  let scanPlacement = scanImported ? await placement() : { open: false };
  if (scanImported) { await ev('window.__t22.clickConfirm()'); await waitPlacement(false, 'scan placement closes'); await sleep(1100); }
  s = await st(); const tScan = await toast();
  steps.scanImportFlow = { scanClick, scanImported, scanPlacement, s, tScan };
  check('t22-scanImages-openImport-import-confirm-places-images-source', scanClick.ok === true && scanImported === true && scanPlacement.open === true && s.clips === beforeScan.clips + 1 && s.sources.some((x) => x.type === 'images' && x.assets === 4) && s.past === beforeScan.past + 1 && s.topLabel === '导入并摆放素材' && tScan.text.indexOf('已摆放 1 个片段：') === 0, steps.scanImportFlow);

  // ⑨ 统计与收尾截图。
  const finalS = await st();
  steps.final = finalS;
  check('t22-final-state-healthy', finalS.mode === 'edit' && finalS.ce && finalS.ce.message === '注入通用命令失败（不应覆盖待摆文案）' && problems.length === 0, { finalS, problems });
  await shot('t22-final');
}

try { await runT22(); } catch (e) { results.fatal = String((e && e.stack) || e); log('FATAL ' + results.fatal); }
try { ctx?.close(); } catch {} await sleep(300); killProc();
const failed = checks.filter((x) => !x.pass).length;
results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
fs.writeFileSync(path.join(OUT, 't22-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T22_RESULT ' + JSON.stringify(results.summary) + (results.fatal ? ' FATAL ' + results.fatal : ''));
process.exit(failed || results.fatal || problems.length ? 1 : 0);
