export type TimeDisplayMode = 'frames' | 'timecode' | 'secondsFrames';
export function normalizeTimeDisplay(value: unknown): TimeDisplayMode;
export function formatFrames(frame: number): string;
export function formatSecondsFrames(frame: number, fps: number): string;
export function formatSmpte(frame: number, fps: number): string;
export function formatRulerLabel(frame: number, fps: number, mode: TimeDisplayMode | string | null | undefined): string;
export function pickRulerSteps(zoom: number, minorPx?: number, labelPx?: number): { minorStep: number; tickStep: number };
