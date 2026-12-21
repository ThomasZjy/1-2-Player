import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
const HOME = "C:/Users/zhang/.dsh";
const OBJ = path.join(HOME, "attachments/v1/objects");
const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
function recsOf(dir) {
  const file = path.join(HOME, "sessions", "--D-dsh-bin-playbacktool--", dir, "session.v4.jsonl.zstd");
  const buf = fs.readFileSync(file);
  const cuts = [];
  for (let i = 0; i + 4 <= buf.length; i++) if (MAGIC.every((m, k) => buf[i + k] === m)) cuts.push(i);
  cuts.push(buf.length);
  const out = [];
  for (let i = 0; i < cuts.length - 1; i++) out.push(...zlib.zstdDecompressSync(buf.subarray(cuts[i], cuts[i + 1])).toString("utf8").split("\n").filter(Boolean));
  return out.map((l) => JSON.parse(l));
}
function walk(n, cb) { if (!n || typeof n !== "object") return; if (Array.isArray(n)) { n.forEach((v) => walk(v, cb)); return; } cb(n); Object.values(n).forEach((v) => walk(v, cb)); }
for (const dir of process.argv.slice(2)) {
  const recs = recsOf(dir);
  let total = 0, missing = 0; const missk = {};
  for (const r of recs) walk(r, (o) => {
    const a = o.attachment;
    if (!a || !a.attachmentId) return;
    total++;
    const hex = a.attachmentId.replace(/^sha256:/, "");
    if (!fs.existsSync(path.join(OBJ, hex.slice(0, 2), hex))) { missing++; missk[o.type] = (missk[o.type] || 0) + 1; }
  });
  console.log(dir, JSON.stringify({ recs: recs.length, attachmentRefs: total, missing, missk }));
}
