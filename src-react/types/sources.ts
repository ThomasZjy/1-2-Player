// 素材、素材来源与对齐模式类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。

export type AlignmentMode = 'automatic' | 'horizontal' | 'vertical' | 'fill' | 'overscan';

export interface ImageAsset {
  id: string;
  name: string;
  path: string;
  ext: string;
  size: number;
  frameNumber: number;
  originalUrl: string;
  proxyUrl: string | null;
  proxyPath: string | null;
  thumbUrl: string | null;
  thumbPath: string | null;
  width: number | null;
  height: number | null;
  hasAlpha: boolean;
}

export interface ImageSource {
  id: string;
  type: 'images';
  name: string;
  prefix: string;
  fps: string;
  fpsValue: number;
  width: number;
  height: number;
  defaultHold: number;
  alignment: AlignmentMode;
  assets: ImageAsset[];
  missingFrames: number[];
  missingCount: number;
}

export interface VideoSource {
  id: string;
  type: 'video';
  name: string;
  path: string;
  url: string;
  proxyUrl: string | null;
  proxyPath: string | null;
  thumbUrl: string | null;
  thumbPath: string | null;
  duration: number;
  durationFrames: number;
  fps: number;
  width: number;
  height: number;
  alignment: AlignmentMode;
  /** 视频音频已分离后，原视频预览静音，避免重复出声。 */
  audioDetached?: boolean;
}

export interface AudioSource {
  id: string;
  type: 'audio';
  name: string;
  path: string;
  url: string;
  duration: number;
  durationFrames: number;
  fps: number;
  width: number;
  height: number;
  waveformUrl: string | null;
  waveformPath: string | null;
  fromVideoSourceId?: string;
}

export interface FbxSource {
  id: string;
  type: 'fbx';
  name: string;
  path: string;
  duration: number;
  durationFrames: number;
  fps: number;
  width: number;
  height: number;
  alignment: AlignmentMode;
  /** 文件内的动作（Take）名称，第一个作为默认动作。 */
  actionNames: string[];
  boneCount: number;
  meshCount: number;
}

export type Source = ImageSource | VideoSource | AudioSource | FbxSource;
