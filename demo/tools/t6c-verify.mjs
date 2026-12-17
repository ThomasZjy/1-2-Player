// T6c 运行验证：嵌套序列素材引用（未入轨/清理/✕ 不误删）+ PSD 覆盖前确认（取消零副作用 / 确认后重建）。
// 用法：本环境由 run_code 直接 import；Electron + CDP，截图/结果写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9387), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T6C_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const LOGFILE = path.join(OUT, 't6c-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = [];
const results = { steps: {}, problems: [], shots };
let child = null;
let nextDialogAccept = false;
function killApp() { try { child?.kill(); } catch {} try { (require('node:child_process')); } catch {} }
const base = { type: 'video', url: '', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 5, durationFrames: 120, fps: 24, width: 640, height: 360, alignment: 'automatic' };
const sv = (id, name, file) => ({ ...base, id, name, path: path.join(ROOT, 'testdata/' + file), url: 'file:///' + ROOT + '/testdata/' + file });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const vclip = (id, name, sourceId, start, dur) => ({ ...cb, id, name, type: 'video', sourceId, start, duration: dur, inFrame: 0, outFrame: dur - 1 });
const sclip = (id, name, sequenceId, start, dur) => ({ ...cb, id, name, type: 'sequence', sourceId: '', sequenceId, start, duration: dur, inFrame: 0, outFrame: dur - 1 });
const trk = (id, name, clips) => ({ id, type: 'video', name, muted: false, volume: 100, clips });
function writeFixture(userData, project) {
  fs.rmSync(userData, { recursive: true, force: true });
  fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
}
function blankProject(name) { return { version: 1, name, fps: '24', fpsValue: 24, width: 640, height: 360, crop: { left: 0, top: 0, right: 0, bottom: 0 }, currentFrame: 0, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false }; }
function launch(extra = []) {
  const env = { ...process.env, PT_USER_DATA: results.activeUserData, PT_APP_ROOT: ROOT }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...extra], { cwd: ROOT, env, stdio: 'ignore' });
}
async function connect() {
  let page = null;
  for (let i = 0; i < 100; i++) { await sleep(250); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) break; } catch {} }
  if (!page) throw new Error('no main page at ' + PORT);
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map(); const problems = []; const dialogs = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log:' + m.params.entry.text.slice(0, 300)); else if (m.method === 'Page.javascriptDialogOpening') { dialogs.push({ message: m.params.message, type: m.params.type, accept: nextDialogAccept }); log('DIALOG accept=' + nextDialogAccept + ' ' + m.params.message.slice(0, 160)); send('Page.handleJavaScriptDialog', { accept: nextDialogAccept }).catch(() => {}); } });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 15000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { log('EV ' + x.replace(/\s+/g, ' ').slice(0, 110)); const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, problems, page, dialogs };
}
const clickText = (text, sel = 'button') => '(()=>{const b=[...document.querySelectorAll(' + JSON.stringify(sel) + ')].find(x=>x.textContent.trim()===' + JSON.stringify(text) + '&&!x.disabled);if(!b)return false;b.click();return true})()';
async function waitApp(ev) { for (let i = 0; i < 60; i++) { try { const ok = await ev("document.readyState==='complete' && !!document.querySelector('.p1-shell') && !!(window.__p1Test && window.__p1Test.store)"); if (ok) return true; } catch {} await sleep(200); } throw new Error('app not ready'); }
const sourceCardsExpr = "(()=>[...document.querySelectorAll('.source-card')].map(card=>({name:card.querySelector('.source-name')?.textContent.trim()||'',badge:[...card.querySelectorAll('.source-buttons .muted')].map(x=>x.textContent.trim()).join(','),buttons:[...card.querySelectorAll('.source-buttons button')].map(b=>({text:b.textContent.trim(),disabled:!!b.disabled,title:b.title||''}))})))()";
const stateExpr = "(()=>{const p=window.__p1Test.store.getState().project;return {name:p.name,sources:p.sources.map(s=>({name:s.name,path:String(s.path||'').slice(0,24)})),sourceCount:p.sources.length,tracks:p.tracks.length,clips:p.tracks.reduce((n,t)=>n+t.clips.length,0),hasPsd:p.sources.some(s=>String(s.path||'').startsWith('psd://')),sequences:p.sequences?.length||0,markers:p.markers?.length||0}})()";
const cleanupBtnExpr = "(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='清理未入轨');return b?{text:b.textContent.trim(),title:b.title}:null})()";

