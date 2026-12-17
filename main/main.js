'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, crashReporter } = require('electron');
const markerCsv = require('../shared/markerCsv');

const settingsStore = require('./settings');
const media = require('./media');
const sequences = require('./sequences');
const proxy = require('./proxy');
const exporter = require('./exporter');
const ffmpeg = require('./ffmpeg');
const cache = require('./cache');
const p1 = require('./p1');
const brushBounds = require('./brushBounds');
const transcoder = require('./transcoder');
const logger = require('./logger');
const diagnostics = require('./diagnostics');
const { SequentialFrameSource } = require('./seqFrames');
const projectStore = require('./project');
const plugins = require('./plugins');
const { MayaClient } = require('./maya');
const { MayaBridge } = require('./mayaBridge');

process.on('uncaughtException', (error) => {
  try {
    logger.error('main.uncaughtException', error, { phase: 'main' });
    console.error('[main uncaught]', error);
  } catch {}
});

process.on('unhandledRejection', (reason) => {
  try {
    const error = reason instanceof Error ? reason : new Error(String(reason));
    logger.error('main.unhandledRejection', error, { phase: 'main' });
    console.error('[main unhandledRejection]', error);
  } catch {}
});

media.registerScheme();

app.setName('1-2-Player');

// 安全模式：启动器检测到 Shift，或显式传 --safe-mode。
// 关硬件加速、跳过会话恢复与 Maya 连接，用于排查驱动/工程导致的启动崩溃。
const SAFE_MODE = process.argv.includes('--safe-mode') || process.env.PT_SAFE_MODE === '1';
if (SAFE_MODE) {
  app.disableHardwareAcceleration();
}

// 直启 1-2-Player-app.exe 在部分 Win10 会话会以 0x80000003（STATUS_BREAKPOINT）退出：
// 这属于 V8/Chromium 致命错误，process.on('uncaughtException') 捕获不到，也没有 JS 栈。
// 处理方式：把“直启”统一转交启动器 1-2-Player.exe。启动器会清除 ELECTRON_RUN_AS_NODE，
// 并补上 --no-sandbox，使所有入口都走同一条受支持路径；失败则原地继续启动。
function relaunchThroughLauncher() {
  if (!app.isPackaged) return false;
  if (process.env.P12_VIA_LAUNCHER === '1') return false;
  if (process.argv.slice(1).includes('--no-sandbox')) return false;
  const exeDir = path.dirname(process.execPath);
  const launcher = path.join(exeDir, '1-2-Player.exe');
  if (!fs.existsSync(launcher)) return false;
  if (path.resolve(launcher) === path.resolve(process.execPath)) return false;
  try {
    const { spawn } = require('node:child_process');
    const child = spawn(launcher, process.argv.slice(1), {
      cwd: exeDir,
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, P12_VIA_LAUNCHER: '1' },
    });
    child.unref();
    return true;
  } catch (error) {
    console.error('[boot] relaunch through launcher failed:', error);
    return false;
  }
}

if (relaunchThroughLauncher()) {
  app.exit(0);
  // CommonJS 顶层 return：本进程已完成转交，不再初始化窗口与 IPC
  return;
}

function isWritableDirectory(dir, deep = false) {
  if (!dir) return false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.12player-write-test-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    if (deep) {
      for (const sub of ['cache', 'logs']) {
        const subdir = path.join(dir, sub);
        fs.mkdirSync(subdir, { recursive: true });
        const child = path.join(subdir, `.12player-write-test-${process.pid}-${Date.now()}`);
        fs.writeFileSync(child, 'ok', 'utf8');
        fs.unlinkSync(child);
      }
      const cacheProbe = path.join(dir, 'cache', `.probe-dir-${process.pid}-${Date.now()}`);
      fs.mkdirSync(cacheProbe);
      fs.rmdirSync(cacheProbe);
    }
    return true;
  } catch (error) {
    if (process.env.PT_DEBUG_USERDATA) console.error('[userData probe]', dir, error && error.code, error && error.message);
    return false;
  }
}

function portableUserData() {
  const exeDir = path.dirname(process.execPath);
  const marker = path.join(exeDir, 'portable.txt');
  const enabled = process.argv.includes('--portable') || fs.existsSync(marker);
  if (!enabled) return null;
  return path.join(exeDir, 'data');
}

function chooseUserData() {
  const candidates = [];
  if (process.env.PT_USER_DATA) candidates.push(path.resolve(process.env.PT_USER_DATA));
  const portable = portableUserData();
  if (portable) candidates.push(portable);
  candidates.push(app.getPath('userData'));
  // 受限/沙箱进程下，工作区通常带有可写标签；优先于程序目录，避免 FFmpeg 子进程无法写入。
  candidates.push(path.join(process.cwd(), '.user-data'));
  candidates.push(path.join(path.dirname(process.execPath), 'user-data'));
  try { candidates.push(path.join(app.getPath('temp'), '1-2-Player')); } catch {}
  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    if (isWritableDirectory(candidate, true)) {
      app.setPath('userData', candidate);
      console.log('[userData]', candidate);
      return candidate;
    }
    console.warn('[userData] not writable:', candidate);
  }
  const fallback = app.getPath('userData');
  console.error('[userData] no writable candidate, using', fallback);
  return fallback;
}

chooseUserData();
if (process.platform === 'win32') app.setAppUserModelId('com.1-2-player.app');

// 崩溃取证：本地留存 minidump，并记录子进程/渲染进程异常，便于定位 0x80000003 这类无日志退出。
try {
  const crashDir = path.join(app.getPath('userData'), 'crash-dumps');
  fs.mkdirSync(crashDir, { recursive: true });
  app.setPath('crashDumps', crashDir);
  crashReporter.start({
    productName: '1-2-Player',
    companyName: '1-2-Player',
    submitURL: '',
    uploadToServer: false,
    compress: true,
  });
} catch (error) {
  console.error('[crashReporter]', error);
}

const BOOT_T0 = Date.now();

try {
  logger.info('main.boot', {
    pid: process.pid,
    packaged: app.isPackaged,
    argv: process.argv.slice(1),
    viaLauncher: process.env.P12_VIA_LAUNCHER === '1',
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  });
} catch {}

app.on('child-process-gone', (_event, details) => {
  try {
    logger.info('main.child-process-gone', {
      type: details.type,
      reason: details.reason,
      exitCode: details.exitCode,
      serviceName: details.serviceName || null,
    });
  } catch {}
});

app.on('render-process-gone', (_event, _contents, details) => {
  try {
    logger.error('main.render-process-gone', new Error('render process gone: ' + details.reason), {
      exitCode: details.exitCode,
    });
  } catch {}
});

function resolveExportDir() {
  const settings = settingsStore.get();
  const fallback = path.join(app.getPath('userData'), 'exports');
  const candidates = [settings.export.lastDir, app.getPath('videos'), app.getPath('pictures'), fallback];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (isWritableDirectory(candidate)) return candidate;
  }
  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

let mainWindow = null;
let cropWindow = null;
let transcodeWindow = null;
let montageWindow = null;
let paintWindow = null;
// T17：唯一独立置顶画笔窗由主进程独占管理（want/phase/gen），不再有应用内浮层或 detached 协议。
const brush = { win: null, want: false, phase: 'closed', gen: 0, queue: Promise.resolve(), saveTimer: null, quitting: false, testFailConsumed: false, lastError: null };

// 裁剪窗口的位置/尺寸记忆：保存在 userData 下，多屏变化时夹回可见工作区。
function cropBoundsFile() {
  return path.join(app.getPath('userData'), 'crop-window.json');
}

function fitCropBounds(bounds) {
  if (!bounds || typeof bounds !== 'object') return null;
  const width = Math.max(760, Math.min(4000, Math.round(Number(bounds.width) || 1080)));
  const height = Math.max(480, Math.min(3000, Math.round(Number(bounds.height) || 700)));
  const x = Math.round(Number(bounds.x));
  const y = Math.round(Number(bounds.y));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const { screen } = require('electron');
  const visible = screen.getAllDisplays().some((display) => {
    const area = display.workArea;
    return x < area.x + area.width && x + width > area.x && y < area.y + area.height && y + height > area.y;
  });
  return visible ? { x, y, width, height } : null;
}

