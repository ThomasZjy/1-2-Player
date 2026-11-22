// 用本机 Edge（headless + CDP）渲染 FBX Demo 并截图，避免依赖 Electron 打包运行时。
// 用法: node demo/tools/capture-cdp.mjs http://127.0.0.1:53123/index.html
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const url = process.argv[2] || 'http://127.0.0.1:53123/index.html';
const outDir = process.env.DEMO_OUT || path.join(__dirname, 'out');
const edgeCandidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const edge = edgeCandidates.find((p) => fs.existsSync(p));
if (!edge) {
  console.error('Edge not found');
  process.exit(2);
}

fs.mkdirSync(outDir, { recursive: true });
const port = 9333 + Math.floor(Math.random() * 200);
const profile = path.join(os.tmpdir(), `fbx-edge-${Date.now()}`);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(edge, [
  '--headless=new',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--enable-unsafe-swiftshader',
  '--window-size=1600,1000',
  'about:blank',
], { stdio: 'ignore' });

async function waitForDevtools() {
  for (let i = 0; i < 100; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return r.json();
    } catch { /* not up yet */ }
    await delay(200);
  }
  throw new Error('devtools endpoint not ready');
}

async function main() {
  await waitForDevtools();
  const target = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json());
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const logs = [];
  let nextId = 0;

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      logs.push(`[${msg.params.type}] ${text}`);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      logs.push(`[exception] ${msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text}`);
    }
    if (msg.method === 'Log.entryAdded') {
      logs.push(`[log:${msg.params.entry.level}] ${msg.params.entry.text}`);
    }
  };

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

  const started = Date.now();
  let snap = null;
  while (Date.now() - started < 90000) {
    const res = await send('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__FBX_DEMO__ || {};
        const canvas = document.querySelector('canvas');
        return JSON.stringify({
          status: s.status || null,
          error: s.error || null,
          bones: s.meta ? s.meta.bones : null,
          meshes: s.meta ? s.meta.meshes : null,
          triangles: s.meta ? s.meta.triangles : null,
          clips: s.clips ? s.clips.length : null,
          duration: s.meta ? s.meta.duration : null,
          loadMs: s.meta ? s.meta.loadMs : null,
          canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
          ui: {
            status: document.getElementById('st-status')?.textContent,
            mesh: document.getElementById('st-mesh')?.textContent,
            bones: document.getElementById('st-bones')?.textContent,
            clips: document.getElementById('st-clips')?.textContent,
            loadingHidden: document.getElementById('loading')?.hidden,
            errorHidden: document.getElementById('error')?.hidden,
          }
        });
      })()`,
      returnByValue: true,
    });
    snap = JSON.parse(res.result.value);
    if (snap.status === 'ready' || snap.status === 'error') break;
    await delay(400);
  }

  await delay(1500);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const png = Buffer.from(shot.data, 'base64');
  fs.writeFileSync(path.join(outDir, 'fbx-demo.png'), png);

  // 打开骨骼显示再截一张
  await send('Runtime.evaluate', { expression: "document.getElementById('skeleton').click()" });
  await delay(900);
  const shotBones = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(outDir, 'fbx-demo-skeleton.png'), Buffer.from(shotBones.data, 'base64'));

  // 拖到动作中段再截一张，验证时间轴与骨骼姿态联动
  const midInfo = await send('Runtime.evaluate', {
    expression: `(() => {
      const t = document.getElementById('timeline');
      t.value = String(Number(t.max) * 0.5);
      t.dispatchEvent(new Event('input'));
      const sel = document.getElementById('clip');
      return JSON.stringify({
        options: Array.from(sel.options).map((o) => o.textContent),
        max: t.max,
        time: document.getElementById('time').textContent,
      });
    })()`,
    returnByValue: true,
  });
  await delay(900);
  const shotMid = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(outDir, 'fbx-demo-mid.png'), Buffer.from(shotMid.data, 'base64'));

  const result = {
    ok: snap && snap.status === 'ready' && png.length > 1000,
    url,
    snapshot: snap,
    pngBytes: png.length,
    logs: logs.slice(-40),
    midInfo: JSON.parse(midInfo.result.value),
  };
  fs.writeFileSync(path.join(outDir, 'verify.json'), JSON.stringify(result, null, 2));
  console.log('RESULT ' + JSON.stringify(result));
  ws.close();
}

main()
  .catch((err) => {
    console.error('CAPTURE_FAILED', err && err.stack ? err.stack : String(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    try { proc.kill(); } catch { /* ignore */ }
    await delay(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  });
