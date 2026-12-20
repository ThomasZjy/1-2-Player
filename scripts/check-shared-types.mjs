#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
/** P4-3 S1：shared 声明一致性门禁（只读；纯 Node 标准库 + 已安装 tsc 命令）。 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFromRepo = createRequire(path.join(REPO_ROOT, 'package.json'));
const VALUE_EXPORT =
  /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)/;
const TYPE_ONLY_EXPORT = /^export\s+(?:declare\s+)?(?:interface|type)\s+[A-Za-z_$][\w$]*/;
const CONTRACT_REL = 'tests/types/shared-contracts.ts';
const TSCONFIG_REL = 'tests/types/tsconfig.json';
const REQUIRED_INCLUDE = ['./shared-contracts.ts', '../../shared/**/*.d.ts'];
/** strict 家族选项：显式设为 false 会放宽契约检查（不允许）。 */
const STRICT_FAMILY = [
  'noImplicitAny',
  'strictNullChecks',
  'strictFunctionTypes',
  'strictBindCallApply',
  'strictPropertyInitialization',
  'noImplicitThis',
  'useUnknownInCatchVariables',
  'alwaysStrict',
];
/** 禁止用 @ts-nocheck / @ts-ignore 抑制声明或契约中的类型错误（@ts-expect-error 负向契约允许）。 */
const TS_SUPPRESSION = /@ts-(?:nocheck|ignore)\b/;

function parseArgs(argv) {
  let root = REPO_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') {
      if (!argv[i + 1]) throw new Error('--root 需要一个目录参数');
      root = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log('用法：node scripts/check-shared-types.mjs [--root <仓库根目录>]');
      process.exit(0);
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return { root };
}

/** 在声明行里找顶层逗号（逗号在 () [] {} <> 内不算）；用于发现 `export const A: X, B: Y` 这类一行多声明。 */
function hasTopLevelCommaAfter(line, startIndex) {
  let depth = 0;
  for (let i = startIndex; i < line.length; i += 1) {
    const ch = line[i];
    // 箭头类型 `=>` 的 `>` 不是闭合泛型角括号（S9）；跳过它，避免把 `(cb: () => void, x: number)` 误判为顶层逗号。
    if (ch === '=' && line[i + 1] === '>') {
      i += 1;
      continue;
    }
    if ('([{<'.includes(ch)) depth += 1;
    else if (')]}>'.includes(ch)) depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) return true;
  }
  return false;
}

/** 只认顶层行首显式具名声明；缩进 export、一行多声明、declare module/namespace 等一律报错，不静默跳过。 */
function scanDeclaredExports(text) {
  const withoutBlockComments = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const valueNames = [];
  const unsupported = [];
  for (const rawLine of withoutBlockComments.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) continue;
    const startsWithExport = /^export(?:\s|$)/.test(trimmed);
    if (/^\s/.test(line) && startsWithExport) {
      unsupported.push(`缩进 export：${trimmed.slice(0, 100)}`);
      continue;
    }
    if (/^(?:declare\s+)?(?:module|namespace)\b/.test(trimmed) || /^export\s+as\s+namespace\b/.test(trimmed)) {
      unsupported.push(`declare module/namespace：${trimmed.slice(0, 100)}`);
      continue;
    }
    if (!startsWithExport) continue;
    if ((trimmed.match(/(?:^|;)\s*export\b/g) || []).length > 1) {
      unsupported.push(`一行多个 export：${trimmed.slice(0, 100)}`);
      continue;
    }
    const valueMatch = VALUE_EXPORT.exec(trimmed);
    if (valueMatch) {
      valueNames.push(valueMatch[1]);
      if (hasTopLevelCommaAfter(trimmed, valueMatch[0].length)) {
        unsupported.push(`一行多声明：${trimmed.slice(0, 100)}`);
      }
      continue;
    }
    if (TYPE_ONLY_EXPORT.test(trimmed)) continue;
    unsupported.push(`不支持的 export 写法：${trimmed.slice(0, 100)}`);
  }
  return { valueNames, unsupported };
}

