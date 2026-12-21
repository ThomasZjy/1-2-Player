import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const PORT = 9340;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn('D:/dsh-bin/playbacktool/dist/1-2-Player/1-2-Player.exe', ['--no-sandbox', `--remote-debugging-port=${PORT}`], { detached: true, stdio: 'ignore', env });
child.unref();
let page = null;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find((t) => t.type === 'page'); if (page) break; } catch {}
}
if (!page) { console.error('no page'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res) => ws.addEventListener('open', res, { once: true }));
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(m.params.args.map((a) => a.value || a.description).join(' '));
});
const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
await send('Runtime.enable'); await sleep(1500);
const out = await evaluate(`(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clickText = (t) => { const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t); el?.click(); return !!el; };
  const out = {};
  out.url = location.href;
  out.recovered = clickText('恢复');
  await sleep(1500);
  clickText('展开时间线');
  if (!document.querySelector('.inspector')) clickText('检查器');
  await sleep(700);
  out.clips = document.querySelectorAll('.timeline-clip').length;
  out.ruler = [...document.querySelectorAll('.ruler span')].slice(0, 3).map((e) => e.textContent);
  out.inspector = document.querySelector('.inspector')?.innerText.slice(0, 120);
  return out;
})()`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync('D:/dsh-bin/playbacktool/demo/tools/out/packaged-batch2.png', Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify({ out, problems }, null, 2));
ws.close();
process.exit(0);
