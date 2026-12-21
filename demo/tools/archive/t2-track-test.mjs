import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = 'D:/dsh-bin/playbacktool';
const userData = path.join(root, 'demo/tools/out/t2-track-userdata');
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });
const vid = { id:'src-v', type:'video', name:'sample', path:path.join(root,'testdata/sample.mp4'), url:'', proxyUrl:null, proxyPath:null, thumbUrl:null, thumbPath:null, duration:2, durationFrames:48, fps:24, width:640, height:360, alignment:'automatic' };
const aud = { id:'src-a', type:'audio', name:'av', path:path.join(root,'testdata/av.mp4'), url:'', proxyUrl:null, proxyPath:null, thumbUrl:null, thumbPath:null, duration:3, durationFrames:72, fps:24, width:640, height:360, alignment:'automatic' };
const base = { opacity:1, crop:{left:0,top:0,right:0,bottom:0}, transform:{scale:1,x:0,y:0,rotation:0}, disabled:false, blendMode:'normal', reverse:false, freezeFrame:false, keyframes:[] };
const vclip = (id,start,name)=>({ ...base, id, name, type:'video', sourceId:'src-v', start, duration:24, inFrame:start, outFrame:start+23 });
const aclip = (id,start,name)=>({ ...base, id, name, type:'audio', sourceId:'src-a', start, duration:24, inFrame:start, outFrame:start+23 });
const project = {
  version:1, name:'T2 轨道效果自测', fps:'24', fpsValue:24, width:640, height:360,
  crop:{left:0,top:0,right:0,bottom:0}, currentFrame:0, exportRange:null, viewportLayout:1,
  viewports:[null,null,null,null], viewportTransforms:[0,1,2,3].map(()=>({zoom:1,panX:0,panY:0})),
  sources:[vid,aud],
  tracks:[
    { id:'video-1', type:'video', name:'视频 1', muted:false, volume:100, clips:[vclip('v1a',0,'A'),vclip('v1b',24,'B')] },
    { id:'video-2', type:'video', name:'视频 2', muted:false, volume:100, clips:[vclip('v2a',0,'C')] },
    { id:'audio-1', type:'audio', name:'音频 1', muted:false, volume:100, clips:[aclip('a1',0,'X'),aclip('a2',24,'Y')] },
  ],
  sequences:[], markers:[], annotations:[], annotationView:{onion:false,onionCount:2}, playQueue:[], queueEnabled:false,
};
fs.writeFileSync(path.join(userData,'session-cache','session.json'), JSON.stringify({version:1,savedAt:new Date().toISOString(),project},null,2));
fs.writeFileSync(path.join(userData,'settings.json'), JSON.stringify({ui:{language:'zh-CN'}}));
const env={...process.env,PT_USER_DATA:userData}; delete env.ELECTRON_RUN_AS_NODE;
const app=spawn(path.join(root,'runtime/playbacktool.exe'),['--no-sandbox','--remote-debugging-port=9452',`--user-data-dir=${userData}`],{cwd:root,env,stdio:'ignore'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function targets(){try{return await fetch('http://127.0.0.1:9452/json/list').then(r=>r.json())}catch{return[]}}
async function connect(t){const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let id=0;const p=new Map();const problems=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&p.has(m.id)){p.get(m.id)(m);p.delete(m.id)}if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')problems.push(m.params.args?.map(a=>a.value||a.description).join(' '))});const send=(method,params={})=>new Promise((res,rej)=>{const cid=++id;p.set(cid,m=>m.error?rej(new Error(JSON.stringify(m.error))):res(m.result));ws.send(JSON.stringify({id:cid,method,params}))});const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails.exception?.description||r.exceptionDetails.text));return r.result?.value};await send('Runtime.enable');await send('Page.enable');return{send,ev,problems}}
const shot=async(c,name)=>{const{data}=await c.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(root,`demo/tools/out/${name}.png`),Buffer.from(data,'base64'))};
let target;for(let i=0;i<50;i++){target=(await targets()).find(x=>x.type==='page'&&!x.url.includes('brush=1'));if(target)break;await sleep(200)}
if(!target)throw new Error('target missing');
const main=await connect(target);await main.send('Page.reload');await sleep(1800);
for(let i=0;i<20;i++){const ok=await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='恢复');if(!b)return false;b.click();return true})()`);if(ok)break;await sleep(250)}
await sleep(1200);
await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='检查器'||x.title?.includes('检查器'));b?.click();return !!b})()`);await sleep(300);
const tab=await main.ev(`(()=>{const b=[...document.querySelectorAll('.inspector-tabs button')].find(x=>x.textContent.trim()==='效果');b?.click();return !!b})()`);await sleep(300);
await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='展开时间线');b?.click();return !!b})()`);await sleep(400);
const labels=await main.ev(`[...document.querySelectorAll('.effects-panel .effect-card b')].map(x=>x.textContent.trim())`);
const headers=await main.ev(`[...document.querySelectorAll('.track-header')].map(h=>({id:h.getAttribute('data-track-id'),cls:h.className,text:h.textContent.trim().slice(0,20)}))`);const undoTitles=await main.ev(`[...document.querySelectorAll('button')].map(b=>b.title).filter(t=>t&&t.includes('撤销'))`);const trackSelect=await main.ev(`(()=>{const h=[...document.querySelectorAll('.track-header')].find(x=>x.textContent.includes('视频 1'));h?.click();return !!h})()`);await sleep(250);
const scopeTrack=await main.ev(`(()=>{const b=[...document.querySelectorAll('.effects-target .mini-btn')].find(x=>x.textContent.trim()==='轨道');b?.click();return !!b})()`);await sleep(200);
const targetText=await main.ev(`document.querySelector('.effects-target')?.textContent`);
const blur=await main.ev(`(()=>{const b=[...document.querySelectorAll('.effects-panel .effect-card')].find(x=>x.querySelector('b')?.textContent.trim()==='模糊');b?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return !!b})()`);await sleep(1200);
await shot(main,'t2-track-blur');
const s1=JSON.parse(fs.readFileSync(path.join(userData,'session-cache','session.json'),'utf8'));
const v1=s1.project.tracks.find(t=>t.id==='video-1').clips.map(c=>({id:c.id,effect:c.effectPreset,strength:c.effectStrength}));
const v2=s1.project.tracks.find(t=>t.id==='video-2').clips.map(c=>({id:c.id,effect:c.effectPreset||null}));
await main.send('Input.dispatchKeyEvent',{type:'keyDown',modifiers:2,key:'z',code:'KeyZ',windowsVirtualKeyCode:90,nativeVirtualKeyCode:90});await main.send('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key:'z',code:'KeyZ',windowsVirtualKeyCode:90,nativeVirtualKeyCode:90});await sleep(1400);const undoClick=true;
const s2=JSON.parse(fs.readFileSync(path.join(userData,'session-cache','session.json'),'utf8'));
const v1Undo=s2.project.tracks.find(t=>t.id==='video-1').clips.map(c=>({e:c.effectPreset||null,fadeIn:c.fadeIn||0,fadeOut:c.fadeOut||0}));
// audio track
await main.ev(`(()=>{const h=[...document.querySelectorAll('.track-header')].find(x=>x.textContent.includes('音频 1'));h?.click();return !!h})()`);await sleep(250);
await main.ev(`(()=>{const b=[...document.querySelectorAll('.effects-cats button')].find(x=>x.textContent.trim()==='音频');b?.click();return !!b})()`);await sleep(250);
await main.ev(`(()=>{const b=[...document.querySelectorAll('.effects-target .mini-btn')].find(x=>x.textContent.trim()==='轨道');b?.click();return !!b})()`);await sleep(200);
await main.ev(`(()=>{const b=[...document.querySelectorAll('.effects-panel .effect-card')].find(x=>x.querySelector('b')?.textContent.trim()==='音频淡入');b?.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return !!b})()`);await sleep(1200);
await shot(main,'t2-track-audio');
const s3=JSON.parse(fs.readFileSync(path.join(userData,'session-cache','session.json'),'utf8'));
const audRes=s3.project.tracks.find(t=>t.id==='audio-1').clips.map(c=>({id:c.id,fadeIn:c.fadeIn,fadeOut:c.fadeOut}));
const dropTest=await main.ev(`(()=>{const lane=document.querySelector('.lane[data-track-id="video-2"]');if(!lane)return false;const dt=new DataTransfer();dt.setData('text/x-p12-effect','grayscale');lane.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));return true})()`);await sleep(1200);
await shot(main,'t2-track-drop');
const s4=JSON.parse(fs.readFileSync(path.join(userData,'session-cache','session.json'),'utf8'));
const v2Drop=s4.project.tracks.find(t=>t.id==='video-2').clips.map(c=>({id:c.id,effect:c.effectPreset||null,strength:c.effectStrength}));
const scrollMetrics=await main.ev(`(()=>{const s=document.querySelector('.timeline-scroll');if(!s)return null;const before=s.scrollTop;const h=s.scrollHeight,w=s.clientHeight;s.scrollTop=h;return {h,w,before,after:s.scrollTop,overflow:getComputedStyle(s).overflowY,scrollbar:getComputedStyle(s).scrollbarWidth}})()`);await sleep(300);await shot(main,'t2-track-scroll');
const v1AfterAudio=s3.project.tracks.find(t=>t.id==='video-1').clips.map(c=>({id:c.id,fadeIn:c.fadeIn||0,fadeOut:c.fadeOut||0}));console.log(JSON.stringify({tab,labels,headers,undoTitles,trackSelect,scopeTrack,targetText,blur,v1,v2,undoClick,v1Undo,v1AfterAudio,dropTest,v2Drop,aud:audRes,scrollMetrics,problems:main.problems},null,2));
app.kill();
