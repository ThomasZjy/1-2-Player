'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { protocol } = require('electron');

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.tga': 'image/x-tga',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.exr': 'image/x-exr',
  '.dpx': 'image/x-dpx',
  '.mov': 'video/quicktime',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
};

const files = new Map();

function registerScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'pt-media',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
      },
    },
  ]);
}

function registerFile(filePath) {
  const id = crypto.randomUUID();
  files.set(id, path.resolve(filePath));
  return { id, url: 'pt-media://media/' + id };
}

function unregister(id) {
  files.delete(id);
}

function clear() {
  files.clear();
}

function mimeFor(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  let start = match[1] === '' ? null : Number(match[1]);
  let end = match[2] === '' ? null : Number(match[2]);
  if (start == null && end == null) return null;
  if (start == null) {
    start = Math.max(0, size - end);
    end = size - 1;
  } else if (end == null || end >= size) {
    end = size - 1;
  }
  if (start > end || start < 0 || start >= size) return null;
  return { start, end };
}

function installProtocol() {
  protocol.handle('pt-media', async (request) => {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    if (url.hostname !== 'media') return new Response('Not found', { status: 404 });
    const id = decodeURIComponent(url.pathname.replace(/^\//, ''));
    const filePath = files.get(id);
    if (!filePath) return new Response('Not found', { status: 404 });
    let stat;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    if (!stat.isFile()) return new Response('Not found', { status: 404 });

    const headers = {
      'Content-Type': mimeFor(filePath),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    };
    const range = parseRange(request.headers.get('range'), stat.size);
    if (!range) {
      const stream = Readable.toWeb(fs.createReadStream(filePath));
      return new Response(stream, { status: 200, headers });
    }
    headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + stat.size;
    headers['Content-Length'] = String(range.end - range.start + 1);
    const stream = Readable.toWeb(fs.createReadStream(filePath, { start: range.start, end: range.end }));
    return new Response(stream, { status: 206, headers });
  });
}

module.exports = { registerScheme, installProtocol, registerFile, unregister, clear, mimeFor };
