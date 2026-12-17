// T6 验证：主题/夜间、顶栏 + 与转、轨道 M/S、循环（导出范围 / 倒放 / 整条时间线）运行证据。
// 用法：node demo/tools/t6-verify.mjs；交互式 Electron + CDP，截图写入 demo/tools/out/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const PORT = Number(process.env.PT_E2E_PORT || 9383), EXE = path.join(ROOT, 'runtime/playbacktool.exe');
const OUT = process.env.T6_OUT || path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(OUT, { recursive: true });
const userData = path.join(OUT, 't6-userdata');
const LOGFILE = path.join(OUT, 't6-progress.log'); fs.writeFileSync(LOGFILE, '');
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = [];
const results = { steps: {}, problems: [], shots };
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
const base = { type: 'video', url: '', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 5, durationFrames: 120, fps: 24, width: 640, height: 360, alignment: 'automatic' };
const sv1 = { ...base, id: 'src-v1', name: 'sample', path: path.join(ROOT, 'testdata/sample.mp4'), url: 'file:///' + ROOT + '/testdata/sample.mp4' };
const sv2 = { ...base, id: 'src-v2', name: 'av', path: path.join(ROOT, 'testdata/av.mp4'), url: 'file:///' + ROOT + '/testdata/av.mp4' };
const sa1 = { ...base, id: 'src-a1', type: 'audio', name: 'av', path: path.join(ROOT, 'testdata/av.mp4'), url: 'file:///' + ROOT + '/testdata/av.mp4', duration: 3, durationFrames: 72, waveformUrl: null };
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const cv = (id, name, src, start, dur) => ({ ...cb, id, name, type: 'video', sourceId: src, start, duration: dur, inFrame: 0, outFrame: dur - 1 });
const ca = (id, name, src, start, dur) => ({ ...cb, id, name, type: 'audio', sourceId: src, start, duration: dur, inFrame: 0, outFrame: dur - 1, fadeIn: 0, fadeOut: 0 });
const project = { version: 1, name: 'T6 夜间与循环自测', fps: '24', fpsValue: 24, width: 640, height: 360, crop: { left: 0, top: 0, right: 0, bottom: 0 }, currentFrame: 24, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }], sources: [sv1, sv2, sa1], tracks: [{ id: 'tv1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [cv('cv1', 'sample', 'src-v1', 0, 40)] }, { id: 'tv2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [cv('cv2', 'av', 'src-v2', 40, 40)] }, { id: 'ta1', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [ca('ca1', 'av', 'src-a1', 0, 72)] }], sequences: [], markers: [], annotations: [], playQueue: [], queueEnabled: false };
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
let child = null;
function launch() {
  const env = { ...process.env, PT_USER_DATA: userData, PT_APP_ROOT: ROOT }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, ['--no-sandbox', `--remote-debugging-port=${PORT}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore' });
}
async function connect() {
  let page = null;
  for (let i = 0; i < 100; i++) { await sleep(350); try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page' && /index\.html(\?|$)/.test(t.url)); if (page) break; } catch {} }
  if (!page) throw new Error('no main page at ' + PORT);
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map(); const problems = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push('exception:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log:' + m.params.entry.text.slice(0, 300)); });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 12000); pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { log('EV ' + x.replace(/\s+/g, ' ').slice(0, 110)); const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(data, 'base64')); shots.push(name); return file; };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  return { ws, send, ev, shot, problems, page };
}
const clickText = (text, sel = 'button') => `(()=>{const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.trim()===${JSON.stringify(text)}&&!x.disabled);if(!b)return false;b.click();return true})()`;
const setInput = (sel, val) => `(()=>{const i=document.querySelector(${JSON.stringify(sel)});if(!i)return false;const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(i,${JSON.stringify(String(val))});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`;
const styleProbe = (sels) => `(()=>{const out={};for(const s of ${JSON.stringify('__SELS__')}){const e=document.querySelector(s);if(!e){out[s]=null;continue;}const c=getComputedStyle(e);const r=e.getBoundingClientRect();out[s]={bg:c.backgroundColor,color:c.color,border:c.borderColor.slice(0,90),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}}return out})()`.replace('"__SELS__"', JSON.stringify(sels));
async function setupHub(ctx) {
  const { ev } = ctx;
  for (let i = 0; i < 24; i++) { const b = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();return true}return false})()`); if (b) break; await sleep(200); }
  await sleep(1500);
  await ev(clickText('展开时间线', 'button')); await sleep(400);
  await ev(`(()=>{const b=document.querySelector('.play-btn');if(b?.textContent.includes('❚'))b.click();return true})()`); await sleep(200);
  const styleProbe = (sels) => `(()=>{const out={};for(const s of ${JSON.stringify('__SELS__')}){const e=document.querySelector(s);if(!e){out[s]=null;continue;}const c=getComputedStyle(e);const r=e.getBoundingClientRect();out[s]={bg:c.backgroundColor,color:c.color,border:c.borderColor.slice(0,90),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}}return out})()`.replace('"__SELS__"', JSON.stringify(sels));
  const theme = `(()=>{const r=document.documentElement;return {theme:r.dataset.theme||null,tone:r.dataset.tone||null,storage:localStorage.getItem('p12.appliedTheme'),bodyBg:getComputedStyle(document.body).backgroundColor,bodyText:getComputedStyle(document.body).color}})()`;
  const frameInfo = `(()=>{const t=document.querySelector('.speed-hud')?.textContent||'';const m=document.body.innerText.match(/第\\s*(\\d+)\\s*\\/\\s*(\\d+)\\s*帧/);return {frame:m?Number(m[1]):null,total:m?Number(m[2]):null,hud:t.trim(),loop:document.querySelector('.loop-toggle')?.getAttribute('aria-pressed'),loopTitle:document.querySelector('.loop-toggle')?.title||'',range:document.querySelector('.range-tools .zoom-label')?.textContent||''}})()`;
  async function goFrame(n) { await ev(setInput('.frame-input', n)); await sleep(100); await ev(`(()=>{const i=document.querySelector('.frame-input');i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));i.blur();return true})()`); await sleep(180); return await ev(frameInfo); }
  return { theme, frameInfo, goFrame };
}
async function runMain() {
  log('launch'); launch();
  const ctx = await connect(); log('connected '+ctx.page.url);
  let { ws, send, ev, shot, problems } = ctx;
  results.steps.url = ctx.page.url;
  const hub = await setupHub(ctx);
  try {
    log('// 1. 浅色初始界面'); // 1. 浅色初始界面
    await ev(`window.scrollTo(0,0)`);
    results.steps.initial = await ev(`(()=>{const btn=(s)=>{const b=document.querySelector(s);if(!b)return null;const r=b.getBoundingClientRect();const cs=getComputedStyle(b);return {text:b.textContent.trim(),title:b.title,aria:b.getAttribute('aria-label'),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),display:cs.display,visibility:cs.visibility}};return {theme:${hub.theme},plus:btn('.top-plus'),convert:btn('.top-convert'),exportBtn:btn('.top-export'),loop:btn('.loop-toggle'),rangeTools:btn('.range-tools'),overflowX:document.documentElement.scrollWidth-window.innerWidth,inner:[innerWidth,innerHeight]}})()`);
    await shot('t6-light-editor');
    log('// 2. 顶栏 + 菜单'); // 2. 顶栏 + 菜单
    await ev(`document.querySelector('.top-plus').click()`); await sleep(350);
    results.steps.importMenu = await ev(`(()=>({items:[...document.querySelectorAll('.import-menu button')].map(b=>b.textContent.trim()),rect:(()=>{const r=document.querySelector('.import-menu').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}})()}))()`);
    await shot('t6-light-import-menu');
    await ev(`document.querySelector('.top-plus').click()`); await sleep(250);
    log('// 3. 转 → 独立转码窗口'); // 3. 转 → 独立转码窗口
    await ev(`document.querySelector('.top-convert').click()`);
    let tpage = null;
    for (let i = 0; i < 40; i++) { await sleep(300); try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); tpage = l.find((t) => t.type === 'page' && /transcode=1/.test(t.url)); if (tpage) break; } catch {} }
    results.steps.transcoder = { opened: !!tpage, url: tpage?.url || null, title: tpage?.title || null };
    if (tpage) {
      const tws = new WebSocket(tpage.webSocketDebuggerUrl); await new Promise((r) => tws.addEventListener('open', r, { once: true })); let tseq = 0; const tp = new Map(); tws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && tp.has(m.id)) { const p = tp.get(m.id); tp.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } }); const tsend = (method, params = {}) => new Promise((res, rej) => { const id = ++tseq; tp.set(id, { resolve: res, reject: rej }); tws.send(JSON.stringify({ id, method, params })); });
      await sleep(1800); const { data } = await tsend('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, 't6-light-transcoder.png'), Buffer.from(data, 'base64')); shots.push('t6-light-transcoder');
      results.steps.transcoder.body = (await tsend('Runtime.evaluate', { expression: 'document.body.innerText.slice(0,200)', returnByValue: true })).result?.value;
      tws.close(); await fetch(`http://127.0.0.1:${PORT}/json/close/${tpage.id}`).catch(() => {}); await sleep(500);
    }
    log('// 4. 顶栏主题切换：orbit(浅) → dark（Orbit 深色）→ orbit'); // 4. 顶栏主题切换：orbit(浅) → dark（Orbit 深色）→ orbit
    await ev(`document.querySelector('.theme-toggle').click()`); await sleep(500);
    results.steps.toggleToDark = await ev(hub.theme); await shot('t6-dark-editor');
    await ev(`document.querySelector('.theme-toggle').click()`); await sleep(400); results.steps.toggleBackLight = await ev(hub.theme);
    await ev(`document.querySelector('.theme-toggle').click()`); await sleep(400); results.steps.toggleDarkAgain = await ev(hub.theme);
    log('// 5. 深色 + 顶栏菜单'); // 5. 深色 + 顶栏菜单
    await ev(`document.querySelector('.top-plus').click()`); await sleep(300); await shot('t6-dark-import-menu'); await ev(`document.querySelector('.top-plus').click()`); await sleep(200);
    results.steps.darkEditorStyles = await ev(styleProbe(['.topbar','.top-actions','.top-actions .mini-btn','.theme-toggle','.top-plus','.top-convert','.top-export','.viewer-pane','.viewer-wrap','.inspector','.inspector-tabs','.inspector-tabs button','.timeline-pane','.timeline-tools','.timeline-tools .mini-btn','.track-header','.lane','.transport','.speed-hud','.frame-input','.view-controls','.view-controls button','.import-menu','.import-menu button','.top-center','.project-chip','.workspace-switch','.workspace-switch button']));
    log('// 6. 设置弹窗四主题 + 保存 + 关闭'); // 6. 设置弹窗四主题 + 保存 + 关闭
    await ev(clickText('⚙', '.top-actions button')); await sleep(500);
    const dlgInfo = await ev(`(()=>{const m=document.querySelector('.settings-modal');if(!m)return null;return {tabs:[...m.querySelectorAll('.settings-nav button')].map(b=>b.textContent.trim()),selects:[...m.querySelectorAll('select')].map(s=>({val:s.value,opts:[...s.options].map(o=>o.value)})),text:m.innerText.slice(0,200)}})()`);
    results.steps.settings = { opened: !!dlgInfo, info: dlgInfo, themes: {} };
    if (dlgInfo) {
      await ev(`(()=>{const b=[...document.querySelectorAll('.settings-nav button')][6];if(!b)return false;b.click();return true})()`); await sleep(700);
      results.steps.settings.afterTab = await ev(`(()=>[...document.querySelectorAll('.settings-modal select')].map(s=>({val:s.value,opts:[...s.options].map(o=>o.value)})))()`);
      results.steps.settings.textAfterTab = await ev(`(()=>document.querySelector('.settings-modal')?.innerText.slice(0,260)||'')()`);
      results.steps.settings.styles = await ev(styleProbe(['.settings-modal','.settings-nav','.settings-nav button','.settings-nav button.active','.settings-content','.settings-content select','.settings-content input','.settings-content button','.settings-content .row','.modal-header','.modal-footer']));
      const changeTheme = (t) => `(()=>{const s=[...document.querySelectorAll('.settings-modal select')].find(x=>[...x.options].some(o=>o.value==='dark'));if(!s)return 'no-select';const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(s,${JSON.stringify(t)});s.dispatchEvent(new Event('change',{bubbles:true}));return 'ok'})()`;
      for (const t of ['light', 'maya', 'dark', 'orbit']) {
        results.steps.settings.themes[t] = { set: await ev(changeTheme(t)), after: null }; await sleep(350); results.steps.settings.themes[t].after = await ev(hub.theme);
        if (t === 'dark') await shot('t6-dark-settings');
      }
      await ev(changeTheme('light')); await sleep(350);
      await ev(`document.querySelector('.theme-toggle').click()`); await sleep(450);
      results.steps.settings.toggleFromLight = await ev(hub.theme);
      await ev(changeTheme('dark')); await sleep(350);
      results.steps.settings.saveClicked = await ev(clickText('保存设置', '.settings-modal button')); await sleep(1100);
      results.steps.settings.afterSave = await ev(hub.theme);
      results.steps.settings.modalAfterSave = await ev(`!!document.querySelector('.settings-modal')`);
      if (results.steps.settings.modalAfterSave) { await ev(clickText('关闭', '.settings-modal button')); await sleep(500); }
      results.steps.settings.fileTheme = (() => { try { return JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')).ui?.theme || null; } catch { return null; } })();
      await shot('t6-dark-after-settings');
    }
    log('// 7. 深色：审片 / 四视口 / 导出弹窗'); // 7. 深色：审片 / 四视口 / 导出弹窗
    await ev(clickText('审片', '.workspace-switch button')); await sleep(700); results.steps.review = await ev(`(()=>({reviewDock:!!document.querySelector('.review-dock'),theme:${hub.theme},inspector:!!document.querySelector('.inspector')}))()`); await shot('t6-dark-review'); await ev(clickText('剪辑', '.workspace-switch button')); await sleep(600);
    await ev(`(()=>{const b=[...document.querySelectorAll('.view-controls button')].find(x=>x.textContent.trim()==='4');if(!b)return false;b.click();return true})()`); await sleep(800); results.steps.fourView = await ev(`(()=>({videos:document.querySelectorAll('video').length,canvases:document.querySelectorAll('canvas').length,viewButtons:[...document.querySelectorAll('.view-controls button')].map(b=>b.textContent.trim()+(b.classList.contains('active')?'*':''))}))()`); await shot('t6-dark-fourview');
    await ev(`(()=>{const b=[...document.querySelectorAll('.view-controls button')].find(x=>x.textContent.trim()==='1');if(b)b.click();return !!b})()`); await sleep(600);
    await ev(`document.querySelector('.top-export').click()`); await sleep(700); results.steps.exportDialog = await ev(`(()=>{const m=document.querySelector('.export-modal');return {open:!!m,title:m?.querySelector('.modal-header')?.textContent||''}})()`); await shot('t6-dark-export');
    results.steps.exportStyles = await ev(styleProbe(['.export-modal','.export-modal .modal-header','.export-modal .modal-footer','.export-modal select','.export-modal input','.export-modal button','.export-modal .field','.export-modal .advanced'])); await ev(`(()=>{const m=document.querySelector('.export-modal');const b=m?.querySelector('.icon-close')||[...(m?.querySelectorAll('button')||[])].find(x=>x.textContent.trim()==='关闭'||x.textContent.trim()==='取消');if(b)b.click();return !!b})()`); await sleep(500);
    log('// 8. 轨道 M/S'); // 8. 轨道 M/S
    const trackInfo = `(()=>[...document.querySelectorAll('.track-header')].map(h=>{const r=h.getBoundingClientRect();const btns=[...h.querySelectorAll('.solo-btn,.mute-btn')].map(b=>{const br=b.getBoundingClientRect();const cs=getComputedStyle(b);return {cls:b.className,text:b.textContent.trim(),title:b.title,aria:b.getAttribute('aria-pressed'),display:cs.display,vis:cs.visibility,w:Math.round(br.width),h:Math.round(br.height),x:Math.round(br.x),y:Math.round(br.y)}});return {id:h.dataset.trackId,cls:h.className,name:h.querySelector('.track-name')?.textContent||'',rect:{x:Math.round(r.x),w:Math.round(r.width)},btns}}))()`;
    const laneInfo = `(()=>[...document.querySelectorAll('.lane')].map(l=>({cls:l.className,muted:l.classList.contains('muted')})))()`;
    results.steps.tracksBefore = await ev(trackInfo);
    results.steps.clickVideoMute = await ev(`(()=>{const h=document.querySelector('.track-header[data-track-id="tv1"] .mute-btn');if(!h)return false;h.click();return true})()`); await sleep(400);
    results.steps.afterVideoMute = { headers: await ev(trackInfo), lanes: await ev(laneInfo) }; await shot('t6-dark-video-muted');
    results.steps.undoMute = await ev(`(()=>{const b=document.querySelector('.timeline-undo');if(!b||b.disabled)return 'disabled';b.click();return 'clicked'})()`); await sleep(500);
    results.steps.afterUndo = { headers: (await ev(trackInfo)).map(h=>({id:h.id,btns:h.btns.map(b=>b.cls+':'+b.aria)})), lanes: await ev(laneInfo) };
    await ev(`document.querySelector('.track-header[data-track-id="ta1"] .mute-btn').click()`); await sleep(250); await ev(`document.querySelector('.track-header[data-track-id="ta1"] .solo-btn').click()`); await sleep(400);
    results.steps.afterAudioMS = { headers: (await ev(trackInfo)).map(h=>h.btns.map(b=>b.cls+':'+b.aria)), lanes: await ev(laneInfo) }; await shot('t6-dark-audio-ms');
    await ev(`document.querySelector('.track-header[data-track-id="ta1"] .solo-btn').click()`); await sleep(150); await ev(`document.querySelector('.track-header[data-track-id="ta1"] .mute-btn').click()`); await sleep(400); results.steps.restoredLanes = await ev(laneInfo);
    log('// 9. 循环：导出范围 20..40（显示 21–40 帧）'); // 9. 循环：导出范围 20..40（显示 21–40 帧）
    let f = await hub.goFrame(20); await ev(clickText('入点', '.range-tools button')); await sleep(300); f = await hub.goFrame(39); await ev(clickText('出点', '.range-tools button')); await sleep(350); results.steps.rangeSet = await ev(hub.frameInfo);
    await ev(`document.querySelector('.loop-toggle').click()`); await sleep(200); await hub.goFrame(100);
    results.steps.loopRangeBefore = await ev(hub.frameInfo);
    await ev(`document.querySelector('.play-btn').click()`); await sleep(150);
    const samplesF = []; for (let i = 0; i < 11; i++) { await sleep(230); samplesF.push(await ev(hub.frameInfo)); }
    results.steps.loopRangeForward = samplesF; await shot('t6-dark-loop');
    await ev(`(()=>{const b=document.querySelector('.play-btn');if(b?.textContent.includes('❚'))b.click();return true})()`); await sleep(250);
    log('// 10. 循环 + 倒放，从范围外开始'); // 10. 循环 + 倒放，从范围外开始
    await hub.goFrame(100); await sleep(150);
    await ev(`(()=>{const b=[...document.querySelectorAll('.play-group button')].find(x=>(x.title||'').startsWith('倒放'));if(!b)return false;b.click();return true})()`); await sleep(150);
    const samplesR = []; for (let i = 0; i < 8; i++) { await sleep(240); samplesR.push(await ev(hub.frameInfo)); }
    results.steps.loopRangeReverse = samplesR;
    await ev(`(()=>{const b=document.querySelector('.play-btn');if(b?.textContent.includes('❚'))b.click();return true})()`); await sleep(250);
    log('// 11. 关闭循环：整条时间线播到尾部停下'); // 11. 关闭循环：整条时间线播到尾部停下
    await ev(`document.querySelector('.loop-toggle').click()`); await sleep(150); await ev(clickText('清除', '.range-tools button')); await sleep(200);
    await hub.goFrame(114); await ev(`document.querySelector('.play-btn').click()`); await sleep(1100); results.steps.noLoopEnd = await ev(hub.frameInfo);
    await ev(`(()=>{const b=document.querySelector('.play-btn');if(b?.textContent.includes('❚'))b.click();return true})()`); await sleep(200);
    log('// 12. 整条时间线循环：尾部绕回头部且仍在播放'); // 12. 整条时间线循环：尾部绕回头部且仍在播放
    await hub.goFrame(114); await ev(`document.querySelector('.loop-toggle').click()`); await sleep(200); await ev(`document.querySelector('.play-btn').click()`); await sleep(150);
    const samplesAll = []; for (let i = 0; i < 8; i++) { await sleep(240); samplesAll.push(await ev(hub.frameInfo)); }
    results.steps.loopWholeTimeline = samplesAll;
    await ev(`(()=>{const b=document.querySelector('.play-btn');if(b?.textContent.includes('❚'))b.click();return true})()`); await sleep(200);
    await ev(`document.querySelector('.loop-toggle').click()`); await sleep(150);
    // 13. 队列从 2× 倒放进入：应从第一段正向 1× 播放
    await ev(`(()=>{const s=document.querySelector('.speed-select');if(!s)return false;const set=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;set.call(s,'2');s.dispatchEvent(new Event('change',{bubbles:true}));return s.value})()`); await sleep(250);
    await ev(`(()=>{const b=[...document.querySelectorAll('.play-group button')].find(x=>(x.title||'').startsWith('倒放'));if(b)b.click();return !!b})()`); await sleep(200);
    results.steps.beforeQueue = await ev(hub.frameInfo);
    await ev("(()=>{const b=[...document.querySelectorAll('.top-actions button')].find(x=>(x.title||'').includes('素材库与待播'));if(!b)return false;b.click();return true})()"); await sleep(500);
    await ev(clickText('待播序列', '.queue-tabs button')); await sleep(350);
    results.steps.queueOpened = await ev(`(()=>{const m=document.querySelector('.queue-modal');if(!m)return null;return {items:[...m.querySelectorAll('.queue-name')].map(x=>x.textContent.trim())}})()`);
    results.steps.queuePlayClicked = await ev(clickText('从第一段播放', '.queue-modal button')); await sleep(420);
    results.steps.queueAfterPlay = await ev(hub.frameInfo);
    await sleep(420);
    results.steps.queueAfterPlay2 = await ev(hub.frameInfo);
    await ev(`(()=>{const b=document.querySelector('.play-btn');if(b?.textContent.includes('❚'))b.click();return true})()`); await sleep(200);
    results.steps.mainProblems = problems.slice();
  } catch (err) { results.steps.mainError = String(err?.stack || err); results.steps.mainProblems = problems.slice(); }
  try { await send('Browser.close'); } catch {}
  await sleep(1600); try { if (child && !child.killed) child.kill(); } catch {}
  await sleep(600);
}
async function runRestart() {
  log('restart launch'); launch();
  const ctx = await connect(); log('restart connected'); const { ws, send, ev, shot, problems } = ctx;
  try {
    await sleep(1400);
    const r = { persistedTheme: await ev(`(()=>{const r=document.documentElement;return {theme:r.dataset.theme,tone:r.dataset.tone||null,storage:localStorage.getItem('p12.appliedTheme')}})()`), firstFrameAttrs: null };
    try { r.settingsTheme = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')).ui?.theme || null; } catch {}
    results.steps.restart = r; await shot('t6-dark-restart');
    await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 640, deviceScaleFactor: 1, mobile: false }); await sleep(700);
    results.steps.layout1000Dark = await ev(`(()=>{const vis=(s)=>{const b=document.querySelector(s);if(!b)return null;const r=b.getBoundingClientRect();return {x:Math.round(r.x),right:Math.round(r.right),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),display:getComputedStyle(b).display}};return {inner:[innerWidth,innerHeight],docW:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth,plus:vis('.top-plus'),convert:vis('.top-convert'),exportBtn:vis('.top-export'),range:vis('.range-tools'),timelineTools:vis('.timeline-tools'),timelinePane:vis('.timeline-pane'),viewerPane:vis('.viewer-pane'),inspector:vis('.inspector'),trackHeaders:[...document.querySelectorAll('.track-header')].map(h=>({w:Math.round(h.getBoundingClientRect().width),btns:[...h.querySelectorAll('.mute-btn,.solo-btn')].map(b=>{const r=b.getBoundingClientRect();return {t:b.textContent.trim(),x:Math.round(r.x),w:Math.round(r.width),vis:getComputedStyle(b).display}})}))}})()`);
    await shot('t6-dark-1000x640');
    await ev(`document.querySelector('.theme-toggle').click()`); await sleep(500); results.steps.afterRestartToggle = await ev(`(()=>{const r=document.documentElement;return {theme:r.dataset.theme,tone:r.dataset.tone||null}})()`);
    results.steps.layout1000Light = await ev(`(()=>({inner:[innerWidth,innerHeight],docW:document.documentElement.scrollWidth,over:document.documentElement.scrollWidth-window.innerWidth,plus:(()=>{const r=document.querySelector('.top-plus').getBoundingClientRect();return {x:Math.round(r.x),right:Math.round(r.right)}})(),range:(()=>{const r=document.querySelector('.range-tools').getBoundingClientRect();return {x:Math.round(r.x),right:Math.round(r.right),y:Math.round(r.y)}})()}))()`);
    await shot('t6-light-1000x640');
    await send('Emulation.clearDeviceMetricsOverride'); await sleep(300);
    await ev(`document.querySelector('.theme-toggle').click()`); await sleep(400); results.steps.finalTheme = await ev(`(()=>{const r=document.documentElement;return {theme:r.dataset.theme,tone:r.dataset.tone||null}})()`);
    results.steps.restartProblems = problems.slice();
  } catch (err) { results.steps.restartError = String(err?.stack || err); results.steps.restartProblems = problems.slice(); }
  try { await send('Browser.close'); } catch {}
  await sleep(1200); try { if (child && !child.killed) child.kill(); } catch {}
}
try { log('runMain begin'); await runMain(); log('runMain done'); await runRestart(); log('runRestart done'); } catch (err) { results.fatal = String(err?.stack || err); try { if (child) child.kill(); } catch {} }
fs.writeFileSync(path.join(OUT, 't6-verify-result.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));