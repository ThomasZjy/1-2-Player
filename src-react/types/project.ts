// 工程聚合、嵌套序列、标注/裁切窗载荷类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。
import type { Annotation, AnnotationView } from './annotation';
import type { Montage } from './montage';
import type { ReviewSegment } from './review';
import type { Source } from './sources';
import type { Clip, CropRect, Track } from './timeline';

export interface Project {
  /** P3b：工程 schema 版本（1.3.x 及更早为隐含 v1；1.4.0 起为 2）。 */
  schemaVersion: 2;
  name: string;
  fps: string;
  fpsValue: number;
  width: number;
  height: number;
  crop: CropRect;
  tracks: Track[];
  sources: Source[];
  currentFrame: number;
  exportRange: { start: number; end: number } | null;
  /** 多视口：1/2/4 分屏；viewports 为各格选中的对比片段，空为主合成。 */
  viewportLayout?: 1 | 2 | 4;
  viewports?: (string | null)[];
  viewportTransforms?: { zoom: number; panX: number; panY: number }[];
  /** 每条轨道单独的高度（像素）；未设置的轨道沿用全局 trackHeight。 */
  trackHeights?: Record<string, number>;
  /** 多画面拼接：按预设把若干片段放进格子，最终输出/预览都按拼接画面渲染。 */
  montage?: Montage;
  /** 嵌套序列（最多两层）：序列片段引用这里的某一条。 */
  sequences?: Sequence[];
  /** 时间线标注：帧号 + 备注，可导出 CSV。 */
  markers?: Marker[];
  /** 画面画笔标注：矢量坐标（0–1 归一化），按帧区间显示。 */
  annotations?: Annotation[];
  /** 标注预览选项：洋葱皮只在预览生效，导出始终关闭。 */
  annotationView?: AnnotationView;
  /** 审片序列：观众看到的成片顺序；存在时播放与导出都以它为准。 */
  reviewSequence?: ReviewSegment[];
}

/** 嵌套序列内部的时间线；素材仍引用主工程的 sources。 */
export interface Sequence {
  id: string;
  name: string;
  tracks: Track[];
  /** 集合自身的多画面构图；为空时按内部轨道叠加。 */
  montage?: Montage;
}

export interface PsdLayerInput {
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  opacity: number;
  duration: number;
}

export interface Marker {
  id: string;
  frame: number;
  note: string;
  color: string;
}

export interface CropWindowSource {
  id: string;
  type: string;
  name: string;
  width?: number;
  height?: number;
  url?: string;
  assets: { id: string; thumbUrl: string | null; originalUrl: string | null }[];
}

export interface CropWindowPayload {
  clipId: string;
  clip: Clip;
  source: CropWindowSource;
  frame: number;
  fps: number;
}
