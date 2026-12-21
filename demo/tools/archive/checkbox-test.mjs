import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9371, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const files = ['shot-10_0001_v2.png','shot-10_0002_v2.png','shot-10_0003_v2.png','shot-10_0004_v2.png','shot-10_0005_v2.png'];
const assets = files.map((name, i) => { const f = join(ROOT, 'testdata/custom', name); const u = `file:///${f}`; return { id: `a${i+1}`, frameNumber: i+1, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 1920, height: 1080, size: statSync(f).size }; });
const holds = Object.fromEntries(assets.map(a => [a.id, 2]));
const project = {
  version: 1, name: '勾选自测', width: 1920, height: 1080, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [{ id: 'src-img', type: 'images', name: 'shot', prefix: 'shot-10_', fps: '24', fpsValue: 24, width: 1920, height: 1080, defaultHold: 2, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }],
  tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-img', name: 'shot', type: 'images', sourceId: 'src-img', start: 0, duration: 10, inFrame: 1, outFrame: 5, holds }] }],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? undefined : 1 });
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(700);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(500);})()`);
const out = { recovered: await ev(`document.querySelectorAll('.timeline-clip').length`) };
try {
  out.inspectorBtnTitles = await ev(`[...document.querySelectorAll('button')].filter(b=>b.title).map(b=>b.title).slice(0,40)`);
  await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&x.title.includes('检查器'));b?.click();return true;})()`); await sleep(500);
  out.inspectorAfterToggle = await ev(`(()=>{const e=document.querySelector('.inspector');return e?{w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height}:null})()`);
  const c = await ev(`(()=>{const c=document.querySelector('.timeline-clip');const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await mouse('mouseMoved', c.x, c.y, 0);
  await mouse('mousePressed', c.x, c.y, 1); await sleep(80); await mouse('mouseReleased', c.x, c.y, 0); await sleep(500);
  out.selectedClips = await ev(`document.querySelectorAll('.timeline-clip.selected').length`);
  out.selectedClass = await ev(`document.querySelector('.timeline-clip')?.className`);
  out.inspectorDump = await ev(`document.querySelector('.inspector')?.innerText.slice(0,300) || 'NO_INSPECTOR'`);
  out.tabs = await ev(`[...document.querySelectorAll('.inspector-tabs button')].map(b=>b.textContent.trim())`);
  out.tabActive = await ev(`document.querySelector('.inspector-tabs button.active')?.textContent.trim()`);
  out.rows = await ev(`document.querySelectorAll('.hold-row').length`);
  out.openInspector = out.rows > 0;
  if (out.rows) {
    await ev(`(()=>{const h=document.querySelector('.hold-editor');h.scrollIntoView({block:'center'});return true;})()`); await sleep(200);
    const clickCheck = async (i) => ev(`(()=>{const r=document.querySelectorAll('.hold-row')[${i}];r.querySelector('.hold-check').click();return [...document.querySelectorAll('.hold-row')].map(x=>x.classList.contains('selected'));})()`);
    await clickCheck(0); await clickCheck(1); await sleep(150);
    out.afterChecks = await ev(`[...document.querySelectorAll('.hold-row')].map(x=>x.classList.contains('selected'))`);
    await ev(`(()=>{const r=document.querySelectorAll('.hold-row')[3];r.dispatchEvent(new MouseEvent('click',{bubbles:true}));return true;})()`); await sleep(150);
    out.afterPlainRow4 = await ev(`({sel:[...document.querySelectorAll('.hold-row')].map(x=>x.classList.contains('selected')),act:[...document.querySelectorAll('.hold-row')].findIndex(x=>x.classList.contains('active'))})`);
    await ev(`(()=>{const r=document.querySelectorAll('.hold-row')[4];r.dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}));return true;})()`); await sleep(150);
    out.afterShiftRow5 = await ev(`[...document.querySelectorAll('.hold-row')].map(x=>x.classList.contains('selected'))`);
    await ev(`(()=>{const r=document.querySelectorAll('.hold-row')[0];r.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}));return true;})()`); await sleep(150);
    out.afterCtrlRow1 = await ev(`[...document.querySelectorAll('.hold-row')].map(x=>x.classList.contains('selected'))`);
    await ev(`(()=>{const i=document.querySelector('.hold-bulk input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'5');i.dispatchEvent(new Event('input',{bubbles:true}));const b=[...document.querySelectorAll('.hold-bulk button')].find(x=>x.textContent.includes('全部设为'));b.click();return true;})()`); await sleep(400);
    out.holdsAfter = await ev(`[...document.querySelectorAll('.hold-row')].map(r=>{const i=r.querySelector('input[type=number]');return i?Number(i.value):null})`);
    out.bulkText = await ev(`document.querySelector('.hold-bulk')?.innerText`);
    await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/checkbox.png'), Buffer.from(r.data, 'base64')));
  }
  out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