async function phaseSources() {
  results.activeUserData = path.join(OUT, 't6c-userdata');
  const p = blankProject('T6c 嵌套引用自测');
  p.sources = [sv('src-root', 'root-sample', 'sample.mp4'), sv('src-nested', 'nested-av', 'av.mp4'), sv('src-orphan', 'orphan-sample', 'sample.mp4')];
  p.tracks = [trk('tv-root', '视频 1', [vclip('root-clip', 'root-sample', 'src-root', 0, 40), sclip('nest-clip', '嵌套序列 A', 'seq-1', 40, 30)])];
  p.sequences = [
    { id: 'seq-1', name: '嵌套序列 A', tracks: [trk('ntrack-1', '内层视频', [vclip('inner-clip', 'nested-av', 'src-nested', 0, 30)])] },
    { id: 'seq-orphan', name: '孤儿序列', tracks: [trk('ntrack-orphan', '孤儿视频', [vclip('orphan-clip', 'orphan-sample', 'src-orphan', 0, 30)])] },
  ];
  writeFixture(results.activeUserData, p);
  killApp(); await sleep(500);
  launch(); const ctx = await connect(); const { ws, send, ev, shot, problems } = ctx;
  const S = results.steps; S.sources = {};
  try {
    await waitApp(ev); await sleep(1200);
    for (let i = 0; i < 12; i++) { const b = await ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();return true}return false})()"); if (b) break; await sleep(200); }
    if (!(await ev("!!document.querySelector('.inspector')"))) { await ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.title||'').includes('显示/隐藏检查器'));if(b)b.click();return !!b})()"); await sleep(400); }
    await ev("(()=>{const b=[...document.querySelectorAll('.inspector-tabs button')].find(x=>x.textContent.trim()==='画布');if(b)b.click();return !!b})()"); await sleep(500);
    await ev("(()=>{const b=[...document.querySelectorAll('.top-actions button')].find(x=>(x.title||'').includes('素材库与待播'));if(!b)return false;b.click();return true})()"); await sleep(500);
    await ev(clickText('素材库', '.queue-tabs button')); await sleep(450);
    S.projectBefore = await ev(stateExpr);
    S.cardsBefore = await ev(sourceCardsExpr);
    S.cleanupBtnBefore = await ev(cleanupBtnExpr);
    await shot('t6c-nested-before');
    S.storeRemoveNested = await ev("(()=>{const s=window.__p1Test.store.getState();const before=s.project.sources.length;const removed=s.removeSource('src-nested');const after=window.__p1Test.store.getState().project.sources.length;return {removed,before,after,names:window.__p1Test.store.getState().project.sources.map(x=>x.name)}})()");
    await sleep(250);
    // UI 清理：只有孤儿序列引用的 src-orphan 应被清掉；弹确认框（接受）
    nextDialogAccept = true;
    S.cleanupClick = await ev(clickText('清理未入轨', 'button')); await sleep(800);
    nextDialogAccept = false;
    S.cleanupDialog = ctx.dialogs[0] || null;
    S.cardsAfterCleanup = await ev(sourceCardsExpr);
    S.cleanupBtnAfter = await ev(cleanupBtnExpr);
    S.projectAfterCleanup = await ev(stateExpr);
    await shot('t6c-nested-after-cleanup');
    S.storeRemoveNestedAfterCleanup = await ev("(()=>{const s=window.__p1Test.store.getState();const removed=s.removeSource('src-nested');return {removed,names:window.__p1Test.store.getState().project.sources.map(x=>x.name)}})()");
    // 删掉嵌套序列里的唯一片段 → nested-av 应变为“未入轨”、可清理
    S.innerClipRemoved = await ev("(()=>{const s=window.__p1Test.store.getState();s.updateSequence('seq-1',(seq)=>({...seq,tracks:seq.tracks.map(t=>({...t,clips:t.clips.filter(c=>c.id!=='inner-clip')}))}));return window.__p1Test.store.getState().project.sequences.find(x=>x.id==='seq-1').tracks[0].clips.length})()");
    await sleep(700);
    S.cardsAfterInnerRemoval = await ev(sourceCardsExpr);
    S.cleanupBtnAfterInnerRemoval = await ev(cleanupBtnExpr);
    await shot('t6c-nested-unused-after-inner-removal');
    nextDialogAccept = true;
    S.cleanupClick2 = await ev(clickText('清理未入轨', 'button')); await sleep(800);
    nextDialogAccept = false;
    S.cleanupDialog2 = ctx.dialogs[1] || null;
    S.projectFinal = await ev(stateExpr);
    S.cardsFinal = await ev(sourceCardsExpr);
    S.cleanupBtnFinal = await ev(cleanupBtnExpr);
    S.problemsSources = problems.slice();
  } catch (err) { S.sourcesError = String(err?.stack || err); S.sourcesProblems = problems.slice(); log('SOURCES ERROR ' + String(err?.stack || err)); }
  try { ws.close(); } catch {} killApp(); await sleep(1200);
}

