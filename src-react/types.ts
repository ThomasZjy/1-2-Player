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

export type AlignmentMode = 'automatic' | 'horizontal' | 'vertical' | 'fill' | 'overscan';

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

export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity';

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

export type EditorMode = 'review' | 'edit' | 'effects';

/** 时间线刻度/标注提示的显示方式：纯帧数 / SMPTE 时间码 / 秒+帧（律表式，如 1s+12f）。 */
export type TimeDisplay = 'frames' | 'timecode' | 'secondsFrames';
export type EffectPreset = 'none' | 'fadeIn' | 'fadeOut' | 'fadeInOut' | 'popIn' | 'pushIn' | 'slideUp' | 'darken' | 'blur' | 'grayscale' | 'sepia';
export type KeyframeProperty = 'opacity' | 'scale' | 'x' | 'y' | 'rotation';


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

export type Clip = ImageClip | VideoClip | AudioClip | FbxClip | SequenceClip;

/** 嵌套序列片段：引用 Project.sequences 里的一条序列，只允许再嵌套一层。 */
export interface SequenceClip extends ClipBase {
  type: 'sequence';
  sequenceId: string;
  inFrame: number;
  outFrame: number;
}

/** 嵌套序列内部的时间线；素材仍引用主工程的 sources。 */
export interface Sequence {
  id: string;
  name: string;
  tracks: Track[];
  /** 集合自身的多画面构图；为空时按内部轨道叠加。 */
  montage?: Montage;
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

/** 审片序列的一段：只引用时间线片段，不复制片段数据。 */
export interface ReviewTransition { type: 'dissolve' | 'black' | 'slideLeft' | 'slideRight' | 'wipeLeft' | 'white'; duration: number; }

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
  name?: string;  transition?: ReviewTransition;
  composite?: ReviewComposite;
}

export interface Project {
  version: 1;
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
  /** 串播队列（片段 id 顺序）与开关：只影响播放，不写进导出。 */
  playQueue?: string[];
  queueEnabled?: boolean;
  /** 审片序列：观众看到的成片顺序；存在时播放与导出都以它为准。 */
  reviewSequence?: ReviewSegment[];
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

export type AnnotationTool = 'pen' | 'line' | 'arrow' | 'rect' | 'ellipse';
export type AnnotationLayer = 'foreground' | 'background';
export interface AnnotationView { onion?: boolean; onionCount?: number; }

export interface AnnotationPoint { x: number; y: number; }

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
}

export interface ScanGroup {
  prefix: string;
  count: number;
  firstFrame: number;
  lastFrame: number;
  missingCount: number;
  duplicates: number[];
  tooLarge: boolean;
  sample: { id: string; name: string; frameNumber: number; prefix: string }[];
}

export interface ScanRule {
  id: string;
  label: string;
  regex: string;
  prefixGroup: number;
  frameGroup: number;
}

export interface NamingDetection {
  available: boolean;
  mode: 'last' | 'secondLast' | 'run';
  segmentIndex: number;
  prefix: string;
  sampleFrameText: string;
  firstFrame: number;
  lastFrame: number;
  count: number;
  matched: number;
  uniqueFrames: number;
  total: number;
  regex: string;
  prefixGroup: number;
  frameGroup: number;
  secondLastAvailable: boolean;
  segments: { indexFromEnd: number; text: string; prefix: string }[];
  groups: { prefix: string; count: number; firstFrame: number; lastFrame: number }[];
}

export interface ScanResult {
  sessionId: string;
  folderLabel: string;
  files: { id: string; name: string; ext: string; size: number }[];
  groups: ScanGroup[];
  warnings: string[];
  rules: ScanRule[];
  defaultRuleId?: string;
  detection?: NamingDetection;
  autoRule?: ScanRule | null;
}

export interface ExportProgress {
  current: number;
  total: number;
  message: string;
}

