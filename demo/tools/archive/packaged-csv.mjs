import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9466, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const csvPath = join(cacheDir, 'exposure-test.csv');
writeFileSync(csvPath, '\ufeff帧,持续,备注\r\n1,4,hold long\r\n2,3,\r\n4,1,cut\r\n99,5,missing\r\n', 'utf8');
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const files = ['shot-10_0001_v2.png','shot-10_0002_v2.png','shot-10_0003_v2.png','shot-10_0004_v2.png','shot-10_0005_v2.png'];
const assets = files.map((name, i) => { const f = join(ROOT, 'testdata/custom', name); const u = `file:///${f}`; return { id: `a${i+1}`, frameNumber: i+1, name, ext: 'png', path: f, url: u, thumbUrl: u, width: 1920, height: 1080, size: statSync(f).size }; });
const holds = Object.fromEntries(assets.map(a => [a.id, 2]));
const project = {
  version: 1, name: 'CSV 自测', width: 1920, height: 1080, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [{ id: 'src-img', type: 'images', name: 'shot', prefix: 'shot-10_', fps: '24', fpsValue: 24, width: 1920, height: 1080, defaultHold: 2, alignment: 'automatic', assets, missingFrames: [], missingCount: 0 }],
  tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-img', name: 'shot', type: 'images', sourceId: 'src-img', start: 0, duration: 10, inFrame: 1, outFrame: 5, holds }] }],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env, PT_TEST_CSV: csvPath }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? undefined : 1 });
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(700);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>/展开时间线|Show timeline|Expand timeline|タイムラインを表示/.test(x.textContent));t?.click();await sleep(500);})()`);
await ev(`(()=>{if(!document.querySelector('.inspector')){const b=[...document.querySelectorAll('button')].find(x=>(x.title&&/检查器|inspector|インスペクター/i.test(x.title))||/^(检查器|Inspector|インスペクター)$/.test(x.textContent.trim()));b?.click();}return true;})()`); await sleep(400);
const dbg = await ev(`({clips:document.querySelectorAll('.timeline-clip').length, body:document.body.innerText.slice(0,300), buttons:[...document.querySelectorAll('button')].slice(0,12).map(b=>b.textContent.trim())})`);
if (!dbg.clips) { console.log(JSON.stringify({debug:dbg,problems},null,2)); process.exit(0); }
const c = await ev(`(()=>{const c=document.querySelector('.timeline-clip');const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
await mouse('mouseMoved', c.x, c.y, 0); await mouse('mousePressed', c.x, c.y, 1); await sleep(80); await mouse('mouseReleased', c.x, c.y, 0); await sleep(400);
const out = { holdsBefore: await ev(`[...document.querySelectorAll('.hold-input')].map(x=>Number(x.value))`) };
if (!out.holdsBefore.length) {
  out.debug = await ev(`({clips:document.querySelectorAll('.timeline-clip').length, rows:document.querySelectorAll('.hold-row').length, inspector:document.querySelector('.inspector')?.className||'', pane:document.querySelector('.timeline-pane')?.getBoundingClientRect().height||0, buttons:[...document.querySelectorAll('button')].map(b=>[b.textContent.trim(),b.title]).slice(0,25)})`);
  console.log(JSON.stringify(out,null,2)); process.exit(0);
}
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^(导入 CSV|Import CSV|CSV 読み込み)$/.test(x.textContent.trim()));b?.click();return Boolean(b);})()`);
await sleep(1200);
out.holdsAfter = await ev(`[...document.querySelectorAll('.hold-input')].map(x=>Number(x.value))`);
out.message = await ev(`document.querySelector('.hold-bulk')?.innerText.split('\\n').filter(x=>x.startsWith('CSV')).join(' ') || ''`);
out.problems = problems;
await ev(`document.querySelector('.hold-editor')?.scrollIntoView({block:'center'})`); await sleep(300);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('demo/tools/out/packaged-csv.png', Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {} process.exit(0);
