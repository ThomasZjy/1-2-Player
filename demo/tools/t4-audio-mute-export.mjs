import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const root='D:/dsh-bin/playbacktool';
const userData=path.join(root,'demo/tools/out/t4-audio-userdata');
const outPath=path.join(root,'demo/tools/out/t4-audio-mute.mov');
fs.rmSync(outPath,{force:true});
const env={...process.env,PT_USER_DATA:userData}; delete env.ELECTRON_RUN_AS_NODE;
const app=spawn(path.join(root,'runtime/playbacktool.exe'),['--no-sandbox','--remote-debugging-port=9464',`--user-data-dir=${userData}`],{cwd:root,env,stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let page; for(let i=0;i<60;i++){try{const l=await fetch('http://127.0.0.1:9464/json/list').then(r=>r.json());page=l.find(t=>t.type==='page');if(page)break}catch{}await sleep(250)}
if(!page) throw new Error('no page');
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0; const pending=new Map(); const problems=[];
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')problems.push(m.params.exceptionDetails?.exception?.description||'')});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value};
const out={};
await send('Runtime.enable'); await send('Page.enable'); await send('Page.reload'); await sleep(2200);
await ev("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='恢复')?.click()"); await sleep(1200);
await ev("[...document.querySelectorAll('button')].find(x=>/^(导出|Export|書き出し)$/.test(x.textContent.trim())&&!x.closest('.settings-modal'))?.click()"); await sleep(800);
out.setPath=await ev(`(()=>{const inp=[...document.querySelectorAll('.export-modal input')].find(i=>/\\.mov/.test(i.placeholder));if(!inp)return false;const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(inp,${JSON.stringify(outPath)});inp.dispatchEvent(new Event('input',{bubbles:true}));return true})()`); await sleep(300);
await ev("(()=>{const b=[...document.querySelectorAll('.export-modal .primary-btn')].find(x=>/开始导出|Start export|書き出し開始/.test(x.textContent));b?.click();return true})()");
for(let i=0;i<80;i++){await sleep(500);out.done=await ev("(()=>{const s=document.querySelector('.success-line');const e=document.querySelector('.error-line');return {success:s?s.textContent:null,error:e?e.textContent:null}})()");if(out.done&&(out.done.success||out.done.error))break}
out.file=fs.existsSync(outPath)?fs.statSync(outPath).size:null; out.problems=problems;
console.log(JSON.stringify(out,null,2)); ws.close(); app.kill(); await sleep(300);
