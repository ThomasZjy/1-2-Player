// 粘贴回归：片段菜单复制 -> 空白处右键 -> 粘贴到此位置，验证落点与轨道。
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
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
  else if (msg.method === 'Runtime.exceptionThrown') problems.push(msg.params.exceptionDetails?.exception?.description || 'exception');
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send('Runtime.enable'); await send('Page.enable');

const rightClick = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'right', buttons: 2, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'right', buttons: 0, clickCount: 1 });
  await sleep(450);
};
const clickMenu = async (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().includes(${JSON.stringify(label)})); if (!b) return 'missing'; b.click(); return 'clicked'; })()`);
const clips = async () => js(`[...document.querySelectorAll('.timeline-clip.video')].map((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), text: el.innerText.slice(0, 40) }; })`);
const result = {};

const first = await js(`(() => { const el = document.querySelector('.timeline-clip.video'); const r = el.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`);
await rightClick(first[0], first[1]);
result.clipMenu = await js(`[...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter(Boolean).slice(0, 20)`);
await clickMenu('复制');
await sleep(350);

const lane = await js(`(() => { const el = document.querySelector('.lane.video'); const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.height)]; })()`);
const targetX = lane[0] + 65 * 8;
const targetY = Math.round(lane[1] + lane[2] / 2);
await rightClick(targetX, targetY);
result.laneMenu = await js(`[...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter((t) => t.includes('粘贴'))`);
result.beforePaste = await clips();
await clickMenu('粘贴到此位置');
await sleep(600);
result.afterPaste = await clips();
result.selected = await js(`document.querySelector('.timeline-clip.selected')?.innerText || null`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(outDir, 'paste.png'), Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify({ result, problems }, null, 2));
ws.close();
