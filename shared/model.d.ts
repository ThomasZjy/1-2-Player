/** 共享素材序列模型（shared/model.js）：命名解析、分组、时间线与导出范围纯函数。 */

export interface ModelFile {
  name: string;
}

export interface NamingRulePattern {
  regex: string;
  prefixGroup?: number;
  frameGroup?: number;
}

export interface NamingRule extends NamingRulePattern {
  id: string;
  label: string;
}

export const SUPPORTED_EXTENSIONS: string[];
export const NAMING_RULES: readonly NamingRule[];

export function extOf(name: string): string;
export function baseOf(name: string): string;

export interface ParsedFile<T extends ModelFile = ModelFile> {
  matched: true;
  file: T;
  prefix: string;
  frameNumber: number;
  frameText: string;
}

export interface UnmatchedFile {
  matched: false;
  error?: string;
}

export type ParseResult<T extends ModelFile = ModelFile> = ParsedFile<T> | UnmatchedFile;

export function parseWithRule<T extends ModelFile>(file: T, rule: NamingRulePattern): ParseResult<T>;

export interface FileGroup<T extends ModelFile = ModelFile> {
  prefix: string;
  entries: ParsedFile<T>[];
  files: T[];
  count: number;
  firstFrame: number;
  lastFrame: number;
  span: number;
  missingFrames: number[];
  missingCount: number;
  duplicates: number[];
  tooLarge: boolean;
}

export interface FileAnalysis<T extends ModelFile = ModelFile> {
  groups: FileGroup<T>[];
  unmatched: T[];
  warnings: string[];
  rule: NamingRulePattern;
}

export function analyzeFiles<T extends ModelFile>(files: readonly T[], rule: NamingRulePattern): FileAnalysis<T>;
export function findGroup<T extends ModelFile>(groups: readonly FileGroup<T>[], prefix: string): FileGroup<T> | null;

export interface FpsInfo {
  num: number;
  den: number;
  value: number;
  /** 传给 ffmpeg 的帧率参数（如 `24000/1001`）。 */
  arg: string;
}

/** 支持 `23.976`/`29.97`/`59.94`、`num/den` 与数字文本；无法解析时回退 24。 */
export function parseFps(value?: number | string | null): FpsInfo;

export interface TimelineAsset {
  id: string;
  frameNumber: number;
}

export interface TimelineSequence<A extends TimelineAsset = TimelineAsset> {
  firstFrame: number;
  lastFrame: number;
  defaultHold?: number | null;
  assets?: readonly A[] | null;
}

export interface TimelineSlot<A extends TimelineAsset = TimelineAsset> {
  index: number;
  frameNumber: number;
  assetId: string | null;
  asset: A | null;
  missing: boolean;
  hold: number;
  start: number;
  end: number;
}

export interface SequenceTimeline<A extends TimelineAsset = TimelineAsset> {
  sequence: TimelineSequence<A>;
  slots: TimelineSlot<A>[];
  imageSlots: TimelineSlot<A>[];
  totalFrames: number;
  frameToSlot: number[];
  /** 帧 → slot；空时间线返回 null；非有限帧（如 NaN）实际返回 undefined（按 `| null | undefined` 处理）。 */
  slotAt(frame: number): TimelineSlot<A> | null | undefined;
  nextImageStart(frame: number): number | null;
  prevImageStart(frame: number): number | null;
  nearestPreviousAsset(frame: number): TimelineSlot<A> | null;
  assetStartFrame(assetId: string): number | null;
}

export function buildTimeline<A extends TimelineAsset>(
  sequence: TimelineSequence<A>,
  holds?: Record<string, number | string | null | undefined> | null,
): SequenceTimeline<A>;

export type RangeMode = 'all' | 'loop' | 'selection';

export interface LoopRange {
  in?: number | null;
  out?: number | null;
}

export interface ResolveRangeOptions {
  loop?: LoopRange | null;
  selection?: ReadonlySet<string> | null;
}

export interface ResolvedRange {
  start: number;
  end: number;
  total: number;
}

export interface RangeError {
  error: string;
}

/** 未知 mode、空时间线、无效循环/选择均返回 `{ error }`（不抛错）。 */
export function resolveRange<A extends TimelineAsset>(
  mode: RangeMode | (string & {}),
  timeline: SequenceTimeline<A>,
  options?: ResolveRangeOptions | null,
): ResolvedRange | RangeError;

export interface ExportRange {
  start: number;
  end: number;
}

export interface ExportFramePlan<A extends TimelineAsset = TimelineAsset> {
  timelineFrame: number;
  slot: TimelineSlot<A>;
  asset: A | null;
  missing: boolean;
}

/** 要求 timeline 非空且 range 来自有效 `resolveRange`（或等价合法区间）；空 timeline 时 `slotAt` 返回 null、读取 `slot.asset` 会抛 TypeError（不返回空数组；调用方先用 `resolveRange` 校验）。 */
export function buildExportPlan<A extends TimelineAsset>(
  timeline: SequenceTimeline<A>,
  range: ExportRange,
): ExportFramePlan<A>[];

export interface TimelineSummary {
  sourceFrames: number;
  missingFrames: number;
  images: number;
  totalFrames: number;
}

export function summarize<A extends TimelineAsset>(sequence: unknown, timeline: SequenceTimeline<A>): TimelineSummary;

export function escapeConcatPath(filePath: string): string;
export function formatFrame(n: number): string;
