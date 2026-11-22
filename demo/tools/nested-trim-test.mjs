import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve('.').replace(/\\\\/g, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const IMG_DIR = join(process.env.TEMP || '/tmp', 'pt-trans');
function img(id, name, fileId) {
  const f = join(IMG_DIR, name);
  const u = `file:///${f.replace(/\\/g, '/')}`;
  return { id, type: 'images', name, prefix: '', fps: '24', fpsValue: 24, width: 64, height: 64, defaultHold: 1, alignment: 'automatic', assets: [{ id: fileId, frameNumber: 1, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 64, height: 64, size: statSync(f).size }], missingFrames: [], missingCount: 0 };
}
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const project = {
  version: 1, name: '嵌套裁剪自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 60,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [img('src-red', 'red.png', 'ar'), img('src-green', 'green.png', 'ag')],
  tracks: [
    { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-red', name: '红', type: 'images', sourceId: 'src-red', start: 0, duration: 120, inFrame: 1, outFrame: 1, holds: { ar: 120 } }] },
    { id: 't2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-green', name: '绿', type: 'images', sourceId: 'src-green', start: 0, duration: 120, inFrame: 1, outFrame: 1, holds: { ag: 120 } }] },
  ],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');

const PORT = 9397;
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? undefined : 1 });
await send('Runtime.enable');
await sleep(3200);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(900);break;}await sleep(250);}})()`);
await sleep(1200);
await ev(`(()=>{if(!document.querySelector('.inspector')){const b=[...document.querySelectorAll('button')].find(x=>x.title&&x.title.includes('检查器'));if(b)b.click();}return true;})()`);
await sleep(400);
await ev(`(()=>{const b=[...document.querySelectorAll('.inspector button')].find(x=>x.textContent.trim()==='片段');if(b)b.click();return true;})()`);
await sleep(300);
await ev(`(()=>{const b=[...document.querySelectorAll('.inspector button')].find(x=>x.textContent.trim()==='全选');if(b)b.click();return true;})()`);
await sleep(300);
await ev(`(()=>{const b=[...document.querySelectorAll('.inspector button')].find(x=>x.textContent.includes('合并为嵌套序列'));if(b)b.click();return true;})()`);
await sleep(800);

const rect = await ev(`(()=>{const el=document.querySelector('.timeline-clip.sequence');if(!el)return null;const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,cy:r.y+r.height/2};})()`);
if (!rect) { console.log(JSON.stringify({ error: 'no sequence clip', problems })); process.exit(1); }
const beforeWidth = Math.round(rect.w);
const x0 = rect.right - 3;
await mouse('mouseMoved', x0, rect.cy);
await mouse('mousePressed', x0, rect.cy, 1);
for (let i = 1; i <= 8; i++) { await mouse("mouseMoved", x0 - i * 5, rect.cy, 1); await sleep(25); }
await mouse('mouseReleased', x0 - 40, rect.cy);
await sleep(500);
const afterTrim = await ev(`(()=>{const el=document.querySelector('.timeline-clip.sequence');if(!el)return null;const r=el.getBoundingClientRect();return {w:Math.round(r.width),right:Math.round(r.right)};})()`);

// 在播放头 120 帧处分割
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='分割');if(b)b.click();return true;})()`);
await sleep(500);
const afterSplit = await ev(`(()=>{const els=[...document.querySelectorAll('.timeline-clip.sequence')];return {count:els.length,widths:els.map(e=>Math.round(e.getBoundingClientRect().width))};})()`);
const pixel = await ev(`(()=>{const c=document.querySelector('.viewport-cell canvas');if(!c)return null;const g=c.getContext('2d');const s=Math.min(c.width/1280,c.height/720);const dx=(c.width-1280*s)/2,dy=(c.height-720*s)/2;return [...g.getImageData(Math.floor(dx+640*s),Math.floor(dy+360*s),1,1).data].slice(0,3);})()`);
await send('Page.captureScreenshot', { format: 'png' }).then(async (shot) => { const { writeFileSync } = await import('node:fs'); writeFileSync(join('demo/tools/out', 'nested-trim.png'), Buffer.from(shot.data, 'base64')); });
console.log(JSON.stringify({ beforeWidth, afterTrim, afterSplit, pixel, problems }, null, 2));
ws.close();
try { process.kill(-child.pid); } catch {}
process.exit(0);
