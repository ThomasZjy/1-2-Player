// 审片序列、集合构图与转场类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。

/** 审片序列的一段：只引用时间线片段，不复制片段数据。 */
export interface ReviewTransition {
  type: 'dissolve' | 'black' | 'slideLeft' | 'slideRight' | 'wipeLeft' | 'white';
  duration: number;
}

export type ReviewCompositeLayout = 'h2' | 'v2' | 'grid2x2' | 'grid3x3';

export interface ReviewCompositeCell {
  id: string;
  clipId: string;
  in: number;
  out: number;
  name?: string;
  scale?: number;
  x?: number;
  y?: number;
  /** 该格音频音量，100 为原始音量。 */
  volume?: number;
  /** 该格音频淡入/淡出帧数。 */
  fadeIn?: number;
  fadeOut?: number;
}

export interface ReviewComposite {
  layout: ReviewCompositeLayout;
  cells: ReviewCompositeCell[];
}

export interface ReviewSegment {
  id: string;
  clipId: string;
  trackId: string;
  /** 段内入点，相对片段起点。 */
  in: number;
  /** 段内出点（不含），相对片段起点。 */
  out: number;
  /** 段名快照，仅用于 HUD/面板；片段改名后以片段为准。 */
  name?: string;
  transition?: ReviewTransition;
  composite?: ReviewComposite;
}
