import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9423, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const videoPath = join(ROOT, 'testdata/sample.mp4');
const audioPath = join(ROOT, 'testdata/av.mp4');
const videoSource = { id: 'src-v', type: 'video', name: 'sample', path: videoPath, url: `file:///${videoPath}`, proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 2, durationFrames: 48, fps: 24, width: 640, height: 360, alignment: 'automatic' };
const audioSource = { id: 'src-a', type: 'audio', name: 'av', path: audioPath, url: `file:///${audioPath}`, duration: 3, durationFrames: 72, fps: 24, width: 0, height: 0, waveformUrl: null, waveformPath: null };
const project = {
  version: 1, name: '音频自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [videoSource, audioSource],
  tracks: [
    { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-v', name: 'sample', type: 'video', sourceId: 'src-v', start: 0, duration: 48, inFrame: 0, outFrame: 47 }] },
    { id: 't2', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-audio', name: 'av', type: 'audio', sourceId: 'src-a', start: 0, duration: 72, inFrame: 0, outFrame: 71 }] },
  ],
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
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(700);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(600);})()`);
const out = { recovered: await ev(`document.querySelectorAll('.timeline-clip').length`) };
try {
  out.waveCanvas = await ev(`(()=>{const c=document.querySelector('.clip-waveform');if(!c)return null;const r=c.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),px:c.width,py:c.height};})()`);
  out.clipCount = await ev(`document.querySelectorAll('.timeline-clip').length`);
  await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&x.title.includes('检查器'));b?.click();return true;})()`); await sleep(400);
  out.tabs = await ev(`[...document.querySelectorAll('.inspector-tabs button')].map(b=>b.textContent.trim())`);
  await ev(`(()=>{const b=[...document.querySelectorAll('.inspector-tabs button')].find(x=>/音频|Audio|音声/.test(x.textContent));b?.click();return true;})()`); await sleep(400);
  out.audioTab = await ev(`({rows:document.querySelectorAll('.audio-track-row').length,meter:!!document.querySelector('.audio-meter'),text:document.querySelector('.inspector')?.innerText.slice(0,200)})`);
  out.soloClick = await ev(`(()=>{const r=document.querySelector('.audio-track-row');const b=[...r.querySelectorAll('button')].find(x=>x.textContent.trim()==='S');b.click();return {active:b.classList.contains('active')};})()`);
  await sleep(200);
  out.soloAfter = await ev(`(()=>{const r=document.querySelector('.audio-track-row');return [...r.querySelectorAll('button')].map(b=>({t:b.textContent.trim(),a:b.classList.contains('active')}));})()`);
  // select audio clip and set fades
  const c = await ev(`(()=>{const el=[...document.querySelectorAll('.timeline-clip')].find(x=>x.classList.contains('audio'));const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y, button: 'left', buttons: 0 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(500);
  await ev(`(()=>{const b=[...document.querySelectorAll('.inspector-tabs button')].find(x=>/片段|Clip|クリップ/.test(x.textContent));b?.click();return true;})()`); await sleep(300);
  out.fadeInputs = await ev(`(()=>{const row=document.querySelector('.clip-fade-row');if(!row)return null;return [...row.querySelectorAll('input')].map(i=>i.value);})()`);
  out.setFade = await ev(`(()=>{const row=document.querySelector('.clip-fade-row');if(!row)return null;const ins=row.querySelectorAll('input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(ins[0],'12');ins[0].dispatchEvent(new Event('input',{bubbles:true}));set.call(ins[1],'12');ins[1].dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
  await sleep(400);
  out.fadeAfter = await ev(`(()=>{const row=document.querySelector('.clip-fade-row');return row?[...row.querySelectorAll('input')].map(i=>i.value):null;})()`);
  // back to audio tab, play 1.5s and read meter
  await ev(`(()=>{const b=[...document.querySelectorAll('.inspector-tabs button')].find(x=>/音频|Audio|音声/.test(x.textContent));b?.click();return true;})()`); await sleep(300);
  await ev(`(()=>{const b=document.querySelector('.play-btn');b?.click();return true;})()`); await sleep(1600);
  out.playing = await ev(`(()=>{const m=document.querySelectorAll('.audio-meter .meter-track i');return {frame:document.querySelector('.frame-input')?.value,meters:[...m].map(x=>x.style.width),text:document.querySelector('.audio-meter')?.innerText};})()`);
  out.afterMute = await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));const row=document.querySelector('.audio-track-row');const m=[...row.querySelectorAll('button')].find(x=>x.textContent.trim()==='M'||x.textContent.trim()==='静音');m.click();await sleep(900);const bars=[...document.querySelectorAll('.audio-meter .meter-track i')].map(x=>x.style.width);return {bars,muted:m.classList.contains('active')};})()`);
  await ev(`(()=>{const b=document.querySelector('.play-btn');b?.click();return true;})()`);
  const shot = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(ROOT, 'demo/tools/out/audio-packaged.png'), Buffer.from(shot.data, 'base64'));
  out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
