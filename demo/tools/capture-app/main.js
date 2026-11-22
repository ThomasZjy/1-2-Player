const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const url = process.env.DEMO_URL || 'http://127.0.0.1:53123/index.html';
const outDir = process.env.DEMO_OUT || path.join(__dirname, 'out');
const timeoutMs = Number(process.env.DEMO_TIMEOUT_MS || 120000);

app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function readSnapshot(win) {
  return win.webContents.executeJavaScript(`(() => {
    const s = window.__FBX_DEMO__ || {};
    const canvas = document.querySelector('canvas');
    return {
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
    };
  })()`);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const win = new BrowserWindow({
    width: 1600,
    height: 1000,
    show: false,
    webPreferences: {
      offscreen: true,
      backgroundThrottling: false,
      webSecurity: true,
    },
  });

  win.webContents.on('console-message', (...args) => {
    const first = args[0];
    if (first && typeof first === 'object' && 'message' in first) {
      console.log(`[page:${first.level}] ${first.message}`);
    } else {
      console.log(`[page] ${args[2]}`);
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.log('[renderer-gone]', JSON.stringify(details));
  });

  let result = { ok: false, url, snapshot: null, pngBytes: 0, pngMean: null };
  try {
    await win.loadURL(url);
    const started = Date.now();
    let snap = null;
    while (Date.now() - started < timeoutMs) {
      snap = await readSnapshot(win);
      if (snap.status === 'ready' || snap.status === 'error') break;
      await delay(400);
    }
    result.snapshot = snap;

    await delay(1500);
    const image = await win.webContents.capturePage();
    const png = image.toPNG();
    result.pngBytes = png.length;
    result.pngSize = image.getSize();
    fs.writeFileSync(path.join(outDir, 'fbx-demo.png'), png);

    // 粗略判断截图不是纯背景：统计非背景像素比例
    const bmp = image.toBitmap();
    let colored = 0;
    for (let i = 0; i < bmp.length; i += 4) {
      const b = bmp[i];
      const g = bmp[i + 1];
      const r = bmp[i + 2];
      if (Math.abs(r - 13) > 8 || Math.abs(g - 18) > 8 || Math.abs(b - 24) > 8) colored += 1;
    }
    result.coloredRatio = bmp.length ? colored / (bmp.length / 4) : 0;
    result.ok = snap.status === 'ready' && result.pngBytes > 1000;
  } catch (err) {
    result.error = err && err.stack ? err.stack : String(err);
  } finally {
    fs.writeFileSync(path.join(outDir, 'verify.json'), JSON.stringify(result, null, 2));
    console.log('RESULT ' + JSON.stringify(result));
    win.destroy();
    app.quit();
  }
}

app.whenReady().then(main).catch((err) => {
  console.error(err);
  app.exit(1);
});
