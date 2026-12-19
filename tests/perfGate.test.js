'use strict';
const assert = require('node:assert');
const { test } = require('node:test');
const { evaluatePerfGate, stableStringify } = require('../shared/perfGate.js');

function budget(over = {}) {
  return {
    budgetVersion: 1,
    approval: 'proposed-pending-user-confirmation',
    maxRegressionRatio: 0.1,
    gateMetrics: [
      { key: 'startupShellMs', stat: 'p50' },
      { key: 'preview1080p4TrackPresentedMs', stat: 'p95' },
    ],
    absoluteBudgets: { startupShellMs: 600, preview1080p4TrackPresentedMs: 40 },
    informationalMetrics: ['normalizeProjectMs'],
    ...over,
  };
}
function baseline(over = {}) {
  return {
    baselineVersion: 1,
    generatedAt: '2026-12-18T00:00:00.000Z',
    baseCommit: 'aaaaaaa',
    buildHash: 'base-build',
    envFingerprint: {
      platform: 'win32',
      arch: 'x64',
      cpuModel: 'cpu',
      cores: 8,
      totalMemGB: 16,
      electron: '1',
      chrome: '2',
      node: 'v24',
    },
    scriptHash: 'script-1',
    fixturesHash: 'fixtures-1',
    dirty: false,
    generatedClean: true,
    samples: { startupShellMs: [1, 2, 3] },
    metrics: {
      startupShellMs: { min: 380, p50: 400, p95: 440, max: 440, n: 10 },
      preview1080p4TrackPresentedMs: { min: 13, p50: 14, p95: 15, max: 16, n: 30 },
    },
    ...over,
  };
}
function candidate(over = {}) {
  return {
    head: 'bbbbbbb',
    dirty: false,
    buildHash: 'cand-build',
    envFingerprint: {
      node: 'v24',
      chrome: '2',
      electron: '1',
      totalMemGB: 16,
      cores: 8,
      cpuModel: 'cpu',
      arch: 'x64',
      platform: 'win32',
    },
    scriptHash: 'script-1',
    fixturesHash: 'fixtures-1',
    metrics: {
      startupShellMs: { min: 390, p50: 410, p95: 430, max: 440, n: 10 },
      preview1080p4TrackPresentedMs: { min: 13, p50: 14, p95: 16, max: 17, n: 30 },
    },
    baselineUsed: { baselineSha256: 'sha-1' },
    ...over,
  };
}
function input(over = {}) {
  return {
    budget: budget(),
    baseline: baseline(),
    candidate: candidate(),
    scriptHash: 'script-1',
    fixturesHash: 'fixtures-1',
    baselineAncestor: true,
    dirty: false,
    baselineSha256: 'sha-1',
    ...over,
  };
}
function codes(result) {
  return result.reasons.map((r) => r.code);
}

test('perfGate: within budget and regression ratio passes', () => {
  const r = evaluatePerfGate(input());
  assert.equal(r.ok, true);
  assert.equal(r.blocked, false);
  assert.equal(r.status, 'pass');
  assert.deepEqual(r.reasons, []);
  assert.equal(r.metrics.length, 2);
  assert.equal(r.metrics[0].key, 'startupShellMs');
  assert.equal(r.metrics[0].ok, true);
  assert.equal(r.metrics[0].actual, 410);
  assert.equal(r.metrics[0].limit, 440);
});

test('perfGate: boundary equal to limit passes; env key order does not matter', () => {
  const r = evaluatePerfGate(
    input({
      candidate: candidate({ metrics: { startupShellMs: { p50: 440 }, preview1080p4TrackPresentedMs: { p95: 16.5 } } }),
    }),
  );
  assert.equal(r.ok, true);
  assert.equal(r.metrics[0].actual, 440);
  assert.equal(r.metrics[0].ok, true);
  assert.equal(stableStringify({ a: 1, b: 2 }), stableStringify({ b: 2, a: 1 }));
});

test('perfGate: absolute budget exceeded blocks', () => {
  const r = evaluatePerfGate(
    input({
      candidate: candidate({ metrics: { startupShellMs: { p50: 650 }, preview1080p4TrackPresentedMs: { p95: 15 } } }),
    }),
  );
  assert.equal(r.ok, false);
  assert.equal(r.blocked, true);
  assert.equal(r.status, 'over-budget');
  assert.ok(codes(r).includes('ABSOLUTE_BUDGET_EXCEEDED'));
  assert.equal(r.metrics[0].ok, false);
});

