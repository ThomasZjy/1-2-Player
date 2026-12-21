import type {
  RenameCheckPayload,
  RenameExecutePayload,
  RenameExecuteResult,
  RenameFileEntry,
  RenamePickFolderResult,
  RenamePlan,
} from '../../shared/renameRules.js';

export function openTranscoder(): Promise<{ ok: boolean; reused?: boolean }> | undefined {
  return window.api?.p1.openTranscoder();
}

export function transcodePlan(payload: unknown) {
  return window.api?.p1.transcodePlan(payload);
}

export function pickTranscodeSource(kind: 'video' | 'audio' | 'images') {
  return window.api?.p1.pickTranscodeSource(kind);
}

export function pickTranscodeImages() {
  return window.api?.p1.pickTranscodeImages();
}

export function pickTranscodeOutput(payload: { defaultPath: string }) {
  return window.api?.p1.pickTranscodeOutput(payload);
}

export function pickTranscodeFolder(payload: { defaultPath: string }) {
  return window.api?.p1.pickTranscodeFolder(payload);
}

export function startImageConvert(payload: unknown) {
  return window.api?.p1.startImageConvert(payload);
}

export function startTranscode(payload: unknown) {
  return window.api?.p1.startTranscode(payload);
}

export function cancelTranscode(jobId: string) {
  return window.api?.p1.cancelTranscode(jobId);
}

export function renamePickFiles(): Promise<RenameFileEntry[]> | undefined {
  return window.api?.p1.renamePickFiles();
}

export function renamePickFolder(): Promise<RenamePickFolderResult | null> | undefined {
  return window.api?.p1.renamePickFolder();
}

export function renamePickOutputDir(payload?: { defaultPath?: string }) {
  return window.api?.p1.renamePickOutputDir(payload);
}

export function renameCheckTargets(payload: RenameCheckPayload): Promise<RenamePlan> | undefined {
  return window.api?.p1.renameCheckTargets(payload);
}

export function renameExecute(payload: RenameExecutePayload): Promise<RenameExecuteResult> | undefined {
  return window.api?.p1.renameExecute(payload);
}