export interface AppSettings {
  version: number;
  import: {
    defaultHold: number;
    singleImageHold: number;
    fps: string;
    recursive: boolean;
    customRegex: string;
    customFrameGroup: number;
    customPrefixGroup: number;
  };
  playback: {
    prefetchFrames: number;
    checkerboard: boolean;
    missingMode: string;
    seekStepSeconds: number;
    doubleClickSeekSeconds: number;
  };
  keyframes: {
    opacity: boolean;
    scale: boolean;
    x: boolean;
    y: boolean;
    rotation: boolean;
  };
  language?: 'zh-CN' | 'en-US' | 'ja-JP' | string;
  shortcuts: Record<string, string>;
  performance: {
    memoryCacheMB: number;
    /** 预览右上角显示 FPS/帧耗时/丢帧/解码器状态。 */
    showStats?: boolean;
    diskCacheMB: number;
    proxyMode: 'auto' | 'all' | 'off' | string;
    proxyMaxEdge: number;
    proxyQuality: number;
  };
  export: {
    includeAnnotations?: boolean;
    lastDir: string;
    movCrf: number;
    movPreset: string;
    /** 视频编码管线：auto=WebCodecs 可用即启用；webcodecs=强制；jpeg=经典逐帧。 */
    pipeline?: 'auto' | 'webcodecs' | 'jpeg';
    background: string;
    /** 序列帧默认命名：maya=素材名.0001.ext；legacy=frame_000001.ext；original=保留原图名。旧值 numbered 读取时迁移为 maya。 */
    pngNaming: 'maya' | 'legacy' | 'original' | string;
    /** 序列帧输出布局：direct=直接写入选定目录；subfolder=新建 格式_工程名_时间戳 子文件夹。 */
    sequenceLayout?: 'direct' | 'subfolder' | string;
    /** 序列帧导出是否同时生成 frame_map.csv（默认 false）。 */
    sequenceCsv?: boolean;
    codec?: 'h264' | 'prores' | string;
    proresProfile?: 'proxy' | 'lt' | 'standard' | 'hq' | '4444' | string;
    burnIn?: 'none' | 'frame' | 'timecode' | string;
    pngAlpha?: boolean;
    pngDepth?: 8 | 16 | number;
    pngColorSpace?: 'srgb' | 'linear' | string;
  };
  maya: {
    enabled: boolean;
    host: string;
    port: number;
    offset: number;
    autoReconnect: boolean;
    bidirectional?: boolean;
    bridgePort?: number;
  };
  annotation?: { duration: number };
  ui: {
    lastImportDir: string;
    inspectorWidth?: number;
    timelineHeight?: number;
    scale?: number;
    theme?: 'orbit' | 'dark' | 'maya' | 'light';
    timeDisplay?: TimeDisplay;
    /** 界面预设（方案 4）：入门 / 标准 / 专业 / 自定义。 */
    preset?: 'basic' | 'standard' | 'pro' | 'custom';
    alwaysOnTop?: boolean;
    timelineManual?: boolean;
    trackHeight?: number;
  };
}

export type MayaState = 'connected' | 'connecting' | 'error' | 'disconnected';

export interface MayaStatus {
  state: MayaState;
  message?: string;
  host?: string;
  port?: number;
  offset?: number;
}

export interface MayaBridgeClient {
  remotePort?: number;
  remoteAddress?: string;
  lastSeenMs: number;
  idleMs: number;
}

export interface MayaBridgeStatus {
  state: 'stopped' | 'starting' | 'listening' | 'disabled' | 'error' | string;
  message?: string;
  port?: number;
  clients?: number;
  portFile?: string;
  rejectCount?: number;
  lastRejectAt?: number;
  clientList?: MayaBridgeClient[];
  error?: string;
}

export interface AppInfo {
  version: string;
  safeMode?: boolean;
  electron: string;
  chrome: string;
  node: string;
  userData: string;
  cache: string;
  desktop?: string;
  osVersion?: string;
  userDataWritable?: boolean;
  mayaDir: string;
  mayaRepoDir?: string;
  mayaScriptP12?: string;
  mayaScriptCommandPort?: string;
  ffmpegPath: string;
  ffmpegVersion: string | null;
  capabilities: { libx264?: boolean; h264_nvenc?: boolean; libwebp?: boolean; prores?: boolean } | null;
  nvenc?: boolean | null;
  ffmpegError?: string;
  settings: AppSettings;
}

/** 格式转换面板的处理方式规划（主进程 p1:transcodePlan 返回）。 */
export interface TranscodePlan {
  kind: 'video' | 'audio' | 'images';
  format: string;
  mode: 'auto' | 'copy' | 'encode';
  video: 'copy' | 'encode' | 'none';
  audio: 'copy' | 'encode' | 'none';
  compatible: boolean;
  videoCodec?: string;
  audioCodec?: string;
  summary: string;
}
