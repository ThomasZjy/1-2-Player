import type { MayaBridgeStatus, MayaStatus } from '../types';

export function getMayaStatus(): Promise<MayaStatus | null> | undefined {
  return window.api?.getMayaStatus();
}

export function getMayaBridgeStatus(): Promise<MayaBridgeStatus | null> | undefined {
  return window.api?.getMayaBridgeStatus();
}
