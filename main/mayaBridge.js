'use strict';

const net = require('node:net');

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
    this.state = 'starting';
    this.message = '正在监听 Maya 双向端口…';
    const server = net.createServer((socket) => this.accept(socket));
    this.server = server;
    server.on('error', (err) => {
      this.error = err.code || err.message;
      this.emit('error', '双向桥监听失败：' + this.error);
    });
    server.on('close', () => {
      this.server = null;
      if (this.state !== 'disabled') this.emit('stopped', '双向桥已停止');
    });
    server.listen(this.port, '127.0.0.1', () => {
      this.error = '';
      this.emit('listening', '双向桥监听 127.0.0.1:' + this.port);
    });
  }

  accept(socket) {
    socket.setNoDelay(true);
    socket.setEncoding('utf8');
    this.clients.add(socket);
    this.emit('listening', '双向桥监听 127.0.0.1:' + this.port + '（' + this.clients.size + ' 个 Maya 连接）');
    socket.write(JSON.stringify({ type: 'welcome', app: '1-2-Player', port: this.port }) + '\n');
    let buffer = '';
    socket.on('data', (chunk) => {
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
    const drop = () => {
      this.clients.delete(socket);
      this.emit('listening', '双向桥监听 127.0.0.1:' + this.port + '（' + this.clients.size + ' 个 Maya 连接）');
    };
    socket.on('close', drop);
    socket.on('error', drop);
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

  dispose() {
    this.enabled = false;
    this.stop();
  }
}

module.exports = { MayaBridge };
