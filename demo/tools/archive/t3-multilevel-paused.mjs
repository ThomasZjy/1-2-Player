import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const root='D:/dsh-bin/playbacktool';
const userData=path.join(root,'demo/tools/out/t3-multilevel10-userdata');
fs.rmSync(userData,{recursive:true,force:true}); fs.mkdirSync(path.join(userData,'session-cache'),{recursive:true});
const src={id:'src-v',type:'video',name:'sample',path:path.join(root,'testdata/sample.mp4'),url:'',proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,duration:2,durationFrames:48,fps:24,width:640,height:360,alignment:'automatic'};
const base={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const seqClip=(id,name,sequenceId,duration)=>({...base,id,name,type:'sequence',sourceId:'',sequenceId,start:0,duration,inFrame:0,outFrame:duration-1});
const a={...base,id:'inner-a',name:'A',type:'video',sourceId:'src-v',start:0,duration:24,inFrame:0,outFrame:23};
const b={...base,id:'inner-b',name:'B',type:'video',sourceId:'src-v',start:24,duration:24,inFrame:24,outFrame:47};
const project={version:1,name:'T3 多层集合',fps:'24',fpsValue:24,width:640,height:360,crop:{left:0,top:0,right:0,bottom:0},currentFrame:10,exportRange:null,viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0}],sources:[src],tracks:[{id:'root-track',type:'video',name:'视频 1',muted:false,volume:100,clips:[seqClip('clip-mid','集合 Mid','seq-mid',48)]}],sequences:[
{id:'seq-inner',name:'集合 Inner',tracks:[{id:'inner-track',type:'video',name:'内层视频',muted:false,volume:100,clips:[a,b]}]},
{id:'seq-mid',name:'集合 Mid',tracks:[{id:'mid-track',type:'video',name:'中层视频',muted:false,volume:100,clips:[seqClip('clip-inner','集合 Inner','seq-inner',48)]}]}
],markers:[],annotations:[],playQueue:[],queueEnabled:false};
fs.writeFileSync(path.join(userData,'session-cache/session.json'),JSON.stringify({version:1,savedAt:new Date().toISOString(),project},null,2));
fs.writeFileSync(path.join(userData,'settings.json'),JSON.stringify({ui:{language:'zh-CN'}}));
const env={...process.env,PT_USER_DATA:userData}; delete env.ELECTRON_RUN_AS_NODE;
const app=spawn(path.join(root,'runtime/playbacktool.exe'),['--no-sandbox','--remote-debugging-port=9467',`--user-data-dir=${userData}`],{cwd:root,env,stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let ws;
for(let i=0;i<60;i++){try{const ts=await fetch('http://127.0.0.1:9467/json/list').then(r=>r.json());const p=ts.find(t=>t.type==='page');if(p){ws=new WebSocket(p.webSocketDebuggerUrl);break}}catch{} await sleep(200)}
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0;const pend=new Map();const problems=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id)}if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.text);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')problems.push(m.params.args?.map(a=>a.value).join(' '))});
const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,m=>m.error?rej(new Error(JSON.stringify(m.error))):res(m.result));ws.send(JSON.stringify({id:i,method,params}))});
const ev=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result?.value};
const mouse=(type,x,y,clickCount=1)=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount});
const click=async(x,y,n=1)=>{await mouse('mousePressed',x,y,n);await mouse('mouseReleased',x,y,n)};
const drag=async(x1,y1,x2,y2)=>{await mouse('mousePressed',x1,y1);for(let i=1;i<=6;i++)await mouse('mouseMoved',x1+(x2-x1)*i/6,y1+(y2-y1)*i/6);await mouse('mouseReleased',x2,y2)};
const shot=async n=>{const{data}=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,`demo/tools/out/${n}.png`),Buffer.from(data,'base64'))};
const rect=sel=>ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height,left:e.style.left,width:e.style.width}})()`);
const tabs=()=>ev(`document.querySelector('.timeline-tabs')?.innerText||''`);
await send('Runtime.enable');await send('Page.enable');await send('Page.reload');await sleep(1900);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='恢复')?.click()`);await sleep(900);
await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='展开时间线')?.click()`);await sleep(400);
const out={};
try{
 const rootSeq=await ev(`(()=>{const e=document.querySelector('.timeline-clip.sequence');if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 if(!rootSeq)throw new Error('root sequence missing');
 await click(rootSeq.x,rootSeq.y,2); await sleep(500);
 out.level1={open:await ev(`document.querySelector('.timeline-pane')?.classList.contains('scope-open')===true`),tabs:await tabs(),clipCount:await ev(`document.querySelectorAll('.timeline-pane .timeline-clip').length`)};
 const mid=await ev(`(()=>{const e=document.querySelector('.timeline-clip.sequence');if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 if(!mid)throw new Error('mid sequence missing');
 await click(mid.x,mid.y,2); await sleep(500);
 out.level2={tabs:await tabs(),clips:await ev(`[...document.querySelectorAll('.timeline-pane .timeline-clip')].map(e=>({id:e.dataset.clipId,left:e.style.left,width:e.style.width}))`),rows:await ev(`document.querySelectorAll('.timeline-pane .track-header').length`)};
 const aEl=await rect('.timeline-clip[data-clip-id="inner-a"]');
 if(aEl){await drag(aEl.x,aEl.y,aEl.x+60,aEl.y);await sleep(300);out.afterMove=await rect('.timeline-clip[data-clip-id="inner-a"]');const a2=await rect('.timeline-clip[data-clip-id="inner-a"]');if(a2){await drag(a2.x,a2.y,a2.x-60,a2.y);await sleep(400)}}
 await sleep(3000); await shot('t3-multilevel');
out.drawErr=await ev('window.__drawErr');out.renders2=await ev('(window.__renders||[]).slice(-20)');
 out.invalidates=await ev('window.__invalidates');out.scopeIds=await ev('window.__scopeIds');
 out.drawLog=await ev('(window.__drawLog||[]).slice(-80)');out.viewerBusy=await ev('window.__viewerBusy');
 out.lastActive=await ev('window.__lastActive');out.lastVideo=await ev('window.__lastVideo');out.seqCalls=await ev('(window.__seqCalls||[]).slice(-10)');out.viewerPixel=await ev(`(()=>{const c=document.querySelector('.viewport-cell.main canvas');if(!c)return null;const x=c.getContext('2d');return {w:c.width,h:c.height,css:[c.clientWidth,c.clientHeight],px:x?[...x.getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data]:null}})()`);
 await ev(`document.querySelector('.timeline-tab-close')?.click()`);await sleep(350);
 out.afterOneExit={tabs:await tabs(),scopeOpen:await ev(`document.querySelector('.timeline-pane')?.classList.contains('scope-open')===true`)};
 await ev(`[...document.querySelectorAll('.timeline-tab')].find(b=>b.textContent.includes('主时间线'))?.click()`);await sleep(350);
 out.root={tabs:await tabs(),scopeOpen:await ev(`document.querySelector('.timeline-pane')?.classList.contains('scope-open')===true`)};
 const root2=await ev(`(()=>{const e=document.querySelector('.timeline-clip.sequence');if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 if(root2){await click(root2.x,root2.y,2);await sleep(350);const mid2=await ev(`(()=>{const e=document.querySelector('.timeline-clip.sequence');if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);if(mid2){await click(mid2.x,mid2.y,2);await sleep(350)}}
 out.reopened={tabs:await tabs(),aLeft:(await rect('.timeline-clip[data-clip-id="inner-a"]'))?.left||null};
 out.problems=problems;
}catch(err){out.error=String(err?.message||err);out.problems=problems}
out.dbg=await ev('window.__nestedDebug'); out.full=await ev('window.__fullDebug'); out.seq=await ev('window.__seqDebug'); out.renders=await ev('(window.__renderDebug||[]).slice(-8)'); out.log=await ev('(window.__renderLog||[]).slice(-30)'); out.canvases=await ev(`(()=>[...document.querySelectorAll('.viewport-cell.main canvas')].map(c=>{const x=c.getContext('2d');let px=null;try{px=x?[...x.getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data]:null}catch(e){px=String(e)}const s=getComputedStyle(c);return {cls:c.className,w:c.width,h:c.height,z:s.zIndex,disp:s.display,op:s.opacity,vis:s.visibility,px}})())`);
console.log(JSON.stringify(out,null,2));ws.close();app.kill();await sleep(300);
