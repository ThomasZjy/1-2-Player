// 通用 CDP 驱动：连到已开启 --remote-debugging-port 的 Electron 页面。
// 用法示例：
//   node demo/tools/cdp-drive.mjs --wait 2000 --click-text "恢复" --eval "document.title" --shot loaded.png
//   node demo/tools/cdp-drive.mjs --eval-file tmp/step.js --shot step.png
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
};
const port = opt('--port', '9333');
const waitMs = Number(opt('--wait', '0'));
const clickText = opt('--click-text');
const evalExpr = opt('--eval');
const evalFile = opt('--eval-file');
const shotName = opt('--shot');
const clickCoord = opt('--click');
const dragCoord = opt('--drag');

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
if (!page) throw new Error('no page target');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', rej, { once: true });
});

let seq = 0;
const pending = new Map();
const problems = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    problems.push(`[exception] ${msg.params.exceptionDetails?.text || ''} ${msg.params.exceptionDetails?.exception?.description || ''}`);
  } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    problems.push(`[log] ${msg.params.entry.text}`);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text + ' ' + (res.exceptionDetails.exception?.description || ''));
  return res.result.value;
};

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');

if (waitMs) await new Promise((r) => setTimeout(r, waitMs));

if (clickText) {
  await evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(clickText)});
    if (!el) return 'not-found';
    el.click();
    return 'clicked';
  })()`);
  await new Promise((r) => setTimeout(r, 1200));
}

const mouse = (type, x, y, button, buttons, modifiers = 0) => send('Input.dispatchMouseEvent', { type, x, y, button, buttons, modifiers, clickCount: 1 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (clickCoord) {
  const [x, y] = clickCoord.split(',').map(Number);
  await mouse('mousePressed', x, y, 'left', 1);
  await mouse('mouseReleased', x, y, 'left', 0);
  await sleep(450);
}

if (dragCoord) {
  const [x1, y1, x2, y2, modifiers = '0'] = dragCoord.split(',');
  const mod = Number(modifiers);
  await mouse('mousePressed', Number(x1), Number(y1), 'left', 1, mod);
  await sleep(120);
  const steps = 8;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await mouse('mouseMoved', Number(x1) + (Number(x2) - Number(x1)) * t, Number(y1) + (Number(y2) - Number(y1)) * t, 'left', 1, mod);
    await sleep(30);
  }
  await mouse('mouseReleased', Number(x2), Number(y2), 'left', 0, mod);
  await sleep(500);
}

let value = null;
if (evalExpr) value = await evaluate(evalExpr);
if (evalFile) value = await evaluate(readFileSync(evalFile, 'utf8'));

let shotPath = null;
if (shotName) {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  shotPath = join(outDir, shotName);
  writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
}

console.log(JSON.stringify({ value, problems: problems.slice(0, 15), shot: shotPath }, null, 2));
ws.close();
