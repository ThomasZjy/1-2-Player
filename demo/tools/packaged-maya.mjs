import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import net from 'node:net';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9482, BRIDGE = 17896;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const appdata = join(process.env.APPDATA || '', '1-2-Player');
const cacheDir = join(appdata, 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const settingsFile = join(appdata, 'settings.json');
let settings = {};
try { settings = JSON.parse(readFileSync(settingsFile, 'utf8')); } catch {}
settings.maya = { ...(settings.maya || {}), enabled: true, host: '127.0.0.1', port: 17890, offset: 2, autoReconnect: false, bidirectional: true, bridgePort: BRIDGE };
writeFileSync(settingsFile, JSON.stringify(settings, null, 2), 'utf8');
const img = join(ROOT, 'testdata/seqA/A0001.png'); const u = `file:///${img}`;
const cb = { opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [] };
const project = { version: 1, name: 'Maya 双向自测', width: 1280, height: 720, fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 's', type: 'images', name: 'A', path: 'A', defaultHold: 2, fpsValue: 24, width: 1280, height: 720, assets: [{ id: 'a1', frameNumber: 1, name: 'A0001.png', ext: 'png', path: img, url: u, thumbUrl: u, width: 1280, height: 720, size: statSync(img).size }] }], tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...cb, id: 'c1', name: 'A', type: 'images', sourceId: 's', start: 0, duration: 100, inFrame: 1, outFrame: 1, holds: { a1: 100 } }] }] };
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
const mouse = (type, x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? undefined : 1 });
await send('Runtime.enable'); await sleep(4000);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(800);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>/展开时间线|Show timeline|Expand timeline|タイムラインを表示/.test(x.textContent));t?.click();await sleep(500);})()`);
const shot2 = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync('demo/tools/out/packaged-maya.png', Buffer.from(shot2.data,'base64'));
const out = { restored: await ev(`document.querySelectorAll('.timeline-clip').length`) };
out.bridge = await ev(`window.api.getMayaBridgeStatus()`);
const mock = { received: [], frameAtInbound: null };
const sock = net.connect(BRIDGE, '127.0.0.1'); await new Promise((res, rej) => { sock.once('connect', res); sock.once('error', rej); });
let buf = '';
sock.on('data', (chunk) => { buf += chunk.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue; try { mock.received.push(JSON.parse(line)); } catch {} } });
await sleep(300);
out.welcome = mock.received.slice();
sock.write(JSON.stringify({ type: 'hello', app: 'maya' }) + '\n');
sock.write(JSON.stringify({ type: 'frame', frame: 42 }) + '\n');
await sleep(900);
out.frameAfterInbound = await ev(`document.querySelector('.frame-input')?.value || document.querySelector('.frame-number')?.textContent || ''`);
out.hudAfterInbound = await ev(`document.querySelector('.viewer-hud')?.innerText || document.querySelector('.viewer-meta')?.innerText || ''`);
const clip = await ev(`(()=>{const c=document.querySelector('.timeline-clip');if(!c)return null;const r=c.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
if (clip) {
  const x = clip.x + clip.w * 0.62, y = clip.y + clip.h + 12;
  await mouse('mouseMoved', x, y, 0); await mouse('mousePressed', x, y, 1); await sleep(60); await mouse('mouseReleased', x, y, 0);
}
for (let i = 0; i < 20; i++) { if (mock.received.some((m) => m.type === 'goto')) break; await sleep(150); }
out.gotoMessages = mock.received.filter((m) => m.type === 'goto');
out.frameAfterSeek = await ev(`(document.body.innerText.match(/Frame (\\d+)/)||[])[1] || ''`);
out.problems = problems;
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&/设置|settings/i.test(x.title));b?.click();return true;})()`); await sleep(500);
await ev(`(()=>{const n=[...document.querySelectorAll('.settings-nav button, .settings-nav a')].find(x=>/Maya/i.test(x.textContent));n?.click();return true;})()`); await sleep(700);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('demo/tools/out/maya-bridge.png', Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify(out, null, 2));
sock.destroy(); ws.close(); try { process.kill(-child.pid); } catch {} process.exit(0);
