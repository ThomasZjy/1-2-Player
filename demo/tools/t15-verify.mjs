// T15 验证：转码窗口第 5 个页签「批量改名」——规则/预览/冲突阻止/复制（Maya 点号）/复制到目录/跳过冲突/直接重命名二次确认。
// 用法：node demo/tools/t15-verify.mjs（需先由 lead 构建 dist-react 与 runtime/playbacktool.exe；运行前不要手动开别的 playbacktool 窗口）。
// 输出：demo/tools/out/t15-*.png、demo/tools/out/t15-verify-result.json、demo/tools/out/t15-verify-progress.log。
// 只读写 demo/tools/out/t15-* 下的夹具与用户数据；只结束自己 spawn 的 playbacktool 进程树。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..').replace(/\\/g, '/');
const OUT = process.env.T15_OUT || path.join(ROOT, 'demo/tools/out');
const PORT = Number(process.env.PT_E2E_PORT || process.env.T15_PORT || 9431);
const EXE = process.env.PT_E2E_EXE || path.join(ROOT, 'runtime/playbacktool.exe');
const userData = path.join(OUT, 't15-userdata');
const FIX = path.join(OUT, 't15-fixtures');
const COPY_OUT = path.join(OUT, 't15-copy-out');
const KEEP_OUT = path.join(OUT, 't15-keep-out');
const FLAT_OUT = path.join(OUT, 't15-flat-out');
const LOGFILE = path.join(OUT, 't15-verify-progress.log');
const RESULT = path.join(OUT, 't15-verify-result.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [], shots = [], problems = [], steps = {};
const results = { startedAt: new Date().toISOString(), checks, shots, problems, steps, fatal: null };
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + ' ' + m + '\n'); } catch {} };
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? 'PASS ' : 'FAIL ') + name); };

// ---------- 夹具 ----------
for (const d of [userData, FIX, COPY_OUT, KEEP_OUT, FLAT_OUT]) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(FIX, { recursive: true });
fs.writeFileSync(LOGFILE, '');
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ ui: { theme: 'orbit', language: 'zh-CN' } }, null, 2));
const put = (rel, text) => { const p = path.join(FIX, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text, 'utf8'); return p; };
const src = {
  a0100: put('copyA/shot.0100.exr', 'orig-shot-0100'),
  a0101: put('copyA/shot.0101.exr', 'orig-shot-0101'),
  a0200: put('copyA/sub/shot.0200.exr', 'orig-shot-0200'),
  b0100: put('outB/shot.0100.exr', 'outb-0100'),
  b0101: put('outB/shot.0101.exr', 'outb-0101'),
  sA: put('skipC/skip_a.exr', 'skip-a-orig'),
  sB: put('skipC/skip_b.exr', 'skip-b-orig'),
  sKeep: put('skipC/skip.0001.exr', 'KEEP-EXISTING'),
  r10: put('renameD/shot_0010.exr', 'rename-0010'),
  r20: put('renameD/shot_0020.exr', 'rename-0020'),
  tA: put('tree/seqA/shot_0100.exr', 'tree-a'),
  tB: put('tree/seqB/shot_0200.exr', 'tree-b'),
};
const rd = (p) => fs.readFileSync(p, 'utf8');
const exists = (p) => fs.existsSync(p);
const walk = (dir, base = dir) => {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full, base));
    else out.push(path.relative(base, full));
  }
  return out;
};

// ---------- CDP ----------
const J = JSON.stringify;
let child = null, main = null, tr = null;

async function waitFor(fn, label, timeout = 15000) {
  const t = Date.now(); let last = null;
  while (Date.now() - t < timeout) {
    try { last = await fn(); if (last) return last; } catch (e) { last = String(e); }
    await sleep(150);
  }
  throw new Error('WAIT_TIMEOUT ' + label + ' :: ' + JSON.stringify(last).slice(0, 900));
}

