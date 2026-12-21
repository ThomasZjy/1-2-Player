// 连接已在运行的 Electron（--remote-debugging-port），截图并收集控制台错误。
// 用法：node demo/tools/app-shot.mjs [port] [outName]
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.argv[2] || '9333';
const outName = process.argv[3] || 'app.png';
const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('no page target');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => ws.addEventListener('open', res, { once: true }) || ws.addEventListener('error', rej, { once: true }));

let seq = 0;
const pending = new Map();
const consoleLines = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    if (msg.params.type === 'error' || msg.params.type === 'warning') consoleLines.push(`[${msg.params.type}] ${text}`);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleLines.push(`[exception] ${msg.params.exceptionDetails?.text || ''}`);
  } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    consoleLines.push(`[log] ${msg.params.entry.text}`);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await new Promise((r) => setTimeout(r, 2500));

const info = await send('Runtime.evaluate', {
  expression: `(() => {
    const text = document.body ? document.body.innerText : '';
    const canvas = document.querySelector('canvas');
    return {
      title: document.title,
      size: [innerWidth, innerHeight],
      text: text.slice(0, 400),
      canvas: canvas ? [canvas.width, canvas.height] : null,
      clips: document.querySelectorAll('.timeline-clip').length,
      tracks: document.querySelectorAll('.track').length,
    };
  })()`,
  returnByValue: true,
});
const shot = await send('Page.captureScreenshot', { format: 'png' });
const outPath = join(outDir, outName);
writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify({ url: page.url, info: info.result.value, console: consoleLines.slice(0, 20), out: outPath }, null, 2));
ws.close();
