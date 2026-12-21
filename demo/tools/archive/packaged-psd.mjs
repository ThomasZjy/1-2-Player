import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
const exe = 'D:/dsh-bin/playbacktool/dist/1-2-Player/1-2-Player.exe';
const psd = 'D:/dsh-bin/playbacktool/testdata/psd/layered.psd';
const port = 9462;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(path.join(homedir(),'AppData/Roaming/1-2-Player/session-cache'),{recursive:true});
const child = spawn(exe, ['--no-sandbox', `--remote-debugging-port=${port}`, psd], { env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE')), detached: false });
let id = 0;
async function http(u, m='GET') { const r = await fetch(`http://127.0.0.1:${port}${u}`, { method: m }); return r.json(); }
async function waitPage() { for (let i=0;i<80;i++){ try { const l = await http('/json/list'); const p = l.find(x=>x.type==='page'); if (p) return p; } catch {} await sleep(250);} throw new Error('no page'); }
const page = await waitPage();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params={}) => new Promise((res)=>{ const i=++id; pending.set(i,res); ws.send(JSON.stringify({id:i,method,params})); });
const ev = async (expr) => { const r = await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true}); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result?.result?.value; };
await send('Runtime.enable');
for (let i=0;i<60;i++){ if (await ev(`document.querySelectorAll('.timeline-clip').length>0`)) break; await sleep(300); }
for (let i=0;i<40;i++){
  const ok = await ev(`(()=>{const c=document.querySelector('.viewport-cell canvas');if(!c)return false;const g=c.getContext('2d');const w=c.width,h=c.height,s=Math.min(w/960,h/540),ox=(w-960*s)/2,oy=(h-540*s)/2;
  const d=g.getImageData(Math.round(ox+320*s),Math.round(oy+270*s),1,1).data;return d[0]>180&&d[1]<100;})()`);
  if (ok) break; await sleep(300);
}
await sleep(500);
const out = await ev(`(() => {
  const clips=[...document.querySelectorAll('.timeline-clip')].map(x=>x.textContent.trim());
  const tracks=[...document.querySelectorAll('.track-header .track-name, .track-header')].map(x=>x.textContent.trim());
  const c=document.querySelector('.viewport-cell canvas');
  const g=c.getContext('2d'); const w=c.width,h=c.height;
  const scale=Math.min(w/960,h/540); const ox=(w-960*scale)/2, oy=(h-540*scale)/2;
  const px=(x,y)=>Array.from(g.getImageData(Math.round(ox+x*scale),Math.round(oy+y*scale),1,1).data);
  return { title: document.title, clips: clips.length, tracks: tracks.length, trackNames: tracks, pixels: { red: px(320,270), green: px(570,280), blue: px(750,190), bg: px(40,40) }, problems: window.__problems||[] };
})()`);
console.log(JSON.stringify(out,null,2));
const shot = await send('Page.captureScreenshot',{format:'png'});
writeFileSync('D:/dsh-bin/playbacktool/demo/tools/out/packaged-psd.png', Buffer.from(shot.result.data,'base64'));
ws.close(); child.kill();
process.exit(0);
