import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const HOME = "C:/Users/zhang/.dsh";
const dir = path.join(HOME, "sessions", "--D-dsh-bin-playbacktool--", process.argv[2]);
const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
function lines(file) {
  const buf = fs.readFileSync(file);
  const cuts = [];
  for (let i = 0; i + 4 <= buf.length; i++) if (MAGIC.every((m, k) => buf[i + k] === m)) cuts.push(i);
  cuts.push(buf.length);
  const out = [];
  for (let i = 0; i < cuts.length - 1; i++) out.push(...zlib.zstdDecompressSync(buf.subarray(cuts[i], cuts[i + 1])).toString("utf8").split("\n").filter(Boolean));
  return out;
}
const bak = fs.readdirSync(dir).find((f) => f.includes(".bak-"));
const a = lines(path.join(dir, bak)).map((l) => JSON.parse(l));
const b = lines(path.join(dir, "session.v4.jsonl.zstd")).map((l) => JSON.parse(l));
const kinds = (arr) => { const m = {}; for (const r of arr) { const k = r.kind || r.type || "?"; m[k] = (m[k] || 0) + 1; } return m; };
console.log("lines bak/now:", a.length, b.length);
console.log("kinds bak:", JSON.stringify(kinds(a)));
console.log("kinds now:", JSON.stringify(kinds(b)));
console.log("first line same:", JSON.stringify(a[0]) === JSON.stringify(b[0]));
console.log("last bak:", JSON.stringify(a[a.length - 1]).slice(0, 200));
console.log("last now:", JSON.stringify(b[b.length - 1]).slice(0, 200));
