import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9353, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const file = join(ROOT, 'testdata/custom/shot-10_0001_v2.png');
const url = `file:///${file}`;
const asset = { id: 'a1', frameNumber: 1, name: 'shot-10_0001_v2.png', ext: 'png', path: file, url, thumbUrl: url, width: 1920, height: 1080, size: statSync(file).size };
const project = {
  version: 1, name: '单图自测', width: 1920, height: 1080, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [{ id: 'src-img', type: 'images', name: 'shot-10_0001_v2.png', prefix: '', fps: '24', fpsValue: 24, width: 1920, height: 1080, defaultHold: 48, alignment: 'automatic', assets: [asset], missingFrames: [], missingCount: 0 }],
  tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-single', name: 'shot-10_0001_v2.png', type: 'images', sourceId: 'src-img', start: 0, duration: 48, inFrame: 1, outFrame: 1, holds: { a1: 48 } }] }],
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
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(600);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(500);})()`);
const out = {};
try {
out.recovered = await ev(`document.querySelectorAll('.timeline-clip').length`);
out.buttons = await ev(`[...document.querySelectorAll('button')].map(b=>b.textContent.trim()).slice(0,30)`);
out.bodyHead = await ev(`document.body.innerText.slice(0,160)`);
out.notify = await ev(`[...document.querySelectorAll('.toast,.notice,.banner')].map(e=>e.textContent.trim()).slice(0,5)`);
out.durationBefore = await ev(`(()=>{const c=document.querySelector('.timeline-clip');return c&&c.style.width;})()`);
out.paneAfterRestore = await ev(`!!document.querySelector('.timeline-pane')`);
out.playBtns = await ev(`[...document.querySelectorAll('.play-btn')].map(b=>({t:b.textContent.trim(),r:b.getBoundingClientRect().toJSON(),vis:!!b.offsetParent}))`);
out.urlNow = await ev(`location.href`);
if (!out.recovered) { console.log(JSON.stringify(out, null, 2)); process.exit(0); }
// trim right edge +80px first
const h = await ev(`(()=>{const c=document.querySelector('.timeline-clip');const r=c.querySelector('.trim-handle.right').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
await mouse('mousePressed', h.x, h.y, 1);
await mouse('mouseMoved', h.x + 80, h.y, 1);
await sleep(150);
await mouse('mouseReleased', h.x + 80, h.y, 0); await sleep(500);
out.durationAfterTrim = await ev(`(()=>{const c=document.querySelector('.timeline-clip');return c&&c.style.width;})()`);
// play 1.2s via Space key and check frame + canvas
out.playFrameStart = await ev(`document.querySelector('.frame-input')?.value`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await sleep(1200);
out.playFrameAfter = await ev(`document.querySelector('.frame-input')?.value`);
out.cells = await ev(`document.querySelectorAll('.viewport-cell').length`);
out.canvasPixel = await ev(`(()=>{const c=document.querySelector('.viewport-cell canvas');if(!c) return null;const g=c.getContext('2d');const d=g.getImageData(c.width/2|0,c.height/2|0,1,1).data;return [...d];})()`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await sleep(300);
await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/single-image.png'), Buffer.from(r.data, 'base64')));
out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
process.exit(0);
