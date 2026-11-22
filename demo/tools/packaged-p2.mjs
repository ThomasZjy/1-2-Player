import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = 'D:/dsh-bin/playbacktool';
const PORT = 9447;
const APPDATA = path.join(os.homedir(), 'AppData/Roaming/1-2-Player');
const SESSION = path.join(APPDATA, 'session-cache/session.json');
fs.mkdirSync(path.dirname(SESSION), { recursive: true });
fs.writeFileSync(SESSION, JSON.stringify({ savedAt: Date.now(), project: {
  version: 1, name: '快捷键性能自测', fps: '24', fpsValue: 24, width: 1280, height: 720,
  crop: { left: 0, top: 0, right: 0, bottom: 0 },
  sources: [{ id: 's', type: 'images', name: 'A', path: 'A', defaultHold: 1, fps: 24, width: 1280, height: 720, assets: [{ id: 'a1', frameNumber: 1, originalUrl: 'file:///D:/dsh-bin/playbacktool/testdata/seqA/A0001.png', thumbUrl: 'file:///D:/dsh-bin/playbacktool/testdata/seqA/A0001.png', width: 1280, height: 720, ext: 'png' }] }],
  tracks: [{ id: 'video-1', name: '视频 1', type: 'video', muted: false, volume: 100, clips: [{ id: 'c1', sourceId: 's', type: 'images', name: 'A', start: 0, duration: 72, inFrame: 1, outFrame: 1, opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 }, transform: { scale: 1, x: 0, y: 0 }, keyframes: [], holds: { a1: 72 } }] }],
  currentFrame: 0, exportRange: null, viewportLayout: 1, viewports: [null, null, null, null], markers: [],
} }));

const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(path.join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, env, detached: true, stdio: 'ignore' }); child.unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function target() { for (let i = 0; i < 60; i += 1) { try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = list.find((x) => x.type === 'page' && x.url.includes('index.html')); if (p) return p; } catch {} await sleep(400); } throw new Error('no CDP'); }
const page = await target();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
const send = (method, params = {}) => { const id = ++seq; ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => pending.set(id, { resolve, reject })); };
async function ev(expression) { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; }
const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
async function clickText(pattern) {
  const box = await ev(`(()=>{const el=[...document.querySelectorAll('button')].find(x=>new RegExp(${JSON.stringify(pattern)}).test((x.textContent||'').trim()));if(!el)return null;const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  if (!box) return false;
  await mouse('mousePressed', box.x, box.y); await mouse('mouseReleased', box.x, box.y); await sleep(250); return true;
}
await send('Runtime.enable'); await sleep(3000);
for (let i = 0; i < 20; i += 1) { if (await clickText('^(恢复|Recover|Restore|復元)$')) break; await sleep(300); }
await sleep(600);
const out = {};
out.settingsOpen = await clickText('^(设置|Settings|設定)$');
await sleep(500);
out.keysTab = await clickText('^(快捷键|Shortcuts|ショートカット)$');
await sleep(400);
out.firstValueBefore = await ev(`document.querySelector('.shortcut-capture')?.textContent`);
// click first capture then send ArrowLeft (used by framePrev)
out.captureClicked = await ev(`(()=>{const b=document.querySelector('.shortcut-capture');b?.click();b?.focus();return document.activeElement===b;})()`);
await sleep(150);
await ev(`(()=>{const b=document.querySelector('.shortcut-capture');b.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));})()`);
await sleep(300);
out.warning = await ev(`document.querySelector('.shortcut-warning')?.textContent || null`);
out.valueAfterConflict = await ev(`document.querySelector('.shortcut-capture')?.textContent`);
// set Ctrl+Q (free)
out.captureClicked2 = await ev(`(()=>{const b=document.querySelector('.shortcut-capture');b?.click();b?.focus();return true;})()`);
await sleep(150);
await ev(`(()=>{const b=document.querySelector('.shortcut-capture');b.dispatchEvent(new KeyboardEvent('keydown',{key:'q',ctrlKey:true,bubbles:true,cancelable:true}));})()`);
await sleep(400);
out.valueAfterCustom = await ev(`document.querySelector('.shortcut-capture')?.textContent`);
out.warningAfterCustom = await ev(`document.querySelector('.shortcut-warning')?.textContent || null`);
out.reset = await clickText('^(恢复默认|Restore defaults|既定値に戻す)$');
await sleep(300);
out.valueAfterReset = await ev(`document.querySelector('.shortcut-capture')?.textContent`);
// performance toggle
out.perfTab = await clickText('^(性能|Performance|パフォーマンス)$');
await sleep(400);
out.perfCheck = await ev(`(()=>{const rows=[...document.querySelectorAll('.settings-row')];const row=rows.find(x=>/性能面板|performance panel|パフォーマンスパネル/i.test(x.textContent||''));const c=row?.querySelector('input[type=checkbox]');if(!c)return null;if(!c.checked)c.click();return c.checked;})()`);
await sleep(300);
await clickText('^(保存设置|Save settings|設定を保存)$');
await sleep(600);
out.perfPanel = await ev(`!!document.querySelector('.perf-panel')`);
// play 2.2s
await ev(`document.querySelector('.play-btn')?.click()`);
await sleep(2300);
out.perfText = await ev(`document.querySelector('.perf-panel')?.innerText || null`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(ROOT, 'demo/tools/out/packaged-p2.png'), Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {} process.exit(0);
