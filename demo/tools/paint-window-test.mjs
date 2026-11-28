import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
const ROOT='D:/dsh-bin/playbacktool';
const USER_DATA=join(ROOT,'demo/tools/out/paint-userdata');
const PORT=9420; const sleep=ms=>new Promise(r=>setTimeout(r,ms));
rmSync(USER_DATA,{recursive:true,force:true}); mkdirSync(join(USER_DATA,'session-cache'),{recursive:true});
const base={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const src=[{id:'s1',type:'video',name:'sample.mp4',path:join(ROOT,'testdata/sample.mp4'),url:'',proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,duration:2,durationFrames:48,fps:24,width:640,height:360,alignment:'automatic'}];
const project={version:1,name:'画笔窗测试',width:1280,height:720,fpsValue:24,currentFrame:10,crop:{left:0,top:0,right:0,bottom:0},exportRange:null,viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0}],sources:src,tracks:[{id:'v1',type:'video',name:'视频 1',muted:false,volume:100,clips:[{...base,id:'c1',type:'video',sourceId:'s1',start:0,duration:48,inFrame:0,outFrame:48,name:'镜头 A'}]}]};
writeFileSync(join(USER_DATA,'session-cache/session.json'),JSON.stringify({version:1,savedAt:Date.now(),project}));
const env={...process.env,PT_USER_DATA:USER_DATA}; delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(join(ROOT,'runtime/playbacktool.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{detached:true,stdio:'ignore',env}); child.unref();
const list=async()=>{try{return await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()}catch{return []}};
let page=null; for(let i=0;i<60;i++){await sleep(500);const l=await list();page=l.find(t=>t.type==='page'&&!t.url.includes('paint=1'));if(page)break;}
if(!page){console.error('no main page');process.exit(2)}
const openWs=async p=>{const ws=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});let seq=0;const pend=new Map();const logs=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const q=pend.get(m.id);pend.delete(m.id);m.error?q.reject(new Error(m.error.message)):q.resolve(m.result)}else if(m.method==='Runtime.consoleAPICalled')logs.push((m.params.args||[]).map(a=>a.value??a.description).join(' '))});const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pend.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});await send('Runtime.enable');return {ws,send,logs,ev:async expr=>(await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true})).result?.value}}
const main=await openWs(page);
for(let i=0;i<20;i++){if(await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(b){b.click();return true}return false})()`))break;await sleep(400)}
await sleep(1600);
const opened=await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='画笔窗');if(!b)return 'no-button';b.click();return 'clicked'})()`);
let paintPage=null; for(let i=0;i<40;i++){await sleep(400);const l=await list();paintPage=l.find(t=>t.type==='page'&&t.url.includes('paint=1'));if(paintPage)break;}
if(!paintPage){console.error(JSON.stringify({opened,noPaint:true}));process.exit(3)}
await sleep(1000);
const paint=await openWs(paintPage);
const meta=await paint.ev(`(()=>{const c=document.querySelector('.paint-window-canvas');const b=c?.getBoundingClientRect();return {title:document.querySelector('.paint-window-head b')?.textContent,canvas:b?{x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}:null,tools:[...document.querySelectorAll('.paint-window-tools button')].map(x=>x.textContent)}})()`);
const pt=(x,y)=>{const id=1;return `(()=>{const c=document.querySelector('.paint-window-canvas');const b=c.getBoundingClientRect();const o={pointerId:1,clientX:b.x+b.width*${x},clientY:b.y+b.height*${y},bubbles:true};c.dispatchEvent(new PointerEvent('pointerdown',o));c.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:b.x+b.width*(${x}+0.2),clientY:b.y+b.height*(${y}+0.1)}));c.dispatchEvent(new PointerEvent('pointerup',o));return true})()`};
const c=meta.canvas; const x1=c.x+c.w*0.2, y1=c.y+c.h*0.3, x2=c.x+c.w*0.55, y2=c.y+c.h*0.4;
await paint.send('Input.dispatchMouseEvent',{type:'mousePressed',x:x1,y:y1,button:'left',clickCount:1});
for(let k=1;k<=6;k++) await paint.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x1+(x2-x1)*k/6,y:y1+(y2-y1)*k/6,button:'left',buttons:1});
await paint.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x2,y:y2,button:'left',clickCount:1});
await sleep(400);
const shot=await paint.send('Page.captureScreenshot',{format:'png'}); writeFileSync(join(ROOT,'demo/tools/out/paint-window.png'),Buffer.from(shot.data,'base64'));
await paint.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='应用标注');if(b){b.click();return true}return false})()`);
await sleep(1800);
const result=await main.ev(`(()=>({annotations:document.querySelectorAll('.annotation-row').length,toast:document.querySelector('.toast')?.textContent||'',title:document.title}))()`);
const shot2=await main.send('Page.captureScreenshot',{format:'png'}); writeFileSync(join(ROOT,'demo/tools/out/paint-applied.png'),Buffer.from(shot2.data,'base64'));
console.log(JSON.stringify({opened,meta,result,logs:main.logs},null,2));
await main.send('Browser.close').catch(()=>{});