test('perfGate: relative regression above maxRegressionRatio blocks even under absolute budget', () => {
  const r = evaluatePerfGate(
    input({
      candidate: candidate({ metrics: { startupShellMs: { p50: 441 }, preview1080p4TrackPresentedMs: { p95: 15 } } }),
    }),
  );
  assert.equal(r.ok, false);
  assert.equal(r.status, 'over-budget');
  assert.ok(codes(r).includes('REGRESSION_EXCEEDED'));
  const reason = r.reasons.find((x) => x.code === 'REGRESSION_EXCEEDED');
  assert.equal(reason.metric, 'startupShellMs');
  assert.equal(reason.actual, 441);
  assert.equal(reason.baseline, 400);
  assert.equal(reason.limit, 440);
  assert.equal(reason.ratio, 1.1025);
  assert.equal(r.metrics[0].ok, false);
});

test('perfGate: environment fingerprint mismatch is incomparable and skips numeric comparison', () => {
  const r = evaluatePerfGate(
    input({
      candidate: candidate({
        envFingerprint: {
          platform: 'win32',
          arch: 'x64',
          cpuModel: 'other',
          cores: 8,
          totalMemGB: 16,
          electron: '1',
          chrome: '2',
          node: 'v24',
        },
        metrics: { startupShellMs: { p50: 99999 } },
      }),
    }),
  );
  assert.equal(r.ok, false);
  assert.equal(r.status, 'incomparable');
  assert.deepEqual(codes(r), ['ENV_MISMATCH']);
  assert.deepEqual(r.metrics, []);
});

test('perfGate: script hash and fixture hash mismatches block', () => {
  let r = evaluatePerfGate(input({ scriptHash: 'script-2' }));
  assert.equal(r.status, 'incomparable');
  assert.ok(codes(r).includes('SCRIPT_HASH_MISMATCH'));
  r = evaluatePerfGate(input({ fixture: undefined, baseline: baseline({ fixturesHash: 'fixtures-2' }) }));
  assert.ok(codes(r).includes('FIXTURES_HASH_MISMATCH'));
  r = evaluatePerfGate(input({ fixturesHash: 'fixtures-9' }));
  assert.ok(codes(r).includes('FIXTURES_HASH_MISMATCH'));
});

test('perfGate: baseline must be clean, complete, and an ancestor of HEAD', () => {
  let r = evaluatePerfGate(input({ baselineAncestor: false }));
  assert.ok(codes(r).includes('BASELINE_NOT_ANCESTOR'));
  r = evaluatePerfGate(input({ baseline: baseline({ generatedClean: false }) }));
  assert.ok(codes(r).includes('BASELINE_NOT_CLEAN'));
  r = evaluatePerfGate(input({ baseline: baseline({ dirty: true }) }));
  assert.ok(codes(r).includes('BASELINE_NOT_CLEAN'));
  r = evaluatePerfGate(input({ baseline: baseline({ buildHash: '' }) }));
  assert.ok(codes(r).includes('BASELINE_META_MISSING'));
  r = evaluatePerfGate(input({ baseline: baseline({ baseCommit: '' }) }));
  assert.ok(codes(r).includes('BASELINE_META_MISSING'));
});

test('perfGate: dirty candidate, missing candidate buildHash and baseline sha mismatch block', () => {
  let r = evaluatePerfGate(input({ dirty: true }));
  assert.ok(codes(r).includes('CANDIDATE_DIRTY'));
  r = evaluatePerfGate(input({ candidate: candidate({ buildHash: '' }) }));
  assert.ok(codes(r).includes('CANDIDATE_BUILD_HASH_MISSING'));
  r = evaluatePerfGate(input({ baselineSha256: 'sha-2' }));
  assert.ok(codes(r).includes('BASELINE_SHA_MISMATCH'));
  r = evaluatePerfGate(input({ candidate: candidate({ baselineUsed: undefined }) }));
  assert.ok(codes(r).includes('BASELINE_SHA_MISMATCH'));
});

test('perfGate: missing gate metric in baseline/candidate/budget is incomparable', () => {
  let r = evaluatePerfGate(input({ baseline: baseline({ metrics: { startupShellMs: { p50: 400 } } }) }));
  assert.equal(r.status, 'incomparable');
  assert.ok(codes(r).includes('BASELINE_MISSING_METRIC'));
  r = evaluatePerfGate(input({ candidate: candidate({ metrics: { startupShellMs: { p50: 410 } } }) }));
  assert.ok(codes(r).includes('CANDIDATE_MISSING_METRIC'));
  r = evaluatePerfGate(input({ budget: budget({ absoluteBudgets: { startupShellMs: 600 } }) }));
  assert.ok(codes(r).includes('BUDGET_MISSING_METRIC'));
  assert.deepEqual(r.metrics, []);
});

