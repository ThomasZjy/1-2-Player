// T13 验证：素材库/画布分离 + 素材库与待播二合一 + 导入摆放（层/序列、新建/接续/自动/仅入库）+ 撤销重做 + 拖入。
// 用法：node demo/tools/t13-verify.mjs；交互式 Electron + CDP，输出写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9450), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T13_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't13-userdata');
const assetsDir = path.join(OUT, 't13-assets');
const LOGFILE = path.join(OUT, 't13-progress.log'); fs.writeFileSync(LOGFILE, '');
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
const project = { version: 1, name: 'T13 素材与画布自测', width: 640, height: 360, fps: '24', fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [] }, { id: 'ta1', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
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
  const cmd = "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W32T13 { [DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport(\"user32.dll\")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags); }'; $p=Get-Process playbacktool -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; if($p){ [W32T13]::ShowWindow($p.MainWindowHandle,9) | Out-Null; [W32T13]::SetWindowPos($p.MainWindowHandle,[IntPtr](-1),10,10," + ow + "," + oh + ",0x0040) | Out-Null }" + "; Start-Sleep -Milliseconds 250";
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
async function run() {
  log('launch'); launch(); const c = await connect();
  await waitFor(c.ev, '(() => !!(document.querySelector(".p1-shell") && window.__p1Test && window.__p1Test.store))()', 'app ready', 30000);
  psWin(1280, 800); await sleep(1000);
  await c.ev(HELPERS);
  await recover(c); await sleep(700);
  const ev = c.ev, shot = c.shot;
  const st = async () => ev('window.__t13.state()');
  const modal = async () => ev('window.__t13.modal()');
  const place = async () => ev('window.__t13.placement()');
  const waitModal = (open) => waitFor(ev, open ? "!!document.querySelector('.queue-modal')" : "!document.querySelector('.queue-modal')", 'queue modal ' + open);
  const waitPlace = (open) => waitFor(ev, open ? "!!document.querySelector('.placement-modal')" : "!document.querySelector('.placement-modal')", 'placement modal ' + open);
  let s = await st(); steps.initial = s;
  check('initial-edit-mode', s.mode === 'edit', s.mode);
  check('initial-empty', s.sources.length === 0 && s.clips === 0, s);
  // 1. 顶栏素材库 → 统一面板默认素材库 tab
  check('topbar-library-click', await ev('window.__t13.openLibrary()'));
  await waitModal(true); await sleep(450);
  let m = await modal(); steps.libraryEmpty = m;
  check('tabs-two', m.tabs.length === 2 && m.tabs[0].text === '素材库' && m.tabs[1].text === '待播序列', m.tabs);
  check('default-library-tab', m.tabs[0].selected === 'true' && m.tabs[0].active, m.tabs);
  check('library-empty-state', m.empty && m.cards === 0 && m.hasAddBtn, { empty: m.empty, cards: m.cards, hasAddBtn: m.hasAddBtn });
  await shot('t13-library-empty');
  check('queue-tab-click', await ev('window.__t13.tab("待播序列")')); await sleep(450);
  m = await modal(); steps.queueEmpty = m;
  check('queue-empty-state', m.tabs[1].selected === 'true' && m.queueEmpty && m.queueNames.length === 0, { tabs: m.tabs, queueEmpty: m.queueEmpty });
  await shot('t13-queue-empty');
  await ev('window.__t13.closeModal()'); await waitModal(false); await sleep(300);
  // 2. Inspector 画布 tab 不再放素材管理，只留入口
  check('inspector-canvas-tab', await ev('window.__t13.inspectorTab("画布")')); await sleep(500);
  let entry = await ev('window.__t13.entry()'); steps.entry = entry;
  const inInspectorCards = await ev("document.querySelectorAll('.inspector .source-card').length");
  check('canvas-has-no-source-cards', entry.exists && inInspectorCards === 0 && entry.openBtn && entry.openBtn.includes('素材库'), { entry, inInspectorCards });
  check('canvas-entry-shows-zero', !!entry.openBtn && entry.openBtn.includes('0'), entry.openBtn);
  await shot('t13-inspector-canvas');
  check('entry-opens-library', await ev('window.__t13.openEntry()')); await waitModal(true); await sleep(400);
  m = await modal(); check('entry-opens-library-tab', m.tabs[0].selected === 'true', m.tabs);
  await ev('window.__t13.closeModal()'); await waitModal(false); await sleep(300);
  // 3. 读取 7 张素材（真实导入 API；不直接入库）
  const srcs = {};
  for (const k of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) { const p = path.join(assetsDir, FILES[k]).replace(/\\/g, '/'); const src = await ev('window.api.p1.importSingleImage(' + esc(p) + ')'); srcs[k] = src; check('read-source-' + k, !!src && !!src.id && src.type === 'images', { id: src && src.id, name: src && src.name, type: src && src.type }); }
  steps.srcs = Object.fromEntries(Object.entries(srcs).map(([k, v]) => [k, { id: v.id, name: v.name, type: v.type }]));
  log('sources read: ' + JSON.stringify(steps.srcs));
  // 4. 素材库面板发起的导入 → 默认仅存入素材库；确认后一次撤销；redo
  await ev('window.__t13.queue([' + esc(srcs.E) + '], "single", "library")'); await waitPlace(true); await sleep(450);
  let p = await place(); steps.placementLibrary = p;
  let before = await st();
  check('library-intent-defaults-target', p.targets.find((x) => x.value === 'library').checked === true && p.confirm.includes('存入素材库') && p.summary.includes('仅存入'), { targets: p.targets, confirm: p.confirm, summary: p.summary });
  await shot('t13-placement-library');
  await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(600);
  s = await st(); steps.afterLibraryOnly = s;
  check('library-only-no-clip', s.sources.length === before.sources.length + 1 && s.clips === before.clips && s.tracks.length === before.tracks.length && s.review === before.review, { before, after: s });
  check('canvas-kept-on-library-import', s.width === 640 && s.height === 360 && s.fpsValue === 24 && s.projectName === 'T13 素材与画布自测', { width: s.width, height: s.height, fpsValue: s.fpsValue, name: s.projectName });
  check('library-only-one-history', s.past === before.past + 1 && /素材/.test(s.lastLabel || ''), { past: s.past, label: s.lastLabel });
  await ev('window.__t13.undo()'); await sleep(500); s = await st();
  check('library-only-undo', s.sources.length === before.sources.length && s.clips === before.clips && s.tracks.length === before.tracks.length, { sources: s.sources.length, clips: s.clips });
  await ev('window.__t13.redo()'); await sleep(500); s = await st();
  check('library-only-redo', s.sources.length === before.sources.length + 1 && s.sources.some((x) => x.id === srcs.E.id), { sources: s.sources.map((x) => x.name) });
  // 5. 作为层：两个素材各建一条新视频轨，同起始帧
  await ev('window.__t13.queue([' + esc(srcs.A) + ',' + esc(srcs.B) + '], "single", "timeline")'); await waitPlace(true); await sleep(450);
  p = await place(); steps.placementDefault = p;
  check('timeline-multi-defaults', p.modes.find((x) => x.value === 'sequence').checked === true && p.targets.find((x) => x.value === 'new').checked === true, { modes: p.modes, targets: p.targets });
  check('choose-layer', await ev('window.__t13.mode("layer")')); await sleep(500);
  p = await place(); steps.placementLayer = p;
  check('layer-auto-target', p.modes.find((x) => x.value === 'layer').checked === true && p.targets.find((x) => x.value === 'auto').checked === true, { modes: p.modes, targets: p.targets });
  check('layer-summary', (p.summary || '').includes('各自一条新视频轨') && (p.summary || '').includes('同一帧叠放') && (p.summary || '').includes('2'), p.summary);
  await shot('t13-placement-layer');
  before = await st();
  await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(700);
  s = await st(); steps.afterLayer = s;
  const addedLayerClips = s.clips - before.clips; const newTracksLayer = s.tracks.length - before.tracks.length;
  const aClip = s.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, trackId: t.id }))).find((c) => c.sourceId === srcs.A.id);
  const bClip = s.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, trackId: t.id }))).find((c) => c.sourceId === srcs.B.id);
  check('layer-two-new-tracks', addedLayerClips === 2 && newTracksLayer === 2 && s.sources.length === before.sources.length + 2, { addedLayerClips, newTracksLayer, sources: s.sources.length });
  check('layer-same-start-different-tracks', !!aClip && !!bClip && aClip.trackId !== bClip.trackId && aClip.start === s.frame && bClip.start === s.frame && s.tracks.find((t) => t.id === aClip.trackId).type === 'video' && s.tracks.find((t) => t.id === bClip.trackId).type === 'video', { a: aClip, b: bClip, frame: s.frame });
  check('layer-one-history', s.past === before.past + 1, { past: s.past, label: s.lastLabel });
  check('canvas-kept-on-placement', s.width === 640 && s.height === 360 && s.fpsValue === 24 && s.projectName === 'T13 素材与画布自测', { width: s.width, height: s.height, fpsValue: s.fpsValue, name: s.projectName });
  await shot('t13-after-layer');
  await ev('window.__t13.undo()'); await sleep(600); let su = await st();
  check('layer-undo', su.clips === before.clips && su.tracks.length === before.tracks.length && su.sources.length === before.sources.length, { clips: su.clips, tracks: su.tracks.length, sources: su.sources.length });
  await ev('window.__t13.redo()'); await sleep(600); s = await st();
  check('layer-redo', s.clips === before.clips + 2 && s.tracks.length === before.tracks.length + 2, { clips: s.clips, tracks: s.tracks.length });
  const trackA = aClip.trackId, trackB = bClip.trackId;
  // 6. 作为序列 + 接续到已有轨道（A 所在轨）
  const trackABefore = s.tracks.find((t) => t.id === trackA);
  const expectedAppendStart = Math.max(...trackABefore.clips.map((x) => x.start + x.duration));
  await ev('window.__t13.queue([' + esc(srcs.C) + '], "single", "timeline")'); await waitPlace(true); await sleep(450);
  p = await place(); steps.placementSingleDefault = p;
  check('single-default-sequence-auto', p.modes.find((x) => x.value === 'sequence').checked === true && p.targets.find((x) => x.value === 'auto').checked === true, { modes: p.modes, targets: p.targets });
  check('choose-target-append', await ev('window.__t13.target("append")')); await sleep(500);
  p = await place(); steps.placementAppend0 = p;
  check('append-shows-track-select', p.targets.find((x) => x.value === 'append').checked === true && !!p.track && p.track.options.some((o) => o.value === trackA) && (p.start === null || p.start.disabled === true), { track: p.track, start: p.start });
  check('append-choose-track', await ev('window.__t13.track(' + esc(trackA) + ')')); await sleep(500);
  p = await place(); steps.placementAppend = p;
  check('append-summary', !!p.track && p.track.value === trackA && !!p.summary && p.summary.length > 0, p.summary);
  await shot('t13-placement-append');
  before = await st();
  await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(700);
  s = await st(); steps.afterAppend = s;
  const cClip = s.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, trackId: t.id }))).find((c) => c.sourceId === srcs.C.id);
  check('append-same-track-at-end', !!cClip && cClip.trackId === trackA && cClip.start === expectedAppendStart && s.clips === before.clips + 1 && s.tracks.length === before.tracks.length, { cClip, expectedAppendStart, clips: s.clips, tracks: s.tracks.length });
  check('append-one-history', s.past === before.past + 1, { past: s.past, label: s.lastLabel });
  await ev('window.__t13.undo()'); await sleep(500); su = await st();
  check('append-undo', su.clips === before.clips && !su.tracks.flatMap((t) => t.clips).some((c) => c.sourceId === srcs.C.id), { clips: su.clips });
  await ev('window.__t13.redo()'); await sleep(500); s = await st();
  check('append-redo', s.clips === before.clips + 1 && s.tracks.flatMap((t) => t.clips).some((c) => c.sourceId === srcs.C.id), { clips: s.clips });
  // 7. 新建轨道 + 作为序列：按素材名排序（numeric），相邻接续
  before = await st();
  await ev('window.__t13.queue([' + esc(srcs.F) + ',' + esc(srcs.G) + '], "single", "timeline")'); await waitPlace(true); await sleep(450);
  p = await place(); steps.placementNewSeq = p;
  check('new-sequence-defaults', p.modes.find((x) => x.value === 'sequence').checked === true && p.targets.find((x) => x.value === 'new').checked === true, { modes: p.modes, targets: p.targets });
  await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(700);
  s = await st(); steps.afterNewSeq = s;
  const oldTrackIds = before.tracks.map((t) => t.id); const addedTracks = s.tracks.filter((t) => !oldTrackIds.includes(t.id));
  const seqTrack = addedTracks.find((t) => t.clips.length === 2);
  const expectedOrder = [srcs.F, srcs.G].slice().sort((x, y) => x.name.localeCompare(y.name, 'zh-CN', { numeric: true })).map((x) => x.id);
  const actualOrder = seqTrack ? seqTrack.clips.slice().sort((x, y) => x.start - y.start).map((c) => c.sourceId) : [];
  check('new-seq-one-track-two-clips', addedTracks.length === 1 && !!seqTrack && seqTrack.type === 'video' && s.clips === before.clips + 2 && s.sources.length === before.sources.length + 2, { addedTracks: addedTracks.map((t) => ({ id: t.id, name: t.name, clips: t.clips.length })), clips: s.clips });
  check('new-seq-name-sorted-numeric', JSON.stringify(actualOrder) === JSON.stringify(expectedOrder) && srcs.F.name.localeCompare(srcs.G.name, 'zh-CN', { numeric: true }) > 0, { actualOrder, expectedOrder, names: [srcs.F.name, srcs.G.name] });
  if (seqTrack) { const sortedClips = seqTrack.clips.slice().sort((x, y) => x.start - y.start); check('new-seq-contiguous-from-frame', sortedClips[0].start === before.frame && sortedClips[1].start === sortedClips[0].start + sortedClips[0].duration, { clips: sortedClips.map((c) => ({ start: c.start, duration: c.duration })), frame: before.frame }); } else { check('new-seq-contiguous-from-frame', false, 'no seq track'); }
  await ev('window.__t13.undo()'); await sleep(600); su = await st();
  check('new-seq-undo', su.clips === before.clips && su.sources.length === before.sources.length && su.tracks.length === before.tracks.length, { clips: su.clips, sources: su.sources.length, tracks: su.tracks.length });
  // 8. 再来一个仅入库素材 D（供筛选/改名/双击/拖入用）
  await ev('window.__t13.queue([' + esc(srcs.D) + '], "single", "library")'); await waitPlace(true); await sleep(400);
  p = await place(); check('second-library-defaults', p.targets.find((x) => x.value === 'library').checked === true, p.targets);
  await ev('window.__t13.confirm()'); await waitPlace(false); await sleep(600);
  before = await st(); steps.beforeLibrary = before;
  check('library-now-five-sources-three-clips', before.sources.length === 5 && before.clips === 3, { sources: before.sources.map((x) => x.name), clips: before.clips });
  // 9. 素材库：列表 / 仅未入轨 / 搜索 / 重命名 / 双击入轨 / 撤销
  await ev('window.__t13.openLibrary()'); await waitModal(true); await sleep(600);
  m = await modal(); steps.libraryPopulated = m;
  check('library-lists-all', m.tabs[0].selected === 'true' && m.cards === 5 && !m.empty && m.queueNames.length === 0, { cards: m.cards, tabs: m.tabs, empty: m.empty });
  check('library-summary-unused', m.summary.includes('素材库') && m.summary.includes('5') && m.summary.includes('2'), m.summary);
  check('library-type-tabs', JSON.stringify(m.typeTabs.map((x) => x.text)) === JSON.stringify(['全部', '视频', '图片序列', '音频', 'FBX']) && m.typeTabs[0].selected === 'true', m.typeTabs);
  await shot('t13-library-populated');
  check('only-unused-toggle', await ev('window.__t13.onlyUnused(true)')); await sleep(500);
  m = await modal(); steps.libraryUnused = m;
  check('only-unused-two-cards', m.cards === 2 && m.cardNames.some((n) => n.includes('unused')) && m.cardNames.some((n) => n.includes('overlay')), m.cardNames);
  await shot('t13-library-unused');
  await ev('window.__t13.onlyUnused(false)'); await sleep(300);
  check('search-overlay', await ev('window.__t13.search("overlay")')); await sleep(500);
  m = await modal(); steps.librarySearch = { cards: m.cards, names: m.cardNames };
  check('search-filters-one', m.cards === 1 && m.cardNames.length === 1 && m.cardNames[0].includes('overlay'), m.cardNames);
  await shot('t13-library-search');
  await ev('window.__t13.search("")'); await sleep(400);
  // 重命名 D
  const dInfo0 = await ev('window.__t13.cardInfo(' + esc(srcs.D.id) + ')'); steps.renameBefore = dInfo0;
  check('rename-start', await ev('window.__t13.startRename(' + esc(srcs.D.id) + ')')); await sleep(400);
  check('rename-set', await ev('window.__t13.rename("改名素材")')); await sleep(200);
  await ev('window.__t13.renameEnter()'); await sleep(500);
  const dInfo1 = await ev('window.__t13.cardInfo(' + esc(srcs.D.id) + ')'); let sd = await st(); steps.renameAfter = { info: dInfo1, source: sd.sources.find((x) => x.id === srcs.D.id) };
  check('rename-applied', sd.sources.some((x) => x.id === srcs.D.id && x.name === '改名素材') && dInfo1 && dInfo1.name.includes('改名素材'), { info: dInfo1, source: sd.sources.find((x) => x.id === srcs.D.id) });
  // 双击 D 入轨，再撤销
  before = await st();
  check('dblclick-d', await ev('window.__t13.dblclick(' + esc(srcs.D.id) + ')')); await sleep(700);
  s = await st(); steps.afterDblclick = { clips: s.clips, past: s.past, lastLabel: s.lastLabel, names: s.tracks.flatMap((t) => t.clips).map((x) => x.name) };
  const dClip = s.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, trackId: t.id }))).find((c) => c.sourceId === srcs.D.id);
  check('dblclick-adds-clip', !!dClip && s.clips === before.clips + 1 && s.clips - 1 === before.clips, { dClip, before: before.clips, after: s.clips });
  const unusedAfterDbl = await modal(); steps.unusedAfterDbl = { unusedBadges: unusedAfterDbl.unusedBadges, isUnused: (await ev('window.__t13.cardInfo(' + esc(srcs.D.id) + ')')).unused };
  check('dblclick-marks-used', unusedAfterDbl.unusedBadges === 1 && unusedAfterDbl.cardNames.length === 5 && steps.unusedAfterDbl.isUnused === false, steps.unusedAfterDbl);
  await ev('window.__t13.undo()'); await sleep(500); s = await st();
  check('dblclick-undo', s.clips === before.clips && !s.tracks.flatMap((t) => t.clips).some((c) => c.sourceId === srcs.D.id), { clips: s.clips, past: s.past });
  await ev('window.__t13.closeModal()'); await waitModal(false); await sleep(400);
  // 10. 拖入：错误轨被拒；视频轨落点入轨；可撤销
  before = await st();
  let dropRes = await ev('window.__t13.drop(' + esc(srcs.E.id) + ', "ta1")'); await sleep(500); s = await st(); steps.dropWrongTrack = { dropRes, clips: s.clips, toast: await ev('(document.querySelector(".toast") || {}).textContent || ""') };
  check('drop-wrong-track-rejected', s.clips === before.clips && !s.tracks.flatMap((t) => t.clips).some((c) => c.sourceId === srcs.E.id) && !!steps.dropWrongTrack.toast && steps.dropWrongTrack.toast.includes('画面素材只能放到视频轨'), steps.dropWrongTrack);
  const targetTrack = s.tracks.find((t) => t.id === 'tv1') ? 'tv1' : trackA;
  dropRes = await ev('window.__t13.drop(' + esc(srcs.E.id) + ', ' + esc(targetTrack) + ')'); await sleep(800); s = await st(); steps.dropVideoTrack = { dropRes, clips: s.clips, past: s.past, lastLabel: s.lastLabel };
  check('canvas-kept-after-drag-import', s.width === 640 && s.height === 360 && s.fpsValue === 24 && s.projectName === 'T13 素材与画布自测', { width: s.width, height: s.height, fpsValue: s.fpsValue, name: s.projectName });
  const eClip = s.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, trackId: t.id }))).find((c) => c.sourceId === srcs.E.id);
  check('drop-adds-clip-to-track', !!eClip && eClip.trackId === targetTrack && s.clips === before.clips + 1 && s.past === before.past + 1, { eClip, before: before.clips, after: s.clips, dropRes });
  await shot('t13-after-drag');
  await ev('window.__t13.undo()'); await sleep(500); s = await st();
  check('drop-undo', s.clips === before.clips && !s.tracks.flatMap((t) => t.clips).some((c) => c.sourceId === srcs.E.id), { clips: s.clips });
  // 11. 待播序列：从时间线生成，可撤销/重做
  await ev('window.__t13.openLibrary()'); await waitModal(true); await sleep(500);
  check('queue-tab-open', await ev('window.__t13.tab("待播序列")')); await sleep(600);
  m = await modal(); steps.queueBeforeEdit = { tabs: m.tabs, queueNames: m.queueNames, review: (await st()).review };
  check('queue-lists-timeline-clips', m.tabs[1].selected === 'true' && m.queueNames.length === 3 && m.queueEmpty === false && steps.queueBeforeEdit.review === 0, steps.queueBeforeEdit);
  const beforeQueue = await st();
  check('queue-reorder-click', await ev("(() => { const b=[...document.querySelectorAll('.queue-modal button')].find((x)=>x.textContent.trim()==='按时间线重排'); if(!b) return false; b.click(); return true; })()")); await sleep(800);
  s = await st(); steps.queueAfterEdit = { review: s.review, past: s.past, label: s.lastLabel, queueNames: (await modal()).queueNames };
  check('queue-edit-creates-sequence', s.review === 3 && s.past === beforeQueue.past + 1, steps.queueAfterEdit);
  await shot('t13-queue-with-review');
  await ev('window.__t13.undo()'); await sleep(600); s = await st(); steps.queueUndo = { review: s.review, past: s.past };
  check('queue-edit-undo', s.review === 0, steps.queueUndo);
  await ev('window.__t13.redo()'); await sleep(600); s = await st(); steps.queueRedo = { review: s.review, past: s.past };
  check('queue-edit-redo', s.review === 3, steps.queueRedo);
  await ev('window.__t13.closeModal()'); await waitModal(false); await sleep(400);
  // 12. 结束状态
  s = await st(); steps.final = { sources: s.sources.map((x) => x.name), clips: s.clips, review: s.review, tracks: s.tracks.map((t) => ({ id: t.id, name: t.name, clips: t.clips.length })) };
  log('final ' + JSON.stringify(steps.final));
  const failed = checks.filter((x) => !x.pass).length;
  results.summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length };
  log('T13_RESULT ' + JSON.stringify(results.summary));
  return results;
}
let result = null;
try { result = await run(); } catch (e) { results.fatal = String(e && e.stack || e); log('FATAL ' + results.fatal); }
finally {
  try { if (result && result.summary && result.summary.failed === 0) { /* keep session for debugging if failed */ } } catch {}
  try { if (child && !child.killed) child.kill(); } catch {}
  try { spawnSync('taskkill', ['/F', '/IM', 'playbacktool.exe', '/T'], { stdio: 'ignore', timeout: 5000 }); } catch {}
  fs.writeFileSync(path.join(OUT, 't13-verify-result.json'), JSON.stringify(results, null, 2));
  console.log('T13_RESULT ' + JSON.stringify(result && result.summary || { fatal: results.fatal }));
  if (result && result.summary && result.summary.failed) console.log('FAILED ' + JSON.stringify(result.checks.filter((x) => !x.pass).map((x) => x.name)));
  if (results.problems.length) console.log('PROBLEMS ' + JSON.stringify(results.problems));
  process.exitCode = result && result.summary && result.summary.failed === 0 && !results.fatal && problems.length === 0 ? 0 : 1;
}
