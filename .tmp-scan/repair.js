import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const HOME = "C:/Users/zhang/.dsh";
const OBJ = path.join(HOME, "attachments/v1/objects");
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

function splitFrames(buf) {
  const cuts = [];
  for (let i = 0; i + 4 <= buf.length; i++) {
    if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) cuts.push(i);
  }
  cuts.push(buf.length);
  const out = [];
  for (let i = 0; i < cuts.length - 1; i++) out.push(buf.subarray(cuts[i], cuts[i + 1]));
  return out;
}

const target = process.argv[2];
const dry = process.argv.includes("--dry");
const file = path.join(HOME, "sessions", "--D-dsh-bin-playbacktool--", target, "session.v4.jsonl.zstd");
const buf = fs.readFileSync(file);
const frames = splitFrames(buf);

const exists = (id) => {
  const hex = id.replace(/^sha256:/, "");
  return fs.existsSync(path.join(OBJ, hex.slice(0, 2), hex));
};

let lines = 0, missingRefs = 0, replaced = 0, perFrameMultiLine = 0;
const outLines = [];
const seenMissing = new Set();

function walk(node, cb) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const v of node) walk(v, cb); return; }
  cb(node);
  for (const v of Object.values(node)) walk(v, cb);
}

for (const f of frames) {
  const text = zlib.zstdDecompressSync(f).toString("utf8");
  const parts = text.split("\n");
  if (parts[parts.length - 1] === "") parts.pop();
  if (parts.length > 1) perFrameMultiLine++;
  for (const line of parts) {
    lines++;
    if (!line.trim()) { outLines.push(line); continue; }
    const rec = JSON.parse(line);
    walk(rec, (obj) => {
      if (obj.type !== "image" || !obj.attachment || !obj.attachment.attachmentId) return;
      const id = obj.attachment.attachmentId;
      if (exists(id)) return;
      missingRefs++;
      seenMissing.add(id);
      const name = obj.attachment.name || "image";
      obj.type = "text";
      obj.text = `[image unavailable: ${name} (${obj.attachment.mediaType || "unknown"}, ${id.slice(0, 15)}…)]`;
      delete obj.attachment;
      replaced++;
    });
    outLines.push(JSON.stringify(rec));
  }
}

console.log(JSON.stringify({ file, frames: frames.length, lines, perFrameMultiLine, missingRefs, uniqueMissing: seenMissing.size, replaced, dry }));

if (!dry) {
  const backup = `${file}.bak-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "")}`;
  fs.copyFileSync(file, backup);
  const chunks = outLines.map((l) => zlib.zstdCompressSync(Buffer.from(l + "\n")));
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, Buffer.concat(chunks));
  fs.renameSync(tmp, file);
  console.log(JSON.stringify({ backup, newBytes: fs.statSync(file).size }));
}
