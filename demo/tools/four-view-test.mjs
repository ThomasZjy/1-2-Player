// 视频播放卡顿/闪黑复现：构造会话 -> 启动打包版 -> 恢复 -> 播放并采样画布/隐藏 video。
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const ROOT = 'D:/dsh-bin/playbacktool';
const USER_DATA = 'C:/Users/aa/AppData/Roaming/1-2-Player';
const PORT = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sessionDir = join(USER_DATA, 'session-cache');
rmSync(sessionDir, { recursive: true, force: true });
mkdirSync(sessionDir, { recursive: true });

const videoPath = join(ROOT, 'testdata/big1080.mp4');
const clip = {
  id: 'clip-v1', type: 'video', sourceId: 'src-v1',
  start: 0, duration: 480, inFrame: 0, outFrame: 480,
  opacity: 1, crop: { left: 0, top: 0, right: 0, bottom: 0 },
  transform: { scale: 1, x: 0, y: 0, rotation: 0 },
  disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false,
  keyframes: [], name: 'big1080.mp4',
};
const project = {
  version: 1, name: '视频卡顿测试', width: 1920, height: 1080, fpsValue: 24,
  currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 },
  exportRange: null, viewportLayout: 4, viewports: [null, 'clip-v1', 'clip-v1', 'clip-v1'],
  viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [{
    id: 'src-v1', type: 'video', name: 'big1080.mp4', path: videoPath, url: '',
    proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null,
    duration: 20, durationFrames: 480, fps: 24, width: 1920, height: 1080,
    alignment: 'automatic',
  }],
  tracks: [{ id: 'track-v1', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [clip] }],
};
writeFileSync(join(sessionDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));

const exe = join(ROOT, 'runtime/playbacktool.exe');
const childEnv = { ...process.env };
delete childEnv.ELECTRON_RUN_AS_NODE;
const child = spawn(exe, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { detached: true, stdio: 'ignore', env: childEnv });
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
  else if (msg.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (msg.params.exceptionDetails?.text || '') + ' ' + (msg.params.exceptionDetails?.exception?.description || ''));
  else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push('console: ' + msg.params.args.map((a) => a.value || a.description || '').join(' '));
  else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push('log: ' + msg.params.entry.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.text + ' ' + (res.exceptionDetails.exception?.description || ''));
  return res.result.value;
};
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await sleep(1500);

const result = await evaluate(`(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clickText = (t) => { const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t); if (el) { el.click(); return true; } return false; };
  const recovered = clickText('恢复');
  await sleep(2500);
  const expanded = clickText('展开时间线');
  await sleep(600);
  const canvas = document.querySelector('.viewport-cell.main canvas');
  const info0 = { recovered, expanded, cells: document.querySelectorAll('.viewport-cell').length, canvas: canvas ? { w: canvas.width, h: canvas.height, cw: canvas.clientWidth, ch: canvas.clientHeight } : null, videos: document.querySelectorAll('video').length };
  let rafCount = 0; let rafLast = performance.now();
  const rafDeltas = [];
  const rafTick = () => { const now = performance.now(); rafDeltas.push(now - rafLast); rafLast = now; rafCount++; if (rafDeltas.length < 400) requestAnimationFrame(rafTick); };
  requestAnimationFrame(rafTick);
  const longTasks = [];
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) longTasks.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: false }); } catch (e) {}
  document.querySelector('.play-btn')?.click();
  const samples = [];
  const t0 = performance.now();
  for (let i = 0; i < 120; i++) {
    const cells = [...document.querySelectorAll('.viewport-cell')];
    const px = cells.map((cell) => {
      const cv = cell.querySelector('canvas');
      if (!cv) return 'none';
      try {
        const ctx = cv.getContext('2d');
        const d = ctx.getImageData(Math.floor(cv.width * 0.5), Math.floor(cv.height * 0.5), 1, 1).data;
        return [d[0], d[1], d[2]];
      } catch (e) { return 'err'; }
    });
    const vids = [...document.querySelectorAll('video')].map((v) => ({ rs: v.readyState, ct: +v.currentTime.toFixed(3), paused: v.paused, w: v.videoWidth, h: v.videoHeight, err: v.error ? v.error.code : null, rsNet: v.networkState }));
    const mt = document.body.innerText.match(/第\\s*(\\d+)\\s*\\/\\s*(\\d+)\\s*帧/);
    samples.push({ i, dt: Math.round(performance.now() - t0), px, frame: mt ? Number(mt[1]) : null, total: mt ? Number(mt[2]) : null, vids });
    await sleep(50);
  }
  document.querySelector('.play-btn')?.click();
  rafDeltas.sort((a, b) => a - b);
  const rafStats = { count: rafCount, p50: Math.round(rafDeltas[Math.floor(rafDeltas.length * 0.5)] || 0), p95: Math.round(rafDeltas[Math.floor(rafDeltas.length * 0.95)] || 0), max: Math.round(rafDeltas[rafDeltas.length - 1] || 0), longTasks };
  return { info0, samples, rafStats };
})()`);
console.log(JSON.stringify({ result, problems }, null, 2));
ws.close();
try { process.kill(-child.pid); } catch { try { child.kill(); } catch {} }
await sleep(800);
process.exit(0);
