import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g,'/');
const PORT = 9343, sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache');
mkdirSync(cacheDir,{recursive:true});
const cb={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const src=(id,name,file)=>({id,type:'video',name,path:join(ROOT,'testdata',file),url:`file:///${ROOT}/testdata/${file}`,proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,width:640,height:360,fps:24,duration:2,durationFrames:48,alignment:'automatic'});
const clips=(id,track,name,start)=>typeof id==='string'?[{...cb,id,name,type:'video',sourceId:id,start,duration:30,inFrame:0,outFrame:30}]:[];
const tracks=[['src-a','视频 1','A'],['src-b','视频 2','B'],['src-c','视频 3','C'],['src-a','视频 4','D']].map(([sid,name,label],i)=>({id:'t'+i,type:'video',name,muted:false,volume:100,clips:[{...cb,id:'clip-'+label,name:label,type:'video',sourceId:sid,start:0,duration:40,inFrame:0,outFrame:40}]}));
const project={version:1,name:'批次四自测',width:1920,height:1080,fpsValue:24,currentFrame:10,crop:{left:0,top:0,right:0,bottom:0},exportRange:null,viewportLayout:4,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0}],sources:[src('src-a','A','sample.mp4'),src('src-b','B','av.mp4'),src('src-c','C','sample.mp4')],tracks};
writeFileSync(join(cacheDir,'session.json'), JSON.stringify({version:1,savedAt:Date.now(),project}),'utf8');
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(join(ROOT,'runtime/playbacktool.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{cwd:ROOT,detached:true,stdio:'ignore',env}); child.unref();
let page=null;
for(let i=0;i<80;i++){try{const list=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=list.find(t=>t.type==='page');if(page)break;}catch{}await sleep(250);}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
let seq=0;const pending=new Map();const problems=[];
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.exception?.description||'');});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
await send('Runtime.enable');await sleep(2500);
const out={};
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');b?.click();await sleep(1800);const t=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));t?.click();await sleep(400);})()`);
out.labels4=await ev(`[...document.querySelectorAll('.viewport-label')].map(e=>e.textContent)`);
out.rulerDefault=await ev(`[...document.querySelectorAll('.ruler span')].slice(0,6).map(e=>e.textContent)`);
// ctrl+wheel 放大到上限
const rr=await ev(`(()=>{const r=document.querySelector('.ruler').getBoundingClientRect();return {x:r.x+200,y:r.y+10};})()`);
for(let i=0;i<40;i++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:rr.x,y:rr.y,deltaX:0,deltaY:-120,modifiers:2});}
await sleep(400);
out.zoomMaxLabel=await ev(`document.querySelector('.zoom-label')?.textContent`);
out.rulerMax=await ev(`[...document.querySelectorAll('.ruler span')].slice(0,8).map(e=>e.textContent)`);
out.minorCount=await ev(`document.querySelectorAll('.ruler .ruler-minor').length`);
// 缩小
for(let i=0;i<60;i++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:rr.x,y:rr.y,deltaX:0,deltaY:120,modifiers:2});}
await sleep(400);
out.zoomMinLabel=await ev(`document.querySelector('.zoom-label')?.textContent`);
out.rulerMin=await ev(`[...document.querySelectorAll('.ruler span')].slice(0,6).map(e=>e.textContent)`);
// 选中 A，打开精调裁剪
await ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));const a=[...document.querySelectorAll('.timeline-clip')].find(e=>e.textContent.trim()==='A');const r=a.getBoundingClientRect();a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:r.x+15,clientY:r.y+10,pointerId:1,button:0}));a.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:r.x+15,clientY:r.y+10,pointerId:1}));await sleep(300);const tab=[...document.querySelectorAll('.inspector-tabs button')].find(b=>b.textContent.includes('片段'));tab?.click();await sleep(400);const btn=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('精调裁剪'));btn?.click();await sleep(700);})()`);
out.cropDialog=await ev(`!!document.querySelector('.crop-dialog')`);
out.cropHandles=await ev(`document.querySelectorAll('.crop-dialog .crop-handle').length`);
out.cropInputsBefore=await ev(`[...document.querySelectorAll('.crop-fields input')].map(e=>e.value)`);
const box=await ev(`(()=>{const b=document.querySelector('.crop-thirds')?.getBoundingClientRect();return b?{x:b.x+b.width/2,y:b.y+b.height/2,w:b.width,h:b.height}:null;})()`);
if(box){await send('Input.dispatchMouseEvent',{type:'mousePressed',x:box.x,y:box.y,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:box.x+30,y:box.y+20,button:'left',buttons:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:box.x+30,y:box.y+20,button:'left',clickCount:1});await sleep(300);}
out.cropInputsPan=await ev(`[...document.querySelectorAll('.crop-fields input')].map(e=>e.value)`);
const header=await ev(`(()=>{const r=document.querySelector('.crop-dialog header').getBoundingClientRect();return {x:r.x+60,y:r.y+12,left:document.querySelector('.crop-dialog').getBoundingClientRect().left};})()`);
await send('Input.dispatchMouseEvent',{type:'mousePressed',x:header.x,y:header.y,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:header.x+50,y:header.y+30,button:'left',buttons:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:header.x+50,y:header.y+30,button:'left',clickCount:1});await sleep(250);
out.dialogMovedTo=await ev(`Math.round(document.querySelector('.crop-dialog').getBoundingClientRect().left)`);
await ev(`(()=>{[...document.querySelectorAll('.crop-dialog button')].find(b=>b.textContent.trim()==='取消')?.click();})()`);
out.zoomButtonsGone=await ev(`![...document.querySelectorAll('.timeline-tools button')].some(b=>b.textContent.trim()==='−'||b.textContent.trim()==='＋')`);
console.log(JSON.stringify({out,problems},null,2));
await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/batch4.png'),Buffer.from(r.data,'base64'))).catch(()=>{});
try{child.kill();}catch{}
ws.close();process.exit(0);