test('perfGate: invalid inputs and malformed budget are rejected', () => {
  let r = evaluatePerfGate(undefined);
  assert.equal(r.ok, false);
  assert.equal(r.status, 'incomparable');
  assert.ok(codes(r).includes('CANDIDATE_INVALID'));
  r = evaluatePerfGate(input({ budget: budget({ budgetVersion: 2 }) }));
  assert.ok(codes(r).includes('BUDGET_INVALID'));
  r = evaluatePerfGate(input({ baseline: baseline({ baselineVersion: 2 }) }));
  assert.ok(codes(r).includes('BASELINE_INVALID'));
  r = evaluatePerfGate(input({ budget: budget({ maxRegressionRatio: -1 }) }));
  assert.ok(codes(r).includes('BUDGET_INVALID'));
  r = evaluatePerfGate(input({ budget: budget({ gateMetrics: [] }) }));
  assert.ok(codes(r).includes('BUDGET_INVALID'));
});

test('perfGate: probes both stats when p50 and p95 are gated for the same metric', () => {
  const b = budget({
    gateMetrics: [
      { key: 'startupShellMs', stat: 'p50' },
      { key: 'startupShellMs', stat: 'p95' },
    ],
    absoluteBudgets: { startupShellMs: 600 },
  });
  const r = evaluatePerfGate(
    input({
      budget: b,
      candidate: candidate({
        metrics: { startupShellMs: { p50: 410, p95: 500 }, preview1080p4TrackPresentedMs: { p95: 15 } },
      }),
    }),
  );
  assert.equal(r.ok, false);
  assert.equal(r.metrics.length, 2);
  assert.equal(r.metrics[1].stat, 'p95');
  assert.equal(r.metrics[1].actual, 500);
  assert.ok(codes(r).includes('REGRESSION_EXCEEDED'));
});

test('perfGate: aggregates multiple reasons and precomputed totals are not needed', () => {
  const r = evaluatePerfGate(
    input({
      dirty: true,
      baselineAncestor: false,
      candidate: candidate({ metrics: { startupShellMs: { p50: 700 }, preview1080p4TrackPresentedMs: { p95: 50 } } }),
    }),
  );
  assert.equal(r.status, 'incomparable');
  assert.ok(r.reasons.length >= 2);
  assert.deepEqual(r.metrics, []);
});

test('perfGate: per-metric maxRegressionRatio overrides global ratio and is validated', () => {
  const b = budget({
    maxRegressionRatio: 0.1,
    gateMetrics: [
      { key: 'startupShellMs', stat: 'p50', maxRegressionRatio: 0.25 },
      { key: 'preview1080p4TrackPresentedMs', stat: 'p95' },
    ],
    absoluteBudgets: { startupShellMs: 1500, preview1080p4TrackPresentedMs: 50 },
  });
  let r = evaluatePerfGate(
    input({
      budget: b,
      candidate: candidate({
        metrics: { startupShellMs: { p50: 500 }, preview1080p4TrackPresentedMs: { p95: 16.4 } },
      }),
    }),
  );
  assert.equal(r.ok, true);
  assert.equal(r.metrics[0].regressionRatio, 0.25);
  assert.equal(r.metrics[0].regressionLimit, 500);
  assert.equal(r.metrics[1].regressionRatio, 0.1);
  assert.equal(r.metrics[1].regressionLimit, 16.5);

  // 启动 25% 内通过；预览仍按全局 10%：16.6 > 16.5 回退阻断。
  r = evaluatePerfGate(
    input({
      budget: b,
      candidate: candidate({
        metrics: { startupShellMs: { p50: 500 }, preview1080p4TrackPresentedMs: { p95: 16.6 } },
      }),
    }),
  );
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('REGRESSION_EXCEEDED'));
  assert.deepEqual(
    r.reasons.map((x) => x.metric),
    ['preview1080p4TrackPresentedMs'],
  );

  // 启动超过该指标 25% 上限同样阻断。
  r = evaluatePerfGate(
    input({
      budget: b,
      candidate: candidate({
        metrics: { startupShellMs: { p50: 501 }, preview1080p4TrackPresentedMs: { p95: 16 } },
      }),
    }),
  );
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('REGRESSION_EXCEEDED'));
  assert.equal(r.reasons[0].metric, 'startupShellMs');

  r = evaluatePerfGate(
    input({
      budget: budget({
        gateMetrics: [{ key: 'startupShellMs', stat: 'p50', maxRegressionRatio: -0.1 }],
      }),
    }),
  );
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('BUDGET_INVALID'));
});
