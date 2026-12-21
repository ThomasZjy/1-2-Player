import fs from "node:fs";
import zlib from "node:zlib";

const file = "C:/Users/zhang/.dsh/sessions/--D-dsh-bin-playbacktool--/session-428807c8-9df3-440e-8254-531d888d1111/session.v4.jsonl.zstd";
const input = fs.readFileSync(file);
const chunks = [];
const d = zlib.createZstdDecompress();
d.on("data", (c) => chunks.push(c));
d.on("error", (e) => { console.error("ERR", e.message); });
d.on("end", () => {
  const text = Buffer.concat(chunks).toString("utf8");
  console.log("out bytes:", text.length, "lines:", text.split("\n").filter(Boolean).length);
  const first = text.split("\n").filter(Boolean);
  for (const line of first.slice(0, 2)) console.log("L:", line.slice(0, 160));
});
d.end(input);
