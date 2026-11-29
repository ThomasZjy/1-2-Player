import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const root = 'D:/dsh-bin/playbacktool';
const userData = path.join(root, 'demo/tools/out/t1b-layer-userdata');
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(path.join(userData, 'session-cache'), { recursive: true });

const source = { id:'src-v', type:'video', name:'sample', path:path.join(root,'testdata/sample.mp4'), url:'', proxyUrl:null, proxyPath:null, thumbUrl:null, thumbPath:null, duration:2, durationFrames:48, fps:24, width:640, height:360, alignment:'automatic' };
const base = { opacity:1, crop:{left:0,top:0,right:0,bottom:0}, transform:{scale:1,x:0,y:0,rotation:0}, disabled:false, blendMode:'normal', reverse:false, freezeFrame:false, keyframes:[] };
const bgLine = { tool:'line', color:'#38bdf8', width:10, points:[{x:0.08,y:0.85},{x:0.92,y:0.85}] };
const fgLine = { tool:'line', color:'#ff4d4f', width:10, points:[{x:0.18,y:0.18},{x:0.82,y:0.18}] };
const fg4Line = { tool:'line', color:'#4ade80', width:10, points:[{x:0.30,y:0.40},{x:0.70,y:0.40}] };
const annotations = [
  { id:'bg', ...bgLine, frame:0, duration:1, layer:'background', opacity:35 },
  { id:'fg0', ...fgLine, frame:0, duration:1, layer:'foreground', opacity:100 },
  { id:'fg4', ...fg4Line, frame:4, duration:1, layer:'foreground', opacity:100 },
];
const project = {
  version:1, name:'T1b 标注分层自测', fps:'24', fpsValue:24, width:640, height:360,
  crop:{left:0,top:0,right:0,bottom:0}, currentFrame:2, exportRange:null,
  viewportLayout:1, viewports:[null,null,null,null],
  viewportTransforms:[0,1,2,3].map(()=>({zoom:1,panX:0,panY:0})),
  sources:[source],
  tracks:[{ id:'video-1', type:'video', name:'视频 1', muted:false, volume:100,
    clips:[{ ...base, id:'clip-a', name:'A', type:'video', sourceId:'src-v', start:0, duration:48, inFrame:0, outFrame:47 }] }],
  sequences:[], markers:[], annotations, annotationView:{ onion:true, onionCount:2 },
  playQueue:[], queueEnabled:false,
};
fs.writeFileSync(path.join(userData, 'session-cache', 'session.json'), JSON.stringify({ version:1, savedAt:new Date().toISOString(), project }, null, 2));
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui:{ language:'zh-CN' } }));

const env = { ...process.env, PT_USER_DATA:userData };
delete env.ELECTRON_RUN_AS_NODE;
const app = spawn(path.join(root, 'runtime/playbacktool.exe'), ['--no-sandbox','--remote-debugging-port=9451',`--user-data-dir=${userData}`], { cwd:root, env, stdio:'ignore' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function targets() { try { return await fetch('http://127.0.0.1:9451/json/list').then((r)=>r.json()); } catch { return []; } }
async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve)=>ws.addEventListener('open',resolve,{once:true}));
  let id = 0; const pending = new Map(); const problems = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); }
    if (message.method === 'Runtime.exceptionThrown') problems.push(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') problems.push(message.params.args?.map((arg)=>arg.value || arg.description).join(' '));
  });
  const send = (method, params={}) => new Promise((resolve, reject) => {
    const callId = ++id; pending.set(callId, (message) => message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result));
    ws.send(JSON.stringify({ id:callId, method, params }));
  });
  const ev = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise:true, returnByValue:true, userGesture:true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails.exception?.description||result.exceptionDetails.text));
    return result.result?.value;
  };
  await send('Runtime.enable'); await send('Page.enable');
  return { send, ev, problems };
}
const shot = async (client, name) => {
  const { data } = await client.send('Page.captureScreenshot', { format:'png' });
  fs.writeFileSync(path.join(root, `demo/tools/out/${name}.png`), Buffer.from(data, 'base64'));
};

let target;
for (let i=0;i<50;i++) { target=(await targets()).find((item)=>item.type==='page'&&!item.url.includes('brush=1')); if(target) break; await sleep(200); }
if (!target) throw new Error('main target missing');
const main = await connect(target);
await main.send('Page.reload'); await sleep(1800);
await main.ev(`[...document.querySelectorAll('button')].find((b)=>b.textContent.trim()==='恢复')?.click()`); await sleep(1200);
await shot(main, 't1b-layer-frame2-onion');

