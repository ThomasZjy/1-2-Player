/** T13：导入落位（层 / 序列、新建 / 接续 / 自动 / 仅入库）与素材库共用的纯类型、排序与文案。 */
import type { Source } from '../types';

export type PlacementMode = 'layer' | 'sequence';
export type PlacementTarget = 'auto' | 'new' | 'append' | 'library';

export interface PlacementOptions {
  mode: PlacementMode;
  target: PlacementTarget;
  /** 仅 target==='append' 时有效：要接续的视频/音频轨 id。 */
  trackId?: string;
  /** 起始帧；缺省用当前帧。append 时忽略，从轨道末尾接续。 */
  start?: number;
}

export type PendingKind = 'video' | 'audio' | 'fbx' | 'images' | 'single';

/** 等待用户确认摆放方式的一批已导入素材（文件已经进素材池，但还没入轨）。 */
export interface PendingImport {
  kind: PendingKind;
  sources: Source[];
}

export interface PlacementResult {
  sourceIds: string[];
  clipIds: string[];
  trackId?: string;
}

/** T16：摆放结果带原因，UI 不再用 null 猜失败类型；失败绝不丢待摆队列。 */
export type PlacementFailureReason = 'empty' | 'forbidden-media-stage' | 'need-timeline-edit';
export type PlacementOutcome =
  ({ ok: true } & PlacementResult) | { ok: false; reason: PlacementFailureReason; message: string };

export function isVisualSource(source: Source): boolean {
  return source.type === 'video' || source.type === 'images' || source.type === 'fbx';
}

/** 作为序列时按素材名自然排序（A2 在 A10 前）；作为层时也沿用同一顺序，保证层叠次序可预期。 */
export function sortSourcesForSequence(sources: Source[]): Source[] {
  return [...sources].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' }));
}

export function pendingKindLabel(kind: PendingKind): string {
  switch (kind) {
    case 'video':
      return '视频';
    case 'audio':
      return '音频';
    case 'fbx':
      return 'FBX';
    case 'single':
      return '单张图片';
    default:
      return '序列帧';
  }
}

export function placementSummary(
  count: number,
  visualCount: number,
  options: { mode: PlacementMode; target: PlacementTarget },
): string {
  if (options.target === 'library') return `仅存入素材库：${count} 个素材，暂不加入任何轨道`;
  if (!visualCount)
    return `音频：按文件名排序${options.target === 'append' ? '接续到所选音频轨末尾' : options.target === 'new' ? '依次放入一条新音频轨' : '依次接续到可用音频轨'}`;
  if (options.mode === 'layer')
    return `${visualCount} 个画面素材 → 各自一条新视频轨，同一帧叠放（第一项在最上层）；音频单独落位`;
  if (options.target === 'append')
    return `按文件名排序 → 同一视频轨首尾相接，从所选轨末尾开始${count > visualCount ? '；音频同理接续' : ''}`;
  if (options.target === 'new')
    return `按文件名排序 → 新建一条视频轨，从起始帧依次首尾相接${count > visualCount ? '；音频另建音频轨' : ''}`;
  return `按文件名排序 → 依次接续到起始帧不冲突的视频轨（没有就新建）${count > visualCount ? '；音频同理' : ''}`;
}
