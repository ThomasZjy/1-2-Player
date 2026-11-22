'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');

let cachedPath = null;
let cachedCaps = null;
let cachedNvenc = null;
const active = new Map();

function candidates() {
  const list = [];
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe'));
  list.push(path.join(__dirname, '..', 'resources', 'ffmpeg', 'ffmpeg.exe'));
  list.push(path.join(path.dirname(process.execPath), 'resources', 'ffmpeg', 'ffmpeg.exe'));
  return list;
}

function ffmpegPath() {
  if (cachedPath) return cachedPath;
  for (const candidate of candidates()) {
    if (fs.existsSync(candidate)) {
      cachedPath = candidate;
      return candidate;
    }
  }
  return null;
}

function spawnRaw(args, options) {
  options = options || {};
  const exe = ffmpegPath();
  if (!exe) {
    const err = new Error('未找到内置 FFmpeg，请检查 resources/ffmpeg/ffmpeg.exe');
    err.code = 'FFMPEG_MISSING';
    throw err;
  }
  return spawn(exe, args, {
    windowsHide: true,
    cwd: options.cwd || path.dirname(exe),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function spawnPipe(args) {
  const exe = ffmpegPath();
  if (!exe) {
    const err = new Error('未找到内置 FFmpeg，请检查 resources/ffmpeg/ffmpeg.exe');
    err.code = 'FFMPEG_MISSING';
    throw err;
  }
  return spawn(exe, ['-hide_banner', '-y'].concat(args), {
    windowsHide: true,
    cwd: path.dirname(exe),
    stdio: ['pipe', 'ignore', 'pipe'],
  });
}

function killTree(child) {
  if (!child || child.exitCode != null) return;
  try {
    child.kill();
  } catch {}
  if (process.platform === 'win32' && child.pid) {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
      killer.on('error', () => {});
    } catch {}
  }
}

function start(args, options) {
  options = options || {};
  const id = options.id || crypto.randomUUID();
  const finalArgs = ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats'].concat(args);
  const child = spawnRaw(finalArgs, options);
  const stderr = [];
  let stdoutBuf = '';
  let cancelled = false;

  const job = {
    id,
    child,
    cancelled: false,
    promise: null,
    cancel() {
      cancelled = true;
      job.cancelled = true;
      killTree(child);
    },
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk;
    const lines = stdoutBuf.split(/\r?\n/);
    stdoutBuf = lines.pop();
    for (const line of lines) {
      const eq = line.indexOf('=');
      if (eq < 0) continue;
      const key = line.slice(0, eq);
      const value = line.slice(eq + 1);
      if (key === 'frame' && options.onProgress) {
        const frame = Number(value);
        if (isFinite(frame)) options.onProgress({ frame: frame, outTimeMs: null });
      } else if (key === 'out_time_ms' && options.onProgress) {
        const ms = Number(value) / 1000;
        if (isFinite(ms)) options.onProgress({ frame: null, outTimeMs: ms });
      }
    }
  });

  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr.push(chunk);
    if (stderr.length > 200) stderr.splice(0, stderr.length - 200);
    if (options.onStderr) options.onStderr(chunk);
  });

  job.promise = new Promise((resolve, reject) => {
    child.on('error', (err) => {
      active.delete(id);
      reject(err);
    });
    child.on('close', (code, signal) => {
      active.delete(id);
      const text = stderr.join('');
      if (cancelled) {
        const err = new Error('已取消');
        err.code = 'CANCELLED';
        reject(err);
        return;
      }
      if (code === 0) resolve({ id, code, stderr: text });
      else {
        const err = new Error('FFmpeg 执行失败（退出码 ' + code + (signal ? ', 信号 ' + signal : '') + '）\n' + text.slice(-4000));
        err.code = 'FFMPEG_FAILED';
        err.stderr = text;
        err.args = finalArgs;
        reject(err);
      }
    });
  });

  active.set(id, job);
  return job;
}

function run(args, options) {
  return start(args, options).promise;
}

function cancel(id) {
  const job = active.get(id);
  if (job) job.cancel();
}

function cancelAll() {
  for (const job of active.values()) job.cancel();
}

async function version() {
  const child = spawnRaw(['-version']);
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) reject(new Error('FFmpeg -version 失败'));
      else resolve(out.split(/\r?\n/)[0] || '');
    });
  });
}

async function capabilities() {
  if (cachedCaps) return cachedCaps;
  const child = spawnRaw(['-hide_banner', '-encoders']);
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) { reject(new Error('无法读取 FFmpeg 编码器列表')); return; }
      const caps = {
        libx264: /libx264/.test(out),
        h264_nvenc: /h264_nvenc/.test(out),
        libwebp: /libwebp\s/.test(out),
        png: /\bpng\b/.test(out),
        prores_ks: /prores_ks/.test(out),
        mjpeg: /\bmjpeg\b/.test(out),
      };
      cachedCaps = caps;
      resolve(caps);
    });
  });
}

