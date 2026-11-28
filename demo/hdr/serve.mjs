import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const root = resolve(process.argv[2] || '.');
const port = Number(process.argv[3] || 53210);
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.json':'application/json; charset=utf-8', '.rgba32f':'application/octet-stream', '.exr':'application/octet-stream', '.png':'image/png', '.css':'text/css' };
createServer((req,res) => {
  const url = decodeURIComponent((req.url||'/').split('?')[0]);
  const rel = normalize(url).replace(/^([/\\])+/, '');
  const file = join(root, rel || 'demo/hdr/index.html');
  if (!file.startsWith(root)) { res.writeHead(403); return res.end('forbidden'); }
  try {
    const st = statSync(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control':'no-store' });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(port, '127.0.0.1', () => console.log(`hdr spike http://127.0.0.1:${port}/demo/hdr/index.html`));