function readCropBounds() {
  try {
    return fitCropBounds(JSON.parse(fs.readFileSync(cropBoundsFile(), 'utf8')));
  } catch {
    return null;
  }
}

function writeCropBounds(bounds) {
  try {
    fs.writeFileSync(cropBoundsFile(), JSON.stringify(bounds), 'utf8');
  } catch (error) {
    if (process.env.PT_DEBUG) console.log('[crop-window] 保存位置失败', error.message);
  }
}
let maya = null;
let mayaBridge = null;
let lastMayaInbound = 0;
// Maya 同步帧统计：每 5 秒落一条日志，用于复盘“同步时卡顿”是帧率太低还是渲染跟不上。
const mayaFrameStats = { count: 0, playing: 0, lastFrame: 0, since: Date.now() };
const mayaPushStats = { count: 0, lastFrame: 0, since: Date.now() };

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function formatDiagnostic(info) {
  const lines = [info.message || '未知错误'];
  if (info.code) lines.push('错误码：' + info.code);
  if (info.stderr) lines.push('FFmpeg stderr：\n' + info.stderr);
  if (info.args) lines.push('FFmpeg 参数：\n' + info.args.join(' '));
  lines.push('日志文件：' + info.logPath);
  return lines.join('\n\n');
}

// 自动化测试窗口位置：默认在带 --remote-debugging-port 的测试启动时移到屏幕外，
// 避免弹窗打扰正在工作的显示器；PT_TEST_WINDOW=secondary 时放到副屏。
function testWindowPlacement() {
  const mode = process.env.PT_TEST_WINDOW
    || (process.argv.some((arg) => String(arg).startsWith('--remote-debugging-port')) ? 'offscreen' : '');
  if (mode === 'actual') return null;
  if (mode === 'offscreen') return { x: -4000, y: -4000 };
  if (mode === 'secondary') {
    const { screen } = require('electron');
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    const target = displays.find((display) => display.id !== primary.id) || primary;
    return { x: target.workArea.x + 24, y: target.workArea.y + 24 };
  }
  return null;
}

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function readWindowState() {
  try {
    const raw = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    const width = Math.round(Number(raw.width));
    const height = Math.round(Number(raw.height));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1000 || height < 640) return null;
    const bounds = { x: Math.round(Number(raw.x)), y: Math.round(Number(raw.y)), width, height };
    if (!Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) return null;
    const { screen } = require('electron');
    const visible = screen.getAllDisplays().some((display) => {
      const area = display.workArea;
      return bounds.x < area.x + area.width && bounds.x + bounds.width > area.x
        && bounds.y < area.y + area.height && bounds.y + bounds.height > area.y;
    });
    if (!visible) return null;
    return { ...bounds, maximized: !!raw.maximized };
  } catch {
    return null;
  }
}

function writeWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true });
    fs.writeFileSync(windowStatePath(), JSON.stringify({ ...bounds, maximized }, null, 2), 'utf8');
  } catch {
    /* 状态文件写失败不应影响退出 */
  }
}

// ---------------------------------------------------------------------------
// T17：唯一独立置顶画笔窗。主进程是唯一状态所有者：
// want（用户想开着吗）/ phase（closed|opening|open）/ gen（代次，忽略旧窗晚到事件）。
// 渲染层只根据 p1:brush-state 或 toggle/close 的返回值显示按钮选中与绘制层。
// ---------------------------------------------------------------------------
function brushBoundsFilePath() {
  return path.join(app.getPath('userData'), 'brush-window.json');
}

function readBrushBounds() {
  try {
    const { screen } = require('electron');
    const raw = JSON.parse(fs.readFileSync(brushBoundsFilePath(), 'utf8'));
    return brushBounds.fitBrushBounds(raw, screen.getAllDisplays());
  } catch {
    return null;
  }
}

function writeBrushBounds(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const { screen } = require('electron');
    const raw = typeof win.getNormalBounds === 'function' ? win.getNormalBounds() : win.getBounds();
    const fitted = brushBounds.fitBrushBounds(raw, screen.getAllDisplays());
    if (!fitted) return;
    fs.mkdirSync(path.dirname(brushBoundsFilePath()), { recursive: true });
    fs.writeFileSync(brushBoundsFilePath(), JSON.stringify(fitted), 'utf8');
  } catch {
    /* 位置记忆写失败不影响画笔使用 */
  }
}

function scheduleBrushBoundsSave(win, gen) {
  clearTimeout(brush.saveTimer);
  brush.saveTimer = setTimeout(() => {
    brush.saveTimer = null;
    if (brush.win === win && brush.gen === gen && !win.isDestroyed()) writeBrushBounds(win);
  }, 300);
}

function brushSnapshot(extra) {
  const alive = !!brush.win && !brush.win.isDestroyed();
  return {
    active: brush.phase === 'open' && alive,
    windowOpen: alive,
    opening: brush.phase === 'opening',
    seq: brush.gen,
    ...(extra || {}),
  };
}

function broadcastBrushState(reason, extra) {
  const payload = brushSnapshot({ reason, ...(extra || {}) });
  send('p1:brush-state', payload);
  if (brush.win && !brush.win.isDestroyed()) brush.win.webContents.send('p1:brush-state', payload);
  return payload;
}

function enqueueBrush(task) {
  const run = brush.queue.then(task, task);
  brush.queue = run.then(() => {}, () => {});
  return run;
}

function disposeBrushWindow() {
  clearTimeout(brush.saveTimer);
  brush.saveTimer = null;
  const win = brush.win;
  brush.win = null;
  brush.gen += 1;
  brush.phase = 'closed';
  brush.want = false;
  if (win && !win.isDestroyed()) {
    writeBrushBounds(win);
    try { win.destroy(); } catch {}
  }
}

function hideBrushWithMain() {
  if (brush.win && !brush.win.isDestroyed() && brush.phase === 'open') brush.win.hide();
}

// T17 评审修正：主窗可见且未最小化时才让画笔窗显示/抢焦点（opening 期间主窗可能已最小化/隐藏）。
function mainWindowAllowsBrushShow() {
  return !!mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized() && mainWindow.isVisible();
}

function showBrushWithMain() {
  if (brush.want && brush.phase === 'open' && brush.win && !brush.win.isDestroyed()) {
    try {
      brush.win.setAlwaysOnTop(true);
      brush.win.showInactive();
    } catch {}
  }
}

function bindMainWindowLifecycle(win) {
  win.on('minimize', hideBrushWithMain);
  win.on('hide', hideBrushWithMain);
  win.on('restore', showBrushWithMain);
  win.on('show', showBrushWithMain);
  // 主窗关闭/退出：先同步销毁画笔窗，不能留下 alwaysOnTop 孤窗阻止退出。
  win.on('close', disposeBrushWindow);
  win.on('closed', () => {
    disposeBrushWindow();
    if (mainWindow === win) mainWindow = null;
  });
}

