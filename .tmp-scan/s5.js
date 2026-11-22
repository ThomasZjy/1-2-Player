import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const MAGIC = 0xfd2fb528;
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

const file = "C:/Users/zhang/.dsh/sessions/--D-dsh-bin-playbacktool--/session-5eebac11-95aa-40eb-980f-87956cde60fe/session.v4.jsonl.zstd";
const text = decodeAll(fs.readFileSync(file));
const lines = text.split(/\r?\n/).filter(Boolean);
console.log("lines", lines.length);

const types = {};
const attachLines = [];
for (const line of lines) {
  let o; try { o = JSON.parse(line); } catch { continue; }
  types[o.type] = (types[o.type] ?? 0) + 1;
  if (/attach/i.test(line)) attachLines.push(line);
}
console.log("types", JSON.stringify(types, null, 1));
console.log("attach-lines", attachLines.length);
for (const l of attachLines.slice(0, 6)) console.log("A:", l.slice(0, 300));

console.log("\n--- last 25 records ---");
for (const line of lines.slice(-25)) console.log(line.slice(0, 400));
