import type { AppSettings } from '../types';

export function getSettings(): Promise<AppSettings> | undefined {
  return window.api?.getSettings();
}

export function updateSettings(patch: unknown): Promise<AppSettings> | undefined {
  return window.api?.updateSettings(patch);
}
