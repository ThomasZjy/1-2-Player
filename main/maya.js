'use strict';

const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * 通过 Maya 官方 commandPort 单向发送当前帧。
 *
 * Maya 端 bridge 脚本把 set_frame() 暴露为普通 Python 函数，
 * commandPort 在 Maya 主线程执行它；播放器只发送固定格式的一行代码，
 * 不发送用户输入，也不接收返回值。
 */
/** Maya 桥接脚本启动后会把实际监听端口写到临时文件（端口被占用时会自动顺延）。 */
function readBridgePort(defaultPort) {
  try {
    const file = path.join(os.tmpdir(), 'playbacktool_commandport.txt');
    const text = fs.readFileSync(file, 'utf8').trim();
    const value = Number(text);
    if (Number.isFinite(value) && value > 0 && value < 65536) return value;
  } catch {}
  return defaultPort;
}
class MayaClient {
  constructor(onStatus) {
    this.onStatus = onStatus || (() => {});
    this.socket = null;
    this.connected = false;
    this.enabled = false;
    this.host = '127.0.0.1';
    this.port = 17890;
    this.offset = 0;
    this.autoReconnect = true;
    this.pendingFrame = null;
    this.flushTimer = null;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.buffer = '';
    this.status = {
      state: 'disconnected',
      host: this.host,
      port: this.port,
      offset: 0,
      message: 'Maya 未连接',
    };
  }

  configure(settings) {
    settings = settings || {};
    const wasEnabled = this.enabled;
    this.enabled = !!settings.enabled;
    this.host = settings.host || '127.0.0.1';
    const requestedPort = Number(settings.port) || 17890;
    const bridgedPort = readBridgePort(0);
    this.port = bridgedPort || requestedPort;
    if (bridgedPort && bridgedPort !== requestedPort) {
      this.emit('disconnected', '检测到 Maya 桥接端口 ' + bridgedPort + '，已自动切换');
    }
    this.offset = Number(settings.offset) || 0;
    this.autoReconnect = settings.autoReconnect !== false;
    this.status.host = this.host;
    this.status.port = this.port;
    this.status.offset = this.offset;
    if (this.enabled && (!wasEnabled || !this.connected)) this.connect();
    if (!this.enabled) this.disconnect();
  }

  emit(state, message) {
    this.status = Object.assign({}, this.status, {
      state: state,
      message: message || '',
      host: this.host,
      port: this.port,
      offset: this.offset,
    });
    this.onStatus(this.status);
  }

  connect() {
    if (!this.enabled) return;
    if (this.socket && !this.socket.destroyed) return;
    this.clearReconnect();
    this.emit('connecting', '正在连接 Maya commandPort…');
    const socket = net.connect({ host: this.host, port: this.port });
    this.socket = socket;
    socket.setNoDelay(true);
    socket.setTimeout(2500);
    socket.on('connect', () => {
      socket.setTimeout(0);
      this.connected = true;
      this.emit('connected', 'Maya 已连接');
      this.startHeartbeat();
    });
    socket.on('data', (chunk) => {
      // commandPort 以 noreturn 模式打开；这里只做缓冲清理，不解析。
      this.buffer += chunk.toString('utf8');
      if (this.buffer.length > 8192) this.buffer = this.buffer.slice(-1024);
    });
    socket.on('timeout', () => {
      this.emit('error', 'Maya 连接超时');
      socket.destroy();
    });
    socket.on('error', (err) => {
      this.connected = false;
      this.emit('error', 'Maya 未连接：' + (err.code || err.message));
    });
    socket.on('close', () => {
      this.connected = false;
      this.socket = null;
      this.stopHeartbeat();
      if (this.enabled) {
        this.emit('disconnected', 'Maya 未连接');
        if (this.autoReconnect) this.scheduleReconnect();
      }
    });
  }

  sendCommand(code) {
    if (!this.socket || this.socket.destroyed) return false;
    try {
      this.socket.write(String(code) + '\n');
      return true;
    } catch {
      return false;
    }
  }

  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.connected) this.sendCommand('pass');
    }, 5000);
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  scheduleReconnect() {
    this.clearReconnect();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.enabled && !this.connected) this.connect();
    }, 2000);
  }

  clearReconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  setFrame(frame1Based) {
    if (!this.enabled) return;
    this.pendingFrame = Math.round(Number(frame1Based) || 1);
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        const frame = this.pendingFrame;
        this.pendingFrame = null;
        if (frame == null) return;
        if (!this.connected) return;
        const mayaFrame = frame + this.offset;
        this.sendCommand('import playbacktool_bridge; playbacktool_bridge.set_frame(' + mayaFrame + ')');
      }, 33);
    }
  }

  disconnect() {
    this.enabled = false;
    this.clearReconnect();
    this.stopHeartbeat();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.pendingFrame = null;
    if (this.socket) {
      try {
        this.socket.destroy();
      } catch {}
    }
    this.socket = null;
    this.connected = false;
    this.emit('disconnected', 'Maya 未连接');
  }

  dispose() {
    this.disconnect();
  }
}

module.exports = { MayaClient };
