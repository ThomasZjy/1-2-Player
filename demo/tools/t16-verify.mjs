// T16 验证：审片导入只入素材库（A 方案，U1–U6）+ D1–D4 开发/回归验证（能力矩阵、store 兜底、失败保留队列）。
// 用法：node demo/tools/t13-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9470), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T16_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't16-userdata');
const assetsDir = path.join(OUT, 't16-assets');
const LOGFILE = path.join(OUT, 't16-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = []; const problems = []; const shots = []; const steps = {}; const results = { checks, steps, problems, shots, fatal: null };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name + (pass ? '' : ' :: ' + JSON.stringify(detail))); };
for (const d of [userData, assetsDir]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true });
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0); return Buffer.concat([len, td, crc]); }
function solidPng(w, h, rgb) { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; } const raw = Buffer.concat(Array.from({ length: h }, () => row)); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]); }
const FILES = { A: 'shot_1_0001.png', B: 'shot_2_0001.png', C: 'shot_10_0001.png', D: 'overlay_0001.png', E: 'unused_0001.png', F: 'seq_10_0001.png', G: 'seq_2_0001.png' };
const COLORS = { A: [220, 40, 40], B: [40, 180, 70], C: [40, 80, 220], D: [230, 200, 40], E: [240, 240, 240], F: [20, 180, 190], G: [190, 40, 170] };
for (const k of Object.keys(FILES)) fs.writeFileSync(path.join(assetsDir, FILES[k]), solidPng(320, 180, COLORS[k]));
const project = { version: 1, name: 'T16 审片只读与导入摆放自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [] }, { id: 'ta1', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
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
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T13 { " + dll + " }'; $h=[W32T13]::FindWindow([IntPtr]::Zero,'1-2-Player'); if($h -ne [IntPtr]::Zero){ [W32T13]::ShowWindow($h,9) | Out-Null; [W32T13]::SetWindowPos($h,[IntPtr](-1),10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
  try { spawnSync('powershell', ['-NoProfile', '-STA', '-Command', cmd], { encoding: 'utf8', timeout: 8000 }); } catch {}
}
async function waitFor(ev, fn, label, timeout = 20000) { const start = Date.now(); let last = null; while (Date.now() - start < timeout) { try { last = await ev(fn); if (last && (typeof last !== 'object' || last.ok !== false)) return last; } catch (e) { last = { error: String(e) }; } await sleep(220); } throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last)); }
async function recover(c) { let clicked = false; for (let i = 0; i < 40; i++) { const b = await c.ev('(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "恢复"); if (b) { b.click(); return true; } return false; })()'); if (b) { clicked = true; break; } await sleep(250); } log('recover clicked=' + clicked); if (clicked) await sleep(1900); return clicked; }
const HELPERS = `(() => {
  const q = (sel, root) => (root || document).querySelector(sel);
  const qa = (sel, root) => [...(root || document).querySelectorAll(sel)];
  const setVal = (el, value) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value').set; setter.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  window.__t13 = {
    state: () => { const s = window.__p1Test.store.getState(); const p = s.project; return { mode: s.editorMode, frame: p.currentFrame, width: p.width, height: p.height, fpsValue: p.fpsValue, projectName: p.name, sources: p.sources.map((x) => ({ id: x.id, name: x.name, type: x.type })), tracks: p.tracks.map((t) => ({ id: t.id, type: t.type, name: t.name, clips: t.clips.map((c) => ({ id: c.id, sourceId: c.sourceId, name: c.name, type: c.type, start: c.start, duration: c.duration })) })), clips: p.tracks.reduce((n, t) => n + t.clips.length, 0), review: (p.reviewSequence || []).length, past: s.history.past.length, future: s.history.future.length, lastLabel: s.history.past.length ? s.history.past[s.history.past.length - 1].label : null, sel: s.selectedClipId || null, frameNow: p.currentFrame }; },
    modal: () => { const m = q('.queue-modal'); const lib = q('.library-body .material-library'); return { open: !!m, tabs: qa('.queue-tabs button').map((b) => ({ text: b.textContent.trim(), selected: b.getAttribute('aria-selected'), active: b.classList.contains('active') })), cards: qa('.source-card', m || document).length, empty: !!q('.library-empty', m || document), queueEmpty: !!q('.queue-empty', m || document), queueNames: qa('.queue-name', m || document).map((x) => x.textContent.trim()), queueItems: qa('.queue-item', m || document).length, summary: (q('.library-summary span', m || document) || {}).textContent || '', hasUnusedToggle: !!q('.library-unused-toggle input', m || document), hasSearch: !!q('.library-search input', m || document), searchValue: q('.library-search input', m || document) ? q('.library-search input', m || document).value : null, typeTabs: qa('.library-type-tabs button', m || document).map((b) => ({ text: b.textContent.trim(), selected: b.getAttribute('aria-selected') })), cardNames: qa('.source-card .source-name', m || document).map((x) => x.textContent.replace(/✎/g, '').trim()), unusedBadges: qa('.source-card .source-buttons .muted', m || document).length, hasAddBtn: !!q('.library-add-btn', m || document) }; },
    placement: () => { const m = q('.placement-modal'); if (!m) return { open: false }; const sel = q('select[data-placement-track]', m); const st = q('input[data-placement-start]', m); return { open: true, modes: qa('input[name=p12-place-mode]', m).map((i) => ({ value: i.value, checked: i.checked })), targets: qa('input[name=p12-place-target]', m).map((i) => ({ value: i.value, checked: i.checked, disabled: i.disabled })), track: sel ? { value: sel.value, options: [...sel.options].map((o) => ({ value: o.value, text: o.textContent.trim() })) } : null, start: st ? { value: st.value, disabled: st.disabled } : null, summary: (q('[data-placement-summary]', m) || {}).textContent ? q('[data-placement-summary]', m).textContent.replace(/\s+/g, ' ').trim() : null, confirm: (q('[data-placement-confirm]', m) || {}).textContent ? q('[data-placement-confirm]', m).textContent.trim() : null }; },
    openLibrary: () => { const b = qa('.top-actions button').find((x) => (x.getAttribute('title') || '').includes('素材库与待播')); if (!b) return false; b.click(); return true; },
    closeModal: () => { const b = q('.queue-modal .modal-header > .mini-btn'); if (!b) return false; b.click(); return true; },
    tab: (text) => { const b = qa('.queue-tabs button').find((x) => x.textContent.trim() === text); if (!b) return false; b.click(); return true; },
    inspectorTab: (text) => { const b = qa('.inspector-tabs button').find((x) => x.textContent.trim() === text); if (!b) return false; b.click(); return true; },
    entry: () => { const e = q('[data-library-entry]'); return e ? { exists: true, text: e.textContent.replace(/\s+/g, ' ').trim(), openBtn: (q('.library-entry-open', e) || {}).textContent ? q('.library-entry-open', e).textContent.trim() : null } : { exists: false }; },
    openEntry: () => { const b = q('.library-entry-open'); if (!b) return false; b.click(); return true; },
    queue: (sources, kind, intent) => { window.__p1Test.queueSources(sources, kind || 'single', intent || 'timeline'); return true; },
    mode: (m) => { const i = q('.placement-modal input[name=p12-place-mode][value="' + m + '"]'); if (!i) return false; i.click(); return true; },
    target: (t) => { const i = q('.placement-modal input[name=p12-place-target][value="' + t + '"]'); if (!i) return false; i.click(); return true; },
    track: (id) => { const s = q('.placement-modal select[data-placement-track]'); if (!s) return false; setVal(s, id); return true; },
    confirm: () => { const b = q('.placement-modal [data-placement-confirm]'); if (!b) return false; b.click(); return true; },
    undo: () => { window.__p1Test.store.getState().undo(); return true; }, redo: () => { window.__p1Test.store.getState().redo(); return true; },
    onlyUnused: (on) => { const i = q('.library-unused-toggle input'); if (!i) return false; if (!!i.checked !== !!on) i.click(); return true; },
    search: (text) => { const i = q('.library-search input'); if (!i) return false; setVal(i, text); return true; },
    cardInfo: (id) => { const c = q('.source-card[data-source-id="' + id + '"]'); if (!c) return null; return { name: (q('.source-name span', c) || {}).textContent || '', unused: c.classList.contains('is-unused'), hasRename: !!q('.source-rename-btn', c), badges: qa('.source-buttons .muted', c).length }; },
    startRename: (id) => { const c = q('.source-card[data-source-id="' + id + '"]'); const b = c && q('.source-rename-btn', c); if (!b) return false; b.click(); return true; },
    rename: (text) => { const i = q('.source-rename-input'); if (!i) return false; setVal(i, text); return true; },
    renameEnter: () => { const i = q('.source-rename-input'); if (!i) return false; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true })); return true; },
    dblclick: (id) => { const c = q('.source-card[data-source-id="' + id + '"]'); const th = c && q('.source-thumb', c); if (!th) return false; th.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window })); return true; },
    drop: (sourceId, trackId) => { const lane = q('.lane[data-track-id="' + trackId + '"]'); if (!lane) return { ok: false, reason: 'no-lane' }; const r = lane.getBoundingClientRect(); const dt = new DataTransfer(); dt.setData('text/x-p12-source', sourceId); const x = Math.round(r.left + 140), y = Math.round(r.top + r.height / 2); const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }); const accepted = !lane.dispatchEvent(ev); const toast = q('.toast'); return { ok: true, accepted, toast: toast ? toast.textContent.replace(/\s+/g, ' ').trim() : null, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } }; },
    wait: (ms) => new Promise((r) => setTimeout(r, ms))
  };
  return true;
})()`;
const esc = (x) => JSON.stringify(x);

