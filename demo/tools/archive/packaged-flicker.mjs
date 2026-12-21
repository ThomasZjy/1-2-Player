import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9419, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const vclip = (id, name, sid, start, dur) => ({ ...cb, id, name, type: 'video', sourceId: sid, start, duration: dur, inFrame: 0, outFrame: dur });
const src = (id, name, file) => ({ id, type: 'video', name, path: join(ROOT, 'testdata', file), url: `file:///${ROOT}/testdata/${file}`, proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, width: 640, height: 360, fps: 24, duration: 2, durationFrames: 48, alignment: 'automatic' });
const project = {
  version: 1, name: '四视口闪黑', width: 1920, height: 1080, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 4,
  viewports: [null, 'clip-b', 'clip-c', null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [src('src-a', 'A', 'big1080.mp4'), src('src-b', 'B', 'big1080.mp4'), src('src-c', 'C', 'big1080.mp4')],
  tracks: [
    { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [vclip('clip-a', 'A', 'src-a', 0, 480)] },
    { id: 't2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [vclip('clip-b', 'B', 'src-b', 0, 480)] },
    { id: 't3', type: 'video', name: '视频 3', muted: false, volume: 100, clips: [vclip('clip-c', 'C', 'src-c', 0, 480)] },
  ],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console: ' + m.params.args.map((a) => a.value || a.description || '').join(' ')); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
await send('Runtime.enable'); await sleep(2500);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/恢复|Restore|復元/.test(x.textContent));if(b){b.click();await sleep(600);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>/(展开时间线|Expand timeline|タイムラインを展開)/.test(x.textContent));t?.click();await sleep(400);})()`);
const setup = await ev(`(async()=>{window.__pc={play:0,pause:0};const P=HTMLMediaElement.prototype;const op=P.play,opa=P.pause;P.play=function(){window.__pc.play++;return op.apply(this,arguments)};P.pause=function(){window.__pc.pause++;return opa.apply(this,arguments)};const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));const m=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='4');m?.click();await sleep(300);const p=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='▶');p?.click();await sleep(200);return {layout:document.querySelectorAll('.viewport-cell').length,playing:!!p};})()`);
const samples = [];
const t0 = Date.now();
while (Date.now() - t0 < 9000) {
  const s = await ev(`(()=>{const cs=[...document.querySelectorAll('.viewport-cell > canvas')];return {f:Number(document.querySelector('.frame-input')?.value||0),px:cs.map(c=>{try{const x=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;return [x[0],x[1],x[2]];}catch(e){return null;}})};})()`);
  samples.push(s); await sleep(60);
}
const playState = await ev(`(()=>({frame:document.querySelector('.frame-input')?.value,pause:[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='❚❚')}))()`);
const black = samples.filter((s) => s.px.some((p) => p && p[0] < 6 && p[1] < 6 && p[2] < 6));
const perSlot = [0,1,2,3].map((i) => samples.filter((s) => s.px[i] && s.px[i][0] < 6 && s.px[i][1] < 6 && s.px[i][2] < 6).length);
const blackFrames = new Set(black.map((s) => s.f));
let runs = 0;
for (const s of samples) if (blackFrames.has(s.f)) runs++;
console.log(JSON.stringify({ setup, playState, samples: samples.length, blackSamples: black.length, perSlot, blackFrames: [...blackFrames].slice(0, 40), values: samples.slice(0, 12).map((s) => [s.f, s.px.map((p) => p && p[0])]), media: await ev(`(()=>({counts:window.__pc,videos:[...document.querySelectorAll('video')].map(v=>({paused:v.paused,t:+v.currentTime.toFixed(2),rs:v.readyState}))}))()`), problems }, null, 2));
try { child.kill(); } catch {}
ws.close(); process.exit(0);
