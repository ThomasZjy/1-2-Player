import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
const ROOT='D:/dsh-bin/playbacktool', UD='C:/Users/aa/AppData/Roaming/1-2-Player', PORT=9342, sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
rmSync(join(UD,'session-cache'),{recursive:true,force:true}); mkdirSync(join(UD,'session-cache'),{recursive:true});
const cb={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const vp=join(ROOT,'testdata/sample.mp4'), idir=join(ROOT,'testdata/seqA');
const assets=[1,2,3,4,5].map(n=>({id:'a'+n,name:`C106 0${n}.png`,frameNumber:n,path:join(idir,`C106 0${n}.png`),originalUrl:'',thumbUrl:''}));
const project={version:1,name:'probe2',width:1920,height:1080,fpsValue:24,currentFrame:0,crop:{left:0,top:0,right:0,bottom:0},exportRange:null,viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0}],sources:[{id:'src-v',type:'video',name:'sample.mp4',path:vp,url:'',proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,duration:2,durationFrames:48,fps:24,width:640,height:360,alignment:'automatic'},{id:'src-img',type:'images',name:'C106',path:'',url:'',alignment:'automatic',fps:24,width:1920,height:1080,assets}],tracks:[{id:'v1',type:'video',name:'V1',muted:false,volume:100,clips:[{...cb,id:'a',type:'video',sourceId:'src-v',start:0,duration:48,inFrame:0,outFrame:48,name:'A'},{...cb,id:'b',type:'video',sourceId:'src-v',start:60,duration:48,inFrame:0,outFrame:48,name:'B'}]},{id:'v2',type:'video',name:'V2',muted:false,volume:100,clips:[{...cb,id:'img',type:'images',sourceId:'src-img',start:120,duration:10,name:'C106',holds:{a1:2,a2:2,a3:2,a4:2,a5:2}}]}]};
writeFileSync(join(UD,'session-cache/session.json'),JSON.stringify({version:1,savedAt:Date.now(),project}));
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
spawn(join(ROOT,'runtime/playbacktool.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{detached:true,stdio:'ignore',env}).unref();
let page=null; for(let i=0;i<40;i++){await sleep(500);try{const l=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});});
let seq=0; const pending=new Map(); const logs=[];
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')logs.push('EX '+(m.params.exceptionDetails?.exception?.description||''));});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const ev=async(expression)=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
await send('Runtime.enable'); await send('Page.enable'); await sleep(3500);
try{
console.log('recover?', await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();return true;}return false;})()`));
await sleep(2500);
console.log('clips', JSON.stringify(await ev(`[...document.querySelectorAll('.timeline-clip')].map(e=>({t:e.textContent.trim().slice(0,20),id:e.dataset.clipId}))`)));
console.log('showTimelineBtn', await ev(`[...document.querySelectorAll('button')].some(b=>b.textContent.includes('展开时间线'))`));
console.log('click', await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('展开时间线'));if(b){b.click();return true;}return false;})()`));
await sleep(600);
const img=await ev(`(()=>{const e=[...document.querySelectorAll('.timeline-clip')].find(x=>x.textContent.includes('C106'));if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
console.log('imgRect', JSON.stringify(img));
if(img){await ev(`(()=>{const e=[...document.querySelectorAll('.timeline-clip')].find(x=>x.textContent.includes('C106'));const r=e.getBoundingClientRect();e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:r.x+15,clientY:r.y+12,pointerId:1,button:0}));e.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:r.x+15,clientY:r.y+12,pointerId:1}));return true;})()`);}
await sleep(400);
console.log('tabs', JSON.stringify(await ev(`[...document.querySelectorAll('.inspector-tabs button')].map(b=>b.textContent.trim())`)));
console.log('tabClick', await ev(`(()=>{const b=[...document.querySelectorAll('.inspector-tabs button')].find(x=>x.textContent.includes('片段'));if(b){b.click();return true;}return false;})()`));
await sleep(700);
console.log('rows', await ev(`document.querySelectorAll('.hold-row').length`));
console.log('inspectorText', (await ev(`document.querySelector('.inspector')?.innerText||''`)).slice(0,500).replace(/\n+/g,' | '));
console.log('logs', JSON.stringify(logs.slice(0,5)));
}catch(e){console.log('ERR',e.message);}
await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/probe2.png'),Buffer.from(r.data,'base64'))).catch(()=>{});
ws.close(); process.exit(0);
