// T24 P3b 验证：schema 迁移/会话状态机/legacy 清理/诊断包审计/旧工程打开保存/TGA 代理补建（真 Electron + CDP）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PT_E2E_PORT || 9497), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T24_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't24-userdata');
const assetsDir = path.join(OUT, 't24-assets');
const exportDir = path.join(OUT, 't24-export');
const SESSION_DIR = path.join(userData, 'session-cache');
const SESSION = path.join(SESSION_DIR, 'session.json');
const LOGFILE = path.join(OUT, 't24-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : ' :: ' + JSON.stringify(detail).slice(0, 1500))); };
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
for (const d of [userData, assetsDir, exportDir]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'logs'), { recursive: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true }); fs.mkdirSync(exportDir, { recursive: true });
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0); return Buffer.concat([len, td, crc]); }
function solidPng(w, h, rgb) { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; } const raw = Buffer.concat(Array.from({ length: h }, () => row)); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]); }
const bluePng = path.join(assetsDir, 't24_blue.png'); fs.writeFileSync(bluePng, solidPng(320, 180, [30, 80, 220]));
const cachePng = solidPng(64, 36, [20, 160, 200]);
const ffmpeg = path.join(ROOT, 'resources/ffmpeg/ffmpeg.exe');
function makeStill(file, color) { const r = spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'color=c=' + color + ':s=320x180:r=24', '-frames:v', '1', file], { encoding: 'utf8', timeout: 60000 }); if (r.status !== 0 || !fs.existsSync(file)) throw new Error('fixture ffmpeg failed: ' + String(r.stderr || '').slice(-300)); }
const tga1 = path.join(assetsDir, 't24_frame1.tga'); const tga2 = path.join(assetsDir, 't24_frame2.tga'); const tif1 = path.join(assetsDir, 't24_frame.tif');
makeStill(tga1, '0x2e86de'); makeStill(tga2, '0xde862e'); makeStill(tif1, '0x36c26a');
const fileUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
const FIX = path.join(ROOT, 'tests/fixtures/projects');
const legacy125 = JSON.parse(fs.readFileSync(path.join(FIX, 'legacy-1.2.5.ptproj'), 'utf8'));
for (const s of legacy125.project.sources) for (const a of s.assets || []) { a.path = bluePng; a.originalUrl = fileUrl(bluePng); a.thumbUrl = fileUrl(bluePng); a.ext = 'png'; }
const base = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const projectShape = { version: 1, name: 'T24 默认工程', width: 320, height: 180, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sequences: [], markers: [], sources: [], tracks: [], annotations: [], playQueue: [], queueEnabled: false };
// 诊断包脱敏探针：settings 与日志各埋一条含空格/中文用户名/POSIX/UNC 的路径。
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' }, diagnosticsProbe: { lastDir: 'C:\\Users\\zhang\\My Project\\a.mov', posixDir: '/home/alice/My Project/out.mov', uncDir: '\\\\server\\share\\My File.mov' } }, null, 2));
fs.writeFileSync(path.join(userData, 'logs/error.log'), JSON.stringify({ time: new Date().toISOString(), level: 'info', operation: 't24.sanitize.probe', message: '打开 C:\\Users\\zhang\\My Project\\a.mov 失败', posixPath: '/home/alice/My Project/out.mov' }) + '\n');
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
  const ev = async (x) => { log('EV ' + x.replace(/\s+/g, ' ').slice(0, 110)); const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name) => { await sleep(250); const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); log('SHOT ' + name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, page, close: () => { try { ws.close(); } catch {} } };
}
async function waitFor(fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await fn(); if (last) return last; } catch (e) { last = { error: String(e) }; } await sleep(200); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
function killProc() { try { if (child && child.pid) execFileSync('taskkill', ['/F', '/PID', String(child.pid), '/T'], { stdio: 'ignore' }); } catch {} try { if (child && !child.killed) child.kill(); } catch {} }
async function stopApp() { try { if (ctx && ctx.ws) ctx.close(); } catch {} killProc(); ctx = null; child = null; await sleep(800); }
async function startApp() { launch(); ctx = await connect(); const ev = ctx.ev; await waitFor(() => ev('(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store))()'), 'app ready', 30000); await sleep(800); return ctx; }
function writeSession(value) { fs.rmSync(SESSION_DIR, { recursive: true, force: true }); fs.mkdirSync(SESSION_DIR, { recursive: true }); fs.writeFileSync(SESSION, typeof value === 'string' ? value : JSON.stringify(value, null, 2)); }
function setSession(value) { fs.mkdirSync(SESSION_DIR, { recursive: true }); fs.writeFileSync(SESSION, typeof value === 'string' ? value : JSON.stringify(value, null, 2)); }
const toast = (c) => c.ev('(() => { const t = document.querySelector(".toast"); return t ? t.textContent.trim() : ""; })()');
async function waitToast(c, needle, timeout = 15000) { const start = Date.now(); let last = ''; while (Date.now() - start < timeout) { last = await toast(c); if (last.includes(needle)) return last; await sleep(180); } return last; }
async function buttonClick(c, text, selector = 'document.querySelectorAll("button")') { return c.ev('(() => { const b = [...' + selector + '].find((x) => x.textContent.trim() === ' + JSON.stringify(text) + '); if (!b) return false; b.click(); return true; })()'); }
async function clickRecover(c, settle = 900) { const ok = await buttonClick(c, '恢复'); log('recover clicked=' + ok); if (ok) await sleep(settle); return ok; }
const snapExpr = '(() => { const s = window.__p1Test.store.getState(); const p = s.project; return { mode: s.editorMode, name: p.name, schemaVersion: p.schemaVersion, keys: Object.keys(p), hasPlayQueue: Object.hasOwn(p, "playQueue"), hasQueueEnabled: Object.hasOwn(p, "queueEnabled"), hasVersion: Object.hasOwn(p, "version"), tracks: p.tracks.map((t) => ({ id: t.id, clips: t.clips.length })), sources: p.sources.map((x) => ({ id: x.id, type: x.type, assets: (x.assets || []).map((a) => ({ id: a.id, ext: a.ext, proxyUrl: a.proxyUrl || null, proxyPath: a.proxyPath || null, path: a.path || null, url: a.originalUrl || null })) })), sequences: (p.sequences || []).map((sq) => sq.tracks.reduce((n, t) => n + t.clips.length, 0)), reviewSequence: (p.reviewSequence || []).length, annotations: (p.annotations || []).length, past: s.history.past.length, future: s.history.future.length, playing: s.playing, frame: p.currentFrame, error: s.commandError || null }; })()';
const snap = (c) => c.ev(snapExpr);
function escapeKeys(text) { return String(text).replace(/[+^%~()[\]{}]/g, (ch) => '{' + ch + '}'); }
function sendKeysRaw(steps) { const parts = []; for (const s of steps) { parts.push("$ws.SendKeys('" + String(s).replace(/'/g, "''") + "')"); parts.push('Start-Sleep -Milliseconds 220'); } const ps = '$ws = New-Object -ComObject WScript.Shell; ' + 'Start-Sleep -Milliseconds 300; ' + parts.join('; '); const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 30000 }); log('SENDKEYS status=' + r.status); }
async function focusApp() { const ps = '$ws = New-Object -ComObject WScript.Shell; $ws.AppActivate(' + child.pid + ') | Out-Null'; spawnSync('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 15000 }); await sleep(500); }
async function withDialog(c, clickExpr, keys, waitNeedle, timeout = 16000) { await focusApp(); await c.ev(clickExpr); await sleep(1800); sendKeysRaw(keys); return waitToast(c, waitNeedle, timeout); }
const DIALOG_PS = path.join(ROOT, 'demo/tools/t24-dialog-win32.ps1');
async function withWinDialog(c, clickExpr, targetPath, waitNeedle, timeout = 18000) { await focusApp(); await c.ev(clickExpr); await sleep(700); const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', DIALOG_PS, '-TargetPid', String(child.pid), '-FilePath', targetPath], { windowsHide: true, timeout: 22000, encoding: 'utf8' }); log('WINDIALOG status=' + r.status + ' out=' + String(r.stdout || '').trim() + ' err=' + String(r.stderr || '').trim().slice(0, 200)); return waitToast(c, waitNeedle, timeout); }
async function run() {
  // ===== Boot 0：默认空工程 → legacy effects 清理与审片边界 =====
  log('boot0 default');
  writeSession(null); fs.rmSync(SESSION_DIR, { recursive: true, force: true });
  let c = await startApp();
  let s = await snap(c);
  const modes = await c.ev('(() => ({ buttons: [...document.querySelectorAll(".workspace-switch button")].map((b) => b.textContent.trim()), options: [...document.querySelectorAll(".workspace-select option")].map((o) => o.value), strip: document.querySelectorAll(".effect-strip").length, effectsTab: [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "特效") }))()');
  steps.effectsCleanup = { modes, mode: s.mode, schemaVersion: s.schemaVersion };
  check('t24-effects-workspace-only-review-edit', JSON.stringify(modes.buttons) === JSON.stringify(['审片', '剪辑']) && JSON.stringify(modes.options) === JSON.stringify(['review', 'edit']) && modes.strip === 0 && modes.effectsTab === false && s.schemaVersion === 2, steps.effectsCleanup);
  await buttonClick(c, '审片', 'document.querySelectorAll(".workspace-switch button")'); await sleep(400);
  const reviewed = await c.ev('(() => { const s = window.__p1Test.store.getState(); const before = { mode: s.editorMode, name: s.project.name, past: s.history.past.length }; const r = s.executeCommand({ type: "timeline.setName", name: "审片不应改名" }); const a = window.__p1Test.store.getState(); return { before, ok: r.ok, reason: r.reason, mode: a.editorMode, name: a.project.name, past: a.history.past.length, error: a.commandError ? a.commandError.message : "" }; })()');
  await buttonClick(c, '剪辑', 'document.querySelectorAll(".workspace-switch button")'); await sleep(300);
  const backMode = (await snap(c)).mode;
  steps.reviewBoundary = { reviewed, backMode };
  check('t24-effects-review-boundary-still-forbidden', reviewed.before.mode === 'review' && reviewed.ok === false && reviewed.reason === 'forbidden' && reviewed.name === reviewed.before.name && reviewed.past === reviewed.before.past && reviewed.error.includes('当前模式不允许') && backMode === 'edit', steps.reviewBoundary);
  await stopApp();

  // ===== Boot 1：旧 v1 会话恢复 → 迁移 → 编辑/撤销/重做 → autosave v2 → 诊断包 =====
  log('boot1 v1 session');
  writeSession({ version: 1, savedAt: Date.now() - 60000, project: legacy125.project });
  c = await startApp();
  const beforeRecover = await toast(c);
  const rec = await clickRecover(c, 1100);
  s = await snap(c);
  steps.v1Recover = { toast: beforeRecover, recovered: rec, state: s };
  check('t24-v1-session-migrated-without-data-loss', rec === true && s.schemaVersion === 2 && s.name === '旧工程 1.2.5（脱敏夹具）' && s.hasPlayQueue === false && s.hasQueueEnabled === false && s.hasVersion === false && s.tracks.length === 1 && s.tracks[0].clips === 2 && s.sequences[0] === 1 && s.reviewSequence === 1, steps.v1Recover);
  const editResult = await c.ev('(() => { const st = window.__p1Test.store.getState(); const r = st.executeCommand({ type: "timeline.setName", name: "T24 迁移后改名" }); const a = window.__p1Test.store.getState(); return { ok: r.ok, name: a.project.name, past: a.history.past.length, cap: a.history.past[a.history.past.length - 1] && a.history.past[a.history.past.length - 1].capability, nested: (a.project.sequences || []).map((sq) => sq.tracks.reduce((n, t) => n + t.clips.length, 0)) }; })()');
  const undoResult = await c.ev('(() => { const st = window.__p1Test.store.getState(); const r = st.executeCommand({ type: "history.undo" }); const a = window.__p1Test.store.getState(); return { ok: r.ok, name: a.project.name, past: a.history.past.length, future: a.history.future.length, cap: a.history.future[0] && a.history.future[0].capability, nested: (a.project.sequences || []).map((sq) => sq.tracks.reduce((n, t) => n + t.clips.length, 0)) }; })()');
  const redoResult = await c.ev('(() => { const st = window.__p1Test.store.getState(); const r = st.executeCommand({ type: "history.redo" }); const a = window.__p1Test.store.getState(); return { ok: r.ok, name: a.project.name, past: a.history.past.length, future: a.history.future.length, cap: a.history.past[a.history.past.length - 1] && a.history.past[a.history.past.length - 1].capability, nested: (a.project.sequences || []).map((sq) => sq.tracks.reduce((n, t) => n + t.clips.length, 0)) }; })()');
  steps.migrateEditUndo = { editResult, undoResult, redoResult };
  check('t24-v1-session-edit-undo-redo-keeps-capability-and-nested', editResult.ok && editResult.name === 'T24 迁移后改名' && editResult.cap === 'timeline.edit' && undoResult.ok && undoResult.name === '旧工程 1.2.5（脱敏夹具）' && undoResult.future === 1 && undoResult.cap === 'timeline.edit' && redoResult.ok && redoResult.name === 'T24 迁移后改名' && redoResult.future === 0 && JSON.stringify(redoResult.nested) === JSON.stringify([1]) && redoResult.cap === 'timeline.edit', steps.migrateEditUndo);
  await sleep(1700);
  let disk = JSON.parse(fs.readFileSync(SESSION, 'utf8'));
  steps.autosave = { keys: Object.keys(disk), projectKeys: Object.keys(disk.project), name: disk.project.name };
  check('t24-autosave-writes-v2-envelope-no-legacy-keys', disk.version === 2 && disk.schemaVersion === 2 && disk.project.schemaVersion === 2 && typeof disk.savedAt === 'number' && disk.project.name === 'T24 迁移后改名' && !Object.hasOwn(disk.project, 'playQueue') && !Object.hasOwn(disk.project, 'queueEnabled') && !Object.hasOwn(disk.project, 'version') && disk.project.tracks[0].clips.length === 2 && disk.project.sequences[0].tracks[0].clips.length === 1 && disk.project.reviewSequence.length === 1, steps.autosave);
  // 诊断包：Ctrl+Shift+D → zip → Python 审计脱敏/隐私/结构。
  const diagBefore = fs.existsSync(path.join(userData, 'diagnostics')) ? fs.readdirSync(path.join(userData, 'diagnostics')).filter((f) => f.endsWith('.zip')) : [];
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 10, key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 10, key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68, nativeVirtualKeyCode: 68 });
  const diagToast = await waitToast(c, '诊断包已生成', 15000);
  const diagDir = path.join(userData, 'diagnostics');
  const zips = fs.existsSync(diagDir) ? fs.readdirSync(diagDir).filter((f) => f.endsWith('.zip')).sort() : [];
  const zipPath = zips.length ? path.join(diagDir, zips[zips.length - 1]) : '';
  let audit = null, pyErr = null;
  if (zipPath) {
    const pyScript = ['import zipfile,json,sys', 'z=zipfile.ZipFile(sys.argv[1])', 'names=z.namelist()', 'data={n:z.read(n).decode("utf-8","replace") for n in names}', 'print(json.dumps({"names":names,"data":data},ensure_ascii=False))'].join('\n');
    const pr = spawnSync('C:/Users/zhang/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe', ['-X', 'utf8', '-c', pyScript, zipPath], { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024, timeout: 30000 });
    if (pr.status === 0) { try { audit = JSON.parse(pr.stdout); } catch (e) { pyErr = String(e); } } else pyErr = String(pr.stderr || '').slice(0, 500);
  }
  let diag = null;
  if (audit) {
    const all = Object.values(audit.data).join('\n');
    let manifest = null, proj = null; try { manifest = JSON.parse(audit.data['manifest.json']); } catch {} try { proj = JSON.parse(audit.data['project.json']); } catch {}
    const logText = Object.entries(audit.data).filter(([n]) => n.startsWith('logs/')).map(([, t]) => t).join('\n');
    diag = { names: audit.names, zipBytes: fs.statSync(zipPath).size, toast: diagToast, manifestPrivacy: manifest && manifest.privacy, manifestSchema: manifest && manifest.app && manifest.app.projectSchemaVersion, manifestUserData: manifest && manifest.userData, projectSchema: proj && proj.schemaVersion, projectSources: proj && proj.sources && proj.sources.length, projectName: proj && proj.name, hasZhang: all.includes('zhang'), hasMyProject: all.includes('My Project'), hasHomeAlice: all.includes('/home/alice'), hasUncServer: all.includes('server') && all.includes('share'), logHasPlaceholder: logText.includes('<路径>'), logHasProbe: logText.includes('t24.sanitize.probe'), readmeHasNoUpload: (audit.data['README.txt'] || '').includes('不上传'), readmeHasFilenames: (audit.data['README.txt'] || '').includes('素材文件名'), mediaEntry: audit.names.some((n) => /\.(png|jpe?g|webp|tga|tiff?|mp4|mov|psd)$/i.test(n)) };
  }
  steps.diagnostics = { diagBeforeCount: diagBefore.length, zips, pyErr, diag };
  check('t24-diagnostics-zip-local-audited-sanitized', !!diag && diag.manifestPrivacy && diag.manifestPrivacy.localOnly === true && diag.manifestPrivacy.uploaded === false && diag.manifestPrivacy.includesMedia === false && diag.manifestSchema === 2 && diag.manifestUserData === '<路径>' && diag.projectSchema === 2 && diag.projectSources >= 1 && diag.projectName === 'T24 迁移后改名' && diag.hasZhang === false && diag.hasMyProject === false && diag.hasHomeAlice === false && diag.hasUncServer === false && diag.logHasPlaceholder === true && diag.logHasProbe === true && diag.readmeHasNoUpload === true && diag.readmeHasFilenames === true && diag.mediaEntry === false && diag.names.includes('README.txt') && diag.names.includes('manifest.json') && diag.names.includes('project.json') && diag.names.includes('settings.json') && diag.names.includes('logs/error.log') && diag.toast.includes('诊断包已生成'), steps.diagnostics);
  await c.shot('t24-recovered-v2'); await stopApp();

  // ===== Boot 1b：重启→恢复 v2 会话（autosave 内容持久） =====
  log('boot1b restart restore');
  c = await startApp();
  const rec2 = await clickRecover(c, 1300);
  s = await snap(c);
  steps.restartRestore = { recovered: rec2, state: s };
  check('t24-restart-restores-v2-session-values', rec2 === true && s.name === 'T24 迁移后改名' && s.schemaVersion === 2 && s.tracks[0].clips === 2 && s.sequences[0] === 1 && s.reviewSequence === 1 && s.hasPlayQueue === false, steps.restartRestore);
  await stopApp();

  // ===== Boot 2：过新会话不覆盖 → 明确忽略后才覆盖 =====
  log('boot2 too-new session');
  const tooNew = { version: 3, schemaVersion: 3, savedAt: Date.now(), project: { ...legacy125.project, schemaVersion: 3, name: '未来版本会话' } };
  writeSession(tooNew);
  const hashTooNew = sha256(fs.readFileSync(SESSION));
  c = await startApp(); await sleep(500);
  let sn = await snap(c);
  const bannerTooNew = await c.ev('(() => { const b = document.querySelector(".recovery-banner"); return b ? b.textContent.trim() : ""; })()');
  const recoverBtnTooNew = await c.ev('(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "恢复"))()');
  await sleep(1700);
  const hashTooNew2 = sha256(fs.readFileSync(SESSION));
  steps.tooNew = { banner: bannerTooNew, recoverBtn: recoverBtnTooNew, hashSame: hashTooNew === hashTooNew2, state: sn };
  check('t24-too-new-session-not-overwritten-with-hint', bannerTooNew.includes('更新版本') && bannerTooNew.includes('原文件已保留') && recoverBtnTooNew === false && hashTooNew === hashTooNew2 && sn.name === '未命名序列' && sn.schemaVersion === 2 && sn.hasPlayQueue === false, steps.tooNew);
  const ignored = await buttonClick(c, '忽略并继续（覆盖旧会话）');
  await sleep(2000);
  const diskAfterIgnore = JSON.parse(fs.readFileSync(SESSION, 'utf8'));
  const hashTooNew3 = sha256(fs.readFileSync(SESSION));
  const bannerAfterIgnore = await c.ev('(() => { const b = document.querySelector(".recovery-banner"); return b ? b.textContent.trim() : ""; })()');
  steps.tooNewIgnore = { ignored, version: diskAfterIgnore.version, schemaVersion: diskAfterIgnore.schemaVersion, projectSchema: diskAfterIgnore.project.schemaVersion, name: diskAfterIgnore.project.name, hashChanged: hashTooNew3 !== hashTooNew, bannerAfterIgnore };
  check('t24-too-new-session-explicit-ignore-then-overwrites-v2', ignored === true && diskAfterIgnore.version === 2 && diskAfterIgnore.schemaVersion === 2 && diskAfterIgnore.project.schemaVersion === 2 && diskAfterIgnore.project.name === '未命名序列' && hashTooNew3 !== hashTooNew && !bannerAfterIgnore.includes('更新版本'), steps.tooNewIgnore);
  await stopApp();

  // ===== Boot 3：损坏会话不覆盖 → 丢弃旧会话 =====
  log('boot3 corrupt session');
  writeSession('{"version": 2, "schemaVersion": 2, "project": { broken');
  const hashCorrupt = sha256(fs.readFileSync(SESSION));
  c = await startApp(); await sleep(500);
  const bannerCorrupt = await c.ev('(() => { const b = document.querySelector(".recovery-banner"); return b ? b.textContent.trim() : ""; })()');
  await sleep(1700);
  const hashCorrupt2 = sha256(fs.readFileSync(SESSION));
  steps.corrupt = { banner: bannerCorrupt, hashSame: hashCorrupt === hashCorrupt2 };
  check('t24-corrupt-session-not-overwritten-with-hint', bannerCorrupt.includes('已损坏') && bannerCorrupt.includes('原文件已保留') && hashCorrupt === hashCorrupt2 && fs.existsSync(SESSION), steps.corrupt);
  const discarded = await buttonClick(c, '丢弃旧会话'); await sleep(250);
  const bannerAfterDiscard = await c.ev('(() => { const b = document.querySelector(".recovery-banner"); return b ? b.textContent.trim() : ""; })()');
  const dirGoneAfterDiscard = !fs.existsSync(SESSION_DIR);
  await sleep(1200);
  let freshSession = null; try { freshSession = JSON.parse(fs.readFileSync(SESSION, 'utf8')); } catch {}
  steps.corruptDiscard = { discarded, sessionDirExists: fs.existsSync(SESSION_DIR), dirGoneAfterDiscard, freshVersion: freshSession && freshSession.version, freshName: freshSession && freshSession.project && freshSession.project.name, bannerAfterDiscard };
  check('t24-corrupt-session-discard-clears-old-session', discarded === true && dirGoneAfterDiscard === true && !bannerAfterDiscard.includes('已损坏') && !!freshSession && freshSession.version === 2 && freshSession.project.schemaVersion === 2, steps.corruptDiscard);
  await stopApp();

  // ===== Boot 4：旧 .ptproj 原生对话框打开→迁移提示→保存 v2→重开；过新/损坏拒绝且不破坏当前工程 =====
  log('boot4 ptproj dialogs');
  fs.rmSync(SESSION_DIR, { recursive: true, force: true });
  c = await startApp();
  const legacyFile = path.join(assetsDir, 'legacy-open.ptproj');
  fs.writeFileSync(legacyFile, JSON.stringify(legacy125, null, 2));
  const tooNewFile = path.join(assetsDir, 'too-new.ptproj');
  fs.writeFileSync(tooNewFile, JSON.stringify({ format: '1-2-player-project', formatVersion: 1, schemaVersion: 3, savedAt: new Date().toISOString(), project: { ...legacy125.project, schemaVersion: 3, name: '未来版本工程' } }, null, 2));
  const corruptFile = path.join(assetsDir, 'corrupt.ptproj'); fs.writeFileSync(corruptFile, '{"format":"1-2-player-project", broken');
  const savedFile = path.join(assetsDir, 'saved-v2.ptproj'); fs.rmSync(savedFile, { force: true });
  const openClick = 'document.querySelector(\'button[title="打开工程"]\').click(); true';
  const saveClick = 'document.querySelector(\'button[title="保存工程"]\').click(); true';
  let tOpen = await withWinDialog(c, openClick, legacyFile, '工程已打开', 18000);
  s = await snap(c);
  steps.openLegacy = { toast: tOpen, state: s };
  check('t24-ptproj-open-legacy-dialog-migrates', tOpen.includes('已自动升级为当前工程格式') && tOpen.includes('工程已打开') && s.name === '旧工程 1.2.5（脱敏夹具）' && s.schemaVersion === 2 && s.hasPlayQueue === false && s.hasQueueEnabled === false && s.hasVersion === false && s.sequences[0] === 1 && s.reviewSequence === 1, steps.openLegacy);
  let tSave = await withWinDialog(c, saveClick, savedFile, '工程已保存', 18000);
  for (let i = 0; i < 20 && !fs.existsSync(savedFile); i++) await sleep(200);
  let savedAudit = null;
  if (fs.existsSync(savedFile)) { const raw = fs.readFileSync(savedFile, 'utf8'); const j = JSON.parse(raw); const text = JSON.stringify(j); savedAudit = { bytes: raw.length, format: j.format, formatVersion: j.formatVersion, schemaVersion: j.schemaVersion, projectSchema: j.project.schemaVersion, name: j.project.name, hasPlayQueue: Object.hasOwn(j.project, 'playQueue'), hasQueueEnabled: Object.hasOwn(j.project, 'queueEnabled'), hasVersion: Object.hasOwn(j.project, 'version'), hasFileUrl: text.includes('file:///'), hasAbsOriginalUrl: Object.hasOwn(j.project.sources[0].assets[0], 'originalUrl'), nested: j.project.sequences[0].tracks[0].clips.length, reviewSequence: j.project.reviewSequence.length, toast: tSave }; }
  steps.saveLegacy = savedAudit;
  check('t24-ptproj-save-via-dialog-writes-v2-envelope', !!savedAudit && tSave.includes('工程已保存') && savedAudit.format === '1-2-player-project' && savedAudit.formatVersion === 1 && savedAudit.schemaVersion === 2 && savedAudit.projectSchema === 2 && savedAudit.name === '旧工程 1.2.5（脱敏夹具）' && savedAudit.hasPlayQueue === false && savedAudit.hasQueueEnabled === false && savedAudit.hasVersion === false && savedAudit.hasFileUrl === false && savedAudit.hasAbsOriginalUrl === false && savedAudit.nested === 1 && savedAudit.reviewSequence === 1, steps.saveLegacy);
  let tReopen = await withWinDialog(c, openClick, savedFile, '工程已打开', 18000);
  s = await snap(c);
  steps.reopenSaved = { toast: tReopen, state: s };
  check('t24-ptproj-reopen-saved-v2-no-migration-note', tReopen.includes('工程已打开') && !tReopen.includes('已自动升级') && s.name === '旧工程 1.2.5（脱敏夹具）' && s.schemaVersion === 2 && s.sequences[0] === 1 && s.reviewSequence === 1 && s.tracks[0].clips === 2, steps.reopenSaved);
  let tTooNew = await withWinDialog(c, openClick, tooNewFile, '打开工程失败', 18000);
  if (!tTooNew.includes('打开工程失败')) tTooNew = await waitToast(c, '版本过新', 2500);
  s = await snap(c);
  steps.openTooNew = { toast: tTooNew, state: { name: s.name, schemaVersion: s.schemaVersion, past: s.past, tracks: s.tracks, nested: s.sequences } };
  check('t24-ptproj-too-new-rejected-keeps-current-project', (tTooNew.includes('版本过新') || tTooNew.includes('打开工程失败')) && s.name === '旧工程 1.2.5（脱敏夹具）' && s.schemaVersion === 2 && s.tracks[0].clips === 2 && s.sequences[0] === 1, steps.openTooNew);
  let tCorrupt = await withWinDialog(c, openClick, corruptFile, '打开工程失败', 18000);
  if (!tCorrupt.includes('打开工程失败')) tCorrupt = await waitToast(c, '损坏', 2500);
  s = await snap(c);
  steps.openCorrupt = { toast: tCorrupt, state: { name: s.name, schemaVersion: s.schemaVersion, past: s.past, tracks: s.tracks } };
  check('t24-ptproj-corrupt-rejected-keeps-current-project', (tCorrupt.includes('损坏') || tCorrupt.includes('打开工程失败')) && s.name === '旧工程 1.2.5（脱敏夹具）' && s.schemaVersion === 2 && s.tracks[0].clips === 2 && s.sequences[0] === 1, steps.openCorrupt);
  await c.shot('t24-ptproj-opened'); await stopApp();

  // ===== Boot 5：TGA 会话（缓存命中 userData/temp + 缺代理补建→代理就绪→起播不卡） =====
  log('boot5 tga proxies');
  fs.rmSync(SESSION_DIR, { recursive: true, force: true });
  const tempRoot = path.join(os.tmpdir(), '1-2-Player-cache');
  // 1) userData 缓存命中
  const cacheHitDir = path.join(userData, 'cache', 'src-tga-cache');
  fs.rmSync(cacheHitDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(cacheHitDir, 'proxy'), { recursive: true }); fs.mkdirSync(path.join(cacheHitDir, 'thumb'), { recursive: true });
  fs.writeFileSync(path.join(cacheHitDir, 'proxy', 'at-cache.png'), cachePng); fs.writeFileSync(path.join(cacheHitDir, 'thumb', 'at-cache.png'), cachePng);
  // 2) 临时缓存命中
  const tempHitDir = path.join(tempRoot, 'src-tga-temp');
  fs.rmSync(tempHitDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(tempHitDir, 'proxy'), { recursive: true }); fs.mkdirSync(path.join(tempHitDir, 'thumb'), { recursive: true });
  fs.writeFileSync(path.join(tempHitDir, 'proxy', 'at-temp.png'), cachePng); fs.writeFileSync(path.join(tempHitDir, 'thumb', 'at-temp.png'), cachePng);
  // 3) 缺代理：清掉可能残留的缓存
  for (const bad of [path.join(userData, 'cache', 'src-tga-live'), path.join(userData, 'cache-alt', 'src-tga-live'), path.join(tempRoot, 'src-tga-live')]) fs.rmSync(bad, { recursive: true, force: true });
  const tgaAsset = (id, p, frameNumber) => ({ id, frameNumber, name: id + path.extname(p), ext: path.extname(p).slice(1).toLowerCase(), path: p, originalUrl: fileUrl(p), proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, width: 320, height: 180, size: fs.statSync(p).size, hasAlpha: false });
  const mkImgSource = (id, name, assets) => ({ id, type: 'images', name, prefix: name, fps: '24', fpsValue: 24, width: 320, height: 180, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 });
  const imgClip = (id, srcId, start, assetId, duration = 4) => ({ ...base, id, name: id, type: 'images', sourceId: srcId, start, duration, inFrame: 1, outFrame: 1, holds: { [assetId]: duration } });
  const tgaProject = { ...projectShape, name: 'T24 TGA 代理会话', schemaVersion: 2, sources: [mkImgSource('src-tga-cache', 'cache-hit', [tgaAsset('at-cache', tga1, 1)]), mkImgSource('src-tga-temp', 'temp-hit', [tgaAsset('at-temp', tif1, 1)]), mkImgSource('src-tga-live', 'live-missing', [tgaAsset('at-live-1', tga1, 1), tgaAsset('at-live-2', tga2, 2)])], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [imgClip('c-cache', 'src-tga-cache', 0, 'at-cache'), imgClip('c-temp', 'src-tga-temp', 4, 'at-temp'), imgClip('c-live', 'src-tga-live', 8, 'at-live-1')] }] };
  for (const s of tgaProject.sources) if (s.id === 'src-tga-temp') s.assets[0].ext = 'tif';
  writeSession({ version: 2, schemaVersion: 2, savedAt: Date.now(), project: tgaProject });
  c = await startApp();
  const prePlay = await snap(c);
  const clickedRecover = await buttonClick(c, '恢复'); log('tga recover clicked=' + clickedRecover);
  await sleep(320);
  await c.ev('window.__p1Test.store.getState().setPlaying(true); true');
  const toastLog = []; let finalSnap = null; let maxFrame = 0; let sawPlaying = false; let sawPendingBanner = false;
  for (let i = 0; i < 150; i++) { await sleep(120); const tt = await toast(c); if (tt && toastLog[toastLog.length - 1] !== tt) toastLog.push(tt); finalSnap = await snap(c); maxFrame = Math.max(maxFrame, finalSnap.frame || 0); if (finalSnap.playing) sawPlaying = true; const bn = await c.ev('(() => { const b = document.querySelector(".recovery-banner"); return b ? b.textContent.trim() : ""; })()'); if (bn.includes('代理生成中')) sawPendingBanner = true; const live = finalSnap.sources.find((x) => x.id === 'src-tga-live'); const doneLive = live && live.assets.every((a) => !!a.proxyUrl); const doneCache = finalSnap.sources.filter((x) => x.id !== 'src-tga-live').every((x) => x.assets.every((a) => !!a.proxyUrl)); if (doneLive && doneCache && (finalSnap.playing || maxFrame > 0) && i > 3) break; }
  const bannerText = await c.ev('(() => { const b = document.querySelector(".recovery-banner"); return b ? b.textContent.trim() : ""; })()');
  const src = (id) => finalSnap.sources.find((x) => x.id === id);
  const liveAssets = src('src-tga-live').assets; const cacheAsset = src('src-tga-cache').assets[0]; const tempAsset = src('src-tga-temp').assets[0];
  const pathsExist = [cacheAsset.proxyPath, tempAsset.proxyPath, ...liveAssets.map((a) => a.proxyPath)].every((p) => p && fs.existsSync(p));
  steps.tgaProxies = { pre: prePlay.sources.map((x) => ({ id: x.id, proxy: x.assets.map((a) => !!a.proxyUrl) })), cacheAsset, tempAsset, liveAssets, playing: finalSnap.playing, maxFrame, sawPlaying, sawPendingBanner, bannerText, toastLog, pathsExist };
  check('t24-tga-session-cache-hit-rehydrates-userdata-and-temp', !!cacheAsset.proxyUrl && cacheAsset.proxyUrl.startsWith('pt-media://') && !!tempAsset.proxyUrl && tempAsset.proxyUrl.startsWith('pt-media://') && !!cacheAsset.proxyPath && cacheAsset.proxyPath.includes('cache\\src-tga-cache\\proxy') && fs.existsSync(cacheAsset.proxyPath) && !!tempAsset.proxyPath && tempAsset.proxyPath.includes('1-2-Player-cache\\src-tga-temp\\proxy') && fs.existsSync(tempAsset.proxyPath), { cacheAsset, tempAsset });
  check('t24-tga-missing-proxy-restore-generates-and-updates', liveAssets.every((a) => !!a.proxyUrl && !!a.proxyPath) && pathsExist === true && !toastLog.some((t) => t.includes('代理生成失败')), { liveAssets, pathsExist });
  check('t24-tga-playback-not-stuck-pending-after-proxy-ready', (finalSnap.playing === true || maxFrame > 0 || sawPlaying === true) && !bannerText.includes('代理生成中') && !bannerText.includes('上次未正常退出'), { playing: finalSnap.playing, maxFrame, sawPlaying, sawPendingBanner, bannerText, toastLog });
  await c.shot('t24-tga-proxy-playing'); await stopApp();
  for (const d of [path.join(tempRoot, 'src-tga-temp'), path.join(tempRoot, 'src-tga-live')]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
}
try { await run(); } catch (e) { results.fatal = String(e && e.stack || e).slice(0, 3000); log('FATAL ' + results.fatal); try { await stopApp(); } catch {} }
try { if (ctx && ctx.ws) ctx.close(); } catch {}
const summary = { checks: checks.length, failed: checks.filter((x) => !x.pass).length, problems: problems.length, shots: shots.length, fatal: !!results.fatal };
results.summary = summary;
fs.writeFileSync(path.join(OUT, 't24-verify-result.json'), JSON.stringify(results, null, 2));
console.log('T24_RESULT ' + JSON.stringify(summary));
if (summary.failed || summary.fatal || summary.problems) { for (const f of checks.filter((x) => !x.pass)) console.log('FAILED ' + f.name + ' :: ' + JSON.stringify(f.detail).slice(0, 1200)); process.exit(1); }
process.exit(0);
