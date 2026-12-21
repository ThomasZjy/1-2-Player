// 打开格式转换窗口，选择源文件后截图，读取「处理方式」与规划说明。
// 用法：node demo/tools/transcoder-shot.mjs [port] [sourcePath] [outName]
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const port = process.argv[2] || '9336';
const sourcePath = process.argv[3] || 'D:/dsh-bin/tmp/tr-check/media/sample-h264-aac.mp4';
const outName = process.argv[4] || 'day1-transcoder.png';
const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listTargets() {
  return (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json());
}

function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  const consoleLines = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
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
  return { ws, send, evaluate, consoleLines };
}

const targets = await listTargets();
const mainPage = targets.find((t) => t.type === 'page' && !/transcode=1/.test(t.url));
if (!mainPage) throw new Error('no main page target');
const main = connect(mainPage);
await new Promise((res) => main.ws.addEventListener('open', res, { once: true }));

const opened = await main.evaluate(`(async () => {
  try { return await window.api.p1.openTranscoder(); } catch (err) { return { error: String(err) }; }
})()`);
console.log('openTranscoder:', JSON.stringify(opened));
await sleep(2000);

const list = await listTargets();
const page = list.find((t) => t.type === 'page' && /transcode=1/.test(t.url));
if (!page) {
  console.log('targets:', list.map((t) => ({ type: t.type, url: t.url })));
  throw new Error('transcoder window not found');
}
const tc = connect(page);
await new Promise((res) => tc.ws.addEventListener('open', res, { once: true }));
await tc.send('Runtime.enable');
await tc.send('Page.enable');
await sleep(1200);

// 点击「浏览…」打开系统文件选择框，再用 SendKeys 输入路径并回车。
const clicked = await tc.evaluate(`(() => {
  const btn = Array.from(document.querySelectorAll('button')).find((b) => /浏览/.test(b.textContent || '') && !b.disabled);
  if (!btn) return { ok: false };
  btn.click();
  return { ok: true };
})()`);
console.log('click pick:', JSON.stringify(clicked));
await sleep(1500);
const keys = String(sourcePath).replace(/[+^%~()[\]{}]/g, (ch) => `{${ch}}`);
spawnSync('powershell', ['-NoProfile', '-Command', `$ws = New-Object -ComObject WScript.Shell; Start-Sleep -Milliseconds 300; $ws.SendKeys('${keys}'); Start-Sleep -Milliseconds 300; $ws.SendKeys('{ENTER}')`], { windowsHide: true });
await sleep(2200);

const state = await tc.evaluate(`(() => {
  const inputs = Array.from(document.querySelectorAll('input.text-input'));
  const selects = Array.from(document.querySelectorAll('select'));
  const plan = document.querySelector('[data-transcode-plan]');
  const text = (el) => (el ? (el.textContent || '').trim() : '');
  return {
    title: document.querySelector('.transcoder-head strong')?.textContent || '',
    source: inputs[0]?.value || '',
    output: inputs[1]?.value || '',
    formats: selects[0] ? Array.from(selects[0].options).map((o) => o.textContent) : [],
    modeOptions: selects[1] ? Array.from(selects[1].options).map((o) => o.textContent) : [],
    modeValue: selects[1]?.value || '',
    planAttr: plan?.getAttribute('data-transcode-plan') || '',
    planText: text(plan),
    hint: text(document.querySelector('.transcoder-hint')),
  };
})()`);
console.log(JSON.stringify(state, null, 2));
console.log('console:', JSON.stringify(tc.consoleLines));

const shot = await tc.send('Page.captureScreenshot', { format: 'png' });
const { writeFileSync } = await import('node:fs');
const out = join(outDir, outName);
writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log('out:', out);
