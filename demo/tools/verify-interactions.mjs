// 交互回归：空白右键菜单 + 音频 Alt 拖动调音量 + 普通拖动不误触。
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });

const targets = await (await fetch('http://127.0.0.1:9333/json/list')).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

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
    problems.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send('Runtime.enable');
await send('Page.enable');

const rect = async (selector) => js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
const state = async () => js(`(() => {
  const a = document.querySelector('.timeline-clip.audio');
  const v = document.querySelector('.timeline-clip.video');
  const b = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
  return {
    audioTag: document.querySelector('.timeline-clip.audio .audio-vol-tag')?.textContent || null,
    audio: b(a), video: b(v),
    menuText: [...document.querySelectorAll('button')].map((x) => x.textContent.trim()).filter((t) => t.includes('粘贴')),
    bodyHasPasteHere: document.body.innerText.includes('粘贴到此位置'),
  };
})()`);

const result = {};

// 1) 空白处右键
const laneRect = await rect('.lane.video');
const px = Math.round(laneRect[0] + laneRect[2] - 60);
const py = Math.round(laneRect[1] + laneRect[3] / 2);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'right', buttons: 2, clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'right', buttons: 0, clickCount: 1 });
await sleep(500);
result.afterRightClick = await state();
const shot1 = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(outDir, 'lane-menu.png'), Buffer.from(shot1.data, 'base64'));
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await sleep(300);

// 2) Alt 拖动音频片段中部：向上 40px
const audioRect = await rect('.timeline-clip.audio');
const ax = Math.round(audioRect[0] + audioRect[2] / 2);
const ay = Math.round(audioRect[1] + audioRect[3] / 2);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: ax, y: ay, button: 'left', buttons: 1, clickCount: 1, modifiers: 1 });
await sleep(120);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ax, y: ay - 40, button: 'left', buttons: 1, modifiers: 1 });
await sleep(200);
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ax, y: ay - 40, button: 'left', buttons: 0, modifiers: 1 });
await sleep(400);
result.afterAltDrag = await state();
const shot2 = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(outDir, 'alt-volume.png'), Buffer.from(shot2.data, 'base64'));

// 3) 普通拖动音频片段：向右 40px，音量不应变化
const audioRect2 = await rect('.timeline-clip.audio');
const bx = Math.round(audioRect2[0] + audioRect2[2] / 2);
const by = Math.round(audioRect2[1] + audioRect2[3] / 2);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: bx, y: by, button: 'left', buttons: 1, clickCount: 1 });
await sleep(120);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: bx + 40, y: by, button: 'left', buttons: 1 });
await sleep(200);
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bx + 40, y: by, button: 'left', buttons: 0 });
await sleep(400);
result.afterPlainDrag = await state();

console.log(JSON.stringify({ result, problems }, null, 2));
ws.close();
