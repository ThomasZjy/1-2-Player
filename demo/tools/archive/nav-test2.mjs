import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT=resolve('.').replace(/\\/g,'/'), PORT=9346, sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const cacheDir=join(process.env.APPDATA||'','1-2-Player','session-cache'); mkdirSync(cacheDir,{recursive:true});
const cb={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const src={id:'s',type:'video',name:'A',path:join(ROOT,'testdata/sample.mp4'),url:`file:///${ROOT}/testdata/sample.mp4`,width:640,height:360,fps:24,duration:5,durationFrames:120,alignment:'automatic'};
const project={version:1,name:'nav2',width:1920,height:1080,fpsValue:24,currentFrame:10,crop:{left:0,top:0,right:0,bottom:0},viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0}],sources:[src],tracks:[0,1,2].map(i=>({id:'t'+i,type:'video',name:'视频 '+(i+1),muted:false,volume:100,clips:[{...cb,id:'c'+i,name:'A'+i,type:'video',sourceId:'s',start:i*40,duration:40,inFrame:0,outFrame:40}]}))};
writeFileSync(join(cacheDir,'session.json'),JSON.stringify({version:1,savedAt:Date.now(),project}),'utf8');
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
spawn(join(ROOT,'runtime/playbacktool.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{cwd:ROOT,detached:true,stdio:'ignore',env}).unref();
let page=null; for(let i=0;i<80;i++){try{const l=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}await sleep(250);}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map();
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
await send('Runtime.enable'); await sleep(2500);
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复')?.click();await sleep(1500);[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'))?.click();await sleep(500);})()`);
const measure=()=>ev(`(()=>{const t=document.querySelector('.timeline-nav-thumb').getBoundingClientRect();const n=document.querySelector('.timeline-nav').getBoundingClientRect();const sc=document.querySelector('.timeline-scroll');return {left:Math.round(t.left),right:Math.round(t.right),width:Math.round(t.width),navLeft:Math.round(n.left),navRight:Math.round(n.right),scrollLeft:Math.round(sc.scrollLeft),scrollW:Math.round(sc.scrollWidth),clientW:Math.round(sc.clientWidth),total:window.__TOTAL};})()`);
// zoom in via ctrl wheel over timeline
const pt=await ev(`(()=>{const r=document.querySelector('.timeline-scroll').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
for(let i=0;i<12;i++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:pt.x,y:pt.y,deltaX:0,deltaY:-120,modifiers:2});await sleep(120);}
await sleep(400);
const before=await measure();
const body=await ev(`(()=>{const b=document.querySelector('.timeline-nav-body').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})()`);
await send('Input.dispatchMouseEvent',{type:'mousePressed',x:body.x,y:body.y,button:'left',clickCount:1});
for(let i=1;i<=40;i++){await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:body.x+i*60,y:body.y,button:'left',buttons:1});await sleep(20);}
await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:body.x+2400,y:body.y,button:'left',clickCount:1});
await sleep(400);
const after=await measure();
await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/nav-max.png'),Buffer.from(r.data,'base64')));
console.log(JSON.stringify({before,after},null,2));
ws.close();process.exit(0);
