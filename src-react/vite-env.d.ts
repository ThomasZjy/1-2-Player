/// <reference types="vite/client" />

import type { AppInfo, AppSettings, MayaBridgeStatus, MayaStatus, ScanResult, TranscodePlan } from './types';
import type {
  RenameCheckPayload,
  RenameExecutePayload,
  RenameExecuteResult,
  RenameFileEntry,
  RenamePickFolderResult,
  RenamePlan,
} from '../shared/renameRules.js';

interface P1Api {
  pickImageFolder(): Promise<string | null>;
  pickImages(): Promise<string[] | null>;
  pickVideo(): Promise<string | null>;
  pickSingleImage(): Promise<string | null>;
  pickAudio(): Promise<string | null>;
  scanImages(paths: string[]): Promise<ScanResult>;
  pickFbx(): Promise<string | null>;
  readFbx(filePath: string): Promise<{ name: string; data: Uint8Array }>;
  pickPsd(): Promise<string | null>;
  readPsd(filePath: string): Promise<{ name: string; data: Uint8Array }>;
  writePsdLayer(dataUrl: string): Promise<string>;
  pickExposureCsv(): Promise<{ name: string; text: string } | null>;
  analyzeImages(sessionId: string, rule: unknown): Promise<ScanResult>;
  detectNaming(sessionId: string, mode: 'last' | 'secondLast' | number): Promise<ScanResult>;
  saveMarkersCsv(payload: {
    name: string;
    fps: number;
    markers: { frame: number; note: string }[];
  }): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  cacheStats(): Promise<{ base: string; entries: { key: string; path: string; size: number }[]; total: number }>;
  clearCache(
    keys: string[],
  ): Promise<{ base: string; entries: { key: string; path: string; size: number }[]; total: number }>;
  commitImages(payload: unknown): Promise<unknown>;
  getImageSource(sequenceId: string): Promise<unknown>;
  importVideo(filePath: string): Promise<unknown>;
  importSingleImage(filePath: string): Promise<unknown>;
  importAudio(payload: { path: string; fps: number }): Promise<unknown>;
  waveform(
    filePath: string,
  ): Promise<{ ok: boolean; data?: { duration: number; buckets: number; peaks: [number, number][] }; error?: string }>;
  separateAudio(payload: unknown): Promise<unknown>;
  saveSession(project: unknown): Promise<boolean>;
  loadSession(): Promise<
    | { savedAt: number; project: unknown; schemaVersion?: number; migrated?: boolean }
    | { rejected: true; reason: 'too-new' | 'invalid' | 'unknown'; message: string }
    | null
  >;
  clearSession(): Promise<boolean>;
  restoreImageProxies(project: unknown): Promise<{ started: string[] }>;
  beginExport(payload: unknown): Promise<{ jobId: string }>;
  previewSequenceExport(payload: unknown): Promise<{
    outDir: string;
    layout: string;
    naming: string;
    count: number;
    first: string;
    last: string;
    conflictCount: number;
    conflicts: string[];
    csv: boolean;
    csvName: string;
  }>;
  beginStreamExport(payload: unknown): Promise<{ jobId: string; encoder: string }>;
  writeStreamFrame(jobId: string, index: number, buffer: ArrayBuffer): Promise<boolean>;
  writeStreamChunk(jobId: string, buffer: ArrayBuffer | Uint8Array): Promise<boolean>;
  finishStreamExport(
    jobId: string,
    count: number,
    diagnostics?: { seekMisses?: number },
  ): Promise<{
    outputPath: string;
    frames: number;
    expected: number;
    encoder?: string;
    elapsedSeconds?: number;
    validation?: unknown;
  }>;
  cancelStreamExport(jobId: string): Promise<boolean>;
  directVideoExport(payload: unknown): Promise<{ outputPath: string; frames: number; seconds: number }>;
  writeFrame(jobId: string, index: number, buffer: ArrayBuffer): Promise<boolean>;
  finishExport(
    jobId: string,
    count: number,
  ): Promise<{
    outputPath: string;
    frames: number;
    expected: number;
    naming?: string;
    layout?: string;
    csvWritten?: boolean;
  }>;
  cancelExport(jobId: string): Promise<boolean>;
  openCropWindow(payload: import('./types').CropWindowPayload): Promise<{ ok: boolean; reused?: boolean }>;
  cropPreview(payload: { clipId: string; crop: import('./types').CropRect }): void;
  applyCropWindow(payload: { clipId: string; crop: import('./types').CropRect }): void;
  cancelCropWindow(): void;
  openMontageWindow(payload: import('./types').MontageWindowPayload): Promise<{ ok: boolean; reused?: boolean }>;
  brushToggle(): Promise<{
    ok: boolean;
    active: boolean;
    windowOpen: boolean;
    opening?: boolean;
    seq: number;
    reason?: string;
    code?: string;
    message?: string;
    reused?: boolean;
  }>;
  brushClose(): Promise<{
    ok: boolean;
    active: boolean;
    windowOpen: boolean;
    opening?: boolean;
    seq: number;
    reason?: string;
  }>;
  getBrushState(): Promise<{ active: boolean; windowOpen: boolean; opening?: boolean; seq: number; reason?: string }>;
  sendBrushCommand(command: { type: string; value?: unknown }): void;
  openPaintWindow(payload: {
    background: string;
    frame: number;
    duration: number;
    width: number;
    height: number;
    fps: number;
    clipName?: string;
  }): Promise<{ ok: boolean; reused?: boolean }>;
  applyPaintWindow(payload: {
    tool: import('./types').AnnotationTool;
    color: string;
    width: number;
    frame: number;
    duration: number;
    points: import('./types').AnnotationPoint[];
  }): void;
  cancelPaintWindow(): void;
  applyMontageWindow(payload: import('./types').Montage): void;
  cancelMontageWindow(): void;
  openTranscoder(): Promise<{ ok: boolean; reused?: boolean }>;
  pickTranscodeSource(kind: 'video' | 'audio' | 'images'): Promise<string | null>;
  pickTranscodeImages(): Promise<string[]>;
  pickTranscodeFolder(payload: { defaultPath?: string }): Promise<string | null>;
  startImageConvert(payload: unknown): Promise<{ jobId: string; output: string; total: number }>;
  pickTranscodeOutput(payload: { defaultPath?: string }): Promise<string | null>;
  startTranscode(payload: unknown): Promise<{ jobId: string; output: string; total: number; plan?: TranscodePlan }>;
  transcodePlan(payload: unknown): Promise<TranscodePlan>;
  cancelTranscode(jobId: string): Promise<boolean>;
  // T15 批量改名
  renamePickFiles(): Promise<RenameFileEntry[]>;
  renamePickFolder(): Promise<RenamePickFolderResult | null>;
  renamePickOutputDir(payload?: { defaultPath?: string }): Promise<string | null>;
  renameCheckTargets(payload: RenameCheckPayload): Promise<RenamePlan>;
  renameExecute(payload: RenameExecutePayload): Promise<RenameExecuteResult>;
}