const opened = await main.ev(`(()=>{const b=[...document.querySelectorAll('.view-controls button')].find((x)=>x.title?.includes('画线')||x.textContent.trim()==='画笔');b?.click();return !!b;})()`); await sleep(400);
const panel = await main.ev(`(()=>{const e=document.querySelector('.brush-toolbox');if(!e)return null;const r=e.getBoundingClientRect();return {w:r.width,h:r.height,labels:[...e.querySelectorAll('.brush-label')].map((x)=>x.textContent.trim()),layer:[...e.querySelectorAll('.brush-layer-seg button')].map((x)=>x.textContent.trim())};})()`);

const layerState = await main.ev(`(()=>{const e=document.querySelector('[data-brush-toolbox]');return {layer:e?.dataset.brushLayer,onion:e?.dataset.brushOnion,duration:e?.dataset.brushDuration,active:[...document.querySelectorAll('.brush-layer-seg button')].map(b=>[b.textContent,b.className])}})()`);
const toggledOff = await main.ev(`(()=>{const rows=[...document.querySelectorAll('.brush-toolbox .brush-row')];const row=rows.find((x)=>x.querySelector('.brush-label')?.textContent.includes('洋葱'));const b=row?.querySelector('button');if(!b)return false;b.click();return true;})()`); await sleep(500);
await shot(main, 't1b-layer-frame2-no-onion');
const onionState = await main.ev(`(()=>{const e=document.querySelector('[data-brush-toolbox]');return {layer:e?.dataset.brushLayer,onion:e?.dataset.brushOnion}})()`);
const storedOff = await main.ev(`JSON.parse(window.localStorage.getItem('p12.brushState')||'{}')`);

const clickedBackground=await main.ev(`(()=>{const b=[...document.querySelectorAll('.brush-layer-seg button')].find((x)=>x.textContent.trim()==='背景');b?.click();return !!b;})()`); await sleep(350);
const afterBackgroundState=await main.ev(`(()=>{const e=document.querySelector('[data-brush-toolbox]');return {layer:e?.dataset.brushLayer,active:[...document.querySelectorAll('.brush-layer-seg button')].map(b=>[b.textContent,b.className])}})()`);
const setBackgroundOpacity = await main.ev(`(()=>{const rows=[...document.querySelectorAll('.brush-toolbox .brush-row')];const row=rows.find((x)=>x.querySelector('.brush-label')?.textContent.includes('不透明'));const input=row?.querySelector('input[type=range]');if(!input)return false;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,'40');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`); await sleep(350);

let canvas; try { canvas = await main.ev(`(()=>{const c=document.querySelector('.viewport-cell.main canvas');const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};})()`); } catch (error) { console.log('PROBLEMS', JSON.stringify(main.problems)); throw error; }
const mouse = (type, x, y) => main.send('Input.dispatchMouseEvent', { type, x, y, button:'left', buttons:type==='mousePressed'?1:0, clickCount:1 });
await mouse('mousePressed', canvas.x-100, canvas.y+90);
for (let i=1;i<=6;i++) await mouse('mouseMoved', canvas.x-100+200*i/6, canvas.y+90);
await mouse('mouseReleased', canvas.x+100, canvas.y+90);
await sleep(1200);
await shot(main, 't1b-layer-bg-drawn');
const sessionAfterDraw = JSON.parse(fs.readFileSync(path.join(userData, 'session-cache', 'session.json'), 'utf8'));
const last = sessionAfterDraw.project?.annotations?.at(-1);

const beforeUndo = sessionAfterDraw.project?.annotations?.length || 0;
const undoClipped = await main.ev(`(()=>{const b=[...document.querySelectorAll('.brush-toolbox button')].find((x)=>x.textContent.trim()==='撤销');if(!b)return false;b.click();return true;})()`); await sleep(1200);
const sessionAfterUndo = JSON.parse(fs.readFileSync(path.join(userData, 'session-cache', 'session.json'), 'utf8'));

console.log(JSON.stringify({
  opened, panel, layerState, toggledOff, onionState, storedOff,
  clickedBackground, afterBackgroundState, setBackgroundOpacity, last,
  beforeUndo, undoClipped, afterUndo: sessionAfterUndo.project?.annotations?.length,
  problems: main.problems,
}, null, 2));
app.kill();