const EXTRA = "(() => {\n  const q = (s, r) => (r || document).querySelector(s);\n  const qa = (s, r) => [...(r || document).querySelectorAll(s)];\n  window.__t16 = {\n    placement: () => {\n      const m = q('.placement-modal'); if (!m) return { open: false };\n      const targetInputs = qa('input[name=p12-place-target]', m);\n      const modeInputs = qa('input[name=p12-place-mode]', m);\n      const note = q('[data-placement-review-note]', m);\n      return { open: true, review: m.getAttribute('data-placement-review'), title: ((q('.modal-header > div', m) || {}).textContent || '').trim(), modes: modeInputs.map((i) => ({ value: i.value, checked: i.checked, disabled: i.disabled })), targets: targetInputs.map((i) => ({ value: i.value, checked: i.checked, disabled: i.disabled })), confirm: ((q('[data-placement-confirm]', m) || {}).textContent || '').trim(), note: note ? note.textContent.trim() : null, summary: ((q('[data-placement-summary]', m) || {}).textContent || '').trim(), track: !!q('select[data-placement-track]', m), start: !!q('input[data-placement-start]', m) };\n    },\n    toast: () => { const t = q('.toast'); return t ? t.textContent.trim() : ''; },\n    clickTarget: (value) => { const i = q('input[name=p12-place-target][value=\"' + value + '\"]'); if (!i) return false; i.click(); return true; },\n    clickCancel: () => { const b = qa('.placement-modal .modal-footer button').find((x) => x.textContent.trim() === '取消'); if (!b) return false; b.click(); return true; },\n    workspace: (text) => { const b = qa('.workspace-switch button').find((x) => x.textContent.trim() === text); if (!b) return false; b.click(); return true; },\n    cards: () => qa('.queue-modal .source-card').map((c) => { const plus = q('.source-buttons .mini-btn', c); const sep = q('.source-actions .mini-btn', c); return { id: c.getAttribute('data-source-id'), draggable: c.draggable, title: c.getAttribute('title') || '', plusDisabled: plus ? plus.disabled : null, plusText: plus ? plus.textContent.trim() : '', separateDisabled: sep ? sep.disabled : null }; }),\n    importBtn: () => { const b = q('.queue-modal .library-add-btn'); return b ? b.textContent.trim() : ''; },\n    libNote: () => { const n = q('[data-library-review-note]'); return n ? n.textContent.trim() : null; },\n    stubPlace: (on) => { const st = window.__p1Test.store; if (on) { if (!window.__origPlace) window.__origPlace = st.getState().placeImportedSources; st.setState({ placeImportedSources: () => ({ ok: false, reason: 'forbidden-media-stage', message: '注入失败测试：素材仍保留在待摆队列' }) }); } else if (window.__origPlace) { st.setState({ placeImportedSources: window.__origPlace }); window.__origPlace = null; } return true; },\n    key: (k, code) => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: code, bubbles: true, cancelable: true })); return true; },\n    canvasInfo: () => { const st = window.__p1Test.store.getState(); const cv = q('.viewport-cell.main canvas'); if (!cv) return { layout: st.project.viewportLayout, mode: st.editorMode, cw: 0, ch: 0, px: [0, 0, 0, 0] }; let px = [0, 0, 0, 0]; try { px = [...cv.getContext('2d').getImageData(Math.floor(cv.width / 2), Math.floor(cv.height / 2), 1, 1).data]; } catch (e) {} const r = cv.getBoundingClientRect(); return { layout: st.project.viewportLayout, mode: st.editorMode, frame: st.project.currentFrame, cw: cv.width, ch: cv.height, cssW: Math.round(r.width), cssH: Math.round(r.height), cells: qa('.viewport-cell').length, px: px }; },\n    menuInfo: () => { const m = q('.import-menu'); if (!m) return { open: false }; const mr = m.getBoundingClientRect(); const items = qa('button', m).map((b) => { const r = b.getBoundingClientRect(); const el = document.elementFromPoint(Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)); return { text: b.textContent.trim(), topIsMenu: !!(el && el.closest('.import-menu')) }; }); return { open: true, x: Math.round(mr.x), y: Math.round(mr.y), w: Math.round(mr.width), h: Math.round(mr.height), bottom: Math.round(mr.bottom), vw: innerWidth, vh: innerHeight, items: items }; },\n    clickPlus: () => { const b = q('.top-plus'); if (!b) return false; b.click(); return true; }\n  };\n  return true;\n})()";
async function run() {
  log('launch'); launch(); const c = await connect();
  await waitFor(c.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store))()', 'app ready', 30000);
  psWin(1280, 800); await sleep(1000);
  await c.ev(HELPERS); await c.ev(EXTRA);
  await recover(c); await sleep(700);
  const ev = c.ev, shot = c.shot;
  const st = async () => ev('window.__t13.state()');
  const place = async () => ev('window.__t16.placement()');
  const toast = async () => ev('window.__t16.toast()');
  const waitPlace = (open) => waitFor(ev, open ? "!!document.querySelector('.placement-modal')" : "!document.querySelector('.placement-modal')", 'placement modal ' + open);
  let s = await st(); steps.initial = { mode: s.mode, projectName: s.projectName, tracks: s.tracks.map((t) => t.id), sources: s.sources.length, clips: s.clips, width: s.width, height: s.height, fpsValue: s.fpsValue };
  check('initial-edit-empty', s.mode === 'edit' && s.sources.length === 0 && s.clips === 0 && s.tracks.length === 2, steps.initial);
  // 读取 7 张独立素材（真实导入 API；不自动入库）
  const srcs = {};
  for (const k of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) { const fp = path.join(assetsDir, FILES[k]).replace(/\\/g, '/'); const src = await ev('window.api.p1.importSingleImage(' + esc(fp) + ')'); srcs[k] = src; check('read-source-' + k, !!src && !!src.id && !!src.name, { id: src && src.id, name: src && src.name, type: src && src.type }); }
  steps.srcs = Object.fromEntries(Object.entries(srcs).map(([k, v]) => [k, { id: v.id, name: v.name }]));
  // 进入审片
  check('switch-to-review', await ev('window.__t16.workspace("审片")'));
  await waitFor(ev, "window.__p1Test.store.getState().editorMode === 'review'", 'review mode', 8000); await sleep(700);
  s = await st(); check('review-mode-active', s.mode === 'review', s.mode);
  // U1：审片拖入 2 张图 → 导入素材弹窗锁定仅入库 → 确认 → 入库不改时间线/画布，一步撤销
  await ev('window.__t13.queue([' + esc(srcs.A) + ',' + esc(srcs.B) + '], "single", "timeline")'); await waitPlace(true); await sleep(550);
  let p = await place(); steps.u1Placement = p;
  check('u1-dialog-review-default-library', p.open && p.review === '1' && p.title === '导入摆放' && p.confirm === '存入素材库' && (p.note || '').includes('审片模式'), p);
  const libTarget = p.targets.find((x) => x.value === 'library'); const otherTargets = p.targets.filter((x) => x.value !== 'library');
  check('u1-default-library-all-options-available', !!libTarget && libTarget.checked === true && libTarget.disabled === false && otherTargets.every((x) => x.disabled === false && x.checked === false) && p.modes.every((x) => x.disabled === false) && !!(p.modes.find((x) => x.value === 'sequence') || {}).checked, { targets: p.targets, modes: p.modes });
  check('u1-library-summary', p.summary.includes('仅存入素材库') && !p.track && !p.start, { summary: p.summary, track: p.track, start: p.start });
  await shot('t16-review-placement-default-library');
  const geo1 = await ev("(() => { const m=document.querySelector('.placement-modal'); const mr=m.getBoundingClientRect(); const bs=[...m.querySelectorAll('.modal-footer button')].map(b=>{const r=b.getBoundingClientRect(); return {text:b.textContent.trim(), x:Math.round(r.x), r:Math.round(r.right), y:Math.round(r.y), b:Math.round(r.bottom)};}); return { vw:innerWidth, vh:innerHeight, x:Math.round(mr.x), y:Math.round(mr.y), r:Math.round(mr.right), b:Math.round(mr.bottom), buttons:bs, overlaps: bs.some((b,i)=>bs.some((c,j)=>i<j && b.x<c.r && b.r>c.x && b.y<c.b && b.b>c.y)) }; })()"); steps.u1Geometry = geo1;
  check('u1-dialog-fits-viewport', geo1.x >= 0 && geo1.y >= 0 && geo1.r <= geo1.vw && geo1.b <= geo1.vh && geo1.buttons.length === 2 && geo1.buttons.every((b) => b.x >= geo1.x && b.r <= geo1.r && b.y >= geo1.y && b.b <= geo1.b) && !geo1.overlaps, geo1);
  let before = await st();
  await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(700); s = await st(); steps.u1After = { sources: s.sources.length, clips: s.clips, tracks: s.tracks.length, past: s.past, lastLabel: s.lastLabel, width: s.width, height: s.height, fpsValue: s.fpsValue, projectName: s.projectName };
  check('u1-library-only-added', s.sources.length === 2 && s.clips === before.clips && s.tracks.length === before.tracks.length && s.past === before.past + 1 && s.lastLabel === '导入到素材库', steps.u1After);
  check('u1-canvas-unchanged', s.width === 640 && s.height === 360 && s.fpsValue === 24 && s.projectName === 'T16 审片只读与导入摆放自测', { width: s.width, height: s.height, fpsValue: s.fpsValue, name: s.projectName });
  let tt = await toast(); steps.u1Toast = tt; check('u1-toast-library', tt.includes('已存入素材库') && !tt.includes('不能改动画布'), tt);
  await shot('t16-review-library-saved');
  await ev('window.__t13.undo()'); await sleep(550); s = await st(); check('u1-undo', s.sources.length === 0 && s.clips === 0 && s.tracks.length === 2, { sources: s.sources.length, clips: s.clips, tracks: s.tracks.length });
  await ev('window.__t13.redo()'); await sleep(550); s = await st(); check('u1-redo', s.sources.length === 2 && s.clips === 0 && s.sources.some((x) => x.id === srcs.A.id) && s.sources.some((x) => x.id === srcs.B.id), { sources: s.sources.length, clips: s.clips });
  // U2：审片弹窗中直接选落轨方式 → 主按钮变“切到剪辑并摆放” → 确认后切到剪辑并落轨；素材/队列不丢
  await ev('window.__t13.queue([' + esc(srcs.C) + '], "single", "timeline")'); await waitPlace(true); await sleep(500); p = await place();
  check('u2-starts-in-review', p.open && p.review === '1' && p.confirm === '存入素材库', p);
  const choseAuto = await ev('window.__t16.clickTarget("auto")'); await sleep(400); p = await place(); steps.u2ChooseAuto = p;
  check('u2-choose-target-changes-cta', choseAuto === true && p.confirm === '切到剪辑并摆放' && !!(p.targets.find((x) => x.value === 'auto') || {}).checked && (p.note || '').includes('审片模式'), p);
  check('u2-auto-shows-start-field', p.start === true && p.track === false, { start: p.start, track: p.track });
  await shot('t16-review-choose-auto');
  before = await st(); await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(900); s = await st(); steps.u2AfterPlace = { mode: s.mode, sources: s.sources.length, clips: s.clips, tracks: s.tracks.map((t) => ({ id: t.id, clips: t.clips.length })) };
  check('u2-placed-and-switched-to-edit', s.mode === 'edit' && s.clips === before.clips + 1 && s.sources.some((x) => x.id === srcs.C.id) && s.tracks.some((t) => t.clips.some((cl) => cl.sourceId === srcs.C.id)), steps.u2AfterPlace);
  check('u2-no-source-lost', ['A', 'B', 'C'].every((k) => s.sources.some((x) => x.id === srcs[k].id)), s.sources);
  await shot('t16-after-switch-place');
  // U3：审片 → 素材库入口导入（library intent）→ 弹窗锁库 → 成功入库不落轨
  check('switch-review-again', await ev('window.__t16.workspace("审片")')); await waitFor(ev, "window.__p1Test.store.getState().editorMode === 'review'", 'review mode 2', 8000); await sleep(700);
  await ev('window.__t13.queue([' + esc(srcs.D) + '], "single", "library")'); await waitPlace(true); await sleep(500); p = await place(); steps.u3Placement = p;
  check('u3-library-intent-default', p.review === '1' && p.confirm === '存入素材库' && !!(p.targets.find((x) => x.value === 'library') || {}).checked, p);
  before = await st(); await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(700); s = await st(); steps.u3After = { sources: s.sources.length, clips: s.clips, tracks: s.tracks.length, past: s.past, lastLabel: s.lastLabel };
  check('u3-stage-only', s.sources.length === before.sources.length + 1 && s.clips === before.clips && s.sources.some((x) => x.id === srcs.D.id), steps.u3After);
  // U4：审片打开素材库——卡片不可拖/加号禁用/双击与拖轨不出片段 + 提示；无时间线可落
  await ev('window.__t13.openLibrary()'); await waitFor(ev, "!!document.querySelector('.queue-modal')", 'library open', 8000); await sleep(650);
  const note = await ev('window.__t16.libNote()'); const cards = await ev('window.__t16.cards()'); steps.u4 = { note, cards };
  check('u4-review-library-note', typeof note === 'string' && note.includes('审片模式'), note);
  const aCard = cards.find((x) => x.id === srcs.A.id); const dCard = cards.find((x) => x.id === srcs.D.id);
  check('u4-review-card-blocked', !!aCard && aCard.draggable === false && aCard.plusDisabled === true && (aCard.title || '').includes('审片模式') && aCard.plusText === '入轨', { a: aCard, d: dCard });
  before = await st(); const dbl = await ev('window.__t13.dblclick(' + esc(srcs.A.id) + ')'); await sleep(600); s = await st(); const tDbl = await toast(); steps.u4Dbl = { dbl, toast: tDbl, clips: s.clips, past: s.past };
  check('u4-dblclick-blocked', dbl === true && s.clips === before.clips && s.past === before.past && tDbl.includes('审片模式'), steps.u4Dbl);
  const dropTry = await ev('window.__t13.drop(' + esc(srcs.A.id) + ', "tv1")'); await sleep(400); s = await st(); steps.u4Drop = { dropTry, clips: s.clips };
  check('u4-no-clip-via-drop', !!dropTry && (dropTry.ok === false || s.clips === before.clips), steps.u4Drop);
  await shot('t16-review-library-readonly');
  await ev('window.__t13.closeModal()'); await waitFor(ev, "!document.querySelector('.queue-modal')", 'library close', 5000); await sleep(350);
  // D2：store 层直调——审片 addClip / placeImportedSources(auto/new) 被拒且不改历史；library 允许且不改结构/画布
  const beforeD = await st();
  const rAdd = await ev('window.__p1Test.store.getState().addClip(' + esc(srcs.D.id) + ')'); await sleep(150);
  const rAuto = await ev('(() => { const f = ' + JSON.stringify(srcs.F) + '; return window.__p1Test.store.getState().placeImportedSources([f], { mode: "sequence", target: "auto" }); })()'); await sleep(150);
  const rNew = await ev('(() => { const f = ' + JSON.stringify(srcs.F) + '; return window.__p1Test.store.getState().placeImportedSources([f], { mode: "sequence", target: "new" }); })()'); await sleep(200);
  const midD = await st(); steps.d2Blocked = { rAdd, rAuto, rNew, clips: midD.clips, sources: midD.sources.length, past: midD.past };
  check('d2-store-blocks-review', rAdd === null && !!rAuto && rAuto.ok === false && rAuto.reason === 'need-timeline-edit' && !!rNew && rNew.ok === false && rNew.reason === 'need-timeline-edit' && midD.clips === beforeD.clips && midD.sources.length === beforeD.sources.length && midD.past === beforeD.past, steps.d2Blocked);
  const rLib = await ev('(() => { const f = ' + JSON.stringify(srcs.F) + '; return window.__p1Test.store.getState().placeImportedSources([f], { mode: "sequence", target: "library" }); })()'); await sleep(350);
  const afterD = await st(); steps.d2Library = { rLib, sources: afterD.sources.length, clips: afterD.clips, past: afterD.past };
  check('d2-store-library-allowed', !!rLib && rLib.ok === true && Array.isArray(rLib.clipIds) && rLib.clipIds.length === 0 && afterD.sources.length === midD.sources.length + 1 && afterD.clips === midD.clips && afterD.tracks.length === midD.tracks.length && afterD.sources.some((x) => x.id === srcs.F.id), steps.d2Library);
  await ev('window.__t13.undo()'); await sleep(550); s = await st(); check('d2-undo-direct-library', s.sources.length === beforeD.sources.length && s.clips === beforeD.clips, { sources: s.sources.length, clips: s.clips });
  // D3：失败注入——待摆队列/弹窗不清空，素材不丢；恢复后重试成功
  await ev('window.__t13.queue([' + esc(srcs.E) + '], "single", "timeline")'); await waitPlace(true); await sleep(450); p = await place(); check('d3-starts-in-review-context', p.review === '1' && p.confirm === '存入素材库', p);
  await ev('window.__t16.stubPlace(true)'); await sleep(200); before = await st();
  await ev('window.__t13.confirm()'); await sleep(700); const stillOpen = await ev('!!document.querySelector(".placement-modal")'); const tErr = await toast(); const sFail = await st(); steps.d3Fail = { stillOpen, toast: tErr, sources: sFail.sources.length, clips: sFail.clips, past: sFail.past };
  check('d3-failure-keeps-dialog-and-queue', stillOpen === true && sFail.sources.length === before.sources.length && sFail.clips === before.clips && sFail.past === before.past && tErr.includes('注入失败测试'), steps.d3Fail);
  await shot('t16-failure-keeps-dialog');
  await ev('window.__t16.stubPlace(false)'); await sleep(250); before = await st();
  await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(700); s = await st(); steps.d3Retry = { sources: s.sources.length, clips: s.clips, hasE: s.sources.some((x) => x.id === srcs.E.id) };
  check('d3-retry-succeeds', s.sources.length === before.sources.length + 1 && s.sources.some((x) => x.id === srcs.E.id) && s.clips === before.clips, steps.d3Retry);
  // U5：取消不应改状态；再拖同一批素材可正常入库
  before = await st(); await ev('window.__t13.queue([' + esc(srcs.G) + '], "single", "timeline")'); await waitPlace(true); await sleep(450);
  const cancelled = await ev('window.__t16.clickCancel()'); await waitPlace(false); await sleep(450); s = await st(); steps.u5Cancel = { cancelled, sources: s.sources.length, clips: s.clips, past: s.past };
  check('u5-cancel-no-change', cancelled === true && s.sources.length === before.sources.length && s.clips === before.clips && s.past === before.past, steps.u5Cancel);
  await ev('window.__t13.queue([' + esc(srcs.G) + '], "single", "timeline")'); await waitPlace(true); await sleep(450); await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(650); s = await st(); steps.u5Retry = { sources: s.sources.length, clips: s.clips, hasG: s.sources.some((x) => x.id === srcs.G.id) };
  check('u5-retry-after-cancel', s.sources.some((x) => x.id === srcs.G.id) && s.clips === before.clips, steps.u5Retry);
  // U6：切回剪辑——素材库恢复正常（无审片提示/可拖/可双击入轨/可撤销）
  check('switch-edit', await ev('window.__t16.workspace("剪辑")')); await waitFor(ev, "window.__p1Test.store.getState().editorMode === 'edit'", 'edit final', 8000); await sleep(800);
  await ev('window.__t13.openLibrary()'); await waitFor(ev, "!!document.querySelector('.queue-modal')", 'library open edit', 8000); await sleep(650);
  const editNote = await ev('window.__t16.libNote()'); const editCards = await ev('window.__t16.cards()'); const aCard2 = editCards.find((x) => x.id === srcs.A.id); steps.u6Cards = { editNote, aCard2 };
  check('u6-edit-library-normal', editNote === null && !!aCard2 && aCard2.draggable === true && aCard2.plusDisabled === false, steps.u6Cards);
  const impLabel = await ev('window.__t16.importBtn()');
  check('u6-label-distinct', aCard2.plusText === '入轨' && typeof impLabel === 'string' && impLabel.includes('导入素材') && !impLabel.includes('入轨'), { cardAdd: aCard2.plusText, importBtn: impLabel });
  before = await st(); const dbl2 = await ev('window.__t13.dblclick(' + esc(srcs.A.id) + ')'); await sleep(700); s = await st(); const tOk = await toast(); steps.u6Dbl = { dbl2, toast: tOk, clips: s.clips, past: s.past };
  check('u6-edit-dblclick-adds', dbl2 === true && s.clips === before.clips + 1 && s.tracks.some((t) => t.clips.some((cl) => cl.sourceId === srcs.A.id)) && s.past === before.past + 1, steps.u6Dbl);
  await ev('window.__t13.undo()'); await sleep(550); s = await st(); check('u6-edit-undo', s.clips === before.clips, { clips: s.clips });
  await shot('t16-edit-library-normal');
  await ev('window.__t13.closeModal()'); await sleep(450);
  // U7（U 复核反馈）：2/4→1 单视口无需拖进度条立即可见；顶部 + 导入菜单不被视口遮挡；入轨/导入按钮文案不同
  await ev('window.__t16.key("Home", "Home")'); await sleep(700);
  const vc0 = await ev('window.__t16.canvasInfo()');
  await ev('window.__t16.key("2", "Digit2")'); await sleep(700); const vc2 = await ev('window.__t16.canvasInfo()');
  await ev('window.__t16.key("4", "Digit4")'); await sleep(700); const vc4 = await ev('window.__t16.canvasInfo()');
  await ev('window.__t16.key("1", "Digit1")'); await sleep(1000); const vc1 = await ev('window.__t16.canvasInfo()');
  steps.viewportRestore = { before: vc0, two: vc2, four: vc4, after: vc1 };
  check('u-viewport-layouts-changed', vc2.layout === 2 && vc2.cells === 2 && vc4.layout === 4 && vc4.cells === 4 && vc1.layout === 1 && vc1.cells === 1, { two: vc2, four: vc4, one: vc1 });
  check('u-viewport-single-restores-without-scrub', vc0.px[3] === 255 && vc1.px[3] === 255 && vc1.px.join(',') === vc0.px.join(',') && vc1.cw > vc4.cw * 1.5, { before: vc0.px, after: vc1.px, cw: [vc0.cw, vc4.cw, vc1.cw] });
  await shot('t16-viewport-single-restored');
  await ev('window.__t16.clickPlus()'); await sleep(500); const menu = await ev('window.__t16.menuInfo()'); steps.importMenu = menu;
  check('u-import-menu-all-items-reachable', menu.open && menu.items.length === 8 && menu.items.every((x) => x.topIsMenu) && menu.x >= 0 && menu.y >= 0 && menu.x + menu.w <= menu.vw && menu.bottom <= menu.vh, menu);
  await shot('t16-import-menu-above-viewer');
  await ev('window.__t16.clickPlus()'); await sleep(250);
  // 小窗 1000×640：审片导入弹窗不得裁切/溢出
  psWin(1000, 640); await sleep(1000);
  check('switch-review-small', await ev('window.__t16.workspace("审片")')); await waitFor(ev, "window.__p1Test.store.getState().editorMode === 'review'", 'review mode small', 8000); await sleep(800);
  await ev('window.__t13.queue([' + esc(srcs.F) + '], "single", "timeline")'); await waitPlace(true); await sleep(650);
  const geo2 = await ev("(() => { const m=document.querySelector('.placement-modal'); const mr=m.getBoundingClientRect(); const bs=[...m.querySelectorAll('.modal-footer button')].map(b=>{const r=b.getBoundingClientRect(); return {text:b.textContent.trim(), x:Math.round(r.x), r:Math.round(r.right), y:Math.round(r.y), b:Math.round(r.bottom)};}); return { vw:innerWidth, vh:innerHeight, x:Math.round(mr.x), y:Math.round(mr.y), r:Math.round(mr.right), b:Math.round(mr.bottom), buttons:bs, overlaps: bs.some((b,i)=>bs.some((c,j)=>i<j && b.x<c.r && b.r>c.x && b.y<c.b && b.b>c.y)) }; })()"); steps.smallGeometry = geo2;
  check('u-small-dialog-fits-1000x640', geo2.vw === 1000 && geo2.vh === 640 && geo2.x >= 0 && geo2.y >= 0 && geo2.r <= geo2.vw && geo2.b <= geo2.vh && geo2.buttons.length === 2 && geo2.buttons.every((b) => b.x >= geo2.x && b.r <= geo2.r && b.y >= geo2.y && b.b <= geo2.b) && !geo2.overlaps, geo2);
  await shot('t16-review-placement-1000x640');
  await ev('window.__t16.clickCancel()'); await waitPlace(false); await sleep(350);
  // 结束
  s = await st(); steps.final = { mode: s.mode, sources: s.sources.map((x) => x.name), clips: s.clips, tracks: s.tracks.map((t) => ({ id: t.id, clips: t.clips.length })), past: s.past };
  log('final ' + JSON.stringify(steps.final));
  const failed = checks.filter((x) => !x.pass).length;
  results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
  log('T16_RESULT ' + JSON.stringify(results.summary));
  return results;
}

let result = null;
try { result = await run(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
finally {
  try { if (result && result.summary && result.summary.failed === 0) { /* keep session for debugging if failed */ } } catch {}
  try { if (child && !child.killed) child.kill(); } catch {}
  try { spawnSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore', timeout: 5000 }); } catch {}
  fs.writeFileSync(path.join(OUT, 't16-verify-result.json'), JSON.stringify(results, null, 2));
  console.log('T16_RESULT ' + JSON.stringify(result && result.summary || { fatal: results.fatal }));
  if (result && result.summary && result.summary.failed) console.log('FAILED ' + JSON.stringify(result.checks.filter((x) => !x.pass).map((x) => x.name)));
  if (results.problems.length) console.log('PROBLEMS ' + JSON.stringify(results.problems));
  process.exitCode = result && result.summary && result.summary.failed === 0 && !results.fatal && problems.length === 0 ? 0 : 1;
}
