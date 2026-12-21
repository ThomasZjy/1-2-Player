import fs from 'node:fs';
const files=[...fs.readdirSync('src-react/components').filter(f=>f.endsWith('.tsx')).map(f=>'src-react/components/'+f),'src-react/App.tsx'];
const ZH=/[\u4e00-\u9fff]/;
for(const file of files){
  let s=fs.readFileSync(file,'utf8'); let n=0;
  // JSX 文本节点
  s=s.replace(/(?<![=>])>([^<>{}\n]*[\u4e00-\u9fff][^<>{}\n]*?)</g,(m,inner)=>{
    const t=inner.trim(); if(!t) return m;
    const lead=inner.slice(0,inner.indexOf(t)), tail=inner.slice(inner.indexOf(t)+t.length);
    if(t.startsWith('tx(')) return m;
    n++; return `>${lead}{tx(${JSON.stringify(t)})}${tail}<`;
  });
  // 常见属性
  s=s.replace(/\b(placeholder|title|aria-label|alt|label)="([^"]*[\u4e00-\u9fff][^"]*)"/g,(m,attr,val)=>{n++;return `${attr}={tx(${JSON.stringify(val)})}`;});
  const hasTx=/const tx = translatePhrase/.test(s);
  if(!hasTx && n){
    const imp=file.includes('/components/')?"import { translatePhrase } from '../lib/i18n';\n":"import { translatePhrase } from './lib/i18n';\n";
    const imports=[...s.matchAll(/^import .*;$/gm)];
    const at=imports.length?imports[imports.length-1].index+imports[imports.length-1][0].length:0;
    s=s.slice(0,at)+'\n'+imp+'const tx = translatePhrase;'+s.slice(at);
  }
  fs.writeFileSync(file,s); console.log(file,n);
}
