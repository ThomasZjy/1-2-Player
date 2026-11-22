import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9431, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const audioPath = join(ROOT, 'testdata/av.mp4');
const src = { id: 'src-a', type: 'audio', name: 'av', path: audioPath, url: `file:///${audioPath}`, duration: 3, durationFrames: 72, fps: 24, width: 0, height: 0, waveformUrl: null, waveformPath: null };
const project = { version: 1, name: '导出音频自测', width: 640, height: 360, fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }], sources: [src], tracks: [ { id: 't1', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'clip-a', name: 'av', type: 'audio', sourceId: 'src-a', start: 0, duration: 48, inFrame: 0, outFrame: 47, fadeIn: 12, fadeOut: 12 }] } ] };
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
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
const out = { clips: await ev(`document.querySelectorAll('.timeline-clip').length`) };
try {
  await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^(导出|Export|書き出し)$/.test(x.textContent.trim())&&!x.closest('.settings-modal'));b?.click();return true;})()`); await sleep(800);
  out.dialog = await ev(`!!document.querySelector('.export-modal')`);
  await ev(`(()=>{const b=[...document.querySelectorAll('.export-modal button')].find(x=>/可写目录|Writable folder|書き出し先/.test(x.textContent));b?.click();return true;})()`); await sleep(800);
  out.path = await ev(`document.querySelector('.export-path-full')?.textContent`);
  await ev(`(()=>{const b=[...document.querySelectorAll('.export-modal .primary-btn')].find(x=>/开始导出|Start export|書き出し開始/.test(x.textContent));b?.click();return true;})()`);
  let done = null;
  for (let i = 0; i < 120; i++) { await sleep(500); done = await ev(`(()=>{const s=document.querySelector('.success-line');const e=document.querySelector('.error-line');const st=document.querySelector('.export-modal .muted.small')?.textContent;return {success:s?s.textContent:null,error:e?e.textContent:null,status:st};})()`); if (done.success || done.error) break; }
  out.result = done;
  const m = done.success && done.success.match(/[A-Za-z]:\\[^\s]+\.mov/);
  out.mov = m ? m[0] : null;
  if (out.mov && existsSync(out.mov)) {
    const r = spawnSync(join(ROOT, 'resources/ffmpeg/ffmpeg.exe'), ['-hide_banner', '-i', out.mov], { encoding: 'utf8' });
    out.probe = r.stderr.split('\n').filter(l => /Duration|Audio:|Video:/.test(l)).join(' | ');
  }
  out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
