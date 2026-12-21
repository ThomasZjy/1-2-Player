import fs from "node:fs";
import zlib from "node:zlib";

const file = "C:/Users/zhang/.dsh/sessions/--D-dsh-bin-playbacktool--/session-5eebac11-95aa-40eb-980f-87956cde60fe/session.v4.jsonl.zstd";
const buf = fs.readFileSync(file);
let frames = 0;
for (let i = 0; i + 4 <= buf.length; i++) if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) frames++;
console.log("frames:", frames, "bytes:", buf.length);
console.log("zstdCompressSync:", typeof zlib.zstdCompressSync);
// check first frame decoded length vs first line
const firstEnd = (() => { for (let i = 4; i + 4 <= buf.length; i++) if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) return i; return buf.length; })();
const first = zlib.zstdDecompressSync(buf.subarray(0, firstEnd)).toString("utf8");
console.log("first frame bytes:", first.length, "ends with newline:", first.endsWith("\n"), "lines:", first.split("\n").filter(Boolean).length);
