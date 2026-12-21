import { spawn, execSync } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9540, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const appdata = process.env.APPDATA || '';
rmSync(join(appdata, '1-2-Player', 'session-cache'), { recursive: true, force: true });
mkdirSync(join(appdata, '1-2-Player', 'session-cache'), { recursive: true });
const exe = join(ROOT, 'dist/1-2-Player/1-2-Player.exe');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached: true, stdio: 'ignore', env }); child.unref();
let page = null;
for (let i = 0; i < 80; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {} await sleep(250); }
if (!page) { console.error('no page'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.text || 'exception'); });
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text); return r.result?.result?.value; };
await send('Runtime.enable'); await sleep(2500);
const out = {};
out.importMenu = await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(x=>/导入|Import/.test(x.textContent));if(!b)return [];b.click();await new Promise(r=>setTimeout(r,300));return [...document.querySelectorAll('.import-menu button')].map(x=>x.textContent.trim());})()`);
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/导入|Import/.test(x.textContent));if(b)b.click();})()`); await sleep(300);
out.openSettings = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&/设置|Settings/.test(x.title)||/^设置$/.test(x.textContent.trim()));if(!b)return false;b.click();return true;})()`); await sleep(700);
out.stale = await ev(`(()=>{const t=document.querySelector('.settings-layout');return t?[...t.querySelectorAll('*')].filter(e=>e.children.length===0&&/暂未支持|预留|灰显/.test(e.textContent)).map(e=>e.textContent.trim()).slice(0,10):[];})()`);
out.mayaTab = await ev(`(()=>{const b=[...document.querySelectorAll('.settings-nav button')].find(x=>/Maya/.test(x.textContent));if(!b)return false;b.click();return true;})()`); await sleep(600);
out.apiBridge = await ev(`window.api.getMayaBridgeStatus()`); await sleep(300);
out.enableBridge = await ev(`(()=>{const row=[...document.querySelectorAll('.settings-row')].find(r=>/双向接收|bidirectional/i.test(r.textContent));const cb=row&&row.querySelector('input[type=checkbox]');if(!cb)return 'no-row';if(!cb.checked)cb.click();return cb.checked;})()`); await sleep(1200);
out.bridgeBefore = await ev(`(()=>{const t=document.querySelector('.settings-layout');return t?[...t.querySelectorAll('.badge,button')].map(e=>e.textContent.trim()).filter(Boolean).slice(0,12):[];})()`);
const shotBefore = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(ROOT, 'demo/tools/out/settings-1.2.1.png'), Buffer.from(shotBefore.result.data, 'base64'));
out.disconnectBtn = await ev(`(()=>{const b=[...document.querySelectorAll('.settings-layout button')].find(x=>x.textContent.trim()==='断开');if(!b)return false;b.click();return true;})()`); await sleep(900);
out.bridgeAfter = await ev(`(()=>{const t=document.querySelector('.settings-layout');return t?[...t.querySelectorAll('.badge,button')].map(e=>e.textContent.trim()).filter(Boolean).slice(0,12):[];})()`);
out.problems = problems;
const shot = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(ROOT, 'demo/tools/out/final-check.png'), Buffer.from(shot.result.data, 'base64'));
console.log(JSON.stringify(out, null, 2));
try { ws.close(); } catch {}
try { execSync('taskkill /F /IM 1-2-Player-app.exe /T', { stdio: 'ignore' }); } catch {}
process.exit(0);
