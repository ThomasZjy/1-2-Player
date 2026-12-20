// 编辑器、设置、导出进度、Maya 与应用信息类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。

export type EditorMode = 'review' | 'edit';

/** 时间线刻度/标注提示的显示方式：纯帧数 / SMPTE 时间码 / 秒+帧（律表式，如 1s+12f）。 */
export type TimeDisplay = 'frames' | 'timecode' | 'secondsFrames';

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
