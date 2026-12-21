import type { AppInfo, AppSettings } from '../types';

export function getSettings(): Promise<AppSettings> | undefined {
  return window.api?.getSettings();
}

export function updateSettings(patch: unknown): Promise<AppSettings> | undefined {
  return window.api?.updateSettings(patch);
}

export function getAppInfo(): Promise<AppInfo> | undefined {
  return window.api?.getAppInfo();
}

export function updateSettingsStrict(patch: unknown): Promise<AppSettings> {
  return window.api!.updateSettings(patch);
}
