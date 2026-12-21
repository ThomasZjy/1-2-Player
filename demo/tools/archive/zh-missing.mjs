import fs from 'node:fs';
const files=[...fs.readdirSync('src-react/components').filter(f=>f.endsWith('.tsx')).map(f=>'src-react/components/'+f),'src-react/App.tsx'];
const i18n=fs.readFileSync('src-react/lib/i18n.ts','utf8');
const phrases=new Set([...i18n.matchAll(/^  '([^']+)':/gm)].map(m=>m[1]));
const calls=new Set();
for(const f of files){const s=fs.readFileSync(f,'utf8');for(const m of s.matchAll(/(?:tx|tr|t|translatePhrase)\(\s*"([^"]*[\u4e00-\u9fff][^"]*)"/g)) calls.add(m[1]);}
const miss=[...calls].filter(t=>!phrases.has(t));
console.log('missing',miss.length);console.log(JSON.stringify(miss,null,0));
