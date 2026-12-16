export type SequenceNamingMode = 'maya' | 'legacy' | 'original';
export interface SafeSequenceBaseOptions { stripFrameSuffix?: boolean; fallback?: string; }
export interface BuildSequenceFilenamesOptions { mode?: SequenceNamingMode | 'numbered' | string; base?: string; originalNames?: string[]; count: number; format?: 'png' | 'exr' | 'tiff' | string; }
export interface SequenceFolderOptions { format?: string; projectName?: string; stamp?: string | number; }
export function normalizeSequenceNaming(value: string | undefined | null): SequenceNamingMode;
export function safeSequenceBase(name: string | undefined | null, options?: SafeSequenceBaseOptions): string;
export function sequenceExtension(format?: string): string;
export function buildSequenceFilenames(options: BuildSequenceFilenamesOptions): string[];
export function sequenceFolderName(options?: SequenceFolderOptions): string;
export function buildSequenceManifest(names: string[]): string;