async function attach(wsUrl, label) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      problems.push('exception[' + label + ']:' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 300));
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      problems.push('log[' + label + ']:' + m.params.entry.text.slice(0, 300));
    }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    const timer = setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP_TIMEOUT ' + method)); }, 30000);
    pending.set(id, { resolve: (v) => { clearTimeout(timer); res(v); }, reject: (e) => { clearTimeout(timer); rej(e); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (x) => {
    const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const obj = async (x) => {
    const r = await send('Runtime.evaluate', { expression: x, returnByValue: false, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.objectId;
  };
  // 通过 CDP 直接给隐藏 input[type=file] 注入真实文件路径（React onChange 依赖 change 事件，由 Chromium 触发）。
  const setFiles = async (selector, files) => {
    const objectId = await obj('document.querySelector(' + J(selector) + ')');
    if (!objectId) throw new Error('文件输入控件不存在：' + selector);
    await send('DOM.setFileInputFiles', { files, objectId });
  };
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(data, 'base64'));
    shots.push(name);
    return name;
  };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('DOM.enable');
  return { ws, send, ev, obj, setFiles, shot, close: () => { try { ws.close(); } catch {} } };
}

const clickJs = (sel) => "(()=>{const el=document.querySelector(" + J(sel) + "); if(!el) return 'missing'; if(el.disabled) return 'disabled'; el.click(); return 'clicked';})()";
// 受控输入：用原生 value setter 绕开 React 的 value tracker，再派发 input/change。
const setValJs = (sel, value) => "(()=>{const el=document.querySelector(" + J(sel) + "); if(!el) return 'missing'; const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype; const set=Object.getOwnPropertyDescriptor(proto,'value').set; set.call(el, " + J(value) + "); el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true})); return el.value;})()";

const SNAP = [
  "(() => {",
  "  const t = document.querySelector('[data-rename-table]');",
  "  if (!t) return null;",
  "  const exec = document.querySelector('[data-rename-exec]');",
  "  const blk = document.querySelector('[data-rename-block]');",
  "  const res = document.querySelector('[data-rename-result]');",
  "  const fc = document.querySelector('[data-rename-file-count]');",
  "  const txt = (x) => x ? String(x.innerText || x.textContent || '').replace(/\\s+/g, ' ').trim() : '';",
  "  return {",
  "    state: t.dataset.renameState, total: Number(t.dataset.total), willRun: Number(t.dataset.willRun), conflicts: Number(t.dataset.conflicts), skipped: Number(t.dataset.skipped), canExecute: t.dataset.canExecute === 'true',",
  "    block: blk ? blk.dataset.renameBlock : '', blockText: txt(blk),",
  "    execDisabled: exec ? exec.disabled : null, execLabel: txt(exec),",
  "    result: res ? { ok: res.dataset.resultOk === 'true', succeeded: Number(res.dataset.succeeded), failed: Number(res.dataset.failed), skipped: Number(res.dataset.skipped), text: txt(res).slice(0, 400) } : null,",
  "    resultItems: [...document.querySelectorAll('[data-rename-failures] [data-result-item]')].map((x) => ({ status: x.dataset.resultItem, text: txt(x).slice(0, 240) })),",
  "    openOutputBtn: !!document.querySelector('[data-rename-open-output]'),",
  "    fileCount: fc ? parseInt(fc.textContent, 10) : -1,",
  "    confirmOpen: !!document.querySelector('[data-rename-confirm-dialog]'),",
  "    confirmText: txt(document.querySelector('[data-rename-confirm-dialog]')),",
  "    files: [...document.querySelectorAll('[data-rename-file]')].map((x) => ({ source: x.dataset.source, name: txt(x.querySelector('.rename-file-name')), text: txt(x).slice(0, 160) })),",
  "    rows: [...document.querySelectorAll('tr[data-rename-row]')].map((x) => ({ source: x.dataset.source, newName: x.dataset.newName, target: x.dataset.target, rel: x.dataset.rel, status: x.dataset.status, willSkip: x.dataset.willSkip, conflicts: [...x.querySelectorAll('[data-conflict]')].map((c) => c.dataset.conflict), skipTag: !!x.querySelector('.rename-skip-tag'), text: txt(x).slice(0, 260) })),",
  "  };",
  "})()",
].join('\n');

const snap = async () => { const s = await tr.ev(SNAP); if (!s) throw new Error('rename 预览表不存在（[data-rename-table]）'); return s; };
async function waitSnap(cond, label, timeout = 15000) {
  let last = null;
  try {
    await waitFor(async () => { last = await snap(); return cond(last) || null; }, label, timeout);
  } catch (e) {
    steps['timeout:' + label] = last;
    throw new Error(String(e.message || e).slice(0, 400) + ' | last=' + JSON.stringify(last).slice(0, 1500));
  }
  return last;
}
const click = async (sel) => { const r = await tr.ev(clickJs(sel)); if (r !== 'clicked') throw new Error('点击 ' + sel + ' 失败：' + r); await sleep(90); };
const setField = async (sel, value) => { const r = await tr.ev(setValJs(sel, value)); if (r === 'missing') throw new Error('输入控件不存在：' + sel); await sleep(70); };
const waitDialog = async (open, label) => {
  await waitFor(async () => { const s = await snap(); return s.confirmOpen === open; }, label, 8000);
  return snap();
};
async function shot(name) {
  try {
    const s = await snap();
    steps['shot:' + name] = { state: s.state, conflicts: s.conflicts, skipped: s.skipped, willRun: s.willRun, execLabel: s.execLabel, execDisabled: s.execDisabled, block: s.block, confirmOpen: s.confirmOpen, result: s.result };
  } catch {}
  await sleep(300);
  await tr.shot(name);
}

async function connectMain(timeout = 25000) {
  let page = null; const t = Date.now();
  while (Date.now() - t < timeout) {
    try {
      const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      page = l.find((x) => x.type === 'page' && /index\.html(\?|$)/.test(x.url));
      if (page) break;
    } catch {}
    await sleep(120);
  }
  if (!page) throw new Error('找不到主窗口 CDP 页面（端口 ' + PORT + '）。是否已有别的 playbacktool 实例占用？');
  return attach(page.webSocketDebuggerUrl, 'main');
}
async function findPage(re, timeout = 30000) {
  let page = null; const t = Date.now();
  while (Date.now() - t < timeout) {
    try {
      const l = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      page = l.find((x) => x.type === 'page' && re.test(x.url));
      if (page) break;
    } catch {}
    await sleep(150);
  }
  return page;
}
async function boot() {
  if (!fs.existsSync(EXE)) throw new Error('缺少 ' + EXE + '（先由 lead 构建 runtime）');
  const env = { ...process.env, PT_USER_DATA: userData, PT_APP_ROOT: ROOT };
  delete env.ELECTRON_RUN_AS_NODE;
  // P1：CI 没有未入库的 runtime。PT_E2E_EXE 指向标准 Electron 时，首个参数必须是应用根目录。
  const appArg = process.env.PT_E2E_APP ? [process.env.PT_E2E_APP] : [];
  delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(EXE, [...appArg, '--no-sandbox', '--remote-debugging-port=' + PORT, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'], { cwd: ROOT, env, stdio: 'ignore' });
  main = await connectMain();
  await waitFor(() => main.ev("(()=>document.readyState==='complete' && !!window.api && !!window.api.p1)()"), 'main page ready', 30000);
}

async function phase(name, fn) {
  try { await fn(); } catch (e) {
    const msg = String(e && e.message ? e.message : e).slice(0, 900);
    check(name + '-completed-without-exception', false, msg);
    steps['error:' + name] = String(e && e.stack ? e.stack : e).slice(0, 1800);
    log('PHASE FAIL ' + name + ' ' + msg);
  }
}

try {
  await boot();
  check('boot-main-window', true);
  await main.ev('window.api.p1.openTranscoder()');
  const tpage = await findPage(/transcode=1/);
  if (!tpage) throw new Error('未找到转码窗口页面（/json/list 中没有 transcode=1）');
  tr = await attach(tpage.webSocketDebuggerUrl, 'transcoder');
  await waitFor(() => tr.ev("!!document.querySelector('[data-rename-tab]')"), 'rename tab mounted', 20000);
  await sleep(400);

  // ===== A. 第 5 个页签「批量改名」=====
  await phase('A-rename-tab', async () => {
    steps.tabs = await tr.ev("(()=>({labels:[...document.querySelectorAll('.transcoder-tabs .seg')].map(x=>x.textContent.trim()), header:(document.querySelector('.transcoder-head')||{}).innerText||''}))()");
    check('A1-five-tabs-include-批量改名', steps.tabs.labels.length === 5 && steps.tabs.labels.join('|') === '视频|音频|图片序列|图片格式|批量改名', steps.tabs.labels);
    const clicked = await tr.ev(clickJs('[data-rename-tab]'));
    const s0 = await waitSnap((s) => s.state === 'idle' && s.fileCount === 0 && s.rows.length === 0, 'rename tab idle');
    steps.tabSwitched = { clicked, state: s0.state, fileCount: s0.fileCount, execDisabled: s0.execDisabled, execLabel: s0.execLabel, header: await tr.ev("(document.querySelector('.transcoder-head')||{}).innerText||''"), empty: await tr.ev("!!document.querySelector('[data-rename-empty]')"), activeTab: await tr.ev("(document.querySelector('[data-rename-tab]')||{}).getAttribute('aria-selected')") };
    check('A2-rename-tab-empty-state-中文', clicked === 'clicked' && steps.tabSwitched.empty === true && steps.tabSwitched.header.includes('批量改名') && s0.execDisabled === true && steps.tabSwitched.activeTab === 'true', steps.tabSwitched);
    steps.controls = await tr.ev("(()=>({pickFiles:(document.querySelector('[data-rename-pick-files]')||{}).innerText||'', pickFolder:(document.querySelector('[data-rename-pick-folder]')||{}).innerText||'', pickOutput:(document.querySelector('[data-rename-pick-output]')||{}).innerText||'', order:(document.querySelector('[data-rename-order]')||{}).innerText||'', mayaLabel:(document.querySelector('[data-rename-maya]')||{}).parentElement?.innerText||'', copyLabel:(document.querySelector('[data-rename-mode=\"copy\"]')||{}).parentElement?.innerText||'', renameLabel:(document.querySelector('[data-rename-mode=\"rename\"]')||{}).parentElement?.innerText||''}))()");
    check('A3-controls-and-rule-order-hint', steps.controls.pickFiles.includes('添加文件') && steps.controls.pickFolder.includes('添加文件夹') && steps.controls.pickOutput.includes('复制到目录') && /Maya/.test(steps.controls.order) && /查找替换/.test(steps.controls.order) && /序号/.test(steps.controls.order) && /Maya/.test(steps.controls.mayaLabel) && /复制为新文件/.test(steps.controls.copyLabel) && /直接重命名/.test(steps.controls.renameLabel) && /不可撤销/.test(steps.controls.renameLabel), steps.controls);
    await shot('t15-rename-empty');
  });

  // ===== B. 添加 3 个文件 → 默认复制同目录被 same-source 阻止 → 开启 Maya 预览 =====
  await phase('B-preview-maya', async () => {
    await tr.setFiles('[data-rename-file-input]', [src.a0100, src.a0101, src.a0200]);
    let s = await waitSnap((x) => x.state === 'ready' && x.fileCount === 3 && x.rows.length === 3, '3 files default preview');
    steps.B1 = { files: s.files.map((f) => f.name), rows: s.rows.map((r) => ({ newName: r.newName, status: r.status, conflicts: r.conflicts })), conflicts: s.conflicts, block: s.block, execDisabled: s.execDisabled, execLabel: s.execLabel };
    check('B1-add-3-files-lists-original-names', s.fileCount === 3 && s.files.length === 3 && s.files.map((f) => f.name).join('|') === 'shot.0100.exr|shot.0101.exr|shot.0200.exr', steps.B1.files);
    check('B2-default-copy-same-dir-blocked-no-overwrite', s.rows.every((r) => r.status === 'conflict' && r.conflicts.includes('same-source')) && s.conflicts === 3 && s.block === 'blocked' && s.execDisabled === true && s.execLabel.includes('禁止执行'), { conflicts: s.conflicts, block: s.block, execLabel: s.execLabel, rows: steps.B1.rows });
    const before = walk(path.join(FIX, 'copyA'));
    await click('[data-rename-maya]');
    s = await waitSnap((x) => x.state === 'ready' && x.rows.length === 3 && x.rows.map((r) => r.newName).join('|') === 'shot.0001.exr|shot.0002.exr|shot.0003.exr', 'maya preview names');
    const targets = s.rows.map((r) => r.target.toLowerCase());
    const expTargets = [path.join(FIX, 'copyA', 'shot.0001.exr'), path.join(FIX, 'copyA', 'shot.0002.exr'), path.join(FIX, 'copyA', 'sub', 'shot.0003.exr')].map((p) => p.toLowerCase());
    steps.B3 = { newNames: s.rows.map((r) => r.newName), targets: s.rows.map((r) => r.target), rels: s.rows.map((r) => r.rel), conflicts: s.conflicts, canExecute: s.canExecute, block: s.block, blockText: s.blockText, execLabel: s.execLabel, files: s.files.map((f) => f.name), fileCount: s.fileCount, mayaBox: await tr.ev("!!document.querySelector('[data-rename-maya-box]')"), mayaBaseInput: await tr.ev("!!document.querySelector('[data-rename-maya-base]')"), dirAfterPreview: walk(path.join(FIX, 'copyA')) };
    check('B3-maya-preview-base.0001.ext', s.rows.map((r) => r.newName).join('|') === 'shot.0001.exr|shot.0002.exr|shot.0003.exr', steps.B3.newNames);
    check('B4-maya-targets-source-dir-with-sub', JSON.stringify(targets) === JSON.stringify(expTargets) && s.rows.every((r) => r.rel === r.newName), { targets: steps.B3.targets, rels: steps.B3.rels });
    check('B5-preview-clear-and-exec-ready', s.conflicts === 0 && s.canExecute === true && s.block === 'clear' && s.blockText.includes('将复制为新文件') && s.execLabel === '开始复制（3 项）' && steps.B3.mayaBox === true && steps.B3.fileCount === 3, { blockText: s.blockText, execLabel: s.execLabel });
    check('B6-preview-writes-nothing', JSON.stringify(before) === JSON.stringify(steps.B3.dirAfterPreview), steps.B3.dirAfterPreview);
    await shot('t15-rename-maya-preview');
  });

  // ===== C. 规则联动：扩展名大写 → 恢复；非法字符冲突阻止 → 清前缀恢复 =====
  await phase('C-conflicts-ext', async () => {
    await setField('[data-rename-ext-mode]', 'upper');
    let s = await waitSnap((x) => x.state === 'ready' && x.rows.length === 3 && x.rows.every((r) => r.newName.endsWith('.EXR')) && x.conflicts === 0, 'ext upper preview');
    steps.C1 = { names: s.rows.map((r) => r.newName), target2: s.rows[2].target };
    check('C1-ext-mode-upper-applies-to-extension', s.rows.map((r) => r.newName).join('|') === 'shot.0001.EXR|shot.0002.EXR|shot.0003.EXR' && s.rows[2].target.toLowerCase() === path.join(FIX, 'copyA', 'sub', 'shot.0003.exr').toLowerCase() && s.conflicts === 0, steps.C1);
    await setField('[data-rename-ext-mode]', 'keep');
    s = await waitSnap((x) => x.state === 'ready' && x.rows.map((r) => r.newName).join('|') === 'shot.0001.exr|shot.0002.exr|shot.0003.exr', 'ext back keep');
    const before = walk(path.join(FIX, 'copyA'));
    await setField('[data-rename-prefix]', 'bad?');
    s = await waitSnap((x) => x.state === 'ready' && x.rows.length === 3 && x.conflicts === 3 && x.rows.every((r) => r.status === 'conflict' && r.conflicts.includes('invalid')), 'invalid prefix conflicts');
    steps.C2 = { names: s.rows.map((r) => r.newName), conflicts: s.rows.map((r) => r.conflicts), block: s.block, blockText: s.blockText, execLabel: s.execLabel, execDisabled: s.execDisabled, canExecute: s.canExecute, dirAfter: walk(path.join(FIX, 'copyA')) };
    check('C2-invalid-filename-detected-and-blocked', s.conflicts === 3 && s.block === 'blocked' && s.execDisabled === true && s.execLabel.includes('禁止执行') && s.execLabel.includes('3') && JSON.stringify(steps.C2.dirAfter) === JSON.stringify(before), { blockText: steps.C2.blockText, execLabel: s.execLabel, names: steps.C2.names, dirAfter: steps.C2.dirAfter });
    check('C3-invalid-conflict-explains-reason', s.rows.every((r) => r.text.includes('保留字符')), s.rows.map((r) => r.text.slice(0, 120)));
    const blockedClick = await tr.ev(clickJs('[data-rename-exec]'));
    check('C4-exec-button-cannot-run-when-conflicted', blockedClick === 'disabled', blockedClick);
    await shot('t15-rename-conflict');
    await setField('[data-rename-prefix]', '');
    s = await waitSnap((x) => x.state === 'ready' && x.conflicts === 0 && x.canExecute === true && x.block === 'clear', 'conflict cleared');
    check('C5-clear-prefix-restores-ready', s.execDisabled === false && s.execLabel === '开始复制（3 项）', s.execLabel);
  });

  // ===== D. 复制执行（Maya 点号）：生成新文件、源保留不变、再次预览 exists 阻止 =====
  await phase('D-copy-exec', async () => {
    const beforeSources = { a0100: rd(src.a0100), a0101: rd(src.a0101), a0200: rd(src.a0200) };
    await click('[data-rename-exec]');
    await waitSnap((x) => x.result && x.result.ok === true && x.result.succeeded === 3 && x.result.failed === 0 && x.result.skipped === 0, 'copy result', 20000);
    await waitSnap((x) => x.state === 'ready' && x.result && x.result.succeeded === 3 && x.conflicts === 3, 'copy post-refresh conflicts', 12000);
    let s = await snap();
    const c1 = path.join(FIX, 'copyA', 'shot.0001.exr'), c2 = path.join(FIX, 'copyA', 'shot.0002.exr'), c3 = path.join(FIX, 'copyA', 'sub', 'shot.0003.exr');
    steps.D1 = { result: s.result, conflicts: s.conflicts, block: s.block, blockText: s.blockText, execLabel: s.execLabel, execDisabled: s.execDisabled, rows: s.rows.map((r) => ({ newName: r.newName, status: r.status, conflicts: r.conflicts, target: r.target })), disk: { c1: exists(c1), c2: exists(c2), c3: exists(c3), contents: [exists(c1) ? rd(c1) : null, exists(c2) ? rd(c2) : null, exists(c3) ? rd(c3) : null], sourcesIntact: rd(src.a0100) === beforeSources.a0100 && rd(src.a0101) === beforeSources.a0101 && rd(src.a0200) === beforeSources.a0200, tree: walk(path.join(FIX, 'copyA')) }, notice: await tr.ev("(document.querySelector('[data-rename-notice]')||{}).innerText||''"), openBtn: s.openOutputBtn };
    check('D1-copy-result-success-3', s.result.ok === true && s.result.succeeded === 3 && s.result.failed === 0 && s.result.skipped === 0 && /复制完成/.test(steps.D1.notice), { result: s.result, notice: steps.D1.notice });
    check('D2-copied-files-exist-with-maya-names-and-content', exists(c1) && exists(c2) && exists(c3) && rd(c1) === beforeSources.a0100 && rd(c2) === beforeSources.a0101 && rd(c3) === beforeSources.a0200, { contents: steps.D1.disk.contents, tree: steps.D1.disk.tree });
    check('D3-sources-kept-unchanged', steps.D1.disk.sourcesIntact && exists(src.a0100) && exists(src.a0101) && exists(src.a0200), { sourcesIntact: steps.D1.disk.sourcesIntact, tree: steps.D1.disk.tree });
    check('D4-post-copy-replan-blocks-existing-targets', s.state === 'ready' && s.conflicts === 3 && s.rows.every((r) => r.status === 'conflict' && r.conflicts.includes('exists')) && s.block === 'blocked' && s.execDisabled === true, { conflicts: s.conflicts, block: s.block, execLabel: s.execLabel, conflictsPerRow: steps.D1.rows });
    const again = await tr.ev(clickJs('[data-rename-exec]'));
    const after2 = walk(path.join(FIX, 'copyA'));
    check('D5-second-exec-blocked-no-extra-files', again === 'disabled' && after2.length === steps.D1.disk.tree.length && s.openOutputBtn === true, { click: again, tree: after2, openBtn: s.openOutputBtn });
    await shot('t15-rename-copy-done');
  });

  // ===== E. 复制到目录（手输输出目录 + 保留相对目录结构默认勾选）=====
  await phase('E-copy-to-dir', async () => {
    await click('[data-rename-clear]');
    await waitSnap((s) => s.state === 'idle' && s.fileCount === 0 && s.rows.length === 0, 'cleared before outdir');
    await tr.setFiles('[data-rename-file-input]', [src.b0100, src.b0101]);
    await waitSnap((x) => x.state === 'ready' && x.fileCount === 2 && x.rows.length === 2 && x.rows.map((r) => r.newName).join('|') === 'shot.0001.exr|shot.0002.exr', 'outB preview');
    await setField('[data-rename-output-dir]', COPY_OUT);
    let s = await waitSnap((x) => x.state === 'ready' && x.rows.length === 2 && x.rows.every((r) => r.target.toLowerCase().startsWith(COPY_OUT.toLowerCase())) && x.conflicts === 0 && x.canExecute === true, 'output dir preview');
    const keepBox = await tr.ev("(()=>{const el=document.querySelector('[data-rename-keep-structure]'); return el ? {exists:true, checked:!!el.checked} : {exists:false, checked:false};})()");
    steps.E1 = { targets: s.rows.map((r) => r.target), rels: s.rows.map((r) => r.rel), block: s.block, blockText: s.blockText, execLabel: s.execLabel, keepBox, files: s.files.map((f) => f.name), fileCount: s.fileCount };
    check('E1-copy-to-dir-preview-targets', JSON.stringify(s.rows.map((r) => r.target.toLowerCase())) === JSON.stringify([path.join(COPY_OUT, 'shot.0001.exr'), path.join(COPY_OUT, 'shot.0002.exr')].map((p) => p.toLowerCase())) && s.rows.every((r) => r.rel === r.newName), { targets: steps.E1.targets, rels: steps.E1.rels });
    check('E2-copy-to-dir-banner-and-keep-structure', s.block === 'clear' && s.blockText.includes('复制到：') && s.blockText.includes(COPY_OUT) && s.execLabel === '开始复制（2 项）' && keepBox.exists === true && keepBox.checked === true, { blockText: s.blockText, keepBox, execLabel: s.execLabel });
    await shot('t15-rename-outdir-preview');
    await click('[data-rename-exec]');
    await waitSnap((x) => x.result && x.result.ok === true && x.result.succeeded === 2 && x.result.failed === 0, 'outdir copy result', 20000);
    await waitSnap((x) => x.state === 'ready' && x.result && x.result.succeeded === 2 && x.conflicts === 2, 'outdir post-refresh', 12000);
    s = await snap();
    const o1 = path.join(COPY_OUT, 'shot.0001.exr'), o2 = path.join(COPY_OUT, 'shot.0002.exr');
    steps.E3 = { result: s.result, conflicts: s.conflicts, block: s.block, execLabel: s.execLabel, execDisabled: s.execDisabled, openBtn: s.openOutputBtn, outTree: walk(COPY_OUT), contents: [exists(o1) ? rd(o1) : null, exists(o2) ? rd(o2) : null], sourcesKept: exists(src.b0100) && exists(src.b0101) && rd(src.b0100) === 'outb-0100' && rd(src.b0101) === 'outb-0101', outputDirValue: await tr.ev("document.querySelector('[data-rename-output-dir]').value"), notice: await tr.ev("(document.querySelector('[data-rename-notice]')||{}).innerText||''") };
    check('E3-copy-to-dir-created-files', exists(o1) && exists(o2) && rd(o1) === 'outb-0100' && rd(o2) === 'outb-0101' && JSON.stringify(steps.E3.outTree) === JSON.stringify(['shot.0001.exr', 'shot.0002.exr']), { outTree: steps.E3.outTree, contents: steps.E3.contents, notice: steps.E3.notice });
    check('E4-copy-to-dir-keeps-sources-and-blocks-replay', steps.E3.sourcesKept && s.conflicts === 2 && s.block === 'blocked' && s.execDisabled === true && s.rows.every((r) => r.conflicts.includes('exists')), { conflicts: s.conflicts, block: s.block, sourcesKept: steps.E3.sourcesKept });
    await shot('t15-rename-outdir-done');
  });

  // ===== F. 目标已存在：默认阻止；勾选「跳过冲突项」→ 只复制无冲突项，已有文件不被覆盖 =====
  await phase('F-skip-conflicts', async () => {
    await click('[data-rename-clear]');
    await waitSnap((x) => x.state === 'idle' && x.fileCount === 0, 'cleared before skip');
    const hasClearOut = await tr.ev("!!document.querySelector('[data-rename-clear-output]')");
    await click('[data-rename-clear-output]');
    await waitFor(() => tr.ev("document.querySelector('[data-rename-output-dir]').value === ''"), 'output dir cleared');
    await tr.setFiles('[data-rename-file-input]', [src.sA, src.sB]);
    await waitSnap((x) => x.state === 'ready' && x.fileCount === 2 && x.rows.length === 2, 'skipC pre-base preview');
    // skip_a / skip_b 去掉末尾数字后主干各不相同，Maya 自动取 base 会是 skip_a.0001 / skip_b.0001；
    // 这里自定义 base = skip，输出 skip.0001.exr / skip.0002.exr，从而命中预置的 skip.0001.exr（内容 KEEP-EXISTING）。
    await setField('[data-rename-maya-base]', 'skip');
    let s = await waitSnap((x) => x.state === 'ready' && x.rows.length === 2 && x.rows.map((r) => r.newName).join('|') === 'skip.0001.exr|skip.0002.exr', 'skipC preview');
    steps.F1 = { names: s.rows.map((r) => r.newName), targets: s.rows.map((r) => r.target), status: s.rows.map((r) => r.status), conflictsPerRow: s.rows.map((r) => r.conflicts), conflicts: s.conflicts, skipped: s.skipped, willRun: s.willRun, block: s.block, blockText: s.blockText, execLabel: s.execLabel, execDisabled: s.execDisabled, clearedOutputBtn: hasClearOut, outputDirValue: await tr.ev("document.querySelector('[data-rename-output-dir]').value") };
    check('F1-existing-target-blocks-by-default', s.conflicts === 1 && s.skipped === 0 && s.willRun === 0 && s.rows[0].conflicts.includes('exists') && s.rows[1].status === 'ok' && s.block === 'blocked' && s.execDisabled === true && steps.F1.clearedOutputBtn === true && steps.F1.outputDirValue === '', { conflicts: s.conflicts, rows: steps.F1.conflictsPerRow, block: s.block, execLabel: s.execLabel });
    await shot('t15-rename-skip-blocked');
    await click('[data-rename-skip-conflicts]');
    s = await waitSnap((x) => x.state === 'ready' && x.conflicts === 1 && x.skipped === 1 && x.willRun === 1 && x.canExecute === true, 'skip-conflicts preview');
    steps.F2 = { conflicts: s.conflicts, skipped: s.skipped, willRun: s.willRun, block: s.block, blockText: s.blockText, execLabel: s.execLabel, execDisabled: s.execDisabled, rows: s.rows.map((r) => ({ newName: r.newName, status: r.status, willSkip: r.willSkip, skipTag: r.skipTag, conflicts: r.conflicts })) };
    check('F2-skip-conflicts-preview-warn', s.block === 'warn' && s.execDisabled === false && s.execLabel === '开始复制（1 项）' && s.rows[0].status === 'skip' && s.rows[0].willSkip === 'true' && s.rows[0].skipTag === true && s.rows[1].status === 'ok' && s.blockText.includes('将跳过 1 项'), steps.F2);
    await shot('t15-rename-skip-preview');
    const keepBefore = rd(src.sKeep);
    await click('[data-rename-exec]');
    await waitSnap((x) => x.result && x.result.ok === true && x.result.succeeded === 1 && x.result.failed === 0 && x.result.skipped === 1, 'skip exec result', 20000);
    await waitSnap((x) => x.state === 'ready' && x.result && x.result.succeeded === 1 && x.skipped === 2 && x.conflicts === 2, 'skip post-refresh', 12000);
    s = await snap();
    const sk2 = path.join(FIX, 'skipC', 'skip.0002.exr');
    steps.F3 = { result: s.result, resultItems: s.resultItems, openBtn: s.openOutputBtn, skipped: s.skipped, conflicts: s.conflicts, block: s.block, blockText: s.blockText, state: s.state, execDisabled: s.execDisabled, execLabel: s.execLabel, tree: walk(path.join(FIX, 'skipC')), keepContent: rd(src.sKeep), keepBefore, newContent: exists(sk2) ? rd(sk2) : null, sourcesKept: rd(src.sA) === 'skip-a-orig' && rd(src.sB) === 'skip-b-orig' };
    check('F3-skip-execute-succeeds-1-skips-1', s.result.succeeded === 1 && s.result.skipped === 1 && s.result.failed === 0 && s.resultItems.length === 1 && s.resultItems[0].status === 'skipped' && /skip_a\.exr/.test(s.resultItems[0].text) && /跳过/.test(s.resultItems[0].text), steps.F3.resultItems);
    check('F4-existing-target-not-overwritten-new-target-copied', rd(src.sKeep) === 'KEEP-EXISTING' && rd(src.sKeep) === keepBefore && exists(sk2) && rd(sk2) === 'skip-b-orig' && steps.F3.sourcesKept === true && steps.F3.openBtn === true && s.block === 'warn' && s.execDisabled === true, { keep: steps.F3.keepContent, newContent: steps.F3.newContent, tree: steps.F3.tree, openBtn: steps.F3.openBtn, block: s.block, execLabel: s.execLabel });
    await shot('t15-rename-skip-done');
  });

  // ===== G. 直接重命名源文件：危险提示 → 勾选确认 → 弹窗 → 取消不生效 → 再次确认后生效 =====
  await phase('G-direct-rename', async () => {
    await click('[data-rename-clear]');
    await waitSnap((x) => x.state === 'idle' && x.fileCount === 0, 'cleared before rename');
    // 上一阶段自定义了 mayaBase=skip：先重置规则（maya 关闭、base 清空），再重新开启 Maya，避免旧 base 串场。
    await click('[data-rename-rules-reset]');
    await waitFor(() => tr.ev("document.querySelector('[data-rename-maya]').checked === false && document.querySelector('[data-rename-maya-base]') === null && document.querySelector('[data-rename-prefix]').value === ''"), 'rules reset');
    await click('[data-rename-maya]');
    await waitFor(() => tr.ev("document.querySelector('[data-rename-maya]').checked === true"), 'maya re-enabled');
    const skipChecked = await tr.ev("document.querySelector('[data-rename-skip-conflicts]').checked");
    if (skipChecked) { await click('[data-rename-skip-conflicts]'); await waitFor(() => tr.ev("document.querySelector('[data-rename-skip-conflicts]').checked === false"), 'skip conflicts unchecked'); }
    await tr.setFiles('[data-rename-file-input]', [src.r10, src.r20]);
    let s = await waitSnap((x) => x.state === 'ready' && x.fileCount === 2 && x.rows.length === 2 && x.rows.map((r) => r.newName).join('|') === 'shot.0001.exr|shot.0002.exr', 'renameD preview');
    check('G1-renameD-preview-clear-copy', s.conflicts === 0 && s.canExecute === true && s.execDisabled === false && s.execLabel === '开始复制（2 项）', { names: s.rows.map((r) => r.newName), conflicts: s.conflicts, execLabel: s.execLabel });
    const dirBefore = walk(path.join(FIX, 'renameD'));
    await click('[data-rename-mode="rename"]');
    await waitFor(() => tr.ev("!!document.querySelector('[data-rename-danger]') && !!document.querySelector('[data-rename-risk]')"), 'rename danger box');
    s = await waitSnap((x) => x.state === 'ready' && x.conflicts === 0 && x.execLabel.includes('请先勾选确认'), 'rename warn state');
    const risk0 = await tr.ev("document.querySelector('[data-rename-risk]').checked");
    steps.G2 = { block: s.block, blockText: s.blockText, execLabel: s.execLabel, execDisabled: s.execDisabled, riskChecked: risk0, rows: s.rows.map((r) => ({ newName: r.newName, target: r.target, status: r.status })) };
    check('G2-rename-mode-needs-explicit-risk-checkbox', s.execDisabled === true && risk0 === false && s.execLabel === '直接重命名（请先勾选确认）' && s.block === 'clear' && s.blockText.includes('不可撤销'), steps.G2);
    await shot('t15-rename-rename-warn');
    await click('[data-rename-risk]');
    s = await waitSnap((x) => x.execDisabled === false && x.execLabel === '直接重命名（2 项）', 'risk accepted enables exec');
    check('G3-risk-checked-enables-exec', s.execDisabled === false && s.execLabel === '直接重命名（2 项）', s.execLabel);
    await click('[data-rename-exec]');
    let dlg = await waitDialog(true, 'confirm dialog opens');
    const dirWhileDialog = walk(path.join(FIX, 'renameD'));
    steps.G4 = { confirmText: dlg.confirmText, dirWhileDialog };
    check('G4-confirm-dialog-warn-text-and-list', /不可撤销/.test(dlg.confirmText) && /不会保留原文件/.test(dlg.confirmText) && /不备份|不进入回收站/.test(dlg.confirmText) && /确认直接重命名（2 项）/.test(dlg.confirmText) && /shot_0010\.exr/.test(dlg.confirmText) && /shot\.0001\.exr/.test(dlg.confirmText), dlg.confirmText);
    check('G5-dialog-open-no-file-changed-yet', JSON.stringify(dirWhileDialog) === JSON.stringify(dirBefore) && dirBefore.join('|') === 'shot_0010.exr|shot_0020.exr', { dirBefore, dirWhileDialog });
    await shot('t15-rename-confirm');
    await click('[data-rename-confirm-cancel]');
    await waitDialog(false, 'confirm dialog cancels');
    await sleep(300);
    s = await snap();
    const dirAfterCancel = walk(path.join(FIX, 'renameD'));
    check('G6-cancel-keeps-sources-untouched', JSON.stringify(dirAfterCancel) === JSON.stringify(dirBefore) && s.result === null && s.confirmOpen === false, { dirAfterCancel, result: s.result, execLabel: s.execLabel });
    const execAgain = await tr.ev(clickJs('[data-rename-exec]'));
    check('G7-exec-button-enabled-again-after-cancel', execAgain === 'clicked', execAgain);
    await waitDialog(true, 'confirm dialog reopens');
    await click('[data-rename-confirm-ok]');
    await waitSnap((x) => x.result && x.result.ok === true && x.result.succeeded === 2 && x.result.failed === 0, 'rename result', 20000);
    await waitSnap((x) => x.state === 'ready' && x.result && x.result.succeeded === 2 && x.files.some((f) => f.source.toLowerCase().endsWith('shot.0001.exr')) && x.conflicts === 2, 'rename post-refresh', 12000);
    s = await snap();
    const rn1 = path.join(FIX, 'renameD', 'shot.0001.exr'), rn2 = path.join(FIX, 'renameD', 'shot.0002.exr');
    steps.G8 = { result: s.result, state: s.state, conflicts: s.conflicts, skipped: s.skipped, willRun: s.willRun, block: s.block, blockText: s.blockText, execLabel: s.execLabel, execDisabled: s.execDisabled, rows: s.rows.map((r) => ({ source: r.source, newName: r.newName, status: r.status, conflicts: r.conflicts })), files: s.files.map((f) => f.source), tree: walk(path.join(FIX, 'renameD')), contents: [exists(rn1) ? rd(rn1) : null, exists(rn2) ? rd(rn2) : null], notice: await tr.ev("(document.querySelector('[data-rename-notice]')||{}).innerText||''") };
    check('G8-confirm-executes-rename-on-disk', steps.G8.result.ok === true && steps.G8.result.succeeded === 2 && steps.G8.result.failed === 0 && exists(rn1) && exists(rn2) && rd(rn1) === 'rename-0010' && rd(rn2) === 'rename-0020' && !exists(src.r10) && !exists(src.r20) && JSON.stringify(steps.G8.tree) === JSON.stringify(['shot.0001.exr', 'shot.0002.exr']), { tree: steps.G8.tree, contents: steps.G8.contents, result: steps.G8.result, notice: steps.G8.notice });
    check('G9-post-rename-preview-updates-source-and-blocks-unchanged', steps.G8.files.length === 2 && steps.G8.files.every((f) => /shot\.000[12]\.exr$/.test(f)) && s.conflicts === 2 && s.rows.every((r) => r.conflicts.includes('unchanged')) && s.block === 'blocked' && s.execDisabled === true, { files: steps.G8.files, conflicts: s.conflicts, block: s.block, execLabel: s.execLabel });
    await shot('t15-rename-done');
  });

  // ===== H. 主进程接口直测（跳过 UI）：二次确认拒绝、批内重名、保留目录结构、平铺 =====
  await phase('H-api', async () => {
    const noConfirmExpr = '(async()=>{try{await window.api.p1.renameExecute({files:[{path:' + J(path.join(FIX, 'renameD', 'shot.0001.exr')) + '}], rules:{maya:true}, mode:"rename", confirmRename:false}); return {resolved:true};}catch(e){return {resolved:false,message:String(e&&e.message||e)};}})()';
    const noConfirm = await tr.ev(noConfirmExpr);
    steps.H1 = noConfirm;
    check('H1-api-rename-requires-secondary-confirm', noConfirm.resolved === false && /二次确认/.test(noConfirm.message || ''), noConfirm);
    const dupPayload = { files: [{ path: src.a0100 }, { path: src.a0101 }], rules: { find: '^shot\\.\\d+$', regex: true, replace: 'same', maya: false }, mode: 'copy', skipConflicts: false };
    const dupPlan = await tr.ev('window.api.p1.renameCheckTargets(' + J(dupPayload) + ')');
    steps.H2 = { summary: dupPlan.summary, items: dupPlan.items.map((it) => ({ newName: it.newName, target: it.target, conflicts: it.conflicts })) };
    check('H2-api-duplicate-target-conflict-detected', dupPlan.summary.duplicates === 1 && dupPlan.summary.conflicts === 1 && dupPlan.summary.canExecute === false && dupPlan.items[1].conflicts.some((c) => c.code === 'duplicate'), steps.H2);
    const treeRoot = path.join(FIX, 'tree');
    const keepPayload = { files: [{ path: src.tA, root: treeRoot }, { path: src.tB, root: treeRoot }], rules: { maya: true }, mode: 'copy', outputDir: KEEP_OUT, keepStructure: true, skipConflicts: false };
    const keepPlan = await tr.ev('window.api.p1.renameCheckTargets(' + J(keepPayload) + ')');
    steps.H3plan = { summary: keepPlan.summary, items: keepPlan.items.map((it) => ({ newName: it.newName, target: it.target, rel: it.rel, conflicts: it.conflicts })) };
    check('H3-api-keep-structure-plan', keepPlan.summary.conflicts === 0 && steps.H3plan.items.map((it) => it.rel.toLowerCase()).join('|') === ['seqA\\shot.0001.exr', 'seqB\\shot.0002.exr'].join('|').toLowerCase() && steps.H3plan.items.every((it) => it.target.toLowerCase().startsWith(KEEP_OUT.toLowerCase())), steps.H3plan);
    const keepRes = await tr.ev('window.api.p1.renameExecute(' + J(keepPayload) + ')');
    steps.H4 = { ok: keepRes.ok, succeeded: keepRes.succeeded, failed: keepRes.failed, tree: walk(KEEP_OUT), contents: [exists(path.join(KEEP_OUT, 'seqA', 'shot.0001.exr')) ? rd(path.join(KEEP_OUT, 'seqA', 'shot.0001.exr')) : null, exists(path.join(KEEP_OUT, 'seqB', 'shot.0002.exr')) ? rd(path.join(KEEP_OUT, 'seqB', 'shot.0002.exr')) : null] };
    check('H4-api-keep-structure-executes', keepRes.ok === true && keepRes.succeeded === 2 && steps.H4.contents[0] === 'tree-a' && steps.H4.contents[1] === 'tree-b' && JSON.stringify(steps.H4.tree) === JSON.stringify(['seqA\\shot.0001.exr', 'seqB\\shot.0002.exr']), steps.H4);
    const flatPayload = Object.assign({}, keepPayload, { outputDir: FLAT_OUT, keepStructure: false });
    const flatPlan = await tr.ev('window.api.p1.renameCheckTargets(' + J(flatPayload) + ')');
    steps.H5plan = { summary: flatPlan.summary, items: flatPlan.items.map((it) => ({ target: it.target, rel: it.rel, newName: it.newName })) };
    const flatRes = await tr.ev('window.api.p1.renameExecute(' + J(flatPayload) + ')');
    steps.H5 = { ok: flatRes.ok, succeeded: flatRes.succeeded, tree: walk(FLAT_OUT) };
    check('H5-api-flat-copy-executes', flatPlan.summary.conflicts === 0 && flatPlan.items.every((it) => it.rel === it.newName) && flatRes.ok === true && flatRes.succeeded === 2 && JSON.stringify(steps.H5.tree) === JSON.stringify(['shot.0001.exr', 'shot.0002.exr']), steps.H5);
    // 最终确认：所有复制出来的文件都在，源文件未被覆盖/删除。
    check('H6-final-fixture-state', exists(src.a0100) && exists(src.a0101) && exists(src.a0200) && rd(src.a0100) === 'orig-shot-0100' && rd(src.a0101) === 'orig-shot-0101' && rd(src.a0200) === 'orig-shot-0200' && exists(src.b0100) && exists(src.b0101) && rd(src.sKeep) === 'KEEP-EXISTING' && exists(path.join(FIX, 'copyA', 'shot.0001.exr')) && exists(path.join(COPY_OUT, 'shot.0002.exr')), { copyA: walk(path.join(FIX, 'copyA')), copyOut: walk(COPY_OUT), skipC: walk(path.join(FIX, 'skipC')), renameD: walk(path.join(FIX, 'renameD')) });
  });
} catch (e) {
  results.fatal = String(e && e.stack ? e.stack : e).slice(0, 2500);
  log('FATAL ' + results.fatal);
  try { if (main) await main.shot('t15-failure-main'); } catch {}
  try { if (tr) await tr.shot('t15-failure-transcoder'); } catch {}
} finally {
  try { if (tr) tr.close(); } catch {}
  try { if (main) main.close(); } catch {}
  // 只结束自己 spawn 的进程树（/PID），绝不按镜像名杀，避免误伤 lead/用户正在跑的实例。
  try { if (child && child.pid) spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore', timeout: 8000 }); } catch {}
  try { if (child) child.kill(); } catch {}
  await sleep(500);
}

results.finishedAt = new Date().toISOString();
const failedChecks = checks.filter((c) => !c.pass);
results.failed = failedChecks.map((c) => c.name);
results.summary = { checks: checks.length, failed: failedChecks.length, shots: shots.length, problems: problems.length };
fs.writeFileSync(RESULT, JSON.stringify(results, null, 2));
log('SUMMARY ' + JSON.stringify(results.summary));
console.log(JSON.stringify(results.summary));
if (failedChecks.length) console.log('FAILED: ' + failedChecks.map((c) => c.name + ' :: ' + String(c.detail).slice(0, 300)).join('\n         '));
if (results.fatal) console.log('FATAL: ' + results.fatal.slice(0, 800));
process.exit(results.fatal || failedChecks.length ? 1 : 0);
