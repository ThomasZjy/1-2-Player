export interface PerfGateMetricDef {
  key: string;
  stat: 'p50' | 'p95';
}
export interface PerfBudget {
  budgetVersion: 1;
  approval: string;
  maxRegressionRatio: number;
  gateMetrics: PerfGateMetricDef[];
  absoluteBudgets: Record<string, number>;
  informationalMetrics?: string[];
}
export interface PerfMetricStats {
  min: number;
  p50: number;
  p95: number;
  max: number;
  n: number;
  stdev?: number;
}
export interface PerfBaseline {
  baselineVersion: 1;
  generatedAt?: string;
  baseCommit: string;
  buildHash: string;
  envFingerprint: Record<string, unknown>;
  scriptHash: string;
  fixturesHash: string;
  dirty: boolean;
  generatedClean: boolean;
  metrics: Record<string, PerfMetricStats>;
  samples?: Record<string, number[]>;
}
export interface PerfCandidateReport {
  head?: string;
  dirty?: boolean;
  buildHash: string;
  envFingerprint: Record<string, unknown>;
  scriptHash: string;
  fixturesHash: string;
  metrics: Record<string, PerfMetricStats>;
  baselineUsed?: { baselineSha256?: string };
}
export interface PerfGateReason {
  code: string;
  message: string;
  metric?: string;
  stat?: string;
  actual?: number;
  limit?: number;
  baseline?: number;
  ratio?: number;
}
export interface PerfGateMetricResult {
  key: string;
  stat: 'p50' | 'p95';
  actual: number;
  baseline: number;
  absoluteLimit: number;
  regressionLimit: number;
  limit: number;
  ratio: number | string;
  ok: boolean;
}
export interface PerfGateResult {
  ok: boolean;
  blocked: boolean;
  status: 'pass' | 'incomparable' | 'over-budget';
  reasons: PerfGateReason[];
  metrics: PerfGateMetricResult[];
}
export interface PerfGateInput {
  budget: PerfBudget;
  baseline: PerfBaseline;
  candidate: PerfCandidateReport;
  scriptHash?: string;
  fixturesHash?: string;
  baselineAncestor?: boolean;
  dirty?: boolean;
  baselineSha256?: string;
}
export function evaluatePerfGate(input: PerfGateInput): PerfGateResult;
export function stableStringify(value: unknown): string;
