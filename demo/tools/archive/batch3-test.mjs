import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g,'/');
const PORT = 9340, sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const APPDATA = process.env.APPDATA || join(process.env.USERPROFILE||'', 'AppData/Roaming');
const cacheDir = join(APPDATA, '1-2-Player', 'session-cache');
const imgDir = join(ROOT, 'demo/tools/out/img-src');
await import('./make-img-src.mjs').catch(async()=>{});
mkdirSync(cacheDir,{recursive:true});
const assets = [];
for(let i=1;i<=5;i++){
  const file = join(imgDir, `C106_${String(i).padStart(2,'0')}.png`);
  let w=320,h=180;
  if(existsSync(file)){ w = 320; }
  assets.push({id:`a${i}`,frameNumber:i,name:`C106_${String(i).padStart(2,'0')}.png`,path:file,url:`file:///${file.replace(/\\/g,'/')}`,thumbUrl:`file:///${file.replace(/\\/g,'/')}`,width:1920,height:1080,size:statSync(file).size});
}
const cb={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const clip=(id,name,type,sourceId,start,duration,extra={})=>({...cb,id,name,type,sourceId,start,duration,inFrame:type==='images'?1:0,outFrame:type==='images'?5:duration,holds:type==='images'?{a1:2,a2:2,a3:2,a4:2,a5:2}:undefined,...extra});
const project={
  version:1,name:'批次三自测',width:1920,height:1080,fpsValue:24,currentFrame:1,
  crop:{left:0,top:0,right:0,bottom:0},exportRange:null,viewportLayout:1,viewports:[null,null,null,null],
  viewportTransforms:[{zoom:1,panX:0,panY:0}],
  sources:[
    {id:'src-a',type:'video',name:'A',path:join(ROOT,'testdata/sample.mp4'),url:`file:///${ROOT}/testdata/sample.mp4`,proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,width:640,height:360,fps:24,duration:2,durationFrames:48,alignment:'automatic'},
    {id:'src-b',type:'video',name:'B',path:join(ROOT,'testdata/av.mp4'),url:`file:///${ROOT}/testdata/av.mp4`,proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,width:640,height:360,fps:24,duration:3,durationFrames:72,alignment:'automatic'},
    {id:'src-c',type:'video',name:'C',path:join(ROOT,'testdata/sample.mp4'),url:`file:///${ROOT}/testdata/sample.mp4`,proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,width:640,height:360,fps:24,duration:2,durationFrames:48,alignment:'automatic'},
    {id:'src-img',type:'images',name:'C106',prefix:'C106',fps:'24',fpsValue:24,width:1920,height:1080,defaultHold:2,alignment:'automatic',assets,missingFrames:[],missingCount:0},
  ],
  tracks:[
    {id:'t1',type:'video',name:'视频 1',muted:false,volume:100,clips:[clip('clip-a','A','video','src-a',0,30),clip('clip-b','B','video','src-b',60,30)]},
    {id:'t2',type:'video',name:'视频 2',muted:false,volume:100,clips:[clip('clip-c','C','video','src-c',0,30)]},
    {id:'t3',type:'video',name:'视频 3',muted:false,volume:100,clips:[clip('clip-img','C106','images','src-img',120,10)]},
  ],
};
const session={version:1,savedAt:Date.now(),project};
writeFileSync(join(cacheDir,'session.json'), JSON.stringify(session),'utf8');
const electron = join(ROOT,'runtime/playbacktool.exe');
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(electron,['--no-sandbox',`--remote-debugging-port=${PORT}`],{cwd:ROOT,detached:true,stdio:'ignore',env});
child.unref();
async function connect(){for(let i=0;i<80;i++){try{const list=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();const p=list.find(t=>t.type==='page');if(p){const ws=new WebSocket(p.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});return ws;}}catch{}await sleep(250);}throw new Error('connect timeout');}
const ws=await connect();let seq=0;const pending=new Map();
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const clickAt=async(x,y,modifiers=0)=>{await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1,modifiers});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1,modifiers});};
await send('Runtime.enable');await sleep(2500);
const out={};
out.prep=await ev(`(async()=>{
 const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
 const clickText=(t)=>{const el=[...document.querySelectorAll('button')].find((b)=>b.textContent.trim()===t);if(el){el.click();return true;}return false;};
 for(let i=0;i<20&&!document.querySelector('.timeline-clip');i++){clickText('恢复');await sleep(700);}
 clickText('展开时间线');await sleep(500);
 if(!document.querySelector('.inspector')){clickText('检查器');await sleep(500);}
 try{const scan=await window.api.p1.scanImages([${JSON.stringify(join(imgDir,'C106_01.png'))}]);}catch(e){}
 const clips=[...document.querySelectorAll('.timeline-clip')];
 const imgClip=clips.find((el)=>el.textContent.includes('C106'));if(!imgClip)return;
 const r=imgClip.getBoundingClientRect();
 imgClip.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:r.x+20,clientY:r.y+15,pointerId:11,button:0}));
 imgClip.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:r.x+20,clientY:r.y+15,pointerId:11}));
 await sleep(300);
 const tab=[...document.querySelectorAll('.inspector-tabs button')].find((b)=>b.textContent.includes('片段'));tab?.click();await sleep(500);
 const rowEl=document.querySelectorAll('.hold-row')[0];const sc=rowEl?.closest('.inspector');if(sc&&rowEl)sc.scrollTop=Math.max(0,rowEl.offsetTop-120);await sleep(400);
 return {clips:clips.length,img:!!imgClip,tabs:[...document.querySelectorAll('.inspector-tabs button')].map(b=>b.textContent.trim()),rows:document.querySelectorAll('.hold-row').length,scroll:sc?sc.scrollTop:null};
})()`);
out.holdRows=await ev(`document.querySelectorAll('.hold-row').length`);console.log('prep',JSON.stringify(out.prep));if(!out.prep)console.log('body',(await ev('document.body.innerText')).slice(0,500));
const rects=await ev(`[...document.querySelectorAll('.hold-row')].map(el=>{const b=el.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})`);
out.rects=rects.map(r=>({y:Math.round(r.y),visible:r.y>0&&r.y<900}));
if(rects[0]&&rects[0].y>0){await clickAt(rects[0].x,rects[0].y);await sleep(300);out.sel0=await ev(`document.querySelectorAll('.hold-row.selected').length`);
 await clickAt(rects[2].x,rects[2].y,8);await sleep(300);out.sel2=await ev(`document.querySelectorAll('.hold-row.selected').length`);
 out.classes=await ev(`[...document.querySelectorAll('.hold-row')].map(e=>e.className)`);}
