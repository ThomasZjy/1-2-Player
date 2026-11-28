import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
const ROOT='D:/dsh-bin/playbacktool', UD='C:/Users/zhang/AppData/Roaming/1-2-Player', PORT=9413, sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sd=join(UD,'session-cache'); rmSync(sd,{recursive:true,force:true}); mkdirSync(sd,{recursive:true});
const base={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const src=[{id:'s1',type:'video',name:'sample.mp4',path:join(ROOT,'testdata/sample.mp4'),url:'',proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,duration:2,durationFrames:48,fps:24,width:640,height:360,alignment:'automatic'},{id:'a1',type:'audio',name:'av.mp4',path:join(ROOT,'testdata/av.mp4'),url:'',waveformUrl:null,duration:3,durationFrames:72,fps:24,width:0,height:0,alignment:'automatic'}];
const project={version:1,name:'时间线半宽测试',width:1280,height:720,fpsValue:24,currentFrame:0,crop:{left:0,top:0,right:0,bottom:0},exportRange:null,viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0}],sources:src,tracks:[{id:'v1',type:'video',name:'视频 1',muted:false,volume:100,clips:[{...base,id:'c1',type:'video',sourceId:'s1',start:0,duration:48,inFrame:0,outFrame:48,name:'镜头 A'}]},{id:'a1t',type:'audio',name:'音频 1',muted:false,volume:100,clips:[{...base,id:'c2',type:'audio',sourceId:'a1',start:0,duration:72,inFrame:0,outFrame:72,name:'环境声'}]}]};
writeFileSync(join(sd,'session.json'),JSON.stringify({version:1,savedAt:Date.now(),project}));
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(join(ROOT,'runtime/playbacktool.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{detached:true,stdio:'ignore',env}); child.unref();
let page=null; for(let i=0;i<60;i++){await sleep(500);try{const l=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}}
if(!page) process.exit(2);
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});
let seq=0; const pend=new Map(); const logs=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')logs.push(m.params.exceptionDetails?.text||'exception');else if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')logs.push((m.params.args||[]).map(a=>a.value||'').join(' '));});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pend.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
await send('Runtime.enable'); await send('Page.enable');
const ev=async(expr)=>{const r=await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});return r.result?.value};
const click=async text=>ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(b){b.click();return true}return false})()`);
for(let i=0;i<20;i++){if(await click('恢复'))break;await sleep(400)}
await sleep(1500); await click('剪辑'); await sleep(1000);
const m=await ev(`(()=>{const pane=document.querySelector('.timeline-pane').getBoundingClientRect();const lane=document.querySelector('.timeline-content');const clip=document.querySelector('.timeline-clip');const r=clip.getBoundingClientRect();return {paneW:Math.round(pane.width),laneW:Math.round(lane.getBoundingClientRect().width),clipW:Math.round(r.width),ratio:+(r.width/lane.getBoundingClientRect().width).toFixed(3),text:clip.textContent,zoom:document.querySelector('.zoom-label')?.textContent}})()`);
// open clip context menu
const box=await ev(`(()=>{const r=document.querySelector('.timeline-clip').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
await send('Input.dispatchMouseEvent',{type:'mousePressed',x:box.x,y:box.y,button:'right',clickCount:1}); await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:box.x,y:box.y,button:'right',clickCount:1}); await sleep(300);
const menu=await ev(`[...document.querySelectorAll('.kf-menu button')].map(b=>b.textContent.trim())`);
if(await click('链接音视频…')){await sleep(300);}
const cands=await ev(`[...document.querySelectorAll('.kf-menu button')].map(b=>b.textContent.trim())`);
console.log(JSON.stringify({m,menu,cands,logs},null,2));
const shot=await send('Page.captureScreenshot',{format:'png'}); writeFileSync(join(ROOT,'demo/tools/out/tl-feature.png'),Buffer.from(shot.data,'base64'));
process.exit(0);
