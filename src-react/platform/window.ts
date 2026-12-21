/** 主进程 window:windowState / toggleFullscreen / setAlwaysOnTop 的返回形状（vite-env.d.ts 仅引用未声明，此处补本地类型，不改契约文件）。 */
export interface WindowStateInfo {
  fullscreen: boolean;
  alwaysOnTop: boolean;
}

export function toggleFullscreen(): Promise<WindowStateInfo> | undefined {
  return window.api?.toggleFullscreen?.() as Promise<WindowStateInfo> | undefined;
}

export function setAlwaysOnTop(value: boolean): Promise<WindowStateInfo> | undefined {
  return window.api?.setAlwaysOnTop?.(value) as Promise<WindowStateInfo> | undefined;
}

export function getWindowState(): Promise<WindowStateInfo> | undefined {
  return window.api?.getWindowState?.() as Promise<WindowStateInfo> | undefined;
}

export function onToggleFullscreenShortcut(callback: () => void): (() => void) | undefined {
  return window.api?.onToggleFullscreenShortcut?.(callback);
}

export function setZoom(factor: number) {
  return window.api?.setZoom(factor);
}

export function windowControl(action: string) {
  return window.api?.windowControl(action);
}

export function createDiagnostics(payload?: { projectSummary?: unknown; display?: unknown }) {
  return window.api?.createDiagnostics(payload);
}

export function logRendererEvent(operation: string, extra?: Record<string, unknown>) {
  return window.api?.logRendererEvent?.(operation, extra);
}

export function openPath(path: string) {
  return window.api?.openPath(path);
}

export function showItemInFolder(path: string) {
  return window.api?.showItemInFolder(path);
}

export function openLog() {
  return window.api?.openLog();
}

export function getRecentLog() {
  return window.api?.getRecentLog();
}

export function openUserGuide() {
  return window.api?.openUserGuide();
}

export function defaultMovPath(defaultName: string) {
  return window.api?.defaultMovPath(defaultName);
}

export function defaultPngDir() {
  return window.api?.defaultPngDir();
}

export function chooseMovPath(defaultName: string) {
  return window.api?.chooseMovPath(defaultName);
}

export function chooseDir() {
  return window.api?.chooseDir();
}