async function reconcileBrushLocked(trigger) {
  if (brush.quitting) return { ...brushSnapshot({ reason: 'quit' }), ok: false, code: 'quitting', message: '应用正在退出' };
  if (!brush.want) {
    if (brush.win) {
      const win = brush.win;
      clearTimeout(brush.saveTimer);
      brush.saveTimer = null;
      writeBrushBounds(win);
      brush.win = null;
      brush.gen += 1;
      brush.phase = 'closed';
      try { win.destroy(); } catch {}
      return { ...broadcastBrushState(trigger), ok: true };
    }
    brush.phase = 'closed';
    return { ...broadcastBrushState(trigger), ok: true };
  }
  if (brush.win && !brush.win.isDestroyed()) {
    if (brush.win.isMinimized()) brush.win.restore();
    brush.win.setAlwaysOnTop(true);
    brush.win.show();
    brush.win.focus();
    return { ...broadcastBrushState('reused'), ok: true, reused: true };
  }
  const myGen = ++brush.gen;
  brush.phase = 'opening';
  broadcastBrushState('opening');
  let win = null;
  try {
    if (process.env.PT_TEST_BRUSH_FAIL_ONCE === '1' && !brush.testFailConsumed) {
      brush.testFailConsumed = true;
      const injected = new Error('测试注入：画笔工具箱未能创建');
      injected.code = 'test-injected';
      throw injected;
    }
    const { screen } = require('electron');
    const displays = screen.getAllDisplays();
    const savedBounds = readBrushBounds();
    const mainBounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getNormalBounds() : null;
    const bounds = savedBounds || brushBounds.defaultBrushBounds(mainBounds, displays);
    const winOptions = {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      minWidth: brushBounds.MIN_WIDTH,
      minHeight: brushBounds.MIN_HEIGHT,
      title: '画笔工具箱',
      backgroundColor: '#15171b',
      alwaysOnTop: true,
      resizable: true,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        preload: path.join(__dirname, 'preload.js'),
      },
    };
    win = new BrowserWindow(winOptions);
    brush.win = win;
    brush.lastError = null;
    win.on('move', () => scheduleBrushBoundsSave(win, myGen));
    win.on('resize', () => scheduleBrushBoundsSave(win, myGen));
    win.on('close', () => { if (brush.win === win) writeBrushBounds(win); });
    win.on('closed', () => {
      // 系统 X / Alt+F4 等外部关窗；旧窗晚到事件不得清掉新窗。
      if (brush.win !== win || brush.gen !== myGen) return;
      clearTimeout(brush.saveTimer);
      brush.saveTimer = null;
      brush.win = null;
      brush.want = false;
      brush.phase = 'closed';
      brush.gen += 1;
      broadcastBrushState('window-closed');
    });
    win.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('file://')) event.preventDefault();
    });
    const reactEntry = path.join(__dirname, '..', 'dist-react', 'index.html');
    await win.loadFile(reactEntry, { query: { brush: '1' } });
    if (brush.win !== win || brush.gen !== myGen) {
      if (!win.isDestroyed()) win.destroy();
      return { ...brushSnapshot({ reason: 'stale' }), ok: false, code: 'stale', message: '画笔窗状态已变化，请重试' };
    }
    if (!brush.want || brush.quitting) {
      brush.win = null;
      brush.gen += 1;
      brush.phase = 'closed';
      try { win.destroy(); } catch {}
      return { ...broadcastBrushState('closed'), ok: true };
    }
    brush.phase = 'open';
    win.setAlwaysOnTop(true);
    // T17 评审修正：opening 期间主窗可能已最小化/隐藏。此时保持画笔逻辑开启但先隐藏；
    // 主窗 restore/show 时 showBrushWithMain 会重新显示（仍置顶、不抢主窗焦点），不在前台闪出。
    if (mainWindowAllowsBrushShow()) {
      win.show();
      win.focus();
    } else {
      win.hide();
    }
    return { ...broadcastBrushState('opened'), ok: true };
  } catch (error) {
    const wasCurrent = brush.win === win || (win === null && brush.gen === myGen);
    if (!wasCurrent) {
      // 旧代失败不得广播 open-failed / 覆盖 lastError，也不能清掉当前新窗。
      if (win && !win.isDestroyed()) {
        try { win.destroy(); } catch {}
      }
      return { ...brushSnapshot({ reason: 'stale' }), ok: false, code: 'stale', message: '画笔窗状态已变化，请重试' };
    }
    if (win && brush.win === win) brush.win = null;
    brush.gen += 1;
    brush.phase = 'closed';
    brush.want = false;
    clearTimeout(brush.saveTimer);
    brush.saveTimer = null;
    if (win && !win.isDestroyed()) {
      try { win.destroy(); } catch {}
    }
    const code = error && error.code ? String(error.code) : 'open-failed';
    const message = error && error.message ? String(error.message) : '未知错误';
    brush.lastError = { code, message };
    const payload = broadcastBrushState('open-failed', { code, message });
    return { ...payload, ok: false, code, message };
  }
}

