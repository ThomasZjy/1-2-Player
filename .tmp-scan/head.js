import fs from "node:fs";
import zlib from "node:zlib";

const file = "C:/Users/zhang/.dsh/sessions/--D-dsh-bin-playbacktool--/session-428807c8-9df3-440e-8254-531d888d1111/session.v4.jsonl.zstd";
const buf = zlib.zstdDecompressSync(fs.readFileSync(file));
console.log("bytes:", buf.length);
console.log("head:", JSON.stringify(buf.toString("utf8").slice(0, 1200)));