function normalizeFile(filePath) {
  return path.resolve(filePath).replace(/\\/g, '/').toLowerCase();
}

function runTsc(tscBin, tsconfigPath, root, extraArgs) {
  return spawnSync(process.execPath, [tscBin, '-p', tsconfigPath, ...extraArgs], {
    cwd: root,
    encoding: 'utf8',
  });
}

function main() {
  let root;
  try {
    ({ root } = parseArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(`SHARED_TYPES_FAIL ${error.message}`);
    return 2;
  }
  const sharedDir = path.join(root, 'shared');
  if (!fs.existsSync(sharedDir)) {
    console.error(`SHARED_TYPES_FAIL 找不到 shared 目录：${sharedDir}`);
    return 2;
  }
  const errors = [];
  const sharedNames = fs.readdirSync(sharedDir);
  const jsNames = sharedNames.filter((name) => name.endsWith('.js')).sort();
  const dtsNames = sharedNames.filter((name) => name.endsWith('.d.ts')).sort();
  const jsSet = new Set(jsNames.map((name) => name.slice(0, -3)));
  const dtsSet = new Set(dtsNames.map((name) => name.slice(0, -5)));
  for (const base of [...jsSet].sort()) {
    if (!dtsSet.has(base)) {
      errors.push(`shared/${base}.js 缺少同名声明 shared/${base}.d.ts（新增 shared 模块必须同时提供 .d.ts）`);
    }
  }
  for (const base of [...dtsSet].sort()) {
    if (!jsSet.has(base)) {
      errors.push(`shared/${base}.d.ts 没有对应运行时 shared/${base}.js（删除孤儿声明或补回实现）`);
    }
  }
  const paired = [...jsSet].filter((base) => dtsSet.has(base)).sort();
  let exportCount = 0;
  for (const base of paired) {
    const dtsPath = path.join(sharedDir, `${base}.d.ts`);
    const jsPath = path.join(sharedDir, `${base}.js`);
    const dtsText = fs.readFileSync(dtsPath, 'utf8');
    if (TS_SUPPRESSION.test(dtsText)) {
      errors.push(`shared/${base}.d.ts 含 @ts-nocheck/@ts-ignore 抑制注释（不允许借此绕过声明检查）`);
    }
    const { valueNames, unsupported } = scanDeclaredExports(dtsText);
    if (unsupported.length > 0) {
      errors.push(
        `shared/${base}.d.ts 使用了不支持的导出写法（${unsupported.join(' | ')}）；请改为顶层行首、单行单声明的显式具名导出（见 ADR-0008）`,
      );
    }
    let runtimeKeys;
    try {
      runtimeKeys = Object.keys(requireFromRepo(jsPath)).sort();
    } catch (error) {
      errors.push(`shared/${base}.js 无法在 Node 中加载，无法核对运行时导出：${error.message}`);
      continue;
    }
    const declaredSorted = [...new Set(valueNames)].sort();
    const missingInDts = runtimeKeys.filter((name) => !declaredSorted.includes(name));
    const extraInDts = declaredSorted.filter((name) => !runtimeKeys.includes(name));
    if (missingInDts.length > 0 || extraInDts.length > 0) {
      const parts = [];
      if (missingInDts.length > 0) parts.push(`.d.ts 漏声明 [${missingInDts.join(', ')}]`);
      if (extraInDts.length > 0) parts.push(`.d.ts 多声明 [${extraInDts.join(', ')}]`);
      errors.push(`shared/${base} 的具名值导出不一致：${parts.join('；')}（.d.ts 必须与 module.exports 完全一致）`);
      continue;
    }
    exportCount += declaredSorted.length;
  }

  const tsconfigPath = path.join(root, 'tests', 'types', 'tsconfig.json');
  const contractPath = path.join(root, 'tests', 'types', 'shared-contracts.ts');
  let config = null;
  if (!fs.existsSync(tsconfigPath)) {
    errors.push(`找不到类型契约配置：${TSCONFIG_REL}`);
  } else {
    try {
      config = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8'));
    } catch (error) {
      errors.push(`${TSCONFIG_REL} 不是合法 JSON：${error.message}`);
    }
  }
  if (!fs.existsSync(contractPath)) errors.push(`找不到类型契约文件：${CONTRACT_REL}`);
  else if (TS_SUPPRESSION.test(fs.readFileSync(contractPath, 'utf8'))) {
    errors.push(
      `${CONTRACT_REL} 含 @ts-nocheck/@ts-ignore 抑制注释（不允许借此绕过契约检查；负向契约请用 @ts-expect-error）`,
    );
  }
  if (config) {
    const co = config.compilerOptions || {};
    if (config.extends !== undefined)
      errors.push(`${TSCONFIG_REL} 不允许 extends（必须显式写明全部严格选项；若确需改配置先修订 ADR-0008）`);
    if (config.files !== undefined)
      errors.push(`${TSCONFIG_REL} 不允许 files（契约/声明覆盖由 include + --listFilesOnly 证明）`);
    if (config.references !== undefined) errors.push(`${TSCONFIG_REL} 不允许 references`);
    if (co.strict !== true) errors.push(`${TSCONFIG_REL} 必须显式 strict: true（当前 ${JSON.stringify(co.strict)}）`);
    if (co.noCheck === true) errors.push(`${TSCONFIG_REL} 不允许 noCheck: true（会跳过类型检查）`);
    for (const key of STRICT_FAMILY) {
      if (co[key] === false) errors.push(`${TSCONFIG_REL} 不允许显式放宽 ${key}: false（strict 家族）`);
    }
    if (co.skipLibCheck !== false) {
      errors.push(`${TSCONFIG_REL} 必须显式 skipLibCheck: false（当前 ${JSON.stringify(co.skipLibCheck)}）`);
    }
    if (co.noEmit !== true) errors.push(`${TSCONFIG_REL} 必须显式 noEmit: true（当前 ${JSON.stringify(co.noEmit)}）`);
    const include = Array.isArray(config.include) ? config.include : [];
    for (const required of REQUIRED_INCLUDE) {
      if (!include.includes(required)) errors.push(`${TSCONFIG_REL} 的 include 缺少 ${JSON.stringify(required)}`);
    }
  }

  if (errors.length > 0) {
    console.error(`SHARED_TYPES_FAIL errors=${errors.length}`);
    for (const error of errors) console.error(`- ${error}`);
    return 1;
  }

  const tscBin = path.join(path.dirname(requireFromRepo.resolve('typescript/package.json')), 'bin', 'tsc');
  const list = runTsc(tscBin, tsconfigPath, root, ['--listFilesOnly']);
  if (list.status !== 0) {
    console.error(`SHARED_TYPES_FAIL 无法列出类型契约程序文件（tsc 退出码 ${list.status ?? 'null'}）`);
    process.stderr.write(list.stdout || '');
    process.stderr.write(list.stderr || '');
    return 1;
  }
  const programFiles = new Set(
    (list.stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => normalizeFile(path.resolve(path.dirname(tsconfigPath), line))),
  );
  const missingFromProgram = [...dtsNames.map((name) => `shared/${name}`), CONTRACT_REL].filter(
    (rel) => !programFiles.has(normalizeFile(path.join(root, rel))),
  );
  if (missingFromProgram.length > 0) {
    console.error(
      'SHARED_TYPES_FAIL 类型契约程序未覆盖以下必需文件（检查 tests/types/tsconfig.json 的 include / tsc 是否真正加载）：',
    );
    for (const rel of missingFromProgram) console.error(`- ${rel}`);
    return 1;
  }
  const tsc = runTsc(tscBin, tsconfigPath, root, ['--noEmit']);
  if (tsc.status !== 0) {
    console.error(`SHARED_TYPES_FAIL 类型契约检查失败（tsc 退出码 ${tsc.status ?? 'null'}）`);
    process.stderr.write(tsc.stdout || '');
    process.stderr.write(tsc.stderr || '');
    return 1;
  }
  console.log(
    `SHARED_TYPES_OK modules=${paired.length} declarations=${dtsNames.length} valueExports=${exportCount} tsc=0 program=ok`,
  );
  return 0;
}

process.exit(main());
