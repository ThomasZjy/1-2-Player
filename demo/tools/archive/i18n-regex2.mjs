import fs from 'node:fs';
import path from 'node:path';
const root = 'src-react';
const files = [];
(function walk(d){ for (const e of fs.readdirSync(d,{withFileTypes:true})) { const p=path.join(d,e.name); if(e.isDirectory()) walk(p); else if(/\.(tsx|ts)$/.test(e.name)) files.push(p); } })(root);
const cn=/[\u4e00-\u9fff]/;
let report=[];
for (const f of files) {
  let s=fs.readFileSync(f,'utf8'); const before=s; let n=0;
  s=s.replace(/\{'([^'\\\n]*[\u4e00-\u9fff][^'\\\n]*)'\}/g,(m,t)=>{n++;return `{tx('${t}')}`;});
  s=s.replace(/\{"([^"\\\n]*[\u4e00-\u9fff][^"\\\n]*)"\}/g,(m,t)=>{n++;return `{tx("${t}")}`;});
  s=s.replace(/\{`([^`]*)`\}/g,(m,t)=>{ if(!cn.test(t)||t.startsWith('tx(')||t.includes('${tx(')) return m; n++; return `{tx(\`${t}\`)}`; });
  if(s!==before){ fs.writeFileSync(f,s); report.push([f,n]); }
}
console.log(JSON.stringify(report,null,1));
