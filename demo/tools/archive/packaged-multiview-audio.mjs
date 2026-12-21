import { spawn, execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
try { execSync('taskkill /F /IM 1-2-Player-app.exe /T', { stdio: 'ignore' }); } catch {}
await new Promise((r) => setTimeout(r, 800));
const PORT = 9496, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const vclip = (id, sid) => ({ ...cb, id, name: 'av', type: 'video', sourceId: sid, start: 0, duration: 72, inFrame: 0, outFrame: 72 });
const src = (id) => ({ id, type: 'video', name: 'av', path: join(ROOT, 'testdata/av.mp4'), url: `file:///${ROOT}/testdata/av.mp4`, proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, width: 640, height: 360, fps: 24, duration: 3, durationFrames: 72, alignment: 'automatic' });
const project = {
  version: 1, name: '四视口音频', width: 1280, height: 720, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 4,
  viewports: ['c1', 'c2', 'c3', 'c4'], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [src('s1'), src('s2'), src('s3'), src('s4')],
  tracks: [
    { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [vclip('c1', 's1')] },
    { id: 't2', type: 'video', name: '视频 2', muted: false, volume: 100, clips: [vclip('c2', 's2')] },
    { id: 't3', type: 'video', name: '视频 3', muted: false, volume: 100, clips: [vclip('c3', 's3')] },
    { id: 't4', type: 'video', name: '视频 4', muted: false, volume: 100, clips: [vclip('c4', 's4')] },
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
await send('Runtime.enable'); await sleep(2500);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(700);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>/展开时间线|Show timeline/.test(x.textContent));t?.click();await sleep(300);const p=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='▶');p?.click();await sleep(1200);})()`);
const dbg = await ev(`(async()=>({has:!!(await window.api.p1.loadSession()),buttons:[...document.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(t=>t).slice(0,20)}))()`);
const out = await ev(`(()=>({frame:document.querySelector('.frame-input')?.value,videos:[...document.querySelectorAll('video')].map(v=>({paused:v.paused,muted:v.muted,vol:+v.volume.toFixed(2),t:+v.currentTime.toFixed(2),rs:v.readyState,src:(v.currentSrc||'').split('/').pop()})),audios:[...document.querySelectorAll('audio')].map(a=>({paused:a.paused,muted:a.muted,vol:+a.volume.toFixed(2),t:+a.currentTime.toFixed(2)})),layout:document.querySelectorAll('.viewport-cell').length}))()`);
console.log(JSON.stringify({ dbg, out, problems }, null, 2));
try { child.kill(); } catch {}
ws.close(); process.exit(0);