async function psdLaunch(phase, accept) {
  results.activeUserData = path.join(OUT, 't6c-psd-userdata');
  if (phase === 'cancel') {
    const p = blankProject('PSD 覆盖前工程');
    p.sources = [sv('src-v1', 'sample', 'sample.mp4'), sv('src-v2', 'av', 'av.mp4')];
    p.tracks = [trk('tv1', '视频 1', [vclip('cv1', 'sample', 'src-v1', 0, 40)]), trk('tv2', '视频 2', [vclip('cv2', 'av', 'src-v2', 0, 40)])];
    p.markers = [{ id: 'm1', frame: 5, label: 'marker-before', color: '#fff' }];
    writeFixture(results.activeUserData, p);
  }
  killApp(); await sleep(500);
  nextDialogAccept = accept;
  launch([path.join(ROOT, 'testdata/psd/layered.psd')]);
  const ctx = await connect(); const { ws, ev, shot, problems, dialogs } = ctx;
  try {
    await waitApp(ev);
    // 上一次测试被强制结束会留下恢复快照；先恢复测试工程，再走 PSD 确认流程。
    for (let i = 0; i < 15; i++) { const b = await ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();return true}return false})()"); if (b) break; await sleep(200); }
    await sleep(400);
    results.steps['psd' + (accept ? 'Accept' : 'Cancel') + 'Recovered'] = await ev(stateExpr);
    for (let i = 0; i < 40 && dialogs.length === 0; i++) await sleep(200);
    if (accept) {
      for (let i = 0; i < 60; i++) { const done = await ev("(()=>{const p=window.__p1Test.store.getState().project;return p.sources.some(s=>String(s.path||'').startsWith('psd://'))})()"); if (done) break; await sleep(250); }
    } else {
      await sleep(700);
    }
    const res = { dialogs: dialogs.slice(), state: await ev(stateExpr), dismissClosed: await ev("!window.__p1Test || !!window.__p1Test.store"), toast: await ev("document.querySelector('.toast')?.textContent||''") };
    if (!accept) await shot('t6c-psd-canceled'); else await shot('t6c-psd-imported');
    res.problems = problems.slice();
    return res;
  } catch (err) { return { error: String(err?.stack || err), problems: problems.slice(), dialogs: dialogs.slice() }; }
  finally { nextDialogAccept = false; try { ws.close(); } catch {} killApp(); await sleep(1300); }
}

async function run() {
  await phaseSources();
  results.steps.psdCancel = await psdLaunch('cancel', false);
  results.steps.psdAccept = await psdLaunch('accept', true);
}
try { await run(); } catch (err) { results.fatal = String(err?.stack || err); try { child?.kill(); } catch {} }
fs.writeFileSync(path.join(OUT, 't6c-verify-result.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify({ fatal: results.fatal || null, sourcesError: results.steps.sourcesError || null, psdCancelError: results.steps.psdCancel?.error || null, psdAcceptError: results.steps.psdAccept?.error || null, shots }));
