// 片段、关键帧、转场、裁剪与轨道类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。
import type { AlignmentMode } from './sources';

export type EasingMode = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'step';

export interface ClipTransform {
  /** 1 = 原始大小；按画布中心缩放。 */
  scale: number;
  /** 相对画布宽高的百分比偏移。 */
  x: number;
  y: number;
  /** 顺时针旋转角度。 */
  rotation?: number;
  /** 水平镜像：围绕画面中心左右翻转。独立于效果预设，缺省关闭。 */
  flipX?: boolean;
  /** 垂直镜像：围绕画面中心上下翻转。独立于效果预设，缺省关闭。 */
  flipY?: boolean;
}

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

/** 超级键（色键抠像）参数；独立于效果预设，随工程保存并可撤销。 */
export interface ChromaKeySettings {
  enabled: boolean;
  /** 键色 #RRGGBB；绿幕默认 #00B140，蓝幕默认 #0047BB。 */
  color: string;
  /** 容差 0-100；越大越多相近色被键掉。 */
  tolerance: number;
  /** 柔边 0-100；键色边缘过渡带宽度。 */
  softness: number;
  /** 溢色抑制 0-100；保留像素按键色主通道回压。 */
  spill: number;
}

export interface Keyframe {
  id: string;
  frame: number;
  /** 只有被 K 过的属性才有值；未定义的属性使用片段基础值。 */
  opacity?: number;
  scale?: number;
  x?: number;
  y?: number;
  rotation?: number;
  easing: EasingMode;
}

export type EffectPreset =
  | 'none'
  | 'fadeIn'
  | 'fadeOut'
  | 'fadeInOut'
  | 'popIn'
  | 'pushIn'
  | 'slideUp'
  | 'darken'
  | 'blur'
  | 'grayscale'
  | 'sepia';

export type KeyframeProperty = 'opacity' | 'scale' | 'x' | 'y' | 'rotation';

export type TransitionType = 'dissolve' | 'black' | 'slideLeft' | 'slideRight' | 'wipeLeft' | 'white';

/** 片段入点转场：与前一个片段在 start 后的 duration 帧内完成过渡。 */
export interface TransitionIn {
  type: TransitionType;
  duration: number;
}

export interface CropRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ImageClip extends ClipBase {
  type: 'images';
  inFrame: number;
  outFrame: number;
  holds: Record<string, number>;
}

export interface VideoClip extends ClipBase {
  type: 'video';
  inFrame: number;
  outFrame: number;
}

export interface AudioClip extends ClipBase {
  type: 'audio';
  inFrame: number;
  outFrame: number;
}

export type FbxCamera = 'persp' | 'front' | 'side' | 'top';

export type FbxDisplay = 'skinned' | 'bones' | 'wireframe';

export interface FbxClip extends ClipBase {
  type: 'fbx';
  inFrame: number;
  outFrame: number;
  actionName: string;
  camera: FbxCamera;
  display: FbxDisplay;
}

/** 嵌套序列片段：引用 Project.sequences 里的一条序列，只允许再嵌套一层。 */
export interface SequenceClip extends ClipBase {
  type: 'sequence';
  sequenceId: string;
  inFrame: number;
  outFrame: number;
}

export type Clip = ImageClip | VideoClip | AudioClip | FbxClip | SequenceClip;

export interface Track {
  id: string;
  type: 'video' | 'audio';
  name: string;
  muted: boolean;
  /** 0–200；100 为原始音量。 */
  volume: number;
  /** 独奏：任一轨独奏时，非独奏轨静音；静音优先。 */
  solo?: boolean;
  clips: Clip[];
}

interface ClipBase {
  id: string;
  sourceId: string;
  name: string;
  start: number;
  duration: number;
  opacity: number;
  /** 单片段裁切，作用在片段源画面上，不影响其他片段。 */
  crop: CropRect;
  transform: ClipTransform;
  keyframes: Keyframe[];
  /** 停用后不参与画面与音频。 */
  disabled?: boolean;
  /** 图层混合模式，Canvas 与导出共用。 */
  blendMode?: BlendMode;
  /** 链接组：同组的视频/音频片段同步移动、裁剪与分割。 */
  linkGroupId?: string;
  /** 视频倒放。 */
  reverse?: boolean;
  /** 视频定格在当前入点帧。 */
  freezeFrame?: boolean;
  /** 定格使用的源帧（项目帧坐标）。 */
  freezeAt?: number;
  /** 音量淡入帧数（0 表示无）。 */
  fadeIn?: number;
  /** 音量淡出帧数（0 表示无）。 */
  fadeOut?: number;
  /** 入点转场，与同轨前一个片段衔接。 */
  transitionIn?: TransitionIn;
  /** 效果预设与非破坏参数。 */
  effectPreset?: EffectPreset;
  effectStrength?: number;
  effectKeyframeIds?: string[];
  /** 超级键/色键抠像；缺省关闭，旧工程无此字段。只作用于带画面的片段。 */
  chromaKey?: ChromaKeySettings;
  /** 本段单独覆盖素材的对齐方式；空 = 跟随素材。 */
  alignment?: AlignmentMode;
}
