'use strict';

const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const logger = require('./logger');

// Maya 端 p12_bridge.py 会先读这个文件拿实际端口，避免用户手填/端口冲突。
const PORT_FILE = path.join(os.tmpdir(), 'playbacktool_bridgeport.txt');
// 17890-17899 留给 Maya commandPort（单向），双向桥默认 17891，冲突时顺延到 17900+。
const BRIDGE_FALLBACKS = [17900, 17901, 17902, 17903, 17904, 17905, 17906, 17907, 17908, 17909, 17910];

function writePortFile(port) {
  try {
    fs.writeFileSync(PORT_FILE, String(port), 'utf8');
  } catch {}
}

/**
 * Maya 双向桥接：播放器监听本机端口，Maya 端脚本主动连入。
 *
 * 协议：UTF-8 JSON Lines，每行一个对象。
 *   Maya → 播放器：{ "type": "hello", "app": "maya" }
 *                  { "type": "frame", "frame": 42, "playing": false }
 *                  { "type": "ping" }
 *   播放器 → Maya：{ "type": "welcome", "app": "1-2-Player" }
 *                  { "type": "goto", "frame": 42 }
 *
 * 只绑定 127.0.0.1，不解析任意代码；Maya 端执行 set_frame 由 Maya 脚本负责。
 */
class MayaBridge {
  constructor(onFrame, onStatus) {
    this.onFrame = onFrame || (() => {});
    this.onStatus = onStatus || (() => {});
    this.server = null;
    this.clients = new Set();
    this.enabled = false;
    this.port = 17891;
    this.state = 'stopped';
    this.message = '双向桥未启用';
    this.error = '';
    this.lastMessageAt = 0;
    this.watchdog = null;
  }

  status() {
    return {
      state: this.state,
      message: this.message,
      port: this.port,
      clients: this.clients.size,
      error: this.error,
    };
  }

  emit(state, message) {
    if (state) this.state = state;
    this.message = message || this.message;
    this.onStatus(this.status());
  }

  configure(settings) {
    settings = settings || {};
    const nextEnabled = settings.bidirectional !== false && settings.enabled !== false;
    const nextPort = Number(settings.bridgePort) || 17891;
    const changed = nextEnabled !== this.enabled || nextPort !== this.port;
    this.enabled = nextEnabled;
    this.port = nextPort;
    if (!this.enabled) {
      this.stop();
      this.emit('disabled', '双向桥未启用');
      return;
    }
    if (this.server && !changed) return;
    this.stop();
    this.start();
  }

  start() {
    if (this.server) return;
    this.tryListen(0);
  }

  tryListen(index) {
    const requested = this.port;
    const candidates = [requested].concat(BRIDGE_FALLBACKS);
    if (index >= candidates.length) {
      this.error = 'EADDRINUSE';
      this.emit('error', '双向桥监听失败：' + requested + ' 到 ' + candidates[candidates.length - 1] + ' 都被占用，请关闭其它播放器实例');
      return;
    }
    const port = candidates[index];
    this.state = 'starting';
    this.message = '正在监听 Maya 双向端口…';
    const server = net.createServer((socket) => this.accept(socket));
    server.on('error', (err) => {
      this.error = err.code || err.message;
      if (err.code === 'EADDRINUSE' && index + 1 < candidates.length) {
        try { server.close(); } catch {}
        this.tryListen(index + 1);
        return;
      }
      this.server = null;
      this.emit('error', '双向桥监听失败：' + this.error);
    });
    server.on('close', () => {
      if (this.server === server) this.server = null;
      if (this.state !== 'disabled') this.emit('stopped', '双向桥已停止');
    });
    server.listen(port, '127.0.0.1', () => {
      this.server = server;
      this.port = port;
      this.error = '';
      writePortFile(port);
      this.emit('listening', (port === requested ? '双向桥监听 127.0.0.1:' : '端口 ' + requested + ' 被占用，双向桥改用 127.0.0.1:') + port);
      this.startWatchdog();
    });
  }

  startWatchdog() {
    this.stopWatchdog();
    // 半开连接（Maya 强杀/切场景）不会立刻触发 close，静默 20s 就主动断开，让 Maya 重连。
    this.watchdog = setInterval(() => {
      const idle = Date.now() - this.lastMessageAt;
      for (const socket of this.clients) {
        if (socket.destroyed) continue;
        if (idle > 20000) {
          logger.warn('maya.bridge.watchdog', { port: this.port, idleMs: idle, clients: this.clients.size });
          try { socket.destroy(); } catch {}
        }
      }
    }, 5000);
    if (this.watchdog.unref) this.watchdog.unref();
  }

