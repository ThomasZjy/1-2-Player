import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = 'D:/dsh-bin/playbacktool';
const userData = path.join(root, 'demo/tools/out/t3-userdata');
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
const source = {
  id: 'src-v', type: 'video', name: 'sample', path: path.join(root, 'testdata/sample.mp4'),
  url: '', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null,
  duration: 2, durationFrames: 48, fps: 24, width: 640, height: 360, alignment: 'automatic',
};
const base = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const inner = [
  { ...base, id: 'nested-a', name: 'A', type: 'video', sourceId: 'src-v', start: 0, duration: 24, inFrame: 0, outFrame: 23 },
  { ...base, id: 'nested-b', name: 'B', type: 'video', sourceId: 'src-v', start: 24, duration: 24, inFrame: 24, outFrame: 47 },
];
const seqClip = { ...base, id: 'clip-seq', name: '集合 T3', type: 'sequence', sourceId: '', sequenceId: 'seq-t3', start: 0, duration: 48, inFrame: 0, outFrame: 47 };
const project = {
  version: 1, name: 'T3 集合编辑自测', fps: '24', fpsValue: 24, width: 640, height: 360,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, currentFrame: 0,
  exportRange: null, viewportLayout: 1, viewports: [null, null, null, null],
  viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }, { zoom: 1, panX: 0, panY: 0 }],
  sources: [source],
  tracks: [{ id: 'root-video', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [seqClip] }],
  sequences: [{ id: 'seq-t3', name: '集合 T3', tracks: [{ id: 'seq-track', type: 'video', name: '内层视频', muted: false, volume: 100, clips: inner }] }],
  markers: [], annotations: [], playQueue: [], queueEnabled: false,
};
fs.writeFileSync(path.join(userData, 'session-cache/session.json'), JSON.stringify({ version: 1, savedAt: new Date().toISOString(), project }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { language: 'zh-CN' } }, null, 2));

const env = { ...process.env, PT_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;
const app = spawn(path.join(root, 'runtime/playbacktool.exe'), ['--no-sandbox', '--remote-debugging-port=9440', `--user-data-dir=${userData}`], { cwd: root, env, stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const targets = await fetch('http://127.0.0.1:9440/json/list').then((r) => r.json());
      const page = targets.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('CDP timeout');
}
const ws = new WebSocket(await connect());
await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
const problems = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.exceptionThrown') problems.push(msg.params.exceptionDetails?.text || 'exception');
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push(msg.params.args?.map((a) => a.value).join(' '));
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const callId = ++id;
  pending.set(callId, (msg) => msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result));
  ws.send(JSON.stringify({ id: callId, method, params }));
});
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result?.value;
};
const mouse = (type, x, y, clickCount = 1) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount });
const click = async (x, y, count = 1) => { await mouse('mousePressed', x, y, count); await mouse('mouseReleased', x, y, count); };
const drag = async (x1, y1, x2, y2) => {
  await mouse('mousePressed', x1, y1);
  for (let i = 1; i <= 5; i++) await mouse('mouseMoved', x1 + (x2 - x1) * i / 5, y1 + (y2 - y1) * i / 5);
  await mouse('mouseReleased', x2, y2);
};
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(path.join(root, 'demo/tools/out'), { recursive: true });
  fs.writeFileSync(path.join(root, `demo/tools/out/${name}.png`), Buffer.from(data, 'base64'));
};

