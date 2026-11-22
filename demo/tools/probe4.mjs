const PORT=9340, sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const list=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page=list.find(t=>t.type==='page');
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map();
ws.addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const ev=async(x)=>{const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const clickAt=async(x,y,modifiers=0)=>{await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1,modifiers});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1,modifiers});};
await send('Runtime.enable');
// select C106 clip
const c=await ev(`(()=>{const el=[...document.querySelectorAll('.timeline-clip')].find(e=>e.textContent.includes('C106'));if(!el)return null;el.scrollIntoView({block:'nearest'});const b=el.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})()`);
console.log('clip',c); if(c) await clickAt(c.x,c.y);
await sleep(300);
// inspector clip tab
const tab=await ev(`(()=>{const el=[...document.querySelectorAll('.inspector-tabs button')].find(e=>e.textContent.trim()==='片段');const b=el.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};})()`);
await clickAt(tab.x,tab.y); await sleep(400);
console.log('rows',await ev(`document.querySelectorAll('.hold-row').length`));
const info=await ev(`(()=>{const el=document.querySelectorAll('.hold-row')[0];if(!el)return null;const b=el.getBoundingClientRect();const top=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return {rect:{x:b.x,y:b.y,w:b.width,h:b.height},top:top?.className,topTag:top?.tagName,pe:getComputedStyle(el).pointerEvents};})()`);
console.log('row0',info);
if(info){await clickAt(info.rect.x+info.rect.w/2,info.rect.y+info.rect.h/2);await sleep(300);console.log('sel after row0',await ev(`[...document.querySelectorAll('.hold-row')].map(e=>e.className)`));}
if(info){await clickAt(info.rect.x+info.rect.w/2,info.rect.y+info.rect.h/2);await sleep(300);console.log('sel after row0b',await ev(`[...document.querySelectorAll('.hold-row')].map(e=>e.className)`));}
ws.close();process.exit(0);
