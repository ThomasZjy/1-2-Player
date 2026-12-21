import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const root = 'D:/dsh-bin/playbacktool';
const userData = path.join(root, 'demo/tools/out/t3-scope-userdata');
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
const source = { id:'src-v',type:'video',name:'sample',path:path.join(root,'testdata/sample.mp4'),url:'',proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,duration:2,durationFrames:48,fps:24,width:640,height:360,alignment:'automatic' };
const base = { opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[] };
const inner = [
 { ...base,id:'nested-a',name:'A',type:'video',sourceId:'src-v',start:0,duration:24,inFrame:0,outFrame:23 },
 { ...base,id:'nested-b',name:'B',type:'video',sourceId:'src-v',start:24,duration:24,inFrame:24,outFrame:47 },
];
const seqClip = { ...base,id:'clip-seq',name:'集合 T3',type:'sequence',sourceId:'',sequenceId:'seq-t3',start:0,duration:48,inFrame:0,outFrame:47 };
const project = { version:1,name:'T3 scope 自测',fps:'24',fpsValue:24,width:640,height:360,crop:{left:0,top:0,right:0,bottom:0},currentFrame:0,exportRange:null,viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0}],sources:[source],tracks:[{id:'root-video',type:'video',name:'视频 1',muted:false,volume:100,clips:[seqClip]}],sequences:[{id:'seq-t3',name:'集合 T3',tracks:[{id:'seq-track',type:'video',name:'内层视频',muted:false,volume:100,clips:inner}]}],markers:[],annotations:[],playQueue:[],queueEnabled:false };
fs.writeFileSync(path.join(userData,'session-cache/session.json'), JSON.stringify({version:1,savedAt:new Date().toISOString(),project},null,2));
fs.writeFileSync(path.join(userData,'settings.json'), JSON.stringify({ui:{language:'zh-CN'}}));
const env={...process.env,PT_USER_DATA:userData}; delete env.ELECTRON_RUN_AS_NODE;
const app=spawn(path.join(root,'runtime/playbacktool.exe'),['--no-sandbox','--remote-debugging-port=9441',`--user-data-dir=${userData}`],{cwd:root,env,stdio:'ignore'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
let ws;
for(let i=0;i<50;i++){try{const ts=await fetch('http://127.0.0.1:9441/json/list').then(r=>r.json());const p=ts.find(t=>t.type==='page');if(p){ws=new WebSocket(p.webSocketDebuggerUrl);break;}}catch{} await sleep(200);}
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0;const pend=new Map();const problems=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.text);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')problems.push(m.params.args?.map(a=>a.value).join(' '));});
const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,m=>m.error?rej(new Error(JSON.stringify(m.error))):res(m.result));ws.send(JSON.stringify({id:i,method,params}));});
const ev=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result?.value;};
const mouse=(type,x,y,clickCount=1)=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount});
const click=async(x,y,n=1)=>{await mouse('mousePressed',x,y,n);await mouse('mouseReleased',x,y,n);};
const drag=async(x1,y1,x2,y2)=>{await mouse('mousePressed',x1,y1);for(let i=1;i<=5;i++)await mouse('mouseMoved',x1+(x2-x1)*i/5,y1+(y2-y1)*i/5);await mouse('mouseReleased',x2,y2);};
const shot=async(name)=>{const{data}=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,`demo/tools/out/${name}.png`),Buffer.from(data,'base64'));};
await send('Runtime.enable');await send('Page.enable');await send('Page.reload');await sleep(1800);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='恢复')?.click()`);await sleep(900);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='展开时间线')?.click()`);await sleep(400);
const rect=async(sel)=>ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height,left:e.style.left};})()`);
const rootRect=await ev(`(()=>{const e=document.querySelector('.timeline-clip.sequence');if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
if(!rootRect)throw new Error('root sequence clip missing');
const viewer=()=>ev(`(()=>{const e=document.querySelector('.viewer-pane, .viewer, .viewport-wrap');const r=e.getBoundingClientRect();return{w:Math.round(r.width),h:Math.round(r.height)};})()`);
const viewerBefore=await viewer();
await click(rootRect.x,rootRect.y,2);await sleep(500);
const opened=await ev(`document.querySelector('.timeline-pane')?.classList.contains('scope-open')===true`);
const noDialog=await ev(`!document.querySelector('.nested-editor') && !document.querySelector('.modal-overlay')`);
const tabs=await ev(`document.querySelector('.timeline-tabs')?.innerText||''`);
const viewerAfter=await viewer();
const a=await rect('.timeline-clip[data-clip-id="nested-a"]');
let metrics={};
if(a){
 const targetInfo=await ev(`(()=>{const e=document.elementFromPoint(${a.x},${a.y});return {tag:e?.tagName,cls:e?.className,txt:e?.textContent?.slice(0,20)};})()`);
 metrics.target=targetInfo;
 await click(a.x-80,a.y); await new Promise(r=>setTimeout(r,150));
 metrics.selectedAfterClick=await ev(`document.querySelector('.timeline-clip[data-clip-id=\"nested-a\"]')?.className`);
 await drag(a.x,a.y,a.x+60,a.y);await sleep(200);metrics.afterMove=await rect('.timeline-clip[data-clip-id="nested-a"]');
 const h=await rect('.timeline-clip[data-clip-id="nested-a"] .trim-handle.right');
 if(h){await drag(h.x,h.y,h.x-40,h.y);await sleep(200);metrics.afterTrim=await rect('.timeline-clip[data-clip-id="nested-a"]');}
 // click nested ruler at frame 20
 const r=await rect('.timeline-pane .ruler');
 if(r){ await click(r.x-200+r.w?0:0,0).catch(()=>{}); }
}
const clips=await ev(`[...document.querySelectorAll('.timeline-pane .timeline-clip')].map(e=>({id:e.dataset.clipId,name:e.querySelector('b')?.textContent,left:e.style.left,width:e.style.width}))`);
const clipsAtStart=await ev(`[...document.querySelectorAll('.timeline-pane .timeline-clip')].map(e=>({id:e.dataset.clipId,left:e.style.left,width:e.style.width}))`);
await click(metrics.afterTrim.x, metrics.afterTrim.y); await sleep(120);
const ruler=await rect('.timeline-pane .ruler');
const zoom=await ev(`(()=>{const b=document.querySelector('.timeline-clip[data-clip-id="nested-b"]');return b?parseFloat(b.style.width)/24:8;})()`);
if(ruler && ruler.w){ await click(ruler.x - ruler.w/2 + 20*zoom, ruler.y); await sleep(180); }
metrics.frameAfterRuler=await ev(`document.querySelector('.timeline-pane .playhead')?.style.left || null`);
metrics.clickedSplit=await ev(`(()=>{const b=[...document.querySelectorAll('.timeline-tools button')].find(x=>x.textContent.trim()==='分割'); if(!b)return false; b.click(); return true;})()`);
await sleep(300);
metrics.clipsAfterSplit=await ev(`[...document.querySelectorAll('.timeline-pane .timeline-clip')].map(e=>({id:e.dataset.clipId,name:e.querySelector('b')?.textContent,left:e.style.left,width:e.style.width}))`);
metrics.clickedAdd=await ev(`(()=>{const b=[...document.querySelectorAll('.timeline-tools button')].find(x=>x.textContent.includes('视频轨')); if(!b)return false; b.click(); return true;})()`);
await sleep(300);
metrics.rowsAfterAdd=await ev(`document.querySelectorAll('.timeline-pane .track-header').length`);
console.log('scroll',JSON.stringify(await ev(`(()=>{const el=document.querySelector('.timeline-scroll');el.scrollTop=70;return {top:el.scrollTop,h:el.clientHeight,sh:el.scrollHeight};})()`)));
await sleep(250);
await shot('t3-scope-edit');
metrics.clickedDelete=await ev(`(()=>{const b=[...document.querySelectorAll('.timeline-tools button')].find(x=>x.textContent.trim()==='删除'); if(!b)return false; b.click(); return true;})()`);
await sleep(300);
metrics.clipsAfterDelete=await ev(`document.querySelectorAll('.timeline-pane .timeline-clip').length`);
const rows=await ev(`document.querySelectorAll('.timeline-pane .track-header').length`);
await shot('t3-scope-delete');
await ev(`document.querySelector('.timeline-tab-close')?.click()`);await sleep(300);
const rootAfter=await ev(`!!document.querySelector('.timeline-clip.sequence')`);
const reopenedNo=await ev(`!document.querySelector('.timeline-pane')?.classList.contains('scope-open')`);
await shot('t3-scope-root');
const reopened=await ev(`(()=>{const r=document.querySelector('.timeline-clip.sequence')?.getBoundingClientRect(); if(!r)return null; return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
let persist={}; if(reopened){await click(reopened.x,reopened.y,2);await sleep(500);persist.opened=await ev(`document.querySelector('.timeline-pane')?.classList.contains('scope-open')`);persist.clips=await ev(`[...document.querySelectorAll('.timeline-pane .timeline-clip')].map(e=>({id:e.dataset.clipId,left:e.style.left,width:e.style.width}))`);persist.rows=await ev(`document.querySelectorAll('.timeline-pane .track-header').length`);}
console.log('reopened',JSON.stringify(reopened));
console.log(JSON.stringify({opened,noDialog,tabs,viewerBefore,viewerAfter,metrics,clipsAtStart,clips,rows,rootAfter,reopenedNo,persist,problems},null,2));
app.kill();
