import type { EditorMode } from '../types';

export function canEditStructure(mode: EditorMode): boolean {
  return mode === 'edit';
}

export function canEditEffects(mode: EditorMode): boolean {
  // Orbit 起“剪辑”承担了效果参数层（审片只读）；旧 effects 模式保留兼容。
  return mode === 'edit' || mode === 'effects';
}

export function canEditReview(mode: EditorMode): boolean {
  return mode === 'review';
}

export function modeLabel(mode: EditorMode): string {
  if (mode === 'review') return '审片';
  if (mode === 'effects') return '效果';
  return '剪辑';
}

export function modeHint(mode: EditorMode): string {
  if (mode === 'review') return '审片模式：可播放、重排审片序列与标注，时间线结构只读。';
  if (mode === 'effects') return '效果模式：可调不透明度、缩放、位置与淡入淡出，不改片段结构。';
  return '剪辑模式：可移动、裁剪、分割、删除片段与轨道，也可调效果参数与镜像。';
}
