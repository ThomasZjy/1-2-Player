import type { PendingKind, PlacementMode, PlacementTarget } from '../src-react/lib/importPlacement';

export const VIDEO_EXTENSIONS: string[];
export const AUDIO_EXTENSIONS: string[];
export const FBX_EXTENSIONS: string[];
export const PSD_EXTENSIONS: string[];
export const IMAGE_EXTENSIONS: string[];
export function isVideoPath(path: string): boolean;
export function isAudioPath(path: string): boolean;
export function isFbxPath(path: string): boolean;
export function isPsdPath(path: string): boolean;
export function isImagePath(path: string): boolean;
export interface DroppedPathGroups {
  videos: string[];
  audios: string[];
  fbxes: string[];
  psds: string[];
  images: string[];
}
export function classifyDroppedPaths(paths: string[]): DroppedPathGroups;
export interface PlacementDialogDefaultsInput {
  intent: 'timeline' | 'library';
  kind: PendingKind;
  sourceCount: number;
  currentFrame: number;
}
export interface PlacementDialogDefaults {
  defaultMode: PlacementMode;
  defaultTarget: PlacementTarget;
  defaultStart: number;
}
export function placementDialogDefaults(options: PlacementDialogDefaultsInput): PlacementDialogDefaults;
