import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

function decodeAll(buf) {
  const starts = [];
  for (let i = 0; i + 4 <= buf.length; i++) {
    if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) starts.push(i);
  }
  const parts = [];
  for (let k = 0; k < starts.length; k++) {
    let end = k + 1 < starts.length ? starts[k + 1] : buf.length;
    for (;;) {
      try { parts.push(zlib.zstdDecompressSync(buf.subarray(starts[k], end))); break; }
      catch (e) { if (k + 1 >= starts.length) throw e; k += 1; end = k + 1 < starts.length ? starts[k + 1] : buf.length; }
    }
  }
  return Buffer.concat(parts).toString("utf8");
}

const root = "C:/Users/zhang/.dsh/sessions/--D-dsh-bin-playbacktool--";
for (const s of fs.readdirSync(root)) {
  const file = path.join(root, s, "session.v4.jsonl.zstd");
  if (!fs.existsSync(file)) continue;
  const lines = decodeAll(fs.readFileSync(file)).split(/\r?\n/).filter(Boolean);
  let title = "";
  let firstUser = "";
  let lastTime = 0;
  for (const line of lines) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    lastTime = Math.max(lastTime, o.time ?? 0);
    if (o.type === "session/title") title = o.data?.title ?? JSON.stringify(o.data).slice(0, 80);
    if (!firstUser && o.type === "user/message") firstUser = (o.data?.content?.[0]?.text ?? "").replace(/\s+/g, " ").slice(0, 60);
  }
  console.log([s, new Date(lastTime).toISOString(), JSON.stringify(title), JSON.stringify(firstUser)].join("  |  "));
}

const objects = "C:/Users/zhang/.dsh/attachments/v1/objects";
let count = 0;
for (const d of fs.readdirSync(objects)) {
  const dp = path.join(objects, d);
  if (fs.statSync(dp).isDirectory()) count += fs.readdirSync(dp).length;
}
console.log("attachment objects on disk:", count);
