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

const file = "C:/Users/zhang/.dsh/sessions/--D-dsh-bin-playbacktool--/session-5eebac11-95aa-40eb-980f-87956cde60fe/session.v4.jsonl.zstd";
const lines = decodeAll(fs.readFileSync(file)).split(/\r?\n/).filter(Boolean);

const contentTypes = {};
const imageRefs = [];
let userImages = 0;
for (const line of lines) {
  let o; try { o = JSON.parse(line); } catch { continue; }
  const content = o.data?.message?.content ?? o.data?.content;
  if (!Array.isArray(content)) continue;
  for (const part of content) {
    const t = part?.type ?? "?";
    contentTypes[t] = (contentTypes[t] ?? 0) + 1;
    if (t !== "text" && t !== "reasoning" && t !== "tool-call" && t !== "tool-result") {
      imageRefs.push({ seq: o.seq, type: o.type, part });
      if (o.type === "user/message") userImages++;
    }
  }
}
console.log("content part types:", JSON.stringify(contentTypes));
console.log("non-text parts:", imageRefs.length, "user images:", userImages);
for (const r of imageRefs.slice(0, 8)) console.log("  ", r.seq, r.type, JSON.stringify(r.part).slice(0, 220));

const pats = ["ATTACHMENT_NOT_FOUND", "Attachment object is missing", "ENOENT", "cause", "attachmentId", "image unavailable"];
for (const p of pats) {
  console.log(p, "=>", lines.filter((l) => l.includes(p)).length);
}
