/** 素材命名自动检测（shared/namingDetect.js）。 */
import type { NamingDetection } from '../src-react/types';

export interface DigitRun {
  start: number;
  end: number;
  text: string;
}

export interface NamingDetectFile {
  name?: string | null;
}

/** 字符串、`{ name }` 对象或空值；空值在检测时按空串处理。 */
export type NamingDetectInput = string | NamingDetectFile | null | undefined;

/** `last` 等同 0，`secondLast` 等同 1；非负整数/数字=取倒数第 N+1 段数字。 */
export type NamingDetectMode = number | 'last' | 'secondLast';

export function baseOf(name: string): string;

export function digitRuns(text: string): DigitRun[];

/**
 * 按命名模式检测帧号数字段；无可用数字段时 `available: false` 且不抛错。
 * 注意：返回的 `NamingDetection.mode` 在段序号 ≥2 时可为 `'run'`（不属于 NamingDetectMode）；
 * 若要按同一数字段再次检测，请传数字 `detection.segmentIndex`（或 `'last'`/`'secondLast'`/数字），
 * 不要把 `detection.mode` 直接回传（`'run'` 与未知字符串都会按段 0 处理，语义会变）。
 */
export function detect(files: readonly NamingDetectInput[], mode?: NamingDetectMode | null): NamingDetection;
