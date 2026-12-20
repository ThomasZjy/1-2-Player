/** 标注表 CSV 生成（shared/markerCsv.js）。 */

export interface MarkerRow {
  /** 时间线帧（0 起；负数按 0 处理）。 */
  frame: number;
  /** 备注文本；缺省/空按空串处理，含逗号/引号/换行时按 CSV 规则转义。 */
  note?: string | null;
}

/** 按 CSV 规则转义单元格（逗号、双引号、换行）；null/undefined 转空串。 */
export function escapeCell(value: unknown): string;

/** 帧号 → `HH:MM:SS:FF`（fps 取整后至少 1，非法/缺省按 24）。 */
export function timecode(frame: number, fps?: number | null): string;

/** 生成带 UTF-8 BOM、CRLF 表头「序号,帧,时间码,备注」的完整 CSV 文本（按帧号升序）。 */
export function build(rows?: readonly MarkerRow[] | null, fps?: number | null): string;
