import type { MayaBridgeStatus, MayaStatus } from '../types';

export function setMayaFrame(frame: number): Promise<boolean> | undefined {
  return window.api?.setMayaFrame(frame);
}

export function getMayaStatus(): Promise<MayaStatus | null> | undefined {
  return window.api?.getMayaStatus();
}

export function getMayaBridgeStatus(): Promise<MayaBridgeStatus | null> | undefined {
  return window.api?.getMayaBridgeStatus();
}

export function reconnectMaya(): Promise<MayaStatus | null> {
  return window.api!.reconnectMaya();
}

export function getMayaStatusStrict(): Promise<MayaStatus | null> {
  return window.api!.getMayaStatus();
}

export function disconnectMayaBridge(): Promise<MayaBridgeStatus | null> | undefined {
  return window.api?.disconnectMayaBridge();
}

export function probeMayaBridge(port?: number) {
  return window.api?.probeMayaBridge?.(port);
}
