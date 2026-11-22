import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/'); const PORT = 9503; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache'); mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const names = ['red','green','blue','yellow'];
const sources = names.map((name, i) => ({ id: `s${i+1}`, type: 'images', name, prefix: '', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 240, alignment: 'automatic', assets: [{ id: `a${i+1}`, frameNumber: 1, name: `${name}.png`, ext: 'png', path: `D:/dsh-bin/playbacktool/testdata/colors/${name}.png`, url: `file:///D:/dsh-bin/playbacktool/testdata/colors/${name}.png`, thumbUrl: `file:///D:/dsh-bin/playbacktool/testdata/colors/${name}.png`, width: 640, height: 360, size: statSync(`testdata/colors/${name}.png`).size }], missingFrames: [], missingCount: 0 }));
const project = { version: 1, name: 'B 宫格自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }], sources, montage: { preset: '2x2', slots: ['c1','c2','c3','c4'] }, tracks: sources.map((src, i) => ({ id: `t${i+1}`, type: 'video', name: `视频 ${i+1}`, muted: false, volume: 100, clips: [{ ...cb, id: `c${i+1}`, name: src.name, type: 'images', sourceId: src.id, start: 0, duration: 240, inFrame: 1, outFrame: 1, holds: { [`a${i+1}`]: 240 } }] })) };
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null; for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(800);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>/展开时间线|Show timeline/.test(x.textContent));t?.click();await sleep(500);})()`);
let out_tabs=[]; const out = { clips: await ev(`document.querySelectorAll('.timeline-clip').length`) };
try {
  out.inspector = await ev(`(()=>{if(document.querySelector('.inspector'))return 'already';const b=[...document.querySelectorAll('button')].find(x=>x.title&&/检查器/.test(x.title));if(!b)return false;b.click();return true;})()`); await sleep(400);
  out.projectTab = await ev(`(()=>{const tabs=[...document.querySelectorAll('.inspector-tabs button')];out_tabs=tabs.map(t=>t.textContent.trim());const b=tabs.find(t=>/工程|Project|プロジェクト/.test(t.textContent))||tabs[1];if(!b)return false;b.click();return true;})()`); await sleep(600);
  out.preset = await ev(`(()=>{const sec=[...document.querySelectorAll('section')].find(s=>s.textContent.includes('多画面'));return sec?.querySelector('select')?.value;})()`);
  out.fieldsBefore = await ev(`(()=>{const rows=[...document.querySelectorAll('.montage-fine-row')];return rows[0]?[...rows[0].querySelectorAll('input')].map(i=>i.value):[];})()`);
  out.gridBtn = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&x.title.includes('拖动宫格'));if(!b)return false;b.click();return true;})()`); await sleep(300);
  out.cellCount = await ev(`document.querySelectorAll('.montage-cell').length`);
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/b-montage-2x2.png'), Buffer.from(r.data, 'base64')));
  out.host = await ev(`(()=>{const h=document.querySelector('.montage-editor');if(!h)return null;const r=h.getBoundingClientRect();const c=getComputedStyle(h);const p=h.parentElement;const pr=p.getBoundingClientRect();return {w:r.width,h:r.height,pos:c.position,inset:c.inset,parent:p.className,parentW:pr.width,parentH:pr.height,parentPos:getComputedStyle(p).position};})()`);
  const cell = await ev(`(()=>{const c=document.querySelector('.montage-cell');if(!c)return null;const r=c.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`); out.cell = cell;
  if (cell) { const sx = cell.x + cell.w * 0.4, sy = cell.y + cell.h * 0.4; await mouse('mousePressed', sx, sy, 1); await sleep(100); await mouse('mouseMoved', sx + 70, sy + 35, 1); await sleep(100); await mouse('mouseMoved', sx + 120, sy + 60, 1); await sleep(120); await mouse('mouseReleased', sx + 120, sy + 60, 0); await sleep(500); }
  out.fieldsAfter = await ev(`(()=>{const rows=[...document.querySelectorAll('.montage-fine-row')];return rows[0]?[...rows[0].querySelectorAll('input')].map(i=>i.value):[];})()`);
  await ev(`(()=>{const sec=[...document.querySelectorAll('section')].find(s=>s.textContent.includes('多画面'));const s=sec.querySelector('select');const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;set.call(s,'radial');s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`); await sleep(900);
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/b-montage-radial.png'), Buffer.from(r.data, 'base64')));
  out.radial = await ev(`(()=>{const sec=[...document.querySelectorAll('section')].find(s=>s.textContent.includes('多画面'));return sec?.querySelector('select')?.value;})()`);
  out.pixels = await ev(`(()=>{const c=document.querySelector('.viewport-cell canvas');const g=c.getContext('2d');const at=(fx,fy)=>[...g.getImageData(Math.floor(c.width*fx),Math.floor(c.height*fy),1,1).data];return {top:at(.5,.12),right:at(.88,.5),bottom:at(.5,.88),left:at(.12,.5)};})()`);
  out.tabs=out_tabs; out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.tabs=out_tabs; out.problems = problems; }
console.log(JSON.stringify(out, null, 2)); ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
