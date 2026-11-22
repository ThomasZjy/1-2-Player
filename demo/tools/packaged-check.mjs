import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
const ROOT='D:/dsh-bin/playbacktool'; const PORT=9342; const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(join(ROOT,'dist/1-2-Player/1-2-Player.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{detached:true,stdio:'ignore',env}); child.unref();
let page=null; for(let i=0;i<60;i++){await sleep(500);try{const l=await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}}
if(!page){console.error('no page');process.exit(2);}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
let seq=0;const pending=new Map();const problems=[];
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')problems.push('exception:'+(m.params.exceptionDetails?.exception?.description||'').slice(0,200));else if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')problems.push('log:'+m.params.entry.text.slice(0,200));});
const send=(method,params={})=>new Promise((res,rej)=>{const id=++seq;pending.set(id,{resolve:res,reject:rej});ws.send(JSON.stringify({id,method,params}));});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.result?.value;};
await send('Runtime.enable');await send('Log.enable');await send('Page.enable');
await sleep(3000);
const url=page.url;
const clicked=await ev(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复'); if(b){b.click();return true;} return false; })()`);
await sleep(2500);
await ev(`(() => { const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='展开时间线'); if(b)b.click(); })()`);
await sleep(800);
const state=await ev(`({ clips: document.querySelectorAll('.timeline-clip').length, frame: document.body.innerText.match(/第\\s*(\\d+)\\s*\\/\\s*(\\d+)\\s*帧/)?.[0]||'', cells: document.querySelectorAll('.viewport-cell').length, bundle: [...document.querySelectorAll('script')].map(s=>s.src).find(s=>s.includes('index-'))||'' })`);
const shot=await send('Page.captureScreenshot',{format:'png'}); writeFileSync(join(ROOT,'demo/tools/out/packaged-fix.png'),Buffer.from(shot.data,'base64'));
console.log(JSON.stringify({url,clicked,state,problems},null,2));
await send('Browser.close').catch(()=>{}); process.exit(0);
