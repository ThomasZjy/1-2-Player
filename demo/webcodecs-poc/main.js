'use strict';

// WebCodecs 硬编 PoC：隐藏窗口里跑“2K 三轨合成 + WebCodecs 编码”基准，结果落盘后退出。
// 运行：runtime\playbacktool.exe demo/webcodecs-poc --no-sandbox --out demo/webcodecs-poc/result.json

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain } = require('electron');

const outIndex = process.argv.indexOf('--out');
const outFile = outIndex > 0 ? path.resolve(process.argv[outIndex + 1]) : path.join(__dirname, 'result.json');

app.commandLine.appendSwitch('no-sandbox');

function finish(payload) {
  try {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(payload, null, 2), 'utf8');
    console.log('RESULT_WRITTEN ' + outFile);
  } catch (error) {
    console.error('RESULT_WRITE_FAILED', error);
  }
  app.exit(0);
}

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 900,
    height: 520,
    show: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      backgroundThrottling: false,
      offscreen: false,
    },
  });

  ipcMain.on('poc:log', (_event, message) => console.log('[poc] ' + message));
  ipcMain.on('poc:result', (_event, payload) => finish(payload));
  ipcMain.on('poc:dump', (_event, name, dataUrl) => {
    try {
      const base64 = String(dataUrl).split(',')[1] || '';
      const file = path.join(path.dirname(outFile), name);
      fs.writeFileSync(file, Buffer.from(base64, 'base64'));
      console.log('[poc] dumped ' + file);
    } catch (error) {
      console.error('[poc] dump failed', error);
    }
  });
  ipcMain.on('poc:error', (_event, message, stack) => {
    console.error('POC_ERROR ' + message + '\n' + (stack || ''));
    finish({ error: message, stack: stack || null });
  });

  const timer = setTimeout(() => {
    console.error('POC_TIMEOUT');
    finish({ error: 'timeout after 180s' });
  }, 180000);
  timer.unref();

  win.loadFile(path.join(__dirname, 'index.html')).catch((error) => {
    console.error('POC_LOAD_FAILED', error);
    finish({ error: 'load failed: ' + error.message });
  });
});
