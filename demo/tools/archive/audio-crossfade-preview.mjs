import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9713, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const userData = 'D:/dsh-bin/playbacktool/demo/tools/out/audio-crossfade-preview-userdata';
const cacheDir = join(userData, 'session-cache'); mkdirSync(cacheDir, { recursive: true });
// 复用已导出的同源会话文件

const srcSession = 'D:/dsh-bin/playbacktool/demo/tools/out/audio-crossfade-userdata/session-cache/session.json';
copyFileSync(srcSession, join(cacheDir, 'session.json'));
const previewSession = JSON.parse(readFileSync(join(cacheDir, 'session.json'), 'utf8'));
for (const track of previewSession.project.tracks) for (const clip of track.clips) if (clip.id === 'c1') clip.start = 100;
writeFileSync(join(cacheDir, 'session.json'), JSON.stringify(previewSession, null, 2));
const env = { ...process.env, PT_USER_DATA:userData, PT_APP_ROOT:ROOT }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(process.env.PT_EXE || join(ROOT,'runtime/playbacktool.exe'), ['--no-sandbox',`--remote-debugging-port=${PORT}`], {cwd:ROOT,detached:true,stdio:'ignore',env}); child.unref();
let page=null; for(let i=0;i<80;i++){try{const l=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}await sleep(250);} if(!page){console.log('no page');process.exit(0);}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
let seq=0;const pending=new Map();const problems=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.exception?.description||'');});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
await send('Runtime.enable'); await sleep(4000);
const out={};
await ev(`(async()=>{for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await new Promise(r=>setTimeout(r,900));return true;}await new Promise(r=>setTimeout(r,250));}return false;})()`);

await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&x.title.includes('跳到序列头'));b?.click();return true})()`); await sleep(300);
const samples=[];
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title&&x.title.includes('播放 / 暂停'));b?.click();return true})()`);
for(let i=0;i<26;i++){await sleep(100);samples.push(await ev(`[...document.querySelectorAll('video')].map(v=>({t:+v.currentTime.toFixed(3),vol:+v.volume.toFixed(3),paused:v.paused,ready:v.readyState}))`));}
console.log(JSON.stringify({samples,problems},null,2));
const shot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(ROOT,'demo/tools/out/audio-crossfade-preview.png'),Buffer.from(shot.data,'base64'));
ws.close(); try{process.kill(-child.pid);}catch{} setTimeout(()=>process.exit(0),500);
