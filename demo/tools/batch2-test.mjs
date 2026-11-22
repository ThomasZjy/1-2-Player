// 批次二交互自测：多选/框选、帧数刻度、右键关闭、精调裁剪、固定布局。
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const ROOT = 'D:/dsh-bin/playbacktool';
const USER_DATA = 'C:/Users/aa/AppData/Roaming/1-2-Player';
const PORT = 9339;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sessionDir = join(USER_DATA, 'session-cache');
rmSync(sessionDir, { recursive: true, force: true });
mkdirSync(sessionDir, { recursive: true });

const clipBase = {
  opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 },
  transform: { scale: 1, x: 0, y: 0, rotation: 0 },
  disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false,
  keyframes: [],
};
const videoPath = join(ROOT, 'testdata/sample.mp4');
const audioPath = join(ROOT, 'testdata/av.mp4');
const project = {
  version: 1, name: '批次二自测', width: 1920, height: 1080, fpsValue: 24,
  currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 },
  exportRange: null, viewportLayout: 1, viewports: [null, null, null, null],
  viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [
    { id: 'src-v1', type: 'video', name: 'sample.mp4', path: videoPath, url: '', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 2, durationFrames: 48, fps: 24, width: 640, height: 360, alignment: 'automatic' },
    { id: 'src-a1', type: 'audio', name: 'av.mp4', path: audioPath, url: '', waveformUrl: null, duration: 3, durationFrames: 72, fps: 24, width: 0, height: 0, alignment: 'automatic' },
  ],
  tracks: [
    { id: 'video-1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [
      { ...clipBase, id: 'clip-a', type: 'video', sourceId: 'src-v1', start: 0, duration: 48, inFrame: 0, outFrame: 48, name: 'A' },
      { ...clipBase, id: 'clip-b', type: 'video', sourceId: 'src-v1', start: 60, duration: 48, inFrame: 0, outFrame: 48, name: 'B' },
    ] },
    { id: 'audio-1', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [
      { ...clipBase, id: 'clip-audio', type: 'audio', sourceId: 'src-a1', start: 0, duration: 72, inFrame: 0, outFrame: 72, name: 'AV' },
    ] },
  ],
};
writeFileSync(join(sessionDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));

const childEnv = { ...process.env };
delete childEnv.ELECTRON_RUN_AS_NODE;
const child = spawn(join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`], { detached: true, stdio: 'ignore', env: childEnv });
child.unref();

let page = null;
for (let i = 0; i < 60; i++) {
  await sleep(500);
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === 'page');
    if (page) break;
  } catch {}
}
if (!page) { console.error('no page'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
  else if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || ''));
  else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push('console: ' + msg.params.args.map((a) => a.value || a.description || '').join(' '));
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
  return res.result.value;
};
await send('Runtime.enable'); await send('Page.enable');
await sleep(1500);

const out = await evaluate(`(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clickText = (t) => { const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t); if (el) { el.click(); return true; } return false; };
  const result = {};
  result.recovered = clickText('恢复');
  await sleep(1800);
  clickText('展开时间线');
  await sleep(600);
  if (!document.querySelector('.inspector')) { clickText('检查器'); await sleep(600); }

  const ruler = [...document.querySelectorAll('.ruler span')].slice(0, 4).map((el) => el.textContent);
  result.ruler = ruler;

  const stack = document.querySelector('.lane-stack');
  const stackRect = stack.getBoundingClientRect();
  const clips = [...document.querySelectorAll('.timeline-clip')].map((el) => ({ id: el.className, rect: (() => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })() }));
  result.clipRects = clips;

  // 空白处按下拖出框选，覆盖 A 与 B 两个片段
  const sx = stackRect.left + 5, sy = stackRect.top + 35;
  const ex = clips[1].rect.x + clips[1].rect.w - 10, ey = sy + 60;
  const pointer = (type, x, y, opts = {}) => stack.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...opts }));
  stack.setPointerCapture = () => {};
  stack.releasePointerCapture = () => {};
  pointer('pointerdown', sx, sy);
  pointer('pointermove', (sx + ex) / 2, (sy + ey) / 2);
  pointer('pointermove', ex, ey);
  pointer('pointerup', ex, ey);
  await sleep(400);
  result.selectedAfterMarquee = document.querySelectorAll('.timeline-clip.selected').length;
  result.inspectorSelected = document.querySelector('.inspector-bulk')?.textContent || null;

  // Ctrl 加选：先单选 A，再 Ctrl 点 B
  const a = document.querySelectorAll('.timeline-clip')[0];
  const b = document.querySelectorAll('.timeline-clip')[1];
  const rectA = a.getBoundingClientRect(), rectB = b.getBoundingClientRect();
  a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: rectA.x + 20, clientY: rectA.y + 20, pointerId: 2, button: 0 }));
  a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: rectA.x + 20, clientY: rectA.y + 20, pointerId: 2 }));
  await sleep(200);
  b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, ctrlKey: true, clientX: rectB.x + 20, clientY: rectB.y + 20, pointerId: 3, button: 0 }));
  await sleep(300);
  result.selectedAfterCtrl = document.querySelectorAll('.timeline-clip.selected').length;

  // 右键菜单 -> 点空白关闭
  b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rectB.x + 30, clientY: rectB.y + 20 }));
  await sleep(300);
  result.menuOpen = !!document.querySelector('.kf-menu');
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 500, clientY: 200, pointerId: 4 }));
  await sleep(300);
  result.menuClosed = !document.querySelector('.kf-menu');

  // 精调裁剪弹窗
  if (!document.querySelector('.inspector-tabs .active')?.textContent.includes('片段')) {
    const tabBtn = [...document.querySelectorAll('.inspector-tabs button')].find((b) => b.textContent.includes('片段'));
    tabBtn?.click();
    await sleep(400);
  }
  const cropBtn = [...document.querySelectorAll('button')].find((el) => el.textContent.includes('精调裁剪'));
  result.hasCropButton = !!cropBtn;
  cropBtn?.click();
  await sleep(900);
  result.cropDialog = !!document.querySelector('.crop-dialog');
  result.cropInputs = [...document.querySelectorAll('.crop-fields input')].map((el) => el.value);

  // 尺寸布局稳定性：调整轨高前后，视口与底部栏位置
  const before = { canvas: document.querySelector('.viewer')?.getBoundingClientRect().height, timeline: document.querySelector('.timeline-pane')?.getBoundingClientRect().height };
  const plus = [...document.querySelectorAll('button')].filter((el) => el.textContent.trim() === '＋').pop();
  plus?.click(); plus?.click(); plus?.click();
  await sleep(500);
  const after = { canvas: document.querySelector('.viewer')?.getBoundingClientRect().height, timeline: document.querySelector('.timeline-pane')?.getBoundingClientRect().height };
  result.layout = { before, after };
  return result;
})()`);

const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(ROOT, 'demo/tools/out/batch2.png'), Buffer.from(shot.data, 'base64'));
writeFileSync(join(ROOT, 'demo/tools/out/batch2.json'), JSON.stringify({ out, problems }, null, 2));
console.log(JSON.stringify({ out, problems }, null, 2));
ws.close();
process.exit(0);
