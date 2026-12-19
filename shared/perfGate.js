(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PerfGate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // P3b 性能门禁纯逻辑：只比较候选报告与预算/参考基线，不读文件、不起进程、不写任何东西。
  // 语义见 ADR-0007 §4：先判"可比性"（环境指纹、脚本/fixture 哈希、基线元数据、祖先、干净工作区、
  // baselineSha256），任何不可比都 blocked 且不比较数值；可比时才比绝对预算与相对回退。

  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    var keys = Object.keys(value).sort();
    return (
      '{' +
      keys
        .map(function (k) {
          return JSON.stringify(k) + ':' + stableStringify(value[k]);
        })
        .join(',') +
      '}'
    );
  }

  function finite(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function evaluatePerfGate(input) {
    var opts = input || {};
    var budget = opts.budget;
    var baseline = opts.baseline;
    var candidate = opts.candidate;
    var reasons = [];
    var metrics = [];

    function blocked(code, message, extra) {
      var item = { code: code, message: message };
      if (extra) for (var k in extra) item[k] = extra[k];
      reasons.push(item);
    }

    if (!budget || typeof budget !== 'object' || budget.budgetVersion !== 1) {
      blocked('BUDGET_INVALID', '预算 fixture 缺失或版本不支持（需要 budgetVersion:1）。');
    }
    if (!baseline || typeof baseline !== 'object' || baseline.baselineVersion !== 1) {
      blocked('BASELINE_INVALID', '参考基线缺失或版本不支持（需要 baselineVersion:1）。');
    }
    if (!candidate || typeof candidate !== 'object') {
      blocked('CANDIDATE_INVALID', '候选报告缺失或不是对象。');
    }
    if (reasons.length > 0)
      return { ok: false, blocked: true, status: 'incomparable', reasons: reasons, metrics: metrics };

    if (baseline.generatedClean !== true || baseline.dirty !== false) {
      blocked('BASELINE_NOT_CLEAN', '参考基线不是在干净工作区生成的（generatedClean 须为 true 且 dirty:false）。');
    }
    if (
      typeof baseline.baseCommit !== 'string' ||
      !baseline.baseCommit ||
      typeof baseline.buildHash !== 'string' ||
      !baseline.buildHash
    ) {
      blocked('BASELINE_META_MISSING', '参考基线缺少 baseCommit 或 buildHash 元数据。');
    }
    if (opts.baselineAncestor !== true) {
      blocked('BASELINE_NOT_ANCESTOR', '参考基线的 baseCommit 不是当前 HEAD 的祖先，无法比较。');
    }
    if (opts.dirty === true) {
      blocked('CANDIDATE_DIRTY', '候选工作区不干净，无法比较；请先提交或清理改动。');
    }
    if (typeof candidate.buildHash !== 'string' || !candidate.buildHash) {
      blocked('CANDIDATE_BUILD_HASH_MISSING', '候选报告缺少 buildHash，无法比较。');
    }
    if (stableStringify(candidate.envFingerprint) !== stableStringify(baseline.envFingerprint)) {
      blocked('ENV_MISMATCH', '环境指纹与参考基线不一致（CPU/内存/系统/Electron/Chrome/Node 等），不可比。');
    }
    if (!opts.scriptHash || candidate.scriptHash !== baseline.scriptHash || opts.scriptHash !== baseline.scriptHash) {
      blocked('SCRIPT_HASH_MISMATCH', 'bench 脚本哈希与参考基线不一致，不可比；脚本改动需重新生成基线。');
    }
    if (
      !opts.fixturesHash ||
      candidate.fixturesHash !== baseline.fixturesHash ||
      opts.fixturesHash !== baseline.fixturesHash
    ) {
      blocked('FIXTURES_HASH_MISMATCH', '性能 fixture 哈希与参考基线不一致，不可比。');
    }
    if (
      opts.baselineSha256 &&
      (!candidate.baselineUsed || candidate.baselineUsed.baselineSha256 !== opts.baselineSha256)
    ) {
      blocked('BASELINE_SHA_MISMATCH', '候选报告记录的 baselineSha256 与当前基线文件哈希不一致，不可比。');
    }

    var gateMetrics = Array.isArray(budget.gateMetrics) ? budget.gateMetrics : [];
    if (gateMetrics.length === 0) {
      blocked('BUDGET_INVALID', '预算 fixture 没有 gateMetrics。');
    }
    if (!finite(budget.maxRegressionRatio) || budget.maxRegressionRatio < 0) {
      blocked('BUDGET_INVALID', '预算 fixture 的 maxRegressionRatio 不是非负有限数。');
    }
    if (reasons.length > 0)
      return { ok: false, blocked: true, status: 'incomparable', reasons: reasons, metrics: metrics };

    for (var i = 0; i < gateMetrics.length; i++) {
      var def = gateMetrics[i] || {};
      var key = def.key;
      var stat = def.stat || 'p50';
      var baseMetric = baseline.metrics && baseline.metrics[key];
      var baseValue = baseMetric && baseMetric[stat];
      var actual = candidate.metrics && candidate.metrics[key] && candidate.metrics[key][stat];
      var absolute = budget.absoluteBudgets && budget.absoluteBudgets[key];
      if (stat !== 'p50' && stat !== 'p95') {
        blocked('BASELINE_MISSING_METRIC', '门禁指标 ' + key + ' 的统计量非法：' + stat, { metric: key });
        continue;
      }
      if (!finite(baseValue)) {
        blocked('BASELINE_MISSING_METRIC', '参考基线缺少门禁指标 ' + key + '.' + stat, { metric: key });
        continue;
      }
      if (!finite(actual)) {
        blocked('CANDIDATE_MISSING_METRIC', '候选报告缺少门禁指标 ' + key + '.' + stat, { metric: key });
        continue;
      }
      if (!finite(absolute)) {
        blocked('BUDGET_MISSING_METRIC', '预算缺少门禁指标 ' + key + ' 的绝对上限', { metric: key });
      }
      if (def.maxRegressionRatio !== undefined && (!finite(def.maxRegressionRatio) || def.maxRegressionRatio < 0)) {
        blocked('BUDGET_INVALID', '门禁指标 ' + key + ' 的 maxRegressionRatio 不是非负有限数。', { metric: key });
      }
    }
    if (reasons.length > 0)
      return { ok: false, blocked: true, status: 'incomparable', reasons: reasons, metrics: metrics };

    for (var j = 0; j < gateMetrics.length; j++) {
      var d = gateMetrics[j];
      var k = d.key;
      var s = d.stat || 'p50';
      var b = baseline.metrics[k][s];
      var a = candidate.metrics[k][s];
      var absLimit = budget.absoluteBudgets[k];
      var regRatio = finite(d.maxRegressionRatio) ? d.maxRegressionRatio : budget.maxRegressionRatio;
      var regressionLimit = Math.round(b * (1 + regRatio) * 10000) / 10000;
      var limit = Math.min(absLimit, regressionLimit);
      var ratio = b > 0 ? a / b : a === 0 ? 1 : Infinity;
      var rowOk = a <= limit;
      if (a > absLimit) {
        blocked(
          'ABSOLUTE_BUDGET_EXCEEDED',
          k + '.' + s + ' = ' + a + 'ms 超过绝对预算 ' + absLimit + 'ms（baseline ' + b + 'ms）',
          { metric: k, stat: s, actual: a, limit: absLimit, baseline: b, ratio: ratio },
        );
      }
      if (a > regressionLimit) {
        blocked(
          'REGRESSION_EXCEEDED',
          k +
            '.' +
            s +
            ' = ' +
            a +
            'ms 超过相对上限 ' +
            Math.round(regressionLimit * 100) / 100 +
            'ms（baseline ' +
            b +
            'ms × ' +
            (1 + regRatio) +
            '，比例 ' +
            Math.round(ratio * 1000) / 1000 +
            '）',
          { metric: k, stat: s, actual: a, limit: regressionLimit, baseline: b, ratio: ratio },
        );
      }
      metrics.push({
        key: k,
        stat: s,
        actual: a,
        baseline: b,
        absoluteLimit: absLimit,
        regressionRatio: regRatio,
        regressionLimit: regressionLimit,
        limit: limit,
        ratio: ratio === Infinity ? 'Infinity' : Math.round(ratio * 1000) / 1000,
        ok: rowOk,
      });
    }

    var ok = reasons.length === 0;
    return { ok: ok, blocked: !ok, status: ok ? 'pass' : 'over-budget', reasons: reasons, metrics: metrics };
  }

  return { evaluatePerfGate: evaluatePerfGate, stableStringify: stableStringify };
});
