import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9383, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const dir = join(process.env.TEMP || '/tmp', 'pt-trans');
function img(id, name, fileId) { const f = join(dir, name); const u = `file:///${f.replace(/\\/g,'/')}`; return { id, type: 'images', name, prefix: '', fps: '24', fpsValue: 24, width: 64, height: 64, defaultHold: 1, alignment: 'automatic', assets: [{ id: fileId, frameNumber: 1, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 64, height: 64, size: statSync(f).size }], missingFrames: [], missingCount: 0 }; }
const project = {
  version: 1, name: '转场自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [img('src-red', 'red.png', 'ar'), img('src-blue', 'blue.png', 'ab')],
  tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [
    { ...cb, id: 'clip-a', name: '红', type: 'images', sourceId: 'src-red', start: 0, duration: 24, inFrame: 1, outFrame: 1, holds: { ar: 24 } },
    { ...cb, id: 'clip-b', name: '蓝', type: 'images', sourceId: 'src-blue', start: 24, duration: 24, inFrame: 1, outFrame: 1, holds: { ab: 24 }, transitionIn: { type: 'dissolve', duration: 12 } },
  ] }],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(700);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(500);})()`);
const out = { clips: await ev(`document.querySelectorAll('.timeline-clip').length`), problems };
try {
  out.badges = await ev(`[...document.querySelectorAll('.clip-badge')].map(b=>b.textContent)`);
  const px = {};
  for (const f of [10, 23, 24, 27, 30, 33, 36, 45]) {
    await ev(`(()=>{const i=document.querySelector('.frame-input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'${f}');i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return true;})()`);
    await sleep(600);
    px[f] = await ev(`(()=>{const c=document.querySelector('.viewport-cell canvas');if(!c)return null;const g=c.getContext('2d');const d=g.getImageData(c.width/2|0,c.height/2|0,1,1).data;return [...d];})()`);
  }
  out.pixels = px;
  out.inspectorToggle = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&x.title.includes('检查器'));b?.click();return !!b;})()`); await sleep(400);
  const c2 = await ev(`(()=>{const cs=document.querySelectorAll('.timeline-clip');const c=cs[1];const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:c2.x,y:c2.y,buttons:0});
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:c2.x,y:c2.y,button:'left',buttons:1,clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:c2.x,y:c2.y,button:'left',buttons:0,clickCount:1}); await sleep(500);
  out.transitionPanel = await ev(`(()=>{const p=document.querySelector('.clip-transition');if(!p)return null;const s=p.querySelector('select');const i=p.querySelector('input');return {value:s&&s.value,options:s?[...s.options].map(o=>o.textContent):[],duration:i?i.value:null}})()`);
  out.selectedClip = await ev(`document.querySelector('.timeline-clip.selected')?.textContent`);
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/transition.png'), Buffer.from(r.data, 'base64')));
  out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
