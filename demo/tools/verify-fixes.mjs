// 删除级联 + 四视口播放 验证
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const ROOT = 'D:/dsh-bin/playbacktool';
const USER_DATA = 'C:/Users/aa/AppData/Roaming/1-2-Player';
const PORT = 9340;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sessionDir = join(USER_DATA, 'session-cache');
rmSync(sessionDir, { recursive: true, force: true });
mkdirSync(sessionDir, { recursive: true });

const baseClip = (id, src, start, dur) => ({
  id, type: 'video', sourceId: src, start, duration: dur, inFrame: 0, outFrame: dur,
  opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 },
  transform: { scale: 1, x: 0, y: 0, rotation: 0 },
  disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [], name: 'x',
});
const project = {
  version: 1, name: '删除与四视口测试', width: 1920, height: 1080, fpsValue: 24,
  currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 },
  exportRange: null, viewportLayout: 1, viewports: [null, null, null, null],
  viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [
    { id: 'src-v1', type: 'video', name: 'big1080.mp4', path: join(ROOT, 'testdata/big1080.mp4'), url: '', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 20, durationFrames: 480, fps: 24, width: 1920, height: 1080, alignment: 'automatic' },
    { id: 'src-a1', type: 'audio', name: 'av.mp4', path: join(ROOT, 'testdata/av.mp4'), url: '', duration: 3, durationFrames: 72, fps: 24, width: 0, height: 0, waveformUrl: null, waveformPath: null },
  ],
  tracks: [
    { id: 'track-v1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [baseClip('clip-v1', 'src-v1', 0, 480)] },
    { id: 'track-a1', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [{ ...baseClip('clip-a1', 'src-a1', 0, 72), type: 'audio', name: 'av.mp4' }] },
  ],
};
writeFileSync(join(sessionDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));

const childEnv = { ...process.env };
delete childEnv.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { detached: true, stdio: 'ignore', env: childEnv });
child.unref();

let page = null;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = list.find((t) => t.type === 'page'); if (page) break; } catch {}
}
if (!page) { console.error('no page'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || ''));
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('log: ' + m.params.entry.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
const clickText = (text) => ev(`(() => { const all=[...document.querySelectorAll('button, .menu-item, .tab, .vp-btn, .seg-btn')]; const el=all.find(e=>e.textContent.trim()===${JSON.stringify(text)}); if(!el) return 'not-found:'+${JSON.stringify(text)}; el.click(); return 'ok'; })()`);
const mouse = async (x, y, button = 'left') => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
};
const clickEl = async (selector, index = 0) => {
  const r = await ev(`(() => { const el=document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if(!el) return null; const b=el.getBoundingClientRect(); const x=Math.min(Math.max(b.x+Math.min(40,b.width/2),20),innerWidth-20); const y=Math.min(Math.max(b.y+b.height/2,20),innerHeight-20); return { x, y, w: b.width, h: b.height }; })()`);
  if (!r) return null;
  await mouse(r.x, r.y);
  return r;
};
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(ROOT, 'demo/tools/out', name), Buffer.from(r.data, 'base64')); };

await sleep(2500);
await clickText('恢复'); await sleep(1500);
await clickText('展开时间线'); await sleep(800);
const before = await ev(`({ clips: document.querySelectorAll('.timeline-clip').length, tracks: document.querySelectorAll('.track-header').length, audioTabs: [...document.querySelectorAll('button')].filter(b=>b.textContent.includes('音频')).length })`);

// 1) 选中视频片段并 Delete
const clipRect = await clickEl('.timeline-clip');
await sleep(400);
const selected = await ev(`({ sel: document.querySelectorAll('.timeline-clip.selected').length, inspector: (document.querySelector('.inspector')?.innerText||'').slice(0,60) })`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 });
await sleep(700);
const afterClipDelete = await ev(`({ clips: document.querySelectorAll('.timeline-clip').length, tracks: document.querySelectorAll('.track-header').length })`);
await shot('verify-after-clip-delete.png');

// 2) 删除带音频片段的音频轨
const audioIndex = await ev(`[...document.querySelectorAll('.track-header')].findIndex(h=>h.classList.contains('audio'))`);
await clickEl('.track-header', audioIndex);
await sleep(300);
const activeTrack = await ev(`({ active: document.querySelectorAll('.track-header.active').length })`);
const delTrack = await clickText('删除轨道');
await sleep(700);
const afterTrackDelete = await ev(`({ clips: document.querySelectorAll('.timeline-clip').length, tracks: document.querySelectorAll('.track-header').length, audioTracks: document.querySelectorAll('.track-header.audio').length, active: document.querySelectorAll('.track-header.active').length })`);
await shot('verify-after-track-delete.png');

// 3) 四视口播放采样
await clickText('4'); await sleep(900);
const cdpLayout = await ev(`({ canvases: document.querySelectorAll('canvas').length, buttons: [...document.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(t=>t==='4').length })`);
const raf = await ev(`new Promise((resolve) => { const t=[]; let last=performance.now(); let n=0; const step=()=>{ const now=performance.now(); t.push(now-last); last=now; if(++n<150) requestAnimationFrame(step); else resolve({ n, p50: t.sort((a,b)=>a-b)[Math.floor(t.length/2)], max: Math.max(...t) }); }; requestAnimationFrame(step); })`);
await clickText('播放'); await sleep(2200);
const playing = await ev(`({ frame: document.querySelector('.timecode')?.textContent || '', vids: document.querySelectorAll('video').length })`);
await shot('verify-4view-playing.png');

console.log(JSON.stringify({ before, clipRect, selected, afterClipDelete, activeTrack, delTrack, afterTrackDelete, cdpLayout, raf, playing, problems }, null, 2));
await send('Browser.close').catch(() => {});
process.exit(0);
