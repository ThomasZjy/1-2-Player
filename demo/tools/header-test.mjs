import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9355, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const src = { id: 's1', type: 'video', name: 'A', path: join(ROOT, 'testdata/sample.mp4'), url: `file:///${ROOT}/testdata/sample.mp4`, proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, width: 640, height: 360, fps: 24, duration: 2, durationFrames: 48, alignment: 'automatic' };
const clip = (id, start) => ({ ...cb, id, name: id, type: 'video', sourceId: 's1', start, duration: 40, inFrame: 0, outFrame: 40 });
const project = { version: 1, name: '头部自测', width: 1920, height: 1080, fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }], sources: [src], tracks: [
  { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clip('c1', 0)] },
  { id: 't2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [clip('c2', 100)] },
  { id: 't3', type: 'video', name: '视频 3', muted: false, volume: 100, clips: [clip('c3', 300)] },
] };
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
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(600);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(400);})()`);
// zoom in via ctrl wheel so content overflows
const ruler = await ev(`(()=>{const r=document.querySelector('.ruler').getBoundingClientRect();return {x:r.x+300,y:r.y+10};})()`);
for (let i = 0; i < 12; i++) await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: ruler.x, y: ruler.y, deltaX: 0, deltaY: -120, modifiers: 2 });
await sleep(300);
const nav = await ev(`(()=>{const n=document.querySelector('.timeline-nav').getBoundingClientRect();const t=document.querySelector('.timeline-nav-thumb').getBoundingClientRect();return {x:t.x+t.width/2,y:t.y+t.height/2,navRight:n.right};})()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: nav.x, y: nav.y, button: 'left', buttons: 1, clickCount: 1 });
const samples = [];
for (let i = 1; i <= 16; i++) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: nav.x + i * 18, y: nav.y, button: 'left', buttons: 1 });
  const s = await ev(`(()=>{const h=document.querySelector('.track-headers').getBoundingClientRect();const sc=document.querySelector('.timeline-scroll');return {hl:Math.round(h.left),hw:Math.round(h.width),scroll:Math.round(sc.scrollLeft)};})()`);
  samples.push(s); await sleep(20);
}
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: nav.x + 16 * 18, y: nav.y, button: 'left', buttons: 0, clickCount: 1 });
await sleep(300);
const after = await ev(`(()=>{const h=document.querySelector('.track-headers').getBoundingClientRect();const t=document.querySelector('.timeline-nav-thumb').getBoundingClientRect();const n=document.querySelector('.timeline-nav').getBoundingClientRect();return {hl:Math.round(h.left),hw:Math.round(h.width),tl:Math.round(t.left),tr:Math.round(t.right),nr:Math.round(n.right),scroll:Math.round(document.querySelector('.timeline-scroll').scrollLeft)};})()`);
const labels = await ev(`[...document.querySelectorAll('.ruler')].map(r=>({w:Math.round(r.getBoundingClientRect().width),l:Math.round(r.getBoundingClientRect().left),n:r.querySelectorAll('span').length,first:[...r.querySelectorAll('span')].slice(0,4).map(e=>e.textContent)}))`);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/header-nav.png'), Buffer.from(r.data, 'base64')));
console.log(JSON.stringify({ samples, after, labels, problems }, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {} process.exit(0);
