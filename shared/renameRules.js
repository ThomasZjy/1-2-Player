/* 批量改名纯函数（UMD）：渲染层预览与主进程共用，不依赖 Node / Electron，便于 Node 单测。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RenameRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_RENAME_RULES = Object.freeze({
    find: '',
    replace: '',
    regex: false,
    caseSensitive: false,
    prefix: '',
    suffix: '',
    numberEnabled: false,
    numberStart: 1,
    numberStep: 1,
    numberPadding: 4,
    numberPosition: 'suffix',
    maya: false,
    mayaBase: '',
    caseMode: 'keep',
    extMode: 'keep',
  });

  // 与界面提示共用，保证「写清规则顺序」只有一份文案。
  const RULE_ORDER_HINT = '规则顺序：Maya 取 base → 查找替换 → 大小写 → 添加前缀 → 添加后缀 → 序号编号 → 扩展名规范化';

  const RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  const INVALID_CHAR_RE = /[\\/:*?"<>|\u0000-\u001f]/;

  function toInt(value, fallback, min, max) {
    if (value === '' || value === null || value === undefined) return fallback;
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    const v = Math.round(n);
    if (v < min) return min;
    if (v > max) return max;
    return v;
  }

  function pickEnum(value, list, fallback) {
    return list.indexOf(value) >= 0 ? value : fallback;
  }

  /** 把任意输入补齐并夹紧为合法规则对象（不修改入参）。 */
  function normalizeRenameRules(input) {
    const src = input && typeof input === 'object' ? input : {};
    return {
      find: src.find === null || src.find === undefined ? '' : String(src.find),
      replace: src.replace === null || src.replace === undefined ? '' : String(src.replace),
      regex: !!src.regex,
      caseSensitive: !!src.caseSensitive,
      prefix: src.prefix === null || src.prefix === undefined ? '' : String(src.prefix),
      suffix: src.suffix === null || src.suffix === undefined ? '' : String(src.suffix),
      numberEnabled: !!src.numberEnabled,
      numberStart: toInt(src.numberStart, 1, -999999, 999999),
      numberStep: toInt(src.numberStep, 1, 1, 9999),
      numberPadding: toInt(src.numberPadding, 4, 1, 8),
      numberPosition: pickEnum(src.numberPosition, ['prefix', 'suffix'], 'suffix'),
      maya: !!src.maya,
      mayaBase: src.mayaBase === null || src.mayaBase === undefined ? '' : String(src.mayaBase),
      caseMode: pickEnum(src.caseMode, ['keep', 'lower', 'upper'], 'keep'),
      extMode: pickEnum(src.extMode, ['keep', 'lower', 'upper'], 'keep'),
    };
  }

  /** 拆出文件名与扩展名（ext 不含点）；.gitignore 视为无扩展名，name. 的末尾点留在 base 里以便被无效名检测拦下。 */
  function splitFileName(fileName) {
    const name = fileName === null || fileName === undefined ? '' : String(fileName);
    const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
    const leaf = slash >= 0 ? name.slice(slash + 1) : name;
    const dot = leaf.lastIndexOf('.');
    if (dot <= 0 || dot === leaf.length - 1) return { base: leaf, ext: '' };
    return { base: leaf.slice(0, dot), ext: leaf.slice(dot + 1) };
  }

  function joinFileName(base, ext) {
    return ext ? base + '.' + ext : base;
  }

  /**
   * Maya 序列取 base：去掉文件名末尾的帧号数字（连同 . _ - 空格分隔符）。
   * 例：shot.0100 → shot；shot_0100 → shot；shot0100 → shot；shot_v2_0010 → shot_v2；0100 → ''。
   */
  function deriveMayaBase(base) {
    let s = base === null || base === undefined ? '' : String(base);
    s = s.replace(/\d+$/, '');
    s = s.replace(/[._\-\s]+$/, '');
    return s;
  }

  /** 序号补零：负数保留负号，超出位数的数字不截断。 */
  function formatSequenceNumber(value, padding) {
    const raw = Number(value);
    const n = Number.isFinite(raw) ? Math.round(raw) : 0;
    const pad = toInt(padding, 4, 1, 8);
    const sign = n < 0 ? '-' : '';
    return sign + String(Math.abs(n)).padStart(pad, '0');
  }

  /** 自然序比较：数字段按数值比较（shot_2 在 shot_10 前），其余按不区分大小写比较。 */
  function naturalCompare(a, b) {
    const sa = a === null || a === undefined ? '' : String(a);
    const sb = b === null || b === undefined ? '' : String(b);
    if (sa === sb) return 0;
    const ax = sa.match(/\d+|\D+/g) || [];
    const bx = sb.match(/\d+|\D+/g) || [];
    const len = Math.min(ax.length, bx.length);
    for (let i = 0; i < len; i++) {
      const ca = ax[i];
      const cb = bx[i];
      const da = /^\d/.test(ca);
      const db = /^\d/.test(cb);
      if (da && db) {
        const na = ca.replace(/^0+/, '');
        const nb = cb.replace(/^0+/, '');
        if (na.length !== nb.length) return na.length - nb.length;
        if (na !== nb) return na < nb ? -1 : 1;
        if (ca.length !== cb.length) return ca.length - cb.length;
        continue;
      }
      const la = ca.toLowerCase();
      const lb = cb.toLowerCase();
      if (la !== lb) return la < lb ? -1 : 1;
      if (ca !== cb) return ca < cb ? -1 : 1;
    }
    if (ax.length !== bx.length) return ax.length - bx.length;
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  }

  function naturalSort(list) {
    return (Array.isArray(list) ? list.slice() : []).sort(naturalCompare);
  }

  /** Windows 文件名校验：空名、保留字符、结尾点/空格、保留设备名。 */
  function validateFileName(name) {
    if (typeof name !== 'string' || name === '') return { ok: false, reason: '文件名为空' };
    if (name.trim() === '') return { ok: false, reason: '文件名为空（不能只有空格）' };
    if (name === '.' || name === '..') return { ok: false, reason: '文件名不能为 . 或 ..' };
    const bad = name.match(INVALID_CHAR_RE);
    if (bad) {
      const ch = bad[0];
      const shown = ch.charCodeAt(0) < 32 ? '控制字符' : ch;
      return { ok: false, reason: '包含 Windows 保留字符 ' + shown + '（禁止 \\ / : * ? " < > |）' };
    }
    if (/[. ]$/.test(name)) return { ok: false, reason: '不能以点或空格结尾（Windows 会忽略末尾的点/空格）' };
    const stem = name.split('.')[0].replace(/\s+$/, '');
    if (RESERVED_NAME_RE.test(stem)) return { ok: false, reason: '使用了 Windows 保留设备名 ' + stem.toUpperCase() };
    return { ok: true, reason: '' };
  }

  function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * 应用整套规则到单个文件名；index 为列表位置（0 起），序号值 = start + index * step。
   * 返回 { ok, newName, error }；error 仅在正则为非法时出现（此时跳过查找替换，其余规则照常）。
   */
  function applyRenameRules(fileName, inputRules, index) {
    const rules = normalizeRenameRules(inputRules);
    const split = splitFileName(fileName);
    let base = split.base;
    let ext = split.ext;
    let error = '';

    // 1) Maya：先取 base（自定义 base 优先，否则去掉原文件名里的帧号数字）
    if (rules.maya) {
      const custom = rules.mayaBase.trim();
      if (custom) base = custom;
      else base = deriveMayaBase(base) || 'file';
    }

    // 2) 查找替换（只作用于 base，不改扩展名）
    if (rules.find !== '') {
      if (rules.regex) {
        try {
          const re = new RegExp(rules.find, rules.caseSensitive ? 'g' : 'gi');
          base = base.replace(re, rules.replace);
        } catch (err) {
          error = '正则表达式无效：' + (err && err.message ? err.message : String(err));
        }
      } else if (rules.caseSensitive) {
        base = base.split(rules.find).join(rules.replace);
      } else {
        base = base.replace(new RegExp(escapeRegExp(rules.find), 'gi'), () => rules.replace);
      }
    }

    // 3) 大小写（只改原文件名部分；前后缀按原样添加）
    if (rules.caseMode === 'lower') base = base.toLowerCase();
    else if (rules.caseMode === 'upper') base = base.toUpperCase();

    // 4) 前缀 / 5) 后缀（都在扩展名前）
    base = rules.prefix + base + rules.suffix;

    // 6) 序号编号：Maya 模式固定为 base.0001（忽略插入位置）；普通模式按插入位置直接拼接
    if (rules.maya || rules.numberEnabled) {
      const pos = Math.max(0, Math.trunc(Number(index) || 0));
      const value = rules.numberStart + pos * rules.numberStep;
      const num = formatSequenceNumber(value, rules.numberPadding);
      if (rules.maya) base = base + '.' + num;
      else if (rules.numberPosition === 'prefix') base = num + base;
      else base = base + num;
    }

    // 7) 扩展名规范化
    if (rules.extMode === 'lower') ext = ext.toLowerCase();
    else if (rules.extMode === 'upper') ext = ext.toUpperCase();

    return { ok: !error, newName: joinFileName(base, ext), error: error };
  }

  /** 冲突 / 重名比较用的路径键：统一斜杠、去尾部斜杠、小写（Windows 不区分大小写）。 */
  function targetKey(target) {
    return String(target === null || target === undefined ? '' : target)
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase();
  }

  function samePath(a, b) {
    return targetKey(a) === targetKey(b);
  }

  function leafName(target) {
    const s = String(target === null || target === undefined ? '' : target);
    const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
    return i >= 0 ? s.slice(i + 1) : s;
  }

  /**
   * 纯函数冲突检测（不访问文件系统）：
   * - invalid：新文件名不符合 Windows 规则，或目标路径的叶子不是新文件名；
   * - duplicate：同一批内两个目标路径相同（后者标冲突，提示与本批第 N 项重名）；
   * - copy 模式 same-source：目标与源文件相同（不覆盖源文件）；exists：目标已存在（exists 回调返回 true）；
   * - rename 模式 unchanged：新名与原文件名完全相同；exists：目标已存在且不是源文件自身（会覆盖）；
   *   仅大小写不同的重命名在 Windows 上是同一个文件，允许执行，不视为 exists。
   * options: { mode: 'copy'|'rename', exists?: (target, entry) => boolean }
   * 返回与 entries 等长的冲突数组（每项 [{ code, message }]）。
   */
  function detectTargetConflicts(entries, options) {
    const list = Array.isArray(entries) ? entries : [];
    const opts = options && typeof options === 'object' ? options : {};
    const mode = opts.mode === 'rename' ? 'rename' : 'copy';
    const exists =
      typeof opts.exists === 'function'
        ? opts.exists
        : function () {
            return false;
          };
    const seen = new Map();
    const results = [];
    for (let i = 0; i < list.length; i++) {
      const entry = list[i] || {};
      const source = entry.source === null || entry.source === undefined ? '' : String(entry.source);
      const target = entry.target === null || entry.target === undefined ? '' : String(entry.target);
      const newName = entry.newName !== null && entry.newName !== undefined ? String(entry.newName) : leafName(target);
      const conflicts = [];
      const validation = validateFileName(newName);
      let nameValid = validation.ok;
      if (!validation.ok) conflicts.push({ code: 'invalid', message: validation.reason });
      else if (leafName(target) !== newName) {
        nameValid = false;
        conflicts.push({ code: 'invalid', message: '目标路径的文件名与新文件名不一致' });
      }
      const key = targetKey(target);
      if (seen.has(key)) {
        conflicts.push({ code: 'duplicate', message: '与本批第 ' + (seen.get(key) + 1) + ' 项目标重名：' + newName });
      } else {
        seen.set(key, i);
      }
      if (!nameValid) {
        // 目标名本身无效时不再查询 exists / same-source，避免对非法路径做文件系统探测
      } else if (mode === 'copy') {
        if (samePath(source, target)) {
          conflicts.push({ code: 'same-source', message: '目标与源文件相同，不会覆盖源文件' });
        } else if (exists(target, entry)) {
          conflicts.push({ code: 'exists', message: '目标文件已存在，不会覆盖' });
        }
      } else if (source === target) {
        conflicts.push({ code: 'unchanged', message: '新文件名与原文件名相同' });
      } else if (!samePath(source, target) && exists(target, entry)) {
        conflicts.push({ code: 'exists', message: '目标文件已存在，直接重命名会覆盖，已阻止' });
      }
      results.push(conflicts);
    }
    return results;
  }

  return {
    DEFAULT_RENAME_RULES: DEFAULT_RENAME_RULES,
    RULE_ORDER_HINT: RULE_ORDER_HINT,
    normalizeRenameRules: normalizeRenameRules,
    splitFileName: splitFileName,
    joinFileName: joinFileName,
    deriveMayaBase: deriveMayaBase,
    formatSequenceNumber: formatSequenceNumber,
    naturalCompare: naturalCompare,
    naturalSort: naturalSort,
    validateFileName: validateFileName,
    applyRenameRules: applyRenameRules,
    targetKey: targetKey,
    samePath: samePath,
    leafName: leafName,
    detectTargetConflicts: detectTargetConflicts,
  };
});
