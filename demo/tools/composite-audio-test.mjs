import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/');
const PORT = 9714, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const userData = 'D:/dsh-bin/playbacktool/demo/tools/out/review-composite-audio-userdata';
const cacheDir = join(userData, 'session-cache'); mkdirSync(cacheDir, { recursive: true });
const names = ['red','green'];

const sources = names.map((n,i)=>({ id:`s${i}`, type:'video', name:n, path:`${ROOT}/testdata/review-audio/${n}.mp4`, url:`file:///${ROOT}/testdata/review-audio/${n}.mp4`, duration:2, durationFrames:48, fps:24, width:640, height:360, alignment:'automatic', proxyUrl:null, proxyPath:null, thumbUrl:null, thumbPath:null }));
const cb = { opacity:1, crop:{left:0,top:0,right:0,bottom:0}, transform:{scale:1,x:0,y:0,rotation:0}, disabled:false, blendMode:'normal', reverse:false, freezeFrame:false, keyframes:[] };
const tracks = names.map((n,i)=>({ id:`t${i}`, type:'video', name:`V${i+1}`, muted:false, volume:100, clips:[{ ...cb, id:`c${i}`, name:n, type:'video', sourceId:`s${i}`, start:0, duration:48, inFrame:0, outFrame:47 }] }));
const seg = [
  { id:'comp', clipId:'c0', trackId:'t0', in:0, out:48, name:'分屏 · red / green', composite:{ layout:'h2', cells:[{id:'cell-a',clipId:'c0',in:0,out:48,name:'red',volume:100},{id:'cell-b',clipId:'c1',in:0,out:48,name:'green',volume:50}] } },
];
const project = { version:1, name:'分屏音频测试', width:640, height:360, fpsValue:24, currentFrame:0, crop:{left:0,top:0,right:0,bottom:0}, exportRange:null, viewportLayout:1, viewports:[null,null,null,null], viewportTransforms:[{zoom:1,panX:0,panY:0}], sources, tracks, reviewSequence:seg, playQueue:[], queueEnabled:false, markers:[] };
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
out.pathSet=await ev(`(()=>{const i=document.querySelector('.export-modal .text-input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'D:/dsh-bin/playbacktool/demo/tools/out/review-composite-audio.mov');i.dispatchEvent(new Event('input',{bubbles:true}));return i.value;})()`);
await ev(`(()=>{const b=[...document.querySelectorAll('.export-modal .primary-btn')].find(x=>/开始导出|Start export|書き出し開始/.test(x.textContent));b?.click();return true;})()`);
let done=null; for(let i=0;i<240;i++){await sleep(500);done=await ev(`(()=>{const s=document.querySelector('.success-line');const e=document.querySelector('.error-line');return {success:s?s.textContent:null,error:e?e.textContent:null};})()`);if(done.success||done.error)break;}
out.result=done;out.problems=problems;
const FF=join(ROOT,'resources/ffmpeg/ffmpeg.exe');
spawnSync(FF,['-y','-hide_banner','-loglevel','error','-ss','0.8','-i','D:/dsh-bin/playbacktool/demo/tools/out/review-composite-audio.mov','-t','0.4','-vn','-ac','1','-ar','44100','D:/dsh-bin/playbacktool/demo/tools/out/composite-audio.wav']);
const ana=spawnSync('C:/Users/zhang/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe',['-c',`import wave,numpy as np
import sys
w=wave.open(r'D:/dsh-bin/playbacktool/demo/tools/out/composite-audio.wav')
a=np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16).astype(float)
sp=np.abs(np.fft.rfft(a));fr=np.fft.rfftfreq(len(a),1/44100)
def peak(f):
 i=np.argmin(abs(fr-f));return round(float(sp[max(0,i-2):i+3].max()),1)
print({'peak440':peak(440),'peak880':peak(880),'ratio':round(peak(880)/max(1,peak(440)),3)})`],{encoding:'utf8'});
out.audio=(ana.stdout||ana.stderr||'').trim();
out.probe=spawnSync(FF,['-hide_banner','-i','D:/dsh-bin/playbacktool/demo/tools/out/review-composite-audio.mov'],{encoding:'utf8'}).stderr.split('\n').filter(l=>/Duration|Stream/.test(l)).join(' | ');
for (const [label,t] of [['left',0.4],['right',0.4]]) {
  spawnSync(FF,['-y','-ss',String(t),'-i','D:/dsh-bin/playbacktool/demo/tools/out/review-composite-audio.mov','-frames:v','1',`D:/dsh-bin/playbacktool/demo/tools/out/composite-audio-${label}.png`],{encoding:'utf8'});
  const r=spawnSync('C:/Users/zhang/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe',['-c',`from PIL import Image; im=Image.open(r'D:/dsh-bin/playbacktool/demo/tools/out/composite-audio-${label}.png').convert('RGB'); print(im.getpixel((160,180)) if '${label}'=='left' else im.getpixel((480,180)))`],{encoding:'utf8'});
  out[label]=(r.stdout||'').trim();
}
const shot=await send('Page.captureScreenshot',{format:'png'});writeFileSync(join(ROOT,'demo/tools/out/review-composite-audio.png'),Buffer.from(shot.data,'base64'));
console.log(JSON.stringify(out,null,2)); ws.close(); try{process.kill(-child.pid);}catch{} setTimeout(()=>process.exit(0),500);
