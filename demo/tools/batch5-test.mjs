import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9351, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const vclip = (id, name, sid, start, dur = 40) => ({ ...cb, id, name, type: 'video', sourceId: sid, start, duration: dur, inFrame: 0, outFrame: dur });
const src = (id, name, file) => ({ id, type: 'video', name, path: join(ROOT, 'testdata', file), url: `file:///${ROOT}/testdata/${file}`, proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, width: 640, height: 360, fps: 24, duration: 2, durationFrames: 48, alignment: 'automatic' });
const imgDir = join(ROOT, 'testdata/custom');
const assets = [];
for (let i = 1; i <= 5; i++) {
  const file = join(imgDir, `shot-10_000${i}_v2.png`);
  const url = `file:///${file.replace(/\\/g, '/')}`;
  assets.push({ id: `a${i}`, frameNumber: i, name: `shot-10_000${i}_v2.png`, path: file, url, thumbUrl: url, width: 1920, height: 1080, size: statSync(file).size });
}
const project = {
  version: 1, name: '批次五自测', width: 1920, height: 1080, fpsValue: 24, currentFrame: 10,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [src('src-a', 'A', 'sample.mp4'), src('src-b', 'B', 'av.mp4'), src('src-c', 'C', 'sample.mp4'),
    { id: 'src-img', type: 'images', name: 'C106', prefix: 'C106', fps: '24', fpsValue: 24, width: 1920, height: 1080, defaultHold: 2, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }],
  tracks: [
    { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [vclip('clip-a', 'A', 'src-a', 0)] },
    { id: 't2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [vclip('clip-b', 'B', 'src-b', 0)] },
    { id: 't3', type: 'video', name: '视频 3', muted: false, volume: 100, clips: [vclip('clip-c', 'C', 'src-c', 0)] },
    { id: 't4', type: 'video', name: '图片层', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-img', name: 'C106', type: 'images', sourceId: 'src-img', start: 120, duration: 10, inFrame: 1, outFrame: 5, holds: { a1: 2, a2: 2, a3: 2, a4: 2, a5: 2 } }] },
  ],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? undefined : 1 });
await send('Runtime.enable'); await sleep(2500);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(500);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(500);})()`);
const out = {};
out.tracks0 = await ev(`document.querySelectorAll('.lane').length`);
// ---- 刻度 ----
const ruler = await ev(`(()=>{const r=document.querySelector('.ruler').getBoundingClientRect();return {x:r.x+300,y:r.y+10};})()`);
for (let i = 0; i < 40; i++) await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: ruler.x, y: ruler.y, deltaX: 0, deltaY: -120, modifiers: 2 });
await sleep(400);
out.zoom = await ev(`document.querySelector('.zoom-label')?.textContent`);
out.rulerAtMax = await ev(`[...document.querySelectorAll('.ruler span')].slice(0,5).map(e=>e.textContent)`);
out.rulerSpans = await ev(`document.querySelectorAll('.ruler span').length`);
out.rulerMinor = await ev(`document.querySelectorAll('.ruler .ruler-minor').length`);
// 滚动到中段后再看刻度
await ev(`(()=>{const s=document.querySelector('.timeline-scroll');s.scrollLeft=120*40;return s.scrollLeft;})()`); await sleep(300);
out.rulerScrolled = await ev(`[...document.querySelectorAll('.ruler span')].slice(0,5).map(e=>e.textContent)`);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/ruler-max.png'), Buffer.from(r.data, 'base64')));
await ev(`(()=>{document.querySelector('.timeline-scroll').scrollLeft=0;})()`);
for (let i = 0; i < 60; i++) await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: ruler.x, y: ruler.y, deltaX: 0, deltaY: 120, modifiers: 2 });
await sleep(300);
// ---- 单片段幽灵 ----
const rectA = await ev(`(()=>{const r=document.querySelector('[data-clip-id="clip-a"]').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
await mouse('mousePressed', rectA.x + 30, rectA.y + 10, 1);
await mouse('mouseMoved', rectA.x + 70, rectA.y + 12, 1);
await sleep(200);
out.ghostSingle = await ev(`document.querySelectorAll('.drag-ghost').length`);
out.ghostSingleLeft = await ev(`Math.round(document.querySelector('.drag-ghost')?.getBoundingClientRect().x || -1)`);
await mouse('mouseReleased', rectA.x + 70, rectA.y + 12, 0); await sleep(300);
out.startAfterSingle = await ev(`[...document.querySelectorAll('.timeline-clip')].find(e=>e.dataset.clipId==='clip-a').style.left`);
// ---- 跨轨插入：把 A 拖到视频2（B 占 0-40 帧）----
const rectB = await ev(`(()=>{const r=document.querySelector('[data-clip-id="clip-b"]').getBoundingClientRect();return {x:r.x,y:r.y};})()`);
const a2 = await ev(`(()=>{const r=document.querySelector('[data-clip-id="clip-a"]').getBoundingClientRect();return {x:r.x,y:r.y};})()`);
await mouse('mousePressed', a2.x + 25, a2.y + 10, 1);
await mouse('mouseMoved', rectB.x + 80, rectB.y + 10, 1);
await sleep(200);
out.ghostCrossTop = await ev(`Math.round(document.querySelector('.drag-ghost')?.getBoundingClientRect().y || -1)`);
await mouse('mouseReleased', rectB.x + 80, rectB.y + 10, 0); await sleep(400);
out.afterCross = await ev(`(()=>{const rows=[...document.querySelectorAll('.lane')];return rows.map(r=>[...r.querySelectorAll('.timeline-clip')].map(c=>c.dataset.clipId+':'+c.style.left));})()`);
// ---- 新建轨道：把 C 拖到所有轨道下方 ----
const rectC = await ev(`(()=>{const r=document.querySelector('[data-clip-id="clip-c"]').getBoundingClientRect();return {x:r.x,y:r.y};})()`);
const lastLane = await ev(`(()=>{const l=[...document.querySelectorAll('.lane')];const r=l[l.length-1].getBoundingClientRect();return {x:r.x,y:r.bottom};})()`);
await mouse('mousePressed', rectC.x + 25, rectC.y + 10, 1);
await mouse('mouseMoved', rectC.x + 90, lastLane.y + 30, 1);
await sleep(250);
out.dropZoneActive = await ev(`!!document.querySelector('.drop-zone.active')`);
out.ghostBottom = await ev(`document.querySelectorAll('.drag-ghost').length`);
await mouse('mouseReleased', rectC.x + 90, lastLane.y + 30, 0); await sleep(500);
out.tracksAfterNew = await ev(`[...document.querySelectorAll('.track-name')].map(e=>e.textContent)`);
out.lanesAfterNew = await ev(`document.querySelectorAll('.lane').length`);
// ---- 多视口 + 手选下拉 ----
await ev(`(()=>{[...document.querySelectorAll('.view-controls button')].find(b=>b.textContent.trim()==='4')?.click();})()`); await sleep(500);
out.viewportSelects = await ev(`document.querySelectorAll('.viewport-select').length`);
out.selectOptions = await ev(`document.querySelector('.viewport-select')?.options.length`);
await ev(`(()=>{const s=document.querySelector('.viewport-select');s.value='clip-b';s.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(300);
out.selectedViewport = await ev(`document.querySelector('.viewport-select')?.value`);
// ---- 帧表勾选框 ----
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));const c=[...document.querySelectorAll('.timeline-clip')].find(e=>e.dataset.clipId==='clip-img');const r=c.getBoundingClientRect();c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:r.x+10,clientY:r.y+8,pointerId:1,button:0}));c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:r.x+10,clientY:r.y+8,pointerId:1}));await sleep(250);[...document.querySelectorAll('.inspector-tabs button')].find(b=>b.textContent.includes('片段'))?.click();await sleep(400);})()`);
out.holdChecks = await ev(`document.querySelectorAll('.hold-check').length`);
await ev(`(()=>{const rows=[...document.querySelectorAll('.hold-row')];const box=rows[1].querySelector('.hold-check');box.click();})()`); await sleep(200);
out.selectedRowsAfterCheck = await ev(`document.querySelectorAll('.hold-row.selected').length`);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/batch5.png'), Buffer.from(r.data, 'base64')));
console.log(JSON.stringify({ out, problems }, null, 2));
try { child.kill(); } catch {}
ws.close(); process.exit(0);
