import fs from 'node:fs';
const files=[...fs.readdirSync('src-react/components').filter(f=>f.endsWith('.tsx')).map(f=>'src-react/components/'+f),'src-react/App.tsx'];
const i18n=fs.readFileSync('src-react/lib/i18n.ts','utf8');
const phrases=new Set([...i18n.matchAll(/^  '([^']+)':/gm)].map(m=>m[1]));
const ui=new Set(), calls=new Set();
for(const f of files){const s=fs.readFileSync(f,'utf8');
 for(const m of s.matchAll(/>\s*([^<>{}\n]*[\u4e00-\u9fff][^<>{}\n]*?)\s*</g)) ui.add(m[1].trim());
 for(const m of s.matchAll(/(?:placeholder|title|aria-label|label|alt|value)="([^"]*[\u4e00-\u9fff][^"]*)"/g)) ui.add(m[1].trim());
 for(const m of s.matchAll(/(?:tx|tr|t|translatePhrase)\(\s*'([^']*[\u4e00-\u9fff][^']*)'/g)) calls.add(m[1]);
}
const missUi=[...ui].filter(t=>t&&!phrases.has(t));
const missCalls=[...calls].filter(t=>!phrases.has(t));
console.log('missUi',missUi.length,'missCalls',missCalls.length);
console.log('CALLS:'+JSON.stringify(missCalls));
