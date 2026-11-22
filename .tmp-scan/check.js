import fs from "node:fs";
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

const objects = "C:/Users/zhang/.dsh/attachments/v1/objects";
const sessions = [
  "session-5eebac11-95aa-40eb-980f-87956cde60fe",
  "session-02202b72-13f3-4098-8ff1-f0bbed3ef1d8",
  "session-1cfde0c2-cf36-46f8-90fc-5c1b396801f1",
];
for (const s of sessions) {
  const file = `C:/Users/zhang/.dsh/sessions/--D-dsh-bin-playbacktool--/${s}/session.v4.jsonl.zstd`;
  if (!fs.existsSync(file)) { console.log(s, "no file"); continue; }
  const text = decodeAll(fs.readFileSync(file));
  const ids = new Set();
  for (const m of text.matchAll(/sha256:([0-9a-f]{64})/g)) ids.add(m[1]);
  let missing = 0, present = 0, mismatch = 0;
  const missingList = [];
  for (const id of ids) {
    const p = `${objects}/${id.slice(0, 2)}/${id}`;
    if (!fs.existsSync(p)) { missing++; missingList.push(id); }
    else present++;
  }
  console.log(s, "refs:", ids.size, "present:", present, "missing:", missing);
  for (const id of missingList.slice(0, 5)) console.log("   missing:", id);
}
