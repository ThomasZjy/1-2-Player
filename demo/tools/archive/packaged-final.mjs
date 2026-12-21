import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT=resolve('.').replace(/\\/g,'/'), PORT=9349, sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const cacheDir=join(process.env.APPDATA||'','1-2-Player','session-cache'); mkdirSync(cacheDir,{recursive:true});
const cb={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const src={id:'s',type:'video',name:'A',path:join(ROOT,'testdata/sample.mp4'),url:`file:///${ROOT}/testdata/sample.mp4`,width:640,height:360,fps:24,duration:5,durationFrames:120,alignment:'automatic'};
const project={version:1,name:'打包验证',width:1920,height:1080,fpsValue:24,currentFrame:10,crop:{left:0,top:0,right:0,bottom:0},viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0}],sources:[src],tracks:[0,1,2].map(i=>({id:'t'+i,type:'video',name:'视频 '+(i+1),muted:false,volume:100,clips:[{...cb,id:'c'+i,name:'A'+i,type:'video',sourceId:'s',start:i*40,duration:40,inFrame:0,outFrame:40}]}))};
writeFileSync(join(cacheDir,'session.json'),JSON.stringify({version:1,savedAt:Date.now(),project}),'utf8');
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
spawn(join(ROOT,'dist/1-2-Player/1-2-Player.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{cwd:ROOT,detached:true,stdio:'ignore',env}).unref();
let page=null; for(let i=0;i<80;i++){await sleep(400);try{const l=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map();const problems=[];
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')problems.push('exception:'+(m.params.exceptionDetails?.exception?.description||'').slice(0,200));else if(m.method==='Log.entryAdded'&&m.params.entry.level==='error')problems.push('log:'+m.params.entry.text.slice(0,200));});
const send=(m,p={})=>new Promise((res,rej)=>{const id=++seq;pending.set(id,{resolve:res,reject:rej});ws.send(JSON.stringify({id,method:m,params:p}));});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
await send('Runtime.enable');await send('Log.enable');await sleep(3000);
const url=page.url;
await ev(`(async()=>{const s=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();break;}await s(200);}await s(1800);const e=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));if(e)e.click();await s(500);})()`);
const pt=await ev(`(()=>{const r=document.querySelector('.timeline-scroll').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
for(let i=0;i<12;i++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:pt.x,y:pt.y,deltaX:0,deltaY:-120,modifiers:2});await sleep(100);}
await sleep(400);
const scrollState=await ev(`(()=>{const sc=document.querySelector('.timeline-scroll');sc.scrollLeft=3000;sc.dispatchEvent(new Event('scroll',{bubbles:true}));return true;})()`);
await sleep(500);
const state=await ev(`(()=>{const h=document.querySelector('.track-headers').getBoundingClientRect();const t=document.querySelector('.timeline-nav-thumb').getBoundingClientRect();const n=document.querySelector('.timeline-nav').getBoundingClientRect();const sc=document.querySelector('.timeline-scroll');return {bundle:[...document.querySelectorAll('script')].map(s=>s.src).find(s=>s.includes('index-'))||'',clips:document.querySelectorAll('.timeline-clip').length,headerLeft:Math.round(h.left),headerWidth:Math.round(h.width),thumbLeft:Math.round(t.left),thumbRight:Math.round(t.right),navRight:Math.round(n.right),showsHScroll:sc.offsetHeight-sc.clientHeight>1,scrollLeft:Math.round(sc.scrollLeft),scrollW:Math.round(sc.scrollWidth),zoomLabel:document.querySelector('.zoom-label')?.textContent,timeText:document.body.innerText.match(/第\\s*\\d+\\s*\\/\\s*\\d+\\s*帧/)?.[0]||''};})()`);
const shot=await send('Page.captureScreenshot',{format:'png'}); writeFileSync(join(ROOT,'demo/tools/out/packaged-final.png'),Buffer.from(shot.data,'base64'));
console.log(JSON.stringify({url,state,problems},null,2));
await send('Browser.close').catch(()=>{}); process.exit(0);
