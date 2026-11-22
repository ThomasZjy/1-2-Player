import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9386, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const dir = join(process.env.TEMP || '/tmp', 'pt-trans');
function img(id, name, fileId) { const f = join(dir, name); const u = `file:///${f.replace(/\\/g,'/')}`; return { id, type: 'images', name, prefix: '', fps: '24', fpsValue: 24, width: 64, height: 64, defaultHold: 1, alignment: 'automatic', assets: [{ id: fileId, frameNumber: 1, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 64, height: 64, size: statSync(f).size }], missingFrames: [], missingCount: 0 }; }
const names = [['src-red','red.png','ar','红'],['src-green','green.png','ag','绿'],['src-blue','blue.png','ab','蓝'],['src-yellow','yellow.png','ay','黄']];
const project = {
  version: 1, name: '多画面自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: names.map(([id,name,fid]) => img(id,name,fid)),
  montage: { preset: '2x2', slots: ['clip-red','clip-green','clip-blue','clip-yellow'] },
  tracks: names.map(([id,name,fid,label], i) => ({ id: `t${i+1}`, type: 'video', name: `视频 ${i+1}`, muted: false, volume: 100, clips: [
    { ...cb, id: `clip-${id.slice(4)}`, name: label, type: 'images', sourceId: id, start: 0, duration: 240, inFrame: 1, outFrame: 1, holds: { [fid]: 240 } },
  ] })),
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
const pixelScript = `(()=>{const c=document.querySelector('.viewport-cell canvas');if(!c)return null;const g=c.getContext('2d');const at=(fx,fy)=>[...g.getImageData(Math.floor(c.width*fx),Math.floor(c.height*fy),1,1).data];return {size:[c.width,c.height],tl:at(.25,.25),tr:at(.75,.25),bl:at(.25,.75),br:at(.75,.75)};})()`;
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(900);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(600);})()`);
const out = { clips: await ev(`document.querySelectorAll('.timeline-clip').length`), problems };
try {
  await sleep(1500);
  out.pixels = await ev(pixelScript);
  out.inspector = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&x.title.includes('检查器'));b?.click();return !!b;})()`); await sleep(400);
  out.projectTab = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='工程');if(!b)return false;b.click();return true;})()`); await sleep(700);
  out.tabs = await ev(`[...document.querySelectorAll('.inspector-tabs button, .inspector button')].slice(0,8).map(b=>b.textContent.trim())`);
  out.sectionText = await ev(`(()=>{const s=[...document.querySelectorAll('section')].find(x=>x.textContent.includes('多画面'));return s?s.textContent.slice(0,80):null;})()`);
  out.montageUi = await ev(`(()=>{const sec=[...document.querySelectorAll('section')].find(s=>s.textContent.includes('多画面拼接'));if(!sec)return null;const selects=[...sec.querySelectorAll('select')];return {preset:selects[0]?.value, slotValues:selects.slice(1).map(s=>s.value), slotOptions:selects[1]?[...selects[1].options].map(o=>o.textContent):[]};})()`);
  if (out.montageUi) {
    await ev(`(()=>{const sec=[...document.querySelectorAll('section')].find(s=>s.textContent.includes('多画面拼接'));const s=sec.querySelector('select');const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;set.call(s,'center');s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`); await sleep(900);
    out.afterCenter = await ev(`(()=>{const sec=[...document.querySelectorAll('section')].find(s=>s.textContent.includes('多画面拼接'));const selects=[...sec.querySelectorAll('select')];return {preset:selects[0]?.value, slots:selects.length-1};})()`);
    out.centerPixels = await ev(`(()=>{const c=document.querySelector('.viewport-cell canvas');const g=c.getContext('2d');const at=(fx,fy)=>[...g.getImageData(Math.floor(c.width*fx),Math.floor(c.height*fy),1,1).data];return {center:at(.5,.5),corner:at(.08,.1)};})()`);
  }
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/montage.png'), Buffer.from(r.data, 'base64')));
  out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