async function nvencAvailable() {
  if (cachedNvenc != null) return cachedNvenc;
  try {
    await run(['-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=24', '-frames:v', '1', '-c:v', 'h264_nvenc', '-f', 'null', '-']);
    cachedNvenc = true;
  } catch {
    cachedNvenc = false;
  }
  return cachedNvenc;
}

async function countFrames(filePath) {
  const child = spawnRaw(['-hide_banner', '-nostdin', '-i', filePath, '-map', '0:v:0', '-f', 'null', '-']);
  return new Promise((resolve) => {
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', () => resolve(null));
    child.on('close', () => {
      const matches = [...stderr.matchAll(/frame=\s*(\d+)/g)];
      if (!matches.length) { resolve(null); return; }
      resolve(Number(matches[matches.length - 1][1]));
    });
  });
}

async function probe(filePath) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnRaw(['-hide_banner', '-nostdin', '-i', filePath]);
    } catch {
      resolve({ duration: 0, hasVideo: false, hasAudio: false });
      return;
    }
    let text = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => (text += chunk));
    child.on('error', () => resolve({ duration: 0, hasVideo: false, hasAudio: false }));
    child.on('close', () => {
      const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
      const duration = durationMatch
        ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
        : 0;
      const videoLine = /Stream #\d+:\d+.*?: Video: ([^,\n]+)/.exec(text);
      const audioLine = /Stream #\d+:\d+.*?: Audio: ([^,\n]+)/.exec(text);
      const sizeMatch = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(text);
      const fpsMatch = /([\d.]+)\s+fps/.exec(text);
      const audioBlock = audioLine ? text.slice(audioLine.index, audioLine.index + 300) : '';
      const sampleRateMatch = /(\d+)\s*Hz/.exec(audioBlock);
      const channelsMatch = /(stereo|mono|5\.1|7\.1)/.exec(audioBlock);
      resolve({
        duration,
        hasVideo: !!videoLine,
        hasAudio: !!audioLine,
        videoCodec: videoLine ? videoLine[1].trim() : null,
        audioCodec: audioLine ? audioLine[1].trim() : null,
        width: sizeMatch ? Number(sizeMatch[1]) : 0,
        height: sizeMatch ? Number(sizeMatch[2]) : 0,
        fps: fpsMatch ? Number(fpsMatch[1]) : 0,
        sampleRate: sampleRateMatch ? Number(sampleRateMatch[1]) : 0,
        channels: channelsMatch ? channelsMatch[1] : null,
      });
    });
  });
}

async function audioDuration(filePath) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnRaw(['-hide_banner', '-nostdin', '-i', filePath, '-map', '0:a:0', '-f', 'null', '-']);
    } catch {
      resolve(null);
      return;
    }
    let text = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => (text += chunk));
    child.on('error', () => resolve(null));
    child.on('close', () => {
      const matches = [...text.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
      if (!matches.length) {
        resolve(null);
        return;
      }
      const last = matches[matches.length - 1];
      resolve(Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]));
    });
  });
}

async function audioPeaks(filePath, buckets = 1200) {
  const info = await probe(filePath);
  const duration = Math.max(0, Number(info?.duration) || 0);
  const rate = 8000;
  const per = Math.max(1, Math.ceil(Math.max(1, Math.round(duration * rate)) / Math.max(1, buckets)));
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnRaw(['-hide_banner', '-nostdin', '-v', 'error', '-i', filePath, '-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-']);
    } catch (err) {
      reject(err);
      return;
    }
    const peaks = [];
    let pending = Buffer.alloc(0);
    let min = 0;
    let max = 0;
    let count = 0;
    const flush = () => {
      if (!count) return;
      peaks.push([Number(min.toFixed(4)), Number(max.toFixed(4))]);
      min = 0; max = 0; count = 0;
    };
    child.stdout.on('data', (chunk) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      let off = 0;
      while (off + 1 < pending.length) {
        const v = pending.readInt16LE(off) / 32768;
        off += 2;
        if (v < min) min = v;
        if (v > max) max = v;
        count++;
        if (count >= per) flush();
      }
      pending = pending.subarray(off);
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0 && peaks.length === 0) {
        reject(new Error(stderr || ('ffmpeg exited ' + code)));
        return;
      }
      flush();
      resolve({ duration, buckets: peaks.length, peaks });
    });
  });
}

module.exports = {
  audioPeaks,
  ffmpegPath,
  spawnPipe,
  start,
  run,
  cancel,
  cancelAll,
  version,
  capabilities,
  nvencAvailable,
  countFrames,
  probe,
  audioDuration,
};
