export interface ExposureRow { frame: number; hold: number; note: string }
export interface ExposureParseResult { rows: ExposureRow[]; skipped: number; header: boolean }
export function parse(text: string): ExposureParseResult;
export function parseLine(line: string): string[];
