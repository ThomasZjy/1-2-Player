import { writeFileSync } from 'node:fs'; import { spawn } from 'node:child_process';
const R='D:/dsh-bin/playbacktool', P=9427, sleep=ms=>new Promise(r=>setTimeout(r,ms));
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const c=spawn(R+'/dist/1-2-Player/1-2-Player.exe',['--no-sandbox',`--remote-debugging-port=${P}`],{detached:true,stdio:'ignore',env}); c.unref();
let page; for(let i=0;i<50;i++){await sleep(500);try{page=(await(await fetch(`http://127.0.0.1:${P}/json/list`)).json()).find(t=>t.type==='page');if(page)break}catch{}}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let n=0; const map=new Map(); const logs=[]; ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&map.has(m.id)){map.get(m.id)(m.result);map.delete(m.id)}else if(m.method==='Runtime.exceptionThrown')logs.push(m.params.exceptionDetails?.text)});
const send=(method,params={})=>new Promise(r=>{const id=++n;map.set(id,r);ws.send(JSON.stringify({id,method,params}))});
const ev=async e=>(await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true})).result?.value;
await send('Runtime.enable'); await sleep(3500);
const clicked=await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='导出');if(!b)return false;b.click();return true})()`);
await sleep(700);
const opts=await ev(`[...document.querySelectorAll('.export-modal select')][0]?[...document.querySelectorAll('.export-modal select')][0].options.length:0`);
const labels=await ev(`[...document.querySelectorAll('.export-modal select')].length?[...document.querySelectorAll('.export-modal select')[0].options].map(o=>o.textContent):[]`);
const shot=await send('Page.captureScreenshot',{format:'png'}); writeFileSync(R+'/demo/tools/out/export-mp4.png',Buffer.from(shot.data,'base64'));
console.log(JSON.stringify({clicked,labels,logs:logs.slice(0,3)})); process.exit(0);
