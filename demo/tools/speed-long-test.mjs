import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = 'D:/dsh-bin/playbacktool';
const USER_DATA = join(ROOT, 'demo/tools/out/speedlong-userdata');
const PORT = 9475;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sessionDir = join(USER_DATA, 'session-cache');
rmSync(USER_DATA, { recursive: true, force: true });
mkdirSync(sessionDir, { recursive: true });

const media = join(ROOT, 'demo/tools/out/speed-long.mp4');
const clipBase = {
  start: 0, duration: 480, inFrame: 0, outFrame: 480, opacity: 1,
  crop: { left: 0, top: 0, right: 0, bottom: 0 },
  transform: { scale: 1, x: 0, y: 0, rotation: 0 },
  disabled: false, blendMode: 'normal', reverse: false, freezeFrame: false, keyframes: [],
};
const project = {
  version: 1, name: '倍速自测', width: 640, height: 360, fpsValue: 24,
  currentFrame: 0, crop: { left: 0, top: 0, right: 0, bottom: 0 },
  exportRange: null, viewportLayout: 1, viewports: [null, null, null, null],
  viewportTransforms: [{ zoom: 1, panX: 0, panY: 0 }],
  sources: [
    { id: 'src-v', type: 'video', name: 'av-video.mp4', path: media, url: '', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 20, durationFrames: 480, fps: 24, width: 640, height: 360, alignment: 'automatic', audioDetached: true },
    { id: 'src-a', type: 'audio', name: 'av-audio.mp4', path: media, url: '', proxyUrl: null, proxyPath: null, thumbUrl: null, thumbPath: null, duration: 20, durationFrames: 480, fps: 24, width: 0, height: 0, alignment: 'automatic' },
  ],
  tracks: [
    { id: 'track-v', type: 'video', name: '视频 1', muted: false, volume: 100, clips: [{ ...clipBase, id: 'clip-v', type: 'video', sourceId: 'src-v', name: 'av-video.mp4' }] },
    { id: 'track-a', type: 'audio', name: '音频 1', muted: false, volume: 100, clips: [{ ...clipBase, id: 'clip-a', type: 'audio', sourceId: 'src-a', name: 'av-audio.mp4' }] },
  ],
};
writeFileSync(join(sessionDir, 'session.json'), JSON.stringify({ version: 1, savedAt: Date.now(), project }, null, 2));

const exe = join(ROOT, 'dist/1-2-Player/1-2-Player.exe');
const env = { ...process.env, PT_USER_DATA: USER_DATA };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { detached: true, stdio: 'ignore', env });
child.unref();
let page = null;
for (let i = 0; i < 80; i++) {
  await sleep(500);
  try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = list.find((t) => t.type === 'page'); if (page) break; } catch {}
}
if (!page) { console.error('no page'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let seq = 0; const pending = new Map(); const problems = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') problems.push('exception: ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || ''));
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('console: ' + m.params.args.map((a) => a.value || a.description || '').join(' '));
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
await send('Runtime.enable'); await sleep(1800);

const result = await evaluate(`(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clickText = (t) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === t); if (b) { b.click(); return true; } return false; };
  clickText('恢复'); await sleep(1200);
  const speedSelect = () => [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.includes('2×')));
  const setNative = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  const setSpeed = (v) => { const s = speedSelect(); setNative.call(s, String(v)); s.dispatchEvent(new Event('change', { bubbles: true })); };
  const frameNow = () => { const m = document.body.innerText.match(/第\\s*(\\d+)\\s*\\/\\s*(\\d+)\\s*帧/); return m ? { frame: +m[1], total: +m[2] } : null; };
  const reset = () => document.querySelector('button[title^="跳到序列头"]')?.click();
  const playBtn = () => document.querySelector('.play-btn');
  const mediaNow = () => [...document.querySelectorAll('video,audio')].map((el) => ({
    tag: el.tagName, ct: +(el.currentTime || 0).toFixed(3), paused: el.paused, rate: el.playbackRate,
    pitch: el.preservesPitch, muted: el.muted, ready: el.readyState,
    dropped: el.getVideoPlaybackQuality ? el.getVideoPlaybackQuality().droppedVideoFrames : null,
    total: el.getVideoPlaybackQuality ? el.getVideoPlaybackQuality().totalVideoFrames : null,
  }));
  const sample = (label) => ({ label, frame: frameNow(), media: mediaNow() });
  // 1) steady 4x for 2.4s
  setSpeed(4); await sleep(200); reset(); await sleep(250); playBtn()?.click();
  const t0 = performance.now(); const steady = [];
  for (let i = 0; i < 12; i++) { await sleep(200); steady.push({ t: Math.round(performance.now() - t0), ...sample('4x') }); }
  playBtn()?.click(); await sleep(200);
  // 2) switch 1x -> 2x -> 0.5x while playing
  setSpeed(1); await sleep(200); reset(); await sleep(200); playBtn()?.click(); await sleep(500);
  const switches = [sample('1x after500')];
  setSpeed(2); await sleep(600); switches.push(sample('2x after600'));
  setSpeed(0.5); await sleep(600); switches.push(sample('0.5x after600'));
  playBtn()?.click(); await sleep(150);
  return { steady, switches, hud: document.querySelector('.speed-hud')?.textContent || '' };
})()`);

console.log(JSON.stringify({ result, problems }, null, 2));
ws.close();
try { process.kill(-child.pid); } catch { try { child.kill(); } catch {} }
await sleep(500); process.exit(0);
