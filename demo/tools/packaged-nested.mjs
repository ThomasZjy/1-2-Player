import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync, existsSync } from 'node:fs';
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
  version: 1, name: '打包版嵌套自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 30,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [img('src-red', 'red.png', 'ar'), img('src-green', 'green.png', 'ag')],
  sequences: [{
    id: 'seq1', name: '嵌套序列 1',
    tracks: [
      { id: 'nt1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'nclip-red', name: '红', type: 'images', sourceId: 'src-red', start: 0, duration: 120, inFrame: 1, outFrame: 1, holds: { ar: 120 } }] },
      { id: 'nt2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [{ ...cb, id: 'nclip-green', name: '绿', type: 'images', sourceId: 'src-green', start: 0, duration: 120, inFrame: 1, outFrame: 1, holds: { ag: 120 } }] },
    ],
  }],
  tracks: [
    { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-seq', name: '嵌套序列 1', type: 'sequence', sequenceId: 'seq1', sourceId: '', start: 0, duration: 120, inFrame: 0, outFrame: 119 }] },
  ],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');

const PORT = 9399;
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 100; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(300); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
await send('Runtime.enable');
await sleep(3500);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(900);break;}await sleep(250);}})()`);
await sleep(1800);
const out = await ev(`(()=>{
  const el=document.querySelector('.timeline-clip.sequence');
  const c=document.querySelector('.viewport-cell canvas');
  let pixel=null;
  if(c){const g=c.getContext('2d');const s=Math.min(c.width/1280,c.height/720);const dx=(c.width-1280*s)/2,dy=(c.height-720*s)/2;pixel=[...g.getImageData(Math.floor(dx+640*s),Math.floor(dy+360*s),1,1).data].slice(0,3);}
  return {url:location.href, seqClips:document.querySelectorAll('.timeline-clip.sequence').length, badge: el?el.querySelector('.clip-badge.sequence')?.textContent:null, pixel};
})()`);
const appdata = existsSync(join(process.env.APPDATA || '', '1-2-Player', 'Cache')) || existsSync(join(process.env.APPDATA || '', '1-2-Player', 'session-cache'));
const fallback = existsSync(join(ROOT, 'dist/1-2-Player/.user-data'));
await send('Page.captureScreenshot', { format: 'png' }).then(async (shot) => { const { writeFileSync } = await import('node:fs'); writeFileSync(join('demo/tools/out', 'packaged-nested.png'), Buffer.from(shot.data, 'base64')); });
console.log(JSON.stringify({ out, appdata, fallback, problems }, null, 2));
ws.close();
try { process.kill(-child.pid); } catch {}
process.exit(0);
