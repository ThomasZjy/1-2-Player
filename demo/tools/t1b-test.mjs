import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const root = 'D:/dsh-bin/playbacktool';
const userData = path.join(root, 'demo/tools/out/t1b-userdata');
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
const source = { id:'src-v',type:'video',name:'sample',path:path.join(root,'testdata/sample.mp4'),url:'',proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,duration:2,durationFrames:48,fps:24,width:640,height:360,alignment:'automatic' };
const base = { opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[] };
const project = { version:1,name:'T1b OS 自测',fps:'24',fpsValue:24,width:640,height:360,crop:{left:0,top:0,right:0,bottom:0},currentFrame:0,exportRange:null,viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0},{zoom:1,panX:0,panY:0}],sources:[source],tracks:[{id:'video-1',type:'video',name:'视频 1',muted:false,volume:100,clips:[{...base,id:'clip-a',name:'A',type:'video',sourceId:'src-v',start:0,duration:48,inFrame:0,outFrame:47}]}],sequences:[],markers:[],annotations:[],playQueue:[],queueEnabled:false };
fs.writeFileSync(path.join(userData,'session-cache/session.json'), JSON.stringify({version:1,savedAt:new Date().toISOString(),project},null,2));
fs.writeFileSync(path.join(userData,'settings.json'), JSON.stringify({ui:{language:'zh-CN'}}));
const env={...process.env,PT_USER_DATA:userData}; delete env.ELECTRON_RUN_AS_NODE;
const app=spawn(path.join(root,'runtime/playbacktool.exe'),['--no-sandbox','--remote-debugging-port=9450',`--user-data-dir=${userData}`],{cwd:root,env,stdio:'ignore'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function connect(target){
 const ws=new WebSocket(target.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 let id=0;const pend=new Map();const problems=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.text);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')problems.push(m.params.args?.map(a=>a.value).join(' '));});
 const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,m=>m.error?rej(new Error(JSON.stringify(m.error))):res(m.result));ws.send(JSON.stringify({id:i,method,params}));});
 const ev=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result?.value;};
 await send('Runtime.enable'); await send('Page.enable');
 return {ws,send,ev,problems};
}
async function targets(){try{return await fetch('http://127.0.0.1:9450/json/list').then(r=>r.json());}catch{return[]}}
let mainTarget;for(let i=0;i<50;i++){const ts=await targets();mainTarget=ts.find(t=>t.type==='page'&&!t.url.includes('brush=1'));if(mainTarget)break;await sleep(200);}
if(!mainTarget)throw new Error('main target missing');
const main=await connect(mainTarget);
await main.send('Page.reload');await sleep(1600);
await main.ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='恢复')?.click()`);await sleep(900);
await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title?.includes('画笔')||x.textContent.trim()==='画笔');b?.click();return !!b;})()`);await sleep(300);
const boxBefore=await main.ev(`!!document.querySelector('.brush-toolbox')`);
const shotEarly=async(c,name)=>{const {data}=await c.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,`demo/tools/out/${name}.png`),Buffer.from(data,'base64'));};
await shotEarly(main,'t1b-panel');
const panelRect=await main.ev(`(()=>{const e=document.querySelector('.brush-toolbox');const r=e.getBoundingClientRect();const d=[...e.querySelectorAll('button')].find(x=>x.textContent.trim()==='独立');const dr=d.getBoundingClientRect();return{w:r.width,h:r.height,detach:{w:dr.width,h:dr.height,text:d.textContent}};})()`);
console.log('panelRect',JSON.stringify(panelRect));
const detached=await main.ev(`(()=>{const b=[...document.querySelectorAll('.brush-toolbox button')].find(x=>x.textContent.trim()==='独立');if(!b)return false;b.click();return true;})()`);await sleep(900);
let brushTarget;for(let i=0;i<30;i++){brushTarget=(await targets()).find(t=>t.type==='page'&&t.url.includes('brush=1'));if(brushTarget)break;await sleep(200);}
if(!brushTarget)throw new Error('brush target missing');
const brush=await connect(brushTarget);await sleep(500);
const brushInfo=await brush.ev(`(()=>({w:innerWidth,h:innerHeight,root:!!document.querySelector('.brush-os-window'),title:document.querySelector('.brush-os-head')?.innerText||'',tools:[...document.querySelectorAll('.brush-os-tools button')].map(b=>b.textContent.trim())}))()`);
const mainHidden=await main.ev(`!document.querySelector('.brush-toolbox')`);
const arrowClicked=await brush.ev(`(()=>{const b=[...document.querySelectorAll('.brush-os-tools button')].find(x=>x.textContent.trim()==='箭头');if(!b)return false;b.click();document.querySelectorAll('.brush-os-color')[2]?.click();const r=document.querySelector('.brush-os-width');if(r){r.value='10';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));}return true;})()`);await sleep(350);
await brush.ev(`(()=>{
 const rows=[...document.querySelectorAll('.brush-os-row')];
 const row=(label)=>rows.find(r=>r.querySelector('.brush-os-label')?.textContent.trim()===label);
 row('图层')?.querySelectorAll('button')[1]?.click();
 const op=row('不透明')?.querySelector('input[type=range]');
 if(op){const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(op,'40');op.dispatchEvent(new Event('input',{bubbles:true}));op.dispatchEvent(new Event('change',{bubbles:true}));}
 const onion=row('洋葱');
 const ob=onion?.querySelector('button'); if(ob && !ob.classList.contains('active')) ob.click();
 return true;
})()`); await sleep(500);
const canvas=await main.ev(`(()=>{const c=document.querySelector('.viewport-cell.main canvas');const r=c.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};})()`);
const mouse=(type,x,y)=>main.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
await mouse('mousePressed',canvas.x-80,canvas.y-30);
for(let i=1;i<=6;i++)await mouse('mouseMoved',canvas.x-80+160*i/6,canvas.y-30+60*i/6);
await mouse('mouseReleased',canvas.x+80,canvas.y+30);await sleep(1200);
const shot=async(c,name)=>{const {data}=await c.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,`demo/tools/out/${name}.png`),Buffer.from(data,'base64'));};
await shot(brush,'t1b-os-window');await shot(main,'t1b-os-main');
const ann=await main.ev(`JSON.parse(window.localStorage.getItem('p12.brushState')||'null')`);
await brush.ev(`(()=>{const b=[...document.querySelectorAll('.brush-os-head button')].find(x=>x.textContent.trim()==='关闭');if(!b)return false;b.click();return true;})()`);await sleep(900);
const restored=await main.ev(`!!document.querySelector('.brush-toolbox')`);
const panelStateAfter=await main.ev(`(()=>{const e=document.querySelector('[data-brush-toolbox]');if(!e)return null;return {layer:e.dataset.brushLayer,onion:e.dataset.brushOnion,opacity:e.dataset.brushOpacity,duration:e.dataset.brushDuration,active:[...document.querySelectorAll('.brush-layer-seg button')].map(b=>[b.textContent,b.className])}})()`);
await sleep(300);
const session=JSON.parse(fs.readFileSync(path.join(userData,'session-cache/session.json'),'utf8'));
console.log(JSON.stringify({boxBefore,detached,brushTarget:brushTarget?.url,brushInfo,mainHidden,arrowClicked,canvas,ann,annotations:session.project?.annotations?.length,lastAnnotation:session.project?.annotations?.at(-1),restored,panelStateAfter,problems:[...main.problems,...brush.problems]},null,2));
app.kill();
