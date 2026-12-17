// T6b 运行验证：视口快捷键 1/2/4（编辑/审片/沉浸、输入框/IME/修饰键不触发、设置改键与冲突）+ 剪辑布局/模式状态。
// 用法：本环境由 run_code 直接 import；交互式 Electron + CDP，截图/结果写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9386), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T6B_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't6b-userdata');
const LOGFILE = path.join(OUT, 't6b-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = [];
const results = { steps: {}, problems: [], shots };
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
const base = { type: 'video', url: '', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 5, durationFrames: 120, fps: 24, width: 640, height: 360, alignment: 'automatic' };
const sv1 = { ...base, id: 'src-v1', name: 'sample', path: path.join(ROOT, 'testdata/sample.mp4'), url: 'file:///' + ROOT + '/testdata/sample.mp4' };
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const cv = (id, name, src, start, dur) => ({ ...cb, id, name, type: 'video', sourceId: src, start, duration: dur, inFrame: 0, outFrame: dur - 1 });
const project = { version: 1, name: 'T6b 布局与快捷键自测', fps: '24', fpsValue: 24, width: 640, height: 360, crop: { left: 0, top: 0, right: 0, bottom: 0 }, currentFrame: 0, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [sv1], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [cv('cv1', 'sample', 'src-v1', 0, 40)] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [cv('cv2', 'sample', 'src-v1', 40, 40)] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
let child = null;
function launch() {
  const env = { ...process.env, PT_USER_DATA: userData, PT_APP_ROOT: ROOT }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, ['--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore' });
}
let saveDialog = null; // fn(message) => boolean (accept) or null
async function connect() {
  let page = null;
  for (let i = 0; i < 100; i++) { await sleep(300); try { const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json(); page = l.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) break; } catch {} }
  if (!page) throw new Error('no main page at ' + PORT);
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map(); const problems = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log:' + m.params.entry.text.slice(0, 300)); else if (m.method === 'Page.javascriptDialogOpening') { results.steps.lastDialog = { message: m.params.message, type: m.params.type, at: Date.now() }; log('DIALOG ' + m.params.type + ' ' + m.params.message.slice(0, 120)); send('Page.handleJavaScriptDialog', { accept: saveDialog ? saveDialog(m.params.message) : false }).catch(() => {}); } });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 15000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { log('EV ' + x.replace(/\s+/g, ' ').slice(0, 100)); const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, problems, page };
}
const clickText = (text, sel = 'button') => '(()=>{const b=[...document.querySelectorAll(' + JSON.stringify(sel) + ')].find(x=>x.textContent.trim()===' + JSON.stringify(text) + '&&!x.disabled);if(!b)return false;b.click();return true})()';
const waitApp = async (ev) => { for (let i = 0; i < 50; i++) { try { const ok = await ev("document.readyState==='complete' && !!document.querySelector('.p1-shell') && !!(window.__p1Test && window.__p1Test.store)"); if (ok) return true; } catch {} await sleep(200); } throw new Error('app not ready'); };
const key = (k, opts = {}) => '(()=>{const e=new KeyboardEvent("keydown",Object.assign({key:' + JSON.stringify(k) + ',code:' + JSON.stringify(opts.code || (k.length === 1 ? 'Digit' + k : k)) + ',bubbles:true,cancelable:true},' + JSON.stringify(opts) + '));window.dispatchEvent(e);return e.defaultPrevented})()';
const layoutExpr = 'window.__p1Test.store.getState().project.viewportLayout';
const panelsExpr = "(()=>{const shell=document.querySelector('.p1-shell');return {activeWorkspace:document.querySelector('.workspace-switch button.active')?.textContent.trim()||null,timeline:!!document.querySelector('.timeline-pane'),inspector:!!document.querySelector('.inspector'),collapsed:!!document.querySelector('.timeline-collapsed'),reviewMode:!!shell?.classList.contains('review-mode'),immersive:!!shell?.classList.contains('immersive'),lsWorkspace:localStorage.getItem('p12.workspace'),lsShowTimeline:localStorage.getItem('p12.showTimeline'),lsShowInspector:localStorage.getItem('p12.showInspector'),inspectorW:Math.round(document.querySelector('.inspector')?.getBoundingClientRect().width||0),timelineH:Math.round(document.querySelector('.timeline-pane')?.getBoundingClientRect().height||0)}})()";
const setFrame = '(()=>{const i=document.querySelector(".frame-input");if(!i)return false;i.focus();return document.activeElement===i})()';
const dragExpr = (sel, dx, dy) => "(()=>{const el=document.querySelector(" + JSON.stringify(sel) + ");if(!el)return 'no-splitter';const r=el.getBoundingClientRect();const x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1,button:0}));window.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:x+(" + dx + "),clientY:y+(" + dy + "),pointerId:1}));window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:x+(" + dx + "),clientY:y+(" + dy + "),pointerId:1}));return {x,y}})()";
async function run() {
  launch(); const ctx = await connect(); const { ws, send, ev, shot, problems } = ctx;
  try {
    await waitApp(ev); await sleep(1600);
    for (let i = 0; i < 12; i++) { const b = await ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();return true}return false})()"); if (b) break; await sleep(200); }
    const S = results.steps;
    S.initial = await ev(panelsExpr); S.initialLayout = await ev(layoutExpr); S.initialShortcuts = await ev("(()=>({ls:localStorage.getItem('p12.shortcuts')||null}))()");
    await shot('t6b-initial');

    // 1) 编辑模式 1/2/4 切视口
    await ev(key('2', { code: 'Digit2' })); await sleep(280); S.editKey2 = await ev(layoutExpr);
    await ev(key('4', { code: 'Digit4' })); await sleep(300); S.editKey4 = await ev(layoutExpr); await shot('t6b-edit-view4');
    await ev(key('1', { code: 'Digit1' })); await sleep(260); S.editKey1 = await ev(layoutExpr);
    // 2) 输入框聚焦时不触发
    await ev(key('2', { code: 'Digit2' })); await sleep(250); S.beforeInputGuard = await ev(layoutExpr);
    S.inputFocused = await ev(setFrame);
    S.inputGuardDefaultPrevented = await ev("(()=>{const i=document.querySelector('.frame-input');const e=new KeyboardEvent('keydown',{key:'4',code:'Digit4',bubbles:true,cancelable:true});i.dispatchEvent(e);return {prevented:e.defaultPrevented,value:i.value}})()");
    await sleep(220); S.afterInputKey4 = await ev(layoutExpr);
    await ev("document.activeElement && document.activeElement.blur()");
    // 3) IME 组合中不触发（isComposing 与 keyCode 229）
    S.imeComposingGuard = await ev("(()=>{const e=new KeyboardEvent('keydown',{key:'4',code:'Digit4',bubbles:true,cancelable:true,isComposing:true});window.dispatchEvent(e);return {prevented:e.defaultPrevented,isComposing:e.isComposing}})()");
    await sleep(180); S.afterImeKey4 = await ev(layoutExpr);
    S.ime229Guard = await ev("(()=>{const e=new KeyboardEvent('keydown',{key:'4',code:'Digit4',bubbles:true,cancelable:true});Object.defineProperty(e,'keyCode',{get:()=>229});window.dispatchEvent(e);return {prevented:e.defaultPrevented,keyCode:e.keyCode}})()");
    await sleep(180); S.afterIme229Key4 = await ev(layoutExpr);
    // 4) 修饰键不触发（Ctrl+1 不切视口）
    S.ctrlGuard = await ev("(()=>{const e=new KeyboardEvent('keydown',{key:'1',code:'Digit1',ctrlKey:true,bubbles:true,cancelable:true});window.dispatchEvent(e);return {prevented:e.defaultPrevented}})()");
    await sleep(180); S.afterCtrlKey1 = await ev(layoutExpr);
    await ev(key('1', { code: 'Digit1' })); await sleep(220); S.backTo1 = await ev(layoutExpr);

    // 5) 审片模式快捷键
    S.reviewEnter = await ev(clickText('审片', '.workspace-switch button')); await sleep(600);
    S.reviewBefore = await ev(panelsExpr);
    await ev(key('4', { code: 'Digit4' })); await sleep(280); S.reviewKey4 = await ev(layoutExpr); await shot('t6b-review-view4');
    await ev(key('2', { code: 'Digit2' })); await sleep(260); S.reviewKey2 = await ev(layoutExpr);
    await ev(key('1', { code: 'Digit1' })); await sleep(240); S.reviewKey1 = await ev(layoutExpr);
    S.backToEdit = await ev(clickText('剪辑', '.workspace-switch button')); await sleep(650);
    S.editAfterReview = await ev(panelsExpr);

    // 6) 沉浸模式快捷键
    S.immersiveEnterClicked = await ev("(()=>{const b=[...document.querySelectorAll('.win-controls button')].find(x=>(x.title||'').startsWith('沉浸全屏'));if(!b)return false;b.click();return true})()");
    await sleep(1200); S.immersiveBefore = await ev(panelsExpr);
    await ev(key('4', { code: 'Digit4' })); await sleep(320); S.immersiveKey4 = await ev(layoutExpr); await shot('t6b-immersive-view4');
    await ev(key('2', { code: 'Digit2' })); await sleep(300); S.immersiveKey2 = await ev(layoutExpr);
    await ev(key('1', { code: 'Digit1' })); await sleep(280); S.immersiveKey1 = await ev(layoutExpr);
    await ev("(()=>{const e=new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true});window.dispatchEvent(e);return true})()");
    await sleep(1000); S.afterImmersiveEscape = await ev(panelsExpr);

    // 7) 设置 → 快捷键分组、3 键空置说明、冲突检测
    S.settingsOpen = await ev("(()=>{const b=[...document.querySelectorAll('.top-actions button')].find(x=>x.textContent.trim()==='⚙');if(!b)return false;b.click();return true})()"); await sleep(650);
    S.keysTabClicked = await ev(clickText('快捷键', '.settings-nav button')); await sleep(650);
    S.shortcutGroups = await ev("(()=>[...document.querySelectorAll('.shortcut-group')].map(g=>({desc:g.querySelector('.section-desc')?.textContent||'',note:g.querySelector('.shortcut-gap-note')?.textContent||null,captures:[...g.querySelectorAll('.shortcut-capture')].map(b=>b.textContent.trim())})))()");
    S.shortcutLabels = await ev("(()=>[...document.querySelectorAll('.settings-row')].map(r=>r.querySelector('.setting-label')?.childNodes[0]?.textContent?.trim()||''))()");
    await shot('t6b-shortcuts');
    const viewport2Capture = "(()=>{const r=[...document.querySelectorAll('.settings-row')].find(x=>(x.querySelector('.setting-label')?.textContent||'').includes('双视口'));return r?.querySelector('.shortcut-capture')||null})()";
    S.captureClicked = await ev("(()=>{const b=" + viewport2Capture + ";if(!b)return false;b.click();return true})()"); await sleep(200);
    S.capturePrompt = await ev("(()=>{const r=[...document.querySelectorAll('.settings-row')].find(x=>(x.querySelector('.setting-label')?.textContent||'').includes('双视口'));return r?.querySelector('.shortcut-capture')?.textContent.trim()||null})()");
    S.conflictSent = await ev("(()=>{const r=[...document.querySelectorAll('.settings-row')].find(x=>(x.querySelector('.setting-label')?.textContent||'').includes('双视口'));const b=r?.querySelector('.shortcut-capture');if(!b)return false;b.dispatchEvent(new KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true,cancelable:true}));return true})()"); await sleep(300);
    S.conflictWarning = await ev("document.querySelector('.shortcut-warning')?.textContent||null");
    S.afterConflictButton = await ev("(()=>{const r=[...document.querySelectorAll('.settings-row')].find(x=>(x.querySelector('.setting-label')?.textContent||'').includes('双视口'));return r?.querySelector('.shortcut-capture')?.textContent.trim()||null})()");
    await shot('t6b-shortcut-conflict');
    // cancel capture with Esc, then remap 双视口 → F2
    await ev("(()=>{const r=[...document.querySelectorAll('.settings-row')].find(x=>(x.querySelector('.setting-label')?.textContent||'').includes('双视口'));const b=r?.querySelector('.shortcut-capture');if(!b)return false;b.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));return true})()"); await sleep(200);
    await ev("document.activeElement && document.activeElement.blur()");
    await ev("(()=>{const r=[...document.querySelectorAll('.settings-row')].find(x=>(x.querySelector('.setting-label')?.textContent||'').includes('双视口'));const b=r?.querySelector('.shortcut-capture');if(!b)return false;b.click();return true})()"); await sleep(200);
    await ev("(()=>{const r=[...document.querySelectorAll('.settings-row')].find(x=>(x.querySelector('.setting-label')?.textContent||'').includes('双视口'));const b=r?.querySelector('.shortcut-capture');if(!b)return false;b.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',code:'F2',bubbles:true,cancelable:true}));return true})()"); await sleep(300);
    S.remappedButton = await ev("(()=>{const r=[...document.querySelectorAll('.settings-row')].find(x=>(x.querySelector('.setting-label')?.textContent||'').includes('双视口'));return r?.querySelector('.shortcut-capture')?.textContent.trim()||null})()");
    await shot('t6b-shortcut-remapped');
    S.saveSettings = await ev(clickText('保存设置', '.settings-modal button')); await sleep(1100);
    S.settingsClosed = await ev("!document.querySelector('.settings-modal')");
    // test F2 works, old 2 no longer switches: start from 1
    await ev(key('1', { code: 'Digit1' })); await sleep(280); S.beforeRemapTest = await ev(layoutExpr);
    await ev(key('2', { code: 'Digit2' })); await sleep(260); S.oldKey2AfterRemap = await ev(layoutExpr);
    await ev(key('F2', { code: 'F2' })); await sleep(300); S.newKeyF2AfterRemap = await ev(layoutExpr);
    // restore defaults via settings for following layout tests
    await ev("(()=>{const b=[...document.querySelectorAll('.top-actions button')].find(x=>x.textContent.trim()==='⚙');if(!b)return false;b.click();return true})()"); await sleep(500);
    await ev(clickText('快捷键', '.settings-nav button')); await sleep(500);
    S.restoreDefaultClicked = await ev(clickText('恢复默认', '.settings-modal button')); await sleep(300);
    await ev(clickText('保存设置', '.settings-modal button')); await sleep(1000);
    await ev(key('1', { code: 'Digit1' })); await sleep(260); S.afterReset1 = await ev(layoutExpr);
    await ev(key('2', { code: 'Digit2' })); await sleep(280); S.afterReset2 = await ev(layoutExpr);
    await ev(key('1', { code: 'Digit1' })); await sleep(260);

    // 8) 剪辑布局：拖宽检查器→开关面板（不退出剪辑、不写 custom）→ 审片/剪辑来回 10 次 → 刷新保持
    S.layoutStart = await ev(panelsExpr);
    S.inspectorDrag = await ev(dragExpr('.splitter-v', -62, 0)); await sleep(400);
    S.afterInspectorDrag = await ev(panelsExpr);
    S.lsAfterDrag = await ev("({w:localStorage.getItem('p12.inspectorWidth'),ratio:localStorage.getItem('p12.inspectorRatio')})");
    const toggleTimeline = "(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.title||'').includes('显示/隐藏时间线'));if(!b)return false;b.click();return true})()";
    const toggleInspector = "(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.title||'').includes('显示/隐藏检查器'));if(!b)return false;b.click();return true})()";
    S.toggleTimelineOff = await ev(toggleTimeline); await sleep(350); S.afterTimelineOff = await ev(panelsExpr);
    S.toggleTimelineOn = await ev(toggleTimeline); await sleep(350); S.afterTimelineOn = await ev(panelsExpr);
    S.toggleInspectorOff = await ev(toggleInspector); await sleep(350); S.afterInspectorOff = await ev(panelsExpr);
    S.toggleInspectorOn = await ev(toggleInspector); await sleep(350); S.afterInspectorOn = await ev(panelsExpr);
    // 10 次审片↔剪辑
    S.cycles = [];
    for (let i = 0; i < 10; i++) {
      const a = await ev(clickText('审片', '.workspace-switch button')); await sleep(180);
      const inReview = await ev(panelsExpr);
      const b = await ev(clickText('剪辑', '.workspace-switch button')); await sleep(240);
      const backEdit = await ev(panelsExpr);
      S.cycles.push({ i: i + 1, a, b, inReview: { ws: inReview.activeWorkspace, tl: inReview.timeline, ins: inReview.inspector, w: inReview.inspectorW }, backEdit: { ws: backEdit.activeWorkspace, tl: backEdit.timeline, ins: backEdit.inspector, w: backEdit.inspectorW } });
    }
    S.afterCycles = await ev(panelsExpr);
    S.snapshotAfterCycles = await ev("localStorage.getItem('p12.editLayout')");
    await shot('t6b-after-cycles');

    // 刷新时处于审片：应保持审片且不显示面板
    await ev(clickText('审片', '.workspace-switch button')); await sleep(350); S.beforeReload = await ev(panelsExpr);
    await send('Page.reload'); await sleep(800); await waitApp(ev); await sleep(1600);
    S.afterReload = await ev(panelsExpr); S.afterReloadLayout = await ev(layoutExpr);
    await shot('t6bc-review-reload');
    S.reloadBackEdit = await ev(clickText('剪辑', '.workspace-switch button')); await sleep(650); S.afterReloadBackEdit = await ev(panelsExpr);
    S.afterReloadEditSnapshot = await ev("localStorage.getItem('p12.editLayout')");

    // 9) 非 Orbit 主题下验证时间线高度也被保留（Orbit 下时间线高度固定 198，不适用）
    await ev("(()=>{const b=[...document.querySelectorAll('.top-actions button')].find(x=>x.textContent.trim()==='⚙');if(!b)return false;b.click();return true})()"); await sleep(500);
    await ev("(()=>{const b=[...document.querySelectorAll('.settings-nav button')][6];if(!b)return false;b.click();return true})()"); await sleep(600);
    S.themeToLight = await ev("(()=>{const s=[...document.querySelectorAll('.settings-modal select')].find(x=>[...x.options].some(o=>o.value==='dark'));if(!s)return 'no-select';const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(s,'light');s.dispatchEvent(new Event('change',{bubbles:true}));return s.value})()"); await sleep(350);
    S.saveLight = await ev(clickText('保存设置', '.settings-modal button')); await sleep(1100);
    S.afterLight = await ev(panelsExpr);
    S.lightTheme = await ev("({theme:document.documentElement.dataset.theme,tone:document.documentElement.dataset.tone||null})");
    const hBeforeDrag = await ev(panelsExpr);
    S.heightDrag = await ev(dragExpr('.splitter-h', 0, -56)); await sleep(450);
    S.afterHeightDrag = await ev(panelsExpr);
    S.lsAfterHeightDrag = await ev("({h:localStorage.getItem('p12.timelineHeight'),manual:localStorage.getItem('p12.timelineManual')})");
    await ev(clickText('审片', '.workspace-switch button')); await sleep(300);
    S.lightReview = await ev(panelsExpr);
    await ev(clickText('剪辑', '.workspace-switch button')); await sleep(500);
    S.afterLightReviewBack = await ev(panelsExpr);
    await shot('t6bc-light-timeline-restored');

    S.problems = problems.slice();
  } catch (err) { results.steps.error = String(err?.stack || err); results.steps.problems = problems.slice(); log('ERROR ' + String(err?.stack || err)); }
  try { ws.close(); } catch {}
  try { child.kill(); } catch {}
  await sleep(600);
}
try { await run(); } catch (err) { results.fatal = String(err?.stack || err); try { child?.kill(); } catch {} }
fs.writeFileSync(path.join(OUT, 't6b-verify-result.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify({ error: results.steps.error || results.fatal || null, problems: results.steps.problems || results.problems, shots }));
