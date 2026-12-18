// T23 P3a 验证：渲染计划迁移后的真实预览/导出回归（标注、转场、旧多画面、PNG、真实 MOV 直通、审片边界）。
// 真 Electron + CDP；自建 PNG/视频夹具；不新增 __p1Test 计划出口；输出 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PT_E2E_PORT || 9496), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T23_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't23-userdata');
const assetsDir = path.join(OUT, 't23-assets');
const pngDir = path.join(OUT, 't23-export', 'png');
const exportDir = path.join(OUT, 't23-export');
const LOGFILE = path.join(OUT, 't23-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : ' :: ' + JSON.stringify(detail).slice(0, 1200))); };
for (const d of [userData, assetsDir, exportDir]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true }); fs.mkdirSync(pngDir, { recursive: true });
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0); return Buffer.concat([len, td, crc]); }
function solidPng(w, h, rgb) { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; } const raw = Buffer.concat(Array.from({ length: h }, () => row)); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]); }
const COLORS = { red: [220, 30, 30], green: [30, 180, 60], blue: [30, 80, 220], yellow: [235, 200, 30] };
const srcs = {};
for (const [name, rgb] of Object.entries(COLORS)) {
  const file = path.join(assetsDir, 't23_' + name + '.png'); fs.writeFileSync(file, solidPng(320, 180, rgb));
  const forward = file.replace(/\\/g, '/'); const u = 'file:///' + forward;
  const asset = { id: 'a-' + name, frameNumber: 1, name: 't23_' + name + '.png', ext: 'png', path: forward, originalUrl: u, proxyUrl: null, proxyPath: null, thumbUrl: u, thumbPath: null, hasAlpha: false, width: 320, height: 180, size: fs.statSync(file).size };
  srcs[name] = { id: 'src-' + name, type: 'images', name, prefix: 't23_' + name + '_', fps: '24', fpsValue: 24, width: 320, height: 180, defaultHold: 1, alignment: 'automatic', assets: [asset], missingFrames: [], missingCount: 0 };
}
const videoPath = path.join(assetsDir, 't23_direct.mp4').replace(/\\/g, '/');
const ff = spawnSync(path.join(ROOT, 'resources/ffmpeg/ffmpeg.exe'), ['-y', '-f', 'lavfi', '-i', 'color=c=0x2e86de:s=320x180:r=24', '-t', '1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', videoPath], { encoding: 'utf8', timeout: 60000 });
if (ff.status !== 0 || !fs.existsSync(videoPath)) throw new Error('fixture ffmpeg failed: ' + String(ff.stderr || '').slice(-300));
const fileUrl = 'file:///' + videoPath;
const sv = { id: 'src-video', type: 'video', name: 't23_direct', path: videoPath, url: fileUrl, proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 1, durationFrames: 24, fps: 24, width: 320, height: 180, alignment: 'automatic' };
const base = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const imgClip = (id, color, start, duration, extra = {}) => ({ ...base, ...extra, id, name: id, type: 'images', sourceId: 'src-' + color, start, duration, inFrame: 1, outFrame: 1, holds: { ['a-' + color]: duration } });
const colorAnnotation = { id: 'ann-1', tool: 'pen', color: '#00ff00', width: 10, frame: 0, duration: 24, points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }], layer: 'foreground', opacity: 100 };
const projectShape = { version: 1, name: 'T23 P3a 渲染计划自测', width: 320, height: 180, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sequences: [], markers: [], playQueue: [], queueEnabled: false };
const mainProject = { ...projectShape, name: 'T23 P3a 渲染计划自测', sources: [srcs.red, srcs.blue], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [imgClip('clip-a', 'red', 0, 8), imgClip('clip-b', 'blue', 8, 16, { transitionIn: { type: 'dissolve', duration: 4 } })] }], annotations: [colorAnnotation] };
const montageProject = { ...projectShape, name: 'T23 旧多画面（无 mode preset 2x2）', sources: [srcs.red, srcs.green, srcs.blue, srcs.yellow], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [imgClip('c-red', 'red', 0, 24), imgClip('c-green', 'green', 0, 24), imgClip('c-blue', 'blue', 0, 24), imgClip('c-yellow', 'yellow', 0, 24)] }], montage: { preset: '2x2', slots: ['c-red', 'c-green', 'c-blue', 'c-yellow'] }, annotations: [] };
const directProject = { ...projectShape, name: 'T23 直通视频', sources: [sv], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...base, id: 'vclip-1', name: '直通视频', type: 'video', sourceId: 'src-video', start: 0, duration: 24, inFrame: 0, outFrame: 24 }] }], annotations: [] };
const annotatedVideoProject = { ...directProject, name: 'T23 带标注视频（不得直通）', annotations: [colorAnnotation] };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project: mainProject }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
let child = null, ctx = null;
function launch() {
  const env = { ...process.env, PT_USER_DATA: userData, PT_APP_ROOT: ROOT, PT_FORCE_LIBX264: '1' }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore', detached: false });
}
async function connect() {
  let page = null;
  for (let i = 0; i < 100; i++) { await sleep(350); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) break; } catch {} }
  if (!page) throw new Error('no main page at ' + PORT);
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') { const t = m.params.entry.text || ''; if (!/Failed to load resource/.test(t)) problems.push('log:' + t.slice(0, 300)); } });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 60000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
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
async function clickText(c, sel, text) { return c.ev('(() => { const el = [...document.querySelectorAll(' + JSON.stringify(sel) + ')].find((e) => e.textContent.trim() === ' + JSON.stringify(text) + '); if (!el) return false; el.click(); return true; })()'); }
function installHelpers() {
  const q = (s, r) => (r || document).querySelector(s);
  const hashBytes = (d) => { let h = 2166136261; for (let i = 0; i < d.length; i += 4) { h = Math.imul(h ^ d[i], 16777619); h = Math.imul(h ^ d[i + 1], 16777619); h = Math.imul(h ^ d[i + 2], 16777619); h = Math.imul(h ^ d[i + 3], 16777619); } return h >>> 0; };
  const pick = (d, w, pts) => pts.map(([x, y]) => { const i = (y * w + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; });
  window.__t23 = {
    render: async (P, frame, include, pts) => { const c = window.__p1Test.compositor; const cv = await c.renderFull(P, frame, true, false, false, include); const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; return { w: cv.width, h: cv.height, hash: hashBytes(d), samples: pick(d, cv.width, pts) }; },
    decodePng: async (b64, pts) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const g = cv.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, cv.width, cv.height).data; return { w: cv.width, h: cv.height, hash: hashBytes(d), samples: pick(d, cv.width, pts) }; },
    pausePreview: () => { const c = window.__p1Test.compositor; if (!window.__t23OrigPreview) window.__t23OrigPreview = c.drawPreview.bind(c); c.drawPreview = async () => {}; return true; },
    resumePreview: () => { const c = window.__p1Test.compositor; if (window.__t23OrigPreview) { c.drawPreview = window.__t23OrigPreview; window.__t23OrigPreview = null; } return true; },
    state: () => { const s = window.__p1Test.store.getState(); const p = s.project; return { mode: s.editorMode, name: p.name, annotations: (p.annotations || []).length, sources: p.sources.length, clips: p.tracks.reduce((n, t) => n + t.clips.length, 0), past: s.history.past.length, frame: p.currentFrame, hasExecute: typeof s.executeCommand === 'function', canvas: [p.width, p.height], shellOk: !!q('.p1-shell'), viewerCanvas: !!q('.viewer-wrap canvas'), task: (q('.workspace-switch button.active') || {}).textContent || '' }; },
  };
  return true;
}
const PTS = { center: [[160, 90]], quad: [[77, 42], [242, 42], [77, 137], [237, 137]] };
const near = (px, rgb, tol = 40) => Array.isArray(px) && Math.abs(px[0] - rgb[0]) <= tol && Math.abs(px[1] - rgb[1]) <= tol && Math.abs(px[2] - rgb[2]) <= tol;
const isRed = (p) => p && p[0] > 170 && p[1] < 90 && p[2] < 90;
const isGreenAnnotation = (p) => p && p[1] > 170 && p[0] < 90 && p[2] < 90;
const isBlue = (p) => p && p[2] > 160 && p[0] < 100;
const readDirectLog = () => { try { return fs.readFileSync(path.join(userData, 'logs/error.log'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).filter((r) => String(r.operation || '').indexOf('export.direct.') === 0); } catch { return []; } };
function decodeJpegOrPngToRaw(file) { const ffm = spawnSync(path.join(ROOT, 'resources/ffmpeg/ffmpeg.exe'), ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { maxBuffer: 40 * 1024 * 1024, timeout: 30000 }); return { status: ffm.status, bytes: ffm.stdout ? ffm.stdout.length : 0, buf: ffm.stdout, err: String(ffm.stderr || '').slice(0, 300) }; }
const rawPixel = (buf, w, x, y) => { const i = (y * w + x) * 3; return i + 2 < buf.length ? [buf[i], buf[i + 1], buf[i + 2]] : null; };
async function runT23() {
  log('launch T23'); const c = await boot(); const ev = c.ev; const shot = c.shot;
  const renderOnce = (P, frame, include, pts) => ev('window.__t23.render(' + JSON.stringify(P) + ',' + frame + ',' + include + ',' + JSON.stringify(pts) + ')');
  const render = async (P, frame, include, pts) => { let prev = null; for (let i = 0; i < 8; i++) { const r = await renderOnce(P, frame, include, pts); await sleep(320); const lit = include || r.samples.some((p) => p[0] || p[1] || p[2]); if (prev && prev.hash === r.hash && lit) return r; prev = r; } return prev; };
  const state = () => ev('window.__t23.state()');
  const setProject = async (P) => { await ev('window.__p1Test.store.getState().setProject(' + JSON.stringify(P) + '); true'); await sleep(500); };
  let s = await state(); steps.boot = s;
  check('t23-boot-seeded-main-project', s.name === mainProject.name && s.annotations === 1 && s.sources === 2 && s.clips === 2 && s.past === 0 && s.hasExecute && s.shellOk && s.viewerCanvas && s.canvas[0] === 320 && s.canvas[1] === 180, s);
  await ev('window.__t23.pausePreview()'); await sleep(200);
  // ① 真实预览合成：标注显示、关标注不显示、转场混合与结束后纯色。
  const mainOn = await render(mainProject, 0, true, PTS.center);
  const mainOff = await render(mainProject, 0, false, PTS.center);
  steps.previewAnnotation = { mainOn, mainOff };
  check('t23-preview-annotation-drawn', mainOn.w === 320 && mainOn.h === 180 && isGreenAnnotation(mainOn.samples[0]) && isRed(mainOff.samples[0]), steps.previewAnnotation);
  const trMix = await render(mainProject, 9, false, PTS.center);
  const trEnd = await render(mainProject, 18, false, PTS.center);
  steps.previewTransition = { trMix, trEnd };
  check('t23-preview-dissolve-transition-and-normal-frames', trMix.hash !== mainOff.hash && trMix.samples[0][0] > 60 && trMix.samples[0][2] > 60 && isBlue(trEnd.samples[0]), steps.previewTransition);
  // ② 旧多画面（montage 无 mode、preset 2x2、slots）：四象限分别取到四个源画面颜色。
  const mt = await render(montageProject, 0, false, PTS.quad); steps.previewMontage = mt;
  check('t23-preview-legacy-montage-2x2-four-quadrants', near(mt.samples[0], COLORS.red) && near(mt.samples[1], COLORS.green) && near(mt.samples[2], COLORS.blue) && near(mt.samples[3], COLORS.yellow), mt);
  // ③ UI 截图：恢复 Viewer 预览循环，把旧多画面工程挂到真实 store。
  await setProject(montageProject); await ev('window.__p1Test.store.getState().setCurrentFrame(0); window.__t23.resumePreview(); true'); await sleep(1400);
  const shotFile = await shot('t23-preview-legacy-montage');
  steps.montageShot = { shotFile, bytes: fs.existsSync(shotFile) ? fs.statSync(shotFile).size : 0, state: await state() };
  check('t23-preview-legacy-montage-visible-ui-screenshot', fs.existsSync(shotFile) && fs.statSync(shotFile).size > 15000 && steps.montageShot.state.shellOk, steps.montageShot);
  await ev('window.__t23.pausePreview()'); await sleep(200);
  // ④ PNG 导出（带标注）：输出文件中心为标注绿色，与关闭标注的预览基线不同。
  await setProject(mainProject);
  let pngOut = null, pngErr = null;
  try { pngOut = await ev('window.__p1Test.export(' + JSON.stringify(pngDir) + ', "png", 0, 1, "numbered")'); } catch (e) { pngErr = String(e && e.message || e).slice(0, 500); }
  const pngFiles = fs.existsSync(pngDir) ? fs.readdirSync(pngDir).filter((f) => /\.png$/i.test(f)).sort() : [];
  let pngDecoded = null;
  if (pngFiles.length) { const b64 = fs.readFileSync(path.join(pngDir, pngFiles[0])).toString('base64'); pngDecoded = await ev('window.__t23.decodePng(' + JSON.stringify(b64) + ',' + JSON.stringify(PTS.center) + ')'); }
  steps.pngExport = { pngOut, pngErr, pngFiles, pngDecoded, baseCenter: mainOff.samples[0] };
  check('t23-export-png-with-annotation-visible', !pngErr && pngOut && pngOut.frames === 1 && pngFiles.length === 1 && pngDecoded && isGreenAnnotation(pngDecoded.samples[0]) && pngDecoded.hash !== mainOff.hash, steps.pngExport);
  // ⑤ 真实 MOV 直通：单视频轨、无标注/无转场 → FFmpeg 直通日志 begin→finish 无 fallback，文件可解码。
  await setProject(directProject);
  const directPath = path.join(exportDir, 't23-direct.mov');
  const logsBefore = readDirectLog().length;
  let movOut = null, movErr = null;
  try { movOut = await ev('window.__p1Test.export(' + JSON.stringify(directPath) + ', "mov", 0, 24, "numbered", undefined)'); } catch (e) { movErr = String(e && e.message || e).slice(0, 700); }
  const directLogs = readDirectLog().filter((r) => r.outputPath === directPath);
  const beginIdx = directLogs.findIndex((r) => r.operation === 'export.direct.begin');
  const finishIdx = directLogs.findIndex((r) => r.operation === 'export.direct.finish');
  const fallbackIdx = directLogs.findIndex((r) => r.operation === 'export.direct.fallback');
  const movOk = fs.existsSync(directPath) && fs.statSync(directPath).size > 1000;
  const movRaw = movOk ? decodeJpegOrPngToRaw(directPath) : null;
  const movCenter = movRaw && movRaw.buf && movRaw.buf.length >= 320 * 180 * 3 ? rawPixel(movRaw.buf, 320, 160, 90) : null;
  steps.directMov = { movOut, movErr, directLogs, newDirectLogCount: readDirectLog().length - logsBefore, exists: movOk, bytes: movOk ? fs.statSync(directPath).size : 0, rawLen: movRaw && movRaw.bytes, center: movCenter };
  check('t23-export-direct-mov-logs-begin-finish-no-fallback', !movErr && movOut && movOut.frames === 24 && movOk && beginIdx >= 0 && finishIdx > beginIdx && fallbackIdx < 0, steps.directMov);
  check('t23-export-direct-mov-decodable-blue-video', movCenter && movCenter[2] > 140 && movCenter[0] < 110, { center: movCenter, rawLen: movRaw && movRaw.bytes });
  // ⑥ 带标注的单视频不得走直通（必须合成标注）；导出仍成功且无该输出路径的 direct 日志。
  await setProject(annotatedVideoProject);
  const annotatedPath = path.join(exportDir, 't23-annotated.mov');
  let annMovOut = null, annMovErr = null;
  try { annMovOut = await ev('window.__p1Test.export(' + JSON.stringify(annotatedPath) + ', "mov", 0, 3, "numbered", undefined)'); } catch (e) { annMovErr = String(e && e.message || e).slice(0, 700); }
  await sleep(600);
  const annDirectLogs = readDirectLog().filter((r) => r.outputPath === annotatedPath);
  const annRaw = fs.existsSync(annotatedPath) ? decodeJpegOrPngToRaw(annotatedPath) : null;
  const annCenter = annRaw && annRaw.buf && annRaw.buf.length >= 320 * 180 * 3 ? rawPixel(annRaw.buf, 320, 160, 90) : null;
  steps.annotatedMov = { annMovOut, annMovErr, annDirectLogs, exists: fs.existsSync(annotatedPath), bytes: fs.existsSync(annotatedPath) ? fs.statSync(annotatedPath).size : 0, rawLen: annRaw && annRaw.bytes, center: annCenter };
  check('t23-export-annotated-mov-bypasses-direct-and-burns-annotation', !annMovErr && annMovOut && annMovOut.frames === 3 && fs.existsSync(annotatedPath) && annDirectLogs.length === 0 && isGreenAnnotation(annCenter), steps.annotatedMov);
  // ⑦ 审片边界回归：P2a 命令入口仍在；审片改时间线被拒且工程/历史不变。
  await clickText(c, '.workspace-switch button', '审片'); await sleep(700);
  const beforeReview = await state();
  const cmdRes = await ev('window.__p1Test.store.getState().executeCommand({ type: "timeline.setName", name: "T23 审片越权" })');
  await sleep(250); const afterReview = await state();
  steps.reviewBoundary = { beforeReview, cmdRes, afterReview };
  check('t23-review-mode-timeline-edit-still-forbidden', afterReview.mode === 'review' && cmdRes && cmdRes.ok === false && cmdRes.reason === 'forbidden' && afterReview.name === beforeReview.name && afterReview.past === beforeReview.past, steps.reviewBoundary);
  await clickText(c, '.workspace-switch button', '剪辑'); await sleep(700);
  s = await state(); check('t23-back-to-edit-after-review-check', s.mode === 'edit', s);
  await shot('t23-final');
  results.durationMs = Date.now() - started;
}
const started = Date.now();
try { await runT23(); } catch (e) { results.fatal = String((e && e.stack) || e).slice(0, 2500); log('FATAL ' + results.fatal); }
finally {
  try { if (ctx) ctx.close(); } catch {}
  try { killProc(); } catch {}
  const failed = checks.filter((x) => !x.pass).length; const ok = !results.fatal && failed === 0 && problems.length === 0;
  results.ok = ok; results.failed = failed; results.checksCount = checks.length; results.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(OUT, 't23-verify-result.json'), JSON.stringify(results, null, 2));
  fs.appendFileSync(LOGFILE, 'T23_RESULT ' + JSON.stringify({ checks: checks.length, failed, problems: problems.length, shots: shots.length, fatal: results.fatal ? true : false }) + '\n');
  console.log('T23_RESULT ' + JSON.stringify({ checks: checks.length, failed, problems: problems.length, shots: shots.length, fatal: results.fatal ? true : false }));
  process.exit(ok ? 0 : 1);
}
