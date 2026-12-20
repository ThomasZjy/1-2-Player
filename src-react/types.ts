// 类型兼容入口（类型桶）：类型已按域拆到 ./types/*；新增/移动类型请同步 tests/typesSplit.test.js。

export type {
  Annotation,
  AnnotationErasure,
  AnnotationLayer,
  AnnotationPoint,
  AnnotationTool,
  AnnotationView,
  BrushTool,
} from './types/annotation';
export type {
  AppInfo,
  AppSettings,
  EditorMode,
  ExportProgress,
  MayaBridgeClient,
  MayaBridgeStatus,
  MayaState,
  MayaStatus,
  TimeDisplay,
  TranscodePlan,
} from './types/app';

export type {
  Montage,
  MontageLine,
  MontageMode,
  MontagePip,
  MontagePreset,
  MontageRegion,
  MontageWindowClip,
  MontageWindowPayload,
} from './types/montage';
export type {
  CropWindowPayload,
  CropWindowSource,
  Marker,
  Project,
  PsdLayerInput,
  Sequence,
} from './types/project';

export type {
  ReviewComposite,
  ReviewCompositeCell,
  ReviewCompositeLayout,
  ReviewSegment,
  ReviewTransition,
} from './types/review';

export type {
  NamingDetection,
  ScanGroup,
  ScanResult,
  ScanRule,
} from './types/scan';
export type {
  AlignmentMode,
  AudioSource,
  FbxSource,
  ImageAsset,
  ImageSource,
  Source,
  VideoSource,
} from './types/sources';
export type {
  AudioClip,
  BlendMode,
  ChromaKeySettings,
  Clip,
  ClipTransform,
  CropRect,
  EasingMode,
  EffectPreset,
  FbxCamera,
  FbxClip,
  FbxDisplay,
  ImageClip,
  Keyframe,
  KeyframeProperty,
  SequenceClip,
  Track,
  TransitionIn,
  TransitionType,
  VideoClip,
} from './types/timeline';
