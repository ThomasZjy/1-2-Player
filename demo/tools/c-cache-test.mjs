import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/'); const PORT = 9505; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const appData = join(process.env.APPDATA || '', '1-2-Player');
for (const [dir, name, size] of [['cache/videos-test', 'a.bin', 1024 * 1024], ['psd-cache', 'x.png', 512 * 1024], ['waveforms', 'y.json', 200 * 1024], ['cache/p1-export', 'z.mov', 1024 * 1024], ['session-cache', 's.json', 10 * 1024]]) {
  mkdirSync(join(appData, dir), { recursive: true }); writeFileSync(join(appData, dir, name), Buffer.alloc(size));
}
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null; for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.log(JSON.stringify({ error: 'no page' })); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || ''); });
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const shot = (name) => send('Page.captureScreenshot', { format: 'png' }).then((r) => writeFileSync(join(ROOT, 'demo/tools/out', name), Buffer.from(r.data, 'base64')));
await send('Runtime.enable'); await sleep(3500);
const out = {};
try {
  out.settings = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/设置|Settings|設定/.test(x.title))||[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='设置');if(!b)return false;b.click();return true;})()`); await sleep(700);
  out.projectTab = await ev(`(()=>{const tabs=[...document.querySelectorAll('.settings-nav button')];const b=tabs.find(t=>/工程|Project|プロジェクト/.test(t.textContent))||tabs[tabs.length-1];if(!b)return false;b.click();return true;})()`); await sleep(900);
  out.rows = await ev(`[...document.querySelectorAll('.cache-row')].map(r=>r.textContent.trim())`);
  out.total = await ev(`document.querySelector('.cache-row.total')?.textContent?.trim() || ''`);
  await ev(`document.querySelector('.cache-cleaner')?.scrollIntoView({block:'center'})`); await sleep(400);
  await shot('c-cache.png');
  await ev(`(()=>{const rows=[...document.querySelectorAll('.cache-row')];const r=rows.find(x=>x.textContent.includes('PSD'));const b=r?.querySelector('button');b?.click();return !!b;})()`); await sleep(800);
  out.afterOne = await ev(`[...document.querySelectorAll('.cache-row')].map(r=>r.textContent.trim())`);
  await ev(`(()=>{const b=[...document.querySelectorAll('.cache-cleaner button')].find(x=>/清理全部|Clear all/.test(x.textContent));b?.click();return !!b;})()`); await sleep(900);
  out.afterAll = await ev(`[...document.querySelectorAll('.cache-row')].map(r=>r.textContent.trim())`);
  await shot('c-cache-cleared.png');
  out.problems = problems;
} catch (err) { out.error = String(err && err.message || err); out.problems = problems; }
console.log(JSON.stringify(out, null, 2)); ws.close(); try { process.kill(-child.pid); } catch {}
setTimeout(() => process.exit(0), 500);
