import fs from 'node:fs'; import path from 'node:path';
const files=[]; (function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name); if(e.isDirectory())w(p); else if(/\.tsx$/.test(e.name))files.push(p);}})('src-react');
let rep=[];
for(const f of files){let s=fs.readFileSync(f,'utf8'); const b=s; let n=0;
 s=s.replace(/\b(desc|hint|help|sub|note|unit|placeholder|title|aria-label|label|alt)="([^"]*[\u4e00-\u9fff][^"]*)"/g,(m,k,v)=>{n++;return `${k}={tx(${JSON.stringify(v)})}`;});
 if(s!==b){fs.writeFileSync(f,s);rep.push([f,n]);}
}
console.log(JSON.stringify(rep,null,1));
