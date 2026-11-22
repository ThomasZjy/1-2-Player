const PORT=9340, sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const list=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const ws=new WebSocket(list.find(t=>t.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map();
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
console.log(await ev(`(()=>{const el=document.querySelectorAll('.hold-row')[0];if(!el)return 'none';const chain=[];let p=el;while(p){const cs=getComputedStyle(p);if(cs.overflowY!=='visible')chain.push({cls:p.className,oy:cs.overflowY,st:p.scrollTop,sh:p.scrollHeight,ch:p.clientHeight});p=p.parentElement;}el.scrollIntoView({block:'center'});const b=el.getBoundingClientRect();return {innerH:innerHeight,rect:{y:b.y,h:b.height},chain};})()`));
ws.close();process.exit(0);
