import {spawn} from 'node:child_process';import fs from 'node:fs';import path from 'node:path';
const ROOT='D:/dsh-bin/playbacktool',PORT=9452,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(path.join(ROOT,'dist/1-2-Player/1-2-Player.exe'),['--no-sandbox',`--remote-debugging-port=${PORT}`],{detached:true,stdio:'ignore',env});child.unref();
async function list(){try{return await fetch(`http://127.0.0.1:${PORT}/json/list`).then(r=>r.json());}catch{return[]}}
let mainTarget;for(let i=0;i<60;i++){mainTarget=(await list()).find(t=>t.type==='page'&&!t.url.includes('brush=1'));if(mainTarget)break;await sleep(400);}if(!mainTarget)throw new Error('no main page');
async function connect(t){const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});let id=0;const p=new Map();const errors=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&p.has(m.id)){p.get(m.id)(m);p.delete(m.id);}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails?.text);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(m.params.args.map(a=>a.value).join(' '));});const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;p.set(i,m=>m.error?rej(new Error(JSON.stringify(m.error))):res(m.result));ws.send(JSON.stringify({id:i,method,params}));});const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result?.value;};await send('Runtime.enable');return{send,ev,errors};}
const main=await connect(mainTarget);await sleep(800);
const version=await main.ev(`document.querySelector('.topbar, header')?.innerText?.slice(0,80)||''`);
await main.ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='恢复')?.click()`);await sleep(900);
const paintOpen=await main.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.title?.includes('画笔')||x.textContent.trim()==='画笔');if(!b)return false;b.click();return true;})()`);await sleep(400);
const box=await main.ev(`!!document.querySelector('.brush-toolbox')`);
const detach=await main.ev(`(()=>{const b=[...document.querySelectorAll('.brush-toolbox button')].find(x=>x.textContent.trim()==='独立');if(!b)return false;b.click();return true;})()`);await sleep(800);
let bt;for(let i=0;i<20;i++){bt=(await list()).find(t=>t.url.includes('brush=1'));if(bt)break;await sleep(200);}
let os={};if(bt){const b=await connect(bt);await sleep(400);os=await b.ev(`(()=>({w:innerWidth,h:innerHeight,root:!!document.querySelector('.brush-os-window'),tools:document.querySelectorAll('.brush-os-tools button').length}))()`);const {data}=await b.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(ROOT,'demo/tools/out/beta41-os.png'),Buffer.from(data,'base64'));}
const hidden=await main.ev(`!document.querySelector('.brush-toolbox')`);
if(bt){const b=await connect(bt);await b.ev(`window.close()`);}
await sleep(700);
const restored=await main.ev(`!!document.querySelector('.brush-toolbox')`);
const {data}=await main.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(ROOT,'demo/tools/out/beta41-packaged.png'),Buffer.from(data,'base64'));
console.log(JSON.stringify({version,paintOpen,box,detach,os,hidden,restored,errors:main.errors},null,2));
