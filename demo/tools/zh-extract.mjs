import fs from 'node:fs';
const files=[...fs.readdirSync('src-react/components').filter(f=>f.endsWith('.tsx')).map(f=>'src-react/components/'+f),'src-react/App.tsx','src-react/lib/i18n.ts'];
const i18n=fs.readFileSync('src-react/lib/i18n.ts','utf8');
const phrases=new Set([...i18n.matchAll(/^\s*'([^']+)':/gm)].map(m=>m[1]));
const found=new Map();
const add=(t,where)=>{t=t.trim().replace(/\s+/g,' ');if(!t||! /[\u4e00-\u9fff]/.test(t))return;if(/^(import|export|const|let|function|if|for|return|type|interface)/.test(t))return;found.set(t,(found.get(t)||new Set()).add(where));};
for(const f of files){const s=fs.readFileSync(f,'utf8');
  for(const m of s.matchAll(/>\s*([^<>{}\n]*[\u4e00-\u9fff][^<>{}\n]*?)\s*</g)) add(m[1],f);
  for(const m of s.matchAll(/(?:placeholder|title|aria-label|label|alt|value)="([^"]*[\u4e00-\u9fff][^"]*)"/g)) add(m[1],f);
}
const arr=[...found.keys()].filter(t=>!phrases.has(t));
console.log('ui-unique',arr.length);
console.log(JSON.stringify(arr));
