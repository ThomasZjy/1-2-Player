import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9355, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
function makeSource(id, name, file) {
  const url = `file:///${file}`;
  const stat = statSync(file);
  return { id, type: 'video', name, path: file, url, width: 640, height: 360, duration: 2, durationFrames: 48, fps: 24, fpsValue: 24, hasAudio: true, size: stat.size, proxyState: 'none' };
}
const srcA = makeSource('src-a', 'sample.mp4', join(ROOT, 'testdata/sample.mp4'));
const srcB = makeSource('src-b', 'av.mp4', join(ROOT, 'testdata/av.mp4'));
const project = {
  version: 1, name: '阶段A自测', width: 1920, height: 1080, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 2,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }],
  sources: [srcA, srcB],
  tracks: [
    { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-a', name: 'A', type: 'video', sourceId: 'src-a', start: 0, duration: 48, inFrame: 1, outFrame: 48, keyframes: [{ id: 'k1', frame: 12, opacity: 1, easing: 'linear' }] }] },
    { id: 't2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-b', name: 'B', type: 'video', sourceId: 'src-b', start: 0, duration: 48, inFrame: 1, outFrame: 48 }] },
  ],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? undefined : 1 });
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();await sleep(600);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(800);})()`);
const out = {};
try {
  out.recovered = await ev(`document.querySelectorAll('.timeline-clip').length`);
  out.selects = await ev(`[...document.querySelectorAll('.viewport-select')].map(s=>({value:s.value,options:[...s.options].map(o=>o.textContent),rect:s.getBoundingClientRect().toJSON()}))`);
  out.mainLabel = await ev(`document.querySelector('.viewport-cell.main .viewport-label')?.textContent.trim()`);
  out.pixelBefore = await ev(`(()=>{const c=document.querySelector('.viewport-cell.main canvas');const g=c.getContext('2d');const d=g.getImageData(c.width/2|0,c.height/2|0,1,1).data;return [...d];})()`);
  await ev(`(()=>{const c=[...document.querySelectorAll('.timeline-clip')].find(x=>x.getAttribute('data-clip-id')==='clip-a');c?.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));})()`);
  await sleep(500);
  out.kf = await ev(`(()=>{const d=document.querySelector('.clip-kf-dot');if(!d)return null;const cs=getComputedStyle(d);const r=d.getBoundingClientRect();const c=d.closest('.timeline-clip').getBoundingClientRect();return {w:cs.width,h:cs.height,top:cs.top,transform:cs.transform,dotY:r.y+r.height/2,clipY:c.y+c.height/2};})()`);
  // choose clip-b in main select
  await ev(`(()=>{const s=document.querySelector('.viewport-cell.main .viewport-select');s.value='clip-b';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await sleep(900);
  out.mainLabelAfter = await ev(`document.querySelector('.viewport-cell.main .viewport-label')?.textContent.trim()`);
  out.selectValueAfter = await ev(`document.querySelector('.viewport-cell.main .viewport-select')?.value`);
  out.pixelAfter = await ev(`(()=>{const c=document.querySelector('.viewport-cell.main canvas');const g=c.getContext('2d');const d=g.getImageData(c.width/2|0,c.height/2|0,1,1).data;return [...d];})()`);
  out.windowBounds = await ev(`({x:window.screenX,y:window.screenY,outerW:window.outerWidth,outerH:window.outerHeight})`);
  // 拖轨道头下边缘单独调高视频 1
  await ev(`(()=>{const c=[...document.querySelectorAll('.timeline-clip')][0];c?.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));})()`);
  let hd = await ev(`(()=>{const e=document.querySelectorAll('.track-header')[0];const r=e.getBoundingClientRect();return {x:r.x+60,y:r.bottom-2};})()`);
  await mouse('mousePressed', hd.x, hd.y, 1);
  for (let i = 1; i <= 6; i++) { await mouse('mouseMoved', hd.x, hd.y + i * 6, 1); await sleep(20); }
  await mouse('mouseReleased', hd.x, hd.y + 36, 0); await sleep(600);
  out.headerHeights = await ev(`[...document.querySelectorAll('.track-header')].map(h=>Math.round(h.getBoundingClientRect().height))`);
  out.clipHeights = await ev(`[...document.querySelectorAll('.timeline-clip')].map(c=>Math.round(c.getBoundingClientRect().height))`);
  // 打开独立裁剪窗口
  await ev(`[...document.querySelectorAll('.inspector-tabs button')].find(b=>b.textContent.includes('片段'))?.click()`);
  await sleep(300);
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('精调裁剪'))?.click()`);
  await sleep(1500);
  out.cropWindow = await (async () => {
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const t = targets.find((x) => x.type === 'page' && x.url.includes('crop=1'));
    return t ? { title: t.title, url: t.url } : null;
  })();
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/phase-a.png'), Buffer.from(r.data, 'base64')));
  out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
process.exit(0);
