const { spawn, execSync } = require('child_process');
const fs = require('fs'); const net = require('net'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT='D:/dsh-bin/playbacktool'; const USER=ROOT+'/demo/tools/out/beta35-userdata'; const PORT=9760;
fs.rmSync(USER,{recursive:true,force:true}); fs.mkdirSync(USER+'/session-cache',{recursive:true});
fs.writeFileSync(USER+'/settings.json', JSON.stringify({maya:{enabled:true,bidirectional:true,bridgePort:17950}},null,2));
const env={...process.env,PT_USER_DATA:USER}; delete env.ELECTRON_RUN_AS_NODE;
spawn(ROOT+'/runtime/playbacktool.exe',['--no-sandbox',`--remote-debugging-port=${PORT}`],{detached:true,stdio:'ignore',env}).unref();
(async()=>{
  let page;
  for(let i=0;i<80;i++){try{const l=await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();page=l.find(t=>t.type==='page');if(page)break;}catch{}await sleep(250);}
  const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}};
  await new Promise(r=>ws.onopen=r);
  const send=(method,params={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
  const ev=async x=>(await send('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true})).result?.result?.value;
  await send('Runtime.enable'); await sleep(2500);
  const out={};
  out.topbar = await ev(`[...document.querySelectorAll('.topbar .top-actions button')].map(b=>b.textContent.trim())`);
  out.transport = await ev(`[...document.querySelectorAll('.transport button')].map(b=>b.textContent.trim())`);
  out.timelineBefore = await ev(`!!document.querySelector('.timeline-pane')`);
  out.timelineClick = await ev(`(()=>{const b=[...document.querySelectorAll('.transport button')].find(x=>x.textContent.trim()==='时');if(!b)return false;b.click();return true})()`);
  await sleep(500); out.timelineAfter = await ev(`!!document.querySelector('.timeline-pane')`);
  out.inspectorBefore = await ev(`!!document.querySelector('.inspector')`);
  out.inspectorClick = await ev(`(()=>{const b=[...document.querySelectorAll('.transport button')].find(x=>x.textContent.trim()==='查');if(!b)return false;b.click();return true})()`);
  await sleep(500); out.inspectorAfter = await ev(`!!document.querySelector('.inspector')`);
  out.fbxBtn = await ev(`[...document.querySelectorAll('.view-controls button')].some(b=>b.textContent.trim()==='FBX')`);
  out.fbxClick1 = await ev(`(()=>{const b=[...document.querySelectorAll('.view-controls button')].find(x=>x.textContent.trim()==='FBX');b?.click();return localStorage.getItem('p12.fbxVisible')})()`);
  await sleep(300);
  out.fbxClick2 = await ev(`(()=>{const b=[...document.querySelectorAll('.view-controls button')].find(x=>x.textContent.trim()==='FBX');b?.click();return localStorage.getItem('p12.fbxVisible')})()`);
  // bridge
  const portFile=path.join(process.env.TEMP||process.env.TMP||'C:/Users/zhang/AppData/Local/Temp','playbacktool_bridgeport.txt');
  let bridgePort=0; for(let i=0;i<20;i++){try{bridgePort=Number(fs.readFileSync(portFile,'utf8').trim());if(bridgePort)break;}catch{}await sleep(300);}
  out.bridgePort=bridgePort;
  if(bridgePort){
    const first=net.connect(bridgePort,'127.0.0.1'); await new Promise((res,rej)=>{first.once('connect',res);first.once('error',rej);});
    let firstData=''; first.on('data',d=>firstData+=d.toString('utf8'));
    first.write(JSON.stringify({type:'hello',app:'maya'})+'\n');
    first.write(JSON.stringify({type:'frame',frame:42,playing:false})+'\n');
    await sleep(500);
    const second=net.connect(bridgePort,'127.0.0.1'); let secondData=''; second.on('data',d=>secondData+=d.toString('utf8'));
    await new Promise(r=>setTimeout(r,800));
    out.firstData=firstData.trim(); out.secondData=secondData.trim();
    out.firstAlive=!first.destroyed; out.secondClosed=second.destroyed;
    first.write(JSON.stringify({type:'ping'})+'\n'); await sleep(300); out.firstStill=!first.destroyed;
    first.destroy(); second.destroy();
  }
  const shot=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(ROOT+'/demo/tools/out/beta35.png',Buffer.from(shot.result.data,'base64'));
  console.log(JSON.stringify(out,null,2)); ws.close();
  try{execSync('taskkill /F /IM playbacktool.exe /T',{stdio:'ignore'})}catch{} process.exit(0);
})();
