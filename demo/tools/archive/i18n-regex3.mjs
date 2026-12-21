import fs from 'node:fs'; import path from 'node:path';
const files=[]; (function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name); if(e.isDirectory())w(p); else if(/\.tsx$/.test(e.name))files.push(p);}})('src-react');
const cn=/[\u4e00-\u9fff]/; let rep=[];
for(const f of files){let s=fs.readFileSync(f,'utf8'); const b=s; let n=0;
  s=s.replace(/>([^<>{}]*[\u4e00-\u9fff][^<>{}]*)</g,(m,text)=>{ if(/^\s*$/.test(text))return m; const lead=text.match(/^\s*/)[0], trail=text.match(/\s*$/)[0]; const core=text.trim(); if(!core)return m; n++; return `>${lead}{tx(${JSON.stringify(core)})}${trail}<`; });
  if(s!==b){fs.writeFileSync(f,s); rep.push([f,n]);}
}
console.log(JSON.stringify(rep,null,1));
