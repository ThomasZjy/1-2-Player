// 多画面拼接与独立多画面窗口载荷类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。

export type MontagePreset = '2x2' | '1+2' | '1+3' | 'center' | 'radial';

export type MontageMode = 'single' | 'split' | 'pip';

export interface MontageLine {
  id: string;
  /** 端点归一化到画面 0–1，必须落在画面边框上。 */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MontageRegion {
  id: string;
  clipId: string | null;
  /** 区域内部锚点（0–1），用于在线条移动后仍能判断归属。 */
  anchor: { x: number; y: number };
  /** 该格音频音量，100 为原始音量。 */
  volume?: number;
  /** 该格音频淡入/淡出帧数。 */
  fadeIn?: number;
  fadeOut?: number;
}

export interface MontagePip {
  clipId: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  radius?: number;
  border?: boolean;
  shadow?: boolean;
}

export interface Montage {
  /** 旧工程的预设布局没有 mode；新工程使用 single/split/pip。 */
  mode?: MontageMode;
  lines?: MontageLine[];
  regions?: MontageRegion[];
  pip?: MontagePip;
  baseClipId?: string | null;
  /** 旧版预设布局（兼容读取）。 */
  preset?: MontagePreset;
  /** 旧版各格子绑定片段（兼容读取）。 */
  slots?: (string | null)[];
  /** 旧版自由调整后的格子矩形（0–1，兼容读取）。 */
  boxes?: ({ x: number; y: number; w: number; h: number } | null)[];
}

export interface MontageWindowClip {
  id: string;
  name: string;
  type: 'video' | 'images' | 'sequence';
  start: number;
  duration: number;
  inFrame?: number;
  thumbUrl: string;
  url?: string;
}

export interface MontageWindowPayload {
  projectName: string;
  width: number;
  height: number;
  fps: number;
  montage: Montage | null;
  frame?: number;
  fpsValue?: number;
  clips: MontageWindowClip[];
}
