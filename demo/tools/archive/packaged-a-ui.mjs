import { spawn, execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9494, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try { execSync('taskkill /F /IM 1-2-Player-app.exe /T', { stdio: 'ignore' }); } catch {}
await sleep(800);
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir, { recursive: true });
const asset = { id: 'a1', frameNumber: 1, originalUrl: `file:///${ROOT}/testdata/seqA/A0001.png`, thumbUrl: `file:///${ROOT}/testdata/seqA/A0001.png`, width: 1280, height: 720, ext: 'png' };
const clip = { id: 'c1', type: 'images', sourceId: 's1', name: 'A', start: 0, duration: 5000, inFrame: 1, outFrame: 5000, holds: { a1: 5000 }, opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0, rotation: 0 }, alignment: 'automatic', disabled: false, blendMode: 'normal', keyframes: [] };
const project = { version: 1, name: 'A 批 UI', width: 1280, height: 720, fpsValue: 24, currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 }, exportRange: null, viewportLayout: 1, viewports: [null], viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }], sources: [{ id: 's1', type: 'images', name: 'A', path: 'A', defaultHold: 5000, fps: 24, width: 1280, height: 720, assets: [asset] }], tracks: [{ id: 't1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clip] }] };
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }), 'utf8');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
await send('Runtime.enable'); await sleep(2500);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(600);break;}await sleep(250);}const t=[...document.querySelectorAll('button')].find(x=>/展开时间线|Show timeline/.test(x.textContent));t?.click();await sleep(300);})()`);
const before = await ev(`(()=>({frame:document.querySelector('.frame-input')?.value,titleDrag:!!document.querySelector('.title-drag'),workspaceSelect:getComputedStyle(document.querySelector('.workspace-select')).display,badge:document.querySelector('.maya-badge')?.textContent,thumb:(()=>{const n=document.querySelector('.timeline-nav');return n?{w:n.getBoundingClientRect().width,h:n.getBoundingClientRect().height}:null})()}))()`);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));const el=document.querySelector('.timeline-scroll');const r=el.getBoundingClientRect();for(let i=0;i<60;i++){el.dispatchEvent(new WheelEvent('wheel',{deltaY:120,ctrlKey:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,bubbles:true,cancelable:true}));await sleep(20);}return true;})()`);
await sleep(500);
const nav = await ev(`(()=>{const el=document.querySelector('.timeline-scroll');const grid=document.querySelector('.timeline-grid');const thumb=document.querySelector('.timeline-thumb');const navEl=document.querySelector('.timeline-nav');const z=document.querySelector('.zoom-label')?.textContent;return {scrollLeft:el.scrollLeft,scrollW:el.scrollWidth,clientW:el.clientWidth,gridW:grid?.getBoundingClientRect().width,thumbW:thumb?.getBoundingClientRect().width,navW:navEl?.getBoundingClientRect().width,zoom:z};})()`);
await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);
const small = await ev(`(()=>{const s=document.querySelector('.workspace-select'),w=document.querySelector('.workspace-switch');return {select:getComputedStyle(s).display,switch:getComputedStyle(w).display,brandSmall:getComputedStyle(document.querySelector('.brand small')).display};})()`);
await send('Emulation.clearDeviceMetricsOverride');
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('demo/tools/out/a-batch-ui.png', Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify({ before, nav, small, problems }, null, 2));
try { child.kill(); } catch {}
try { execSync('taskkill /F /IM 1-2-Player-app.exe /T', { stdio: 'ignore' }); } catch {}
ws.close(); process.exit(0);
