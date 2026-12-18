import type { Project } from '../src-react/types';

export const PLACEHOLDER: string;
export const DIAGNOSTICS_UI_NOTE: string;

export interface DiagnosticsClipSummary {
  type: string;
  sourceId: string;
  start: number;
  duration: number;
  inFrame: number;
}
export interface DiagnosticsSourceSummary {
  type: string;
  id: string;
  name: string;
}
export interface DiagnosticsSequenceSummary {
  trackCount: number;
  clipCount: number;
}
export interface DiagnosticsProjectSummary {
  schemaVersion: number;
  name: string;
  fps: string;
  fpsValue: number;
  width: number;
  height: number;
  trackCount: number;
  tracks: Array<{ type: 'video' | 'audio'; clipCount: number }>;
  clipCount: number;
  clips: DiagnosticsClipSummary[];
  sources: DiagnosticsSourceSummary[];
  annotationCount: number;
  markerCount: number;
  sequenceCount: number;
  sequences: DiagnosticsSequenceSummary[];
  reviewSequenceCount: number;
  durationSeconds: number;
  sequencesMaxDurationSeconds: number;
  reviewSequenceMaxDurationSeconds: number | null;
}

export function sanitize(value: unknown): string;
export function sanitizeDeep<T>(value: T): T;
export function sanitizeLogText(text: string): string;
export function buildProjectSummary(project: Project | Record<string, unknown>): DiagnosticsProjectSummary;
export function buildDiagnosticsReadme(options?: { generatedAt?: string; version?: string }): string;
