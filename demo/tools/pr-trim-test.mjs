import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/'); const PORT = Number(process.env.PT_PORT || 9520); const EXE = process.env.PT_EXE || join(ROOT, 'runtime/playbacktool.exe'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache'); mkdirSync(cacheDir, { recursive: true });
const img = 'D:/dsh-bin/playbacktool/testdata/png/alpha.png';
const size = statSync('testdata/png/alpha.png').size;
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const align = { left: 0, top: 0, right: 0, bottom: 0 };
const sources = [1,2,3].map((n) => ({ id: `s${n}`, type: 'images', name: `layer${n}`, prefix: '', fps: '24', fpsValue: 24, width: 1280, height: 720, defaultHold: 3676, alignment: 'automatic', crop: align, assets: [{ id: `a${n}`, frameNumber: 1, name: 'alpha.png', ext: 'png', path: 'D:/dsh-bin/playbacktool/testdata/png/alpha.png', url: 'file:///D:/dsh-bin/playbacktool/testdata/png/alpha.png', thumbUrl: 'file:///D:/dsh-bin/playbacktool/testdata/png/alpha.png', width: 1280, height: 720, size }], missingFrames: [], missingCount: 0 }));
const project = { version: 1, name: 'PR/裁剪自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }], sources, tracks: [
  { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'c1', name: 'long-A', type: 'images', sourceId: 's1', start: 10, duration: 3666, inFrame: 1, outFrame: 1, holds: { a1: 3666 } }] },
  { id: 't2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [{ ...cb, id: 'c2', name: 'long-B', type: 'images', sourceId: 's2', start: 0, duration: 3676, inFrame: 1, outFrame: 1, holds: { a2: 3676 } }] },
  { id: 't3', type: 'video', name: '视频 3', muted: false, volume: 100, clips: [{ ...cb, id: 'c3', name: 'long-C', type: 'images', sourceId: 's3', start: 0, duration: 3676, inFrame: 1, outFrame: 1, holds: { a3: 3676 } }] },
] };
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(EXE, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null; for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const mouse = (type, x, y, buttons = 0, modifiers = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1, modifiers });
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(900);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>/展开时间线|Show timeline/.test(x.textContent));t?.click();await sleep(600);})()`);
const out = { clips: await ev(`document.querySelectorAll('.timeline-clip').length`) };
const clipState = () => ev(`(()=>{const c=document.querySelector('[data-clip-id="c1"]');const r=c.getBoundingClientRect();return {left:r.left,right:r.right,w:r.width,label:c.textContent.slice(0,40)};})()`);
out.before = await clipState();
// 选中并拖左边缘
const h = await ev(`(()=>{const c=document.querySelector('[data-clip-id="c1"]');const h=c.querySelector('.trim-handle.left');const r=h.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
await mouse('mousePressed', h.x, h.y, 1); await sleep(80);
for (let i=1;i<=12;i++){ await mouse('mouseMoved', h.x-100*i/12, h.y, 1); await sleep(30); }
await mouse('mouseReleased', h.x-100, h.y, 0); await sleep(600);
out.afterLeftDrag = await clipState();
// 继续向左拖，应被 0 夹住且右端不再增长
await mouse('mousePressed', h.x-100, h.y, 1); await sleep(80);
for (let i=1;i<=12;i++){ await mouse('mouseMoved', h.x-100-160*i/12, h.y, 1); await sleep(30); }
await mouse('mouseReleased', h.x-260, h.y, 0); await sleep(600);
out.afterOverDrag = await clipState();
// 回到视口右端，滚轮缩小，检查序列尾是否仍可见
const geo = await ev(`(()=>{const sc=document.querySelector('.timeline-scroll');sc.scrollLeft=sc.scrollWidth;const r=sc.getBoundingClientRect();return {x:r.right-30,y:r.top+80};})()`); await sleep(500);
for (let i=0;i<28;i++){ await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:geo.x,y:geo.y,deltaX:0,deltaY:120,modifiers:2}); await sleep(120); }
out.afterZoomOut = await ev(`(()=>{const sc=document.querySelector('.timeline-scroll');const z=(()=>{const m=[...document.querySelectorAll('.timeline-tools *')].map(e=>e.textContent||'').join(' ').match(/缩放\\s*([\\d.]+)/);return m?Number(m[1]):null;})();const lane=sc.clientWidth-180;const end=(sc.scrollLeft+lane)/Math.max(0.002,z||1);const lastX=180+3676*(z||1)-sc.scrollLeft;return {scrollLeft:sc.scrollLeft,max:sc.scrollWidth-sc.clientWidth,clientWidth:sc.clientWidth,zoom:z,visibleEnd:end,lastX};})()`);
out.labels = await ev(`(()=>[...document.querySelectorAll('.nav-bound,.nav-range-label')].map(e=>e.textContent.trim()))()`);
await ev(`(()=>{const sc=document.querySelector('.timeline-scroll');sc.scrollLeft=0;return true;})()`); await sleep(200);
const zc = await ev(`(()=>{const r=document.querySelector('.timeline-scroll').getBoundingClientRect();return {x:r.left+r.width*0.6,y:r.top+80};})()`);
for (let i=0;i<10;i++){ await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:zc.x,y:zc.y,deltaX:0,deltaY:-120,modifiers:2}); await sleep(140); }
out.zoomIn = await ev(`(()=>{const sc=document.querySelector('.timeline-scroll');const m=[...document.querySelectorAll('.timeline-tools *')].map(e=>e.textContent||'').join(' ').match(/缩放\s*([\d.]+)/);return {zoom:m?m[1]:null,scrollLeft:sc.scrollLeft,max:sc.scrollWidth-sc.clientWidth,labels:[...document.querySelectorAll('.nav-bound,.nav-range-label')].map(e=>e.textContent.trim())};})()`);
await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/pr-maya-zoom.png'),Buffer.from(r.data,'base64')));
const hr = await ev(`(()=>{const h=document.querySelector('.timeline-nav-handle.right');const r=h.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
await mouse('mousePressed', hr.x, hr.y, 1); await sleep(80);
for (let i=1;i<=10;i++){ await mouse('mouseMoved', hr.x-240*i/10, hr.y, 1); await sleep(30); }
await mouse('mouseReleased', hr.x-240, hr.y, 0); await sleep(600);
out.afterHandleLeft = await ev(`(()=>[...document.querySelectorAll('.nav-bound,.nav-range-label')].map(e=>e.textContent.trim()))()`);
const hr2 = await ev(`(()=>{const h=document.querySelector('.timeline-nav-handle.right');const r=h.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
await mouse('mousePressed', hr2.x, hr2.y, 1); await sleep(80);
for (let i=1;i<=10;i++){ await mouse('mouseMoved', hr2.x+360*i/10, hr2.y, 1); await sleep(30); }
await mouse('mouseReleased', hr2.x+360, hr2.y, 0); await sleep(600);
out.afterHandleRight = await ev(`(()=>[...document.querySelectorAll('.nav-bound,.nav-range-label')].map(e=>e.textContent.trim()))()`);
const gr = await ev(`(()=>{const sc=document.querySelector('.timeline-scroll');sc.scrollLeft=sc.scrollWidth;const r=sc.getBoundingClientRect();return {x:r.right-30,y:r.top+80};})()`); await sleep(300);
for (let i=0;i<30;i++){ await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:gr.x,y:gr.y,deltaX:0,deltaY:120,modifiers:2}); await sleep(110); }
out.finalTail = await ev(`(()=>{const sc=document.querySelector('.timeline-scroll');const z=(()=>{const m=[...document.querySelectorAll('.timeline-nav,.timeline-tools')].map(e=>e.textContent||'').join(' ').match(/缩放\s*([\d.]+)/);return m?Number(m[1]):8;})();return {scrollLeft:sc.scrollLeft,max:sc.scrollWidth-sc.clientWidth,lastX:180+3676*z-sc.scrollLeft,labels:[...document.querySelectorAll('.nav-bound,.nav-range-label')].map(e=>e.textContent.trim())};})()`);
await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/pr-maya-final.png'),Buffer.from(r.data,'base64')));
out.problems = problems;
await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/pr-maya.png'),Buffer.from(r.data,'base64')));
console.log(JSON.stringify(out,null,2)); ws.close(); try{process.kill(-child.pid);}catch{}
setTimeout(()=>process.exit(0),500);