declare global {
  interface Window {
    api?: {
      platform: string;
      versions: { electron: string; chrome: string; node: string };
      p1: P1Api;
      getPathForFile(file: File): string;
      setMayaFrame(frame: number): Promise<boolean>;
      logRendererEvent(operation: string, extra?: Record<string, unknown>): Promise<boolean>;
      reconnectMaya(): Promise<MayaStatus | null>;
      getMayaStatus(): Promise<MayaStatus | null>;
      getMayaBridgeStatus(): Promise<MayaBridgeStatus | null>;
      disconnectMayaBridge(): Promise<MayaBridgeStatus | null>;
      probeMayaBridge(port?: number): Promise<{ ok: boolean; port: number; detail: string }>;
      toggleFullscreen(): Promise<WindowStateInfo>;
      setAlwaysOnTop(value: boolean): Promise<WindowStateInfo>;
      getWindowState(): Promise<WindowStateInfo>;
      onToggleFullscreenShortcut?(callback: () => void): () => void;
      getSettings(): Promise<AppSettings>;
      updateSettings(patch: unknown): Promise<AppSettings>;
      getAppInfo(): Promise<AppInfo>;
      openPath(path: string): Promise<boolean>;
      showItemInFolder(path: string): Promise<boolean>;
      saveProject(project: unknown): Promise<{ canceled: boolean; filePath?: string }>;
      openProject(): Promise<{
        canceled: boolean;
        filePath?: string;
        project?: unknown;
        missing?: { name: string; path: string }[];
        schemaVersion?: number;
        migrated?: boolean;
      }>;
      seqOpen(payload: {
        source: string;
        startSec: number;
        count: number;
        fps: number;
        quality?: number;
        width?: number;
        height?: number;
      }): Promise<{ id: string } | null>;
      seqNext(id: string): Promise<ArrayBuffer | null>;
      seqClose(id: string): Promise<boolean>;
      createDiagnostics(payload?: {
        projectSummary?: unknown;
        display?: unknown;
      }): Promise<{ path: string; bytes: number }>;
      openUserGuide(): Promise<{ opened: string | null }>;
      chooseMovPath(defaultName: string): Promise<string | null>;
      defaultMovPath(defaultName: string): Promise<string>;
      defaultPngDir(): Promise<string>;
      writableExportDir(): Promise<string>;
      getRecentLog(): Promise<{ path: string; text: string; truncated: boolean }>;
      openLog(): Promise<boolean>;
      setZoom(factor: number): Promise<number>;
      chooseDir(): Promise<string | null>;
      on(channel: string, callback: (data: unknown) => void): () => void;
      windowControl(action: string): Promise<boolean>;
    };
  }
}

export {};
