import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9362;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const project = {
  version: 1, name: 'crop-window', width: 1920, height: 1080, fpsValue: 24, currentFrame: 10,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [{ id: 'src-a', type: 'video', name: 'A', path: join(ROOT, 'testdata/sample.mp4'), url: `file:///${ROOT}/testdata/sample.mp4`, proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, width: 640, height: 360, fps: 24, duration: 2, durationFrames: 48, alignment: 'automatic' }],
  tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'a', name: 'A', type: 'video', sourceId: 'src-a', start: 0, duration: 40, inFrame: 0, outFrame: 40 }] }],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env, PT_TEST_WINDOW: 'actual' }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env });
child.unref();
const list = async () => { try { return await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { return []; } };
async function waitTarget(match, timeout = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const target = (await list()).find((t) => t.type === 'page' && match(t));
    if (target) return target;
    await sleep(250);
  }
  throw new Error('target not found');
}
async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map(); const problems = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '');
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await send('Runtime.enable');
  return { ws, send, ev, problems };
}

const openCrop = async (label) => {
  await main.ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('精调裁剪'))?.click()`);
  const target = await waitTarget((t) => t.url.includes('crop=1'));
  const page = await connect(target);
  for (let i = 0; i < 40; i++) { if (await page.ev("!!document.querySelector('.crop-dialog')")) break; await sleep(150); }
  return page;
};
const closeCrop = async (page) => {
  await page.ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='取消')?.click()`);
  await sleep(900);
  return !(await list()).some((t) => t.url.includes('crop=1'));
};
const mainTarget = await waitTarget((t) => !t.url.includes('crop=1'));
const main = await connect(mainTarget);
await sleep(1200);
await main.ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<10;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(!b)break;b.click();await sleep(400);if(document.querySelector('.timeline-clip'))break;}[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'))?.click();await sleep(300);const a=document.querySelector('.timeline-clip');const r=a.getBoundingClientRect();a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:r.x+10,clientY:r.y+10,pointerId:1,button:0}));a.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:r.x+10,clientY:r.y+10,pointerId:1}));await sleep(300);[...document.querySelectorAll('.inspector-tabs button')].find(b=>b.textContent.includes('片段'))?.click();await sleep(300);})()`);
const out = {};
const boundsOf = (page) => page.ev(`({x:window.screenX,y:window.screenY,w:window.outerWidth,h:window.outerHeight})`);
const crop1 = await openCrop();
out.first = await boundsOf(crop1);
await crop1.ev(`(()=>{window.resizeTo(900,540);window.moveTo(300,220);})()`);
await sleep(1000);
out.moved = await boundsOf(crop1);
await crop1.send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/crop-memory-before.png'), Buffer.from(r.data, 'base64'))).catch(() => {});
out.closed1 = await closeCrop(crop1);
out.savedFile = JSON.parse(await (async () => { const fs = await import('node:fs/promises'); return fs.readFile(join(process.env.APPDATA || '', '1-2-Player', 'crop-window.json'), 'utf8'); })());
const crop2 = await openCrop();
out.reopened = await boundsOf(crop2);
await crop2.send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/crop-memory.png'), Buffer.from(r.data, 'base64'))).catch(() => {});
out.closed2 = await closeCrop(crop2);
writeFileSync(join(process.env.APPDATA || '', '1-2-Player', 'crop-window.json'), JSON.stringify({ x: 99999, y: 99999, width: 900, height: 540 }), 'utf8');
const crop3 = await openCrop();
out.bogus = await boundsOf(crop3);
out.closed3 = await closeCrop(crop3);
out.problems = [...main.problems, ...crop1.problems, ...crop2.problems, ...crop3.problems];
console.log(JSON.stringify(out, null, 2));
try { main.ws.close(); } catch {}
process.exit(0);
