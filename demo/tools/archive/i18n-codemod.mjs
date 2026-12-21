import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const files = [...fs.readdirSync('src-react/components').filter(f=>f.endsWith('.tsx')).map(f=>'src-react/components/'+f),'src-react/App.tsx'];
const ZH = /[\u4e00-\u9fff]/;
for (const file of files) {
  let text = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [];
  const hasTx = /const tx = translatePhrase/.test(text);
  const isComponent = file.includes('/components/') || file.endsWith('App.tsx');
  const inTxCall = (node) => {
    let p = node.parent;
    while (p) {
      if (ts.isCallExpression(p)) {
        const callee = p.expression.getText(sf);
        if (['tx','tr','t','translatePhrase'].includes(callee)) return true;
      }
      p = p.parent;
    }
    return false;
  };
  const walk = (node) => {
    if (ts.isJsxText(node)) {
      const raw = node.getText(sf);
      const t = raw.trim();
      if (t && ZH.test(t) && !inTxCall(node)) {
        const start = node.getStart(sf) + raw.indexOf(t);
        edits.push({ start, end: start + t.length, text: `{tx(${JSON.stringify(t)})}` });
      }
    } else if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && ZH.test(node.initializer.text)) {
      edits.push({ start: node.initializer.getStart(sf), end: node.initializer.getEnd(), text: `{tx(${JSON.stringify(node.initializer.text)})}` });
    } else if (ts.isStringLiteral(node) && ZH.test(node.text) && !inTxCall(node)) {
      // 只处理位于 JSX 表达式里的字符串字面量（三元/数组/逻辑表达式）
      let p = node.parent, inJsx = false;
      while (p) { if (ts.isJsxExpression(p)) { inJsx = true; break; } if (ts.isJsxElement(p)||ts.isJsxFragment(p)||ts.isSourceFile(p)) break; p = p.parent; }
      const withinJsxExpr = (() => { let q=node.parent; while(q){ if(ts.isJsxExpression(q)) return true; if(ts.isJsxAttribute(q)) return false; q=q.parent; } return false; })();
      const isImportOrType = /import|require/.test(node.parent?.getText(sf)?.slice(0,30) || '');
      if (withinJsxExpr && !isImportOrType) edits.push({ start: node.getStart(sf), end: node.getEnd(), text: `tx(${JSON.stringify(node.text)})` });
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  edits.sort((a,b)=>b.start-a.start);
  for (const e of edits) text = text.slice(0,e.start) + e.text + text.slice(e.end);
  if (!hasTx && isComponent && edits.length) {
    const imp = file.includes('/components/') ? "import { translatePhrase } from '../lib/i18n';\n" : "import { translatePhrase } from './lib/i18n';\n";
    // 放在最后一条 import 之后
    const lastImport = [...text.matchAll(/^import .*;$/gm)].pop();
    const at = lastImport ? lastImport.index + lastImport[0].length : 0;
    text = text.slice(0,at) + '\n' + imp + 'const tx = translatePhrase;' + text.slice(at);
  }
  fs.writeFileSync(file, text);
  console.log(file, edits.length);
}
