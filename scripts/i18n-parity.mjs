#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
/**
 * D2 新旧行为对照审计：S5-1 i18n 拆分（ADR-0013 §7 D2）。
 * - 旧实现：git show <base>:src-react/lib/i18n.ts（默认 6ed0e65；须命中基线 blob）
 * - 新实现：当前 src-react/lib/i18n.ts + src-react/lib/i18n/*.ts 复制到 staging 副本后按场景独立子进程加载
 * - 仅本机 Node 24（type-strip）运行；不进入 verify/CI。
 * 退出码：0=PASS；1=对照/审计失败；2=环境或基线预检失败。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const OUT_DIR = path.join(ROOT, 'demo', 'tools', 'out');
const PARITY_DIR = path.join(OUT_DIR, 'p4s5-parity');
const RESULT_PATH = path.join(OUT_DIR, 'p4s5-parity-result.json');
const LOG_PATH = path.join(OUT_DIR, 'p4s5-parity.log');
const EXPECTED_BLOB = '3f411d54c5ef30076953659bf0ad1f482213e28b';
const EXPECTED_LINES = 1397;
const EXPECTED_BYTES = 87082;
const DEFAULT_BASE = '6ed0e65';
const LOCALE_KEY = 'p12.locale';
const MARKER = '__I18N_PARITY_RESULT__';
const LOCALES = ['zh-CN', 'en-US', 'ja-JP'];

const ARGS = process.argv.slice(2);
function argValue(flag) {
  const i = ARGS.indexOf(flag);
  return i >= 0 && i + 1 < ARGS.length ? ARGS[i + 1] : null;
}

// ---------------------------------------------------------------------------
// Worker：单个隔离场景。stdout 末行为 MARKER+JSON；mismatch>0 时退出码 1（非崩溃）。
// ---------------------------------------------------------------------------
function makeStub(initial) {
  const memory = new Map();
  if (initial !== null && initial !== undefined) memory.set(LOCALE_KEY, String(initial));
  const stub = {
    memory,
    writes: 0,
    writeLog: [],
    getStored() {
      return memory.has(LOCALE_KEY) ? memory.get(LOCALE_KEY) : null;
    },
  };
  stub.localStorage = {
    getItem(k) {
      return memory.has(k) ? memory.get(k) : null;
    },
    setItem(k, v) {
      memory.set(k, String(v));
      if (k === LOCALE_KEY) {
        stub.writes += 1;
        stub.writeLog.push(String(v));
      }
    },
    removeItem(k) {
      memory.delete(k);
    },
  };
  return stub;
}

async function runContent(oldMod, newMod, job) {
  const newDictMod = await import(pathToFileURL(job.newDictionaries).href);
  const newPhrasesMod = await import(pathToFileURL(job.newPhrases).href);
  const oldZh = oldMod.zh,
    oldEn = oldMod.en,
    oldJa = oldMod.ja;
  const oldPhrases = oldMod.phrases,
    oldDictionaries = oldMod.dictionaries;
  const newZh = newDictMod.zh,
    newEn = newDictMod.en,
    newJa = newDictMod.ja;
  const newPhrases = newPhrasesMod.phrases,
    newDictionaries = newDictMod.dictionaries;
  let mismatch = 0;
  const failures = [];
  function bump(cat, detail) {
    mismatch += 1;
    if (failures.length < 30) failures.push({ cat, detail: String(detail).slice(0, 260) });
  }
  const coverage = {
    zhKeys: 0,
    enKeys: 0,
    jaKeys: 0,
    dictionaryKeysTotal: 0,
    dictionaryValues: 0,
    tDictionaryKeys: 0,
    tDictionaryCells: 0,
    tVarCases: 0,
    tVarCells: 0,
    tUnknownCells: 0,
    jaFallbackChecks: 0,
    phraseKeys: 0,
    phraseZh: 0,
    phrasePairs: 0,
    prefixCells: 0,
    regexGroups: 0,
    regexMatchSamples: 0,
    regexMatchCells: 0,
    regexNonmatchCells: 0,
    countCases: 0,
    unknownTextCells: 0,
  };
  // --- A. 数据逐条深度相等（含键顺序/字符串值） ---
  if (
    !oldZh ||
    !oldEn ||
    !oldJa ||
    !oldPhrases ||
    !oldDictionaries ||
    !newZh ||
    !newEn ||
    !newJa ||
    !newPhrases ||
    !newDictionaries
  ) {
    bump('shape', '导出数据缺失');
    return { mismatch, failures, coverage };
  }
  const order = (o) => Object.keys(o).join('\u0000');
  for (const [name, a, b] of [
    ['zh', oldZh, newZh],
    ['en', oldEn, newEn],
    ['ja', oldJa, newJa],
  ]) {
    if (order(a) !== order(b)) bump('data-order', name + ' 键顺序不同');
    if (!isDeepStrictEqual(a, b)) bump('data', name + ' 深比较不等');
  }
  if (!isDeepStrictEqual(oldDictionaries, newDictionaries)) bump('data', 'dictionaries 深比较不等');
  if (order(oldDictionaries) !== order(newDictionaries)) bump('data-order', 'dictionaries 键顺序不同');
  if (order(oldPhrases) !== order(newPhrases)) bump('data-order', 'phrases 键顺序不同');
  if (!isDeepStrictEqual(oldPhrases, newPhrases)) bump('data', 'phrases 深比较不等');
  coverage.zhKeys = Object.keys(newZh).length;
  coverage.enKeys = Object.keys(newEn).length;
  coverage.jaKeys = Object.keys(newJa).length;
  coverage.dictionaryKeysTotal = coverage.tDictionaryKeys * LOCALES.length;
  coverage.dictionaryValues = coverage.zhKeys + coverage.enKeys + coverage.jaKeys;
  for (const [name, a, b] of [
    ['zh', oldZh, newZh],
    ['en', oldEn, newEn],
    ['ja', oldJa, newJa],
  ]) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (a[k] !== b[k]) bump('data-value', name + ':' + k);
    }
  }
  const oldPk = Object.keys(oldPhrases);
  const newPk = Object.keys(newPhrases);
  coverage.phraseKeys = newPk.length;
  if (oldPk.length !== newPk.length) bump('data', 'phrases 条数 ' + oldPk.length + ' vs ' + newPk.length);
  for (const k of new Set([...oldPk, ...newPk])) {
    const a = oldPhrases[k],
      b = newPhrases[k];
    if (!a || !b || a.en !== b.en || a.ja !== b.ja) bump('data-value', 'phrases:' + k);
  }
  // --- B. t：全部字典 key × 3 locale（无 vars / 有 vars）+ ja 缺失回退 + 未知 key + 合成 vars ---
  const dictKeys = Object.keys(oldZh);
  coverage.tDictionaryKeys = dictKeys.length;
  for (const locale of LOCALES) {
    oldMod.setLocale(locale);
    newMod.setLocale(locale);
    if (oldMod.getLocale() !== locale || newMod.getLocale() !== locale) bump('t-locale', locale);
    for (const k of dictKeys) {
      for (const vars of [undefined, { name: 'X', value: 'V', n: '0' }]) {
        coverage.tDictionaryCells += 1;
        const a = oldMod.t(k, vars),
          b = newMod.t(k, vars);
        if (a !== b) bump('t', locale + ':' + k + (vars ? ':vars' : ':plain'));
      }
    }
    // ja 缺失键回退到 zh（旧实现同样回退）
    if (locale === 'ja-JP') {
      coverage.jaFallbackChecks += 1;
      if (Object.prototype.hasOwnProperty.call(newJa, 'inspector.markers'))
        bump('ja-fallback', 'ja 不应含 inspector.markers');
      const expected = newZh['inspector.markers'];
      const a = oldMod.t('inspector.markers'),
        b = newMod.t('inspector.markers');
      if (a !== expected || b !== expected || a !== b) bump('ja-fallback', JSON.stringify({ a, b, expected }));
    }
    // 未知 key（无 placeholder）：无 vars / 有 vars 均原样返回，旧新一致
    for (const k of ['unknown.key', '完全不存在的键']) {
      for (const vars of [undefined, { name: 'X' }]) {
        coverage.tUnknownCells += 1;
        const a = oldMod.t(k, vars),
          b = newMod.t(k, vars);
        if (a !== k || b !== k || a !== b) bump('t-unknown', locale + ':' + k + (vars ? ':vars' : ':plain'));
      }
    }
    // 合成 vars 用例（真实语料无 placeholder；旧/新都应命中替换分支并得到明确期望）
    const varCases = [
      ['Hi {name}', undefined, 'Hi {name}'],
      ['Hi {name}', { name: 'Ann' }, 'Hi Ann'],
      ['{a}|{b}|{a}', { a: 1 }, '1||1'],
      ['{n}', { n: 0 }, '0'],
      ['{x}-{y}', { x: 'A' }, 'A-'],
    ];
    for (const [k, vars, expected] of varCases) {
      coverage.tVarCases += 1;
      coverage.tVarCells += 1;
      const a = oldMod.t(k, vars),
        b = newMod.t(k, vars);
      if (a !== expected) bump('t-vars-old', locale + ':' + k + ' got ' + JSON.stringify(a));
      if (b !== expected) bump('t-vars', locale + ':' + k + ' got ' + JSON.stringify(b));
      if (a !== b) bump('t-vars-parity', locale + ':' + k);
    }
  }
  coverage.dictionaryKeysTotal = coverage.tDictionaryKeys * LOCALES.length;
  // --- C. translatePhrase 全分支 ---
  const prefixes = [
    '已导入视频：',
    '已导入音频：',
    '已导入单张图片：',
    '已加入轨道：',
    '已分离音频并加入音频轨：',
    '正在读取视频…',
    '正在读取音频…',
    '正在读取图片…',
    '正在扫描序列…',
  ];
  const suffix = '项目A（第2段）';
  const regexGroups = [
    { match: ['第 3 / 8 帧', '第 1 / 12 帧'], nonmatch: '第 帧' },
    { match: ['第 1 帧', '第 12 帧'], nonmatch: '第 帧' },
    { match: ['1 个片段 · 1 帧', '2 个片段 · 5 帧'], nonmatch: '1 个片段 · 帧' },
    { match: ['1 个片段 · 2 条轨', '2 个片段 · 3 条轨'], nonmatch: '1 个片段 · 条轨' },
    { match: ['缩放 1.5×', '缩放 2×'], nonmatch: '缩放 ×' },
    { match: ['1 条轨', '2 条轨'], nonmatch: '条轨' },
    { match: ['输出 1920×1080', '输出 320×180'], nonmatch: '输出 1920' },
    { match: ['共 1 帧', '共 24 帧'], nonmatch: '共 帧' },
    { match: ['已选 1 / 3 张', '已选 3 / 8 张'], nonmatch: '已选 1 张' },
    { match: ['1 张 · 640×360', '5 张 · 640×360'], nonmatch: '张 · 640' },
    { match: ['1 个图层组', '2 个图层组'], nonmatch: '个图层组' },
    { match: ['1 到 8', '3 到 12'], nonmatch: '到 8' },
    { match: ['倒1', '倒3'], nonmatch: '倒' },
    { match: ['1 帧', '2 帧'], nonmatch: '帧' },
    { match: ['格子 1', '格子 3'], nonmatch: '格子' },
    { match: ['自动 · 均衡', '自动 · x'], nonmatch: '自动 · ' },
    { match: ['视频 1', '视频 2'], nonmatch: '视频' },
    { match: ['音频 1', '音频 2'], nonmatch: '音频' },
  ];
  regexGroups.forEach((g, i) => {
    g.nonmatch = '无匹配样例#' + i;
  });
  coverage.regexGroups = regexGroups.length;
  for (const g of regexGroups) coverage.regexMatchSamples += g.match.length;
  const countSample = '已导入 12 个视频';
  const unknownTexts = ['这是一段不存在的文案', '已导入 12 个视频!'];
  for (const locale of LOCALES) {
    oldMod.setLocale(locale);
    newMod.setLocale(locale);
    // zh 对所有输入原样返回
    if (locale === 'zh-CN') {
      for (const k of oldPk) {
        coverage.phraseZh += 1;
        const a = oldMod.translatePhrase(k),
          b = newMod.translatePhrase(k);
        if (a !== k || b !== k) bump('tp-zh-phrase', k);
      }
    } else {
      // 全 632 条 phrases × en/ja
      for (const k of oldPk) {
        coverage.phrasePairs += 1;
        const a = oldMod.translatePhrase(k),
          b = newMod.translatePhrase(k);
        if (a !== b) bump('tp-phrase', locale + ':' + k + ' old=' + a + ' new=' + b);
      }
    }
    // 9 前缀 × 3 locale
    for (const p of prefixes) {
      coverage.prefixCells += 1;
      const input = p + suffix;
      const a = oldMod.translatePhrase(input),
        b = newMod.translatePhrase(input);
      if (a !== b) bump('tp-prefix', locale + ':' + p);
      if (locale === 'zh-CN' && (a !== input || b !== input)) bump('tp-prefix-zh', p);
      if (locale !== 'zh-CN' && (a === input || b === input)) bump('tp-prefix-miss', locale + ':' + p);
    }
    // 18 正则 × 每组 2 匹配样本 + 1 不匹配样本 × 3 locale
    for (const [gi, g] of regexGroups.entries()) {
      for (const s of g.match) {
        coverage.regexMatchCells += 1;
        const a = oldMod.translatePhrase(s),
          b = newMod.translatePhrase(s);
        if (a !== b) bump('tp-regex', locale + '#' + gi + ':' + s + ' old=' + a + ' new=' + b);
        if (locale === 'zh-CN' && (a !== s || b !== s)) bump('tp-regex-zh', '#' + gi + ':' + s);
        if (locale !== 'zh-CN' && (a === s || b === s)) bump('tp-regex-miss', locale + '#' + gi + ':' + s);
      }
      coverage.regexNonmatchCells += 1;
      if (oldMod.translatePhrase(g.nonmatch) !== g.nonmatch || newMod.translatePhrase(g.nonmatch) !== g.nonmatch)
        bump('tp-regex-nonmatch', locale + '#' + gi + ':' + g.nonmatch);
    }
    // count 特例 1 样本 × 3 locale
    coverage.countCases += 1;
    {
      const a = oldMod.translatePhrase(countSample),
        b = newMod.translatePhrase(countSample);
      if (a !== b) bump('tp-count', locale + ' old=' + a + ' new=' + b);
      if (locale === 'zh-CN' && a !== countSample) bump('tp-count-zh', locale);
      if (locale !== 'zh-CN' && (a === countSample || b === countSample)) bump('tp-count-miss', locale);
    }
    // 未知文本 × 2 × 3 locale：原样返回
    for (const s of unknownTexts) {
      coverage.unknownTextCells += 1;
      const a = oldMod.translatePhrase(s),
        b = newMod.translatePhrase(s);
      if (a !== s || b !== s || a !== b) bump('tp-unknown', locale + ':' + s);
    }
  }
  return { mismatch, failures, coverage };
}

function runTraceFor(mod, stub, actions) {
  globalThis.window.localStorage = stub.localStorage;
  const listeners = [];
  const notifications = [];
  const steps = [];
  const snap = () => ({
    locale: mod.getLocale(),
    stored: stub.getStored(),
    writes: stub.writes,
    t: mod.t('app.subtitle'),
    tp: mod.translatePhrase('审片'),
  });
  steps.push({ action: 'init', ...snap() });
  for (const a of actions) {
    const from = notifications.length;
    if (a.kind === 'sub') {
      const entry = { slot: a.slot, fn: null, off: null };
      entry.fn = () => {
        notifications.push({
          slot: a.slot,
          order: notifications.length,
          locale: mod.getLocale(),
          stored: stub.getStored(),
          writes: stub.writes,
          t: mod.t('app.subtitle'),
          tp: mod.translatePhrase('审片'),
        });
      };
      entry.off = mod.subscribe(entry.fn);
      listeners.push(entry);
      steps.push({ action: 'sub', slot: a.slot, active: listeners.map((l) => l.slot), ...snap(), notifications: [] });
    } else if (a.kind === 'unsub') {
      const i = listeners.findIndex((l) => l.slot === a.slot);
      if (i >= 0) {
        const [entry] = listeners.splice(i, 1);
        entry.off();
      }
      steps.push({
        action: 'unsub',
        slot: a.slot,
        active: listeners.map((l) => l.slot),
        ...snap(),
        notifications: notifications.slice(from),
      });
    } else if (a.kind === 'set') {
      if (a.undefinedArg) mod.setLocale(undefined);
      else mod.setLocale(a.value);
      steps.push({
        action: 'set',
        value: a.undefinedArg ? 'undefined' : a.value,
        ...snap(),
        notifications: notifications.slice(from),
      });
    } else if (a.kind === 'get') {
      const value = mod.getLocale();
      steps.push({ action: 'get', value, ...snap(), notifications: notifications.slice(from) });
    } else {
      throw new Error('unknown action ' + JSON.stringify(a));
    }
  }
  return {
    trace: steps,
    final: snap(),
    notificationCount: notifications.length,
    writes: stub.writes,
    writeLog: stub.writeLog,
  };
}

async function runTrace(oldMod, newMod, job, stubOld, stubNew) {
  const oldRun = runTraceFor(oldMod, stubOld, job.actions);
  const newRun = runTraceFor(newMod, stubNew, job.actions);
  const equal = isDeepStrictEqual(oldRun, newRun);
  const failures = [];
  if (!equal) {
    failures.push({
      cat: 'trace',
      detail:
        'old/new trace 不同（writes=' +
        oldRun.writes +
        '/' +
        newRun.writes +
        ', notifications=' +
        oldRun.notificationCount +
        '/' +
        newRun.notificationCount +
        '）',
    });
  }
  return { mismatch: equal ? 0 : 1, failures, old: oldRun, new: newRun };
}

async function runWorker() {
  const jobPath = ARGS[1];
  const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
  const oldUrl = pathToFileURL(job.oldEntry).href;
  const newUrl = pathToFileURL(job.newEntry).href;
  if (oldUrl === newUrl) throw new Error('旧/新入口 URL 相同：' + oldUrl);
  let payload;
  if (job.mode === 'trace') {
    const stubOld = makeStub(job.initial);
    globalThis.window = { localStorage: stubOld.localStorage };
    const oldMod = await import(oldUrl);
    const stubNew = makeStub(job.initial);
    globalThis.window = { localStorage: stubNew.localStorage };
    const newMod = await import(newUrl);
    payload = await runTrace(oldMod, newMod, job, stubOld, stubNew);
  } else {
    const stub = makeStub(job.initial === undefined ? null : job.initial);
    globalThis.window = { localStorage: stub.localStorage };
    const oldMod = await import(oldUrl);
    const newMod = await import(newUrl);
    payload = await runContent(oldMod, newMod, job);
  }
  const out = { mode: job.mode, label: job.label, importUrls: { old: oldUrl, new: newUrl }, ...payload };
  process.stdout.write('\n' + MARKER + JSON.stringify(out) + '\n');
  process.exitCode = payload.mismatch > 0 ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Parent / orchestrator
// ---------------------------------------------------------------------------
const SOURCE_FILES = ['i18n.ts', 'i18n/locale.ts', 'i18n/dictionaries.ts', 'i18n/phrases.ts', 'i18n/engine.ts'];
function readSources() {
  const out = {};
  for (const rel of SOURCE_FILES) out[rel] = fs.readFileSync(path.join(ROOT, 'src-react', 'lib', rel), 'utf8');
  return out;
}
function mustReplace(text, from, to, label) {
  if (!text.includes(from)) throw new Error('staging 改写未命中：' + label + ' :: ' + from);
  return text.replace(from, to);
}
function stageOld(dir, baseText) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'i18n.ts'),
    baseText + '\nexport { zh, en, ja, dictionaries, phrases, subscribe };\n',
  );
}
function stageNew(dir, sources, mutate) {
  fs.mkdirSync(path.join(dir, 'i18n'), { recursive: true });
  let barrel = mustReplace(sources['i18n.ts'], "'./i18n/engine'", "'./i18n/engine.ts'", 'barrel engine');
  barrel = mustReplace(barrel, "'./i18n/locale'", "'./i18n/locale.ts'", 'barrel locale');
  barrel += "\nexport { subscribe } from './i18n/engine.ts';\n";
  let dict = mustReplace(
    sources['i18n/dictionaries.ts'],
    "from './locale'",
    "from './locale.ts'",
    'dictionaries locale',
  );
  dict += '\nexport { en, ja };\n';
  const phrases = sources['i18n/phrases.ts'];
  let engine = mustReplace(
    sources['i18n/engine.ts'],
    "from './dictionaries'",
    "from './dictionaries.ts'",
    'engine dictionaries',
  );
  engine = mustReplace(engine, "from './locale'", "from './locale.ts'", 'engine locale');
  engine = mustReplace(engine, "from './phrases'", "from './phrases.ts'", 'engine phrases');
  engine += '\nexport { subscribe };\n';
  let p = phrases,
    e = engine,
    d = dict;
  if (mutate === 'translation')
    p = mustReplace(
      p,
      "审片: { en: 'Review', ja: 'レビュー' },",
      "审片: { en: 'ReviewX', ja: 'レビュー' },",
      'break translation',
    );
  if (mutate === 'ja')
    p = mustReplace(p, "串播: { en: 'Queue', ja: 'キュー' },", "串播: { en: 'Queue', ja: '' },", 'break ja');
  if (mutate === 'rule')
    e = mustReplace(
      e,
      "['已导入视频：', 'Imported video: ', '動画を読み込みました：']",
      "['已导入视频X：', 'Imported video: ', '動画を読み込みました：']",
      'break rule',
    );
  fs.writeFileSync(path.join(dir, 'i18n.ts'), barrel);
  fs.writeFileSync(path.join(dir, 'i18n', 'locale.ts'), sources['i18n/locale.ts']);
  fs.writeFileSync(path.join(dir, 'i18n', 'dictionaries.ts'), d);
  fs.writeFileSync(path.join(dir, 'i18n', 'phrases.ts'), p);
  fs.writeFileSync(path.join(dir, 'i18n', 'engine.ts'), e);
}

const MAIN_ACTIONS = [
  { kind: 'sub', slot: 0 },
  { kind: 'sub', slot: 1 },
  { kind: 'get' },
  { kind: 'set', value: 'en-US' },
  { kind: 'set', value: 'en-US' },
  { kind: 'sub', slot: 2 },
  { kind: 'set', value: 'ja-JP' },
  { kind: 'unsub', slot: 1 },
  { kind: 'set', value: 'zh-CN' },
  { kind: 'set', value: 'zh-CN' },
  { kind: 'set', value: 'fr' },
  { kind: 'set', value: 'en-US' },
  { kind: 'set', value: 'fr' },
  { kind: 'set', value: undefined, undefinedArg: true },
  { kind: 'set', value: 'JA-JP' },
  { kind: 'set', value: 'ja-JP' },
  { kind: 'unsub', slot: 0 },
  { kind: 'unsub', slot: 2 },
  { kind: 'set', value: 'en-US' },
  { kind: 'get' },
];

const TRACE_SCENARIOS = [
  { label: 'trace-null', initial: null, expected: 'zh-CN' },
  { label: 'trace-en-US', initial: 'en-US', expected: 'en-US' },
  { label: 'trace-ja-JP', initial: 'ja-JP', expected: 'ja-JP' },
  { label: 'trace-fr', initial: 'fr', expected: 'zh-CN' },
  { label: 'trace-empty', initial: '', expected: 'zh-CN' },
  { label: 'trace-EN-US', initial: 'EN-US', expected: 'zh-CN' },
];

// 期望覆盖计数量（D2-F）：由脚本动态计算后与预期比较。
const EXPECTED_COVERAGE = {
  zhKeys: 77,
  enKeys: 77,
  jaKeys: 76,
  dictionaryKeysTotal: 231,
  dictionaryValues: 230,
  tDictionaryKeys: 77,
  tDictionaryCells: 462,
  tVarCases: 15,
  tVarCells: 15,
  tUnknownCells: 12,
  jaFallbackChecks: 1,
  phraseKeys: 632,
  phraseZh: 632,
  phrasePairs: 1264,
  prefixCells: 27,
  regexGroups: 18,
  regexMatchSamples: 36,
  regexMatchCells: 108,
  regexNonmatchCells: 54,
  countCases: 3,
  unknownTextCells: 6,
};

function runWorkerJob(scnDir, label, job) {
  fs.mkdirSync(scnDir, { recursive: true });
  const jobPath = path.join(scnDir, 'job.json');
  fs.writeFileSync(jobPath, JSON.stringify({ label, ...job }));
  const proc = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', jobPath], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 180000,
    env: process.env,
  });
  let parsed = null;
  const line = (proc.stdout || '')
    .split('\n')
    .reverse()
    .find((l) => l.startsWith(MARKER));
  if (line) {
    try {
      parsed = JSON.parse(line.slice(MARKER.length));
    } catch {
      parsed = null;
    }
  }
  return {
    label,
    status: proc.status,
    signal: proc.signal,
    error: proc.error ? String(proc.error) : null,
    stderr: (proc.stderr || '').slice(-2000),
    result: parsed,
  };
}

function stageScenario(stageRoot, label, baseText, sources, mutate) {
  const dir = path.join(stageRoot, label);
  const oldDir = path.join(dir, 'old');
  const newDir = path.join(dir, 'new');
  stageOld(oldDir, baseText);
  stageNew(newDir, sources, mutate);
  return { oldDir, newDir };
}

function checkMainTrace(trace) {
  let checks = 0;
  const problems = [];
  const eq = (actual, expected, label) => {
    checks += 1;
    if (actual !== expected)
      problems.push(label + ': got ' + JSON.stringify(actual) + ' want ' + JSON.stringify(expected));
  };
  const jeq = (actual, expected, label) => {
    checks += 1;
    if (!isDeepStrictEqual(actual, expected))
      problems.push(label + ': got ' + JSON.stringify(actual) + ' want ' + JSON.stringify(expected));
  };
  const slots = (n) => n.notifications.map((x) => x.slot);
  const notifyCheck = (n, label) => {
    for (const x of n.notifications) {
      checks += 1;
      if (x.locale !== n.locale)
        problems.push(label + ' notification.locale ' + JSON.stringify({ got: x.locale, want: n.locale }));
      checks += 1;
      if (x.stored !== n.stored)
        problems.push(label + ' notification.stored ' + JSON.stringify({ got: x.stored, want: n.stored }));
      checks += 1;
      if (x.writes !== n.writes)
        problems.push(label + ' notification.writes ' + JSON.stringify({ got: x.writes, want: n.writes }));
      checks += 1;
      if (x.t !== n.t) problems.push(label + ' notification.t 与切换后状态不一致');
      checks += 1;
      if (x.tp !== n.tp) problems.push(label + ' notification.tp 与切换后状态不一致');
    }
    for (let i = 1; i < n.notifications.length; i += 1) {
      checks += 1;
      if (n.notifications[i].order !== n.notifications[i - 1].order + 1)
        problems.push(label + ' notification 顺序不连续');
    }
  };
  const orderCheck = (n, label) => {
    for (let i = 1; i < n.notifications.length; i += 1) {
      checks += 1;
      if (n.notifications[i - 1].slot >= n.notifications[i].slot) problems.push(label + ' listener 调用顺序非递增');
    }
  };
  if (!Array.isArray(trace) || trace.length !== 21) {
    problems.push('trace 长度应为 21（init+20 actions），实际 ' + (Array.isArray(trace) ? trace.length : typeof trace));
    return { checks, problems };
  }
  eq(trace[0].action, 'init', 's0.action');
  eq(trace[0].locale, 'zh-CN', 's0.locale');
  eq(trace[0].stored, null, 's0.stored');
  eq(trace[0].writes, 0, 's0.writes');
  // s1 sub0, s2 sub1, s3 get
  eq(trace[1].action, 'sub', 's1.action');
  jeq(trace[1].active, [0], 's1.active');
  eq(trace[2].action, 'sub', 's2.action');
  jeq(trace[2].active, [0, 1], 's2.active');
  eq(trace[3].action, 'get', 's3.action');
  eq(trace[3].value, 'zh-CN', 's3.value');
  eq(trace[3].writes, 0, 's3.writes');
  // s4 set en：写 1、两个 listener 各一次、看到新 locale 且 storage 已先写
  eq(trace[4].action, 'set', 's4.action');
  eq(trace[4].value, 'en-US', 's4.value');
  eq(trace[4].locale, 'en-US', 's4.locale');
  eq(trace[4].stored, 'en-US', 's4.stored');
  eq(trace[4].writes, 1, 's4.writes');
  eq(trace[4].notifications.length, 2, 's4.notifications.length');
  jeq(slots(trace[4]), [0, 1], 's4.slots');
  eq(trace[4].tp, 'Review', 's4.tp');
  notifyCheck(trace[4], 's4');
  orderCheck(trace[4], 's4');
  // s5 同值 en：0 写 0 通知
  eq(trace[5].action, 'set', 's5.action');
  eq(trace[5].locale, 'en-US', 's5.locale');
  eq(trace[5].writes, 1, 's5.writes');
  eq(trace[5].notifications.length, 0, 's5.notifications.length');
  // s6 sub2
  eq(trace[6].action, 'sub', 's6.action');
  jeq(trace[6].active, [0, 1, 2], 's6.active');
  // s7 set ja：写 2、三个 listener 各一次
  eq(trace[7].action, 'set', 's7.action');
  eq(trace[7].value, 'ja-JP', 's7.value');
  eq(trace[7].locale, 'ja-JP', 's7.locale');
  eq(trace[7].stored, 'ja-JP', 's7.stored');
  eq(trace[7].writes, 2, 's7.writes');
  eq(trace[7].notifications.length, 3, 's7.notifications.length');
  jeq(slots(trace[7]), [0, 1, 2], 's7.slots');
  eq(trace[7].tp, 'レビュー', 's7.tp');
  notifyCheck(trace[7], 's7');
  orderCheck(trace[7], 's7');
  // s8 unsub1
  eq(trace[8].action, 'unsub', 's8.action');
  jeq(trace[8].active, [0, 2], 's8.active');
  // s9 set zh：写 3、仅活动 listener [0,2] 各一次
  eq(trace[9].action, 'set', 's9.action');
  eq(trace[9].value, 'zh-CN', 's9.value');
  eq(trace[9].locale, 'zh-CN', 's9.locale');
  eq(trace[9].stored, 'zh-CN', 's9.stored');
  eq(trace[9].writes, 3, 's9.writes');
  eq(trace[9].notifications.length, 2, 's9.notifications.length');
  jeq(slots(trace[9]), [0, 2], 's9.slots');
  eq(trace[9].tp, '审片', 's9.tp');
  notifyCheck(trace[9], 's9');
  orderCheck(trace[9], 's9');
  // s10 同值 zh
  eq(trace[10].writes, 3, 's10.writes');
  eq(trace[10].notifications.length, 0, 's10.notifications.length');
  // s11 zh 下非法 fr：归一 zh 早退，0 写 0 通知
  eq(trace[11].action, 'set', 's11.action');
  eq(trace[11].value, 'fr', 's11.value');
  eq(trace[11].locale, 'zh-CN', 's11.locale');
  eq(trace[11].stored, 'zh-CN', 's11.stored');
  eq(trace[11].writes, 3, 's11.writes');
  eq(trace[11].notifications.length, 0, 's11.notifications.length');
  // s12 set en：写 4、通知 2
  eq(trace[12].action, 'set', 's12.action');
  eq(trace[12].locale, 'en-US', 's12.locale');
  eq(trace[12].stored, 'en-US', 's12.stored');
  eq(trace[12].writes, 4, 's12.writes');
  eq(trace[12].notifications.length, 2, 's12.notifications.length');
  jeq(slots(trace[12]), [0, 2], 's12.slots');
  notifyCheck(trace[12], 's12');
  // s13 en 下非法 fr → 归一 zh：写 1 次并通知 2
  eq(trace[13].action, 'set', 's13.action');
  eq(trace[13].value, 'fr', 's13.value');
  eq(trace[13].locale, 'zh-CN', 's13.locale');
  eq(trace[13].stored, 'zh-CN', 's13.stored');
  eq(trace[13].writes, 5, 's13.writes');
  eq(trace[13].notifications.length, 2, 's13.notifications.length');
  jeq(slots(trace[13]), [0, 2], 's13.slots');
  notifyCheck(trace[13], 's13');
  // s14 set undefined 从 zh：0 写 0 通知；s15 'JA-JP' 同
  eq(trace[14].value, 'undefined', 's14.value');
  eq(trace[14].locale, 'zh-CN', 's14.locale');
  eq(trace[14].writes, 5, 's14.writes');
  eq(trace[14].notifications.length, 0, 's14.notifications.length');
  eq(trace[15].value, 'JA-JP', 's15.value');
  eq(trace[15].locale, 'zh-CN', 's15.locale');
  eq(trace[15].writes, 5, 's15.writes');
  eq(trace[15].notifications.length, 0, 's15.notifications.length');
  // s16 set ja：写 6、通知 2
  eq(trace[16].action, 'set', 's16.action');
  eq(trace[16].locale, 'ja-JP', 's16.locale');
  eq(trace[16].stored, 'ja-JP', 's16.stored');
  eq(trace[16].writes, 6, 's16.writes');
  eq(trace[16].notifications.length, 2, 's16.notifications.length');
  jeq(slots(trace[16]), [0, 2], 's16.slots');
  notifyCheck(trace[16], 's16');
  // s17 unsub0, s18 unsub2
  eq(trace[17].action, 'unsub', 's17.action');
  jeq(trace[17].active, [2], 's17.active');
  eq(trace[18].action, 'unsub', 's18.action');
  jeq(trace[18].active, [], 's18.active');
  // s19 set en：写 7、无 listener → 0 通知
  eq(trace[19].action, 'set', 's19.action');
  eq(trace[19].locale, 'en-US', 's19.locale');
  eq(trace[19].stored, 'en-US', 's19.stored');
  eq(trace[19].writes, 7, 's19.writes');
  eq(trace[19].notifications.length, 0, 's19.notifications.length');
  // s20 get
  eq(trace[20].action, 'get', 's20.action');
  eq(trace[20].value, 'en-US', 's20.value');
  eq(trace[20].locale, 'en-US', 's20.locale');
  eq(trace[20].writes, 7, 's20.writes');
  return { checks, problems };
}

async function main() {
  const started = Date.now();
  const logLines = [];
  const log = (s) => {
    logLines.push(s);
    console.log(s);
  };
  const writeResult = (obj) => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const withMeta = {
      tool: 'i18n-parity',
      timestamp: new Date().toISOString(),
      durationMs: Date.now() - started,
      ...obj,
    };
    fs.writeFileSync(RESULT_PATH, JSON.stringify(withMeta, null, 2) + '\n');
    fs.writeFileSync(LOG_PATH, logLines.join('\n') + '\n');
    return withMeta;
  };
  // 0. Node type-strip fail-fast
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (!process.features || !process.features.typescript || nodeMajor < 24) {
    log(
      'I18N_PARITY_FAIL node=' +
        process.version +
        ' typescript=' +
        (process.features && process.features.typescript) +
        '：需 Node 24 的 type-strip（本机 v24.22.3 实测；CI Node 22 不跑 D2）',
    );
    writeResult({ status: 'PRECHECK_FAIL', reason: 'node-type-strip-unsupported', node: process.version });
    process.exitCode = 2;
    return;
  }
  // 1. D2-0 基线预检
  const base = argValue('--base') || DEFAULT_BASE;
  let resolvedBase = base,
    blob = '',
    baseBuf = null,
    baseText = '';
  try {
    resolvedBase = execFileSync('git', ['rev-parse', base + '^{commit}'], { cwd: ROOT, encoding: 'utf8' }).trim();
    blob = execFileSync('git', ['rev-parse', base + ':src-react/lib/i18n.ts'], { cwd: ROOT, encoding: 'utf8' }).trim();
    baseBuf = execFileSync('git', ['show', base + ':src-react/lib/i18n.ts'], {
      cwd: ROOT,
      maxBuffer: 32 * 1024 * 1024,
    });
    baseText = baseBuf.toString('utf8');
  } catch (err) {
    log('I18N_PARITY_PRECHECK_FAIL 无法读取 git 基线 ' + base + '：' + String(err));
    writeResult({ status: 'PRECHECK_FAIL', reason: 'git-show-failed', base, error: String(err) });
    process.exitCode = 2;
    return;
  }
  const baseLines = baseText.split('\n').length;
  const baseBytes = baseBuf.length;
  const precheckProblems = [];
  if (blob !== EXPECTED_BLOB) precheckProblems.push('blob 实际 ' + blob + '，期望 ' + EXPECTED_BLOB);
  if (baseLines !== EXPECTED_LINES)
    precheckProblems.push('行数（split 含末尾空行）实际 ' + baseLines + '，期望 ' + EXPECTED_LINES);
  if (baseBytes !== EXPECTED_BYTES) precheckProblems.push('字节数实际 ' + baseBytes + '，期望 ' + EXPECTED_BYTES);
  if (!baseText.includes('export function translatePhrase'))
    precheckProblems.push('缺少 export function translatePhrase（可能 base 是 S5-1 之后的桶）');
  if (baseLines <= 5) precheckProblems.push('base 仅 ' + baseLines + ' 行，疑似 2 行兼容桶');
  log(
    'D2-0 base=' +
      base +
      ' resolved=' +
      resolvedBase +
      ' blob=' +
      blob +
      ' lines=' +
      baseLines +
      ' bytes=' +
      baseBytes +
      ' node=' +
      process.version +
      ' typescript=' +
      process.features.typescript,
  );
  if (precheckProblems.length) {
    log('I18N_PARITY_PRECHECK_FAIL ' + precheckProblems.join('；'));
    writeResult({
      status: 'PRECHECK_FAIL',
      reason: 'base-guard',
      base,
      resolvedBase,
      blob,
      baseLines,
      baseBytes,
      node: process.version,
      problems: precheckProblems,
    });
    process.exitCode = 2;
    return;
  }
  const sources = readSources();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const stageRoot = path.join(PARITY_DIR, stamp);
  fs.mkdirSync(stageRoot, { recursive: true });
  // --- main content ---
  const mainStage = stageScenario(stageRoot, 'main', baseText, sources, null);
  const mainRun = runWorkerJob(path.join(stageRoot, 'main'), 'main', {
    mode: 'content',
    oldEntry: path.join(mainStage.oldDir, 'i18n.ts'),
    newEntry: path.join(mainStage.newDir, 'i18n.ts'),
    newDictionaries: path.join(mainStage.newDir, 'i18n', 'dictionaries.ts'),
    newPhrases: path.join(mainStage.newDir, 'i18n', 'phrases.ts'),
    initial: null,
  });
  const mainFailures = [];
  if (!mainRun.result) {
    mainFailures.push(
      'main worker 未产出结果（status=' +
        mainRun.status +
        ', signal=' +
        mainRun.signal +
        ', error=' +
        mainRun.error +
        '）' +
        mainRun.stderr,
    );
  } else {
    if (mainRun.status !== 0)
      mainFailures.push('main worker exit=' + mainRun.status + ' mismatch=' + mainRun.result.mismatch);
    if (mainRun.result.mismatch !== 0)
      mainFailures.push(
        'main mismatch=' + mainRun.result.mismatch + ' failures=' + JSON.stringify(mainRun.result.failures),
      );
    for (const x of mainRun.result.failures || []) mainFailures.push(x.cat + ': ' + x.detail);
  }
  // 覆盖计数动态断言
  const coverage = mainRun.result ? mainRun.result.coverage : null;
  const coverageProblems = [];
  if (!coverage) coverageProblems.push('无 coverage');
  else
    for (const [k, v] of Object.entries(EXPECTED_COVERAGE)) {
      if (coverage[k] !== v) coverageProblems.push(k + ' 实际 ' + coverage[k] + ' 期望 ' + v);
    }
  for (const p of coverageProblems) mainFailures.push('coverage: ' + p);
  // import URL 隔离断言
  if (mainRun.result) {
    const u = mainRun.result.importUrls;
    if (
      !u.old.includes('p4s5-parity') ||
      !u.new.includes('p4s5-parity') ||
      u.old === u.new ||
      !u.old.includes('/main/old/') ||
      !u.new.includes('/main/new/')
    )
      mainFailures.push('importUrls 隔离断言失败 ' + JSON.stringify(u));
  }
  const mainOk = mainFailures.length === 0;
  log(
    'D2 main ' +
      (mainOk ? 'PASS' : 'FAIL') +
      ' mismatch=' +
      (mainRun.result ? mainRun.result.mismatch : 'n/a') +
      ' coverage=' +
      (coverage ? JSON.stringify(coverage) : 'n/a'),
  );
  // --- D2-E 负向演练（3 类必改变断言输出的破坏）---
  const breakKinds = ['translation', 'ja', 'rule'];
  const breaks = [];
  for (const kind of breakKinds) {
    const label = 'break-' + kind;
    const st = stageScenario(stageRoot, label, baseText, sources, kind);
    const run = runWorkerJob(path.join(stageRoot, label), label, {
      mode: 'content',
      oldEntry: path.join(st.oldDir, 'i18n.ts'),
      newEntry: path.join(st.newDir, 'i18n.ts'),
      newDictionaries: path.join(st.newDir, 'i18n', 'dictionaries.ts'),
      newPhrases: path.join(st.newDir, 'i18n', 'phrases.ts'),
      initial: null,
    });
    const rec = {
      kind,
      status: run.status,
      signal: run.signal,
      mismatch: run.result ? run.result.mismatch : null,
      categories: run.result ? [...new Set((run.result.failures || []).map((f) => f.cat))] : [],
      failures: run.result ? (run.result.failures || []).slice(0, 3) : [],
      nonzeroExit: run.status === 1,
      ok: !!run.result && run.status === 1 && run.result.mismatch > 0,
    };
    breaks.push(rec);
    log(
      'D2-E break ' +
        kind +
        ' ' +
        (rec.ok ? 'OK' : 'FAIL') +
        ' exit=' +
        run.status +
        ' mismatch=' +
        rec.mismatch +
        ' categories=' +
        JSON.stringify(rec.categories),
    );
  }
  const breaksOk = breaks.every((b) => b.ok);
  // --- D2-D 状态轨迹 + listener 通知 ---
  const traceScenarios = [];
  let traceMismatch = 0;
  for (const scn of TRACE_SCENARIOS) {
    const st = stageScenario(stageRoot, scn.label, baseText, sources, null);
    const run = runWorkerJob(path.join(stageRoot, scn.label), scn.label, {
      mode: 'trace',
      oldEntry: path.join(st.oldDir, 'i18n.ts'),
      newEntry: path.join(st.newDir, 'i18n.ts'),
      initial: scn.initial,
      actions: MAIN_ACTIONS,
    });
    const problems = [];
    if (!run.result) problems.push('worker 未产出结果（status=' + run.status + '）' + run.stderr);
    else {
      if (run.result.mismatch !== 0) {
        traceMismatch += run.result.mismatch;
        problems.push('old/new trace 不一致 ' + JSON.stringify(run.result.failures));
      }
      if (run.status !== 0) problems.push('worker exit=' + run.status);
      if (!run.result.new || !run.result.new.trace || run.result.new.trace[0].locale !== scn.expected)
        problems.push(
          '初始 locale 期望 ' +
            scn.expected +
            ' 实际 ' +
            (run.result.new && run.result.new.trace && run.result.new.trace[0].locale),
        );
      if (run.result.new && run.result.new.trace && run.result.new.trace[0].writes !== 0)
        problems.push('初始化不应写 storage');
    }
    traceScenarios.push({
      label: scn.label,
      initial: scn.initial,
      expectedInitial: scn.expected,
      status: run.status,
      mismatch: run.result ? run.result.mismatch : null,
      checks: run.result && run.result.new ? run.result.new.notificationCount : null,
      failures: problems,
    });
  }
  // 重跑一次 null 场景以取 trace 详情（trace 结果未保存大对象；只读该 staging 的 worker 再运行太浪费；在循环内保存）
  // 上面的循环中已经把 trace 存在 run.result；改为下面读取：重新执行 null worker（同一 staging，独立子进程）
  const stNull = stageScenario(stageRoot, 'trace-maincheck', baseText, sources, null);
  const nullRun = runWorkerJob(path.join(stageRoot, 'trace-maincheck'), 'trace-maincheck', {
    mode: 'trace',
    oldEntry: path.join(stNull.oldDir, 'i18n.ts'),
    newEntry: path.join(stNull.newDir, 'i18n.ts'),
    initial: null,
    actions: MAIN_ACTIONS,
  });
  let mainTraceCheck = { checks: 0, problems: [] };
  let mainTraceVal = null;
  if (nullRun.result && nullRun.result.new) {
    mainTraceVal = nullRun.result.new;
    mainTraceCheck = checkMainTrace(nullRun.result.new.trace);
  } else mainTraceCheck.problems.push('main trace worker 未产出结果');
  let listenerAssertions = mainTraceCheck.checks;
  let traceOk =
    traceScenarios.every((s) => s.failures.length === 0) && traceMismatch === 0 && mainTraceCheck.problems.length === 0;
  log(
    'D2-D trace scenarios=' +
      traceScenarios.length +
      ' mainTraceChecks=' +
      mainTraceCheck.checks +
      ' notifications=' +
      (mainTraceVal ? mainTraceVal.notificationCount : 'n/a') +
      ' finalWrites=' +
      (mainTraceVal ? mainTraceVal.writes : 'n/a') +
      ' ' +
      (traceOk ? 'PASS' : 'FAIL ' + JSON.stringify(mainTraceCheck.problems.slice(0, 10))),
  );
  const ok = mainOk && breaksOk && traceOk;
  const summary = {
    mainOk,
    breaksOk,
    traceOk,
    mainMismatch: mainRun.result ? mainRun.result.mismatch : null,
    coverage,
    coverageProblems,
    breaks,
    traceScenarios,
    traceMismatch,
    listenerAssertions: mainTraceCheck.checks,
    traceProblems: mainTraceCheck.problems,
    mainTraceFinal: mainTraceVal
      ? {
          locale: mainTraceVal.final.locale,
          writes: mainTraceVal.final.writes,
          notificationCount: mainTraceVal.notificationCount,
          writeLog: mainTraceVal.writeLog,
        }
      : null,
    importUrls: mainRun.result ? mainRun.result.importUrls : null,
  };
  writeResult({
    status: ok ? 'PASS' : 'FAIL',
    base: { ref: base, resolved: resolvedBase, blob, lines: baseLines, bytes: baseBytes },
    process: { version: process.version, typescript: process.features.typescript, nodeMajor },
    expectedBlob: EXPECTED_BLOB,
    expectedLines: EXPECTED_LINES,
    mismatch: mainRun.result ? mainRun.result.mismatch : null,
    mainFailures,
    coverageProblems,
    breaks,
    traceScenarios,
    traceMismatch,
    listenerAssertions: mainTraceCheck.checks,
    traceProblems: mainTraceCheck.problems,
    mainTraceFinal: summary.mainTraceFinal,
    importUrls: summary.importUrls,
    blindSpots: [
      'useLocale/useT 的 React hooks 运行行为未在 D2 运行（由 D1 静态接线 + D3 tsc + 既有 zh E2E 覆盖）',
      '21 个 Electron E2E 固定 zh-CN，en/ja UI 未被 E2E 覆盖（D2 为行为主证）',
      '仅本机 Node 24 type-strip 实测；CI Node 22 不运行本脚本',
    ],
  });
  if (ok)
    log(
      'I18N_PARITY_PASS main=0 breaks=3/' +
        breaks.filter((b) => b.ok).length +
        ' scenarios=' +
        traceScenarios.length +
        ' coverage=' +
        JSON.stringify(coverage),
    );
  else
    log(
      'I18N_PARITY_FAIL ' +
        JSON.stringify({ mainFailures, breaks, traceProblems: mainTraceCheck.problems.slice(0, 5), coverageProblems }),
    );
  process.exitCode = ok ? 0 : 1;
}

if (ARGS[0] === '--worker') {
  runWorker().catch((err) => {
    process.stderr.write('WORKER_CRASH ' + (err && err.stack ? err.stack : String(err)) + '\n');
    process.exitCode = 3;
  });
} else {
  main().catch((err) => {
    process.stderr.write('PARITY_FATAL ' + (err && err.stack ? err.stack : String(err)) + '\n');
    process.exitCode = 2;
  });
}
