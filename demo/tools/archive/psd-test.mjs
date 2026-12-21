// PSD 分层导入验证：启动时把 testdata/psd/layered.psd 作为参数传入，
// 检查 4 条轨道/4 个片段、画布采样颜色与截图。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = 'D:/dsh-bin/playbacktool';
const PORT = 9460;
const APPDATA = path.join(os.homedir(), 'AppData/Roaming/1-2-Player');
const SESSION = path.join(APPDATA, 'session-cache/session.json');
fs.rmSync(SESSION, { force: true });

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(path.join(ROOT, 'runtime/playbacktool.exe'), ['--no-sandbox', `--remote-debugging-port=${PORT}`, path.join(ROOT, 'testdata/psd/layered.psd')], { cwd: ROOT, env, detached: true, stdio: 'ignore' });
child.unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function target() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = list.find((x) => x.type === 'page' && x.url.includes('index.html'));
      if (p) return p;
    } catch {}
    await sleep(400);
  }
  throw new Error('no CDP');
}
const page = await target();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0;
const pending = new Map();
const problems = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
  }
  if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description || 'exception');
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
};
const send = (method, params = {}) => {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
};
async function ev(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}
await send('Runtime.enable');
await sleep(6500);
const out = {};
out.title = await ev(`document.querySelector('.project-name, .title-project, input.project-name')?.value || document.title`);
out.clips = await ev(`document.querySelectorAll('.timeline-clip').length`);
out.tracks = await ev(`document.querySelectorAll('.track-header').length`);
out.trackNames = await ev(`[...document.querySelectorAll('.track-header .track-name, .track-header span')].map(x=>x.textContent.trim()).filter(Boolean).slice(0,8)`);
out.pixels = await ev(`(()=>{const c=[...document.querySelectorAll('.viewport-cell canvas')][0];if(!c)return null;const x=c.getContext('2d');const read=(fx,fy)=>{const d=x.getImageData(Math.floor(c.width*fx),Math.floor(c.height*fy),1,1).data;return [d[0],d[1],d[2],d[3]];};return {size:[c.width,c.height],bg:read(0.02,0.02),red:read(0.33,0.5),green:read(0.59,0.52),blue:read(0.78,0.35)};})()`);
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(path.join(ROOT, 'demo/tools/out/psd.png'), Buffer.from(shot.data, 'base64'));
out.problems = problems;
console.log(JSON.stringify(out, null, 2));
ws.close();
