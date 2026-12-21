import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const home = "C:/Users/zhang/.dsh";
const sessionsRoot = path.join(home, "sessions");
const objectsRoot = path.join(home, "attachments/v1/objects");

const decompress = (buf) => {
  if (typeof zlib.zstdDecompressSync !== "function") throw new Error("no zstd in node " + process.version);
  return zlib.zstdDecompressSync(buf);
};

const sessions = [];
for (const ws of fs.readdirSync(sessionsRoot)) {
  const wsDir = path.join(sessionsRoot, ws);
  if (!fs.statSync(wsDir).isDirectory()) continue;
  for (const s of fs.readdirSync(wsDir)) {
    const file = path.join(wsDir, s, "session.v4.jsonl.zstd");
    if (!fs.existsSync(file)) continue;
    let text;
    try { text = decompress(fs.readFileSync(file)).toString("utf8"); }
    catch (e) { sessions.push({ ws, s, file, error: String(e.message) }); continue; }
    sessions.push({ ws, s, file, text });
  }
}

const hits = sessions.filter((x) => x.text && x.text.includes("Win10 环境恢复与交互修复"));
console.log("sessions:", sessions.length, "title hits:", hits.length);
for (const h of hits) {
  const lines = h.text.split(/\r?\n/).filter(Boolean);
  console.log("\n=== " + h.ws + " / " + h.s + " lines=" + lines.length);
  const events = {};
  for (const line of lines) {
    try {
      const o = JSON.parse(line);
      const k = o.type ?? o.kind ?? o.event ?? "?";
      events[k] = (events[k] ?? 0) + 1;
    } catch { events["<unparsed>"] = (events["<unparsed>"] ?? 0) + 1; }
  }
  console.log("events:", JSON.stringify(events));
  const ids = new Set();
  for (const m of h.text.matchAll(/"attachmentId"\s*:\s*"([0-9a-f]{64})"/g)) ids.add(m[1]);
  console.log("attachmentIds:", ids.size);
  for (const id of ids) {
    const p = path.join(objectsRoot, id.slice(0, 2), id);
    console.log("  " + id.slice(0, 16) + "... " + (fs.existsSync(p) ? "present " + fs.statSync(p).size : "MISSING"));
  }
}
