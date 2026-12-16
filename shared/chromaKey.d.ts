export interface ChromaKeySettings {
  enabled: boolean;
  /** 键色 #RRGGBB（绿幕默认 #00B140、蓝幕 #0047BB）。 */
  color: string;
  /** 容差 0-100：越大，越宽的相近色被键掉。 */
  tolerance: number;
  /** 软边 0-100：过渡带宽度，避免锯齿。 */
  softness: number;
  /** 溢色抑制 0-100：保留像素按键色主通道回压，100 = 压到另两通道较大值。 */
  spill: number;
}

export interface ChromaKeyStats {
  total: number;
  keyed: number;
  partial: number;
  spillPixels: number;
  skipped: boolean;
  t0: number;
  t1: number;
}

export declare const GREEN_COLOR: '#00B140';
export declare const BLUE_COLOR: '#0047BB';
export declare const DEFAULT_CHROMA_KEY: { enabled: boolean; color: string; tolerance: number; softness: number; spill: number };
export declare function normalizeHexColor(input: unknown, fallback?: string): string;
export declare function normalizeChromaKey(value: unknown): ChromaKeySettings | null;
export declare function defaultChromaKey(overrides?: Partial<ChromaKeySettings>): ChromaKeySettings;
export declare function parseHexColor(input: unknown): { r: number; g: number; b: number } | null;
export declare function keyColorInfo(settings: unknown): { settings: ChromaKeySettings; r: number; g: number; b: number; kr: number; kg: number; kb: number; t0: number; t1: number; channel: number; spill: number } | null;
export declare function applyChromaKey(data: Uint8ClampedArray | number[], settings: unknown): ChromaKeyStats;