console.log('stage bulk',await ev(`(()=>{const i=document.querySelector('.hold-bulk input');if(!i)return 'missing';const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');d.set.call(i,'4');i.dispatchEvent(new Event('input',{bubbles:true}));return i.value;})()`));await sleep(150);
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='全部设为');b?.click();return !!b;})()`);await sleep(400);
out.holdsAfter=await ev(`[...document.querySelectorAll('.hold-row .hold-input')].map(el=>Number(el.value))`);
const drag=await ev(`(async()=>{
 const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
 const a=[...document.querySelectorAll('.timeline-clip')].find(el=>el.textContent.trim()==='A');
 const b=[...document.querySelectorAll('.timeline-clip')].find(el=>el.textContent.trim()==='B');
 if(!a||!b)return {error:'clips missing'};
 const ra=a.getBoundingClientRect(), rb=b.getBoundingClientRect();
 a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:ra.x+20,clientY:ra.y+15,pointerId:21,button:0}));
 a.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:ra.x+20,clientY:ra.y+15,pointerId:21}));await sleep(200);
 b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,ctrlKey:true,clientX:rb.x+20,clientY:rb.y+15,pointerId:22,button:0}));await sleep(200);
 const selected=document.querySelectorAll('.timeline-clip.selected').length;
 a.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:ra.x+30,clientY:ra.y+15,pointerId:23,button:0}));
 a.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:ra.x+30+80,clientY:ra.y+15,pointerId:23}));await sleep(350);
 const ghost=document.querySelectorAll('.drag-ghost').length;
 a.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:ra.x+30+80,clientY:ra.y+15,pointerId:23}));await sleep(600);
 return {selected, ghost, ghostAfter:document.querySelectorAll('.drag-ghost').length,
  starts:[...document.querySelectorAll('.timeline-clip')].filter(el=>['A','B'].includes(el.textContent.trim())).map(el=>({name:el.textContent.trim(),x:Math.round(el.getBoundingClientRect().x)}))};
})()`);
Object.assign(out,drag);
await send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/batch3.png'),Buffer.from(r.data,'base64'))).catch(()=>{});
console.log(JSON.stringify(out,null,2));
try{child.kill();}catch{}
ws.close();process.exit(0);
