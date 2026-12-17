import type { EditorMode } from '../types';
import { can as canCapability, type Capability } from '../../shared/capabilities.js';

export type { Capability };

/** T16 / ADR-0001：能力表是审片/剪辑写权限的唯一来源（P0 接入 media.stage、timeline.edit；其余目标能力随 P2 迁移接上）。 */
export function can(mode: EditorMode, capability: Capability): boolean {
  return canCapability(mode, capability);
}

/** 审片也可进行的素材管理：仅存入素材库/暂存，不改时间线与画布。 */
export function canStageMedia(mode: EditorMode): boolean {
  return can(mode, 'media.stage');
}

/** 仅剪辑可改动时间线结构：落轨、移动、裁剪、分割、删除、加轨、嵌套、PSD 写层等。 */
export function canEditTimeline(mode: EditorMode): boolean {
  return can(mode, 'timeline.edit');
}

// 兼容旧调用名：语义与 canEditTimeline 相同（legacy effects 模式不可改结构）。
export function canEditStructure(mode: EditorMode): boolean {
  return canEditTimeline(mode);
}

export function canEditEffects(mode: EditorMode): boolean {
  // Orbit 起“剪辑”承担效果参数层（审片只读）；旧 effects 模式保留兼容。
  return can(mode, 'effect.edit');
}

export function canEditReview(mode: EditorMode): boolean {
  // 审片可重排待播；剪辑也可编辑待播，二者都拥有 review.edit。
  return can(mode, 'review.edit');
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
