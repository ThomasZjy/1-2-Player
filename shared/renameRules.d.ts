/** 批量改名规则与纯函数类型（shared/renameRules.js）。 */

export type RenameCaseMode = 'keep' | 'lower' | 'upper';
export type RenameExtMode = 'keep' | 'lower' | 'upper';
export type RenameNumberPosition = 'prefix' | 'suffix';
export type RenameMode = 'copy' | 'rename';

export interface RenameRules {
  /** 查找文本；regex 为 true 时是正则源码 */
  find: string;
  replace: string;
  regex: boolean;
  caseSensitive: boolean;
  prefix: string;
  suffix: string;
  numberEnabled: boolean;
  numberStart: number;
  numberStep: number;
  numberPadding: number;
  numberPosition: RenameNumberPosition;
  /** Maya 点号序列：base.0001.ext（开启后等价于强制编号，忽略 numberPosition） */
  maya: boolean;
  /** 非空时覆盖 Maya 推导出的 base；为空时从原文件名去掉末尾数字推导 */
  mayaBase: string;
  caseMode: RenameCaseMode;
  extMode: RenameExtMode;
}

export const DEFAULT_RENAME_RULES: Readonly<RenameRules>;
export const RULE_ORDER_HINT: string;

export function normalizeRenameRules(input?: Partial<RenameRules> | Record<string, unknown> | null): RenameRules;
export function splitFileName(fileName: string): { base: string; ext: string };
export function joinFileName(base: string, ext: string): string;
export function deriveMayaBase(base: string): string;
export function formatSequenceNumber(value: number, padding: number): string;
export function naturalCompare(a: string, b: string): number;
export function naturalSort<T extends string>(list: readonly T[]): T[];
export function validateFileName(name: string): { ok: boolean; reason: string };
export function applyRenameRules(fileName: string, rules?: Partial<RenameRules> | null, index?: number): { ok: boolean; newName: string; error: string };
export function targetKey(target: string): string;
export function samePath(a: string, b: string): boolean;
export function leafName(target: string): string;

export type RenameConflictCode = 'invalid' | 'duplicate' | 'exists' | 'same-source' | 'unchanged' | 'rule' | 'source';
export type PureRenameConflictCode = 'invalid' | 'duplicate' | 'exists' | 'same-source' | 'unchanged';

export interface RenameConflict {
  code: RenameConflictCode;
  message: string;
}

export interface RenameConflictEntry {
  source: string;
  target: string;
  newName?: string;
}

export interface DetectTargetConflictsOptions {
  mode?: RenameMode;
  exists?: (target: string, entry: RenameConflictEntry) => boolean;
}

export function detectTargetConflicts(entries: RenameConflictEntry[], options?: DetectTargetConflictsOptions): RenameConflict[][];

/* ---------- 主进程 IPC 载荷 / 预览计划 / 执行结果 ---------- */

export interface RenameFileEntry {
  /** 源文件绝对路径 */
  path: string;
  /** 添加来源根目录（保留相对目录结构时用）；缺省为文件所在目录 */
  root?: string;
}

export interface RenameCheckPayload {
  files: RenameFileEntry[];
  rules?: Partial<RenameRules> | null;
  /** 默认 copy */
  mode?: RenameMode;
  /** 复制输出目录；为空表示复制到源文件同目录；rename 模式忽略 */
  outputDir?: string;
  /** 复制到 outputDir 时是否保留来源相对目录结构；默认 true */
  keepStructure?: boolean;
  /** 是否跳过冲突项；默认 false（有冲突则整批禁止执行） */
  skipConflicts?: boolean;
}

export interface RenameExecutePayload extends RenameCheckPayload {
  /** 直接重命名时必须显式为 true（二次确认） */
  confirmRename?: boolean;
}

export interface RenamePlanItem {
  id: string;
  source: string;
  sourceName: string;
  sourceRoot: string;
  sourceRel: string;
  newName: string;
  target: string;
  rel: string;
  conflicts: RenameConflict[];
  willSkip: boolean;
  ruleError: string;
}

export interface RenamePlanSummary {
  total: number;
  /** 无冲突的项数 */
  ok: number;
  /** 有任一冲突（含规则错误 / 源缺失）的项数 */
  conflicts: number;
  duplicates: number;
  exists: number;
  invalid: number;
  sameSource: number;
  unchanged: number;
  ruleErrors: number;
  missingSources: number;
  /** skipConflicts 为 true 时将被跳过的冲突项数 */
  skipped: number;
  /** 本次执行将处理的项数（0 表示不可执行） */
  willRun: number;
  canExecute: boolean;
  mode: RenameMode;
  /** 解析后的输出目录（仅 copy 且选择了目录时非空） */
  outputDir: string;
  keepStructure: boolean;
  skipConflicts: boolean;
  targetLabel: string;
}

export interface RenamePlan {
  items: RenamePlanItem[];
  summary: RenamePlanSummary;
  mode: RenameMode;
  outputDir: string;
  keepStructure: boolean;
  skipConflicts: boolean;
}

export type RenameExecuteStatus = 'ok' | 'failed' | 'skipped';

export interface RenameExecuteItem {
  id: string;
  source: string;
  sourceName: string;
  newName: string;
  target: string;
  rel: string;
  status: RenameExecuteStatus;
  message: string;
}

export interface RenameExecuteResult {
  ok: boolean;
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  items: RenameExecuteItem[];
  message: string;
  mode: RenameMode;
  outputDir: string;
  /** 可在资源管理器中打开的输出目录 */
  openDir: string;
}

export interface RenamePickFolderResult {
  root: string;
  files: RenameFileEntry[];
}
