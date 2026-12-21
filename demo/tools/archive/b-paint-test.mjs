import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/'); const PORT = Number(process.env.P12_PORT || 9501); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache'); mkdirSync(cacheDir, { recursive: true });
const file = join(ROOT, 'testdata/png/alpha.png').replace(/\//g, '\\'); const url = `file:///D:/dsh-bin/playbacktool/testdata/png/alpha.png`;
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const project = { version: 1, name: 'B 画笔自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 's1', type: 'images', name: 'alpha', prefix: '', fps: '24', fpsValue: 24, width: 400, height: 300, defaultHold: 48, alignment: 'automatic', assets: [{ id: 'a1', frameNumber: 1, name: 'alpha.png', ext: 'png', path: file, url, thumbUrl: url, width: 400, height: 300, size: statSync('testdata/png/alpha.png').size }], missingFrames: [], missingCount: 0 }], tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'c1', name: 'alpha', type: 'images', sourceId: 's1', start: 0, duration: 48, inFrame: 1, outFrame: 1, holds: { a1: 48 } }] }] };
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const exe = process.env.P12_EXE || join(ROOT, 'runtime/playbacktool.exe');
const child = spawn(exe, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null; for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(900);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>/展开时间线|Show timeline/.test(x.textContent));t?.click();await sleep(500);})()`);
const out = { clips: await ev(`document.querySelectorAll('.timeline-clip').length`) };
try {
  out.inspector = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&/检查器/.test(x.title));if(!b)return false;b.click();return true;})()`); await sleep(500);
  out.paintBtn = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='画笔');if(!b)return false;b.click();return true;})()`); await sleep(300);
  out.palette = await ev(`document.querySelectorAll('.paint-palette .mini-btn').length`);
  const rect = await ev(`(()=>{const c=document.querySelector('.viewport-cell');const r=c.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
  const x1 = rect.x + rect.w * 0.3, y1 = rect.y + rect.h * 0.35, x2 = rect.x + rect.w * 0.7, y2 = rect.y + rect.h * 0.6;
  await mouse('mousePressed', x1, y1); for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8); await sleep(30); } await mouse('mouseReleased', x2, y2); await sleep(500);
  out.tab = await ev(`(()=>{if(!document.querySelector('.inspector')){const open=[...document.querySelectorAll('button')].find(x=>x.title&&/检查器/.test(x.title));open?.click();}const tabs=[...document.querySelectorAll('.inspector-tabs button')];const b=tabs[tabs.length-1];if(!b)return false;b.click();return true;})()`); await sleep(400);
  out.annotationRows = await ev(`document.querySelectorAll('.annotation-row').length`);
  out.annotationText = await ev(`document.querySelector('.annotation-list')?.textContent?.trim() || ''`);
  await send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out/b-paint.png'), Buffer.from(r.data, 'base64')));
  out.problems = problems;
  const sess = JSON.parse(readFileSync(join(cacheDir, 'session.json'), 'utf8'));
  out.sessionAnnotations = sess?.project?.annotations?.length ?? null;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2)); ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
