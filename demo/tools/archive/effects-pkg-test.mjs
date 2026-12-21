import { writeFileSync } from 'node:fs'; import { spawn } from 'node:child_process';
const R='D:/dsh-bin/playbacktool', P=9421, sleep=ms=>new Promise(r=>setTimeout(r,ms));
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const c=spawn(R+'/dist/1-2-Player/1-2-Player.exe',['--no-sandbox',`--remote-debugging-port=${P}`],{detached:true,stdio:'ignore',env}); c.unref();
let page; for(let i=0;i<40;i++){await sleep(400);try{page=(await(await fetch(`http://127.0.0.1:${P}/json/list`)).json()).find(t=>t.type==='page');if(page)break}catch{}}
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let n=0; const map=new Map(); const logs=[]; ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&map.has(m.id)){map.get(m.id)(m.result);map.delete(m.id)}else if(m.method==='Runtime.exceptionThrown')logs.push(m.params.exceptionDetails?.text)});
const send=(method,params={})=>new Promise(r=>{const id=++n;map.set(id,r);ws.send(JSON.stringify({id,method,params}))});
const ev=async e=>(await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true})).result?.value;
await send('Runtime.enable'); await sleep(2200);
const clicked=await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='效果库');if(!b)return false;b.click();return true})()`);
await sleep(600);
const state=await ev(`(()=>({modal:!!document.querySelector('.effects-library'),cards:document.querySelectorAll('.effect-card').length,title:document.querySelector('.effects-library')?.textContent?.slice(0,80)}))()`);
const shot=await send('Page.captureScreenshot',{format:'png'}); writeFileSync(R+'/demo/tools/out/effects-library.png',Buffer.from(shot.data,'base64'));
console.log(JSON.stringify({clicked,state,logs})); process.exit(0);
