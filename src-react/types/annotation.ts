// 标注、画笔与橡皮擦遮罩类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。

export type AnnotationTool = 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse';

export type AnnotationLayer = 'foreground' | 'background';

export type BrushTool = AnnotationTool | 'eraser';

export interface AnnotationView {
  onion?: boolean;
  onionCount?: number;
}

export interface AnnotationPoint {
  x: number;
  y: number;
}

/** 橡皮擦局部遮罩：归一化点列 + 与 width 同单位的擦除宽度。 */
export interface AnnotationErasure {
  points: AnnotationPoint[];
  width: number;
}

export interface Annotation {
  id: string;
  tool: AnnotationTool;
  color: string;
  width: number;
  frame: number;
  duration: number;
  /** 归一化到画面 0–1，视频/图片缩放不影响标注位置。 */
  points: AnnotationPoint[];
  /** 前景跟随帧区间；背景始终显示。旧数据缺省按前景。 */
  layer?: AnnotationLayer;
  /** 不透明度 0–100，旧数据缺省 100。 */
  opacity?: number;
  /** T19 橡皮擦遮罩：沿这些擦除轨迹挖空本标注，不改变原始几何。 */
  erasures?: AnnotationErasure[];
}
