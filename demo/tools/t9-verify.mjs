// T9 验证：时间线刻度/标注提示支持“秒+帧”（1s+12f），设置可保存、切换、重启保持，旧模式不回归。
// 用法：node demo/tools/t9-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9392), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T9_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't9-userdata');
const LOGFILE = path.join(OUT, 't9-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name); };
for (const d of [userData]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
// —— 种子工程：24fps，6 张四象限序列帧各保持 20 帧 → 120 帧 = 5s；标注 24f（整秒）与 36f（1s+12f）——
const assetDir = path.join(ROOT, 'demo/tools/out/t8-assets');
const assets = [1, 2, 3, 4, 5, 6].map((i) => { const name = 'mirror_quad_' + String(i).padStart(4, '0') + '.png'; const f = path.join(assetDir, name); const u = 'file:///' + f; return { id: 'img-' + i, frameNumber: i, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 320, height: 180, size: fs.statSync(f).size }; });
const holds = Object.fromEntries(assets.map((a) => [a.id, 20]));
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const project = { version: 1, name: 'T9 秒加帧刻度自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 'src-img', type: 'images', name: 'mirror-quad', prefix: 'mirror_quad_', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 1, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-img', name: 'mirror-quad', type: 'images', sourceId: 'src-img', start: 0, duration: 120, inFrame: 1, outFrame: 6, holds }] }], sequences: [], markers: [{ id: 'mk-1', frame: 36, note: '律表标注', color: '#e3a44a' }, { id: 'mk-2', frame: 24, note: '整秒', color: '#3b8eea' }], annotations: [], playQueue: [], queueEnabled: false };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
// 旧设置：没有 timeDisplay 字段 → 应默认 frames（不是 unknown / undefined）。
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
let child = null;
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
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log:' + m.params.entry.text.slice(0, 300)); });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 30000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { log('EV ' + x.replace(/\s+/g, ' ').slice(0, 110)); const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, page, close: () => { try { ws.close(); } catch {} } };
}
function raiseApp() { try { spawnSync('powershell', ['-NoProfile', '-STA', '-Command', "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32]::SetWindowPos($p.MainWindowHandle,[IntPtr](-1),10,10,1300,840,0x0040) | Out-Null }"], { encoding: 'utf8', timeout: 8000 }); } catch {} }
async function boot() {
  launch(); const ctx = await connect();
  await waitFor(ctx.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store && window.__p1Test.compositor))()', 'app ready', 30000);
  raiseApp(); await sleep(900);
  return ctx;
}
async function waitFor(ev, fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await ev(fn); if (last && (typeof last !== 'object' || last.ok !== false)) return last; } catch (e) { last = { error: String(e) }; } await sleep(220); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
async function recover(ctx) { let clicked = false; for (let i = 0; i < 40; i++) { const b = await ctx.ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "恢复"); if (b) { b.click(); return true; } return false; })()'); if (b) { clicked = true; break; } await sleep(250); } log('recover clicked=' + clicked); await sleep(1800); return clicked; }
const SNAP = `(() => { const st = window.__p1Test.store.getState(); const labels = [...document.querySelectorAll('.ruler > span')].map((e) => e.textContent.trim()); const markers = [...document.querySelectorAll('.ruler-marker')].map((e) => ({ title: e.title, color: e.style.color })); const clips = st.project ? st.project.tracks.flatMap((t) => t.clips) : []; return { ok: !!st && labels.length > 0, timeDisplay: st.timeDisplay, labels, markers, ls: localStorage.getItem('p12.timeDisplay'), total: clips.reduce((a, c) => Math.max(a, c.start + c.duration), 0), fps: st.project ? st.project.fpsValue : 0, projectName: st.project ? st.project.name : '', theme: document.documentElement.dataset.theme || '', tone: document.documentElement.dataset.tone || '', modalOpen: !!document.querySelector('.settings-modal'), saved: (document.querySelector('.save-status')?.textContent || '').trim() }; })()`;
const READ_SELECT = `(() => { const rows = [...document.querySelectorAll('.settings-modal .settings-row')]; const row = rows.find((r) => { const l = r.querySelector('.setting-label'); return l && l.textContent.includes('时间码显示'); }); if (!row) return { ok: false }; const s = row.querySelector('select'); return { ok: !!s, value: s ? s.value : null, options: s ? [...s.options].map((o) => ({ value: o.value, text: o.textContent.trim() })) : [] }; })()`;
const SET_SELECT = (val) => `(() => { const rows = [...document.querySelectorAll('.settings-modal .settings-row')]; const row = rows.find((r) => { const l = r.querySelector('.setting-label'); return l && l.textContent.includes('时间码显示'); }); if (!row) return 'no-row'; const s = row.querySelector('select'); if (!s) return 'no-select'; const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set; set.call(s, ${JSON.stringify(val)}); s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`;
const settingsDisk = () => { try { return JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')); } catch { return null; } };
async function openSettingsEdit(ctx) {
  await ctx.ev("window.__p1Test.openSettings('edit')");
  const r = await waitFor(ctx.ev, `(() => { ${READ_SELECT.trim().replace(/^\(\(\) => \{/, '(() => {')} `, 'settings select', 10000).catch(() => null);
  return r;
}
async function waitSettingsSelect(ctx) { return waitFor(ctx.ev, READ_SELECT, 'settings timeDisplay select', 10000); }
async function saveSettings(ctx, val) {
  const before = await ctx.ev(READ_SELECT);
  const setv = await ctx.ev(SET_SELECT(val)); log('set select ' + val + ' -> ' + setv);
  await sleep(250);
  const mid = await ctx.ev(READ_SELECT);
  await ctx.ev("(() => { const b = document.querySelector('.settings-modal .primary-btn'); if (!b || b.disabled) return false; b.click(); return true; })()");
  await waitFor(ctx.ev, `(() => { const st = window.__p1Test.store.getState(); return { ok: st.timeDisplay === ${JSON.stringify(val)} && !document.querySelector('.settings-modal') && document.querySelectorAll('.ruler > span').length > 0, td: st.timeDisplay, modal: !!document.querySelector('.settings-modal') }; })()`, 'saved timeDisplay ' + val, 15000);
  return { before, setv, mid };
}
const allMatch = (arr, re) => arr.length > 0 && arr.every((x) => re.test(x));
async function finish() { try { if (child && !child.killed) child.kill(); } catch {} await sleep(300); try { execFileSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore' }); } catch {} }
const stripBom = (s) => String(s || '').replace(/^\uFEFF/, '').trim();
async function run() {
  log('launch'); const ctx = await boot(); let { ev, shot, send } = ctx;
  await recover(ctx);
  await sleep(600);
  // 1) 默认：旧设置无 timeDisplay → 纯帧数；标注提示显示对应帧数
  log('// 1. 默认纯帧数');
  const s1 = await waitFor(ev, SNAP, 'frames snapshot');
  steps.frames = s1;
  check('frames-default-state', s1.timeDisplay === 'frames' && s1.labels.length >= 3, { timeDisplay: s1.timeDisplay, labels: s1.labels, ls: s1.ls });
  check('frames-default-labels', allMatch(s1.labels, /^\d+f$/) && s1.labels.includes('0f'), s1.labels);
  check('frames-marker36', s1.markers.some((m) => m.title === '36f · 律表标注'), s1.markers);
  check('frames-marker24', s1.markers.some((m) => m.title === '24f · 整秒'), s1.markers);
  check('seed-project-restored', s1.total === 120 && s1.fps === 24 && s1.projectName === 'T9 秒加帧刻度自测', { total: s1.total, fps: s1.fps, name: s1.projectName });
  await sleep(400); await shot('t9-ruler-frames');
  // 2) 打开 设置→剪辑，查看“时间码显示”三个选项与秒+帧选项；截图
  log('// 2. 设置里选秒+帧');
  await ev("window.__p1Test.openSettings('edit')");
  const sel0 = await waitSettingsSelect(ctx);
  steps.selectBefore = sel0;
  check('settings-three-options', sel0.options.length === 3 && sel0.options.some((o) => o.value === 'secondsFrames' && o.text.includes('1s+12f')) && sel0.options[0].value === 'frames' && sel0.value === 'frames', sel0);
  await sleep(300); await shot('t9-settings-edit');
  const save2 = await saveSettings(ctx, 'secondsFrames'); steps.saveSeconds = save2;
  await sleep(500);
  const s2 = await ev(SNAP); steps.seconds = s2;
  const disk2 = settingsDisk();
  check('seconds-store-timeDisplay', s2.timeDisplay === 'secondsFrames', s2.timeDisplay);
  check('seconds-localStorage', s2.ls === 'secondsFrames', s2.ls);
  check('seconds-settings-file', disk2 && disk2.ui && disk2.ui.timeDisplay === 'secondsFrames', disk2 && disk2.ui);
  check('seconds-ruler-labels', s2.labels.length >= 3 && allMatch(s2.labels, /^\d+s\+\d{2}f$/) && s2.labels.includes('0s+00f') && s2.labels.some((l) => l.startsWith('1s+')), s2.labels);
  const expect36 = s2.markers.find((m) => m.title.includes('律表标注'));
  const expect24 = s2.markers.find((m) => m.title.includes('整秒'));
  check('seconds-marker-36 = 1s+12f', expect36 && expect36.title === '1s+12f · 律表标注', s2.markers);
  check('seconds-marker-24 = 1s+00f', expect24 && expect24.title === '1s+00f · 整秒', s2.markers);
  check('seconds-modal-closed', s2.modalOpen === false, s2.modalOpen);
  await sleep(500); await shot('t9-ruler-seconds-light');
  // 3) 夜间模式刻度仍为秒+帧且样式可读
  log('// 3. 夜间模式');
  await ev("(() => { const b = document.querySelector('.theme-toggle'); if (!b) return false; b.click(); return true; })()");
  await waitFor(ev, "(() => ({ ok: document.documentElement.dataset.tone === 'dark', theme: document.documentElement.dataset.theme, tone: document.documentElement.dataset.tone }))()", 'dark tone', 5000);
  await sleep(900);
  const sd = await ev(SNAP); steps.dark = sd;
  check('dark-ruler-seconds', sd.tone === 'dark' && sd.timeDisplay === 'secondsFrames' && allMatch(sd.labels, /^\d+s\+\d{2}f$/) && sd.labels.includes('0s+00f'), { tone: sd.tone, labels: sd.labels });
  await shot('t9-ruler-seconds-dark');
  await ev("(() => { const b = document.querySelector('.theme-toggle'); b.click(); return true; })()"); await sleep(700);
  // 4) 切到旧的时间码模式：SMPTE 与标注提示保持原行为
  log('// 4. 时间码模式回归');
  await ev("window.__p1Test.openSettings('edit')"); const sel1 = await waitSettingsSelect(ctx);
  check('settings-reopen-shows-secondsFrames', sel1.value === 'secondsFrames', sel1.value);
  await saveSettings(ctx, 'timecode'); await sleep(450);
  const s3 = await ev(SNAP); steps.timecode = s3;
  check('timecode-store', s3.timeDisplay === 'timecode', s3.timeDisplay);
  check('timecode-ruler-labels', allMatch(s3.labels, /^\d{2}:\d{2}:\d{2}:\d{2}$/) && s3.labels.includes('00:00:00:00'), s3.labels);
  check('timecode-marker-36', s3.markers.some((m) => m.title === '00:00:01:12 · 律表标注'), s3.markers);
  check('timecode-settings-file', (settingsDisk()?.ui?.timeDisplay) === 'timecode', settingsDisk()?.ui);
  await sleep(400); await shot('t9-ruler-timecode');
  // 5) 回到秒+帧，等待自动保存；把 localStorage 改成 frames 后正常退出重启——重启应由 settings.json 恢复 secondsFrames
  log('// 5. 回秒+帧 + 重启保持（隔离 localStorage）');
  await ev("window.__p1Test.openSettings('edit')"); await waitSettingsSelect(ctx);
  await saveSettings(ctx, 'secondsFrames'); await sleep(1400);
  const s4 = await ev(SNAP); steps.beforeRestart = s4;
  check('before-restart-seconds', s4.timeDisplay === 'secondsFrames' && s4.ls === 'secondsFrames' && (settingsDisk()?.ui?.timeDisplay === 'secondsFrames'), { td: s4.timeDisplay, ls: s4.ls, disk: settingsDisk()?.ui });
  await ev("localStorage.setItem('p12.timeDisplay', 'frames'); 'ok'"); await sleep(200);
  steps.localStorageTampered = await ev("localStorage.getItem('p12.timeDisplay')");
  await sleep(1300); // 让自动保存刷新 session（虽正常退出会清快照）
  await shot('t9-ruler-seconds-light-before-restart');
  try { await send('Browser.close'); } catch {}
  await sleep(1200); await ctx.close(); await finish(); child = null;
  log('relaunch after normal close');
  const ctx2 = await boot(); ev = ctx2.ev; shot = ctx2.shot; send = ctx2.send;
  await recover(ctx2); await sleep(700);
  const s5 = await waitFor(ev, SNAP, 'restart snapshot');
  steps.afterRestart = s5;
  check('restart-settings-restores-seconds', s5.timeDisplay === 'secondsFrames', { td: s5.timeDisplay, ls: s5.ls, disk: settingsDisk()?.ui });
  check('restart-localStorage-rewritten', s5.ls === 'secondsFrames', s5.ls);
  check('restart-ruler-seconds', s5.labels.length >= 1 && allMatch(s5.labels, /^\d+s\+\d{2}f$/), s5.labels);
  await sleep(500); await shot('t9-ruler-seconds-after-restart');
  results.url = ctx2.page.url; results.summary = { checks: checks.length, failed: checks.filter((c) => !c.pass).length, problems: problems.length };
  try { await send('Browser.close'); } catch {}
  await sleep(700); await ctx2.close(); await finish();
}
run().catch(async (e) => { results.fatal = String(e && e.stack || e).slice(0, 2000); log('FATAL ' + results.fatal); try { await finish(); } catch {} }).finally(() => { results.summary = results.summary || { checks: checks.length, failed: checks.filter((c) => !c.pass).length, problems: problems.length }; fs.writeFileSync(path.join(OUT, 't9-verify-result.json'), JSON.stringify(results, null, 2)); log('DONE ' + JSON.stringify(results.summary)); process.exit(results.fatal || results.summary.failed ? 1 : 0); });
