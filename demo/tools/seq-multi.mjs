import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9619, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const userData = join(ROOT, 'demo/tools/out/bench-userdata');
const cacheDir = join(userData, 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const vp = 'D:/dsh-bin/playbacktool/testdata/bench-seq.mp4';
const vp2 = 'D:/dsh-bin/playbacktool/testdata/bench-bars.mp4';
const video = { id: 'src-v', type: 'video', name: 'bench-seq', path: vp, url: 'file:///D:/dsh-bin/playbacktool/testdata/bench-seq.mp4', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 20, durationFrames: 500, fps: 25, width: 1280, height: 720, alignment: 'automatic' };
const video2 = { ...video, id: 'src-w', name: 'bench-bars', path: vp2, url: 'file:///D:/dsh-bin/playbacktool/testdata/bench-bars.mp4' };
const project = { version: 1, name: '顺序解码多段', width: 1280, height: 720, fps: '25', fpsValue: 25, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }], sources: [video, video2], tracks: [
  { id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [
    { ...cb, id: 'clip-a', name: 'A', type: 'video', sourceId: 'src-v', start: 0, duration: 250, inFrame: 0, outFrame: 499 },
    { ...cb, id: 'clip-b', name: 'B', type: 'video', sourceId: 'src-w', start: 250, duration: 250, inFrame: 0, outFrame: 499 },
  ] },
] };
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env, PT_USER_DATA: userData }; delete env.ELECTRON_RUN_AS_NODE;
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
await ev('window.__PT_DISABLE_DIRECT=true');
  if (process.env.PT_SEQ_OFF) await ev('window.__PT_SEQ_OFF=true');
const out = { clips: await ev(`document.querySelectorAll('.timeline-clip').length`) };
try {
  await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^(导出|Export|書き出し)$/.test(x.textContent.trim())&&!x.closest('.settings-modal'));b?.click();return true;})()`); await sleep(700);
  out.dialog = await ev(`!!document.querySelector('.export-modal')`);
  // 0=format, then prores profile appears, then burn-in
  await ev(`(()=>{const s=document.querySelectorAll('.export-modal select')[0];const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;set.call(s,'mov');s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`); await sleep(500);
  out.selects = await ev(`[...document.querySelectorAll('.export-modal select')].map(s=>s.value)`);
  out.burnSet = await ev(`(()=>{const ss=document.querySelectorAll('.export-modal select');for(const s of ss){const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;if([...s.options].some(o=>o.value==='none')){set.call(s,'none');s.dispatchEvent(new Event('change',{bubbles:true}));} }return [...ss].map(s=>s.value);})()`);
  await sleep(300);
  out.pathSet = await ev(`(()=>{const i=document.querySelector('.export-modal .text-input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'D:/dsh-bin/playbacktool/demo/tools/out/bench-multi.mov');i.dispatchEvent(new Event('input',{bubbles:true}));return i.value;})()`);
  out.audioUncheck = await ev(`(()=>{const labels=[...document.querySelectorAll('.export-modal label')];const r=labels.find(x=>x.querySelector('input[type=checkbox]')&&/音频|audio|音声/i.test(x.textContent));if(!r)return null;const c=r.querySelector('input[type=checkbox]');c.click();return !c.checked;})()`);
  out.path = await ev(`document.querySelector('.export-path-full')?.textContent`);
  out.startedAt = Date.now();
  await ev(`(()=>{const b=[...document.querySelectorAll('.export-modal .primary-btn')].find(x=>/开始导出|Start export|書き出し開始/.test(x.textContent));b?.click();return true;})()`);
  let done = null;
  for (let i = 0; i < 3600; i++) { await sleep(1000); if (i % 10 === 0) { try { const t = spawnSync('tasklist', ['/FI','IMAGENAME eq playbacktool.exe','/FO','CSV','/NH'], {encoding:'utf8'}); const m = /"([0-9,]+ K)"/.exec(t.stdout); if (m) out.peakMemoryKB = Math.max(out.peakMemoryKB||0, Number(m[1].replace(/[^0-9]/g,''))); } catch {} } done = await ev(`(()=>{const s=document.querySelector('.success-line');const e=document.querySelector('.error-line');return {success:s?s.textContent:null,error:e?e.textContent:null};})()`); if (done.success || done.error) break; }
  out.result = done;
  out.problems = problems; out.elapsedSeconds = (Date.now() - out.startedAt) / 1000;
  const m = done.success && done.success.match(/[A-Za-z]:\\[^\n]+\.mov/);
  out.mov = m ? m[0] : null;
  if (out.mov) {
    const r = spawnSync(join(ROOT, 'resources/ffmpeg/ffmpeg.exe'), ['-hide_banner', '-i', out.mov], { encoding: 'utf8' });
    out.probe = r.stderr.split('\n').filter(l => /Duration|Stream/.test(l)).join(' | ');
    spawnSync(join(ROOT, 'resources/ffmpeg/ffmpeg.exe'), ['-y', '-ss', '1', '-i', out.mov, '-frames:v', '1', join(ROOT, 'demo/tools/out/bench-frame.png')], { encoding: 'utf8' });
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(ROOT, 'demo/tools/out/bench-multi.png'), Buffer.from(shot.data, 'base64'));
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; out.elapsedSeconds = (Date.now() - out.startedAt) / 1000; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
