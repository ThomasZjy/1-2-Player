import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readdirSync, statSync, copyFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
const MODE = process.argv[2] || 'default'; const FMT = process.argv[3] || 'png';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9481;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const img = join(ROOT, 'testdata/png/alpha.png');
const u = `file:///${img}`;
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const project = {
  version: 1, name: `PNG ${MODE}`, width: 640, height: 360, fpsValue: 24, currentFrame: 0,
  crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1,
  viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [{ id: 'src-img', type: 'images', name: 'alpha', prefix: 'alpha', fps: '24', fpsValue: 24, width: 400, height: 300, defaultHold: 1, alignment: 'automatic', assets: [{ id: 'a1', frameNumber: 1, name: 'alpha.png', ext: 'png', path: img, url: u, thumbUrl: u, width: 400, height: 300, size: statSync(img).size, hasAlpha: true }], missingFrames: [], missingCount: 0 }],
  tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-img', name: 'alpha', type: 'images', sourceId: 'src-img', start: 0, duration: 1, inFrame: 1, outFrame: 1, holds: { a1: 1 } }] }],
};
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(800);break;}await sleep(250);}})()`);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){if(document.querySelector('.timeline-clip'))return true;await sleep(300);}return false;})()`);
const out = { mode: MODE }; const startedAt = Date.now();
out.open = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^(导出|Export|書き出し)$/.test(x.textContent.trim()));b?.click();return Boolean(b);})()`);
await sleep(800);
out.hasModal = await ev(`Boolean(document.querySelector('.export-modal'))`);
if (!out.hasModal) { console.log(JSON.stringify({ ...out, problems }, null, 2)); process.exit(0); }
await sleep(1600);
out.setPng = await ev(`(()=>{const s=[...document.querySelectorAll('.export-modal select')].find(x=>[...x.options].some(o=>o.value==='png'));if(!s)return false;s.value='${FMT}';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
await sleep(600);
if (MODE === 'custom') {
  out.custom = await ev(`(()=>{
    const a=document.querySelector('[data-png-alpha]'); if(a&&!a.checked)a.click();
    const d=document.querySelector('[data-png-depth]'); if(d){d.value='16';d.dispatchEvent(new Event('change',{bubbles:true}));}
    const c=document.querySelector('[data-png-color]'); if(c){c.value='linear';c.dispatchEvent(new Event('change',{bubbles:true}));}
    return {alpha:Boolean(a),depth:Boolean(d),color:Boolean(c)};
  })()`);
  await sleep(400);
}
for (let i = 0; i < 20; i++) { const v = await ev(`document.querySelector('.export-path-full')?.textContent || document.querySelector('.export-modal input[type=text]')?.value || ''`); if (v && v !== '尚未选择路径') { out.path = v; break; } await sleep(300); }
await sleep(1500);
out.checkedAtExport = await ev(`({alpha:document.querySelector('[data-png-alpha]')?.checked, depth:document.querySelector('[data-png-depth]')?.value, color:document.querySelector('[data-png-color]')?.value})`);
const dir = await ev(`window.api.defaultPngDir()`);
out.dir = dir;
const before = new Set();
out.exportClick = await ev(`(()=>{const m=document.querySelector('.export-modal');const b=[...m.querySelectorAll('button.primary-btn')].find(x=>/导出|Start export|Export|書き出し/i.test(x.textContent));if(!b)return false;b.click();return true;})()`);
for (let i = 0; i < 120; i++) { const done = await ev(`document.querySelector('.success-line')?.innerText || ''`); if (done) { out.done = done; break; } const err = await ev(`document.querySelector('.export-modal .error-line')?.innerText || ''`); if (err) { out.error = err; break; } await sleep(500); }
const walk = (d) => existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]) : [];
const files = walk(dir).filter((f) => f.toLowerCase().endsWith('.' + (FMT==='exr'?'exr':FMT==='tiff'?'tif':'png')) && !before.has(f) && statSync(f).mtimeMs > startedAt);
out.newFiles = files.map((f) => f.replace(dir, ''));
if (files.length) {
  const src = files[files.length - 1];
  const dst = `demo/tools/out/${FMT}-${MODE}.${FMT==='tiff'?'tif':FMT}`;
  copyFileSync(src, dst);
  out.saved = dst;
}
out.problems = problems;
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(`demo/tools/out/${FMT}-export-${MODE}.png`, Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {} process.exit(0);
