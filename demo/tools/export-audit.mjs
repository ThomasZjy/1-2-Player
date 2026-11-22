import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/'), PORT = 9415, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
rmSync(cacheDir, { recursive: true, force: true }); mkdirSync(cacheDir, { recursive: true });
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true })).result.value;
await send('Runtime.enable'); await sleep(3500);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Export')?.click()`);
await sleep(1000);
const info = await ev(`(()=>{const text=document.body.innerText; const cjk=(text.match(/[\\u4e00-\\u9fff]/g)||[]).length; const words=[...new Set(text.match(/[\\u4e00-\\u9fff]+/g)||[])]; return {cjk,words,hasDialog:!!document.querySelector('.export-dialog,.modal')};})()`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(ROOT, 'demo/tools/out/i18n-en-export.png'), Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify(info, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 400);
