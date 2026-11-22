import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9384, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'dist/1-2-Player/1-2-Player.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 100; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
console.log('page', page && page.url);
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res) => ws.addEventListener('open', res, { once: true }));
let seq = 0; const pending = new Map(); const logs = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.args.map(a => a.value || a.description).join(' ')); else if (m.method === 'Runtime.exceptionThrown') logs.push('EX:' + (m.params.exceptionDetails?.exception?.description || '')); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
await send('Runtime.enable'); await sleep(3500);
const out = {};
out.body = await ev(`document.body.innerText.slice(0,300)`);
out.buttons = await ev(`[...document.querySelectorAll('button')].map(b=>b.textContent.trim()).slice(0,30)`);
out.url = await ev(`location.href`);
out.api = await ev(`Object.keys(window.api?.p1 || {})`);
out.sessionGet = await ev(`window.api?.p1?.loadSession?.().then?.(x=>x) ?? 'no'`);
await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('恢复'));if(b){b.click();return true}return false})()`);
await sleep(1500);
out.after = await ev(`({clips:document.querySelectorAll('.timeline-clip').length, body:document.body.innerText.slice(0,120)})`);
out.logs = logs.slice(-15);
console.log(JSON.stringify(out, null, 2));
ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 300);
