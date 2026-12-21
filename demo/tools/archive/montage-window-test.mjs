import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const ROOT = resolve('.').replace(/\\/g, '/'); const PORT = Number(process.env.PT_PORT || 9530); const EXE = process.env.PT_EXE || join(ROOT, 'runtime/playbacktool.exe'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cacheDir = join(process.env.APPDATA || '', '1-2-Player', 'session-cache'); mkdirSync(cacheDir, { recursive: true });
const colors = [['red','#dc3c3c'],['green','#3cc878'],['blue','#4678e6'],['yellow','#e6c846']];
const sources = colors.map(([name], i) => { const path = `D:/dsh-bin/playbacktool/testdata/colors/${name}.png`; const size = statSync(`testdata/colors/${name}.png`).size; return { id: `s${i}`, type: 'images', name, prefix: '', fps: '24', fpsValue: 24, width: 640, height: 360, defaultHold: 240, alignment: 'automatic', crop: {left:0,top:0,right:0,bottom:0}, assets: [{ id: `a${i}`, frameNumber: 1, name: `${name}.png`, ext: 'png', path, url: `file:///${path}`, thumbUrl: `file:///${path}`, width: 640, height: 360, size }], missingFrames: [], missingCount: 0 }; });
const cb = { opacity:1, crop:{left:0,top:0,right:0,bottom:0}, transform:{scale:1,x:0,y:0,rotation:0}, disabled:false, blendMode:'normal', reverse:false, freezeFrame:false, keyframes:[] };
const tracks = colors.map(([name], i) => ({ id:`t${i}`, type:'video', name:`视频 ${i+1}`, muted:false, volume:100, clips:[{ ...cb, id:`c${i}`, name, type:'images', sourceId:`s${i}`, start:0, duration:240, inFrame:1, outFrame:1, holds:{ [`a${i}`]:240 } }] }));
const project = { version:1, name:'多画面自测', width:1280, height:720, fpsValue:24, currentFrame:0, crop:{left:0,top:0,right:0,bottom:0}, exportRange:null, viewportLayout:1, viewports:[null,null,null,null], sources, tracks };
writeFileSync(join(cacheDir,'session.json'), JSON.stringify({version:1,savedAt:Date.now(),project}), 'utf8');
const env = {...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(EXE, ['--no-sandbox', `--remote-debugging-port=${PORT}`], { cwd: ROOT, detached:true, stdio:'ignore', env }); child.unref();
const sleepPage = async (match, tries=100) => { for (let i=0;i<tries;i++){ try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find(match); if (p) return p; } catch {} await sleep(250); } return null; };
const connect = async (target) => { const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});}); let seq=0; const pending=new Map(); const problems=[]; ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data); if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);} else if(m.method==='Runtime.exceptionThrown') problems.push(m.params.exceptionDetails?.exception?.description||'');}); const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));}); const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text); return r.result.value;}; await send('Runtime.enable'); await send('Page.enable'); return {ws,send,ev,problems}; };
const mainTarget = await sleepPage((t)=>t.type==='page');
if(!mainTarget){ console.log(JSON.stringify({error:'no main page'})); process.exit(0); }
const main = await connect(mainTarget); await sleep(3200);
await main.ev(`(async()=>{const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<24;i++){const b=[...document.querySelectorAll('button')].find(x=>/^(恢复|Recover|Restore|復元)$/.test(x.textContent.trim()));if(b){b.click();await sleep(900);return true;}await sleep(250);}return false;})()`);
await main.ev(`(()=>{const t=[...document.querySelectorAll('button')].find(x=>/展开时间线|Show timeline/.test(x.textContent));t?.click();return true;})()`); await sleep(500);
await main.ev(`(()=>{if(!document.querySelector('.inspector')){const b=[...document.querySelectorAll('button')].find(x=>x.title&&/检查器/.test(x.title));b?.click();}return true;})()`); await sleep(500);
await main.ev(`(()=>{const tabs=[...document.querySelectorAll('.inspector-tabs button')];const b=tabs.find(t=>/工程|Project|プロジェクト/.test(t.textContent))||tabs[1];b?.click();return true;})()`); await sleep(500);
await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='编辑构图…');b?.scrollIntoView({block:'center'});b?.click();return !!b;})()`); await sleep(1200);
const montageTarget = await sleepPage((t)=>t.type==='page' && t.url.includes('montage=1'));
if(!montageTarget){ console.log(JSON.stringify({error:'no montage window',problems:main.problems})); process.exit(0); }
const win = await connect(montageTarget); await sleep(800);
const out = {};
out.title = await win.ev(`document.title`);
out.regions = await win.ev(`document.querySelectorAll('.montage-region-row').length`);
out.images = await win.ev(`document.querySelectorAll('.montage-canvas image').length`);
out.presets = await win.ev(`[...document.querySelectorAll('.montage-presets button')].map(b=>b.textContent)`);
out.radialClick = await win.ev(`(()=>{const b=[...document.querySelectorAll('.montage-presets button')].find(x=>x.textContent.trim()==='中心放射');b?.click();return !!b;})()`); await sleep(700);
out.radialRegions = await win.ev(`document.querySelectorAll('[data-region]').length`);
out.radialCanvas = await win.ev(`(()=>{const c=document.querySelector('.montage-preview-canvas');if(!c)return null;const x=c.getContext('2d');const p=(fx,fy)=>[...x.getImageData(Math.floor(c.width*fx),Math.floor(c.height*fy),1,1).data];return {top:p(.5,.12),right:p(.88,.5),bottom:p(.5,.88),left:p(.12,.5)};})()`);
await win.send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/montage-window-radial.png'),Buffer.from(r.data,'base64')));
out.lines = await win.ev(`document.querySelectorAll('.montage-canvas line').length`);
out.preview = await win.ev(`(()=>{const d=document.querySelector('.montage-region-img');return d?{html:d.outerHTML,bg:getComputedStyle(d).backgroundImage,clip:getComputedStyle(d).clipPath,w:d.clientWidth,h:d.clientHeight,thumb:d.dataset.thumb}:null;})()`);
out.clips = await win.ev(`payloadClips`).catch(()=>null);
await win.send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/montage-window.png'),Buffer.from(r.data,'base64')));
// 切对角 X
await win.ev(`(()=>{const b=[...document.querySelectorAll('.montage-presets button')].find(x=>x.textContent.trim()==='对角 X');b?.click();return !!b;})()`); await sleep(600);
out.crossRegions = await win.ev(`document.querySelectorAll('.montage-region-row').length`);
out.crossPolygons = await win.ev(`document.querySelectorAll('.montage-canvas > polygon[data-region]').length`);
await win.send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/montage-window-x.png'),Buffer.from(r.data,'base64')));
// 应用
await win.ev(`(()=>{const b=[...document.querySelectorAll('.montage-head-actions button')].find(x=>x.textContent.includes('应用'));b?.click();return !!b;})()`);
await sleep(1200);
// 主窗口画面四块采样（对角 X：上下左右）
out.mainPixels = await main.ev(`(()=>{const c=[...document.querySelectorAll('.viewport-cell canvas')].find(x=>x.clientWidth>300);if(!c)return null;const g=c.getContext('2d');const w=c.width,h=c.height;const px=(x,y)=>Array.from(g.getImageData(Math.round(w*x),Math.round(h*y),1,1).data);return {top:px(.5,.25),right:px(.75,.5),bottom:px(.5,.75),left:px(.25,.5)};})()`);
out.after = await main.ev(`(()=>{const b=[...document.querySelectorAll('body *')].find(x=>x.textContent==='自由分割');return b?b.textContent:null;})()`);
out.session = JSON.parse(readFileSync(join(cacheDir,'session.json'),'utf8')).project.montage;

// PIP 模式：重开窗口，底图红、PIP 蓝，拖动小窗后应用
await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='编辑构图…');b?.click();return !!b;})()`);
const pipTarget = await sleepPage((t)=>t.type==='page' && t.url.includes('montage=1'));
const pw = await connect(pipTarget); await sleep(700);
await pw.ev(`(()=>{const b=[...document.querySelectorAll('.montage-modes button')].find(x=>x.textContent.trim()==='画中画');b?.click();return !!b;})()`); await sleep(400);
await pw.ev(`(()=>{const sels=[...document.querySelectorAll('.montage-left select')];const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;set.call(sels[0],'c0');sels[0].dispatchEvent(new Event('change',{bubbles:true}));set.call(sels[1],'c2');sels[1].dispatchEvent(new Event('change',{bubbles:true}));return sels.length;})()`); await sleep(400);
const pr = await pw.ev(`(()=>{const d=document.querySelector('.montage-pip');const r=d.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
const cx = pr.x + pr.w/2, cy = pr.y + pr.h/2;
await pw.send('Input.dispatchMouseEvent',{type:'mousePressed',x:cx,y:cy,button:'left',clickCount:1});
await pw.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:cx+70,y:cy+40,button:'left'});
await pw.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:cx+70,y:cy+40,button:'left',clickCount:1}); await sleep(300);
await pw.send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/montage-window-pip.png'),Buffer.from(r.data,'base64')));
out.pipRectBefore = pr;
out.pipRectAfter = await pw.ev(`(()=>{const d=document.querySelector('.montage-pip');const r=d.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
await pw.ev(`(()=>{const b=[...document.querySelectorAll('.montage-head-actions button')].find(x=>x.textContent.includes('应用'));b?.click();return !!b;})()`); await sleep(1000);
out.pipPixels = await main.ev(`(()=>{const c=[...document.querySelectorAll('.viewport-cell canvas')].find(x=>x.clientWidth>300);if(!c)return null;const g=c.getContext('2d');const w=c.width,h=c.height;const px=(x,y)=>Array.from(g.getImageData(Math.round(w*x),Math.round(h*y),1,1).data);return {corner:px(.1,.9),pip:px(.86,.86)};})()`);
out.pipSession = JSON.parse(readFileSync(join(cacheDir,'session.json'),'utf8')).project.montage;
out.pipProblems = [...main.problems, ...pw.problems];
out.problems = [...main.problems, ...win.problems];
await main.send('Page.captureScreenshot',{format:'png'}).then(r=>writeFileSync(join(ROOT,'demo/tools/out/montage-applied.png'),Buffer.from(r.data,'base64')));
console.log(JSON.stringify(out,null,2)); win.ws.close(); main.ws.close(); try{process.kill(-child.pid);}catch{}
setTimeout(()=>process.exit(0),600);
