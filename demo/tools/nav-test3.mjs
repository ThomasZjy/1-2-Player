import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT=resolve('.').replace(/\\/g,'/'), PORT=9347, sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
spawn(join(ROOT,'runtime/playbacktool.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{cwd:ROOT,detached:true,stdio:'ignore',env}).unref();
let page=null; for(let i=0;i<80;i++){try{const l=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}await sleep(250);}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map();
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}});
const send=(m,p={})=>new Promise((res,rej)=>{const id=++seq;pending.set(id,{resolve:res,reject:rej});ws.send(JSON.stringify({id,method:m,params:p}));});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
await send('Runtime.enable'); await sleep(2500);
await ev(`(async()=>{const s=(ms)=>new Promise(r=>setTimeout(r,ms));[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='恢复')?.click();await s(1500);[...document.querySelectorAll('button')].find(b=>b.textContent.includes('展开时间线'))?.click();await s(400);})()`);
const pt=await ev(`(()=>{const r=document.querySelector('.timeline-scroll').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
for(let i=0;i<12;i++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:pt.x,y:pt.y,deltaX:0,deltaY:-120,modifiers:2});await sleep(100);}
await sleep(300);
const sample=async(label)=>({label,...await ev(`(()=>{const t=document.querySelector('.timeline-nav-thumb').getBoundingClientRect();const n=document.querySelector('.timeline-nav').getBoundingClientRect();const sc=document.querySelector('.timeline-scroll');return {thumbLeft:Math.round(t.left),thumbRight:Math.round(t.right),thumbW:Math.round(t.width),navRight:Math.round(n.right),scrollLeft:Math.round(sc.scrollLeft),label:document.querySelector('.ruler-label')?.textContent};})()`)});
const a=await sample('start');
await ev(`(()=>{const sc=document.querySelector('.timeline-scroll');sc.scrollLeft=sc.scrollWidth;sc.dispatchEvent(new Event('scroll',{bubbles:true}));})()`);
await sleep(500);
const b=await sample('max');
await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/nav-wheelmax.png'),Buffer.from(r.data,'base64')));
console.log(JSON.stringify({a,b},null,2));
ws.close();process.exit(0);