await send('Runtime.enable');
await send('Page.enable');
await send('Page.reload');
await sleep(1800);
await evalJs(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='恢复')?.click()`);
await sleep(900);
await evalJs(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='展开时间线')?.click()`);
await sleep(400);
const rootRect = await evalJs(`(()=>{const e=document.querySelector('.timeline-clip.sequence'); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
if (!rootRect) throw new Error('sequence clip not found');
const viewerRect = () => evalJs(`(()=>{const e=document.querySelector('.viewer-pane, .viewer, .viewport-wrap'); if(!e)return null; const r=e.getBoundingClientRect(); return {w:Math.round(r.width),h:Math.round(r.height)};})()`);
const viewerBefore = await viewerRect();
await click(rootRect.x, rootRect.y, 2);
await sleep(500);
const opened = await evalJs(`!!document.querySelector('.nested-editor')`);
const modal = await evalJs(`!!document.querySelector('.modal-overlay')`);
const tabbed = await evalJs(`(()=>{const p=document.querySelector('.timeline-pane'); const t=document.querySelector('.timeline-tabs'); return {pane:p?.className,tab:t?.innerText,active:t?.querySelector('.timeline-tab.active')?.innerText};})()`);
const viewerAfter = await viewerRect();
let metrics = {};
if (opened) {
  const rect = async (name) => evalJs(`(()=>{const e=[...document.querySelectorAll('.nested-clip')].find(c=>c.querySelector('b')?.textContent==='${name}'); if(!e)return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,left:e.style.left};})()`);
  const a = await rect('A');
  const handle = await evalJs(`(()=>{const e=[...document.querySelectorAll('.nested-clip')].find(c=>c.querySelector('b')?.textContent==='A'); const h=e?.querySelector('.nested-clip-handle.right'); if(!h)return null; const r=h.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  if (handle) { await drag(handle.x, handle.y, handle.x - 40, handle.y); await sleep(250); }
  const afterTrim = await rect('A');
  const a2 = await rect('A');
  await drag(a2.x, a2.y, a2.x + 36, a2.y);
  await sleep(250);
  const afterMove = await rect('A');
  // select A, set playhead to frame 20 on the nested ruler, split, add a track
  const clipA = await evalJs(`(()=>{const e=[...document.querySelectorAll('.nested-clip')].find(c=>c.querySelector('b')?.textContent==='A'); if(!e)return null; const r=e.getBoundingClientRect(); return {x:r.x+8,y:r.y+r.height/2};})()`);
  if (clipA) { await click(clipA.x, clipA.y); await sleep(150); }
  const ruler = await evalJs(`(()=>{const e=document.querySelector('.nested-ruler'); if(!e)return null; const r=e.getBoundingClientRect(); return {x:r.x,y:r.y+r.height/2};})()`);
  if (ruler) { await click(ruler.x + 96 + 20 * 4, ruler.y); await sleep(200); }
  const clickedSplit = await evalJs(`(()=>{const b=[...document.querySelectorAll('.nested-breadcrumb-actions button')].find(x=>x.textContent.trim()==='分割'); if(!b)return false; b.click(); return true;})()`);
  await sleep(300);
  const clickedAdd = await evalJs(`(()=>{const b=[...document.querySelectorAll('.nested-breadcrumb-actions button')].find(x=>x.textContent.includes('视频轨')); if(!b)return false; b.click(); return true;})()`);
  await sleep(300);
  const clipsAfterSplit = await evalJs(`[...document.querySelectorAll('.nested-clip')].map(c=>({name:c.querySelector('b')?.textContent,left:c.style.left,width:c.style.width}))`);
  const rowsAfterAdd = await evalJs(`document.querySelectorAll('.nested-row').length`);
  await sleep(400);
  await shot('t3-tab-edit');
  const clickedDelete = await evalJs(`(()=>{const b=[...document.querySelectorAll('.nested-breadcrumb-actions button')].find(x=>x.textContent.trim()==='删除'); if(!b)return false; b.click(); return true;})()`);
  await sleep(300);
  const clipsAfterDelete = await evalJs(`document.querySelectorAll('.nested-clip').length`);
  metrics = { afterMove, afterTrim, viewerAfter, clickedSplit, clickedAdd, clipsAfterSplit, rowsAfterAdd, clickedDelete, clipsAfterDelete };
  await evalJs(`[...document.querySelectorAll('.timeline-tab')].find(b=>b.textContent.includes('主时间线'))?.click()`);
  await sleep(500);
  metrics.closed = await evalJs(`!document.querySelector('.nested-editor') && !!document.querySelector('.timeline-clip.sequence')`);
  await sleep(800);
  await click(rootRect.x, rootRect.y, 2);
  await sleep(500);
  metrics.reopened = await evalJs(`!!document.querySelector('.nested-editor')`);
  metrics.reopenedClips = await evalJs(`[...document.querySelectorAll('.nested-clip')].map(c=>({name:c.querySelector('b')?.textContent,left:c.style.left,width:c.style.width}))`);
  await shot('t3-tab-reopen');
  await evalJs(`[...document.querySelectorAll('.timeline-tab')].find(b=>b.textContent.includes('主时间线'))?.click()`);
}
await shot('t3-tab');
console.log(JSON.stringify({ opened, modal, tabbed, viewerBefore, viewerAfter, metrics, problems }, null, 2));
ws.close();
app.kill();
await sleep(400);
