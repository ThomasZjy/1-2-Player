import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9357, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const file = join(ROOT, 'testdata/sample.mp4');
const url = `file:///${file}`;
const stat = statSync(file);
const source = { id: 'src-a', type: 'video', name: 'sample.mp4', path: file, url, width: 640, height: 360, duration: 2, durationFrames: 48, fps: 24, fpsValue: 24, hasAudio: true, size: stat.size, proxyState: 'none' };
const project = {
  version: 1, name: '阶段B自测', width: 1920, height: 1080, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [source],
  tracks: [
    { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-a', name: 'A', type: 'video', sourceId: 'src-a', start: 0, duration: 48, inFrame: 1, outFrame: 48 }] },
    { id: 't2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [] },
    { id: 't3', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [] },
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
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(700);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(800);})()`);
const out = {};
try {
  const read = () => ev(`[...document.querySelectorAll('.track-header')].map(h=>Math.round(h.getBoundingClientRect().height))`);
  out.before = await read();
  out.clipBefore = await ev(`(()=>{const c=document.querySelector('.timeline-clip');const r=c.getBoundingClientRect();return {h:Math.round(r.height),top:Math.round(r.top)};})()`);
  // drag video1 bottom edge down 48px
  let h = await ev(`(()=>{const e=document.querySelectorAll('.track-header')[0];const r=e.getBoundingClientRect();return {x:r.x+60,y:r.bottom-2};})()`);
  await mouse('mousePressed', h.x, h.y, 1);
  for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', h.x, h.y + i * 6, 1); await sleep(20); }
  await mouse('mouseReleased', h.x, h.y + 48, 0); await sleep(600);
  out.afterVideo = await read();
  out.clipAfterVideo = await ev(`(()=>{const c=document.querySelector('.timeline-clip');const r=c.getBoundingClientRect();return {h:Math.round(r.height),top:Math.round(r.top)};})()`);
  // drag audio bottom edge down 96px
  h = await ev(`(()=>{const e=document.querySelectorAll('.track-header')[2];const r=e.getBoundingClientRect();return {x:r.x+60,y:r.bottom-2};})()`);
  await mouse('mousePressed', h.x, h.y, 1);
  for (let i = 1; i <= 12; i++) { await mouse('mouseMoved', h.x, h.y + i * 8, 1); await sleep(20); }
  await mouse('mouseReleased', h.x, h.y + 96, 0); await sleep(600);
  out.afterAudio = await read();
  out.trackHeightsStored = await ev(`JSON.stringify(window.__P12_STORE__ ? {} : {})`);
  out.timelineHeight = await ev(`Math.round(document.querySelector('.timeline-pane').getBoundingClientRect().height)`);
  // marquee across first lane only (should select clip A)
  const stack = await ev(`(()=>{const e=document.querySelector('.lane-stack');const r=e.getBoundingClientRect();return {x:r.x,y:r.y};})()`);
  await mouse('mousePressed', stack.x + 6, stack.y + 6, 1);
  await mouse('mouseMoved', stack.x + 300, stack.y + 40, 1);
  await mouse('mousePressed', stack.x + 300, stack.y + 40, 1);
  await mouse('mouseReleased', stack.x + 300, stack.y + 40, 0); await sleep(500);
  out.marqueeSelected = await ev(`document.querySelectorAll('.timeline-clip.selected').length`);
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/phase-b.png'), Buffer.from(r.data, 'base64')));
  out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
process.exit(0);
