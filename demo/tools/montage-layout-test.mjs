import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const dir = join(process.env.TEMP || '/tmp', 'pt-trans');
function img(id, name, fileId) { const f = join(dir, name); const u = `file:///${f.replace(/\\/g,'/')}`; return { id, type: 'images', name, prefix: '', fps: '24', fpsValue: 24, width: 64, height: 64, defaultHold: 1, alignment: 'automatic', assets: [{ id: fileId, frameNumber: 1, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 64, height: 64, size: statSync(f).size }], missingFrames: [], missingCount: 0 }; }
const names = [['src-red','red.png','ar','红'],['src-green','green.png','ag','绿'],['src-blue','blue.png','ab','蓝'],['src-yellow','yellow.png','ay','黄']];
const points = {
  '2x2': { tl:[.25,.25], tr:[.75,.25], bl:[.25,.75], br:[.75,.75] },
  '1+2': { left:[.33,.5], rt:[.83,.25], rb:[.83,.75] },
  '1+3': { left:[.33,.5], r1:[.83,.17], r2:[.83,.5], r3:[.83,.83] },
  center: { c:[.5,.5], tl:[.1,.12], tr:[.9,.12], bl:[.1,.88] },
};
async function run(preset, index) {
  const project = {
    version: 1, name: `多画面 ${preset}`, width: 1280, height: 720, fpsValue: 24, currentFrame: 0,
    crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
    viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
    sources: names.map(([id,name,fid]) => img(id,name,fid)),
    montage: { preset, slots: ['clip-red','clip-green','clip-blue','clip-yellow'] },
    tracks: names.map(([id,name,fid,label], i) => ({ id: `t${i+1}`, type: 'video', name: `视频 ${i+1}`, muted: false, volume: 100, clips: [
      { ...cb, id: `clip-${id.slice(4)}`, name: label, type: 'images', sourceId: id, start: 0, duration: 240, inFrame: 1, outFrame: 1, holds: { [fid]: 240 } },
    ] })),
  };
  writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
  const PORT = 9390 + index;
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
  let page = null;
  for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
  if (!page) return { preset, error: 'no page' };
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let seq = 0; const pending = new Map(); const problems = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await send('Runtime.enable'); await sleep(3500);
  await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(900);break;}await sleep(250);}})()`);
  await sleep(1600);
  const pts = JSON.stringify(points[preset]);
  const pixels = await ev(`(()=>{const c=document.querySelector('.viewport-cell canvas');if(!c)return null;const g=c.getContext('2d');const s=Math.min(c.width/1280,c.height/720);const dx=(c.width-1280*s)/2,dy=(c.height-720*s)/2;const pts=${pts};const o={};for(const [k,[fx,fy]] of Object.entries(pts)){o[k]=[...g.getImageData(Math.floor(dx+1280*fx*s),Math.floor(dy+720*fy*s),1,1).data].slice(0,3);}return o;})()`);
  ws.close(); try { process.kill(-child.pid); } catch {}
  return { preset, pixels, problems };
}
const out = {};
for (let i = 0; i < 4; i++) { const preset = ['2x2','1+2','1+3','center'][i]; out[preset] = await run(preset, i); }
console.log(JSON.stringify(out, null, 2));
process.exit(0);
