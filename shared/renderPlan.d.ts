import type { Clip, Project, Track } from '../src-react/types';

export interface Point {
  x: number;
  y: number;
}

export type Polygon = Point[];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CompareMode = 'off' | 'overlay' | 'difference';

export interface ComparePlan {
  mode: Exclude<CompareMode, 'off'>;
  layerCount: number;
  topLabel: string;
  bottomLabel: string;
  topProject: Project;
  bottomProject: Project;
}

export type RenderMode =
  | 'normal'
  | 'montage-new'
  | 'montage-legacy-grid'
  | 'montage-legacy-radial'
  | 'sequence-montage'
  | 'sequence';

export interface RenderPipSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  shadow: boolean;
  border: boolean;
  shadowBlur: number;
  shadowOffsetY: number;
  borderWidth: number;
}

export interface RenderMask {
  kind: 'polygon';
  points: Point[];
}

export interface RenderLayer {
  clipId: string;
  trackId: string;
  box?: Box;
  mask?: RenderMask;
  pip?: RenderPipSpec;
  transition?: { previousClipId: string };
  passBoxToFbx?: boolean;
  audioPercent?: number;
  subplan?: RenderPlan;
}

export interface RadialSeparatorsDecoration {
  kind: 'radial-separators';
  cx: number;
  cy: number;
  corners: Point[];
}

export type RenderDecoration = RadialSeparatorsDecoration;

export interface RenderPlan {
  version: 1;
  purpose: 'preview' | 'export';
  frame: number;
  context: 'root' | 'sequence';
  canvas: { width: number; height: number };
  crop: Rect;
  mode: RenderMode;
  layers: RenderLayer[];
  decorations: RenderDecoration[];
  annotations: { include: boolean };
}

export interface BuildRenderPlanOptions {
  purpose?: 'preview' | 'export';
  includeAnnotations?: boolean;
  context?: 'root' | 'sequence';
}

export interface DirectVideoOptions {
  format?: string;
  burnIn?: string;
  crf?: number;
  preset?: string;
  includeAudio?: boolean;
  masterVolume?: number;
  muted?: boolean;
}

export interface DirectVideoRuntime {
  disableDirect?: boolean;
}

export interface DirectVideoPlan {
  source: string;
  startSeconds: number;
  durationSeconds: number;
  width: number;
  height: number;
  fpsValue: number;
  crf: number | undefined;
  preset: string | undefined;
  includeAudio: boolean;
  volume: number;
}

export const COMPARE_OVERLAY_ALPHA: number;
export const COMPARE_DIFF_GAIN: number;
export const COMPARE_MAX_SIDE: number;

export function activeClips(tracks: Track[], frame: number): Array<{ track: Track; clip: Clip }>;
export function cropSize(project: Project): Rect;
export function montageBoxes(
  preset: string,
  width: number,
  height: number,
  boxes?: Array<{ x: number; y: number; w: number; h: number } | null | undefined> | null,
): Box[];
export function splitRect(lines: Array<{ x1: number; y1: number; x2: number; y2: number }>): Polygon[];
export function pointInPolygon(point: Point, polygon: Point[]): boolean;
export function centroid(poly: Point[]): Point;
export function buildComparePlan(project: Project, frame: number, mode: CompareMode): ComparePlan | null;
export function buildDirectVideoPlan(
  project: Project,
  startFrame: number,
  endFrame: number,
  options?: DirectVideoOptions,
  runtime?: DirectVideoRuntime,
): DirectVideoPlan | null;
export function buildRenderPlan(project: Project, frame: number, options?: BuildRenderPlanOptions): RenderPlan;
