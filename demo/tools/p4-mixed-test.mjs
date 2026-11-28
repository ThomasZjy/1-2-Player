import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9720, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const userData = 'D:/dsh-bin/playbacktool/demo/tools/out/mixed-userdata';
const cacheDir = join(userData, 'session-cache'); mkdirSync(cacheDir, { recursive: true });
const colors = ['(220,60,60)','(230,140,50)','(230,210,60)','(60,200,120)','(50,200,200)','(70,120,230)','(140,90,220)','(220,70,180)','(230,230,230)'];
const sources=[]; const tracks=[]; const cells=[];
for(let i=0;i<9;i++){ const n='g'+(i+1); const p=`${ROOT}/testdata/grid3/${n}.png`; const aid=`a${i}`;
 sources.push({id:`s${i}`,type:'images',name:n,path:p,defaultHold:30,fps:24,width:640,height:360,alignment:'automatic',duration:30,durationFrames:30,assets:[{id:aid,frameNumber:1,originalUrl:`file:///${p}`,thumbUrl:`file:///${p}`,width:640,height:360,ext:'png',hold:30}]});
 tracks.push({id:`t${i}`,type:'video',name:`V${i+1}`,muted:false,volume:100,clips:[{id:`c${i}`,name:n,type:'images',sourceId:`s${i}`,start:0,duration:30,inFrame:1,outFrame:1,holds:{[aid]:30},opacity:1,crop:{left:0,top:0,right:0,bottom:0},transform:{scale:1,x:0,y:0,rotation:0},disabled:false,blendMode:'normal',reverse:false,freezeFrame:false,keyframes:[]}]});
 cells.push({id:`cell-${i}`,clipId:`c${i}`,in:0,out:30,name:n});
}
const h2cells=[{id:'cell-0',clipId:'c0',in:0,out:30,name:'g1'},{id:'cell-1',clipId:'c1',in:0,out:30,name:'g2'}];
const g4cells=[{id:'cell-0',clipId:'c0',in:0,out:30,name:'g1'},{id:'cell-1',clipId:'c1',in:0,out:30,name:'g2'},{id:'cell-2',clipId:'c2',in:0,out:30,name:'g3'},{id:'cell-3',clipId:'c3',in:0,out:30,name:'g4'}];
const seg=[{id:'s1',clipId:'c0',trackId:'t0',in:0,out:30,name:'红'},{id:'s2',clipId:'c1',trackId:'t1',in:0,out:30,name:'绿',transition:{type:'dissolve',duration:10}},{id:'s3',clipId:'c0',trackId:'t0',in:0,out:30,name:'左右分屏',composite:{layout:'h2',cells:h2cells}},{id:'s4',clipId:'c0',trackId:'t0',in:0,out:30,name:'四宫格',composite:{layout:'grid2x2',cells:g4cells},transition:{type:'dissolve',duration:10}},{id:'s5',clipId:'c8',trackId:'t8',in:0,out:30,name:'白'}];
const project={version:1,name:'P4混合回归',width:640,height:360,fpsValue:24,currentFrame:0,crop:{left:0,top:0,right:0,bottom:0},exportRange:null,viewportLayout:1,viewports:[null,null,null,null],viewportTransforms:[{zoom:1,panX:0,panY:0}],sources,tracks,reviewSequence:seg,playQueue:[],queueEnabled:false,markers:[]};
writeFileSync(join(cacheDir,'session.json'), JSON.stringify({version:1,savedAt:Date.now(),project}), 'utf8');
const env = { ...process.env, PT_USER_DATA:userData, PT_APP_ROOT:ROOT }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(process.env.PT_EXE || join(ROOT,'runtime/playbacktool.exe'), ['--no-sandbox',`--remote-debugging-port=${PORT}`], {cwd:ROOT,detached:true,stdio:'ignore',env}); child.unref();
let page=null; for(let i=0;i<80;i++){try{const l=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}await sleep(250);} if(!page){console.log('no page');process.exit(0);}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
let seq=0;const pending=new Map();const problems=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.exception?.description||'');});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const ev=async x=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
await send('Runtime.enable'); await sleep(4000);
const out={};
await ev(`(async()=>{for(let i=0;i<20;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await new Promise(r=>setTimeout(r,900));return true;}await new Promise(r=>setTimeout(r,250));}return false;})()`);
out.clips=await ev(`document.querySelectorAll('.timeline-clip').length`);
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^(导出|Export|書き出し)$/.test(x.textContent.trim())&&!x.closest('.settings-modal'));b?.click();return true;})()`); await sleep(800);
out.dialog=await ev(`!!document.querySelector('.export-modal')`);
out.pathSet=await ev(`(()=>{const i=document.querySelector('.export-modal .text-input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'D:/dsh-bin/playbacktool/demo/tools/out/p4-mixed.mov');i.dispatchEvent(new Event('input',{bubbles:true}));return i.value;})()`);
await ev(`(()=>{const b=[...document.querySelectorAll('.export-modal .primary-btn')].find(x=>/开始导出|Start export|書き出し開始/.test(x.textContent));b?.click();return true;})()`);
let done=null; for(let i=0;i<240;i++){await sleep(500);done=await ev(`(()=>{const s=document.querySelector('.success-line');const e=document.querySelector('.error-line');return {success:s?s.textContent:null,error:e?e.textContent:null};})()`);if(done.success||done.error)break;}
out.result=done;out.problems=problems;
const FF=join(ROOT,'resources/ffmpeg/ffmpeg.exe');
out.probe=spawnSync(FF,['-hide_banner','-i','D:/dsh-bin/playbacktool/demo/tools/out/p4-mixed.mov'],{encoding:'utf8'}).stderr.split('\n').filter(l=>/Duration|Stream/.test(l)).join(' | ');
for (const [label,sec,x,y] of [['blend',1.5,320,180],['h2left',2.6,160,180],['h2right',2.6,480,180],['gridStart',3.78,160,90],['gTL',3.9,160,90],['gTR',3.9,480,90],['gBL',3.9,160,270],['gBR',3.9,480,270],['white',5.5,320,180]]) {
  spawnSync(FF,['-y','-ss',String(sec),'-i','D:/dsh-bin/playbacktool/demo/tools/out/p4-mixed.mov','-frames:v','1',`D:/dsh-bin/playbacktool/demo/tools/out/p4-${label}.png`],{encoding:'utf8'});
  const r=spawnSync('C:/Users/zhang/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe',['-c',`from PIL import Image; im=Image.open(r'D:/dsh-bin/playbacktool/demo/tools/out/p4-${label}.png').convert('RGB'); print(im.getpixel((${x},${y})))`],{encoding:'utf8'});
  out[label]=(r.stdout||'').trim();
}
const shot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(ROOT,'demo/tools/out/p4-mixed.png'),Buffer.from(shot.data,'base64'));
console.log(JSON.stringify(out,null,2)); ws.close(); try{process.kill(-child.pid);}catch{} setTimeout(()=>process.exit(0),500);
