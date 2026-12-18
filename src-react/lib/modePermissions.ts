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

export function canEditEffects(mode: EditorMode): boolean {
  // 两模式：剪辑承担效果参数层，审片只读。
  return can(mode, 'effect.edit');
}

export function canEditReview(mode: EditorMode): boolean {
  // 审片可重排待播；剪辑也可编辑待播，二者都拥有 review.edit。
  return can(mode, 'review.edit');
}
