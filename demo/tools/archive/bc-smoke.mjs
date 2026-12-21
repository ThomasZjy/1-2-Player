import { spawn, execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const ROOT = 'D:/dsh-bin/playbacktool';
const EXE = `${ROOT}/dist/1-2-Player/1-2-Player.exe`;
const PORT = 9510;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(EXE, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { env, detached: false, stdio: 'ignore' });
let id = 0; const pending = new Map(); let ws;
const problems = [];
const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
try {
  let targets = [];
  for (let i = 0; i < 60; i++) { try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); targets = list.filter((t) => t.type === 'page'); if (targets.length) break; } catch {} await sleep(300); }
  if (!targets.length) throw new Error('no page');
  ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(m.params.args.map((a) => a.value || a.description).join(' ')); };
  await send('Runtime.enable'); await sleep(3500);
  const out = {};
  out.title = await ev('document.title');
  out.appInfo = await ev('window.api.getAppInfo()');
  out.titleDrag = await ev(`!!document.querySelector('.title-drag')`);
  out.paintBtn = await ev(`!!document.querySelector('.view-controls button[title*="画笔"]') || [...document.querySelectorAll('button')].some(b=>/画笔|Paint/.test(b.textContent))`);
  out.paint = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/画笔|Paint/.test(x.textContent)&&x.closest('.view-controls'));if(!b)return null;b.click();return {active:b.className.includes('active')};})()`); await sleep(400);
  out.palette = await ev(`document.querySelectorAll('.paint-palette button').length`);
  out.gridBtn = await ev(`(()=>{const b=[...document.querySelectorAll('.view-controls button')].find(x=>/宫格|Grid/.test(x.textContent));if(!b)return false;b.click();return true;})()`); await sleep(300);
  out.inspector = await ev(`(()=>{if(document.querySelector('.inspector'))return 'open';const b=[...document.querySelectorAll('button')].find(x=>x.title&&/检查器/.test(x.title));if(!b)return false;b.click();return true;})()`); await sleep(500);
  out.projectTab = await ev(`(()=>{const tabs=[...document.querySelectorAll('.inspector-tabs button')];const b=tabs.find(t=>/工程|Project/.test(t.textContent))||tabs[1];if(!b)return false;b.click();return true;})()`); await sleep(600);
  out.montageOptions = await ev(`(()=>{const s=[...document.querySelectorAll('.inspector select')].find(x=>[...x.options].some(o=>/2×2|2x2/.test(o.textContent)));return s?[...s.options].map(o=>o.textContent.trim()):[];})()`);
  out.montageFields = await ev(`document.querySelectorAll('.montage-fine-row').length`);
  out.settings = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&/设置|Settings/.test(x.title));if(!b)return false;b.click();return true;})()`); await sleep(600);
  out.projectSettings = await ev(`(()=>{const tabs=[...document.querySelectorAll('.settings-nav button')];const b=tabs.find(t=>/工程|Project/.test(t.textContent))||tabs[tabs.length-1];if(!b)return false;b.click();return true;})()`); await sleep(500);
  out.cacheRows = await ev(`[...document.querySelectorAll('.cache-row')].map(r=>r.textContent.trim())`);
  const shot = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${ROOT}/demo/tools/out/bc-smoke.png`, Buffer.from(shot.data, 'base64'));
  out.problems = problems;
  console.log(JSON.stringify(out, null, 2));
} catch (e) { console.log(JSON.stringify({ error: String(e), problems }, null, 2)); }
try { execSync('taskkill /F /IM 1-2-Player-app.exe /T', { stdio: 'ignore' }); } catch {}
process.exit(0);
