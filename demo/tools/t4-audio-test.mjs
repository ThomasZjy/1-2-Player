import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const root='D:/dsh-bin/playbacktool';
const userData=path.join(root,'demo/tools/out/t4-audio-userdata');
const outPath=path.join(root,'demo/tools/out/t4-audio-mix.mov');
fs.rmSync(userData,{recursive:true,force:true});
fs.mkdirSync(path.join(userData,'session-cache'),{recursive:true});
fs.rmSync(outPath,{force:true});
const base={type:'video',url:'',proxyUrl:null,proxyPath:null,thumbUrl:null,thumbPath:null,duration:2,durationFrames:48,fps:24,width:640,height:360,alignment:'automatic'};
const sa={...base,id:'src-a',name:'440Hz',path:path.join(root,'demo/tools/out/t4-tone-a.mp4')};
const sb={...base,id:'src-b',name:'880Hz',path:path.join(root,'demo/tools/out/t4-tone-b.mp4')};
const cb={opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]};
const c1={...cb,id:'c-a',name:'440Hz',type:'video',sourceId:'src-a',start:0,duration:48,inFrame:0,outFrame:47};
const c2={...cb,id:'c-b',name:'880Hz',type:'video',sourceId:'src-b',start:0,duration:48,inFrame:0,outFrame:47};
const project={version:1,name:'T4 音频混合自测',fps:'24',fpsValue:24,width:640,height:360,crop:{left:0,top:0,right:0,bottom:0},currentFrame:0,exportRange:null,viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0}],sources:[sa,sb],tracks:[{id:'t1',type:'video',name:'视频 1',muted:false,volume:100,clips:[c1]},{id:'t2',type:'video',name:'视频 2',muted:false,volume:100,clips:[c2]}],sequences:[],markers:[],annotations:[],playQueue:[],queueEnabled:false};
fs.writeFileSync(path.join(userData,'session-cache/session.json'),JSON.stringify({version:1,savedAt:new Date().toISOString(),project},null,2));
fs.writeFileSync(path.join(userData,'settings.json'),JSON.stringify({ui:{language:'zh-CN'}},null,2));
const env={...process.env,PT_USER_DATA:userData}; delete env.ELECTRON_RUN_AS_NODE;
const app=spawn(path.join(root,'runtime/playbacktool.exe'),['--no-sandbox','--remote-debugging-port=9462',`--user-data-dir=${userData}`],{cwd:root,env,stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let page; for(let i=0;i<60;i++){try{const l=await fetch('http://127.0.0.1:9462/json/list').then(r=>r.json());page=l.find(t=>t.type==='page');if(page)break}catch{}await sleep(250)}
if(!page) throw new Error('no page');
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0; const pending=new Map(); const problems=[];
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.exception?.description||'')});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value};
const shot=async(n)=>{const {data}=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,`demo/tools/out/${n}.png`),Buffer.from(data,'base64'))};
const mouse=(type,x,y,clickCount=1,modifiers=0)=>send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount,modifiers});
const click=async(x,y,count=1,modifiers=0)=>{await mouse('mousePressed',x,y,count,modifiers);await mouse('mouseReleased',x,y,count,modifiers)};
const out={};
try{
  await send('Runtime.enable'); await send('Page.enable'); await send('Page.reload'); await sleep(2200);
  await ev("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='恢复')?.click()"); await sleep(1200);
  await ev("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='展开时间线')?.click()"); await sleep(500);
  const clips=await ev("[...document.querySelectorAll('.timeline-clip')].map(e=>{const r=e.getBoundingClientRect();return {x:r.x+Math.min(30,r.width/2),y:r.y+r.height/2,name:e.textContent.slice(0,20)}})");
  await click(clips[0].x,clips[0].y); await sleep(200); await click(clips[1].x,clips[1].y,1,2); await sleep(400);
  await ev("[...document.querySelectorAll('button')].find(b=>b.title==='显示/隐藏检查器')?.click()"); await sleep(500);
  await ev("[...document.querySelectorAll('.inspector-tabs button')].find(b=>b.textContent.trim()==='工程')?.click()"); await sleep(400);
  out.clicked=await ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='生成集合单轨');if(!b)return false;b.click();return true})()"); await sleep(1200);
  await ev("[...document.querySelectorAll('.inspector-tabs button')].find(b=>b.textContent.trim()==='片段')?.click()"); await sleep(500);
  out.audioRows=await ev("[...document.querySelectorAll('.montage-audio-row')].map(r=>({name:r.querySelector('.montage-audio-name')?.textContent||'',values:[...r.querySelectorAll('input')].map(i=>i.value)}))");
  out.clips=await ev("document.querySelectorAll('.timeline-clip').length");
  await shot('t4-audio-panel');
  await ev("document.querySelector('button[title^=\"播放 / 暂停\"]')?.click()"); await sleep(1000);
  out.audio=await ev("(()=>({tracks:[...document.querySelectorAll('audio')].map(a=>({paused:a.paused,t:+a.currentTime.toFixed(2),v:+a.volume.toFixed(2),muted:a.muted})),videos:[...document.querySelectorAll('video')].map(v=>({paused:v.paused,muted:v.muted,v:+v.volume.toFixed(2)}))}))()");
  await ev("document.querySelector('button[title^=\"播放 / 暂停\"]')?.click()"); await sleep(300);

  await ev("[...document.querySelectorAll('button')].find(x=>/^(导出|Export|書き出し)$/.test(x.textContent.trim())&&!x.closest('.settings-modal'))?.click()"); await sleep(900);
  out.dialog=await ev("!!document.querySelector('.export-modal')");
  out.setPath=await ev(`(()=>{const inp=[...document.querySelectorAll('.export-modal input')].find(i=>/\\.mov/.test(i.placeholder));if(!inp)return false;const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(inp,${JSON.stringify(outPath)});inp.dispatchEvent(new Event('input',{bubbles:true}));return true})()`); await sleep(500);
  out.path=await ev("document.querySelector('.export-path-full')?.textContent||''");
  out.start=await ev("(()=>{const b=[...document.querySelectorAll('.export-modal .primary-btn')].find(x=>/开始导出|Start export|書き出し開始/.test(x.textContent));if(!b)return false;b.click();return true})()");
  for(let i=0;i<80;i++){await sleep(500);out.done=await ev("(()=>{const s=document.querySelector('.success-line');const e=document.querySelector('.error-line');return {success:s?s.textContent:null,error:e?e.textContent:null}})()");if(out.done&&(out.done.success||out.done.error))break}
  out.file=fs.existsSync(outPath)?fs.statSync(outPath).size:null;
  await ev("[...document.querySelectorAll('.export-modal button')].find(x=>/^(关闭|Close)$/.test(x.textContent.trim()))?.click()"); await sleep(500);
  const mutePath=path.join(root,'demo/tools/out/t4-audio-mute.mov'); fs.rmSync(mutePath,{force:true});
  out.muteSet=await ev("(()=>{const rows=document.querySelectorAll('.montage-audio-row');const r=rows[1];if(!r)return false;const inp=r.querySelector('input[type=range]');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(inp,'0');inp.dispatchEvent(new Event('input',{bubbles:true}));return true})()"); await sleep(500);
  await ev("[...document.querySelectorAll('button')].find(x=>/^(导出|Export|書き出し)$/.test(x.textContent.trim())&&!x.closest('.settings-modal'))?.click()"); await sleep(700);
  await ev(`(()=>{const inp=[...document.querySelectorAll('.export-modal input')].find(i=>/\\.mov/.test(i.placeholder));const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(inp,${JSON.stringify(mutePath)});inp.dispatchEvent(new Event('input',{bubbles:true}));return true})()`); await sleep(300);
  out.muteStart=await ev("(()=>{const b=[...document.querySelectorAll('.export-modal .primary-btn')].find(x=>/开始导出|Start export|書き出し開始/.test(x.textContent));b?.click();return !!b})()");
  for(let i=0;i<80;i++){await sleep(500);out.muteDone=await ev("(()=>{const s=document.querySelector('.success-line');const e=document.querySelector('.error-line');return {success:s?s.textContent:null,error:e?e.textContent:null}})()");if(out.muteDone&&(out.muteDone.success||out.muteDone.error))break}
  out.muteFile=fs.existsSync(mutePath)?fs.statSync(mutePath).size:null;
  out.problems=problems;
  await shot('t4-audio-export');
}catch(err){out.error=String(err?.message||err);out.problems=problems}
console.log(JSON.stringify(out,null,2));
ws.close(); app.kill(); await sleep(300);
