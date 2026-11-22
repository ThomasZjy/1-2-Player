import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const home = "C:/Users/zhang/.dsh";
const sessionsRoot = path.join(home, "sessions");
const out = [];
for (const ws of fs.readdirSync(sessionsRoot)) {
  const wsDir = path.join(sessionsRoot, ws);
  if (!fs.statSync(wsDir).isDirectory()) continue;
  for (const s of fs.readdirSync(wsDir)) {
    const file = path.join(wsDir, s, "session.v4.jsonl.zstd");
    if (!fs.existsSync(file)) continue;
    let text = "";
    try { text = zlib.zstdDecompressSync(fs.readFileSync(file)).toString("utf8"); } catch {}
    const lines = text.split(/\r?\n/).filter(Boolean);
    let title = "";
    let last = "";
    let turns = 0;
    for (const line of lines) {
      try {
        const o = JSON.parse(line);
        const t = o.title ?? o.sessionTitle ?? o.value?.title;
        if (typeof t === "string" && t.trim()) title = t;
        if (o.type === "turn/end") { turns++; last = JSON.stringify(o).slice(0, 300); }
      } catch {}
    }
    out.push({ ws, s, bytes: fs.statSync(file).size, lines: lines.length, turnEnds: turns, title, last });
  }
}
console.log(JSON.stringify(out, null, 2));
