import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

function decodeAll(buf) {
  const starts = [];
  for (let i = 0; i + 4 <= buf.length; i++) {
    if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) starts.push(i);
  }
  const parts = [];
  for (let k = 0; k < starts.length; k++) {
    let end = k + 1 < starts.length ? starts[k + 1] : buf.length;
    let ok = false;
    for (;;) {
      try {
        parts.push(zlib.zstdDecompressSync(buf.subarray(starts[k], end)));
        ok = true;
        break;
      } catch (e) {
        if (k + 1 >= starts.length) throw e;
        k += 1;
        end = k + 1 < starts.length ? starts[k + 1] : buf.length;
      }
    }
    if (!ok) break;
  }
  return Buffer.concat(parts).toString("utf8");
}

const root = "C:/Users/zhang/.dsh/sessions";
const summary = [];
for (const ws of fs.readdirSync(root)) {
  const wsDir = path.join(root, ws);
  if (!fs.statSync(wsDir).isDirectory()) continue;
  for (const s of fs.readdirSync(wsDir)) {
    const file = path.join(wsDir, s, "session.v4.jsonl.zstd");
    if (!fs.existsSync(file)) continue;
    let text = "";
    try { text = decodeAll(fs.readFileSync(file)); } catch (e) { summary.push({ ws, s, error: e.message }); continue; }
    const lines = text.split(/\r?\n/).filter(Boolean);
    let title = "";
    let lastTurn = "";
    let transport = 0;
    const ids = new Set();
    for (const line of lines) {
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      const t = o.title ?? o.sessionTitle ?? o.value?.title;
      if (typeof t === "string" && t.trim()) title = t;
      if (o.type === "turn/end") lastTurn = JSON.stringify(o);
      if (line.includes("transport failed") || line.includes("TRANSPORT")) transport++;
      for (const m of line.matchAll(/"attachmentId"\s*:\s*"([0-9a-f]{64})"/g)) ids.add(m[1]);
    }
    summary.push({ ws, s, lines: lines.length, title, transport, ids: [...ids], lastTurn: lastTurn.slice(0, 400) });
  }
}
console.log(JSON.stringify(summary, null, 2));