function createWindow() {
  const testPlacement = testWindowPlacement();
  const saved = testPlacement ? null : readWindowState();
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1000,
    minHeight: 640,
    ...(testPlacement || saved || {}),
    backgroundColor: '#15171b',
    show: false,
    frame: false,
    title: '1-2-Player',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  win.once('ready-to-show', () => {
    if (saved?.maximized) win.maximize();
    win.show();
    logger.info('main.readyToShow', { ms: Date.now() - BOOT_T0 });
    if (process.env.PT_DEBUG) {
      console.log('[window]', JSON.stringify({ bounds: win.getBounds(), content: win.getContentBounds() }));
    }
  });
  win.webContents.on('console-message', (event) => {
    if (process.env.PT_DEBUG) console.log('[renderer]', event.message || '');
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  const reactEntry = path.join(__dirname, '..', 'dist-react', 'index.html');
  if (process.env.PT_REACT !== '0' && fs.existsSync(reactEntry)) {
    win.loadFile(reactEntry);
  } else {
    win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  }

  win.webContents.once('did-finish-load', async () => {
    logger.info('main.didFinishLoad', { ms: Date.now() - BOOT_T0 });
    try {
      const psdArg = process.argv.slice(1).find((arg) => /\.psd$/i.test(String(arg)) && fs.existsSync(String(arg)));
      if (psdArg) {
        setTimeout(() => {
          if (!win.isDestroyed()) win.webContents.send('p1:open-psd', path.resolve(String(psdArg)));
        }, 800);
      }
      if (process.env.PT_DEMO_DIR) {
        const scan = await sequences.scan([process.env.PT_DEMO_DIR]);
        if (scan.files.length && scan.groups.length) {
          const group = scan.groups[0];
          const sequence = await sequences.commit({
            sessionId: scan.sessionId,
            prefix: group.prefix,
            rule: scan.rules[0],
            hold: Number(process.env.PT_DEMO_HOLD) || 2,
            fps: '24',
          });
          await win.webContents.executeJavaScript('window.__ptLoadDemo && window.__ptLoadDemo(' + JSON.stringify(sequence) + ')');
          const internal = sequences.get(sequence.id);
          if (internal) proxy.start(internal, settingsStore.get(), send).catch(() => {});
        }
      }
      if (process.env.PT_UI_SCRIPT) {
        await win.webContents.executeJavaScript(process.env.PT_UI_SCRIPT);
      }
    } catch (err) {
      console.error('demo failed', err);
    }
    if (process.env.PT_SCREENSHOT) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      try {
        const image = await win.webContents.capturePage();
        fs.writeFileSync(process.env.PT_SCREENSHOT, image.toPNG());
      } catch (err) {
        console.error('screenshot failed', err);
      }
      app.quit();
    }
  });
  let saveStateTimer = null;
  const scheduleSaveState = () => {
    if (testPlacement) return;
    clearTimeout(saveStateTimer);
    saveStateTimer = setTimeout(() => writeWindowState(win), 350);
  };
  win.on('resize', scheduleSaveState);
  win.on('move', scheduleSaveState);
  win.on('maximize', scheduleSaveState);
  win.on('unmaximize', scheduleSaveState);
  win.on('close', () => {
    clearTimeout(saveStateTimer);
    writeWindowState(win);
  });

  bindMainWindowLifecycle(win);
  return win;
}

function windowFor(event) {
  return BrowserWindow.fromWebContents(event.sender) || mainWindow;
}

function applyAlwaysOnTop(win, enabled) {
  if (!win || win.isDestroyed()) return;
  // Windows 上显式传 level 不会改变置顶语义，反而可能留下异常 Z 序；
  // macOS 使用 floating/normal，避免 screen-saver 级别压过普通窗口。
  if (process.platform === 'darwin') {
    win.setAlwaysOnTop(enabled, enabled ? 'floating' : 'normal');
  } else {
    win.setAlwaysOnTop(enabled);
  }
}

function rememberImportPath(inputPath) {
  try {
    const stat = fs.statSync(inputPath);
    const dir = stat.isDirectory() ? inputPath : path.dirname(inputPath);
    if (!dir || !fs.existsSync(dir)) return;
    const settings = settingsStore.get();
    if (settings.ui.lastImportDir !== dir) {
      settings.ui.lastImportDir = dir;
      settingsStore.save(settings);
    }
  } catch {}
}

function registerIpc() {
  ipcMain.handle('dialog:pickFolder', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '选择序列帧文件夹',
      defaultPath: settings.ui.lastImportDir || app.getPath('pictures'),
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    rememberImportPath(result.filePaths[0]);
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:pickImages', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '选择序列帧图片',
      defaultPath: settings.ui.lastImportDir || app.getPath('pictures'),
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'tga', 'tif', 'tiff', 'bmp', 'webp', 'exr', 'dpx'] },
        { name: '全部文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    rememberImportPath(result.filePaths[0]);
    return result.filePaths;
  });

  ipcMain.handle('scan:paths', async (_event, paths) => {
    if (!Array.isArray(paths) || !paths.length) throw new Error('没有收到文件');
    const valid = paths.filter((p) => typeof p === 'string' && p.length > 0);
    if (!valid.length) throw new Error('没有收到有效路径');
    rememberImportPath(valid[0]);
    return sequences.scan(valid);
  });

  ipcMain.handle('scan:analyze', async (_event, payload) => {
    return sequences.analyze(payload.sessionId, payload.rule);
  });

  ipcMain.handle('import:commit', async (_event, payload) => {
    const sequence = await sequences.commit(payload);
    const settings = settingsStore.get();
    settings.import.defaultHold = sequence.defaultHold;
    settings.import.fps = sequence.fps;
    settingsStore.save(settings);
    const internal = sequences.get(sequence.id);
    if (internal) {
      proxy.start(internal, settings, send).catch((err) => {
        send('proxy:error', { sequenceId: sequence.id, message: err.message || '代理生成失败' });
      });
    }
    return sequence;
  });

  ipcMain.handle('proxy:cancel', async (_event, sequenceId) => {
    proxy.cancel(sequenceId);
    return true;
  });

  ipcMain.handle('p1:pickImageFolder', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '导入序列帧文件夹',
      defaultPath: settings.ui.lastImportDir || app.getPath('pictures'),
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    rememberImportPath(result.filePaths[0]);
    return result.filePaths[0];
  });

  ipcMain.handle('p1:pickImages', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '导入序列帧图片',
      defaultPath: settings.ui.lastImportDir || app.getPath('pictures'),
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'tga', 'tif', 'tiff', 'bmp', 'webp', 'exr', 'dpx'] },
        { name: '全部文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    rememberImportPath(result.filePaths[0]);
    return result.filePaths;
  });

  ipcMain.handle('p1:pickSingleImage', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '导入单张图片',
      defaultPath: settings.ui.lastImportDir || app.getPath('pictures'),
      properties: ['openFile'],
      filters: [
        { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'tga', 'tif', 'tiff', 'bmp', 'webp', 'exr', 'dpx'] },
        { name: '全部文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    rememberImportPath(result.filePaths[0]);
    return result.filePaths[0];
  });

  ipcMain.handle('p1:pickVideo', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '导入视频',
      defaultPath: settings.ui.lastImportDir || app.getPath('videos'),
      properties: ['openFile'],
      filters: [
        { name: '视频', extensions: p1.VIDEO_EXTENSIONS },
        { name: '全部文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    rememberImportPath(result.filePaths[0]);
    return result.filePaths[0];
  });

  ipcMain.handle('p1:pickFbx', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '导入 FBX 骨骼动画',
      defaultPath: settings.ui.lastImportDir || app.getPath('documents'),
      properties: ['openFile'],
      filters: [
        { name: 'FBX 模型', extensions: ['fbx'] },
        { name: '全部文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    rememberImportPath(result.filePaths[0]);
    return result.filePaths[0];
  });

  ipcMain.handle('p1:readFbx', async (_event, filePath) => {
    const data = await fs.promises.readFile(filePath);
    return { name: path.basename(filePath), data };
  });

  ipcMain.handle('p1:writePsdLayer', async (_event, dataUrl) => {
    const match = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''));
    if (!match) throw new Error('PSD 图层编码无效');
    const buffer = Buffer.from(match[1], 'base64');
    if (buffer.length > 128 * 1024 * 1024) throw new Error('PSD 图层超过 128MB');
    const dir = path.join(app.getPath('userData'), 'psd-cache');
    await fs.promises.mkdir(dir, { recursive: true });
    const hash = crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 20);
    const file = path.join(dir, hash + '.png');
    if (!fs.existsSync(file)) await fs.promises.writeFile(file, buffer);
    return pathToFileURL(file).href;
  });

  ipcMain.handle('p1:pickExposureCsv', async () => {
    const fixture = process.env.PT_TEST_CSV;
    if (fixture && fs.existsSync(fixture)) {
      return { name: path.basename(fixture), text: await fs.promises.readFile(fixture, 'utf8') };
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '导入律表 / 曝光表 CSV',
      defaultPath: lastImportDir || undefined,
      properties: ['openFile'],
      filters: [{ name: 'CSV', extensions: ['csv', 'txt'] }],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const filePath = result.filePaths[0];
    lastImportDir = path.dirname(filePath);
    const stat = await fs.promises.stat(filePath);
    if (stat.size > 5 * 1024 * 1024) throw new Error('CSV 超过 5MB');
    const text = await fs.promises.readFile(filePath, 'utf8');
    return { name: path.basename(filePath), text };
  });

  ipcMain.handle('p1:pickPsd', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '导入 PSD 分层',
      defaultPath: settings.ui.lastImportDir || app.getPath('documents'),
      properties: ['openFile'],
      filters: [
        { name: 'Photoshop 文档', extensions: ['psd'] },
        { name: '全部文件', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    settingsStore.update({ ui: { ...settings.ui, lastImportDir: path.dirname(result.filePaths[0]) } });
    return result.filePaths[0];
  });

  ipcMain.handle('p1:readPsd', async (_event, filePath) => {
    const data = await fs.promises.readFile(filePath);
    return { name: path.basename(filePath), data };
  });

  ipcMain.handle('p1:openTranscoder', async () => {
    if (transcodeWindow && !transcodeWindow.isDestroyed()) {
      transcodeWindow.focus();
      return { ok: true, reused: true };
    }
    const reactEntry = path.join(__dirname, '..', 'dist-react', 'index.html');
    const win = new BrowserWindow({
      width: 980, height: 680, minWidth: 820, minHeight: 560,
      title: '格式转换 · 1-2-Player', backgroundColor: '#15171b', show: false, frame: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
    });
    transcodeWindow = win;
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => { if (transcodeWindow === win) transcodeWindow = null; });
    await win.loadFile(reactEntry, { query: { transcode: '1' } });
    return { ok: true };
  });
  ipcMain.handle('p1:pickTranscodeSource', async (_event, kind) => {
    if (kind === 'images') {
      const res = await dialog.showOpenDialog({ title: '选择图片序列文件夹', properties: ['openDirectory'] });
      return res.canceled ? null : res.filePaths[0];
    }
    const filters = kind === 'audio'
      ? [{ name: '音频', extensions: ['wav', 'mp3', 'm4a', 'flac', 'aac', 'ogg'] }]
      : [{ name: '视频', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'] }];
    const res = await dialog.showOpenDialog({ title: '选择源文件', properties: ['openFile'], filters });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('p1:pickTranscodeOutput', async (_event, payload) => {
    const res = await dialog.showSaveDialog({ title: '选择输出文件', defaultPath: payload?.defaultPath || undefined });
    return res.canceled ? null : res.filePath;
  });
  ipcMain.handle('p1:startTranscode', async (event, payload) => {
    return transcoder.startTranscode(payload, (channel, data) => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, data);
    });
  });
  ipcMain.handle('p1:pickTranscodeImages', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择图片（可多选）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff', 'bmp', 'tga', 'exr', 'dpx'] }],
    });
    return res.canceled ? [] : res.filePaths;
  });
  ipcMain.handle('p1:pickTranscodeFolder', async (_event, payload) => {
    const res = await dialog.showOpenDialog({ title: '选择输出文件夹', properties: ['openDirectory'], defaultPath: payload?.defaultPath || undefined });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('p1:startImageConvert', async (event, payload) => {
    return transcoder.startImageConvert(payload, (channel, data) => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, data);
    });
  });
  ipcMain.handle('p1:transcodePlan', async (_event, payload) => transcoder.planTranscode(payload));
  ipcMain.handle('p1:cancelTranscode', async (_event, jobId) => transcoder.cancelTranscode(jobId));
  // T15 批量改名：仅 IPC 注册转发，实现位于 main/transcoder.js
  ipcMain.handle('p1:renamePickFiles', async (event) => transcoder.renamePickFiles(BrowserWindow.fromWebContents(event.sender)));
  ipcMain.handle('p1:renamePickFolder', async (event) => transcoder.renamePickFolder(BrowserWindow.fromWebContents(event.sender)));
  ipcMain.handle('p1:renamePickOutputDir', async (event, payload) => transcoder.renamePickOutputDir(payload, BrowserWindow.fromWebContents(event.sender)));
  ipcMain.handle('p1:renameCheckTargets', async (_event, payload) => transcoder.planRename(payload));
  ipcMain.handle('p1:renameExecute', async (_event, payload) => transcoder.executeRename(payload));
  ipcMain.handle('p1:openCropWindow', async (_event, payload) => {
    if (cropWindow && !cropWindow.isDestroyed()) {
      cropWindow.webContents.send('p1:crop-payload', payload);
      cropWindow.focus();
      return { ok: true, reused: true };
    }
    const reactEntry = path.join(__dirname, '..', 'dist-react', 'index.html');
    const cropPlacement = testWindowPlacement();
    const savedBounds = cropPlacement ? null : readCropBounds();
    const win = new BrowserWindow({
      width: 1080,
      height: 700,
      minWidth: 760,
      minHeight: 480,
      ...(cropPlacement || savedBounds || {}),
      title: '精调裁剪 · ' + (payload && payload.clip ? payload.clip.name : ''),
      backgroundColor: '#15171b',
      show: false,
      frame: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        preload: path.join(__dirname, 'preload.js'),
      },
    });
    cropWindow = win;
    win.once('ready-to-show', () => win.show());
    let boundsTimer = null;
    const rememberBounds = () => {
      if (cropPlacement || win.isDestroyed()) return;
      writeCropBounds(win.getBounds());
    };
    const scheduleRemember = () => {
      if (cropPlacement) return;
      clearTimeout(boundsTimer);
      boundsTimer = setTimeout(rememberBounds, 300);
    };
    win.on('resize', scheduleRemember);
    win.on('move', scheduleRemember);
    win.on('close', () => { clearTimeout(boundsTimer); rememberBounds(); });
    win.on('closed', () => { if (cropWindow === win) cropWindow = null; });
    win.webContents.on('console-message', (event) => {
      if (process.env.PT_DEBUG) console.log('[crop-renderer]', event.message || '');
    });
    win.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('file://')) event.preventDefault();
    });
    await win.loadFile(reactEntry, { query: { crop: '1' } });
    win.webContents.send('p1:crop-payload', payload);
    return { ok: true };
  });

  ipcMain.handle('p1:openPaintWindow', async (_event, payload) => {
    if (paintWindow && !paintWindow.isDestroyed()) {
      paintWindow.webContents.send('p1:paint-payload', payload);
      paintWindow.focus();
      return { ok: true, reused: true };
    }
    const reactEntry = path.join(__dirname, '..', 'dist-react', 'index.html');
    const win = new BrowserWindow({
      width: 1100,
      height: 800,
      minWidth: 860,
      minHeight: 620,
      title: '画笔标注 · ' + (payload && payload.clipName ? payload.clipName : ''),
      backgroundColor: '#15171b',
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        preload: path.join(__dirname, 'preload.js'),
      },
    });
    paintWindow = win;
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => { if (paintWindow === win) paintWindow = null; });
    win.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('file://')) event.preventDefault();
    });
    await win.loadFile(reactEntry, { query: { paint: '1' } });
    setTimeout(() => { if (!win.isDestroyed()) win.webContents.send('p1:paint-payload', payload); }, 120);
    return { ok: true };
  });

  ipcMain.on('p1:paint-apply', (_event, payload) => {
    send('p1:paint-apply', payload);
    if (paintWindow && !paintWindow.isDestroyed()) paintWindow.close();
  });
  ipcMain.on('p1:paint-cancel', () => {
    if (paintWindow && !paintWindow.isDestroyed()) paintWindow.close();
  });

  // T17：主窗“画笔”按钮/主窗 F8 与画笔窗 F8/关闭都走这套 IPC；串行队列避免快速开关竞态。
  ipcMain.handle('p1:brushToggle', () => {
    if (brush.quitting) return { ...brushSnapshot({ reason: 'quit' }), ok: false, code: 'quitting', message: '应用正在退出' };
    // T17 评审修正：want 必须在 IPC 到达时立即翻转，不能等排队任务/loadFile 完成才翻转；
    // 这样 opening 期间再次 toggle 或 close 才能取消本次加载，不会先闪开一下再关闭。
    brush.want = !brush.want;
    return enqueueBrush(() => reconcileBrushLocked('toggle'));
  });

  ipcMain.handle('p1:brushClose', () => {
    brush.want = false;
    return enqueueBrush(() => reconcileBrushLocked('close'));
  });

  ipcMain.handle('p1:brushState', () => brushSnapshot({ reason: 'sync' }));

  ipcMain.on('p1:brush-command', (_event, command) => {
    // 仅转发工具设置/撤销等到主窗渲染层；开、关、active 由主进程状态机决定。
    if (command && typeof command === 'object' && command.type !== 'active' && command.type !== 'detached' && command.type !== 'target') {
      send('p1:brush-command', command);
    }
  });

  ipcMain.handle('p1:openMontageWindow', async (_event, payload) => {
    if (montageWindow && !montageWindow.isDestroyed()) {
      montageWindow.webContents.send('p1:montage-payload', payload);
      montageWindow.focus();
      return { ok: true, reused: true };
    }
    const reactEntry = path.join(__dirname, '..', 'dist-react', 'index.html');
    const placement = testWindowPlacement();
    const win = new BrowserWindow({
      width: 1180,
      height: 760,
      minWidth: 900,
      minHeight: 600,
      ...(placement || {}),
      title: '多画面构图 · ' + (payload && payload.projectName ? payload.projectName : ''),
      backgroundColor: '#15171b',
      show: false,
      frame: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        preload: path.join(__dirname, 'preload.js'),
      },
    });
    montageWindow = win;
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => { if (montageWindow === win) montageWindow = null; });
    win.webContents.on('console-message', (event) => {
      if (process.env.PT_DEBUG) console.log('[montage-renderer]', event.message || '');
    });
    win.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith('file://')) event.preventDefault();
    });
    await win.loadFile(reactEntry, { query: { montage: '1' } });
    setTimeout(() => { if (!win.isDestroyed()) win.webContents.send('p1:montage-payload', payload); }, 250);
    return { ok: true };
  });

  ipcMain.on('p1:montage-apply', (_event, payload) => {
    send('p1:montage-apply', payload);
    if (montageWindow && !montageWindow.isDestroyed()) montageWindow.close();
  });
  ipcMain.on('p1:montage-cancel', () => {
    if (montageWindow && !montageWindow.isDestroyed()) montageWindow.close();
  });

  ipcMain.on('p1:crop-preview', (_event, payload) => send('p1:crop-preview', payload));
  ipcMain.on('p1:crop-apply', (_event, payload) => {
    send('p1:crop-apply', payload);
    if (cropWindow && !cropWindow.isDestroyed()) cropWindow.close();
  });
  ipcMain.on('p1:crop-cancel', () => {
    if (cropWindow && !cropWindow.isDestroyed()) cropWindow.close();
  });

  ipcMain.handle('p1:scanImages', async (_event, paths) => {
    if (!Array.isArray(paths) || !paths.length) throw new Error('没有收到图片路径');
    rememberImportPath(paths[0]);
    return sequences.scan(paths);
  });

  ipcMain.handle('p1:analyzeImages', async (_event, payload) => {
    return sequences.analyze(payload.sessionId, payload.rule);
  });

  ipcMain.handle('p1:saveMarkersCsv', async (event, payload) => {
    const safe = payload || {};
    const name = String(safe.name || '工程').replace(/[\\/:*?"<>|]/g, '_');
    const result = await dialog.showSaveDialog(windowFor(event), {
      title: '导出标注表',
      defaultPath: `${name}-标注.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      const csv = markerCsv.build(Array.isArray(safe.markers) ? safe.markers : [], Number(safe.fps) || 24);
      await require('node:fs').promises.writeFile(result.filePath, csv, 'utf8');
      return { ok: true, path: result.filePath };
    } catch (error) {
      return { ok: false, error: String(error && error.message ? error.message : error) };
    }
  });

  ipcMain.handle('p1:detectNaming', async (_event, payload) => {
    return sequences.detect(payload.sessionId, payload.mode);
  });

  ipcMain.handle('p1:commitImages', async (_event, payload) => {
    const sequence = await p1.commitImages(payload);
    void plugins.emit('media:import', { type: 'images', sequence });
    return sequence;
  });

  ipcMain.handle('p1:getImageSource', async (_event, sequenceId) => {
    const internal = sequences.get(sequenceId);
    if (!internal) return null;
    return p1.sourceFromSequence(sequences.publicSequence(internal));
  });

  ipcMain.handle('p1:importVideo', async (_event, filePath) => {
    const source = await p1.importVideo(filePath);
    void plugins.emit('media:import', { type: 'video', source });
    return source;
  });

  ipcMain.handle('p1:importSingleImage', async (_event, filePath) => {
    const source = await p1.importSingleImage(filePath);
    void plugins.emit('media:import', { type: 'images', source });
    return source;
  });

  ipcMain.handle('p1:pickAudio', async (event) => {
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '导入音频',
      filters: [{ name: '音频', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'] }],
      properties: ['openFile'],
    });
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
  });

  ipcMain.handle('p1:importAudio', async (_event, payload) => {
    const source = await p1.importAudio(payload?.path, payload?.fps);
    void plugins.emit('media:import', { type: 'audio', source });
    return source;
  });

  ipcMain.handle('p1:waveform', async (_event, filePath) => {
    try {
      return { ok: true, data: await p1.waveform(filePath) };
    } catch (err) {
      return { ok: false, error: String(err && err.message || err) };
    }
  });

  const collectCacheStats = () => {
    const userData = app.getPath('userData');
    const base = cache.root();
    let videoBytes = 0;
    try {
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name.startsWith('videos-')) {
          videoBytes += cache.dirSize(path.join(base, entry.name));
        }
      }
    } catch {}
    const entries = [
      { key: 'video', path: path.join(base, 'videos-*'), size: videoBytes },
      { key: 'psd', path: path.join(userData, 'psd-cache'), size: cache.dirSize(path.join(userData, 'psd-cache')) },
      { key: 'waveform', path: path.join(userData, 'waveforms'), size: cache.dirSize(path.join(userData, 'waveforms')) },
      { key: 'export', path: path.join(base, 'p1-export'), size: cache.dirSize(path.join(base, 'p1-export')) },
      { key: 'session', path: path.join(userData, 'session-cache'), size: cache.dirSize(path.join(userData, 'session-cache')) },
    ];
    return { base, entries, total: entries.reduce((sum, item) => sum + item.size, 0) };
  };
  ipcMain.handle('p1:cacheStats', () => collectCacheStats());
  ipcMain.handle('p1:clearCache', (_event, keys) => {
    const wanted = new Set(Array.isArray(keys) && keys.length ? keys : ['video', 'psd', 'waveform', 'export', 'session']);
    const userData = app.getPath('userData');
    const base = cache.root();
    const remove = (target) => { try { fs.rmSync(target, { recursive: true, force: true }); } catch {} };
    if (wanted.has('psd')) remove(path.join(userData, 'psd-cache'));
    if (wanted.has('waveform')) remove(path.join(userData, 'waveforms'));
    if (wanted.has('export')) remove(path.join(base, 'p1-export'));
    if (wanted.has('session')) remove(path.join(userData, 'session-cache'));
    if (wanted.has('video')) {
      try {
        for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
          if (entry.isDirectory() && entry.name.startsWith('videos-')) remove(path.join(base, entry.name));
        }
      } catch {}
    }
    return collectCacheStats();
  });

  ipcMain.handle('p1:separateAudio', async (_event, payload) => {
    try {
      const source = await p1.separateAudio(payload);
      return { ok: true, source };
    } catch (err) {
      const info = logger.error('audio.separate', err, { payload });
      return { ok: false, error: info, log: logger.tail() };
    }
  });

  ipcMain.handle('p1:saveSession', async (_event, project) => {
    const result = await p1.saveSession(project);
    void plugins.emit('project:save', { project });
    return result;
  });
  ipcMain.handle('p1:loadSession', async () => {
    const result = await p1.loadSession();
    void plugins.emit('project:load', { result });
    return result;
  });
  ipcMain.handle('p1:clearSession', async () => p1.clearSession());

  ipcMain.handle('p1:beginExport', async (_event, payload) => {
    try {
      void plugins.emit('export:before', { payload });
      return await p1.beginFrameExport(payload);
    } catch (err) {
      const info = logger.error('export.begin', err, { payload });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:previewSequenceExport', async (_event, payload) => {
    try {
      return p1.previewSequenceExport(payload);
    } catch (err) {
      const info = logger.error('export.preview', err, { payload });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:directVideoExport', async (_event, payload) => {
    try {
      return await p1.directVideoExport(payload);
    } catch (err) {
      const info = logger.error('export.direct', err, { payload });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:beginStreamExport', async (_event, payload) => {
    try {
      void plugins.emit('export:before', { payload });
      return await p1.beginStreamExport(payload);
    } catch (err) {
      const info = logger.error('export.stream.begin', err, { payload });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:writeStreamFrame', async (_event, payload) => {
    try {
      return await p1.writeStreamFrame(payload.jobId, payload.index, payload.buffer);
    } catch (err) {
      const info = logger.error('export.stream.write', err, { jobId: payload.jobId, index: payload.index });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:writeStreamChunk', async (_event, payload) => {
    try {
      return await p1.writeStreamChunk(payload.jobId, payload.buffer);
    } catch (err) {
      const info = logger.error('export.stream.chunk', err, { jobId: payload.jobId, bytes: payload?.buffer?.byteLength });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:finishStreamExport', async (_event, payload) => {
    try {
      const result = await p1.finishStreamExport(payload.jobId, payload.count, payload.diagnostics);
      void plugins.emit('export:after', { jobId: payload.jobId, result });
      return result;
    } catch (err) {
      const info = logger.error('export.stream.finish', err, { jobId: payload.jobId, count: payload.count });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:cancelStreamExport', async (_event, payload) => p1.cancelStreamExport(payload.jobId));
  ipcMain.handle('p1:writeFrame', async (_event, payload) => {
    try {
      return p1.writeFrame(payload.jobId, payload.index, payload.buffer);
    } catch (err) {
      const info = logger.error('export.writeFrame', err, { jobId: payload.jobId, index: payload.index });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:finishExport', async (_event, payload) => {
    try {
      const result = await p1.finishFrameExport(payload.jobId, payload.count);
      void plugins.emit('export:after', { jobId: payload.jobId, result });
      return result;
    } catch (err) {
      const info = logger.error('export.finish', err, { jobId: payload.jobId, count: payload.count });
      throw new Error(formatDiagnostic(info));
    }
  });
  ipcMain.handle('p1:cancelExport', async (_event, jobId) => p1.cancelFrameExport(jobId));

  ipcMain.handle('logs:getRecent', async () => logger.tail());
  ipcMain.handle('logs:open', async () => { logger.open(); return true; });

  ipcMain.handle('ui:setZoom', async (event, factor) => {
    const win = windowFor(event) || mainWindow;
    const value = Math.max(0.8, Math.min(1.5, Number(factor) || 1));
    if (win && !win.isDestroyed()) win.webContents.setZoomFactor(value);
    return value;
  });

  ipcMain.handle('export:chooseMov', async (event, defaultName) => {
    const mp4 = /\.mp4$/i.test(String(defaultName || ''));
    const settings = settingsStore.get();
    const dir = resolveExportDir();
    const result = await dialog.showSaveDialog(windowFor(event), {
      title: mp4 ? '导出 H.264 MP4' : '导出 H.264 MOV',
      defaultPath: path.join(dir, defaultName || (mp4 ? 'playback.mp4' : 'playback.mov')),
      filters: mp4 ? [{ name: 'MP4 影片', extensions: ['mp4'] }] : [{ name: 'QuickTime 影片', extensions: ['mov'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const chosen = path.resolve(result.filePath);
    logger.info('export.chooseMov', { chosen });
    settings.export.lastDir = path.dirname(chosen);
    settingsStore.save(settings);
    return chosen;
  });

  ipcMain.handle('export:defaultMovPath', async (_event, defaultName) => {
    return path.join(resolveExportDir(), defaultName || 'playback.mov');
  });

  ipcMain.handle('export:defaultPngDir', async () => resolveExportDir());

  ipcMain.handle('export:writableDir', async () => {
    const dir = path.join(app.getPath('userData'), 'exports');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  });

  ipcMain.handle('export:chooseDir', async (event) => {
    const settings = settingsStore.get();
    const result = await dialog.showOpenDialog(windowFor(event), {
      title: '选择 PNG 序列导出目录',
      defaultPath: resolveExportDir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    settings.export.lastDir = result.filePaths[0];
    settingsStore.save(settings);
    return result.filePaths[0];
  });

  ipcMain.handle('export:start', async (_event, payload) => {
    return exporter.start(payload, send);
  });

  ipcMain.handle('export:cancel', async (_event, jobId) => {
    exporter.cancel(jobId);
    return true;
  });

  ipcMain.handle('settings:get', async () => settingsStore.get());

  ipcMain.handle('settings:update', async (_event, patch) => {
    const settings = settingsStore.update(patch || {});
    if (maya) maya.configure(settings.maya);
    if (mayaBridge) mayaBridge.configure(settings.maya);
    return settings;
  });

  ipcMain.handle('maya:setFrame', async (_event, frame) => {
    // 渲染层已经按「谁在驱动」过滤过（mayaSync.ts）。这里再做一层兜底：
    // Maya 刚推过帧的 800ms 内绝不回推，避免 timeChanged 正反馈让时间轴一路往右跑。
    if (Date.now() - lastMayaInbound > 800) {
      mayaPushStats.count += 1;
      mayaPushStats.lastFrame = Math.round(Number(frame) || 0);
      const pushElapsed = Date.now() - mayaPushStats.since;
      if (pushElapsed >= 5000) {
        logger.info('maya.goto.rate', {
          frames: mayaPushStats.count,
          lastFrame: mayaPushStats.lastFrame,
          fps: +(mayaPushStats.count / (pushElapsed / 1000)).toFixed(2),
        });
        mayaPushStats.count = 0;
        mayaPushStats.since = Date.now();
      }
      try {
        if (maya) maya.setFrame(frame);
      } catch (error) {
        logger.error('maya.setFrame', error, { frame });
      }
      if (mayaBridge) {
        const offset = Number(settingsStore.get().maya?.offset) || 0;
        try {
          mayaBridge.gotoFrame(Math.round(Number(frame) || 1) + offset);
        } catch (error) {
          logger.error('maya.gotoFrame', error, { frame });
        }
      }
    }
    return true;
  });

  // 渲染层诊断日志：节流场景（Maya 拖拽、导出）需要看「收到多少帧、实际对齐几次」，
  // 渲染进程自己写不了文件，统一送到主进程 logger。
  ipcMain.handle('app:rendererLog', async (_event, operation, extra) => {
    const op = String(operation || 'renderer.event').slice(0, 80);
    logger.info(op, extra && typeof extra === 'object' ? extra : { value: extra });
    return true;
  });
  ipcMain.handle('maya:bridgeStatus', async () => (mayaBridge ? mayaBridge.status() : null));

  // 端口自检：从主进程主动连一次双向桥，把「ECONNREFUSED / timeout」这类原因直接告诉用户。
  ipcMain.handle('maya:probeBridge', async (_event, port) => {
    if (!mayaBridge) return { ok: false, port: Number(port) || 0, detail: 'disabled' };
    const result = await mayaBridge.probe(port);
    logger.info('maya.probeBridge', result);
    return result;
  });

  ipcMain.handle('window:toggleFullscreen', async (event) => {
    const win = windowFor(event) || mainWindow;
    if (!win || win.isDestroyed()) return { fullscreen: false, alwaysOnTop: false };
    win.setFullScreen(!win.isFullScreen());
    return { fullscreen: win.isFullScreen(), alwaysOnTop: win.isAlwaysOnTop() };
  });

  ipcMain.handle('window:setAlwaysOnTop', async (event, value) => {
    const win = windowFor(event) || mainWindow;
    if (!win || win.isDestroyed()) return { fullscreen: false, alwaysOnTop: false };
    const next = Boolean(value);
    applyAlwaysOnTop(win, next);
    const actual = win.isAlwaysOnTop();
    logger.info('window.alwaysOnTop', { next, actual, id: win.id, visible: win.isVisible(), focused: win.isFocused(), maximized: win.isMaximized() });
    settingsStore.update({ ui: { alwaysOnTop: actual } });
    return { fullscreen: win.isFullScreen(), alwaysOnTop: actual };
  });

  ipcMain.handle('window:windowState', async (event) => {
    const win = windowFor(event) || mainWindow;
    if (!win || win.isDestroyed()) return { fullscreen: false, alwaysOnTop: false };
    return { fullscreen: win.isFullScreen(), alwaysOnTop: win.isAlwaysOnTop() };
  });

  ipcMain.handle('maya:disconnectBridge', async () => {
    if (mayaBridge) mayaBridge.stop();
    return mayaBridge ? mayaBridge.status() : null;
  });

  ipcMain.handle('maya:reconnect', async () => {
    if (!maya) return null;
    const settings = settingsStore.get();
    maya.configure(settings.maya);
    return maya.status;
  });

  ipcMain.handle('maya:status', async () => (maya ? maya.status : null));

  function syncMayaScripts() {
    const dir = path.join(app.getPath('userData'), 'maya');
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ['p12_bridge.py', 'playbacktool_bridge.py']) {
      const source = path.join(__dirname, '..', 'maya', name);
      if (!fs.existsSync(source)) continue;
      const target = path.join(dir, name);
      let same = false;
      try { same = fs.readFileSync(source).equals(fs.readFileSync(target)); } catch {}
      if (!same) fs.copyFileSync(source, target);
    }
    return dir;
  }

  ipcMain.handle('app:info', async () => {
    const settings = settingsStore.get();
    const info = {
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      userData: app.getPath('userData'),
      cache: cache.root(),
      desktop: app.getPath('desktop'),
      osVersion: typeof process.getSystemVersion === 'function' ? process.getSystemVersion() : process.version,
      userDataWritable: isWritableDirectory(app.getPath('userData'), true),
      safeMode: SAFE_MODE,
      mayaDir: syncMayaScripts(),
      mayaRepoDir: path.join(__dirname, '..', 'maya'),
      mayaScriptP12: path.join(syncMayaScripts(), 'p12_bridge.py'),
      mayaScriptCommandPort: path.join(syncMayaScripts(), 'playbacktool_bridge.py'),
      ffmpegPath: ffmpeg.ffmpegPath(),
      ffmpegVersion: null,
      capabilities: null,
      nvenc: null,
      settings,
    };
    try {
      info.ffmpegVersion = await ffmpeg.version();
      info.capabilities = await ffmpeg.capabilities();
      info.nvenc = await ffmpeg.nvencAvailable().catch(() => false);
    } catch (err) {
      info.ffmpegError = err.message;
    }
    return info;
  });

  ipcMain.handle('app:saveProject', async (_event, project) => {
    const cleanProject = project && typeof project === 'object' ? { ...project } : project;
    if (cleanProject && typeof cleanProject === 'object') { delete cleanProject.playQueue; delete cleanProject.queueEnabled; }
    return projectStore.save(cleanProject);
  });

  ipcMain.handle('app:openProject', async () => projectStore.open());

  const seqSources = new Map();
let seqSourceSeq = 0;

ipcMain.handle('p1:seqOpen', async (_event, payload) => {
  const id = `seq-${++seqSourceSeq}`;
  const ffmpegPath = ffmpeg.ffmpegPath();
  const source = new SequentialFrameSource({
    ffmpeg: ffmpegPath,
    source: payload?.source,
    startSec: payload?.startSec,
    count: payload?.count,
    fps: payload?.fps,
    quality: payload?.quality ?? 3,
    width: payload?.width,
    height: payload?.height,
  }).start();
  seqSources.set(id, source);
  logger.info('export.seq.open', { id, startSec: payload?.startSec, count: payload?.count, fps: payload?.fps });
  return { id };
});

ipcMain.handle('p1:seqNext', async (_event, id) => {
  const source = seqSources.get(id);
  if (!source) return null;
  const jpeg = await source.next();
  if (!jpeg) { seqSources.delete(id); source.close(); return null; }
  return jpeg;
});

ipcMain.handle('p1:seqClose', async (_event, id) => {
  const source = seqSources.get(id);
  if (source) { source.close(); seqSources.delete(id); }
  return true;
});

ipcMain.handle('app:createDiagnostics', async (_event, payload) => {
    const result = await diagnostics.create(payload || {});
    logger.info('app.diagnostics', { bytes: result.bytes });
    return result;
  });

  ipcMain.handle('app:showItemInFolder', async (_event, target) => {
    if (typeof target === 'string' && target) shell.showItemInFolder(target);
    return true;
  });

  ipcMain.handle('app:openUserGuide', async () => {
    const candidates = [
      path.join(path.dirname(process.execPath), '使用说明.pdf'),
      path.join(__dirname, '..', '..', '使用说明.pdf'),
      path.join(__dirname, '..', '使用说明.pdf'),
    ];
    for (const file of candidates) {
      if (fs.existsSync(file)) {
        await shell.openPath(file);
        return { opened: file };
      }
    }
    return { opened: null };
  });

  ipcMain.handle('window:control', async (event, action) => {
    const win = windowFor(event);
    if (!win) return false;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === 'close') win.close();
    return true;
  });

  ipcMain.handle('shell:openPath', async (_event, target) => {
    if (typeof target !== 'string' || !target) return false;
    await shell.openPath(target);
    return true;
  });

  ipcMain.handle('shell:showItemInFolder', async (_event, target) => {
    if (typeof target !== 'string' || !target) return false;
    shell.showItemInFolder(target);
    return true;
  });
}

app.whenReady().then(async () => {
  try {
    Menu.setApplicationMenu(null);
    media.installProtocol();
    registerIpc();

    const settings = settingsStore.get();
    // T10：磁盘缓存清理会同步遍历并可能删除缓存目录，移到首屏显示后再做（见 did-finish-load）。
    if (SAFE_MODE) logger.info('app.safeMode', { enabled: true });
    const mayaSettings = SAFE_MODE ? { ...settings.maya, enabled: false, bidirectional: false } : settings.maya;
    maya = new MayaClient((status) => {
      send('maya:status', status);
      void plugins.emit('maya:status', { status });
    });
    maya.configure(mayaSettings);
    mayaBridge = new MayaBridge(
      (payload) => {
        lastMayaInbound = Date.now();
        const offset = Number(settingsStore.get().maya.offset) || 0;
        const frame1 = Math.round(payload.frame - offset);
        mayaFrameStats.count += 1;
        if (payload.playing) mayaFrameStats.playing += 1;
        if (Math.abs(frame1 - mayaFrameStats.lastFrame) > 12) mayaFrameStats.lastFrame = frame1;
        const elapsed = Date.now() - mayaFrameStats.since;
        if (elapsed >= 5000) {
          logger.info('maya.frame.rate', {
            frames: mayaFrameStats.count,
            playingFrames: mayaFrameStats.playing,
            fps: +(mayaFrameStats.count / (elapsed / 1000)).toFixed(2),
            lastFrame: mayaFrameStats.lastFrame,
          });
          mayaFrameStats.count = 0;
          mayaFrameStats.playing = 0;
          mayaFrameStats.since = Date.now();
        }
        if (frame1 >= 1) send('p1:maya-frame', { frame: frame1, playing: payload.playing });
      },
      (status) => send('maya:bridge', status)
    );
    mayaBridge.configure(mayaSettings);

    mainWindow = createWindow();

    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (input.key === 'F11') {
        event.preventDefault();
        if (!mainWindow || mainWindow.isDestroyed()) return;
        // 统一由渲染层处理（沉浸 + 系统全屏一起切），避免两处状态不一致
        mainWindow.webContents.send('window:toggleFullscreenShortcut');
      }
      // Esc 交给渲染层处理（沉浸全屏由渲染层统一退出），主进程不再抢，
      // 否则会和渲染层各 toggle 一次，导致退出全屏后窗口卡在最大化。
    });

    if (settings.ui && settings.ui.alwaysOnTop) mainWindow.once('ready-to-show', () => applyAlwaysOnTop(mainWindow, true));
    // 置顶后再获焦时重新声明一次，避免被其它置顶窗口压到下面
    mainWindow.on('focus', () => {
      if (settingsStore.get().ui && settingsStore.get().ui.alwaysOnTop && !mainWindow.isAlwaysOnTop()) applyAlwaysOnTop(mainWindow, true);
    });

    mainWindow.webContents.once('did-finish-load', () => {
      send('app:ready', { settings, safeMode: SAFE_MODE });
      send('p1:safe-mode', { enabled: SAFE_MODE });
      // T10：首屏就绪 1.5s 后再清理磁盘缓存，不占用打开窗口的关键路径；失败只记日志。
      setTimeout(() => {
        try {
          const started = Date.now();
          const remaining = cache.cleanup(settings.performance.diskCacheMB * 1024 * 1024);
          logger.info('main.cacheCleanup', { ms: Date.now() - started, budgetMB: settings.performance.diskCacheMB, remainingBytes: remaining });
        } catch (error) {
          try { logger.warn('main.cacheCleanup', { failed: true, message: error && error.message ? String(error.message) : String(error) }); } catch {}
        }
      }, 1500);
    });

    app.on('activate', () => {
      // 不能只数 getAllWindows：画笔窗或其它工具窗仍存在时也要能重建主窗。
      if (!mainWindow || mainWindow.isDestroyed()) {
        brush.quitting = false;
        mainWindow = createWindow();
      }
    });
  } catch (error) {
    try {
      logger.error('app.ready', error, { phase: 'startup' });
      dialog.showErrorBox('1-2-Player 启动失败', error && error.message ? error.message : String(error));
    } catch {}
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  brush.quitting = true;
  disposeBrushWindow();
  if (maya) maya.dispose();
  if (mayaBridge) mayaBridge.dispose();
  ffmpeg.cancelAll();
  // 正常退出清理临时会话；崩溃时不会触发 before-quit，session.json 会保留用于恢复。
  // 只清理真正使用过 P1 会话的运行，避免 P0 启动时误删 P1 的恢复快照。
  if (p1.wasSessionActive()) p1.clearSession();
});
