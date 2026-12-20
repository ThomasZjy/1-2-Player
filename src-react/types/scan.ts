// 导入扫描、命名识别与扫描结果类型（从 src-react/types.ts 拆出，经 types.ts 桶导出）。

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