  stopWatchdog() {
    if (this.watchdog) {
      clearInterval(this.watchdog);
      this.watchdog = null;
    }
  }

  accept(socket) {
    socket.setNoDelay(true);
    this.lastMessageAt = Date.now();
    socket.setEncoding('utf8');
    socket.__openedAt = Date.now();
    this.clients.add(socket);
    this.emit('listening', '双向桥监听 127.0.0.1:' + this.port + '（' + this.clients.size + ' 个 Maya 连接）');
    socket.write(JSON.stringify({ type: 'welcome', app: '1-2-Player', port: this.port }) + '\n');
    logger.info('maya.bridge.open', { port: this.port, count: this.clients.size });
    let buffer = '';
    socket.on('data', (chunk) => {
      this.lastMessageAt = Date.now();
      buffer += chunk;
      if (buffer.length > 65536) {
        buffer = '';
        return;
      }
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (line) this.handleLine(line);
        index = buffer.indexOf('\n');
      }
    });
    const drop = (reason) => {
      logger.warn('maya.bridge.close', {
        port: this.port,
        reason,
        livedMs: Date.now() - (socket.__openedAt || Date.now()),
        remaining: this.clients.size,
      });
      this.clients.delete(socket);
      this.emit('listening', '双向桥监听 127.0.0.1:' + this.port + '（' + this.clients.size + ' 个 Maya 连接）');
    };
    socket.on('close', () => {
      const idle = Math.round((Date.now() - (socket.__openedAt || Date.now())) / 1000);
      drop('close');
      if (this.clients.size === 0) this.emit('listening', '双向桥监听 127.0.0.1:' + this.port + '（等待 Maya 连接，上一个连接持续 ' + idle + 's）');
    });
    socket.on('error', (err) => {
      this.error = err.code || err.message;
      drop('error:' + (err.code || err.message));
    });
    socket.on('timeout', () => socket.destroy());
  }

  handleLine(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') return;
    if (message.type === 'ping') return;
    if (message.type === 'hello') {
      this.emit('listening', 'Maya 已连接（双向，' + this.clients.size + ' 个连接）');
      return;
    }
    if (message.type === 'frame') {
      const frame = Math.round(Number(message.frame));
      if (!Number.isFinite(frame) || frame < 1 || frame > 1000000) return;
      // 不要在这里 emit 状态：拖动时每帧都会触发一次 IPC + React 重渲染，
      // 实测把 25fps 的推帧压到 8fps，并把整个界面拖卡。
      this.onFrame({ frame: frame, playing: !!message.playing });
    }
  }

  /** 播放器当前帧（1-based）推给所有已连接的 Maya。 */
  gotoFrame(frame1Based) {
    if (!this.enabled || !this.clients.size) return false;
    const frame = Math.round(Number(frame1Based));
    if (!Number.isFinite(frame)) return false;
    const line = JSON.stringify({ type: 'goto', frame: frame }) + '\n';
    for (const socket of this.clients) {
      if (!socket.destroyed) {
        try { socket.write(line); } catch {}
      }
    }
    return true;
  }

  stop() {
    this.stopWatchdog();
    for (const socket of this.clients) {
      try { socket.destroy(); } catch {}
    }
    this.clients.clear();
    if (this.server) {
      const server = this.server;
      this.server = null;
      try { server.close(); } catch {}
    }
    this.state = 'stopped';
    this.emit('stopped', '双向桥已停止');
  }

  probe(port) {
    return new Promise((resolve) => {
      const target = Number(port) || this.port;
      const socket = net.connect({ host: '127.0.0.1', port: target });
      const done = (ok, detail) => {
        try { socket.destroy(); } catch {}
        resolve({ ok, port: target, detail });
      };
      socket.setTimeout(1500);
      socket.once('connect', () => done(true, 'listening'));
      socket.once('timeout', () => done(false, 'timeout'));
      socket.once('error', (err) => done(false, err.code || err.message));
    });
  }

  dispose() {
    this.enabled = false;
    this.stop();
  }
}

module.exports = { MayaBridge, PORT_FILE };
