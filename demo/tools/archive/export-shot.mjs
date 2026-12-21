// 打开导出对话框并截图，读取质量/编码器控件状态。
// 用法：node demo/tools/export-shot.mjs [port] [outName]
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.argv[2] || '9334';
const outName = process.argv[3] || 'day1-export-dialog.png';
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
    if (msg.params.type === 'error') consoleLines.push(`[error] ${text}`);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleLines.push(`[exception] ${msg.params.exceptionDetails?.text || ''}`);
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
await send('Page.enable');
await new Promise((r) => setTimeout(r, 1500));

const clicked = await evaluate(`(() => {
  const buttons = Array.from(document.querySelectorAll('button'));
  const target = buttons.find((b) => /导出|Export/.test(b.textContent || '') && !b.disabled);
  if (!target) return { ok: false, buttons: buttons.map((b) => (b.textContent || '').trim()).slice(0, 40) };
  target.click();
  return { ok: true, label: (target.textContent || '').trim(), cls: target.className };
})()`);
await new Promise((r) => setTimeout(r, 1200));

const state = await evaluate(`(() => {
  const dialog = document.querySelector('.modal, [role="dialog"]') || document.body;
  const crf = document.querySelector('[data-mov-crf]');
  const preset = document.querySelector('[data-mov-preset]');
  const encoder = document.querySelector('[data-encoder]');
  const format = document.querySelector('select');
  return {
    visible: !!document.querySelector('.modal, [role="dialog"]'),
    text: (dialog.innerText || '').slice(0, 900),
    crf: crf ? crf.value : null,
    preset: preset ? preset.value : null,
    encoder: encoder ? { attr: encoder.getAttribute('data-encoder'), text: (encoder.textContent || '').trim() } : null,
    formatValue: format ? format.value : null,
  };
})()`);

const shot = await send('Page.captureScreenshot', { format: 'png' });
const outPath = join(outDir, outName);
writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify({ clicked, state, console: consoleLines.slice(0, 10), out: outPath }, null, 2));
ws.close();
