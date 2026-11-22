import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = 'D:/dsh-bin/playbacktool';
const PORT = 9443;
const APPDATA = path.join(os.homedir(), 'AppData/Roaming/1-2-Player');
const SESSION = path.join(APPDATA, 'session-cache/session.json');
const OUT = path.join(ROOT, 'demo/tools/out');
fs.mkdirSync(path.dirname(SESSION), { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const now = Date.now();
const session = {
  savedAt: now,
  project: {
    version: 1, name: '标注自测', fps: '24', fpsValue: 24, width: 1280, height: 720,
    crop: { left: 0, top: 0, right: 0, bottom: 0 },
    sources: [{ id: 'src-a', type: 'images', name: 'A', path: 'A', defaultHold: 1, fps: 24,
      assets: [{ id: 'a1', frameNumber: 1, originalUrl: 'file:///D:/dsh-bin/playbacktool/testdata/seqA/A0001.png', thumbUrl: 'file:///D:/dsh-bin/playbacktool/testdata/seqA/A0001.png', width: 1280, height: 720, ext: 'png' }] }],
    tracks: [{ id: 'video-1', name: '视频 1', type: 'video', muted: false, volume: 100,
      clips: [{ id: 'clip-a', sourceId: 'src-a', type: 'images', name: 'A', start: 0, duration: 72, inFrame: 1, outFrame: 1, opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0 }, keyframes: [], holds: { a1: 72 } }] }],
    currentFrame: 5, exportRange: null,
    viewportLayout: 1, viewports: [null, null, null, null],
    markers: [
      { id: 'm1', frame: 10, note: 'look at hand', color: '#f0c27d' },
      { id: 'm2', frame: 40, note: 'check timing', color: '#7fb3ff' },
    ],
  },
};
fs.writeFileSync(SESSION, JSON.stringify(session));

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(path.join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, env, detached: true, stdio: 'ignore' });
child.unref();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function target() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((item) => item.type === 'page' && item.url.includes('index.html'));
      if (page) return page;
    } catch { /* retry */ }
    await sleep(400);
  }
  throw new Error('no CDP target');
}
const page = await target();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let seq = 0; const pending = new Map();
ws.onmessage = (event) => { const msg = JSON.parse(event.data); if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); } };
function send(method, params = {}) { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })); }
async function ev(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}
const mouse = async (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
async function clickSelector(selector) {
  const box = await ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return null;const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  if (!box) throw new Error('missing ' + selector);
  await mouse('mousePressed', box.x, box.y); await mouse('mouseReleased', box.x, box.y); await sleep(250);
}
async function clickText(text) {
  const box = await ev(`(()=>{const el=[...document.querySelectorAll('button')].find(x=>new RegExp(${JSON.stringify(text)}).test(x.textContent||''));if(!el)return null;const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  if (!box) return false;
  await mouse('mousePressed', box.x, box.y); await mouse('mouseReleased', box.x, box.y); await sleep(350);
  return true;
}
await send('Runtime.enable');
await sleep(3000);
for (let i = 0; i < 20; i += 1) {
  if (await clickText("^(恢复|Recover|Restore|復元)$")) break;
  await sleep(300);
}
await sleep(800);
const openInspector = await ev(`!!document.querySelector('.inspector')`);
if (!openInspector) await clickText("^(检查器|Inspector|インスペクター)$");
const tabOk = await clickText("^(标注|Markers|マーカー)$");
const out = { tabOk };
out.markerRows = await ev(`document.querySelectorAll('.marker-row').length`);
out.rulerMarkers = await ev(`document.querySelectorAll('.ruler-marker').length`);
out.markerTitles = await ev(`[...document.querySelectorAll('.ruler-marker')].map(x=>x.title)`);
// jump via ruler marker
await clickSelector('.ruler-marker');
out.frameAfterJump = await ev(`document.querySelector('.frame-input')?.value`);
// add at current frame
out.add = await clickText("Add marker at current frame|在当前帧添加标注|現在のフレームにマーカーを追加");
out.rowsAfterAdd = await ev(`document.querySelectorAll('.marker-row').length`);
// edit last note
out.edit = await ev(`(()=>{const rows=[...document.querySelectorAll('.marker-row')];const row=rows[rows.length-1];const input=row.querySelector('.marker-note');const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,'edited note');input.dispatchEvent(new Event('input',{bubbles:true}));return input.value;})()`);
await sleep(300);
out.notes = await ev(`[...document.querySelectorAll('.marker-note')].map(x=>x.value)`);
// delete second row
out.deleteOk = await ev(`(()=>{const rows=[...document.querySelectorAll('.marker-row')];rows[1]?.querySelector('.icon-btn.danger')?.click();return rows.length;})()`);
await sleep(400);
out.rowsAfterDelete = await ev(`document.querySelectorAll('.marker-row').length`);
out.problems = await ev(`window.__ptProblems || []`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(OUT, 'markers-packaged.png'), Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify(out, null, 2));
ws.close();
try { process.kill(-child.pid); } catch { /* noop */ }
process.exit(0);
